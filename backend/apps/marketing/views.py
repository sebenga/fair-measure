from __future__ import annotations

from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.releases.views import IsPlatformAdmin

from .models import PilotSuggestion, Placement
from .serializers import (
    EnquiryWriteSerializer,
    PilotSuggestionSerializer,
    PilotSuggestionWriteSerializer,
    PlacementSerializer,
)


class PlacementListView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(tags=["Marketing"], summary="Public commercial placements")
    def get(self, request: Request) -> Response:
        rows = Placement.objects.filter(active=True)
        audience = request.query_params.get("audience")
        slot = request.query_params.get("slot")
        if audience:
            rows = rows.filter(audience=audience)
        if slot:
            rows = rows.filter(slot=slot)
        return Response(PlacementSerializer(rows, many=True).data)


class EnquiryCreateView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(
        tags=["Marketing"],
        summary="Send a partnership enquiry or Contact Us message",
    )
    def post(self, request: Request) -> Response:
        serializer = EnquiryWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        enquiry = serializer.save()
        from .services import send_enquiry_email

        send_enquiry_email(enquiry)
        return Response({"ok": True}, status=status.HTTP_201_CREATED)


class PilotSuggestionListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=["Pilot"], summary="My pilot suggestions")
    def get(self, request: Request) -> Response:
        rows = PilotSuggestion.objects.filter(user=request.user).select_related("user")
        return Response(PilotSuggestionSerializer(rows, many=True).data)

    @extend_schema(tags=["Pilot"], summary="Submit a pilot suggestion")
    def post(self, request: Request) -> Response:
        serializer = PilotSuggestionWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        suggestion = serializer.save(user=request.user)
        from .services import send_pilot_suggestion_email

        send_pilot_suggestion_email(suggestion)
        return Response(
            PilotSuggestionSerializer(suggestion).data, status=status.HTTP_201_CREATED
        )


class PilotSuggestionAdminListView(APIView):
    permission_classes = [IsAuthenticated, IsPlatformAdmin]

    @extend_schema(tags=["Pilot"], summary="All pilot suggestions (platform admin)")
    def get(self, request: Request) -> Response:
        rows = PilotSuggestion.objects.select_related("user").all()[:200]
        return Response(PilotSuggestionSerializer(rows, many=True).data)
