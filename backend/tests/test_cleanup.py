"""Clean & Proud Challenge: template, scoring, thresholds, verification, permissions."""

from __future__ import annotations

import json
from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from apps.cleanup.models import (
    Badge,
    BadgeAward,
    Challenge,
    ChallengeTemplate,
    CheckIn,
    CleanupEvent,
    ScoreAudit,
    Threshold,
    Volunteer,
)
from apps.cleanup.scoring import Scoreboard, metres_between, stretch_target
from apps.media_assets.models import MediaAsset

User = get_user_model()
BASE = "/api/v1/cleanup/competitions"
# Two points about 50 m apart in Soweto, and one about 2 km away.
SPOT = {"latitude": "-26.267000", "longitude": "27.858000"}
NEARBY = {"latitude": "-26.267300", "longitude": "27.858300"}
FAR = {"latitude": "-26.285000", "longitude": "27.858000"}


def client_for(user) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def photo(owner) -> str:
    asset = MediaAsset.objects.create(
        owner=owner,
        kind=MediaAsset.Kind.IMAGE,
        status=MediaAsset.Status.READY,
        storage_key="https://example.com/photo.jpg",
    )
    return str(asset.id)


@pytest.fixture
def manager(db):
    return User.objects.create_user(
        email="captain@example.com", password="s3cret-password", display_name="Captain"
    )


@pytest.fixture
def judge(db):
    return User.objects.create_user(
        email="judge@example.com", password="s3cret-password", display_name="Judge"
    )


@pytest.fixture
def cid(api) -> str:
    """A public challenge, already in the clean-up phase."""

    created = api.post(
        "/api/v1/cleanup/challenges",
        {"name": "Ward 12 Clean & Proud", "area": "Ward 12, Soweto"},
        format="json",
    )
    assert created.status_code == 201, created.data
    competition_id = created.data["challenge"]["competition_id"]
    moved = api.patch(f"{BASE}/{competition_id}/challenge", {"phase": "cleanups"}, format="json")
    assert moved.status_code == 200, moved.data
    return competition_id


def register(client, cid: str, name: str, **extra) -> str:
    body = {
        "name": name,
        "school_name": "Orlando High",
        "community_partner": "Orlando Residents",
        **extra,
    }
    response = client.post(f"{BASE}/{cid}/teams", body, format="json")
    assert response.status_code == 201, response.data
    return response.data["team"]["id"]


@pytest.fixture
def team_id(cid, manager) -> str:
    return register(client_for(manager), cid, "Orlando Eagles")


def start_event(client, cid: str, team_id: str, **extra) -> str:
    body = {
        "title": "Saturday clean-up",
        "starts_at": timezone.now().isoformat(),
        "site_name": "Corner of Vilakazi and Ngakane",
        **SPOT,
        **extra,
    }
    response = client.post(f"{BASE}/{cid}/teams/{team_id}/events", body, format="json")
    assert response.status_code == 201, response.data
    return response.data["id"]


def check_in(client, cid: str, event_id: str, people: list[dict]):
    return client.post(f"{BASE}/{cid}/events/{event_id}/checkins", {"people": people}, format="json")


def verified_event(api, owner, cid: str, team_id: str, people: list[dict], **extra) -> str:
    """Log, check in, add the group photo, submit, and have the organiser verify."""

    client = client_for(owner)
    event_id = start_event(client, cid, team_id, **extra)
    assert check_in(client, cid, event_id, people).status_code == 201
    patched = client.patch(
        f"{BASE}/{cid}/events/{event_id}", {"group_photo_id": photo(owner)}, format="json"
    )
    assert patched.status_code == 200, patched.data
    assert client.post(f"{BASE}/{cid}/events/{event_id}/submit").status_code == 200
    reviewed = api.post(
        f"{BASE}/{cid}/events/{event_id}/review", {"decision": "approve"}, format="json"
    )
    assert reviewed.status_code == 200, reviewed.data
    return event_id


def people(count: int, prefix: str = "Volunteer") -> list[dict]:
    return [{"name": f"{prefix} {index + 1}"} for index in range(count)]


def score_of(api, cid: str, team_id: str) -> dict:
    board = api.get(f"{BASE}/{cid}/leaderboard").data
    return next(row for row in board["overall"] if row["team_id"] == team_id)


# -- template ---------------------------------------------------------------


def test_default_template_is_seeded_with_the_published_rules(db):
    template = ChallengeTemplate.objects.get(key="clean-and-proud")
    assert template.is_default
    categories = {item["key"]: item for item in template.config["categories"]}
    assert {key: item["weight"] for key, item in categories.items()} == {
        "area": 20,
        "recyclables": 20,
        "participation": 15,
        "cooperation": 10,
        "lasting": 15,
        "presentation": 10,
        "creativity": 10,
    }
    assert sum(item["weight"] for item in categories.values()) == 100
    assert categories["recyclables"]["scaling"] == "direct"
    caps = {rule["key"]: rule["points_cap"] for rule in categories["recyclables"]["rules"]}
    assert caps == {"kg": 16, "sorted": 4}
    assert template.config["team_size_min"] == 5 and template.config["team_size_max"] == 15
    assert template.config["minimum_targets"] == {"teams": 10, "participants": 150}
    assert {item["kind"] for item in categories.values()} == {"measured", "judged"}


