"""Optional max points per criterion award — set on the criterion rule."""

from __future__ import annotations

from decimal import Decimal

import pytest

from apps.competitions.models import Competition, Participant

pytestmark = pytest.mark.django_db


def _custom_board(
    api,
    *,
    max_points=None,
    legacy_competition_max=None,
    score_all=False,
    points="2",
):
    category = {
        "name": "Sales closed",
        "description": "Deals closed in the period.",
        "points": points,
    }
    if max_points is not None:
        category["max_points_per_award"] = max_points
    settings = {}
    if legacy_competition_max is not None:
        settings["max_points_per_award"] = legacy_competition_max
    if score_all:
        settings["score_all_on_criterion"] = True
    created = api.post(
        "/api/v1/competitions",
        {
            "name": "Capped board",
            "preset": "custom",
            "scoring_basis": "criteria",
            "scoring_categories": [category],
            "settings_json": settings,
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    competition = Competition.objects.get(pk=created.data["id"])
    if score_all:
        stored = dict(competition.settings_json or {})
        stored["score_all_on_criterion"] = True
        competition.settings_json = stored
        competition.save(update_fields=["settings_json", "updated_at"])
    row = competition.scoring_categories.get()
    participant = Participant.objects.create(competition=competition, name="Ada")
    return competition, row, participant


def test_create_persists_max_points_on_criterion(api):
    competition, category, _ = _custom_board(api, max_points="10")
    assert category.max_points_per_award == Decimal("10")

    updated = api.patch(
        f"/api/v1/competitions/{competition.id}/scoring-categories/{category.id}",
        {"max_points_per_award": "25"},
        format="json",
    )
    assert updated.status_code == 200, updated.data
    category.refresh_from_db()
    assert category.max_points_per_award == Decimal("25")

    cleared = api.patch(
        f"/api/v1/competitions/{competition.id}/scoring-categories/{category.id}",
        {"max_points_per_award": None},
        format="json",
    )
    assert cleared.status_code == 200, cleared.data
    category.refresh_from_db()
    assert category.max_points_per_award is None


def test_award_at_or_under_max_succeeds(api):
    competition, category, participant = _custom_board(api, max_points="10", points="2")

    at_max = api.post(
        f"/api/v1/competitions/{competition.id}/score-assist",
        {
            "kind": "criterion",
            "participant": str(participant.id),
            "scoring_category": str(category.id),
            "quantity": "5",
            "note": "Five deals — ten points.",
        },
        format="json",
    )
    assert at_max.status_code == 201, at_max.data
    assert Decimal(at_max.data["awarded"]) == Decimal("10")


def test_award_over_max_is_rejected(api):
    competition, category, participant = _custom_board(api, max_points="10", points="2")

    refused = api.post(
        f"/api/v1/competitions/{competition.id}/score-assist",
        {
            "kind": "criterion",
            "participant": str(participant.id),
            "scoring_category": str(category.id),
            "quantity": "6",
            "note": "Too many points in one award.",
        },
        format="json",
    )
    assert refused.status_code == 400
    assert "maximum" in str(refused.data).lower()


def test_unset_max_allows_large_award(api):
    competition, category, participant = _custom_board(api, max_points=None, points="2")

    awarded = api.post(
        f"/api/v1/competitions/{competition.id}/score-assist",
        {
            "kind": "criterion",
            "participant": str(participant.id),
            "scoring_category": str(category.id),
            "quantity": "50",
            "note": "No ceiling set — original scoring.",
        },
        format="json",
    )
    assert awarded.status_code == 201, awarded.data
    assert Decimal(awarded.data["awarded"]) == Decimal("100")


def test_legacy_competition_max_still_enforced_when_criterion_unset(api):
    competition, category, participant = _custom_board(
        api, max_points=None, legacy_competition_max="8", points="2"
    )
    assert category.max_points_per_award is None

    refused = api.post(
        f"/api/v1/competitions/{competition.id}/score-assist",
        {
            "kind": "criterion",
            "participant": str(participant.id),
            "scoring_category": str(category.id),
            "quantity": "5",
            "note": "Legacy competition ceiling.",
        },
        format="json",
    )
    assert refused.status_code == 400

    ok = api.post(
        f"/api/v1/competitions/{competition.id}/score-assist",
        {
            "kind": "criterion",
            "participant": str(participant.id),
            "scoring_category": str(category.id),
            "quantity": "4",
            "note": "Under legacy competition ceiling.",
        },
        format="json",
    )
    assert ok.status_code == 201, ok.data


def test_criterion_rule_overrides_legacy_competition_max(api):
    competition, category, participant = _custom_board(
        api, max_points="20", legacy_competition_max="8", points="2"
    )

    ok = api.post(
        f"/api/v1/competitions/{competition.id}/score-assist",
        {
            "kind": "criterion",
            "participant": str(participant.id),
            "scoring_category": str(category.id),
            "quantity": "10",
            "note": "Criterion rule is 20; competition legacy is 8.",
        },
        format="json",
    )
    assert ok.status_code == 201, ok.data
    assert Decimal(ok.data["awarded"]) == Decimal("20")


def test_criterion_round_entry_over_max_fails(api):
    competition, category, ada = _custom_board(
        api, max_points="6", points="2", score_all=True
    )
    ben = Participant.objects.create(competition=competition, name="Ben")

    refused = api.post(
        f"/api/v1/competitions/{competition.id}/score-assist",
        {
            "kind": "criterion_round",
            "scoring_category": str(category.id),
            "note": "Week board.",
            "entries": [
                {"participant": str(ada.id), "quantity": "2"},
                {"participant": str(ben.id), "quantity": "4"},
            ],
        },
        format="json",
    )
    assert refused.status_code == 400
    assert "maximum" in str(refused.data).lower()

    ok = api.post(
        f"/api/v1/competitions/{competition.id}/score-assist",
        {
            "kind": "criterion_round",
            "scoring_category": str(category.id),
            "note": "Week board under the cap.",
            "entries": [
                {"participant": str(ada.id), "quantity": "2"},
                {"participant": str(ben.id), "quantity": "3"},
            ],
        },
        format="json",
    )
    assert ok.status_code == 201, ok.data
