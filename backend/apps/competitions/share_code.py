"""A QR code for the public table page, so a shared image can be scanned."""

from __future__ import annotations

import io
from urllib.parse import urlparse
from uuid import UUID

from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.views import APIView

from .views import visible_competitions


def public_table_url(raw: str, competition_id: UUID) -> str:
    """Accept only an absolute link whose path is this competition's public table."""

    parsed = urlparse(raw.strip())
    expected = f"/competitions/{competition_id}/table"
    if parsed.scheme not in {"http", "https"} or parsed.netloc == "":
        raise ValidationError({"url": "Send the public table link."})
    if parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValidationError({"url": "Send the public table link."})
    if parsed.path.rstrip("/") != expected:
        raise ValidationError({"url": "That link is not this competition's table."})
    return parsed.geturl()


class CompetitionShareCodeView(APIView):
    """PNG QR of the logged-out table page. Private leagues have no public code."""

    permission_classes = [AllowAny]

    @extend_schema(
        tags=["Competitions"],
        summary="QR code for the public table",
        parameters=[OpenApiParameter("url", str, required=True)],
        responses={(200, "image/png"): bytes},
    )
    def get(self, request: Request, competition_pk) -> HttpResponse:
        import segno

        competition = get_object_or_404(
            visible_competitions(request.user),
            pk=competition_pk,
        )
        if competition.is_private:
            raise ValidationError({"url": "A private league has no public table link."})
        target = public_table_url(str(request.query_params.get("url") or ""), competition.id)
        buffer = io.BytesIO()
        segno.make(target, error="m").save(buffer, kind="png", scale=8, border=2, dark="#10231c")
        return HttpResponse(buffer.getvalue(), content_type="image/png")
