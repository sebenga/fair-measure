"""Demo guest accounts are flagged, isolated from real comps, and wiped with demos."""

from __future__ import annotations

import pytest
from django.contrib.auth import get_user_model

from apps.competitions.models import Competition, Membership, Participant

User = get_user_model()
pytestmark = pytest.mark.django_db


def _make_demo(api):
    created = api.post(
        "/api/v1/competitions",
        {"name": "Demo board", "format": "league", "preset": "soccer"},
        format="json",
    )
    assert created.status_code == 201, created.data
    competition_id = created.data["id"]
    generated = api.post(f"/api/v1/competitions/{competition_id}/demo-league", {}, format="json")
    assert generated.status_code == 201, generated.data
    competition = Competition.objects.get(pk=competition_id)
    user_ids = list((competition.settings_json or {}).get("demo_league", {}).get("user_ids") or [])
    assert user_ids
    return competition, user_ids


def test_demo_users_are_flagged_as_demo_profiles(api):
    competition, user_ids = _make_demo(api)
    demos = list(User.objects.filter(id__in=user_ids))
    assert demos
    assert all(user.is_demo for user in demos)
    assert all(user.email.endswith("@fairmeasure.demo") for user in demos)
    assert all((user.headline or "").lower().find("demo") >= 0 for user in demos)


def test_demo_profiles_are_hidden_from_profile_picker(api):
    _competition, user_ids = _make_demo(api)
    listed = api.get("/api/v1/auth/profiles", {"page_size": 100})
    assert listed.status_code == 200
    rows = listed.data if isinstance(listed.data, list) else listed.data.get("results", listed.data)
    ids = {str(row["id"]) for row in rows}
    assert not set(user_ids) & ids


def test_clearing_demo_deletes_demo_profiles(api):
    competition, user_ids = _make_demo(api)
    assert User.objects.filter(id__in=user_ids, is_demo=True).exists()

    cleared = api.delete(f"/api/v1/competitions/{competition.id}/demo-league")
    assert cleared.status_code == 200, cleared.data
    assert not User.objects.filter(id__in=user_ids).exists()
    competition.refresh_from_db()
    assert competition.settings_json.get("demo_league") in (None, {})


def test_soft_deleting_demo_competition_deletes_demo_profiles(api):
    competition, user_ids = _make_demo(api)
    deleted = api.delete(f"/api/v1/competitions/{competition.id}")
    assert deleted.status_code in (200, 204), deleted.data
    assert not User.objects.filter(id__in=user_ids).exists()


def test_demo_profile_cannot_join_a_real_competition(api, user):
    demo_competition, user_ids = _make_demo(api)
    demo_user = User.objects.get(pk=user_ids[0])

    real = api.post(
        "/api/v1/competitions",
        {"name": "Real league", "format": "league", "preset": "soccer"},
        format="json",
    )
    assert real.status_code == 201, real.data
    real_id = real.data["id"]
    team = Participant.objects.create(
        competition_id=real_id, name="Home FC", kind=Participant.Kind.TEAM
    )

    refused = api.post(
        f"/api/v1/competitions/{real_id}/participants/{team.id}/picks",
        {"user": str(demo_user.id)},
        format="json",
    )
    assert refused.status_code == 400, refused.data
    assert "demo" in str(refused.data).lower()
    assert Membership.objects.filter(competition_id=real_id, user=demo_user).count() == 0
    # Demo competition still owns its guests.
    assert Membership.objects.filter(competition=demo_competition, user=demo_user).exists()
