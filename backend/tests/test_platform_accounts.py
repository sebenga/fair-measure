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
        email="platform@fair-measure.com",
        password="s3cret-password",
        display_name="Platform",
    )
    admin.is_staff = True
    admin.save()
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {AccessToken.for_user(admin)}")
    return client


@pytest.fixture(autouse=True)
def real_account_emails(request):
    # These shared fixtures represent real accounts in account management tests.
    for name in ("user", "other_user"):
        if name in request.fixturenames:
            account = request.getfixturevalue(name)
            account.email = account.email.replace("@example.com", "@fair-measure.com")
            account.save(update_fields=["email"])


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

    by_email = admin_api.get(LIST_URL, {"q": "owner@fair-measure"})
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


def test_testing_accounts_are_separate_from_real_accounts(admin_api, user):
    testing = User.objects.create_user(
        email="guest@join.fair-measure.invalid", display_name="Category sample"
    )
    anonymised = User.objects.create_user(
        email="deleted@invalid.fair-measure.local", display_name="Category sample"
    )
    user.display_name = "Category sample"
    user.email_verified = True
    user.save()
    testing.email_verified = True
    testing.save()

    for params in ({}, {"category": "real"}, {"active": "1"}, {"verified": "1"},
                   {"q": "Category sample"}, {"q": "invalid"}):
        response = admin_api.get(LIST_URL, params)
        assert response.status_code == 200
        ids = {row["id"] for row in response.data["results"]}
        assert str(testing.id) not in ids
        assert str(anonymised.id) not in ids

    real = admin_api.get(LIST_URL, {"q": "Category sample"})
    assert [row["id"] for row in real.data["results"]] == [str(user.id)]
    assert real.data["count"] == 1

    result = admin_api.get(LIST_URL, {"category": "testing"})
    assert result.status_code == 200
    assert {row["id"] for row in result.data["results"]} == {str(testing.id), str(anonymised.id)}
    assert result.data["count"] == 2

    testing.email = "claimed@fair-measure.com"
    testing.save()
    claimed = admin_api.get(LIST_URL, {"q": "claimed@fair-measure.com"})
    assert [row["id"] for row in claimed.data["results"]] == [str(testing.id)]


def test_admin_can_delete_only_testing_accounts(admin_api, api, anon_api, user):
    testing = User.objects.create_user(email="delete@join.fair-measure.invalid")
    url = f"{LIST_URL}/{testing.id}"

    assert api.delete(url).status_code == 403
    assert anon_api.delete(url).status_code in (401, 403)
    assert admin_api.delete(f"{LIST_URL}/{user.id}").status_code == 403
    assert User.objects.filter(pk=user.id).exists()

    staff = User.objects.create_user(email="staff@example.invalid", is_staff=True)
    assert admin_api.delete(f"{LIST_URL}/{staff.id}").status_code == 403

    assert admin_api.delete(url).status_code == 204
    assert not User.objects.filter(pk=testing.id).exists()


def test_deleting_testing_account_preserves_owned_competition(admin_api):
    testing = User.objects.create_user(email="owner@example.invalid")
    competition = Competition.objects.create(name="Testing league", owner=testing, sport="soccer")

    response = admin_api.delete(f"{LIST_URL}/{testing.id}")

    assert response.status_code == 409
    assert User.objects.filter(pk=testing.id).exists()
    assert Competition.objects.filter(pk=competition.id).exists()


def test_demo_accounts_are_listed_only_as_testing(admin_api, user):
    flagged = User.objects.create_user(
        email="flagged@example.com", display_name="Demo category", is_demo=True, email_verified=True
    )
    domain = User.objects.create_user(
        email="legacy@fairmeasure.demo", display_name="Demo category", is_demo=False, email_verified=True
    )
    user.display_name = "Demo category"
    user.email_verified = True
    user.save()

    for params in ({"q": "Demo category"}, {"active": "1", "q": "Demo category"},
                   {"verified": "1", "q": "Demo category"}):
        real = admin_api.get(LIST_URL, params)
        assert real.status_code == 200
        assert [row["id"] for row in real.data["results"]] == [str(user.id)]
        assert real.data["count"] == 1

    testing = admin_api.get(LIST_URL, {"category": "testing", "q": "Demo category"})
    assert testing.status_code == 200
    assert {row["id"] for row in testing.data["results"]} == {str(flagged.id), str(domain.id)}
    assert testing.data["count"] == 2

    assert admin_api.delete(f"{LIST_URL}/{flagged.id}").status_code == 204
    assert not User.objects.filter(pk=flagged.id).exists()


def test_example_com_accounts_are_listed_only_as_testing(admin_api, user):
    example = User.objects.create_user(
        email="sample@example.com", display_name="Example category", email_verified=True
    )
    subdomain = User.objects.create_user(
        email="sub@mail.example.com", display_name="Example category", email_verified=True
    )
    similar = User.objects.create_user(
        email="similar@notexample.com", display_name="Example category", email_verified=True
    )

    for params in ({"q": "Example category"}, {"active": "1", "q": "Example category"},
                   {"verified": "1", "q": "Example category"}):
        real = admin_api.get(LIST_URL, params)
        assert real.status_code == 200
        assert [row["id"] for row in real.data["results"]] == [str(similar.id)]

    testing = admin_api.get(LIST_URL, {"category": "testing", "q": "Example category"})
    assert testing.status_code == 200
    assert {row["id"] for row in testing.data["results"]} == {str(example.id), str(subdomain.id)}
    assert testing.data["count"] == 2
