from __future__ import annotations

from django.contrib.auth import get_user_model
from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.permissions import AllowAny, BasePermission
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.competitions.models import Competition, Membership
from apps.competitions.presets import PRESETS, public_preset

from .models import Release
from .services import (
    FEATURES,
    can_clear_leagues,
    feature_is_live,
    feature_map,
    is_platform_admin,
    preset_usage_counts,
    set_live,
    sport_is_live,
)

COMPETITION_LIMIT = 100
ACCOUNT_PAGE_SIZE = 50
User = get_user_model()


class IsPlatformAdmin(BasePermission):
    message = "Only the platform admin can change what is released."

    def has_permission(self, request, view) -> bool:
        return is_platform_admin(request.user)


class CanClearLeagues(BasePermission):
    message = "Only the platform owner can clear every competition."

    def has_permission(self, request, view) -> bool:
        return can_clear_leagues(request.user)


class ReleaseStateView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(tags=["Platform"], summary="Features open to the public")
    def get(self, request: Request) -> Response:
        return Response(
            {
                "features": feature_map(),
                "platform_admin": is_platform_admin(request.user),
                "clear_leagues": can_clear_leagues(request.user),
                # Same allow-list as clear-all: delete permanently instead of soft-hide.
                "purge_on_delete": can_clear_leagues(request.user),
            }
        )


def _catalogue() -> dict:
    counts = preset_usage_counts()
    sports = []
    for key, preset in PRESETS.items():
        row = public_preset(key, preset)
        sports.append(
            {
                "key": key,
                "label": row["label"],
                "icon": row["icon"],
                "kind": row["kind"],
                "group": row["group"] or row["kind"],
                "group_label": row["group_label"] or "Competition types",
                "family_label": row.get("family_label") or "",
                "live": sport_is_live(key),
                "competitions": counts.get(key, 0),
            }
        )
    features = [
        {
            "key": row["key"],
            "label": row["label"],
            "description": row["description"],
            "live": feature_is_live(row["key"]),
        }
        for row in FEATURES
    ]
    return {"features": features, "sports": sports}


class ReleaseUpdateSerializer(serializers.Serializer):
    kind = serializers.ChoiceField(choices=Release.Kind.choices)
    keys = serializers.ListField(child=serializers.CharField(max_length=80), min_length=1)
    live = serializers.BooleanField()

    def validate(self, attrs: dict) -> dict:
        if attrs["kind"] == Release.Kind.SPORT:
            known = set(PRESETS)
        else:
            known = {row["key"] for row in FEATURES}
        unknown = sorted(set(attrs["keys"]) - known)
        if unknown:
            raise serializers.ValidationError({"keys": f"Unknown: {', '.join(unknown[:5])}"})
        return attrs


class ReleaseAdminView(APIView):
    permission_classes = [IsPlatformAdmin]

    @extend_schema(tags=["Platform"], summary="Every sport and feature with its release state")
    def get(self, request: Request) -> Response:
        return Response(_catalogue())

    @extend_schema(
        tags=["Platform"],
        summary="Release or hide sports or features",
        request=ReleaseUpdateSerializer,
    )
    def post(self, request: Request) -> Response:
        serializer = ReleaseUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        set_live(data["kind"], list(dict.fromkeys(data["keys"])), data["live"], request.user)
        return Response(_catalogue())


def _competition_row(competition: Competition) -> dict:
    preset_key = (competition.settings_json or {}).get("preset") or ""
    preset = PRESETS.get(preset_key)
    return {
        "id": str(competition.id),
        "name": competition.name,
        "sport": competition.sport,
        "preset": preset_key,
        "preset_label": preset["label"] if preset else "",
        "sport_live": sport_is_live(preset_key) if preset else True,
        "status": competition.status,
        "is_private": competition.is_private,
        "platform_hidden": competition.platform_hidden,
        "owner": competition.owner.display_name or competition.owner.email,
        "participants": getattr(competition, "participant_total", 0),
        "created_at": competition.created_at.isoformat(),
    }


