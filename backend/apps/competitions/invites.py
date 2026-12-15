"""Competition invitations: nobody joins a competition until they accept."""

from __future__ import annotations

import uuid
from datetime import timedelta
from urllib.parse import urlparse

from django.conf import settings
from django.core import signing
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from apps.core.bus import Queues, enqueue_job
from apps.core.permissions import Role

from .models import Competition, CompetitionInvite, CompetitionInviteLink, Membership

# A name-only joiner has no login yet. The address is not a mailbox.
GUEST_EMAIL_DOMAIN = "join.fair-measure.invalid"
INVITE_LINK_SALT = "fair-measure.competition-invite-link"
DEFAULT_INVITE_DAYS = 7

# The link API speaks scorer / player / viewer. Player is a member of the league.
PUBLIC_ROLES = {
    "scorer": Role.SCORER,
    "player": Role.MEMBER,
    "viewer": Role.VIEWER,
}
PUBLIC_FROM_STORED = {stored: public for public, stored in PUBLIC_ROLES.items()}

ROLE_WORDS = {
    Role.ADMIN: "an admin",
    Role.SCORER: "a scorer",
    Role.MEMBER: "a member",
}


def role_words(role: str) -> str:
    return ROLE_WORDS.get(role, "a member")


def send_invite(competition: Competition, user, role: str, by) -> CompetitionInvite:
    """Invite `user`; they are told at once and decide whether to join."""

    if Membership.objects.filter(competition=competition, user=user).exists():
        raise ValidationError("That person is already a member.")
    if CompetitionInvite.objects.filter(
        competition=competition, user=user, status=CompetitionInvite.Status.PENDING
    ).exists():
        raise ValidationError("That person already has an invite waiting for their answer.")
    invite = CompetitionInvite.objects.create(
        competition=competition,
        user=user,
        role=role or Role.MEMBER,
        invited_by=by if getattr(by, "is_authenticated", False) else None,
    )
    enqueue_job(Queues.NOTIFICATIONS, "competition-invite", {"invite_id": str(invite.id)})
    from apps.core.funnel import record_invite_sent

    record_invite_sent(competition, actor=by)
    return invite


def pending_invites_for(user):
    return (
        CompetitionInvite.objects.filter(user=user, status=CompetitionInvite.Status.PENDING)
        .select_related("competition", "competition__owner", "invited_by", "user")
        .order_by("-created_at")
    )


def own_pending_invite(user, invite_id) -> CompetitionInvite:
    invite = (
        CompetitionInvite.objects.select_related("competition", "invited_by")
        .filter(pk=invite_id, user=user)
        .first()
    )
    if invite is None:
        raise PermissionDenied("That invite is not yours.")
    if invite.status != CompetitionInvite.Status.PENDING:
        raise ValidationError({"status": "This invite has already been answered or withdrawn."})
    return invite


@transaction.atomic
def accept_invite(invite: CompetitionInvite) -> Membership:
    membership, created = Membership.objects.get_or_create(
        competition=invite.competition,
        user=invite.user,
        defaults={"role": invite.role, "invited_by": invite.invited_by},
    )
    if not created and membership.role == Role.MEMBER and invite.role != Role.MEMBER:
        membership.role = invite.role
        membership.save(update_fields=["role", "updated_at"])
    _answer(invite, CompetitionInvite.Status.ACCEPTED)
    from apps.core.funnel import record_invite_accepted

    record_invite_accepted(invite.competition, actor=invite.user)
    return membership


def decline_invite(invite: CompetitionInvite) -> None:
    _answer(invite, CompetitionInvite.Status.DECLINED)


def cancel_invite(invite: CompetitionInvite) -> None:
    if invite.status != CompetitionInvite.Status.PENDING:
        raise ValidationError({"status": "Only a waiting invite can be withdrawn."})
    invite.status = CompetitionInvite.Status.CANCELLED
    invite.responded_at = timezone.now()
    invite.save(update_fields=["status", "responded_at", "updated_at"])


