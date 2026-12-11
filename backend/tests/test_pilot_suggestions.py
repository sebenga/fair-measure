from __future__ import annotations

import pytest
from django.contrib.auth import get_user_model
from django.core import mail
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from apps.marketing.models import PilotSuggestion

pytestmark = pytest.mark.django_db

User = get_user_model()


@pytest.fixture
def admin_api(db) -> APIClient:
    admin = User.objects.create_user(
        email="pilot-admin@example.com", password="s3cret-password", display_name="Pilot Admin"
    )
    admin.is_staff = True
    admin.save()
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {AccessToken.for_user(admin)}")
    return client


def _open_pilot(admin_api):
    opened = admin_api.post(
        "/api/v1/platform/admin/releases",
        {"kind": "feature", "keys": ["pilot"], "live": True},
        format="json",
    )
    assert opened.status_code == 200, opened.data


def test_pilot_is_off_by_default_and_blocks_the_api(api, admin_api):
    assert api.get("/api/v1/platform/releases").data["features"]["pilot"] is False
    blocked = api.get("/api/v1/pilot/suggestions")
    assert blocked.status_code == 404

    _open_pilot(admin_api)
    assert api.get("/api/v1/platform/releases").data["features"]["pilot"] is True


def test_member_can_submit_and_list_own_suggestions(api, admin_api, other_user, settings):
    settings.EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
    settings.MARKETING_INBOX_EMAIL = "sebengamt@gmail.com"
    settings.PILOT_FEEDBACK_EMAIL = "sebengamt@gmail.com"
    mail.outbox.clear()
    _open_pilot(admin_api)
    invitee = APIClient()
    invitee.force_authenticate(user=other_user)

    created = invitee.post(
        "/api/v1/pilot/suggestions",
        {
            "kind": "functionality",
            "title": "Clearer team sheets",
            "body": "Make pending invites obvious on the match-day sheet.",
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    assert created.data["kind"] == "functionality"
    assert PilotSuggestion.objects.filter(user=other_user).count() == 1
    assert len(mail.outbox) == 1
    assert mail.outbox[0].to == ["sebengamt@gmail.com"]
    assert "Clearer team sheets" in mail.outbox[0].subject
    assert "match-day sheet" in mail.outbox[0].body
    assert other_user.email in mail.outbox[0].body

    mine = invitee.get("/api/v1/pilot/suggestions")
    assert mine.status_code == 200
    assert [row["title"] for row in mine.data] == ["Clearer team sheets"]

    scale = invitee.post(
        "/api/v1/pilot/suggestions",
        {
            "kind": "scaleup",
            "title": "School districts",
            "body": "Add a district roll-up for school leagues across a province.",
        },
        format="json",
    )
    assert scale.status_code == 201, scale.data
    assert len(mail.outbox) == 2
    assert mail.outbox[1].to == ["sebengamt@gmail.com"]
    assert "School districts" in mail.outbox[1].subject


def test_platform_admin_sees_every_suggestion(api, admin_api, other_user):
    _open_pilot(admin_api)
    PilotSuggestion.objects.create(
        user=other_user,
        kind=PilotSuggestion.Kind.SCALEUP,
        title="Broadcast boards",
        body="Live boards for community radio partners.",
    )

    listed = admin_api.get("/api/v1/pilot/admin/suggestions")
    assert listed.status_code == 200
    assert any(row["title"] == "Broadcast boards" for row in listed.data)

    member = APIClient()
    member.force_authenticate(user=other_user)
    assert member.get("/api/v1/pilot/admin/suggestions").status_code == 403