def test_creating_from_the_template_copies_rules_and_defaults_the_season(api, cid):
    challenge = Challenge.objects.get(competition_id=cid)
    assert challenge.area == "Ward 12, Soweto"
    competition = challenge.competition
    assert competition.settings_json["preset"] == "clean_and_proud"
    assert competition.ends_on - competition.starts_on == timedelta(weeks=6)

    setup = api.get(f"{BASE}/{cid}/scoring").data
    assert setup["total_weight"] == 100
    assert len(setup["categories"]) == 7
    names = {badge["name"] for badge in setup["badges"]}
    assert names == {
        "First Clean-Up",
        "100 kg Recycled",
        "500 kg Recycled",
        "School + Community Partnership",
        "Area Transformed",
        "Lasting Legacy",
    }
    assert next(badge["awarded_by"] for badge in setup["badges"] if badge["key"] == "area-transformed") == "judges"
    awards = {award["name"] for award in api.get(f"{BASE}/{cid}/leaderboard").data["awards"]}
    assert awards == {
        "Overall winner",
        "Best Transformation",
        "Most Recycled",
        "Most Creative",
        "Best School-Community Partnership",
    }
    home = api.get(f"{BASE}/{cid}/home").data
    people_counter = next(row for row in home["counters"] if row["key"] == "participants")
    assert people_counter["minimum"] == 150 and people_counter["target"] == 150
    assert home["milestones"][0]["key"] == "volunteers-50" and home["milestones"][0]["reached"] is False
    measures = {item["key"]: item for item in home["measures"]}
    assert [item["points"] for item in home["measures"]] == [20, 20, 15, 10, 15, 10, 10]
    assert all(item["id"] for item in home["measures"])
    assert "same GPS spot" in measures["area"]["how"]
    assert "stopping at 16" in measures["recyclables"]["how"]


def test_the_standard_create_endpoint_also_builds_a_challenge(api):
    created = api.post(
        "/api/v1/competitions",
        {"name": "Via the normal form", "preset": "clean_and_proud", "format": "league"},
        format="json",
    )
    assert created.status_code == 201, created.data
    home = api.get(f"{BASE}/{created.data['id']}/home")
    assert home.status_code == 200
    assert home.data["challenge"]["phase"] == "registration"


