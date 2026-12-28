from __future__ import annotations

from django.contrib.auth import get_user_model
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import generics, status
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from apps.core.throttles import AuthRateThrottle

from .serializers import (
    ChangePasswordSerializer,
    FairMeasureTokenObtainPairSerializer,
    ClaimAccountSerializer,
    GoogleAuthSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    ProfileSerializer,
    RegisterSerializer,
    UserSerializer,
)
from .services import (
    exchange_google_auth_code,
    get_or_create_user_from_google,
    resolve_password_reset_user,
    send_password_reset_email,
    verify_google_id_token,
)

User = get_user_model()


def _token_payload(user) -> dict:
    refresh = RefreshToken.for_user(user)
    return {
        "refresh": str(refresh),
        "access": str(refresh.access_token),
        "user": UserSerializer(user).data,
    }


@extend_schema(
    tags=["Auth"],
    summary="Sign in with email and password",
    description="Returns an access/refresh token pair plus the signed-in user.",
)
class LoginView(TokenObtainPairView):
    serializer_class = FairMeasureTokenObtainPairSerializer
    permission_classes = [AllowAny]
    throttle_classes = [AuthRateThrottle]


@extend_schema(
    tags=["Auth"],
    summary="Refresh an access token",
    description="Returns a new access token. Missing or deleted users get 401, not 500.",
)
class SafeTokenRefreshView(TokenRefreshView):
    """Stale refresh tokens for deleted accounts must not blank Discover with a 500."""

    permission_classes = [AllowAny]
    throttle_classes = [AuthRateThrottle]

    def post(self, request: Request, *args, **kwargs) -> Response:
        try:
            return super().post(request, *args, **kwargs)
        except User.DoesNotExist:
            return Response(
                {
                    "error": {
                        "code": "token_not_valid",
                        "message": "Token is invalid or expired.",
                    }
                },
                status=status.HTTP_401_UNAUTHORIZED,
            )


@extend_schema_view(
    post=extend_schema(
        tags=["Auth"],
        summary="Create an account",
        responses={201: UserSerializer},
    )
)
class RegisterView(generics.CreateAPIView):
    serializer_class = RegisterSerializer
    permission_classes = [AllowAny]
    throttle_classes = [AuthRateThrottle]

    def create(self, request: Request, *args, **kwargs) -> Response:
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        return Response(_token_payload(user), status=status.HTTP_201_CREATED)


class ClaimAccountView(APIView):
    """Add an email and password after a name-only invite join."""

    permission_classes = [IsAuthenticated]

    @extend_schema(tags=["Auth"], summary="Save a login for a name-only join", request=ClaimAccountSerializer)
    def post(self, request: Request) -> Response:
        from apps.competitions.invites import is_guest_account

        if not is_guest_account(request.user):
            raise ValidationError("This account already has a login.")
        serializer = ClaimAccountSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = request.user
        user.email = serializer.validated_data["email"]
        user.set_password(serializer.validated_data["password"])
        user.save(update_fields=["email", "password", "updated_at"])
        return Response(_token_payload(user))


@extend_schema(
    tags=["Auth"],
    summary="Sign in or sign up with Google",
    description=(
        "Exchange a Google ID token or a Google Identity Services popup "
        "authorization code for Fair Measure access and refresh tokens. "
        "Creates the account on first sign-in."
    ),
    request=GoogleAuthSerializer,
    responses={200: dict, 201: dict},
)
class GoogleLoginView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [AuthRateThrottle]

    def post(self, request: Request) -> Response:
        serializer = GoogleAuthSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        id_token = serializer.validated_data.get("id_token")
        if not id_token:
            id_token = exchange_google_auth_code(serializer.validated_data["code"])

        claims = verify_google_id_token(id_token)
        user, created = get_or_create_user_from_google(claims)

        return Response(
            _token_payload(user),
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


@extend_schema_view(
    get=extend_schema(tags=["Auth"], summary="Get the signed-in user"),
    patch=extend_schema(tags=["Auth"], summary="Update the signed-in user's profile"),
)
class MeView(generics.RetrieveUpdateAPIView):
    serializer_class = UserSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "patch", "head", "options"]

    def get_object(self):
        return self.request.user

    def perform_update(self, serializer):
        user = serializer.save()
        from apps.scouting.services import ensure_player_profile

        ensure_player_profile(user)


