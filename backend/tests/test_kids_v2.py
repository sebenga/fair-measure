"""Kids v2: contract fixes, measure standards and the approval loop."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.kids import catalogue, services
from apps.kids.models import ChildProfile, TaskTick


def _board(api, band=None):
    body = {"name": "Family", "preset": "kids"}
    if band:
        body["settings_json"] = {"kids": {"band": band}}
    created = api.post("/api/v1/competitions", body, format="json")
    assert created.status_code == 201, created.data
    return f"/api/v1/kids/competitions/{created.data['id']}"


def _child(api, base, **extra):
    body = {"name": "Thandi", "age": 9, "pin": "1234", **extra}
    made = api.post(f"{base}/children", body, format="json")
    assert made.status_code == 201, made.data
    return made.data


def _measure(api, base, code):
    return next(row for row in api.get(f"{base}/measures").data if row["code"] == code)


def _unlock(api, base, child_id, **extra):
    res = api.post(f"{base}/children/{child_id}/unlock", {"pin": "1234", **extra}, format="json")
    assert res.status_code == 200, res.data
    return res.data["child_token"]


def _tick(api, base, child_id, measure, **extra):
    return api.post(
        f"{base}/ticks", {"category_id": measure["id"], "child_id": child_id, **extra}, format="json"
    )


def _approve(api, base, tick):
    res = api.post(f"{base}/ticks/{tick['id']}/approve", {}, format="json")
    assert res.status_code == 200, res.data
    return res.data


def test_children_are_never_ranked_by_points(api, user):
    base = _board(api)
    zola = _child(api, base, name="Zola")
    amahle = _child(api, base, name="Amahle")
    bed = _measure(api, base, "make-bed")
    _approve(api, base, _tick(api, base, zola["id"], bed).data)

    expected = [amahle["id"], zola["id"]]
    assert [row["child_id"] for row in api.get(f"{base}/family").data["children"]] == expected
    assert [row["id"] for row in api.get(f"{base}/children").data] == expected
    assert [row["child_id"] for row in api.get(f"{base}/weekly-report").data["children"]] == expected
    assert [row["child_id"] for row in api.get(f"{base}/term-report").data["children"]] == expected

    # Each wheel is measured against that child's own target only.
    family = {row["child_id"]: row for row in api.get(f"{base}/family").data["children"]}
    targets = [
        [spoke["target"] for spoke in family[kid]["growth_wheel"]] for kid in expected
    ]
    assert targets[0] == targets[1]
    assert all(spoke["percent"] == 0 for spoke in family[amahle["id"]]["growth_wheel"])

    board_id = base.rsplit("/", 1)[1]
    table = api.get(f"/api/v1/competitions/{board_id}/standings").data["rows"]
    assert [row["participant"]["name"] for row in table] == ["Amahle", "Zola"]
    assert all(row["position"] == 0 for row in table)


def test_family_components_never_sort_children():
    import re
    from pathlib import Path

    pages = Path(__file__).resolve().parents[2] / "frontend/src/app/pages/kids"
    if not pages.is_dir():
        pytest.skip("frontend sources are not present")
    for path in pages.glob("*.ts"):
        for line in path.read_text().splitlines():
            if re.search(r"\.(sort|toSorted)\(", line):
                # Only one child's own wheel spokes may be ordered.
                assert "growth_wheel" in line, f"{path.name}: {line.strip()}"


def test_weekly_goal_persists_on_create_and_patch(api, user):
    base = _board(api)
    kid = _child(api, base, weekly_goal=25)
    family = api.get(f"{base}/family").data["children"][0]
    assert family["weekly_goal"]["target_points"] == "25"

    patched = api.patch(f"{base}/children/{kid['id']}", {"weekly_goal": 30}, format="json")
    assert patched.status_code == 200, patched.data
    _approve(api, base, _tick(api, base, kid["id"], _measure(api, base, "make-bed")).data)
    goal = api.get(f"{base}/family").data["children"][0]["weekly_goal"]
    assert goal["target_points"] == "30"
    assert goal["progress"] == pytest.approx(1 / 30)

    too_big = api.patch(f"{base}/children/{kid['id']}", {"weekly_goal": 1001}, format="json")
    assert too_big.status_code == 400
    assert "weekly_goal" in too_big.data["error"]["detail"]


def test_default_goal_follows_assigned_measures(api, user):
    base = _board(api)
    kid = _child(api, base)
    goal = api.get(f"{base}/children/{kid['id']}/dashboard").data["weekly_goal"]
    income = float(goal["expected_income"])
    assert goal["auto"] is True
    assert float(goal["target_points"]) == round(income * 0.6)

    bed = _measure(api, base, "make-bed")
    api.post(f"{base}/measures/{bed['meta_id']}/archive", {"archived": True}, format="json")
    stored = ChildProfile.objects.get(pk=kid["id"]).weekly_goal["target_points"]
    assert stored < float(goal["target_points"])

    api.patch(f"{base}/children/{kid['id']}", {"weekly_goal": 900}, format="json")
    assert api.get(f"{base}/children/{kid['id']}/dashboard").data["weekly_goal"]["warning"]


def test_child_token_alone_is_a_scoped_session(api, user):
    base = _board(api)
    kid = _child(api, base)
    sibling = _child(api, base, name="Sipho")
    token = _unlock(api, base, kid["id"])
    device = APIClient()
    device.credentials(HTTP_X_CHILD_TOKEN=token)

    today = device.get(f"{base}/today")
    assert today.status_code == 200, today.data
    assert today.data["child"]["id"] == kid["id"]
    assert device.get(f"{base}/today", {"child_id": sibling["id"]}).status_code == 403
    assert device.get(f"{base}/children/{sibling['id']}/dashboard").status_code == 403
    assert device.get(f"{base}/children/{kid['id']}/dashboard").status_code == 200
    assert device.get(f"{base}/rewards").status_code == 200

    bed = _measure(api, base, "make-bed")
    tick = device.post(f"{base}/ticks", {"category_id": bed["id"]}, format="json")
    assert tick.status_code == 201, tick.data
    assert tick.data["child_id"] == kid["id"]

    other = _board(api)
    assert device.get(f"{other}/today").status_code == 401
    assert device.get(f"{base}/family").status_code == 401
    assert APIClient().get(f"{base}/today").status_code == 401

    # A new PIN ends the old session.
    api.post(f"{base}/children/{kid['id']}/pin", {"pin": "4321"}, format="json")
    assert device.get(f"{base}/today").status_code == 401


def test_device_locked_session_stays_on_its_device(api, user):
    base = _board(api)
    kid = _child(api, base)
    token = _unlock(api, base, kid["id"], device_lock=True, device_id="tablet-1")
    device = APIClient()
    device.credentials(HTTP_X_CHILD_TOKEN=token, HTTP_X_CHILD_DEVICE="tablet-1")
    res = device.get(f"{base}/today")
    assert res.status_code == 200 and res.data["device_lock"] is True
    device.credentials(HTTP_X_CHILD_TOKEN=token, HTTP_X_CHILD_DEVICE="phone-2")
    assert device.get(f"{base}/today").status_code == 401


def test_every_home_measure_is_once_a_day(api, user):
    base = _board(api)
    kid = _child(api, base)
    rows = api.get(f"{base}/measures").data
    assert all(row["frequency"] == "daily" and row["max_per_day"] == 1 for row in rows)
    today = api.get(f"{base}/today", {"child_id": kid["id"]}).data["tasks"]
    assert {row["code"] for row in today} == {row["code"] for row in rows}

    room = _measure(api, base, "clean-room")
    api.patch(f"{base}/measures/{room['meta_id']}",
              {"frequency": "weekly", "max_per_day": 2}, format="json")
    first = _tick(api, base, kid["id"], room)
    assert first.status_code == 201
    _approve(api, base, first.data)
    second = _tick(api, base, kid["id"], room)
    assert second.status_code == 400
    assert "category" in second.data["error"]["detail"]

    TaskTick.objects.filter(pk=first.data["id"]).update(
        created_at=timezone.now() - timedelta(days=1))
    assert _tick(api, base, kid["id"], room).status_code == 201


def test_daily_duplicate_is_rejected(api, user):
    base = _board(api)
    kid = _child(api, base)
    bed = _measure(api, base, "make-bed")
    assert _tick(api, base, kid["id"], bed).status_code == 201
    assert _tick(api, base, kid["id"], bed).status_code == 400


def test_cooldown_blocks_a_quick_repeat(api, user):
    base = _board(api)
    kid = _child(api, base)
    dishes = _measure(api, base, "wash-dishes")
    api.patch(
        f"{base}/measures/{dishes['meta_id']}",
        {"max_per_day": 3, "cooldown_minutes": 30},
        format="json",
    )
    assert _tick(api, base, kid["id"], dishes).status_code == 201
    assert _tick(api, base, kid["id"], dishes).status_code == 400


@pytest.mark.parametrize(
    "field,value",
    [("age", 2), ("age", 22), ("age", 7.5), ("grade", "1234"), ("grade", "13"),
     ("pin", "12"), ("pin", "abcd"), ("pin", "12345"), ("name", "9"), ("weekly_goal", -1)],
)
def test_child_record_is_validated(api, user, field, value):
    base = _board(api)
    res = api.post(f"{base}/children", {"name": "Thandi", field: value}, format="json")
    assert res.status_code == 400
    assert field in res.data["error"]["detail"]


def test_exam_award_blocks_test_passed(api, user):
    base = _board(api)
    kid = _child(api, base)
    api.post(f"{base}/catalogue", {"keys": ["test-passed"]}, format="json")
    passed = _measure(api, base, "test-passed")
    assert passed["exclusive_group"] == "exam"

    exam = api.post(
        f"{base}/exam-score", {"child_id": kid["id"], "percent": 75, "subject": "Maths"},
        format="json",
    )
    assert exam.status_code == 201, exam.data
    assert _tick(api, base, kid["id"], passed, subject="Maths").status_code == 400
    assert _tick(api, base, kid["id"], passed).status_code == 400

    # Another subject on the same day is a separate event, and resolves its pending tick.
    english = _tick(api, base, kid["id"], passed, subject="English")
    assert english.status_code == 201, english.data
    scored = api.post(
        f"{base}/exam-score", {"child_id": kid["id"], "percent": 60, "subject": "English"},
        format="json",
    )
    assert scored.data["resolved_ticks"] == [english.data["id"]]
    assert TaskTick.objects.get(pk=english.data["id"]).status == "rejected"


def test_parent_witnessed_measure_cannot_be_self_ticked(api, user):
    base = _board(api)
    kid = _child(api, base)
    kind = _measure(api, base, "kind-sibling")
    assert kind["evidence"] == "parent_witnessed"
    token = _unlock(api, base, kid["id"])
    res = api.post(
        f"{base}/ticks",
        {"category_id": kind["id"], "child_token": token, "witnessed": True},
        format="json",
    )
    assert res.status_code == 400
    assert _tick(api, base, kid["id"], kind).status_code == 400
    awarded = _tick(api, base, kid["id"], kind, witnessed=True)
    assert awarded.status_code == 201 and awarded.data["status"] == "approved"


def test_protea_is_four_weeks_of_expected_income(api, user):
    base = _board(api, "sprout")
    kid = _child(api, base, age=5)
    dash = api.get(f"{base}/children/{kid['id']}/dashboard").data
    income = float(dash["expected_income"])
    assert dash["level_progress"]["next"]["min_points"] == income * 4
    assert dash["level_progress"]["next"]["min_points"] == catalogue.band_income("sprout") * 4


def test_one_small_chore_is_a_sliver_of_the_wheel(api, user):
    base = _board(api)
    kid = _child(api, base)
    _approve(api, base, _tick(api, base, kid["id"], _measure(api, base, "make-bed")).data)
    wheel = api.get(f"{base}/children/{kid['id']}/dashboard").data["growth_wheel"]
    assert 0 < max(spoke["percent"] for spoke in wheel) < 15


def test_seed_data_starts_at_one_point():
    assert catalogue.validate_catalogue() == []
    assert {row["value"] for row in catalogue.all_catalogue_measures()} == {1}
    room = catalogue.catalogue_entry("clean-room")
    assert room["effort_tier"] == "big" and room["frequency"] == "daily"


def test_measure_points_stay_at_one_until_edited(api, user):
    base = _board(api)
    kid = _child(api, base)
    assert {float(row["points"]) for row in api.get(f"{base}/measures").data} == {1}
    made = api.post(f"{base}/measures", {"name": "Water plants"}, format="json")
    assert made.status_code == 201 and float(made.data["points"]) == 1
    room = _measure(api, base, "clean-room")
    edited = api.patch(f"{base}/measures/{room['meta_id']}", {"points": 5}, format="json")
    assert edited.status_code == 200 and float(edited.data["points"]) == 5
    _child(api, base, name="Sipho")
    assert float(_measure(api, base, "clean-room")["points"]) == 5
    _approve(api, base, _tick(api, base, kid["id"], room).data)
    assert float(api.get(f"{base}/children/{kid['id']}/dashboard").data["balance"]) == 5


@pytest.mark.parametrize("band", list(catalogue.BANDS))
def test_new_board_only_gets_the_chosen_band(api, user, band):
    base = _board(api, band)
    codes = {row["code"] for row in api.get(f"{base}/measures").data}
    assert codes == {row["key"] for row in catalogue.band_measures(band)}
    assert len(api.get(f"{base}/rewards").data) == 6


def test_measures_can_target_one_child(api, user):
    base = _board(api)
    older = _child(api, base, name="Older", age=9)
    younger = _child(api, base, name="Younger", age=5)
    older_codes = {t["code"] for t in api.get(f"{base}/today", {"child_id": older["id"]}).data["tasks"]}
    younger_codes = {t["code"] for t in api.get(f"{base}/today", {"child_id": younger["id"]}).data["tasks"]}
    assert "make-bed" in older_codes and "make-bed" not in younger_codes
    assert "brush-teeth" in younger_codes and "brush-teeth" not in older_codes

    copied = api.post(
        f"{base}/children/{older['id']}/duplicate-measures",
        {"to_child_id": younger["id"]},
        format="json",
    )
    assert copied.data["copied"] > 0


def test_school_days_rest_in_the_holidays():
    assert catalogue.frequency_active("school_days", date(2026, 2, 10))
    assert not catalogue.frequency_active("school_days", date(2026, 12, 28))
    assert not catalogue.frequency_active("school_days", date(2026, 2, 14))
    assert not catalogue.frequency_active("term_time", date(2026, 7, 1))
    assert catalogue.frequency_active("weekends", date(2026, 2, 14))


def test_streak_survives_weekends_and_has_one_freeze(api, user):
    base = _board(api)
    child = ChildProfile.objects.get(pk=_child(api, base)["id"])
    friday = date(2026, 2, 13)
    services._update_streak(child, friday)
    services._update_streak(child, friday + timedelta(days=3))  # Monday
    assert child.streak_days == 2
    services._update_streak(child, date(2026, 2, 18))  # missed Tuesday: freeze
    assert child.streak_days == 3
    services._update_streak(child, date(2026, 2, 20))  # missed Thursday: no freeze left
    assert child.streak_days == 1


def test_rejection_and_retraction_carry_reasons(api, user):
    base = _board(api)
    kid = _child(api, base)
    bed = _measure(api, base, "make-bed")
    tick = _tick(api, base, kid["id"], bed, note="All done").data
    api.post(f"{base}/ticks/{tick['id']}/reject", {"reason": "the pillow is missing"}, format="json")
    row = next(
        t for t in api.get(f"{base}/today", {"child_id": kid["id"]}).data["tasks"]
        if t["code"] == "make-bed"
    )
    assert row["tick_status"] == "rejected" and row["review_reason"] == "the pillow is missing"
    assert row["done"] is False

    again = _tick(api, base, kid["id"], bed).data
    _approve(api, base, again)
    dash = api.get(f"{base}/children/{kid['id']}/dashboard").data
    assert float(dash["celebrate"]["awarded"]) == 1
    api.post(f"{base}/children/{kid['id']}/session", {"celebration_seen": True}, format="json")
    assert api.get(f"{base}/children/{kid['id']}/dashboard").data["celebrate"] is None

    assert api.post(f"{base}/ticks/{again['id']}/retract", {}, format="json").status_code == 400
    undone = api.post(
        f"{base}/ticks/{again['id']}/retract", {"reason": "approved by mistake"}, format="json"
    )
    assert undone.status_code == 200 and undone.data["status"] == "retracted"
    dash = api.get(f"{base}/children/{kid['id']}/dashboard").data
    assert float(dash["balance"]) == 0 and float(dash["lifetime_points"]) == 0
    history = api.get(f"{base}/children/{kid['id']}/history").data
    assert history[0]["review_reason"] == "approved by mistake"


def test_points_cannot_be_spent_twice(api, user):
    base = _board(api)
    kid = _child(api, base)
    room = _measure(api, base, "clean-room")
    api.patch(f"{base}/measures/{room['meta_id']}", {"points": 10}, format="json")
    _approve(api, base, _tick(api, base, kid["id"], room).data)
    one = api.post(f"{base}/rewards", {"name": "One", "cost": 8}, format="json").data
    two = api.post(f"{base}/rewards", {"name": "Two", "cost": 8}, format="json").data
    assert api.post(f"{base}/redeem", {"reward_id": one["id"], "child_id": kid["id"]}, format="json").status_code == 201
    assert api.post(f"{base}/redeem", {"reward_id": two["id"], "child_id": kid["id"]}, format="json").status_code == 400
    big = api.post(f"{base}/rewards", {"name": "Bike", "cost": 5000}, format="json").data
    assert big["saving_goal"] is True
    assert api.post(
        f"{base}/measures", {"name": "Penalty", "points": -5}, format="json"
    ).status_code == 400


def test_approve_all_and_notifications(api, user):
    from apps.notifications.models import Notification

    base = _board(api)
    kid = _child(api, base)
    _tick(api, base, kid["id"], _measure(api, base, "make-bed"), client_ref="abc")
    repeat = _tick(api, base, kid["id"], _measure(api, base, "make-bed"), client_ref="abc")
    assert repeat.status_code == 201
    _tick(api, base, kid["id"], _measure(api, base, "wash-dishes"))
    assert Notification.objects.filter(user=user, kind="kids.tick").count() == 2

    evening = datetime(2026, 12, 28, 19, 30, tzinfo=ZoneInfo("Africa/Johannesburg"))
    assert services.send_evening_digests(evening) == 1
    assert services.send_evening_digests(evening) == 0

    res = api.post(f"{base}/approvals/approve-all", {}, format="json")
    assert res.data["approved"] == 2
    assert Notification.objects.filter(user_id=kid["user_id"], kind="kids.approved").count() == 2


def test_reapplying_the_preset_keeps_parent_edits(api, user):
    from apps.competitions.models import Competition
    from apps.competitions.presets import apply_preset

    base = _board(api)
    bed = _measure(api, base, "make-bed")
    api.patch(f"{base}/measures/{bed['meta_id']}", {"points": 1}, format="json")
    apply_preset(Competition.objects.get(pk=base.rsplit("/", 1)[1]), "kids")
    assert float(_measure(api, base, "make-bed")["points"]) == 1
