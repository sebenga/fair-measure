"""KPI measures seed as ±1 per unit with Out of 10, and stay editable."""

from __future__ import annotations

from decimal import Decimal

import pytest

from apps.competitions.models import Competition, ScoringCategory
from apps.competitions.presets import workplace_measures

pytestmark = pytest.mark.django_db


def test_workplace_measures_use_standard_one_and_out_of_ten():
    rows = workplace_measures()
    assert rows
    assert all(abs(row["value"]) == 1 for row in rows)
    assert all(row["max_points_per_award"] == 10 for row in rows)
    deductions = [row for row in rows if row.get("is_deduction")]
    assert deductions
    assert all(row["value"] == -1 for row in deductions)
    assert all(row["value"] == 1 for row in rows if not row.get("is_deduction"))


def test_kpi_competition_seeds_one_per_unit_and_out_of_ten(api):
    created = api.post(
        "/api/v1/competitions",
        {"name": "Office KPI", "preset": "kpi"},
        format="json",
    )
    assert created.status_code == 201, created.data
    competition = Competition.objects.get(pk=created.data["id"])
    categories = list(competition.scoring_categories.all())
    assert categories
    assert all(abs(row.points) == Decimal("1") for row in categories)
    assert all(row.max_points_per_award == Decimal("10") for row in categories)
    deductions = [row for row in categories if row.is_deduction]
    assert deductions
    assert all(row.points == Decimal("-1") for row in deductions)

    first = next(row for row in categories if not row.is_deduction)
    edited = api.patch(
        f"/api/v1/competitions/{competition.id}/scoring-categories/{first.id}",
        {"points": "2", "max_points_per_award": "15"},
        format="json",
    )
    assert edited.status_code == 200, edited.data
    first.refresh_from_db()
    assert first.points == Decimal("2")
    assert first.max_points_per_award == Decimal("15")


def test_kpi_create_with_custom_categories_keeps_organiser_values(api):
    created = api.post(
        "/api/v1/competitions",
        {
            "name": "Custom KPI",
            "preset": "kpi",
            "scoring_categories": [
                {
                    "name": "Sale closed",
                    "points": "3",
                    "max_points_per_award": "20",
                    "description": "A signed deal.",
                }
            ],
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    row = ScoringCategory.objects.get(competition_id=created.data["id"])
    assert row.points == Decimal("3")
    assert row.max_points_per_award == Decimal("20")


def test_kpi_create_deduction_measure_stores_negative(api):
    created = api.post(
        "/api/v1/competitions",
        {
            "name": "Custom KPI deduct",
            "preset": "kpi",
            "scoring_categories": [
                {
                    "name": "Late fine",
                    "points": "1",
                    "is_deduction": True,
                    "max_points_per_award": "10",
                    "description": "Deduct for lateness.",
                    "measure_group": "attendance",
                }
            ],
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    row = ScoringCategory.objects.get(competition_id=created.data["id"])
    assert row.is_deduction is True
    assert row.points == Decimal("-1")
