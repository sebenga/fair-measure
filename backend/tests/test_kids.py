"""Fair Measure Kids: preset, children, ticks → award, rewards."""

from __future__ import annotations


def test_kids_preset_defaults_private_and_bootstraps(api, user):
    created = api.post(
        "/api/v1/competitions",
        {"name": "Our family", "preset": "kids", "format": "league"},
        format="json",
    )
    assert created.status_code == 201, created.data
    # Create without an explicit flag stays private; the preset no longer forces it.
    assert created.data["is_private"] is True
    assert created.data["show_on_landing"] is False
    assert created.data["open_to_scouts"] is False
    settings = created.data["settings_json"]
    assert settings["preset"] == "kids"
    assert settings["table_mode"] == "points"
    assert settings["kids"]["deductions_enabled"] is False

    detail = api.get(f"/api/v1/competitions/{created.data['id']}")
    assert detail.status_code == 200
    assert detail.data["kids_ad_bands"] == []

    family = api.get(f"/api/v1/kids/competitions/{created.data['id']}/family")
    assert family.status_code == 200
    measures = api.get(f"/api/v1/kids/competitions/{created.data['id']}/measures")
    assert measures.status_code == 200
    assert 7 <= len(measures.data) <= 9


def test_kids_board_is_always_private_and_keeps_age_bands(api, user):
    created = api.post(
        "/api/v1/competitions",
        {
            "name": "Public family",
            "preset": "kids",
            "format": "league",
            "is_private": False,
            "show_on_landing": True,
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    assert created.data["is_private"] is True
    assert created.data["show_on_landing"] is False
    assert created.data["open_to_scouts"] is False
    cid = created.data["id"]

    for name, age in (("Anele", 5), ("Boitumelo", 10), ("Sipho", 15), ("NoAge", None)):
        body = {"name": name, "age": age}
        if age is None:
            body.pop("age")
        child = api.post(f"/api/v1/kids/competitions/{cid}/children", body, format="json")
        assert child.status_code == 201, child.data

    detail = api.get(f"/api/v1/competitions/{cid}")
    assert detail.status_code == 200
    assert detail.data["is_private"] is True
    assert detail.data["kids_ad_bands"] == ["early", "middle", "teen"]

    from rest_framework.test import APIClient

    assert APIClient().get(f"/api/v1/competitions/{cid}").status_code in (401, 403, 404)

    patched = api.patch(
        f"/api/v1/competitions/{cid}",
        {"description": "Open family board", "is_private": False},
        format="json",
    )
    assert patched.status_code == 200, patched.data
    assert patched.data["is_private"] is True
    detail = api.get(f"/api/v1/competitions/{cid}")
    assert detail.data["is_private"] is True
    assert detail.data["kids_ad_bands"] == ["early", "middle", "teen"]


def test_kids_children_get_profiles_and_can_be_added_from_profile(api, user):
    from datetime import date

    from django.utils import timezone

    from apps.accounts.models import User

    created = api.post(
        "/api/v1/competitions",
        {"name": "Profile family", "preset": "kids"},
        format="json",
    )
    assert created.status_code == 201, created.data
    cid = created.data["id"]

    made = api.post(
        f"/api/v1/kids/competitions/{cid}/children",
        {"name": "Thandi", "age": 10, "pin": "4321"},
        format="json",
    )
    assert made.status_code == 201, made.data
    assert made.data["has_profile"] is True
    assert made.data["user_id"]

    today = timezone.localdate()
    other = User.objects.create_user(
        email="sibongile@example.com",
        password="fairmeasure",
        display_name="Sibongile",
        date_of_birth=date(today.year - 12, 6, 1),
    )
    adult = User.objects.create_user(
        email="adult@example.com",
        password="fairmeasure",
        display_name="Adult",
        date_of_birth=date(today.year - 30, 1, 1),
    )
    no_dob = User.objects.create_user(
        email="mystery@example.com",
        password="fairmeasure",
        display_name="Mystery",
    )

    from apps.competitions.models import CompetitionInvite

    stranger = User.objects.create_user(
        email="stranger@example.com",
        password="fairmeasure",
        display_name="Stranger",
        date_of_birth=date(today.year - 9, 1, 1),
    )
    CompetitionInvite.objects.create(competition_id=cid, user=other, invited_by=user)

    kids_search = api.get("/api/v1/auth/profiles", {"under_age": 21, "page_size": 100})
    assert kids_search.status_code == 200, kids_search.data
    ids = {row["id"] for row in kids_search.data["results"]}
    assert str(other.id) in ids
    assert str(made.data["user_id"]) in ids
    assert str(adult.id) not in ids
    assert str(no_dob.id) not in ids
    assert str(stranger.id) not in ids
    refused = api.post(
        f"/api/v1/kids/competitions/{cid}/children", {"user": str(stranger.id)}, format="json"
    )
    assert refused.status_code == 400

    linked = api.post(
        f"/api/v1/kids/competitions/{cid}/children",
        {"user": str(other.id), "age": 12},
        format="json",
    )
    assert linked.status_code == 201, linked.data
    assert linked.data["user_id"] == str(other.id)
    assert linked.data["name"] == "Sibongile"
    assert linked.data["has_profile"] is True

    again = api.post(
        f"/api/v1/kids/competitions/{cid}/children",
        {"user": str(other.id)},
        format="json",
    )
    assert again.status_code == 400

    family = api.get(f"/api/v1/kids/competitions/{cid}/family")
    assert family.status_code == 200
    assert all(child["has_profile"] for child in family.data["children"])


def test_kids_tick_approve_awards_points(api, user):
    created = api.post(
        "/api/v1/competitions",
        {"name": "Family board", "preset": "kids"},
        format="json",
    )
    cid = created.data["id"]
    child = api.post(
        f"/api/v1/kids/competitions/{cid}/children",
        {"name": "Thandi", "age": 10, "pin": "4321", "weekly_goal": {"target_points": 20}},
        format="json",
    )
    assert child.status_code == 201, child.data
    measures = api.get(f"/api/v1/kids/competitions/{cid}/measures").data
    category_id = measures[0]["id"]

    unlock = api.post(
        f"/api/v1/kids/competitions/{cid}/children/{child.data['id']}/unlock",
        {"pin": "4321"},
        format="json",
    )
    assert unlock.status_code == 200, unlock.data
    token = unlock.data["child_token"]

    tick = api.post(
        f"/api/v1/kids/competitions/{cid}/ticks",
        {"category_id": category_id, "child_token": token, "note": "Done"},
        format="json",
    )
    assert tick.status_code == 201, tick.data

    approved = api.post(
        f"/api/v1/kids/competitions/{cid}/ticks/{tick.data['id']}/approve",
        {},
        format="json",
    )
    assert approved.status_code == 200, approved.data
    assert "celebrate" in approved.data
    dash = api.get(
        f"/api/v1/kids/competitions/{cid}/children/{child.data['id']}/dashboard"
    )
    assert dash.status_code == 200
    assert float(dash.data["lifetime_points"]) > 0


def _family_with_child(api):
    created = api.post(
        "/api/v1/competitions", {"name": "Growth family", "preset": "kids"}, format="json"
    )
    cid = created.data["id"]
    child = api.post(
        f"/api/v1/kids/competitions/{cid}/children",
        {"name": "Thabo", "age": 9, "pin": "1234", "weekly_goal": {"target_points": 20}},
        format="json",
    )
    return cid, child.data["id"]


def _measure(api, cid, name, points, group, frequency="each"):
    made = api.post(
        f"/api/v1/kids/competitions/{cid}/measures",
        {"name": name, "points": points, "measure_category": group, "frequency": frequency},
        format="json",
    )
    assert made.status_code == 201, made.data
    return made.data


def _earn(api, cid, child_id, code):
    measures = api.get(f"/api/v1/kids/competitions/{cid}/measures").data
    measure = next(row for row in measures if row["code"] == code)
    tick = api.post(
        f"/api/v1/kids/competitions/{cid}/ticks",
        {"category_id": measure["id"], "child_id": child_id},
        format="json",
    )
    assert tick.status_code == 201, tick.data
    return tick.data, measure


def test_child_view_shows_own_growth_and_spending_keeps_the_wheel(api, user):
    cid, child_id = _family_with_child(api)
    base = f"/api/v1/kids/competitions/{cid}"

    _measure(api, cid, "School project", 15, "education")
    _measure(api, cid, "Helping hand", 8, "character")
    tick, measure = _earn(api, cid, child_id, "school-project")  # education, 15 pts
    today = api.get(f"{base}/today", {"child_id": child_id}).data["tasks"]
    row = next(task for task in today if task["category_id"] == measure["id"])
    assert row["done"] is True and row["tick_status"] == "pending"
    api.post(f"{base}/ticks/{tick['id']}/approve", {}, format="json")
    today = api.get(f"{base}/today", {"child_id": child_id}).data["tasks"]
    row = next(task for task in today if task["category_id"] == measure["id"])
    assert row["done"] is True and row["tick_status"] == "approved"

    tick, _ = _earn(api, cid, child_id, "helping-hand")  # character, 8 pts
    api.post(f"{base}/ticks/{tick['id']}/approve", {}, format="json")

    dash = api.get(f"{base}/children/{child_id}/dashboard").data
    assert float(dash["balance"]) == 23
    wheel = {row["key"]: row for row in dash["growth_wheel"]}
    # Always the same four slices, so the diagram keeps its shape.
    assert list(wheel) == ["chores", "education", "sport", "character"]
    assert float(wheel["education"]["points"]) == 15
    assert 0 < wheel["education"]["percent"] <= 100
    assert dash["level"]["key"] == "seedling"
    assert dash["level_progress"]["next"]["key"] == "protea"
    protea = dash["level_progress"]["next"]["min_points"]
    assert float(dash["level_progress"]["points_to_next"]) == protea - 23

    reward = api.post(
        f"{base}/rewards", {"name": "Screen time", "cost": 20, "kind": "screen_time"}, format="json"
    ).data
    asked = api.post(
        f"{base}/redeem", {"reward_id": reward["id"], "child_id": child_id}, format="json"
    )
    assert asked.status_code == 201, asked.data
    again = api.post(
        f"{base}/redeem", {"reward_id": reward["id"], "child_id": child_id}, format="json"
    )
    assert again.status_code == 400
    dash = api.get(f"{base}/children/{child_id}/dashboard").data
    assert dash["pending_reward_ids"] == [reward["id"]]

    done = api.post(f"{base}/redemptions/{asked.data['id']}/approve", {}, format="json")
    assert done.status_code == 200, done.data
    dash = api.get(f"{base}/children/{child_id}/dashboard").data
    # Spending lowers the balance, but never what the child has grown.
    assert float(dash["balance"]) == 3
    assert float(dash["lifetime_points"]) == 23
    wheel = {row["key"]: row for row in dash["growth_wheel"]}
    assert list(wheel) == ["chores", "education", "sport", "character"]
    assert float(wheel["education"]["points"]) == 15
    assert dash["pending_reward_ids"] == []

    # Bookkeeping categories never show up as something to tick or edit.
    codes = {row["code"] for row in api.get(f"{base}/measures").data}
    assert "reward-redemption" not in codes
    today_codes = {
        task["code"] for task in api.get(f"{base}/today", {"child_id": child_id}).data["tasks"]
    }
    assert "reward-redemption" not in today_codes

    report = api.get(f"{base}/weekly-report").data["children"][0]
    assert float(report["total_points"]) == 23
    assert [row["key"] for row in report["growth_wheel"]] == [
        "chores",
        "education",
        "sport",
        "character",
    ]


def test_points_added_from_the_scoring_screen_count_towards_the_level(api, user):
    """A parent can add points without a tick; the level bar must not lag the wheel."""

    from apps.competitions.models import Competition
    from apps.fixtures.services import award_criterion
    from apps.kids.models import ChildProfile

    cid, child_id = _family_with_child(api)
    competition = Competition.objects.get(pk=cid)
    child = ChildProfile.objects.get(pk=child_id)
    category = competition.scoring_categories.get(code="clean-room")
    category.points = 10
    category.save(update_fields=["points"])
    from apps.kids.services import levels_for

    protea = levels_for(competition, child)[1]["min_points"]
    quantity = protea // 10 + 1
    award_criterion(
        competition=competition,
        participant=child.participant,
        category=category,
        quantity=quantity,
        note="Added by a parent",
        user=user,
    )

    dash = api.get(f"/api/v1/kids/competitions/{cid}/children/{child_id}/dashboard").data
    assert float(dash["balance"]) == quantity * 10
    assert float(dash["lifetime_points"]) == quantity * 10
    assert dash["level"]["key"] == "protea"
    assert dash["level_progress"]["number"] == 2


def test_child_token_header_is_allowed_across_origins(client):
    """The child view sends its PIN session as a header from the app's own origin."""

    preflight = client.options(
        "/api/v1/kids/competitions/00000000-0000-0000-0000-000000000000/today",
        HTTP_ORIGIN="http://localhost:8100",
        HTTP_ACCESS_CONTROL_REQUEST_METHOD="GET",
        HTTP_ACCESS_CONTROL_REQUEST_HEADERS="x-child-token",
    )
    assert "x-child-token" in preflight["Access-Control-Allow-Headers"]


def test_kids_try_demo(api):
    started = api.post("/api/v1/demos/try", {"kind": "kids"}, format="json")
    assert started.status_code in (200, 201), started.data
    assert started.data["kind"] == "kids"
    assert started.data["competition_id"]
    family = api.get(f"/api/v1/kids/competitions/{started.data['competition_id']}/family")
    assert family.status_code == 200
    assert len(family.data["children"]) >= 2