def public_role(role: str) -> str:
    return PUBLIC_FROM_STORED.get(role, role)


def is_guest_account(user) -> bool:
    """Name-only invite joins and one-hour demo owners have no real login yet."""
    email = (getattr(user, "email", "") or "").lower()
    return email.endswith(f"@{GUEST_EMAIL_DOMAIN}") or email.endswith("@fairmeasure.demo")


def create_invite_link(
    competition: Competition,
    *,
    role: str,
    by,
    email: str = "",
    phone: str = "",
    expires_in_days: int | None = None,
) -> CompetitionInviteLink:
    stored = PUBLIC_ROLES.get(role)
    if stored is None:
        raise ValidationError({"role": "Choose scorer, player or viewer."})
    days = DEFAULT_INVITE_DAYS if expires_in_days is None else expires_in_days
    if days < 1 or days > 30:
        raise ValidationError({"expires_in_days": "Choose between 1 and 30 days."})
    link = CompetitionInviteLink.objects.create(
        competition=competition,
        role=stored,
        email=(email or "").strip().lower(),
        phone=(phone or "").strip()[:40],
        expires_at=timezone.now() + timedelta(days=days),
        created_by=by if getattr(by, "is_authenticated", False) else None,
    )
    from apps.core.funnel import record_invite_sent

    record_invite_sent(competition, actor=by)
    return link


def sign_invite_link(link: CompetitionInviteLink) -> str:
    return signing.dumps(str(link.id), salt=INVITE_LINK_SALT)


def invite_link_from_token(token: str) -> CompetitionInviteLink:
    try:
        raw = signing.loads(token, salt=INVITE_LINK_SALT)
    except signing.BadSignature as exc:
        raise NotFound("This invite link is not valid.") from exc
    link = (
        CompetitionInviteLink.objects.select_related("competition", "created_by", "used_by")
        .filter(pk=raw)
        .first()
    )
    if link is None or link.competition.deleted_at:
        raise NotFound("This invite link is not valid.")
    return link


def link_status(link: CompetitionInviteLink, *, viewer=None) -> str:
    """open, expired, used, or joined when the person who used it comes back.

    Email invites become used after one accept. Open QR links (no email) stay
    open until they expire; a signed-in member sees joined instead.
    """

    if link.used_at:
        if viewer is not None and getattr(viewer, "is_authenticated", False) and link.used_by_id == viewer.id:
            return "joined"
        return "used"
    if link.expires_at <= timezone.now():
        return "expired"
    if (
        viewer is not None
        and getattr(viewer, "is_authenticated", False)
        and Membership.objects.filter(competition_id=link.competition_id, user_id=viewer.id).exists()
    ):
        return "joined"
    return "open"


def invite_absolute_url(request, token: str) -> str:
    origin = (request.headers.get("Origin") or "").rstrip("/")
    if not origin:
        allowed = list(getattr(settings, "CORS_ALLOWED_ORIGINS", []) or [])
        origin = allowed[0].rstrip("/") if allowed else "http://localhost:8100"
    return f"{origin}/invite/{token}"