@extend_schema(
    tags=["Auth"],
    summary="Delete or anonymise your own account (POPIA)",
    description=(
        "Disables the account, clears personal fields, and rotates the email so the "
        "login can no longer be used. Owned competitions are soft-deleted. Confirm by "
        "sending {\"confirm\": \"DELETE\"}."
    ),
)
class DeleteAccountView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [AuthRateThrottle]

    def post(self, request: Request) -> Response:
        if str(request.data.get("confirm") or "") != "DELETE":
            raise ValidationError({"confirm": 'Type DELETE to permanently close this account.'})
        user = request.user
        if user.is_staff or user.is_superuser:
            raise ValidationError(
                {"detail": "Staff accounts cannot be deleted here. Contact support."}
            )
        from apps.competitions.models import Competition

        # Soft-hide leagues this person owns so they leave the live catalogue.
        for competition in Competition.objects.filter(owner=user, deleted_at__isnull=True):
            competition.soft_delete()

        stamp = timezone.now().strftime("%Y%m%d%H%M%S")
        user.email = f"deleted+{user.pk}.{stamp}@invalid.fair-measure.local"
        user.display_name = "Deleted account"
        user.avatar_url = ""
        user.cover_url = ""
        user.bio = ""
        user.given_name = ""
        user.family_name = ""
        user.date_of_birth = None
        user.id_number = ""
        user.phone = ""
        user.city = ""
        user.country = ""
        user.headline = ""
        user.website = ""
        user.experience = ""
        user.education = ""
        user.skills = ""
        user.languages = ""
        user.is_active = False
        user.set_unusable_password()
        user.save()
        user.social_accounts.all().delete()
        return Response({"deleted": True}, status=status.HTTP_200_OK)


@extend_schema(
    tags=["Auth"],
    summary="Change password",
    request=ChangePasswordSerializer,
    responses={204: None},
)
class ChangePasswordView(generics.GenericAPIView):
    serializer_class = ChangePasswordSerializer
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        request.user.set_password(serializer.validated_data["new_password"])
        request.user.save(update_fields=["password"])
        return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema(
    tags=["Auth"],
    summary="Request a password reset email",
    request=PasswordResetRequestSerializer,
    responses={200: dict},
)
class PasswordResetRequestView(APIView):
    """Always returns ok so callers cannot probe which emails are registered."""

    permission_classes = [AllowAny]
    throttle_classes = [AuthRateThrottle]

    def post(self, request: Request) -> Response:
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"].strip().lower()
        from apps.competitions.invites import is_guest_account

        user = User.objects.filter(email__iexact=email, is_active=True).first()
        if user and not is_guest_account(user):
            send_password_reset_email(user)
        return Response({"ok": True})