def test_create_form_can_edit_the_starter_measures(api):
    created = api.post(
        "/api/v1/competitions",
        {
            "name": "Edited measures",
            "preset": "clean_and_proud",
            "format": "league",
            "scoring_categories": [
                {
                    "name": "Area transformed",
                    "code": "area",
                    "points": "18",
                    "description": "Before and after from the same spot.",
                    "affects_score": True,
                },
                {
                    "name": "Water saving",
                    "points": "8",
                    "description": "A team shows a new way to save water.",
                    "affects_score": True,
                },
            ],
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    detail = api.get(f"/api/v1/competitions/{created.data['id']}").data
    measures = {item["code"]: item for item in detail["scoring_categories"]}
    assert set(measures) == {"area", "water-saving"}
    assert float(measures["area"]["points"]) == 18
    assert measures["area"]["description"] == "Before and after from the same spot."
    assert float(measures["water-saving"]["points"]) == 8
    assert "creativity" not in measures


# -- scoring ----------------------------------------------------------------


def test_people_only_count_once_the_event_is_verified(api, cid, team_id, manager):
    client = client_for(manager)
    event_id = start_event(client, cid, team_id)
    assert check_in(client, cid, event_id, people(5)).status_code == 201
    assert api.get(f"{BASE}/{cid}/home").data["totals"]["participants"] == 0

    # No group photo, no submission.
    refused = client.post(f"{BASE}/{cid}/events/{event_id}/submit")
    assert refused.status_code == 400
    assert "group_photo" in refused.data["error"]["detail"]

    client.patch(f"{BASE}/{cid}/events/{event_id}", {"group_photo_id": photo(manager)}, format="json")
    assert client.post(f"{BASE}/{cid}/events/{event_id}/submit").status_code == 200
    assert api.get(f"{BASE}/{cid}/home").data["totals"]["participants"] == 0

    api.post(f"{BASE}/{cid}/events/{event_id}/review", {"decision": "approve"}, format="json")
    totals = api.get(f"{BASE}/{cid}/home").data["totals"]
    assert totals["participants"] == 5
    assert totals["hours"] == 10.0
    assert totals["events"] == 1


def test_the_same_person_at_two_events_is_one_participant(api, cid, team_id, manager):
    verified_event(api, manager, cid, team_id, people(5))
    verified_event(api, manager, cid, team_id, people(6), title="Second clean-up")
    row = score_of(api, cid, team_id)
    assert row["participants"] == 6
    assert row["hours"] == 22.0


def test_a_fuller_team_scores_more_until_the_roster_is_full(api, cid, manager, other_user):
    captain = client_for(manager)
    big = register(captain, cid, "Full turnout")
    small = register(client_for(other_user), cid, "Small turnout")
    draft = start_event(captain, cid, big)
    assert check_in(captain, cid, draft, people(15)).status_code == 201
    refused = check_in(captain, cid, draft, [{"name": "One too many"}])
    assert refused.status_code == 400
    assert "15" in json.dumps(refused.data)

    verified_event(api, manager, cid, big, people(15))
    verified_event(api, other_user, cid, small, people(5))

    board = Scoreboard(Challenge.objects.get(competition_id=cid))
    big_row, small_row = board.row_for(big), board.row_for(small)
    # 15 people plus two hours each at a quarter point. The smaller team is the same shape.
    assert big_row["categories"]["participation"]["raw"] == 22.5
    assert small_row["categories"]["participation"]["raw"] == 7.5
    assert big_row["categories"]["participation"]["score"] == 15.0
    assert small_row["categories"]["participation"]["score"] == 5.0
    assert big_row["rank"] == 1 and small_row["rank"] == 2

    # Hours can still overtake a full roster: a long clean-up by the smaller team.
    verified_event(
        api, other_user, cid, small, people(5), title="All day", duration_minutes=14 * 60
    )
    assert score_of(api, cid, small)["rank"] == 1


def test_direct_scaling_counts_raw_points(api, cid, team_id, manager):
    verified_event(api, manager, cid, team_id, people(5))
    setup = api.get(f"{BASE}/{cid}/scoring").data
    participation = next(item for item in setup["categories"] if item["key"] == "participation")
    api.patch(
        f"{BASE}/{cid}/categories/{participation['id']}", {"scaling": "direct"}, format="json"
    )
    # Five people and ten hours, counted as typed rather than scaled to the weight.
    assert score_of(api, cid, team_id)["scores"]["participation"] == 7.5


def test_a_threshold_bonus_unlocks_a_badge_and_follows_edits(api, cid, team_id, manager):
    badge = api.post(
        f"{BASE}/{cid}/badges",
        {"name": "Five out", "metric": "", "value": "0"},
        format="json",
    )
    assert badge.status_code == 201, badge.data
    badge_id = next(item["id"] for item in badge.data["badges"] if item["name"] == "Five out")
    participation = next(
        item for item in api.get(f"{BASE}/{cid}/scoring").data["categories"] if item["key"] == "participation"
    )
    added = api.post(
        f"{BASE}/{cid}/categories/{participation['id']}/thresholds",
        {"metric": "verified_participant", "value": "5", "bonus_points": "2", "badge_id": badge_id},
        format="json",
    )
    assert added.status_code == 201, added.data
    verified_event(api, manager, cid, team_id, people(5))
    team = api.get(f"{BASE}/{cid}/teams/{team_id}").data
    earned = {item["name"] for item in team["badges"] if item["earned"]}
    assert "Five out" in earned and "First Clean-Up" in earned
    lines = next(item for item in team["score"]["categories"] if item["key"] == "participation")["lines"]
    assert any(line["bonus"] and line["points"] == 2.0 for line in lines)

    threshold = Threshold.objects.get(category__challenge__competition_id=cid, value=5)
    changed = api.patch(
        f"{BASE}/{cid}/thresholds/{threshold.id}", {"value": "8", "bonus_points": "2"}, format="json"
    )
    assert changed.status_code == 200, changed.data
    assert not BadgeAward.objects.filter(team_id=team_id, badge__name="Five out").exists()
    assert ScoreAudit.objects.filter(challenge__competition_id=cid, action="threshold.updated").exists()


def test_recycling_needs_proof_and_counts_after_approval(api, cid, team_id, manager):
    client = client_for(manager)
    url = f"{BASE}/{cid}/teams/{team_id}/recycling"
    assert client.post(url, {"material": "plastic", "kg": "40"}, format="json").status_code == 400
    assert (
        client.post(
            url, {"material": "gold", "kg": "40", "proof_id": photo(manager)}, format="json"
        ).status_code
        == 400
    )
    entries = [
        client.post(
            url,
            {"material": material, "kg": kg, "is_sorted": is_sorted, "proof_id": photo(manager)},
            format="json",
        )
        for material, kg, is_sorted in (("plastic", "70", True), ("glass", "40.5", False))
    ]
    assert all(entry.status_code == 201 for entry in entries)
    assert api.get(f"{BASE}/{cid}/home").data["totals"]["recycled_kg"] == 0

    # Rejecting needs a reason the team can act on.
    glass = entries[1].data["id"]
    assert (
        api.post(f"{BASE}/{cid}/recycling/{glass}/review", {"decision": "reject"}, format="json").status_code
        == 400
    )
    for entry in entries:
        approved = api.post(
            f"{BASE}/{cid}/recycling/{entry.data['id']}/review", {"decision": "approve"}, format="json"
        )
        assert approved.status_code == 200, approved.data

    totals = api.get(f"{BASE}/{cid}/home").data["totals"]
    assert totals["recycled_kg"] == 110.5
    assert {item["key"]: item["kg"] for item in totals["materials"]}["plastic"] == 70.0
    team = api.get(f"{BASE}/{cid}/teams/{team_id}").data
    recyclables = next(item for item in team["score"]["categories"] if item["key"] == "recyclables")
    # 1 point per kg up to 16, plus a quarter point per sorted kg up to 4.
    assert recyclables["raw"] == 20.0
    assert any(line["capped"] for line in recyclables["lines"])
    earned = {badge["key"] for badge in team["badges"] if badge["earned"]}
    assert "recycled-100" in earned and "recycled-500" not in earned


def submit_site_photo(client, cid, team_id, owner, kind, when, where=SPOT, **extra):
    return client.post(
        f"{BASE}/{cid}/teams/{team_id}/evidence",
        {
            "kind": kind,
            "media_id": photo(owner),
            "site_name": "Taxi rank verge",
            "captured_at": when.isoformat(),
            **where,
            **extra,
        },
        format="json",
    )


def approve(api, cid, evidence_id):
    response = api.post(
        f"{BASE}/{cid}/evidence/{evidence_id}/review", {"decision": "approve"}, format="json"
    )
    assert response.status_code == 200, response.data


def test_a_site_counts_with_matching_before_and_after_photos(api, cid, team_id, manager):
    client = client_for(manager)
    now = timezone.now()

    # An after photo needs a before photo of the same spot first.
    early = submit_site_photo(client, cid, team_id, manager, "after", now)
    assert early.status_code == 400

    before = submit_site_photo(client, cid, team_id, manager, "before", now - timedelta(days=7))
    assert before.status_code == 201, before.data
    approve(api, cid, before.data["id"])
    assert api.get(f"{BASE}/{cid}/home").data["totals"]["sites"] == 0

    # Taken two kilometres away: approved, but it does not prove the same spot.
    wrong_place = submit_site_photo(client, cid, team_id, manager, "after", now, FAR)
    approve(api, cid, wrong_place.data["id"])
    assert api.get(f"{BASE}/{cid}/home").data["totals"]["sites"] == 0

    after = submit_site_photo(client, cid, team_id, manager, "after", now, NEARBY)
    assert api.get(f"{BASE}/{cid}/home").data["totals"]["sites"] == 0  # still pending
    approve(api, cid, after.data["id"])

    home = api.get(f"{BASE}/{cid}/home").data
    assert home["totals"]["sites"] == 1
    assert home["sites"][0]["cleaned"] is True
    gallery = api.get(f"{BASE}/{cid}/gallery").data
    assert len(gallery["transformations"]) == 1
    assert gallery["transformations"][0]["distance_m"] < 150
    assert score_of(api, cid, team_id)["scores"]["area"] == 20.0


def test_before_and_after_photos_need_gps_and_a_time(api, cid, team_id, manager):
    response = client_for(manager).post(
        f"{BASE}/{cid}/teams/{team_id}/evidence",
        {"kind": "before", "media_id": photo(manager), "site_name": "Park"},
        format="json",
    )
    assert response.status_code == 400
    body = json.dumps(response.data)
    assert "latitude" in body and "captured_at" in body


def test_an_after_photo_dated_before_the_before_photo_does_not_count(api, cid, team_id, manager):
    client = client_for(manager)
    now = timezone.now()
    before = submit_site_photo(client, cid, team_id, manager, "before", now)
    after = submit_site_photo(client, cid, team_id, manager, "after", now - timedelta(days=1), NEARBY)
    approve(api, cid, before.data["id"])
    approve(api, cid, after.data["id"])
    assert api.get(f"{BASE}/{cid}/home").data["totals"]["sites"] == 0


def test_young_people_elders_cooperation_and_lasting_impact(api, cid, manager):
    client = client_for(manager)
    team_id = register(
        client,
        cid,
        "Thabo Primary",
        team_type="school",
        school_name="Thabo Primary",
        community_partner="Ward 12 Residents",
    )
    verified_event(
        api,
        manager,
        cid,
        team_id,
        [
            {"name": "Mr Dube", "group": "educator"},
            {"name": "Gogo Zulu", "group": "resident", "age_band": "elder"},
            {"name": "Lerato", "group": "learner", "is_minor": True, "guardian_consent": True, "guardian_name": "Mrs M"},
            {"name": "Aunt Thembi", "group": "resident"},
            {"name": "Uncle Vusi", "group": "resident"},
        ],
        is_joint=True,
        partner_name="Ward 12 Residents",
        ward_support=True,
        ward_support_note="Cllr Nkosi attended",
    )
    url = f"{BASE}/{cid}/teams/{team_id}/evidence"
    submitted = [
        client.post(url, body, format="json")
        for body in (
            {"kind": "social_post", "link": "https://social.example/p/1"},
            {"kind": "household_signup", "quantity": "12", "media_id": photo(manager)},
            {"kind": "lasting_project", "media_id": photo(manager), "caption": "Bin station at the taxi rank"},
            {"kind": "monthly_commitment", "caption": "First Saturday of every month"},
        )
    ]
    assert [item.status_code for item in submitted] == [201, 201, 201, 201]
    # The same post cannot be claimed twice.
    again = client.post(url, {"kind": "social_post", "link": "https://social.example/p/1"}, format="json")
    assert again.status_code == 400
    for item in submitted:
        approve(api, cid, item.data["id"])

    team = api.get(f"{BASE}/{cid}/teams/{team_id}").data
    raw = {item["key"]: item["raw"] for item in team["score"]["categories"]}
    # Five people, ten hours, one young person and one elder. Sign-ups do not add.
    assert raw["participation"] == 8.5
    # Joint event 3, learners with residents 2, ward support 2, partnership 5.
    assert raw["cooperation"] == 12.0
    assert raw["lasting"] == 15.0
    earned = {badge["key"] for badge in team["badges"] if badge["earned"]}
    assert {"partnership", "lasting-legacy"} <= earned


def test_organisers_can_add_a_category_with_its_own_rule(api, cid, team_id, manager):
    created = api.post(
        f"{BASE}/{cid}/categories",
        {"name": "Water saving", "weight": "5", "kind": "measured"},
        format="json",
    )
    assert created.status_code == 201, created.data
    assert created.data["total_weight"] == 105
    category = next(item for item in created.data["categories"] if item["name"] == "Water saving")
    rule = api.post(
        f"{BASE}/{cid}/categories/{category['id']}/rules",
        {"label": "Each leak reported", "metric": "category_evidence", "points": "2"},
        format="json",
    )
    assert rule.status_code == 201, rule.data
    bad = api.post(
        f"{BASE}/{cid}/categories/{category['id']}/rules",
        {"label": "Nonsense", "metric": "made_up", "points": "2"},
        format="json",
    )
    assert bad.status_code == 400

    evidence = client_for(manager).post(
        f"{BASE}/{cid}/teams/{team_id}/evidence",
        {"kind": "other", "category_id": category["id"], "quantity": "3", "media_id": photo(manager)},
        format="json",
    )
    assert evidence.status_code == 201, evidence.data
    approve(api, cid, evidence.data["id"])
    team = api.get(f"{BASE}/{cid}/teams/{team_id}").data
    water = next(item for item in team["score"]["categories"] if item["key"] == category["key"])
    assert water["raw"] == 6.0 and water["score"] == 5.0


def test_stretch_targets_keep_rising():
    assert stretch_target([100, 250, 500], 0) == 100
    assert stretch_target([100, 250, 500], 100) == 250
    assert stretch_target([100, 250, 500], 499) == 500
    assert stretch_target([100, 250, 500], 1200) == 2000
    assert stretch_target([], 10) is None


def test_distance_between_two_gps_points():
    assert 40 < metres_between(-26.267, 27.858, -26.2673, 27.8583) < 60
    assert metres_between(-26.267, 27.858, -26.285, 27.858) > 1900


# -- verification -----------------------------------------------------------


def test_a_child_is_not_checked_in_without_a_guardians_answer(api, cid, team_id, manager):
    client = client_for(manager)
    event_id = start_event(client, cid, team_id)
    refused = check_in(client, cid, event_id, [{"name": "Adult One"}, {"name": "Sipho", "is_minor": True}])
    assert refused.status_code == 400
    # Nobody from a refused batch is left half checked in.
    assert CheckIn.objects.filter(event_id=event_id).count() == 0
    assert not Volunteer.objects.filter(team_id=team_id).exists()

    no_name = check_in(
        client, cid, event_id, [{"name": "Sipho", "is_minor": True, "guardian_consent": True}]
    )
    assert no_name.status_code == 400

    accepted = check_in(
        client,
        cid,
        event_id,
        [
            {"name": "Sipho", "is_minor": True, "guardian_consent": True, "guardian_name": "Mrs Khumalo"},
            {"name": "Zanele", "is_minor": True, "guardian_consent": False, "guardian_name": "Mr Mokoena"},
        ],
    )
    assert accepted.status_code == 201, accepted.data
    sipho = CheckIn.objects.get(event_id=event_id, volunteer__name="Sipho")
    assert sipho.guardian_consent is True
    assert sipho.consent_recorded_by == manager
    assert sipho.consent_recorded_at is not None


def test_photos_stay_private_when_a_child_has_no_guardian_consent(api, anon_api, cid, team_id, manager):
    event_id = verified_event(
        api,
        manager,
        cid,
        team_id,
        [
            {"name": "Adult One"},
            {"name": "Adult Two"},
            {"name": "Adult Three"},
            {"name": "Adult Four"},
            {"name": "Zanele", "is_minor": True, "guardian_consent": False, "guardian_name": "Mr Mokoena"},
        ],
    )
    # The child still counts: consent is about photos, not about taking part.
    assert anon_api.get(f"{BASE}/{cid}/home").data["totals"]["participants"] == 5
    assert anon_api.get(f"{BASE}/{cid}/gallery").data["items"] == []
    public_team = anon_api.get(f"{BASE}/{cid}/teams/{team_id}").data
    assert public_team["events"][0]["group_photo"] is None
    # The team's manager and the organisers still see it, flagged as held back.
    private_team = client_for(manager).get(f"{BASE}/{cid}/teams/{team_id}").data
    assert private_team["events"][0]["group_photo"] is not None
    assert private_team["events"][0]["photo_hold"] is True

    consented = verified_event(
        api,
        manager,
        cid,
        team_id,
        [{"name": "Sipho", "is_minor": True, "guardian_consent": True, "guardian_name": "Mrs K"}],
        title="Second clean-up",
    )
    items = anon_api.get(f"{BASE}/{cid}/gallery").data["items"]
    assert [item["id"] for item in items] == [f"event-{consented}"]
    assert event_id not in json.dumps(items)


def test_qr_self_check_in_and_its_limits(api, anon_api, cid, team_id, manager):
    client = client_for(manager)
    event_id = start_event(client, cid, team_id)
    code = CleanupEvent.objects.get(pk=event_id).checkin_code

    page = anon_api.get(f"/api/v1/cleanup/checkin/{code}")
    assert page.status_code == 200 and page.data["open"] is True
    qr = anon_api.get(f"/api/v1/cleanup/checkin/{code}/qr.svg")
    assert qr.status_code == 200 and qr["Content-Type"] == "image/svg+xml"

    first = anon_api.post(f"/api/v1/cleanup/checkin/{code}", {"name": "Nomsa Dlamini"}, format="json")
    assert first.status_code == 201, first.data
    repeat = anon_api.post(f"/api/v1/cleanup/checkin/{code}", {"name": "nomsa dlamini"}, format="json")
    assert repeat.status_code == 200 and repeat.data["already"] is True
    child = anon_api.post(
        f"/api/v1/cleanup/checkin/{code}", {"name": "Thabo", "is_minor": True}, format="json"
    )
    assert child.status_code == 400
    assert CheckIn.objects.get(event_id=event_id, volunteer__name="Nomsa Dlamini").method == "qr"
    assert anon_api.get("/api/v1/cleanup/checkin/not-a-real-code").status_code == 404

    # Once the clean-up is sent for review the QR code stops working.
    assert check_in(client, cid, event_id, people(4, "Helper")).status_code == 201
    client.patch(f"{BASE}/{cid}/events/{event_id}", {"group_photo_id": photo(manager)}, format="json")
    client.post(f"{BASE}/{cid}/events/{event_id}/submit")
    late = anon_api.post(f"/api/v1/cleanup/checkin/{code}", {"name": "Latecomer"}, format="json")
    assert late.status_code == 400
    assert check_in(client, cid, event_id, [{"name": "Added after"}]).status_code == 400


def test_a_rejected_event_can_be_corrected_and_sent_again(api, cid, team_id, manager):
    client = client_for(manager)
    event_id = start_event(client, cid, team_id)
    check_in(client, cid, event_id, people(12))
    client.patch(f"{BASE}/{cid}/events/{event_id}", {"group_photo_id": photo(manager)}, format="json")
    client.post(f"{BASE}/{cid}/events/{event_id}/submit")

    assert (
        api.post(f"{BASE}/{cid}/events/{event_id}/review", {"decision": "reject"}, format="json").status_code
        == 400
    )
    rejected = api.post(
        f"{BASE}/{cid}/events/{event_id}/review",
        {"decision": "reject", "note": "The photo shows 5 people, not 12."},
        format="json",
    )
    assert rejected.data["status"] == "rejected"
    assert score_of(api, cid, team_id)["participants"] == 0

    event = client.get(f"{BASE}/{cid}/events/{event_id}").data
    assert event["review_note"] == "The photo shows 5 people, not 12."
    for row in event["checkins"][5:]:
        assert client.delete(f"{BASE}/{cid}/checkins/{row['id']}").status_code == 204
    assert client.post(f"{BASE}/{cid}/events/{event_id}/submit").status_code == 200
    api.post(f"{BASE}/{cid}/events/{event_id}/review", {"decision": "approve"}, format="json")
    assert score_of(api, cid, team_id)["participants"] == 5


def test_phases_gate_what_can_be_logged(api, manager):
    created = api.post("/api/v1/cleanup/challenges", {"name": "Phase check"}, format="json")
    cid = created.data["challenge"]["competition_id"]
    client = client_for(manager)
    team_id = register(client, cid, "Early birds")

    now = timezone.now()
    # Registration: before photos are welcome, clean-ups are not open yet.
    assert submit_site_photo(client, cid, team_id, manager, "before", now).status_code == 201
    event = client.post(
        f"{BASE}/{cid}/teams/{team_id}/events",
        {"title": "Too early", "starts_at": now.isoformat()},
        format="json",
    )
    assert event.status_code == 400

    api.patch(f"{BASE}/{cid}/challenge", {"phase": "judging"}, format="json")
    late_team = client_for(User.objects.create_user(email="late@example.com", password="x")).post(
        f"{BASE}/{cid}/teams", {"name": "Latecomers"}, format="json"
    )
    assert late_team.status_code == 400
    assert submit_site_photo(client, cid, team_id, manager, "after", now, NEARBY).status_code == 400


# -- judging and the audit trail --------------------------------------------


@pytest.fixture
def judging(api, cid, team_id, judge):
    appointed = api.post(f"{BASE}/{cid}/judges", {"email": "judge@example.com"}, format="json")
    assert appointed.status_code == 201, appointed.data
    api.patch(f"{BASE}/{cid}/challenge", {"phase": "judging"}, format="json")
    screen = client_for(judge).get(f"{BASE}/{cid}/judging")
    assert screen.status_code == 200, screen.data
    return {item["key"]: item for item in screen.data["categories"]}


def test_judges_score_against_the_rubric(api, cid, team_id, judge, judging, other_user):
    presentation = judging["presentation"]
    assert [line["max"] for line in presentation["rubric"]] == [4, 3, 3]
    client = client_for(judge)
    url = f"{BASE}/{cid}/judging/scores"
    body = {"team_id": team_id, "category_id": presentation["id"]}

    too_high = client.post(url, {**body, "scores": {"story": 5, "evidence": 3, "delivery": 3}}, format="json")
    assert too_high.status_code == 400
    missing = client.post(url, {**body, "scores": {"story": 4}}, format="json")
    assert missing.status_code == 400

    saved = client.post(url, {**body, "scores": {"story": 4, "evidence": 2, "delivery": 2}}, format="json")
    assert saved.status_code == 200, saved.data
    assert saved.data["total"] == 8.0
    # 8 out of 10 on a category weighted 10.
    assert score_of(api, cid, team_id)["scores"]["presentation"] == 8.0

    # A second judge is averaged in.
    api.post(f"{BASE}/{cid}/judges", {"email": other_user.email}, format="json")
    second = client_for(other_user).post(
        url, {**body, "scores": {"story": 2, "evidence": 2, "delivery": 2}}, format="json"
    )
    assert second.status_code == 200, second.data
    assert score_of(api, cid, team_id)["scores"]["presentation"] == 7.0


def test_only_appointed_judges_score_and_never_their_own_team(api, cid, team_id, manager, judge, judging):
    category_id = judging["creativity"]["id"]
    body = {
        "team_id": team_id,
        "category_id": category_id,
        "scores": {"originality": 4, "waste": 3, "message": 3},
    }
    url = f"{BASE}/{cid}/judging/scores"
    # The organiser is not a judge unless appointed, and the team's manager is not one either.
    assert api.post(url, body, format="json").status_code == 403
    assert client_for(manager).post(url, body, format="json").status_code == 403
    assert client_for(manager).get(f"{BASE}/{cid}/judging").status_code == 403

    # Appointing the team's manager as a judge still keeps them off their own team.
    api.post(f"{BASE}/{cid}/judges", {"email": manager.email}, format="json")
    conflicted = client_for(manager).post(url, body, format="json")
    assert conflicted.status_code == 403
    assert client_for(judge).post(url, body, format="json").status_code == 200

    # Measured categories cannot be judged.
    setup = api.get(f"{BASE}/{cid}/scoring").data
    area = next(item for item in setup["categories"] if item["key"] == "area")
    measured = client_for(judge).post(url, {**body, "category_id": area["id"]}, format="json")
    assert measured.status_code == 400


def test_every_score_change_is_in_the_audit_trail(api, cid, team_id, manager, judge, judging):
    client = client_for(judge)
    url = f"{BASE}/{cid}/judging/scores"
    body = {"team_id": team_id, "category_id": judging["presentation"]["id"]}
    client.post(url, {**body, "scores": {"story": 1, "evidence": 1, "delivery": 1}}, format="json")
    client.post(url, {**body, "scores": {"story": 4, "evidence": 3, "delivery": 3}}, format="json")

    setup = api.get(f"{BASE}/{cid}/scoring").data
    creativity = next(item for item in setup["categories"] if item["key"] == "creativity")
    api.patch(f"{BASE}/{cid}/categories/{creativity['id']}", {"weight": "20"}, format="json")
    rule = setup["categories"][0]["rules"][0]
    api.patch(f"{BASE}/{cid}/rules/{rule['id']}", {"points": "2"}, format="json")

    trail = api.get(f"{BASE}/{cid}/audit")
    assert trail.status_code == 200
    by_action = {}
    for row in trail.data:
        by_action.setdefault(row["action"], []).append(row)
    update = by_action["judge_score.updated"][0]
    assert update["actor"] == "Judge"
    assert update["before"]["total"] == 3.0 and update["after"]["total"] == 10.0
    assert by_action["judge_score.created"]
    weight = by_action["category.updated"][0]
    assert weight["before"]["weight"] == 10.0 and weight["after"]["weight"] == 20.0
    assert by_action["rule.updated"][0]["after"]["points"] == 2.0
    assert by_action["phase.changed"]

    # Only organisers read the trail.
    assert client.get(f"{BASE}/{cid}/audit").status_code == 403
    assert client_for(manager).get(f"{BASE}/{cid}/audit").status_code == 403


def test_final_results_award_trophies_and_lock_changes(api, cid, manager, other_user, judge):
    crowd = register(client_for(manager), cid, "Crowd pullers")
    recyclers = register(client_for(other_user), cid, "Recyclers")
    verified_event(api, manager, cid, crowd, people(15))
    verified_event(api, other_user, cid, recyclers, people(5))
    entry = client_for(other_user).post(
        f"{BASE}/{cid}/teams/{recyclers}/recycling",
        {"material": "cans", "kg": "80", "proof_id": photo(other_user)},
        format="json",
    )
    api.post(f"{BASE}/{cid}/recycling/{entry.data['id']}/review", {"decision": "approve"}, format="json")

    assert client_for(manager).post(f"{BASE}/{cid}/results/finalise").status_code == 403
    final = api.post(f"{BASE}/{cid}/results/finalise")
    assert final.status_code == 200, final.data
    awards = {award["key"]: award for award in final.data["awards"]}
    assert "most-people" not in awards
    assert awards["most-recycled"]["winner_name"] == "Recyclers"
    assert awards["most-recycled"]["value"] == 80.0
    assert awards["most-creative"]["winner_name"] is None
    assert all(award["final"] for award in awards.values())
    assert api.get(f"{BASE}/{cid}/home").data["challenge"]["phase"] == "complete"

    # Nothing moves once the results are final.
    setup = api.get(f"{BASE}/{cid}/scoring").data
    locked = api.patch(
        f"{BASE}/{cid}/categories/{setup['categories'][0]['id']}", {"weight": "50"}, format="json"
    )
    assert locked.status_code == 400
    more = client_for(other_user).post(
        f"{BASE}/{cid}/teams/{recyclers}/recycling",
        {"material": "cans", "kg": "500", "proof_id": photo(other_user)},
        format="json",
    )
    assert more.status_code == 400

    reopened = api.post(f"{BASE}/{cid}/results/reopen")
    assert reopened.status_code == 200
    assert reopened.data["awards"][0]["final"] is False


# -- permissions and privacy ------------------------------------------------


def test_only_a_teams_managers_work_on_it(api, cid, team_id, manager, other_user):
    outsider = client_for(other_user)
    urls = f"{BASE}/{cid}/teams/{team_id}"
    assert outsider.get(f"{urls}/volunteers").status_code == 403
    assert outsider.post(f"{urls}/volunteers", {"name": "Intruder"}, format="json").status_code == 403
    assert (
        outsider.post(f"{urls}/events", {"title": "x", "starts_at": timezone.now().isoformat()}, format="json").status_code
        == 403
    )
    assert (
        outsider.post(f"{urls}/recycling", {"material": "glass", "kg": "5", "proof_id": photo(other_user)}, format="json").status_code
        == 403
    )
    assert outsider.patch(urls, {"motto": "Hijacked"}, format="json").status_code == 403
    assert outsider.get(f"{urls}/certificates").status_code == 403

    owner = client_for(manager)
    assert owner.post(f"{urls}/volunteers", {"name": "Welcome"}, format="json").status_code == 201
    # Organisers can step in for any team.
    assert api.post(f"{urls}/volunteers", {"name": "Added by organiser"}, format="json").status_code == 201
    # A photo someone else uploaded cannot be attached.
    stolen = owner.post(
        f"{urls}/recycling", {"material": "glass", "kg": "5", "proof_id": photo(other_user)}, format="json"
    )
    assert stolen.status_code == 400


def test_only_organisers_review_and_change_the_rules(api, anon_api, cid, team_id, manager):
    client = client_for(manager)
    entry = client.post(
        f"{BASE}/{cid}/teams/{team_id}/recycling",
        {"material": "paper", "kg": "10", "proof_id": photo(manager)},
        format="json",
    )
    review = f"{BASE}/{cid}/recycling/{entry.data['id']}/review"
    assert client.post(review, {"decision": "approve"}, format="json").status_code == 403
    assert anon_api.post(review, {"decision": "approve"}, format="json").status_code == 401

    setup = api.get(f"{BASE}/{cid}/scoring").data
    category = next(item for item in setup["categories"] if item["rules"])
    added = api.post(
        f"{BASE}/{cid}/categories/{category['id']}/thresholds",
        {"metric": "verified_participant", "value": "5", "bonus_points": "1"},
        format="json",
    )
    threshold_id = next(
        row["id"]
        for row in next(item for item in added.data["categories"] if item["id"] == category["id"])["thresholds"]
    )
    for attempt in (
        client.patch(f"{BASE}/{cid}/categories/{category['id']}", {"weight": "99"}, format="json"),
        client.post(f"{BASE}/{cid}/categories", {"name": "Mine", "weight": "50"}, format="json"),
        client.patch(f"{BASE}/{cid}/rules/{category['rules'][0]['id']}", {"points": "100"}, format="json"),
        client.patch(f"{BASE}/{cid}/thresholds/{threshold_id}", {"value": "1"}, format="json"),
        client.patch(f"{BASE}/{cid}/challenge", {"phase": "judging"}, format="json"),
        client.post(f"{BASE}/{cid}/judges", {"email": manager.email}, format="json"),
        client.get(f"{BASE}/{cid}/review-queue"),
    ):
        assert attempt.status_code == 403
    assert api.get(f"{BASE}/{cid}/review-queue").data["recycling"][0]["id"] == entry.data["id"]


def test_public_screens_never_carry_a_volunteers_name(api, anon_api, cid, team_id, manager):
    verified_event(
        api,
        manager,
        cid,
        team_id,
        [
            {"name": "Nokuthula Mbatha"},
            {"name": "Bongani Jr", "is_minor": True, "guardian_consent": True, "guardian_name": "Thandeka Mbatha"},
            *people(3, "Helper"),
        ],
    )
    for path in ("home", "leaderboard", "gallery", "report", f"teams/{team_id}", "teams", "scoring"):
        response = anon_api.get(f"{BASE}/{cid}/{path}")
        assert response.status_code == 200, path
        body = json.dumps(response.data)
        for private in ("Nokuthula", "Bongani", "Thandeka"):
            assert private not in body, f"{private} leaked on {path}"

    # Signed-out visitors cannot open the member list or a team's certificates.
    assert anon_api.get(f"{BASE}/{cid}/teams/{team_id}/volunteers").status_code == 401
    assert anon_api.get(f"{BASE}/{cid}/teams/{team_id}/certificates").status_code == 401
    names = {row["name"] for row in client_for(manager).get(f"{BASE}/{cid}/teams/{team_id}/volunteers").data}
    assert {"Nokuthula Mbatha", "Bongani Jr"} <= names


def test_private_challenges_are_hidden_from_non_members(api, anon_api, other_user):
    created = api.post(
        "/api/v1/cleanup/challenges", {"name": "Staff only", "is_private": True}, format="json"
    )
    assert created.status_code == 201, created.data
    cid = created.data["challenge"]["competition_id"]
    if not created.data["challenge"]["is_private"]:
        pytest.skip("Payments are on: a competition is created public and unlocked from Setup.")
    for client in (anon_api, client_for(other_user)):
        assert client.get(f"{BASE}/{cid}/home").status_code == 404
        assert client.get(f"{BASE}/{cid}/leaderboard").status_code == 404
        assert client.get(f"{BASE}/{cid}/report.pdf").status_code == 404
    assert api.get(f"{BASE}/{cid}/home").status_code == 200


def test_erasing_a_volunteer_removes_the_name_but_keeps_the_count(api, cid, team_id, manager):
    verified_event(
        api,
        manager,
        cid,
        team_id,
        [
            {"name": "Stay Here"},
            {"name": "Please Forget", "is_minor": True, "guardian_consent": True, "guardian_name": "A Parent"},
            *people(3, "Extra"),
        ],
    )
    client = client_for(manager)
    members = client.get(f"{BASE}/{cid}/teams/{team_id}/volunteers").data
    target = next(row for row in members if row["name"] == "Please Forget")
    assert client.delete(f"{BASE}/{cid}/volunteers/{target['id']}").status_code == 204

    erased = Volunteer.objects.get(pk=target["id"])
    assert "Forget" not in erased.name and erased.erased_at is not None
    assert not CheckIn.objects.filter(volunteer=erased).exclude(guardian_name="").exists()
    assert score_of(api, cid, team_id)["participants"] == 5
    names = [row["name"] for row in client.get(f"{BASE}/{cid}/teams/{team_id}/volunteers").data]
    assert "Stay Here" in names and "Please Forget" not in names and all("Forget" not in name for name in names)
    certificates = client.get(f"{BASE}/{cid}/teams/{team_id}/certificates").data
    certificate_names = [person["name"] for person in certificates["people"]]
    assert "Stay Here" in certificate_names and "Please Forget" not in certificate_names

    # Someone who never checked in is simply deleted.
    extra = client.post(f"{BASE}/{cid}/teams/{team_id}/volunteers", {"name": "Never Came"}, format="json")
    assert client.delete(f"{BASE}/{cid}/volunteers/{extra.data['id']}").status_code == 204
    assert not Volunteer.objects.filter(pk=extra.data["id"]).exists()


def test_report_and_certificates_export_as_pdf(api, anon_api, cid, team_id, manager):
    verified_event(api, manager, cid, team_id, people(5))
    report = anon_api.get(f"{BASE}/{cid}/report")
    assert report.status_code == 200
    assert report.data["totals"]["participants"] == 5
    assert report.data["teams"][0]["name"] == "Orlando Eagles"

    pdf = anon_api.get(f"{BASE}/{cid}/report.pdf")
    assert pdf.status_code == 200
    assert pdf["Content-Type"] == "application/pdf"
    assert pdf.content.startswith(b"%PDF")

    certificates = client_for(manager).get(f"{BASE}/{cid}/teams/{team_id}/certificates.pdf")
    assert certificates.status_code == 200
    assert certificates.content.startswith(b"%PDF")
    # One page per person.
    assert certificates.content.count(b"/Type /Page\n") == 5 or b"/Count 5" in certificates.content


def test_badges_are_copied_per_challenge_and_editable(api, cid):
    assert Badge.objects.filter(challenge__competition_id=cid).count() == 6
    added = api.post(
        f"{BASE}/{cid}/badges",
        {"name": "250 kg Recycled", "metric": "recycled_kg", "value": "250"},
        format="json",
    )
    assert added.status_code == 201, added.data
    assert "250 kg Recycled" in {badge["name"] for badge in added.data["badges"]}


def test_a_team_must_name_its_school_and_community_partner(api, cid, manager):
    refused = client_for(manager).post(f"{BASE}/{cid}/teams", {"name": "Just us"}, format="json")
    assert refused.status_code == 400
    detail = json.dumps(refused.data)
    assert "school" in detail and "community" in detail


def test_judges_award_area_transformed_by_comparing_the_photos(api, cid, team_id, manager, judge, judging):
    badge_id = next(badge["id"] for badge in api.get(f"{BASE}/{cid}/scoring").data["badges"] if badge["key"] == "area-transformed")
    url = f"{BASE}/{cid}/judging/badges"
    body = {"team_id": team_id, "badge_id": badge_id, "awarded": True}
    assert client_for(manager).post(url, body, format="json").status_code == 403
    awarded = client_for(judge).post(url, body, format="json")
    assert awarded.status_code == 200, awarded.data
    earned = {badge["key"] for badge in api.get(f"{BASE}/{cid}/teams/{team_id}").data["badges"] if badge["earned"]}
    assert "area-transformed" in earned

    # The team's own manager, even once appointed, cannot award it to themselves.
    api.post(f"{BASE}/{cid}/judges", {"email": manager.email}, format="json")
    assert client_for(manager).post(url, body, format="json").status_code == 403
    withheld = client_for(judge).post(url, {**body, "awarded": False}, format="json")
    assert withheld.status_code == 200
    earned = {badge["key"] for badge in api.get(f"{BASE}/{cid}/teams/{team_id}").data["badges"] if badge["earned"]}
    assert "area-transformed" not in earned
