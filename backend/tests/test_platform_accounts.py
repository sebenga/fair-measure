from __future__ import annotations

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from apps.accounts.models import SocialAccount
from apps.competitions.models import Competition, Membership
from apps.core.permissions import Role

pytestmark = pytest.mark.django_db

User = get_user_model()
LIST_URL = "/api/v1/platform/admin/accounts"


@pytest.fixture
def admin_api(db) -> APIClient:
    admin = User.objects.create_user(
        email="platform@example.com",
        password="s3cret-password",
        display_name="Platform",
    )
    admin.is_staff = True
    admin.save()
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {AccessToken.for_user(admin)}")
    return client


def test_non_admin_cannot_list_or_view_accounts(api, anon_api, user):
    assert api.get(LIST_URL).status_code == 403
    assert anon_api.get(LIST_URL).status_code in (401, 403)
    assert api.get(f"{LIST_URL}/{user.id}").status_code == 403


def test_admin_can_search_accounts_by_email_and_name(admin_api, user, other_user):
    user.given_name = "Thabo"
    user.family_name = "Molefe"
    user.phone = "+27821234567"
    user.save()
    other_user.display_name = "Quiet Guest"
    other_user.email_verified = True
    other_user.save()

    by_email = admin_api.get(LIST_URL, {"q": "owner@example"})
    assert by_email.status_code == 200
    emails = {row["email"] for row in by_email.data["results"]}
    assert user.email in emails
    assert other_user.email not in emails

    by_name = admin_api.get(LIST_URL, {"q": "Molefe"})
    assert by_name.status_code == 200
    assert {row["id"] for row in by_name.data["results"]} == {str(user.id)}

    by_phone = admin_api.get(LIST_URL, {"q": "2782123"})
    assert by_phone.status_code == 200
    assert by_phone.data["results"][0]["phone"] == "+27821234567"

    verified = admin_api.get(LIST_URL, {"verified": "1"})
    assert verified.status_code == 200
    assert {row["email"] for row in verified.data["results"]} == {other_user.email}


def test_admin_account_detail_includes_memberships_and_social(admin_api, user, other_user):
    competition = Competition.objects.create(
        name="Sandton Sunday",
        owner=user,
        sport="soccer",
        status=Competition.Status.ACTIVE,
    )
    Membership.objects.create(competition=competition, user=user, role=Role.OWNER)
    Membership.objects.create(competition=competition, user=other_user, role=Role.MEMBER)
    SocialAccount.objects.create(
        user=user,
        provider=SocialAccount.Provider.GOOGLE,
        provider_user_id="google-user-1",
    )

    detail = admin_api.get(f"{LIST_URL}/{user.id}")
    assert detail.status_code == 200
    assert detail.data["email"] == user.email
    assert detail.data["memberships"] == 1
    assert detail.data["social_providers"] == ["google"]
    assert "password" not in detail.data
    assert len(detail.data["competitions"]) == 1
    membership = detail.data["competitions"][0]
    assert membership["id"] == str(competition.id)
    assert membership["name"] == "Sandton Sunday"
    assert membership["role"] == Role.OWNER
    assert membership["sport"] == "soccer"
    assert membership["joined_at"]

    listed = admin_api.get(LIST_URL, {"q": user.email})
    assert listed.data["results"][0]["memberships"] == 1
