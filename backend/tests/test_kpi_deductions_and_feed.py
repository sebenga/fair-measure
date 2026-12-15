"""KPI deductions subtract, score-assist posts to the feed, and approvals gate the table."""

from __future__ import annotations

from decimal import Decimal

import pytest

from apps.competitions.models import Competition, Membership, Participant, ScoringCategory
from apps.core.permissions import Role
from apps.fixtures.models import ScoreEvent
from apps.social.models import Post
from apps.standings.models import StandingRow

pytestmark = pytest.mark.django_db


def _make_kpi(api, user, **extra):
    body = {"name": "Office KPI", "preset": "kpi", "status": "active", **extra}
    created = api.post("/api/v1/competitions", body, format="json")
    assert created.status_code == 201, created.data
    return Competition.objects.get(pk=created.data["id"])


def test_workplace_measures_seed_deductions_negative():
    from apps.competitions.presets import workplace_measures

    rows = {row["key"]: row for row in workplace_measures()}
    assert rows["unplanned-absence"]["value"] == -1
    assert rows["unplanned-absence"]["is_deduction"] is True
    assert rows["policy-breach"]["value"] == -1
    assert rows["policy-breach"]["is_deduction"] is True
    assert rows["early-arrival"]["value"] == 1
    assert rows["early-arrival"]["is_deduction"] is False


def test_kpi_competition_seeds_deduction_categories(api):
    competition = _make_kpi(api, None)
    absence = competition.scoring_categories.get(code="unplanned-absence")
    breach = competition.scoring_categories.get(code="policy-breach")
    assert absence.is_deduction is True
    assert absence.points == Decimal("-1")
    assert breach.is_deduction is True
    assert breach.points == Decimal("-1")


def test_logging_deduction_subtracts_from_table(api, user):
    competition = _make_kpi(api, user)
    person = Participant.objects.create(
        competition=competition, name="Sipho", kind="individual"
    )
    early = competition.scoring_categories.get(code="early-arrival")
    absence = competition.scoring_categories.get(code="unplanned-absence")

    plus = api.post(
        f"/api/v1/competitions/{competition.id}/score-assist",
        {
            "kind": "criterion",
            "participant": str(person.id),
            "scoring_category": str(early.id),
            "quantity": "2",
            "note": "Arrived early twice",
        },
        format="json",
    )
    assert plus.status_code == 201, plus.data

    minus = api.post(
        f"/api/v1/competitions/{competition.id}/score-assist",
        {
            "kind": "criterion",
            "participant": str(person.id),
            "scoring_category": str(absence.id),
            "quantity": "1",
            "note": "Missed a day",
        },
        format="json",
    )
    assert minus.status_code == 201, minus.data
    assert Decimal(minus.data["awarded"]) == Decimal("-1")

    row = StandingRow.objects.get(competition=competition, participant=person)
    assert row.points == Decimal("1")


def test_score_assist_publishes_kpi_feed_post(api, user):
    competition = _make_kpi(api, user)
    person = Participant.objects.create(
        competition=competition, name="Thandi Mokoena", kind="individual"
    )
    early = competition.scoring_categories.get(code="early-arrival")
    response = api.post(
        f"/api/v1/competitions/{competition.id}/score-assist",
        {
            "kind": "criterion",
            "participant": str(person.id),
            "scoring_category": str(early.id),
            "quantity": "1",
            "note": "Clocked in at 07:50",
        },
        format="json",
    )
    assert response.status_code == 201, response.data
    post = Post.objects.filter(competition=competition).order_by("-created_at").first()
    assert post is not None
    assert "Thandi Mokoena" in post.body
    assert "earned" in post.body
    assert "Clocked in at 07:50" in post.body


def test_require_manager_approval_keeps_staff_entry_pending(api, user):
    from django.contrib.auth import get_user_model

    competition = _make_kpi(api, user, settings_json={"require_manager_approval": True})
    # Merge setting onto stored settings (create may replace settings_json).
    settings = dict(competition.settings_json or {})
    settings["require_manager_approval"] = True
    competition.settings_json = settings
    competition.save(update_fields=["settings_json"])

    User = get_user_model()
    staff = User.objects.create_user(email="staff@example.com", password="fairmeasure")
    Membership.objects.create(competition=competition, user=staff, role=Role.SCORER)
    person = Participant.objects.create(
        competition=competition, name="Alex", kind="individual"
    )
    early = competition.scoring_categories.get(code="early-arrival")

    api.force_authenticate(user=staff)
    response = api.post(
        f"/api/v1/competitions/{competition.id}/score-assist",
        {
            "kind": "criterion",
            "participant": str(person.id),
            "scoring_category": str(early.id),
            "quantity": "1",
            "note": "Staff logged this",
        },
        format="json",
    )
    assert response.status_code == 201, response.data
    assert response.data["pending"] is True
    event = ScoreEvent.objects.get(pk=response.data["id"])
    assert event.review_status == ScoreEvent.ReviewStatus.PENDING
    assert not StandingRow.objects.filter(
        competition=competition, participant=person, points__gt=0
    ).exists()

    api.force_authenticate(user=user)
    approved = api.post(
        f"/api/v1/competitions/{competition.id}/score-assist/{event.id}/review",
        {"approve": True},
        format="json",
    )
    assert approved.status_code == 200, approved.data
    row = StandingRow.objects.get(competition=competition, participant=person)
    assert row.points == Decimal("1")


def test_kpi_report_csv_for_organiser(api, user):
    competition = _make_kpi(api, user)
    person = Participant.objects.create(
        competition=competition, name="Lebo", kind="individual"
    )
    early = competition.scoring_categories.get(code="early-arrival")
    api.post(
        f"/api/v1/competitions/{competition.id}/score-assist",
        {
            "kind": "criterion",
            "participant": str(person.id),
            "scoring_category": str(early.id),
            "quantity": "3",
            "note": "Week total",
        },
        format="json",
    )
    report = api.get(f"/api/v1/competitions/{competition.id}/kpi-report")
    assert report.status_code == 200
    assert "text/csv" in report["Content-Type"]
    body = report.content.decode("utf-8")
    assert "Lebo" in body
    assert "standing" in body