class CompetitionAdminListView(APIView):
    permission_classes = [IsPlatformAdmin]

    @extend_schema(tags=["Platform"], summary="Every competition, with its platform visibility")
    def get(self, request: Request) -> Response:
        rows = Competition.objects.select_related("owner").annotate(
            participant_total=Count("participants", distinct=True)
        )
        query = (request.query_params.get("search") or "").strip()
        if query:
            rows = rows.filter(
                Q(name__icontains=query)
                | Q(sport__icontains=query)
                | Q(owner__display_name__icontains=query)
                | Q(owner__email__icontains=query)
            )
        if request.query_params.get("hidden") in {"1", "true", "yes"}:
            rows = rows.filter(platform_hidden=True)
        rows = rows.order_by("-created_at")
        total = rows.count()
        return Response(
            {
                "count": total,
                "results": [_competition_row(row) for row in rows[:COMPETITION_LIMIT]],
            }
        )


class CompetitionVisibilitySerializer(serializers.Serializer):
    platform_hidden = serializers.BooleanField()


class CompetitionAdminDetailView(APIView):
    permission_classes = [IsPlatformAdmin]

    @extend_schema(
        tags=["Platform"],
        summary="Hide a competition from the public, or show it again",
        request=CompetitionVisibilitySerializer,
    )
    def patch(self, request: Request, pk: str) -> Response:
        competition = get_object_or_404(
            Competition.objects.select_related("owner").annotate(
                participant_total=Count("participants", distinct=True)
            ),
            pk=pk,
        )
        serializer = CompetitionVisibilitySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        competition.platform_hidden = serializer.validated_data["platform_hidden"]
        competition.save(update_fields=["platform_hidden", "updated_at"])
        return Response(_competition_row(competition))


CLEAR_PHRASE = "CLEAR ALL LEAGUES"


class ClearCompetitionsSerializer(serializers.Serializer):
    confirm = serializers.CharField()

    def validate_confirm(self, value: str) -> str:
        if value.strip() != CLEAR_PHRASE:
            raise serializers.ValidationError(f'Type "{CLEAR_PHRASE}" to confirm.')
        return value


class ClearCompetitionsView(APIView):
    permission_classes = [CanClearLeagues]

    @extend_schema(
        tags=["Platform"],
        summary="Delete every competition on the platform",
        description=f'Irreversible. The body must carry confirm: "{CLEAR_PHRASE}".',
        request=ClearCompetitionsSerializer,
        responses={200: dict},
    )
    def post(self, request: Request) -> Response:
        ClearCompetitionsSerializer(data=request.data).is_valid(raise_exception=True)
        from apps.competitions.reset import clear_all_competitions

        return Response({"cleared": clear_all_competitions(by=request.user)})


class PlatformAnalyticsView(APIView):
    permission_classes = [IsPlatformAdmin]

    @extend_schema(
        tags=["Platform"],
        summary="Staff dashboard totals, trends and breakdowns",
    )
    def get(self, request: Request) -> Response:
        from .analytics import build_analytics

        return Response(build_analytics(range_key=request.query_params.get("range")))


def _flag_param(raw: str | None) -> bool | None:
    if raw is None or raw == "":
        return None
    value = raw.strip().lower()
    if value in {"1", "true", "yes"}:
        return True
    if value in {"0", "false", "no"}:
        return False
    return None


def _iso(value) -> str | None:
    if value is None:
        return None
    return value.isoformat()


def _testing_account_filter() -> Q:
    """Demo accounts and placeholder email addresses used by testing and anonymised accounts."""
    from apps.competitions.demo import DEMO_EMAIL_DOMAIN

    return (
        Q(is_demo=True)
        | Q(email__iendswith=f"@{DEMO_EMAIL_DOMAIN}")
        | Q(email__iendswith="@example.com")
        | Q(email__iendswith=".example.com")
        | Q(email__iendswith=".invalid")
        | Q(email__iendswith="@invalid.fair-measure.local")
    )


def _account_row(user, *, memberships: int | None = None) -> dict:
    return {
        "id": str(user.id),
        "email": user.email,
        "display_name": user.display_name or "",
        "given_name": user.given_name or "",
        "family_name": user.family_name or "",
        "phone": user.phone or "",
        "city": user.city or "",
        "country": user.country or "",
        "is_active": bool(user.is_active),
        "is_staff": bool(user.is_staff),
        "is_demo": bool(getattr(user, "is_demo", False)),
        "email_verified": bool(user.email_verified),
        "date_joined": _iso(user.date_joined),
        "last_login": _iso(user.last_login),
        "memberships": (
            memberships
            if memberships is not None
            else getattr(user, "membership_total", 0)
        ),
    }