@extend_schema(
    tags=["Auth"],
    summary="Set a new password from a reset link",
    request=PasswordResetConfirmSerializer,
    responses={204: None},
)
class PasswordResetConfirmView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [AuthRateThrottle]

    def post(self, request: Request) -> Response:
        serializer = PasswordResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = resolve_password_reset_user(
            uid=serializer.validated_data["uid"],
            token=serializer.validated_data["token"],
        )
        if user is None:
            raise ValidationError(
                {"token": "That reset link is invalid or has expired. Request a new one."}
            )
        user.set_password(serializer.validated_data["new_password"])
        user.save(update_fields=["password", "updated_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema(
    tags=["Auth"],
    summary="List profiles that can form a team",
    parameters=[
        OpenApiParameter(
            name="under_age",
            type=OpenApiTypes.INT,
            location=OpenApiParameter.QUERY,
            required=False,
            description=(
                "Only profiles with a date of birth whose age is strictly under this "
                "number (e.g. 21 for Fair Measure Kids)."
            ),
        ),
    ],
)
class ProfileListView(generics.ListAPIView):
    serializer_class = ProfileSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        # Demo guest accounts are not real people — never offer them as pickable profiles.
        qs = User.objects.filter(is_active=True, is_demo=False).exclude(
            email__iendswith="@fairmeasure.demo"
        )
        from django.db.models import Q

        from apps.kids.services import related_profile_ids

        raw = self.request.query_params.get("under_age")
        if raw in (None, ""):
            # Child profiles only ever appear to the family that looks after them.
            qs = qs.exclude(
                Q(email__iendswith="@kids.fairmeasure.app")
                & ~Q(pk__in=related_profile_ids(self.request.user))
            )
        if raw not in (None, ""):
            try:
                limit = int(raw)
            except (TypeError, ValueError) as exc:
                raise ValidationError({"under_age": "Use a whole number."}) from exc
            if limit < 1 or limit > 120:
                raise ValidationError({"under_age": "Use an age between 1 and 120."})
            today = timezone.localdate()
            try:
                born_after = today.replace(year=today.year - limit)
            except ValueError:
                # 29 Feb on a non-leap target year.
                born_after = today.replace(year=today.year - limit, day=28)
            # Strictly under `limit`: birthday must be after (today − limit years).
            qs = qs.filter(
                date_of_birth__isnull=False,
                date_of_birth__gt=born_after,
                pk__in=related_profile_ids(self.request.user),
            )
        return qs.order_by("display_name", "email")

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        if request.query_params.get("under_age") not in (None, ""):
            from apps.kids.services import is_demo_profile

            rows = response.data.get("results", []) if isinstance(response.data, dict) else response.data
            users = {str(user.pk): user for user in User.objects.filter(pk__in=[r["id"] for r in rows])}
            for row in rows:
                user = users.get(str(row["id"]))
                row["avatar_url"] = ""
                row["is_demo"] = bool(user and is_demo_profile(user))
        return response


# --- Identity documents (optional, owner-only) ---------------------------------

_SIGNATURES = (
    (b"%PDF", "application/pdf"),
    (b"\xff\xd8\xff", "image/jpeg"),
    (b"\x89PNG\r\n\x1a\n", "image/png"),
)


def _sniff(head: bytes) -> str | None:
    """The real type from the file's first bytes; the browser's label is not trusted."""

    for signature, content_type in _SIGNATURES:
        if head.startswith(signature):
            return content_type
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp"
    if head[4:8] == b"ftyp" and head[8:12] in {b"heic", b"heix", b"mif1", b"msf1"}:
        return "image/heic"
    return None


def _document_row(document) -> dict:
    return {
        "id": str(document.id),
        "kind": document.kind,
        "kind_label": document.get_kind_display(),
        "original_name": document.original_name,
        "content_type": document.content_type,
        "size_bytes": document.size_bytes,
        "uploaded_at": document.uploaded_at,
    }


class IdentityDocumentListView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=["Auth"], summary="My identity documents (optional)", responses=dict)
    def get(self, request: Request) -> Response:
        from .models import IdentityDocument

        rows = IdentityDocument.objects.filter(user=request.user)
        return Response([_document_row(row) for row in rows])

    @extend_schema(
        tags=["Auth"],
        summary="Upload a passport or ID document",
        description=(
            "Multipart form with `kind` (passport or national_id) and `file` (PDF, JPEG, "
            "PNG, WebP or HEIC). Optional. A new upload of the same kind replaces the "
            "old one. Only you can ever download it."
        ),
        request={"multipart/form-data": dict},
        responses={201: dict},
    )
    def post(self, request: Request) -> Response:
        from django.conf import settings

        from .models import IdentityDocument

        kind = request.data.get("kind")
        if kind not in IdentityDocument.Kind.values:
            raise ValidationError(
                {"kind": "Choose passport, ID document, or birth certificate."}
            )
        upload = request.FILES.get("file")
        if upload is None:
            raise ValidationError({"file": "Choose a file to upload."})
        if upload.size > settings.MAX_DOCUMENT_BYTES:
            limit = settings.MAX_DOCUMENT_BYTES // (1024 * 1024)
            raise ValidationError({"file": f"Documents must be {limit} MB or smaller."})
        head = upload.read(16)
        upload.seek(0)
        content_type = _sniff(head)
        if content_type is None:
            raise ValidationError({"file": "Upload a PDF or a photo (JPEG, PNG, WebP or HEIC)."})

        previous = IdentityDocument.objects.filter(user=request.user, kind=kind).first()
        if previous is not None:
            previous.file.delete(save=False)
            previous.delete()
        document = IdentityDocument.objects.create(
            user=request.user,
            kind=kind,
            file=upload,
            original_name=(upload.name or "")[:255],
            content_type=content_type,
            size_bytes=upload.size,
        )
        return Response(_document_row(document), status=status.HTTP_201_CREATED)


class IdentityDocumentDetailView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=["Auth"], summary="Delete one of my identity documents", responses={204: None}
    )
    def delete(self, request: Request, pk) -> Response:
        from .models import IdentityDocument

        document = get_object_or_404(IdentityDocument, pk=pk, user=request.user)
        document.file.delete(save=False)
        document.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class IdentityDocumentFileView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=["Auth"],
        summary="Download one of my identity documents",
        description="Only the owner can download. The response is never cached.",
        responses={(200, "application/octet-stream"): bytes},
    )
    def get(self, request: Request, pk):
        from django.http import FileResponse

        from .models import IdentityDocument

        document = get_object_or_404(IdentityDocument, pk=pk, user=request.user)
        response = FileResponse(
            document.file.open("rb"),
            content_type=document.content_type,
            as_attachment=False,
            filename=document.original_name or f"{document.kind}",
        )
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response
