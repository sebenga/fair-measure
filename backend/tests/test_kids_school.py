"""School development track: balanced wheel, fairness, witnesses and the term report."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.kids import school, school_calendar, services, witness
from apps.kids import school_catalogue as sc
from apps.kids.models import ChildProfile, SchoolCalendar, SchoolWitness, TaskTick

SAST = ZoneInfo("Africa/Johannesburg")


@pytest.fixture
def clock(monkeypatch):
    state = {"now": datetime(2026, 2, 11, 10, 0, tzinfo=SAST)}
    monkeypatch.setattr(timezone, "now", lambda: state["now"])
    school_calendar.clear_cache()

    def move(day: date):
        state["now"] = datetime(day.year, day.month, day.day, 10, 0, tzinfo=SAST)

    yield move
    school_calendar.clear_cache()


def _board(api):
    created = api.post("/api/v1/competitions", {"name": "Family", "preset": "kids"}, format="json")
    assert created.status_code == 201, created.data
    return f"/api/v1/kids/competitions/{created.data['id']}"


def _child(api, base, **extra):
    body = {"name": "Thandi Mokoena", "age": 10, "grade": 5, "pin": "1234", **extra}
    made = api.post(f"{base}/children", body, format="json")
    assert made.status_code == 201, made.data
    return made.data


def _school_child(api, base, **extra):
    return _child(api, base, school_track=True, **extra)


def _invite(api, base, kid, **extra):
    res = api.post(f"{base}/children/{kid}/witness-invites",
                   {"role": "coach", "label": "Coach Sipho", **extra}, format="json")
    assert res.status_code == 201, res.data
    return res.data


def _accept(code, client=None, **extra):
    client = client or APIClient()
    res = client.post(f"/api/v1/witness/invites/{code}/accept", {"name": "Sipho", **extra},
                      format="json")
    assert res.status_code == 201, res.data
    client.credentials(HTTP_AUTHORIZATION=f"Witness {res.data['witness_token']}")
    return client, res.data


def _witness(api, base, kid, **extra):
    return _accept(_invite(api, base, kid, **extra)["code"])


def _measures(api, base, track):
    return api.get(f"{base}/measures", {"track": track}).data


def _find(rows, suffix):
    return next(row for row in rows if row["code"].endswith(suffix))


@pytest.mark.parametrize("grade,phase", [(0, "foundation"), (5, "intermediate"), (8, "senior"),
                                         (11, "fet")])
def test_seeded_school_set_is_balanced_and_mostly_effort(api, user, clock, grade, phase):
    base = _board(api)
    kid = _child(api, base, grade=grade)
    home_before = {row["code"] for row in _measures(api, base, "home")}
    res = api.post(f"{base}/children/{kid['id']}/school-track", {}, format="json")
    assert res.status_code == 201, res.data
    assert res.data["phase"]["key"] == phase
    spokes = res.data["balance"]["spokes"]
    assert [row["key"] for row in spokes] == [key for key, _, _ in sc.SPOKES]
    for spoke in spokes:
        assert 0.10 <= spoke["share"] <= 0.35, spoke
        assert spoke["effort_share"] >= 0.60, spoke
    assert {row["code"] for row in _measures(api, base, "home")} == home_before


def test_goal_and_levels_combine_both_tracks(api, user, clock):
    base = _board(api)
    kid = _child(api, base)
    child = ChildProfile.objects.get(pk=kid["id"])
    home = services.expected_income(child)
    school.seed_school_track(child)
    child.refresh_from_db()
    total = services.expected_income(child)
    assert total > home
    assert child.weekly_goal["target_points"] == round(float(total) * 0.6)
    assert services.levels_for(child.competition, child)[1]["min_points"] == int(total) * 4


def test_witness_token_cannot_reach_family_endpoints(api, user, clock):
    base = _board(api)
    kid = _school_child(api, base)
    client, data = _witness(api, base, kid["id"])
    paths = [f"{base}/family", f"{base}/approvals", f"{base}/rewards", "/api/v1/auth/me",
             f"{base}/measures"]
    for path in paths:
        assert client.get(path).status_code == 403, path
    bearer = APIClient()
    bearer.credentials(HTTP_AUTHORIZATION=f"Bearer {data['witness_token']}")
    assert bearer.get(f"{base}/family").status_code == 403


def test_witness_only_sees_one_childs_school_measures(api, user, clock):
    base = _board(api)
    kid = _school_child(api, base)
    sibling = _school_child(api, base, name="Lwazi Mokoena")
    client, data = _witness(api, base, kid["id"])

    assert data["child_first_name"] == "Thandi"
    assert "Mokoena" not in str(data) and "Lwazi" not in str(data)
    children = client.get("/api/v1/witness/me/children").data
    assert [row["child_id"] for row in children] == [kid["id"]]

    home = _measures(api, base, "home")
    school_ids = {row["id"] for row in _measures(api, base, "school")}
    listed = client.get(f"/api/v1/witness/children/{kid['id']}/measures").data
    assert {row["id"] for row in listed["measures"]} <= school_ids
    assert "balance" not in listed

    refused = client.post(f"/api/v1/witness/children/{kid['id']}/ticks",
                          {"measure_id": home[0]["id"]}, format="json")
    assert refused.status_code == 403
    other = client.post(f"/api/v1/witness/children/{sibling['id']}/ticks",
                        {"measure_id": next(iter(school_ids))}, format="json")
    assert other.status_code == 403
    assert client.get(f"/api/v1/witness/children/{sibling['id']}/measures").status_code == 403


def test_witness_tick_is_auto_approved_and_moves_only_the_school_wheel(api, user, clock):
    base = _board(api)
    kid = _school_child(api, base)
    client, _ = _witness(api, base, kid["id"])
    practice = _find(_measures(api, base, "school"), "-practice")
    res = client.post(f"/api/v1/witness/children/{kid['id']}/ticks",
                      {"measure_id": practice["id"], "note": "Great effort"}, format="json")
    assert res.status_code == 201, res.data
    assert res.data["status"] == "approved"
    assert res.data["approved_by"] == "witness"
    assert res.data["witness_label"] == "Coach Sipho"
    assert api.get(f"{base}/approvals").data["ticks"] == []

    child = api.get(f"{base}/family").data["children"][0]
    assert Decimal(child["balance"]) == 1
    assert [row["key"] for row in child["growth_wheel"]] == ["chores", "education", "sport", "character"]
    assert all(Decimal(row["points"]) == 0 for row in child["growth_wheel"])
    extra = next(row for row in child["school_wheel"] if row["key"] == "extra_mural")
    assert Decimal(extra["points"]) == 1
    assert child["celebrate"]["witness_label"] == "Coach Sipho"

    weekly = api.get(f"{base}/weekly-report").data["children"][0]
    assert all(Decimal(row["points"]) == 0 for row in weekly["growth_wheel"])
    assert len(weekly["school_wheel"]) == 6

    task = next(row for row in api.get(f"{base}/today", {"child_id": kid["id"]}).data["tasks"]
                if row["category_id"] == practice["id"])
    assert task["approved_by"] == "witness" and task["witness_label"] == "Coach Sipho"
    assert TaskTick.objects.get(pk=res.data["id"]).currency == "points"

    assert api.post(f"{base}/ticks/{res.data['id']}/retract", {}, format="json").status_code == 400
    back = api.post(f"{base}/ticks/{res.data['id']}/retract", {"reason": "Wrong day"}, format="json")
    assert back.status_code == 200
    notices = client.get(f"/api/v1/witness/children/{kid['id']}/measures").data["notices"]
    assert "Wrong day" in notices[0]["message"]


def test_excused_miss_keeps_the_school_streak(api, user, clock):
    base = _board(api)
    kid = _school_child(api, base)
    client, _ = _witness(api, base, kid["id"])
    on_time = _find(_measures(api, base, "school"), "-on-time")
    url = f"/api/v1/witness/children/{kid['id']}"
    clock(date(2026, 2, 9))
    assert client.post(f"{url}/ticks", {"measure_id": on_time["id"]}, format="json").status_code == 201
    clock(date(2026, 2, 12))
    for day in ("2026-02-10", "2026-02-11"):
        res = client.post(f"{url}/excuse", {"measure_id": on_time["id"], "reason": "No transport",
                                            "day": day}, format="json")
        assert res.status_code == 201, res.data
    assert client.post(f"{url}/ticks", {"measure_id": on_time["id"]}, format="json").status_code == 201
    child = ChildProfile.objects.get(pk=kid["id"])
    assert child.school_streak_days == 2
    services._update_school_streak(child, date(2026, 2, 16))  # missed Friday: freeze
    assert child.school_streak_days == 3
    services._update_school_streak(child, date(2026, 2, 17))
    assert child.school_streak_days == 4
    services._update_school_streak(child, date(2026, 2, 20))  # two missed days
    assert child.school_streak_days == 1


def test_school_catalogue_is_fair():
    assert sc.validate_school_catalogue() == []
    for row in sc.all_school_measures():
        text = f"{row['label']} {row['definition']}"
        assert not sc.COST_OR_TRANSPORT.search(text), row["key"]
        assert not sc.SELECTION.search(text), row["key"]
        assert row["no_cost_alternative"]


@pytest.mark.parametrize("name", ["Made the first team", "Got the lead role",
                                  "Owns the right boots", "On the bus with the team"])
def test_unfair_school_measures_are_refused(api, user, name):
    base = _board(api)
    res = api.post(f"{base}/measures", {"name": name, "points": 5, "track": "school",
                                        "school_spoke": "extra_mural"}, format="json")
    assert res.status_code == 400


def test_term_end_sweep_expires_witness_tokens(api, user, clock):
    base = _board(api)
    kid = _school_child(api, base)
    invite = _invite(api, base, kid["id"])
    assert invite["expires_at"].startswith("2026-03-27")
    client, _ = _accept(invite["code"])
    assert client.get("/api/v1/witness/me/children").status_code == 200
    clock(date(2026, 3, 28))
    assert client.get("/api/v1/witness/me/children").status_code == 403
    assert witness.expire_witnesses() == 1
    row = SchoolWitness.objects.get(pk=invite["invite_id"])
    assert row.status == "expired" and row.token_hash == ""


def test_revoked_witness_loses_access_and_consent_is_recorded(api, user, clock):
    base = _board(api)
    kid = _school_child(api, base)
    invite = _invite(api, base, kid["id"])
    preview = APIClient().get(f"/api/v1/witness/invites/{invite['code']}").data
    assert "parent" in preview["disclosure"]
    client, _ = _accept(invite["code"])
    again = APIClient().post(f"/api/v1/witness/invites/{invite['code']}/accept", {"name": "X"},
                             format="json")
    assert again.status_code == 403
    consent = SchoolWitness.objects.get(pk=invite["invite_id"]).consent
    assert consent.policy_version == witness.POLICY_VERSION and consent.accepted_at
    res = api.delete(f"{base}/children/{kid['id']}/witness-invites/{invite['invite_id']}")
    assert res.status_code == 204
    assert client.get("/api/v1/witness/me/children").status_code == 403


def test_a_witness_holds_at_most_three_children_per_family(api, user, clock):
    base = _board(api)
    kids = [_school_child(api, base, name=name) for name in ("Amahle", "Bongani", "Cebo", "Dineo")]
    client, _ = _witness(api, base, kids[0]["id"])
    for kid in kids[1:3]:
        _accept(_invite(api, base, kid["id"])["code"], client)
    assert len(client.get("/api/v1/witness/me/children").data) == 3
    code = _invite(api, base, kids[3]["id"])["code"]
    res = client.post(f"/api/v1/witness/invites/{code}/accept", {"name": "Sipho"}, format="json")
    assert res.status_code == 403


def test_flags_stay_private_and_report_has_no_ranking(api, user, clock):
    base = _board(api)
    kid = _school_child(api, base)
    client, _ = _witness(api, base, kid["id"], subject="Maths")
    url = f"/api/v1/witness/children/{kid['id']}"
    res = client.post(f"{url}/flags", {"kind": "transport_problem", "note": "Taxi stopped"},
                      format="json")
    assert res.status_code == 201
    on_time = _find(_measures(api, base, "school"), "-on-time")
    client.post(f"{url}/ticks", {"measure_id": on_time["id"], "note": "Early again"}, format="json")
    for subject in ("Maths", "English"):
        api.post(f"{base}/exam-score", {"child_id": kid["id"], "percent": 70, "subject": subject},
                 format="json")

    report = api.get(f"{base}/school-report", {"child_id": kid["id"], "term": "2026-T1"}).data
    assert report["flags"][0]["kind"] == "transport_problem"
    assert report["attendance"]["days_present"] == 1
    assert len(report["marks"]) == 2
    assert report["witness_notes"][0]["note"] == "Early again"
    assert not {"rank", "position", "children"} & set(report)

    shared = api.get(f"{base}/school-report", {"child_id": kid["id"], "shared": 1}).data
    assert "flags" not in shared

    token = api.post(f"{base}/children/{kid['id']}/unlock", {"pin": "1234"}, format="json").data[
        "child_token"]
    child_client = APIClient()
    child_client.credentials(HTTP_X_CHILD_TOKEN=token)
    mine = child_client.get(f"{base}/school-report").data
    assert "flags" not in mine
    dash = child_client.get(f"{base}/children/{kid['id']}/dashboard").data
    assert "Taxi stopped" not in str(dash)
    assert all(Decimal(row["points"]) == 0 for row in dash["growth_wheel"])

    seen = client.get(f"{url}/report", {"term": "2026-T1"}).data
    assert "flags" not in seen
    assert [row["subject"] for row in seen["marks"]] == ["Maths"]

    activity = api.get(f"{base}/children/{kid['id']}/witness-activity").data
    assert activity["flags"] and activity["activity"][0]["kind"] == "tick"


def test_calendar_cadences_and_caps(api, user, clock):
    term4 = SchoolCalendar.objects.get(country="ZA", year=2026, term=4)
    assert term4.ends_on == date(2026, 12, 9)
    assert not school_calendar.is_school_day(date(2026, 6, 15))

    base = _board(api)
    kid = _school_child(api, base)
    client, _ = _witness(api, base, kid["id"])
    url = f"/api/v1/witness/children/{kid['id']}"
    rows = _measures(api, base, "school")
    practice = _find(rows, "-practice")
    test = _find(rows, "-test-passed")
    for row, value in ((practice, 4), (_find(rows, "-pe"), 5)):
        assert api.patch(f"{base}/measures/{row['meta_id']}", {"points": value},
                         format="json").status_code == 200
    assert client.post(f"{url}/ticks", {"measure_id": test["id"]}, format="json").status_code == 400
    client.post(f"{url}/settings", {"assessment_window": True}, format="json")
    assert client.post(f"{url}/ticks", {"measure_id": test["id"], "subject": "Maths"},
                       format="json").status_code == 201
    exam = api.post(f"{base}/exam-score", {"child_id": kid["id"], "percent": 75, "subject": "Maths"},
                    format="json")
    assert len(exam.data["resolved_ticks"]) == 1

    for offset in range(3):
        clock(date(2026, 2, 9) + timedelta(days=offset))
        assert client.post(f"{url}/ticks", {"measure_id": practice["id"]},
                           format="json").status_code == 201
    clock(date(2026, 2, 12))
    assert client.post(f"{url}/ticks", {"measure_id": practice["id"]}, format="json").status_code == 400
    pe = _find(rows, "-pe")
    assert client.post(f"{url}/ticks", {"measure_id": pe["id"]}, format="json").data["awarded"] == "3"
    game = _find(rows, "-break")
    assert client.post(f"{url}/ticks", {"measure_id": game["id"]}, format="json").status_code == 400

    clock(date(2026, 12, 15))
    tasks = api.get(f"{base}/today", {"child_id": kid["id"]}).data["tasks"]
    school_tasks = [row["code"] for row in tasks if row["track"] == "school"]
    assert school_tasks and all("holiday" in code or "library" in code for code in school_tasks)
    assert api.get(f"{base}/family").data["school_prompt"]["key"] == "2026-T4"
    assert school.send_school_report_prompts() == 1
    assert school.send_school_report_prompts() == 0


def test_parent_can_move_a_measure_between_tracks(api, user, clock):
    base = _board(api)
    _school_child(api, base)
    home = _measures(api, base, "home")[0]
    moved = api.patch(f"{base}/measures/{home['meta_id']}", {"track": "school"}, format="json")
    assert moved.status_code == 200, moved.data
    assert moved.data["track"] == "school" and moved.data["school_spoke"] in sc.SPOKE_LABELS
    back = api.patch(f"{base}/measures/{home['meta_id']}", {"track": "home"}, format="json")
    assert back.data["track"] == "home" and back.data["school_spoke"] == ""


def test_moving_a_shared_measure_only_moves_it_for_one_child(api, user, clock):
    base = _board(api)
    first = _school_child(api, base)
    second = _school_child(api, base, name="Lerato Mokoena")
    shared = _find(_measures(api, base, "school"), "practice")
    res = api.patch(f"{base}/children/{first['id']}/school-track",
                    {"measure": shared["meta_id"], "action": "home"}, format="json")
    assert res.status_code == 200, res.data
    one = ChildProfile.objects.get(pk=first["id"])
    two = ChildProfile.objects.get(pk=second["id"])
    assert any(m.category.name == shared["name"] and not services.is_school(m)
               for m in services.child_measures(one))
    assert any(m.category.name == shared["name"] for m in school.school_measures(two))


def test_school_points_start_at_one_and_edit_for_one_child(api, user, clock):
    base = _board(api)
    first = _school_child(api, base)
    second = _school_child(api, base, name="Lerato Mokoena")
    rows = _measures(api, base, "school")
    assert {Decimal(row["points"]) for row in rows} == {Decimal(1)}
    shared = _find(rows, "-practice")
    url = f"{base}/children/{first['id']}/school-track"
    assert api.patch(url, {"measure": shared["meta_id"], "action": "points", "points": 0},
                     format="json").status_code == 400
    res = api.patch(url, {"measure": shared["meta_id"], "action": "points", "points": 6}, format="json")
    assert res.status_code == 200, res.data
    for kid, expected in ((first, 6), (second, 1)):
        child = ChildProfile.objects.get(pk=kid["id"])
        meta = next(m for m in school.school_measures(child) if m.category.name == shared["name"])
        assert meta.category.points == expected
        assert meta.effort_tier == shared["effort_tier"]