class AccountAdminListView(APIView):
    permission_classes = [IsPlatformAdmin]

    @extend_schema(
        tags=["Platform"],
        summary="Search accounts on the platform",
        parameters=[
            OpenApiParameter("q", str, description="Email, name or phone."),
            OpenApiParameter("category", str, description="real (default) | testing"),
            OpenApiParameter("active", str, description="1 | 0"),
            OpenApiParameter("staff", str, description="1 | 0"),
            OpenApiParameter("verified", str, description="1 | 0"),
            OpenApiParameter("page", int, description="1-based page."),
            OpenApiParameter("page_size", int, description=f"Max {ACCOUNT_PAGE_SIZE}."),
        ],
    )
    def get(self, request: Request) -> Response:
        rows = User.objects.annotate(membership_total=Count("memberships", distinct=True))
        category = (request.query_params.get("category") or "real").strip().lower()
        if category == "testing":
            rows = rows.filter(_testing_account_filter())
        elif category == "real":
            rows = rows.exclude(_testing_account_filter())
        else:
            return Response(
                {"error": {"code": "validation_error", "message": "Unknown account category.", "detail": None}},
                status=400,
            )
        query = (request.query_params.get("q") or "").strip()
        if query:
            rows = rows.filter(
                Q(email__icontains=query)
                | Q(display_name__icontains=query)
                | Q(given_name__icontains=query)
                | Q(family_name__icontains=query)
                | Q(phone__icontains=query)
            )
        active = _flag_param(request.query_params.get("active"))
        if active is not None:
            rows = rows.filter(is_active=active)
        staff = _flag_param(request.query_params.get("staff"))
        if staff is not None:
            rows = rows.filter(is_staff=staff)
        verified = _flag_param(request.query_params.get("verified"))
        if verified is not None:
            rows = rows.filter(email_verified=verified)

        rows = rows.order_by("-date_joined")
        total = rows.count()
        try:
            page = max(int(request.query_params.get("page") or 1), 1)
        except (TypeError, ValueError):
            page = 1
        try:
            page_size = min(
                max(int(request.query_params.get("page_size") or ACCOUNT_PAGE_SIZE), 1),
                ACCOUNT_PAGE_SIZE,
            )
        except (TypeError, ValueError):
            page_size = ACCOUNT_PAGE_SIZE
        start = (page - 1) * page_size
        page_rows = list(rows[start : start + page_size])
        return Response(
            {
                "count": total,
                "page": page,
                "page_size": page_size,
                "results": [_account_row(user) for user in page_rows],
            }
        )


class AccountAdminDetailView(APIView):
    permission_classes = [IsPlatformAdmin]

    @extend_schema(tags=["Platform"], summary="Delete a testing account")
    def delete(self, request: Request, pk: str) -> Response:
        from django.db import transaction
        from django.db.models import ProtectedError, RestrictedError

        def error(message: str, code: int) -> Response:
            return Response(
                {"error": {"code": "conflict" if code == 409 else "permission_denied",
                           "message": message, "detail": None}},
                status=code,
            )

        try:
            with transaction.atomic():
                user = get_object_or_404(User.objects.select_for_update(), pk=pk)
                if not User.objects.filter(_testing_account_filter(), pk=user.pk).exists():
                    return error("Only testing accounts can be deleted here.", 403)
                if user.pk == request.user.pk or is_platform_admin(user):
                    return error("Administrator accounts cannot be deleted here.", 403)
                user.delete()
        except (ProtectedError, RestrictedError):
            return error(
                "This testing account owns competitions or other linked records. "
                "Remove or transfer those records before deleting the account.",
                409,
            )
        return Response(status=204)

    @extend_schema(tags=["Platform"], summary="Account profile and competition memberships")
    def get(self, request: Request, pk: str) -> Response:
        user = get_object_or_404(
            User.objects.annotate(membership_total=Count("memberships", distinct=True)),
            pk=pk,
        )
        memberships = (
            Membership.objects.filter(user=user)
            .select_related("competition")
            .order_by("-created_at")[:100]
        )
        social = list(
            user.social_accounts.order_by("provider").values_list("provider", flat=True)
        )
        return Response(
            {
                **_account_row(user),
                "headline": user.headline or "",
                "bio": user.bio or "",
                "social_providers": social,
                "competitions": [
                    {
                        "id": str(row.competition_id),
                        "name": row.competition.name,
                        "role": row.role,
                        "joined_at": _iso(row.created_at),
                        "is_private": bool(row.competition.is_private),
                        "sport": row.competition.sport or "",
                    }
                    for row in memberships
                ],
            }
        )
