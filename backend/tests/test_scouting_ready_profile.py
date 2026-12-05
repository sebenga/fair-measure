"""Scouting-ready athlete profile fields, search filters and POPIA-safe payloads."""

from __future__ import annotations

from datetime import date

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.scouting.models import Organisation, PlayerProfile, PlayerSport, ScoutingRole
from apps.scouting.sample import fill_sample_profile
from apps.scouting.search import player_level
from apps.scouting.serializers import ProfileCardSerializer, ScoutProfileSerializer
from apps.scouting.services import grant_role, scout_readiness

pytestmark = pytest.mark.django_db
User = get_user_model()


def _client(user) -> APIClient:
    client = APIClient()
    client.force_authenticate(user)
    return client


def _years_ago(years: int) -> date:
    today = date.today()
    return date(today.year - years, 3, 1)


def _ready_player(*, name="Thabo", district="City of Johannesburg", level="provincial"):
    user = User.objects.create_user(
        email=f"{name.lower()}@ready.test",
        password="pw-123456789",
        display_name=name,
        given_name=name,
        family_name="Molefe",
        date_of_birth=_years_ago(21),
        bio="Attacking midfielder.",
        headline="Gauteng attacking midfielder",
        avatar_url="https://example.com/a.jpg",
        id_number="9001015009087",
        phone="+27821234567",
        city="Johannesburg",
        country="South Africa",
        email_verified=True,
    )
    profile = PlayerProfile.objects.create(
        user=user,
        first_name=name,
        last_name="Molefe",
        date_of_birth=user.date_of_birth,
        gender_category="men",
        region="gauteng",
        district=district,
        city_town="Johannesburg",
        country="South Africa",
        headline="Gauteng attacking midfielder",
        school_or_club="Wits FC",
        bio=user.bio,
        visibility=PlayerProfile.Visibility.SCOUTS,
        achievements=[{"title": "Provincial U19 call-up", "year": 2023, "note": ""}],
    )
    PlayerSport.objects.create(
        profile=profile,
        sport="soccer",
        primary_position="attacking-midfield",
        level=level,
        is_primary=True,
    )
    fill_sample_profile(profile, gender="men", region="gauteng")
    return profile


def test_scout_role_defaults_to_unverified():
    org = Organisation.objects.create(name="Lions Academy", kind="academy")
    scout = User.objects.create_user(
        email="scout@ready.test", password="pw-123456789", display_name="Scout"
    )
    role = grant_role(scout, ScoutingRole.Role.SCOUT, organisation=org)
    assert role.verification_status == ScoutingRole.VerificationStatus.UNVERIFIED
    assert role.verified_at is None


def test_player_level_prefers_self_declared_sport_level():
    profile = _ready_player(level="national")
    assert player_level(profile) == "national"


def test_scout_payload_omits_private_pii_and_includes_region_fields():
    profile = _ready_player()
    payload = ScoutProfileSerializer(profile, context={"access": "scout"}).data
    assert "email" not in payload
    assert "phone" not in payload
    assert "id_number" not in payload
    assert "date_of_birth" not in payload
    assert payload["headline"] == "Gauteng attacking midfielder"
    assert payload["country"] == "South Africa"
    assert payload["district"] == "City of Johannesburg"
    assert payload["city_town"] == "Johannesburg"
    assert payload["achievements"][0]["title"] == "Provincial U19 call-up"
    assert payload["sports"][0]["level"] == "provincial"
    assert payload["contact"].startswith("Contact this player through Fair Measure")


def test_profile_card_exposes_open_to_scouting_and_location():
    profile = _ready_player()
    card = ProfileCardSerializer(profile).data
    assert card["headline"]
    assert card["city_town"] == "Johannesburg"
    assert card["district"] == "City of Johannesburg"
    assert card["open_to_scouting"] is True


def test_readiness_requires_headline_and_city_or_club():
    profile = _ready_player()
    profile.headline = ""
    profile.user.headline = ""
    profile.user.save(update_fields=["headline"])
    profile.city_town = ""
    profile.school_or_club = ""
    profile.teams.clear()
    profile.save()
    readiness = scout_readiness(profile)
    keys = {item["key"] for item in readiness["missing"]}
    assert "headline" in keys
    assert "city_or_club" in keys


def test_search_filters_by_district_and_declared_level(world_ready):
    scout, _visible, other = world_ready
    response = _client(scout).post(
        "/api/v1/scouting/search",
        {"filters": {"district": "johannesburg", "level": "provincial", "sport": "soccer"}},
        format="json",
    )
    assert response.status_code == 200
    ids = {row["id"] for row in response.data["results"]}
    assert str(_visible.id) in ids
    assert str(other.id) not in ids


def test_owner_can_patch_scouting_ready_fields():
    profile = _ready_player()
    response = _client(profile.user).patch(
        "/api/v1/scouting/profile",
        {
            "headline": "Cape Town centre-back",
            "country": "South Africa",
            "region": "western-cape",
            "district": "City of Cape Town",
            "city_town": "Khyleitsha",
            "achievements": [{"title": "Schools Week", "year": 2022, "note": "WP"}],
        },
        format="json",
    )
    assert response.status_code == 200
    profile.refresh_from_db()
    assert profile.headline == "Cape Town centre-back"
    assert profile.district == "City of Cape Town"
    assert profile.user.headline == "Cape Town centre-back"
    assert profile.achievements[0]["title"] == "Schools Week"


@pytest.fixture
def world_ready(db):
    org = Organisation.objects.create(name="Ready Org", kind="academy", region="gauteng")
    scout = User.objects.create_user(
        email="s@ready-world.test", password="pw-123456789", display_name="Scout"
    )
    grant_role(scout, ScoutingRole.Role.SCOUT, organisation=org)
    visible = _ready_player(name="Visible", district="City of Johannesburg", level="provincial")
    other = _ready_player(name="Other", district="eThekwini", level="school")
    other.region = "kwazulu-natal"
    other.save(update_fields=["region"])
    return scout, visible, other
