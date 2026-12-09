"""Signed invite links: create one, look it up, join with a profile, ask for another."""

from __future__ import annotations

from django.http import HttpResponse
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.views import _token_payload

from .invites import (
    InviteClosed,
    assert_invite_target,
    create_invite_link,
    invite_absolute_url,
    invite_link_from_token,
    is_guest_account,
    join_invite_link,
    link_status,
    public_role,
    request_fresh_link,
    sign_invite_link,
)
from .models import CompetitionInviteLink

CLOSED = {
    "expired": (
        "invite_expired",
        "This invite has expired. Ask the organiser for a new link.",
    ),
    "used": (
        "invite_used",
        "This invite has already been used. Ask the organiser for a new link.",
    ),
}


def link_payload(link: CompetitionInviteLink, request: Request) -> dict:
    token = sign_invite_link(link)
    days = max(1, round((link.expires_at - link.created_at).total_seconds() / 86400))
    return {
        "id": str(link.id),
        "role": public_role(link.role),
        "email": link.email,
        "phone": link.phone,
        "expires_in_days": days,
        "expires_at": link.expires_at,
        "token": token,
        "url": invite_absolute_url(request, token),
        "status": "open",
    }


def preview_payload(link: CompetitionInviteLink, request: Request) -> dict:
    viewer = request.user
    state = link_status(link, viewer=viewer)
    guest = bool(
        state == "joined"
        and getattr(viewer, "is_authenticated", False)
        and is_guest_account(viewer)
    )
    invited_by = ""
    if link.created_by_id:
        invited_by = link.created_by.get_full_name()
    return {
        "status": state,
        "role": public_role(link.role),
        "competition_id": str(link.competition_id),
        "competition_name": link.competition.name,
        "invited_by_name": invited_by,
        "expires_at": link.expires_at,
        "guest": guest,
    }


def closed_response(state: str) -> Response:
    code, message = CLOSED.get(state, ("invite_used", "This invite can no longer be used."))
    return Response(
        {"error": {"code": code, "message": message}},
        status=status.HTTP_410_GONE,
    )


def _parse_invite_fields(request: Request) -> dict:
    role = str(request.data.get("role") or "").strip().lower()
    if role not in {"scorer", "player", "viewer"}:
        raise ValidationError({"role": "Choose scorer, player or viewer."})
    days = request.data.get("expires_in_days", None)
    if days in ("", None):
        days = None
    else:
        try:
            days = int(days)
        except (TypeError, ValueError) as exc:
            raise ValidationError({"expires_in_days": "Enter a number of days."}) from exc
    email = str(request.data.get("email") or "").strip()
    if email:
        from django.core.exceptions import ValidationError as DjangoValidationError
        from django.core.validators import validate_email

        try:
            validate_email(email)
        except DjangoValidationError as exc:
            raise ValidationError({"email": "Enter a valid email address."}) from exc
    return {
        "role": role,
        "email": email,
        "phone": str(request.data.get("phone") or ""),
        "expires_in_days": days,
    }


def create_invite_link_response(request: Request, competition) -> Response:
    fields = _parse_invite_fields(request)
    link = create_invite_link(
        competition,
        role=fields["role"],
        by=request.user,
        email=fields["email"],
        phone=fields["phone"],
        expires_in_days=fields["expires_in_days"],
    )
    send = bool(request.data.get("send_email"))
    if send:
        if not fields["email"]:
            raise ValidationError({"email": "Enter an email address to send this invite."})
        from .invites import send_invite_email

        send_invite_email(link, request=request)
    payload = link_payload(link, request)
    if send:
        payload["emailed"] = True
    return Response(payload, status=status.HTTP_201_CREATED)


class InviteLinkPreviewView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(tags=["Members"], summary="Read an invite link without using it")
    def get(self, request: Request, token: str) -> Response:
        link = invite_link_from_token(token)
        return Response(preview_payload(link, request))


class InviteLinkJoinView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(
        tags=["Members"],
        summary="Join with a Fair Measure profile. Sign in or register first.",
    )
    def post(self, request: Request, token: str) -> Response:
        if not getattr(request.user, "is_authenticated", False):
            return Response(
                {
                    "error": {
                        "code": "profile_required",
                        "message": (
                            "Create a Fair Measure profile (or sign in), then open this invite again."
                        ),
                    }
                },
                status=status.HTTP_401_UNAUTHORIZED,
            )
        try:
            link, user, guest = join_invite_link(
                token, str(request.data.get("name") or ""), request.user
            )
        except InviteClosed as closed:
            return closed_response(closed.status)
        payload = _token_payload(user)
        payload["guest"] = guest
        payload["role"] = public_role(link.role)
        payload["competition_id"] = str(link.competition_id)
        payload["competition_name"] = link.competition.name
        return Response(payload)


class InviteLinkRequestView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(tags=["Members"], summary="Ask the organiser for a fresh invite link")
    def post(self, request: Request, token: str) -> Response:
        request_fresh_link(token, str(request.data.get("name") or ""))
        return Response(
            {"detail": "The organiser has been asked for a new link."},
            status=status.HTTP_200_OK,
        )


class InviteLinkQrView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(tags=["Members"], summary="QR code for an invite link")
    def get(self, request: Request) -> Response:
        import io

        import segno

        target = assert_invite_target(str(request.query_params.get("url") or ""))
        buffer = io.BytesIO()
        segno.make(target, error="m").save(buffer, kind="svg", scale=6, border=2, dark="#0b1220")
        return HttpResponse(buffer.getvalue(), content_type="image/svg+xml")
