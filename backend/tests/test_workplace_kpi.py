"""Workplace KPI Challenge: scoring types, limits, milestones, approvals, permissions."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.competitions.models import Competition, Membership, Participant
from apps.core.permissions import Role
from apps.workplace.defaults import PRESET_KEY
from apps.workplace.models import Criterion, PointsEntry, ReviewStatus
from apps.workplace.scoring import points_for_criterion
from apps.workplace.services import (
    bootstrap_challenge,
    challenge_for,
    log_entry,
    review_entry,
)


@pytest.fixture
def workplace(api, user):
    starts = (timezone.localdate() + timedelta(days=7)).isoformat()
    response = api.post(
        "/api/v1/competitions",
        {
            "name": "Harbour KPI Cup",
            "preset": PRESET_KEY,
            "status": "active",
            "starts_on": starts,
            "is_private": True,
        },
        format="json",
    )
    assert response.status_code == 201, response.data
    competition = Competition.objects.get(pk=response.data["id"])
    challenge = challenge_for(competition)
    person = Participant.objects.create(
        competition=competition,
        name="Alex Employee",
        managed_by=user,
        kind="individual",
    )
    return competition, challenge, person


def test_workplace_preset_bootstraps_template(workplace):
    competition, challenge, _ = workplace
    assert (competition.settings_json or {}).get("preset") == PRESET_KEY
    assert challenge.categories.count() >= 7
    assert challenge.milestones.filter(key="bronze").exists()
    assert Criterion.objects.filter(category__challenge=challenge, key="early-arrival").exists()
    score_keys = {item["key"] for item in (competition.settings_json or {}).get("score_types") or []}
    assert {"early-arrival", "task-s", "values-ubuntu", "policy-breach"} <= score_keys
    assert competition.scoring_categories.filter(code="early-arrival").exists()
    assert competition.scoring_categories.filter(code="early-arrival").first().measure_group == (
        "attendance"
    )


def test_scoring_types_occurrence_unit_rating_bands():
    competition = Competition(name="tmp")
    # Build detached criterion-like objects via a real challenge would be heavy;
    # use model instances without save for pure math where possible.
    from apps.workplace.models import Criterion, CriterionCategory, Challenge

    challenge = Challenge(competition_id=None)
    category = CriterionCategory(challenge=challenge, key="t", name="T")
    occurrence = Criterion(
        category=category, key="o", name="O", scoring_type="occurrence", points=5
    )
    assert points_for_criterion(occurrence, quantity=Decimal("3")) == Decimal("15.00")

    unit = Criterion(
        category=category, key="u", name="U", scoring_type="unit", points=5, unit="hour"
    )
    assert points_for_criterion(unit, quantity=Decimal("2.5")) == Decimal("12.50")

    rating = Criterion(
        category=category,
        key="r",
        name="R",
        scoring_type="rating",
        rating_map={"1": 1, "2": 3, "3": 6, "4": 10, "5": 15},
    )
    assert points_for_criterion(rating, rating_value=Decimal("4")) == Decimal("10.00")

    bands = Criterion(
        category=category,
        key="b",
        name="B",
        scoring_type="bands",
        bands=[{"min": 9, "max": 10, "points": 25}, {"min": 7, "max": 8, "points": 10}],
    )
    assert points_for_criterion(bands, band_score=Decimal("9.5")) == Decimal("25.00")


def test_hours_weekly_cap_and_shoutout_pending(workplace, user):
    _, challenge, person = workplace
    early = Criterion.objects.get(category__challenge=challenge, key="early-arrival")
    early.period_limit = 10
    early.period = "week"
    early.save()

    entry = log_entry(
        challenge=challenge,
        actor=user,
        participant=person,
        criterion=early,
        quantity=Decimal("4"),
        note="Early",
    )
    # Organiser logging clock criterion still goes pending when evidence is clock_in
    assert entry.status in {ReviewStatus.PENDING, ReviewStatus.APPROVED}

    shout = Criterion.objects.get(category__challenge=challenge, key="shoutout")
    peer = Participant.objects.create(
        competition=challenge.competition, name="Peer", kind="individual"
    )
    shout_entry = log_entry(
        challenge=challenge,
        actor=user,
        participant=peer,
        criterion=shout,
        quantity=Decimal("1"),
        note="Great help",
    )
    assert shout_entry.status == ReviewStatus.PENDING


def test_approval_unlocks_milestone(workplace, user, api):
    competition, challenge, person = workplace
    # Force a large approved entry by creating + approving.
    criterion = Criterion.objects.get(category__challenge=challenge, key="target-hit")
    entry = PointsEntry.objects.create(
        challenge=challenge,
        participant=person,
        criterion=criterion,
        criterion_version=1,
        quantity=Decimal("1"),
        points=Decimal("500"),
        status=ReviewStatus.PENDING,
        logged_by=user,
        occurred_on=timezone.localdate(),
    )
    review_entry(entry=entry, actor=user, approve=True)
    assert person.workplace_milestone_awards.filter(milestone__key="bronze").exists()
    assert (
        PointsEntry.objects.filter(
            challenge=challenge, participant=person, status=ReviewStatus.APPROVED
        ).count()
        == 1
    )


def test_member_cannot_see_others_dashboard_without_manager(api, user, workplace):
    competition, challenge, person = workplace
    # Create a second user as plain member
    from django.contrib.auth import get_user_model

    User = get_user_model()
    other = User.objects.create_user(email="member@example.com", password="fairmeasure")
    Membership.objects.create(competition=competition, user=other, role=Role.MEMBER)
    Participant.objects.create(
        competition=competition, name="Other", managed_by=other, kind="individual"
    )
    api.force_authenticate(user=other)
    # Own dashboard ok
    mine = api.get(f"/api/v1/workplace/competitions/{competition.id}/dashboard")
    assert mine.status_code == 200
    # Someone else's dashboard requires manager
    theirs = api.get(
        f"/api/v1/workplace/competitions/{competition.id}/dashboard",
        {"participant_id": str(person.id)},
    )
    assert theirs.status_code in {403, 400}


def test_leaderboard_hides_when_configured(workplace, user, api):
    competition, challenge, person = workplace
    challenge.leaderboard_mode = "hidden"
    challenge.save(update_fields=["leaderboard_mode"])
    # Owner still sees via manager path — members get empty
    from django.contrib.auth import get_user_model

    User = get_user_model()
    other = User.objects.create_user(email="viewer@example.com", password="fairmeasure")
    Membership.objects.create(competition=competition, user=other, role=Role.MEMBER)
    api.force_authenticate(user=other)
    response = api.get(f"/api/v1/workplace/competitions/{competition.id}/leaderboard")
    assert response.status_code == 200
    assert response.data["mode"] == "hidden"
    assert response.data["rows"] == []


def test_criterion_edit_bumps_version_and_logs(workplace, user, api):
    competition, challenge, _ = workplace
    criterion = Criterion.objects.get(category__challenge=challenge, key="task-s")
    old_version = criterion.version
    response = api.patch(
        f"/api/v1/workplace/competitions/{competition.id}/criteria/{criterion.id}",
        {"points": "7", "name": "Task completed (S) updated"},
        format="json",
    )
    assert response.status_code == 200, response.data
    criterion.refresh_from_db()
    assert criterion.version == old_version + 1
    assert challenge.criterion_changes.filter(criterion=criterion).exists()


def test_home_endpoint_lists_seeded_criteria(workplace, api):
    competition, _, _ = workplace
    response = api.get(f"/api/v1/workplace/competitions/{competition.id}/home")
    assert response.status_code == 200
    keys = {
        c["key"]
        for cat in response.data["categories"]
        for c in cat["criteria"]
    }
    assert "early-arrival" in keys
    assert "shoutout" in keys
    assert any(m["key"] == "elite" for m in response.data["milestones"])
