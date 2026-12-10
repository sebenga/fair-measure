from __future__ import annotations

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from apps.competitions.demo import DEMO_EMAIL_DOMAIN
from apps.competitions.models import Competition, Membership
from apps.core.permissions import Role

pytestmark = pytest.mark.django_db

User = get_user_model()
URL = "/api/v1/platform/admin/analytics"


@pytest.fixture
def admin_api(db) -> APIClient:
    admin = User.objects.create_user(
        email="platform@example.com", password="s3cret-password", display_name="Platform"
    )
    admin.is_staff = True
    admin.save(update_fields=["is_staff"])
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {AccessToken.for_user(admin)}")
    return client


def test_analytics_forbidden_for_regular_user(api):
    assert api.get(URL).status_code == 403


def test_analytics_forbidden_when_anonymous(anon_api):
    assert anon_api.get(URL).status_code in (401, 403)


def test_analytics_shape_and_counts(admin_api, user):
    guest = User.objects.create_user(
        email=f"guest.abc@{DEMO_EMAIL_DOMAIN}",
        password="s3cret-password",
        display_name="Guest",
    )
    Competition.objects.create(
        name="Real league",
        owner=user,
        sport="soccer",
        status=Competition.Status.ACTIVE,
    )
    Competition.objects.create(
        name="Demo league",
        owner=guest,
        sport="soccer",
        status=Competition.Status.ACTIVE,
        settings_json={"demo_league": {"active": True, "kind": "soccer"}, "preset": "soccer"},
    )
    Membership.objects.create(
        competition=Competition.objects.get(name="Real league"),
        user=user,
        role=Role.OWNER,
    )
    user.last_login = timezone.now()
    user.save(update_fields=["last_login"])

    response = admin_api.get(f"{URL}?range=30d")
    assert response.status_code == 200
    body = response.data
    assert body["range"] == "30d"
    assert body["traffic"] == {"connected": False, "provider": None}
    assert "registrations" in body["series"]
    assert len(body["series"]["registrations"]) == 30

    totals = body["totals"]
    # admin + user (guest excluded)
    assert totals["users"]["lifetime"] >= 2
    assert totals["competitions_created"]["lifetime"] >= 2
    assert totals["competitions_active"]["lifetime"] >= 2
    assert totals["demos_started"]["lifetime"] >= 1
    assert totals["sign_ins"]["range"] >= 1

    kinds = {row["kind"]: row["count"] for row in body["tables"]["demos_by_kind"]}
    assert kinds.get("soccer", 0) >= 1
    assert body["tables"]["recent_registrations"]
    assert "@" in body["tables"]["recent_registrations"][0]["email_masked"]
    assert "***" in body["tables"]["recent_registrations"][0]["email_masked"]


def test_analytics_rejects_unknown_range_with_default(admin_api):
    response = admin_api.get(f"{URL}?range=banana")
    assert response.status_code == 200
    assert response.data["range"] == "30d"
    assert len(response.data["series"]["competitions"]) == 30
