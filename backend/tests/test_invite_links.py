"""Shareable invite links: a name is enough to join, and an account can come later."""

from __future__ import annotations

from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.competitions.models import CompetitionInviteLink, Membership
from apps.notifications.models import Notification

pytestmark = pytest.mark.django_db


def _token(url: str) -> str:
    return url.rsplit("/invite/", 1)[-1]


def test_an_organiser_creates_a_scorer_link_and_a_name_joins_without_an_account(
    api, anon_api, competition, user
):
    created = api.post(
        f"/api/v1/competitions/{competition.id}/invites",
        {"role": "scorer", "email": "bench@example.com"},
        format="json",
    )
    assert created.status_code == 201, created.data
    assert created.data["role"] == "scorer"
    assert created.data["status"] == "open"
    assert "/invite/" in created.data["url"]
    token = _token(created.data["url"])
    assert token == created.data["token"]

    preview = anon_api.get(f"/api/v1/invites/open/{token}")
    assert preview.status_code == 200
    assert preview.data["status"] == "open"
    assert preview.data["competition_name"] == "Fourways Winter League"
    assert preview.data["role"] == "scorer"

    before = User.objects.count()
    joined = anon_api.post(
        f"/api/v1/invites/open/{token}/join",
        {"name": "Thabo Moyo"},
        format="json",
    )
    assert joined.status_code == 200, joined.data
    assert joined.data["guest"] is True
    assert joined.data["user"]["display_name"] == "Thabo Moyo"
    assert joined.data["access"]
    assert User.objects.count() == before + 1
    member = Membership.objects.get(competition=competition, user__display_name="Thabo Moyo")
    assert member.role == "scorer"
    assert member.user.email.endswith("@join.fair-measure.invalid")

    again = APIClient().post(
        f"/api/v1/invites/open/{token}/join",
        {"name": "Someone Else"},
        format="json",
    )
    assert again.status_code == 410
    assert again.data["error"]["code"] == "invite_used"

    session = APIClient()
    session.credentials(HTTP_AUTHORIZATION=f"Bearer {joined.data['access']}")
    back = session.get(f"/api/v1/invites/open/{token}")
    assert back.data["status"] == "joined"
    assert back.data["guest"] is True

    claimed = session.post(
        "/api/v1/auth/claim",
        {"email": "thabo@example.com", "password": "pitch-side-88"},
        format="json",
    )
    assert claimed.status_code == 200, claimed.data
    assert claimed.data["user"]["email"] == "thabo@example.com"
    signed_in = APIClient().post(
        "/api/v1/auth/login",
        {"email": "thabo@example.com", "password": "pitch-side-88"},
        format="json",
    )
    assert signed_in.status_code == 200

    qr = anon_api.get("/api/v1/invites/open/qr.svg", {"url": created.data["url"]})
    assert qr.status_code == 200
    assert qr["Content-Type"].startswith("image/svg+xml")
    assert b"<svg" in qr.content
    assert user.email  # organiser still exists; the link did not require their invitee to


def test_a_player_link_stores_a_member_and_a_viewer_cannot_be_created_by_a_stranger(
    api, anon_api, competition, other_user
):
    created = api.post(
        f"/api/v1/competitions/{competition.id}/invites",
        {"role": "player", "phone": "0825550101", "expires_in_days": 3},
        format="json",
    )
    assert created.status_code == 201, created.data
    assert created.data["role"] == "player"
    link = CompetitionInviteLink.objects.get(pk=created.data["id"])
    assert link.role == "member"
    assert link.phone == "0825550101"

    stranger = APIClient()
    stranger.force_authenticate(user=other_user)
    refused = stranger.post(
        f"/api/v1/competitions/{competition.id}/invites",
        {"role": "viewer"},
        format="json",
    )
    assert refused.status_code == 403

    viewer = api.post(
        f"/api/v1/competitions/{competition.id}/invites",
        {"role": "viewer"},
        format="json",
    )
    assert viewer.status_code == 201
    token = _token(viewer.data["url"])
    joined = anon_api.post(
        f"/api/v1/invites/open/{token}/join",
        {"name": "Amahle Khumalo"},
        format="json",
    )
    assert joined.status_code == 200, joined.data
    assert Membership.objects.get(user__display_name="Amahle Khumalo").role == "viewer"


def test_an_expired_link_asks_the_organiser_for_a_new_one(api, anon_api, competition, user):
    created = api.post(
        f"/api/v1/competitions/{competition.id}/invites",
        {"role": "scorer"},
        format="json",
    )
    assert created.status_code == 201, created.data
    token = _token(created.data["url"])
    link = CompetitionInviteLink.objects.get(pk=created.data["id"])
    link.expires_at = timezone.now() - timedelta(hours=1)
    link.save(update_fields=["expires_at"])

    preview = anon_api.get(f"/api/v1/invites/open/{token}")
    assert preview.status_code == 200
    assert preview.data["status"] == "expired"
    blocked = anon_api.post(
        f"/api/v1/invites/open/{token}/join", {"name": "Late Arrival"}, format="json"
    )
    assert blocked.status_code == 410
    assert blocked.data["error"]["code"] == "invite_expired"
    assert not Membership.objects.filter(user__display_name="Late Arrival").exists()

    asked = anon_api.post(
        f"/api/v1/invites/open/{token}/request",
        {"name": "Late Arrival"},
        format="json",
    )
    assert asked.status_code == 200
    note = Notification.objects.get(user=user, kind="invite-link-requested")
    assert "Late Arrival" in note.title
    assert "new invite" in note.title

    assert anon_api.get("/api/v1/invites/open/not-a-real-token").status_code == 404
