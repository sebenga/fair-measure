"""Authentication services: Google identity verification and account linking."""

from __future__ import annotations

import logging

import jwt
import requests
from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from jwt import PyJWKClient
from rest_framework.exceptions import AuthenticationFailed

from .models import SocialAccount

logger = logging.getLogger(__name__)
User = get_user_model()

GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_ISSUERS = {"accounts.google.com", "https://accounts.google.com"}
# GIS popup `ux_mode: 'popup'` exchanges against this fixed redirect URI.
GOOGLE_POPUP_REDIRECT_URI = "postmessage"

# PyJWKClient caches the signing keys, so this is one network call per rotation
# rather than one per login.
_jwks_client: PyJWKClient | None = None


def _get_jwks_client() -> PyJWKClient:
    global _jwks_client
    if _jwks_client is None:
        _jwks_client = PyJWKClient(GOOGLE_JWKS_URL, cache_keys=True, lifespan=3600)
    return _jwks_client


def exchange_google_auth_code(code: str) -> str:
    """Exchange a Google Identity Services popup auth code for an ID token.

    The Ionic client uses `google.accounts.oauth2.initCodeClient` with
    `ux_mode: 'popup'`, which requires `redirect_uri=postmessage`.
    """

    if not settings.GOOGLE_OAUTH_CLIENT_ID or not settings.GOOGLE_OAUTH_CLIENT_SECRET:
        raise AuthenticationFailed("Google sign-in is not configured on this server.")

    try:
        response = requests.post(
            GOOGLE_TOKEN_URL,
            data={
                "code": code,
                "client_id": settings.GOOGLE_OAUTH_CLIENT_ID,
                "client_secret": settings.GOOGLE_OAUTH_CLIENT_SECRET,
                "redirect_uri": GOOGLE_POPUP_REDIRECT_URI,
                "grant_type": "authorization_code",
            },
            timeout=10,
        )
    except requests.RequestException as exc:
        logger.warning("Google token exchange failed: %s", exc)
        raise AuthenticationFailed("Could not reach Google to complete sign-in.") from exc

    if response.status_code != 200:
        logger.info("Google token exchange rejected: %s", response.text[:200])
        raise AuthenticationFailed("Invalid Google credentials.")

    id_token = response.json().get("id_token")
    if not id_token:
        raise AuthenticationFailed("Google did not return an ID token.")
    return id_token


def verify_google_id_token(id_token: str) -> dict:
    """Validate a Google ID token's signature, audience and issuer.

    Verifying the signature locally against Google's JWKS avoids trusting an
    unauthenticated `tokeninfo` round trip on every sign-in.
    """

    if not settings.GOOGLE_OAUTH_CLIENT_ID:
        raise AuthenticationFailed("Google sign-in is not configured on this server.")

    try:
        signing_key = _get_jwks_client().get_signing_key_from_jwt(id_token)
        claims = jwt.decode(
            id_token,
            signing_key.key,
            algorithms=["RS256"],
            audience=settings.GOOGLE_OAUTH_CLIENT_ID,
            options={"require": ["exp", "iat", "aud", "iss", "sub"]},
        )
    except jwt.PyJWTError as exc:
        logger.info("Rejected Google ID token: %s", exc)
        raise AuthenticationFailed("Invalid Google credentials.") from exc

    if claims.get("iss") not in GOOGLE_ISSUERS:
        raise AuthenticationFailed("Invalid Google credentials.")

    return claims


@transaction.atomic
def get_or_create_user_from_google(claims: dict) -> tuple[User, bool]:
    """Resolve a Google identity to a local user, creating or linking as needed."""

    subject = claims["sub"]
    email = (claims.get("email") or "").lower()

    social = (
        SocialAccount.objects.select_related("user")
        .filter(provider=SocialAccount.Provider.GOOGLE, provider_user_id=subject)
        .first()
    )
    if social:
        return social.user, False

    if not email:
        raise AuthenticationFailed("Google account did not provide an email address.")

    # Only link to an existing local account when Google vouches for the email;
    # otherwise an unverified Google address could take over someone's account.
    user = User.objects.filter(email__iexact=email).first()
    created = False
    if user is None:
        user = User.objects.create_user(
            email=email,
            password=None,
            display_name=claims.get("name", ""),
            avatar_url=claims.get("picture", ""),
            email_verified=bool(claims.get("email_verified")),
        )
        created = True
    elif not claims.get("email_verified"):
        raise AuthenticationFailed(
            "An account with this email already exists. Sign in with your password."
        )

    SocialAccount.objects.create(
        user=user,
        provider=SocialAccount.Provider.GOOGLE,
        provider_user_id=subject,
        raw_profile=claims,
    )
    return user, created


def send_password_reset_email(user) -> None:
    """Email a one-time link to choose a new password."""

    from django.conf import settings
    from django.contrib.auth.tokens import default_token_generator
    from django.core.mail import EmailMultiAlternatives
    from django.utils.encoding import force_bytes
    from django.utils.http import urlsafe_base64_encode

    uid = urlsafe_base64_encode(force_bytes(user.pk))
    token = default_token_generator.make_token(user)
    origin = settings.PUBLIC_APP_ORIGIN.rstrip("/")
    url = f"{origin}/reset-password?uid={uid}&token={token}"
    name = (user.get_full_name() or user.display_name or "").strip() or "there"

    subject = "Reset your Fair Measure password"
    text = (
        f"Hi {name},\n\n"
        "We received a request to reset your Fair Measure password.\n"
        "Open this link to choose a new one (it expires soon):\n\n"
        f"{url}\n\n"
        "If you did not ask for this, you can ignore this email.\n"
    )
    html = (
        f"<p>Hi {name},</p>"
        "<p>We received a request to reset your Fair Measure password.</p>"
        f'<p><a href="{url}" style="display:inline-block;padding:12px 18px;'
        "background:#0f766e;color:#ffffff;text-decoration:none;border-radius:8px;"
        'font-weight:700">Choose a new password</a></p>'
        f'<p style="color:#555;font-size:13px;word-break:break-all">Or open: {url}</p>'
        "<p>If you did not ask for this, you can ignore this email.</p>"
    )
    message = EmailMultiAlternatives(
        subject=subject,
        body=text,
        from_email=getattr(settings, "DEFAULT_FROM_EMAIL", "noreply@fairmeasure.app"),
        to=[user.email],
    )
    message.attach_alternative(html, "text/html")
    message.send(fail_silently=False)


def resolve_password_reset_user(*, uid: str, token: str):
    """Return the user for a valid reset uid/token, or None."""

    from django.contrib.auth.tokens import default_token_generator
    from django.utils.encoding import force_str
    from django.utils.http import urlsafe_base64_decode

    try:
        user_id = force_str(urlsafe_base64_decode(uid))
        user = User.objects.get(pk=user_id, is_active=True)
    except (User.DoesNotExist, ValueError, TypeError, OverflowError):
        return None
    if not default_token_generator.check_token(user, token):
        return None
    return user
