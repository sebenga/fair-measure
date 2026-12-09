"""Shareable invite links: a Fair Measure profile is required before joining."""

from __future__ import annotations

from datetime import timedelta

import pytest
from django.core import mail
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.competitions.models import CompetitionInviteLink, Membership
from apps.notifications.models import Notification

pytestmark = pytest.mark.django_db


def _token(url: str) -> str:
    return url.rsplit("/invite/", 1)[-1]


def _member_client(person: User) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=person)
    return client


def test_open_qr_requires_a_profile_and_stays_reusable(api, anon_api, competition, other_user):
    created = api.post(
        f"/api/v1/competitions/{competition.id}/invites",
        {"role": "scorer"},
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
    anonymous = anon_api.post(
        f"/api/v1/invites/open/{token}/join",
        {},
        format="json",
    )
    assert anonymous.status_code == 401
    assert anonymous.data["error"]["code"] == "profile_required"
    assert User.objects.count() == before

    joiner = _member_client(other_user)
    joined = joiner.post(f"/api/v1/invites/open/{token}/join", {}, format="json")
    assert joined.status_code == 200, joined.data
    assert joined.data["guest"] is False
    assert joined.data["role"] == "scorer"
    assert joined.data["competition_id"] == str(competition.id)
    member = Membership.objects.get(competition=competition, user=other_user)
    assert member.role == "scorer"

    # Open QR links stay reusable for the next person with a profile.
    another = User.objects.create_user(
        email="touchline@example.com", password="s3cret-password", display_name="Touchline"
    )
    again = _member_client(another).post(
        f"/api/v1/invites/open/{token}/join", {}, format="json"
    )
    assert again.status_code == 200, again.data
    assert Membership.objects.filter(competition=competition, user=another).exists()
    link = CompetitionInviteLink.objects.get(pk=created.data["id"])
    assert link.used_at is None

    back = joiner.get(f"/api/v1/invites/open/{token}")
    assert back.data["status"] == "joined"
    assert back.data["guest"] is False

    qr = anon_api.get("/api/v1/invites/open/qr.svg", {"url": created.data["url"]})
    assert qr.status_code == 200
    assert qr["Content-Type"].startswith("image/svg+xml")
    assert b"<svg" in qr.content


def test_email_invite_is_one_use_and_can_be_sent(api, competition, other_user):
    created = api.post(
        f"/api/v1/competitions/{competition.id}/invites",
        {
            "role": "player",
            "email": "invitee@example.com",
            "send_email": True,
            "expires_in_days": 3,
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    assert created.data["role"] == "player"
    assert created.data["email"] == "invitee@example.com"
    assert created.data["emailed"] is True
    assert len(mail.outbox) == 1
    assert "Fourways Winter League" in mail.outbox[0].subject
    assert "invitee@example.com" in mail.outbox[0].to
    assert "/invite/" in mail.outbox[0].body
    assert created.data["url"] in mail.outbox[0].body
    html = mail.outbox[0].alternatives[0][0]
    assert created.data["url"] in html
    assert "Open invite" in html
    assert "cid:invite-qr" in html

    link = CompetitionInviteLink.objects.get(pk=created.data["id"])
    assert link.role == "member"
    token = _token(created.data["url"])

    wrong = _member_client(other_user).post(
        f"/api/v1/invites/open/{token}/join", {}, format="json"
    )
    assert wrong.status_code == 400

    invitee = User.objects.create_user(
        email="invitee@example.com", password="s3cret-password", display_name="Invitee"
    )
    joined = _member_client(invitee).post(
        f"/api/v1/invites/open/{token}/join", {}, format="json"
    )
    assert joined.status_code == 200, joined.data
    assert Membership.objects.get(competition=competition, user=invitee).role == "member"

    reused = _member_client(invitee).post(
        f"/api/v1/invites/open/{token}/join", {}, format="json"
    )
    assert reused.status_code == 410
    assert reused.data["error"]["code"] == "invite_used"


def test_a_viewer_cannot_be_created_by_a_stranger(api, competition, other_user):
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
    joined = _member_client(other_user).post(
        f"/api/v1/invites/open/{token}/join", {}, format="json"
    )
    assert joined.status_code == 200, joined.data
    assert Membership.objects.get(competition=competition, user=other_user).role == "viewer"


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
        f"/api/v1/invites/open/{token}/join", {}, format="json"
    )
    assert blocked.status_code == 401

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