def assert_invite_target(url: str) -> str:
    """The QR may only encode this site's invite page."""

    parsed = urlparse(url.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValidationError({"url": "That is not an invite link."})
    if not parsed.path.startswith("/invite/"):
        raise ValidationError({"url": "That is not an invite link."})
    origin = f"{parsed.scheme}://{parsed.netloc}"
    if not getattr(settings, "CORS_ALLOW_ALL_ORIGINS", False):
        allowed = {item.rstrip("/") for item in getattr(settings, "CORS_ALLOWED_ORIGINS", [])}
        if origin not in allowed:
            raise ValidationError({"url": "That is not an invite link."})
    return url.strip()


def _split_name(name: str) -> tuple[str, str]:
    parts = name.strip().split(None, 1)
    given = parts[0][:80] if parts else ""
    family = parts[1][:80] if len(parts) > 1 else ""
    return given, family


def create_guest(
    name: str,
    *,
    given_name: str = "",
    family_name: str = "",
    date_of_birth=None,
    id_number: str = "",
    phone: str = "",
    email: str = "",
    password: str = "",
):
    """Create a player profile — guest by default, or login-ready when email/password set.

    No email → synthetic guest address (cannot sign in until they claim later).
    Email only → real address with an unusable password until one is set.
    Email + password → can sign in immediately when they get a phone/computer.
    """
    from django.contrib.auth import get_user_model
    from django.contrib.auth.password_validation import validate_password
    from rest_framework import serializers

    User = get_user_model()
    display = name.strip()[:120]
    split_given, split_family = _split_name(display)
    given = (given_name or split_given).strip()[:80]
    family = (family_name or split_family).strip()[:80]
    normalized = User.objects.normalize_email((email or "").strip()).lower()
    secret = (password or "").strip()

    if secret and not normalized:
        raise serializers.ValidationError(
            {"password": "Add an email if you want this player to sign in later."}
        )
    if normalized:
        if normalized.endswith(f"@{GUEST_EMAIL_DOMAIN}") or normalized.endswith(
            "@fairmeasure.demo"
        ):
            raise serializers.ValidationError(
                {"email": "Use an email address the player can sign in with."}
            )
        if User.objects.filter(email__iexact=normalized).exists():
            raise serializers.ValidationError(
                {"email": "That email is already registered. Pick the existing profile instead."}
            )
        if secret:
            validate_password(secret)
            user = User.objects.create_user(
                normalized, password=secret, display_name=display
            )
        else:
            user = User.objects.create_user(
                normalized, password=None, display_name=display
            )
            user.set_unusable_password()
    else:
        guest_email = f"{uuid.uuid4()}@{GUEST_EMAIL_DOMAIN}"
        user = User.objects.create_user(guest_email, password=None, display_name=display)

    user.given_name = given
    user.family_name = family
    user.date_of_birth = date_of_birth
    user.id_number = (id_number or "").strip()[:40]
    user.phone = (phone or "").strip()[:40]
    user.save(
        update_fields=[
            "given_name",
            "family_name",
            "date_of_birth",
            "id_number",
            "phone",
            "password",
            "updated_at",
        ]
    )
    return user


def _apply_role(competition: Competition, user, role: str, invited_by) -> Membership:
    membership, created = Membership.objects.get_or_create(
        competition=competition,
        user=user,
        defaults={"role": role, "invited_by": invited_by},
    )
    if created:
        return membership
    # A stronger invite upgrades a viewer or player. Never demote an admin or owner.
    current = Role.RANK.get(membership.role, 0)
    incoming = Role.RANK.get(role, 0)
    if incoming > current and membership.role not in {Role.OWNER, Role.ADMIN}:
        membership.role = role
        membership.save(update_fields=["role", "updated_at"])
    return membership


class InviteClosed(Exception):
    def __init__(self, status: str):
        self.status = status
        super().__init__(status)


@transaction.atomic
def join_invite_link(token: str, name: str = "", user=None):
    """Join with a Fair Measure profile. Guests and anonymous joins are refused."""

    link = CompetitionInviteLink.objects.select_for_update().get(
        pk=invite_link_from_token(token).pk
    )
    link.competition  # touched so a deleted league was already rejected
    status = link_status(link)
    if status != "open":
        raise InviteClosed(status)

    authenticated = user is not None and getattr(user, "is_authenticated", False)
    if not authenticated or is_guest_account(user):
        raise ValidationError(
            {
                "profile": (
                    "Create a Fair Measure profile (or sign in), then open this invite again."
                )
            }
        )
    member = user
    if link.email and (member.email or "").lower() != link.email.lower():
        raise ValidationError(
            {"email": "Sign in with the email address this invite was sent to."}
        )
    _apply_role(link.competition, member, link.role, link.created_by)
    # Email invites are one-person links. Open QR links (no email) stay reusable until expiry.
    if link.email:
        link.used_at = timezone.now()
        link.used_by = member
        link.save(update_fields=["used_at", "used_by", "updated_at"])
    from apps.core.funnel import record_invite_accepted

    record_invite_accepted(link.competition, actor=member)
    return link, member, False


def send_invite_email(link: CompetitionInviteLink, *, request) -> None:
    """Email the invite URL and QR code. Uses the configured EMAIL_BACKEND (console in dev)."""

    import io
    from email.mime.image import MIMEImage

    import segno
    from django.core.mail import EmailMultiAlternatives

    to = (link.email or "").strip().lower()
    if not to:
        raise ValidationError({"email": "Enter an email address to send this invite."})

    token = sign_invite_link(link)
    url = invite_absolute_url(request, token)
    role = public_role(link.role)
    competition = link.competition.name
    who = ""
    if link.created_by_id:
        who = link.created_by.get_full_name() or link.created_by.email

    subject = f"You're invited to {competition} on Fair Measure"
    intro = (
        f"{who + ' invited you' if who else 'You are invited'} to join {competition} "
        f"as a {role} on Fair Measure."
    )
    text = (
        f"{intro}\n\n"
        "1. Create a Fair Measure profile (or sign in).\n"
        "2. Open this invite link:\n"
        f"{url}\n\n"
        "You can also scan the QR code attached to this email.\n"
        "If you do not have a profile yet, register first, then return to the link."
    )
    html = (
        f"<p>{intro}</p>"
        "<p><strong>Invite link</strong> — create a Fair Measure profile (or sign in), then open:</p>"
        f'<p style="font-size:16px;line-height:1.4">'
        f'<a href="{url}" style="color:#0b5fff;word-break:break-all">{url}</a></p>'
        f'<p><a href="{url}" style="display:inline-block;padding:12px 18px;'
        "background:#0b5fff;color:#ffffff;text-decoration:none;border-radius:8px;"
        'font-weight:700">Open invite</a></p>'
        "<p>Or scan this QR code on your phone:</p>"
        '<p><img src="cid:invite-qr" alt="Invite QR code" width="180" height="180" /></p>'
        f'<p style="color:#555;font-size:13px;word-break:break-all">Link: {url}</p>'
    )

    message = EmailMultiAlternatives(
        subject=subject,
        body=text,
        from_email=getattr(settings, "DEFAULT_FROM_EMAIL", "noreply@fairmeasure.app"),
        to=[to],
    )
    message.attach_alternative(html, "text/html")
    message.mixed_subtype = "related"
    buffer = io.BytesIO()
    segno.make(url, error="m").save(buffer, kind="png", scale=6, border=2)
    image = MIMEImage(buffer.getvalue(), _subtype="png")
    image.add_header("Content-ID", "<invite-qr>")
    image.add_header("Content-Disposition", "inline", filename="invite-qr.png")
    message.attach(image)
    message.send(fail_silently=False)


def request_fresh_link(token: str, name: str = "") -> None:
    from apps.notifications.services import notify_users

    link = invite_link_from_token(token)
    who = (name or "").strip() or "Someone"
    recipients = []
    if link.created_by_id:
        recipients.append(link.created_by)
    owner = link.competition.owner
    if owner and all(owner.id != person.id for person in recipients):
        recipients.append(owner)
    if not recipients:
        return
    role = public_role(link.role)
    notify_users(
        recipients,
        kind="invite-link-requested",
        title=f"{who} needs a new invite to {link.competition.name}",
        body=f"Their {role} link has expired or was already used. Send a new one from Invite.",
        competition=link.competition,
        category="invites",
        data={
            "competition_id": str(link.competition_id),
            "path": f"/tabs/competitions/{link.competition_id}",
        },
    )


def _answer(invite: CompetitionInvite, status: str) -> None:
    invite.status = status
    invite.responded_at = timezone.now()
    invite.save(update_fields=["status", "responded_at", "updated_at"])
    if invite.invited_by_id:
        enqueue_job(
            Queues.NOTIFICATIONS, "competition-invite-answered", {"invite_id": str(invite.id)}
        )
