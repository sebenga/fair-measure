"""Browser reports for the three funnel steps the server cannot see itself."""

from __future__ import annotations

from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from rest_framework.exceptions import ValidationError
from apps.core.funnel import (
    CLIENT_STEPS,
    OFFLINE_SYNC,
    SHARE_TABLE,
    STARTED,
    clean_token,
    record_funnel,
    record_started,
)
from apps.core.throttles import FunnelThrottle
from apps.fixtures.models import Fixture


def _token(value, *, required: bool = False, field: str) -> str:
    try:
        return clean_token(value, required=required)
    except ValueError:
        message = "Enter a short name." if required else "Use letters, numbers and underscores."
        if not str(value or "").strip() and required:
            message = "Choose where this step happened."
        raise ValidationError({field: message}) from None


class FunnelEventView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [FunnelThrottle]

    @extend_schema(tags=["Funnel"], summary="Record a client funnel step", request=None, responses={201: dict})
    def post(self, request: Request) -> Response:
        name = str(request.data.get("name") or "")
        if name not in CLIENT_STEPS:
            raise ValidationError({"name": "That step is recorded by the server."})
        entry_point = _token(request.data.get("entry_point"), field="entry_point")
        channel = _token(
            request.data.get("channel"),
            required=name == SHARE_TABLE,
            field="channel",
        )
        sport = str(request.data.get("sport") or "").strip()[:80]

        if name == STARTED:
            event = record_started(request.user, entry_point or "direct", sport=sport)
            return Response(_payload(event), status=201)

        from apps.competitions.views import visible_competitions

        if name == SHARE_TABLE:
            competition = get_object_or_404(
                visible_competitions(request.user), pk=request.data.get("competition_id")
            )
            event = record_funnel(
                SHARE_TABLE,
                competition=competition,
                entry_point=entry_point,
                channel=channel,
                actor=request.user,
            )
            return Response(_payload(event), status=201)

        raw_ids = request.data.get("fixture_ids") or []
        if not isinstance(raw_ids, list) or not raw_ids:
            raise ValidationError({"fixture_ids": "Name the matches that synced."})
        fixtures = Fixture.objects.filter(
            pk__in=raw_ids[:50],
            competition__in=visible_competitions(request.user),
        ).select_related("competition")
        seen: set = set()
        recorded = []
        for fixture in fixtures:
            if fixture.competition_id in seen:
                continue
            seen.add(fixture.competition_id)
            event = record_funnel(
                OFFLINE_SYNC,
                competition=fixture.competition,
                entry_point=entry_point,
                actor=request.user,
            )
            if event is not None:
                recorded.append(event)
        if not recorded:
            raise ValidationError({"fixture_ids": "Those matches are not on a league you can see."})
        return Response({"recorded": [_payload(event) for event in recorded]}, status=201)


def _payload(event) -> dict:
    return {
        "name": event.name,
        "competition_id": str(event.competition_id) if event.competition_id else None,
        "sport": event.sport,
        "entry_point": event.entry_point,
        "channel": event.channel,
        "occurred_at": event.occurred_at.isoformat(),
        "elapsed_ms": event.elapsed_ms,
    }
