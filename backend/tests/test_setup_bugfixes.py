"""Regression tests for Setup / scoring bugfixes."""

from __future__ import annotations

from decimal import Decimal

import pytest

from apps.competitions.models import Competition, Participant, ScoringCategory
from apps.core.management.commands.seed_demo import Command as SeedDemoCommand


@pytest.mark.django_db
def test_sponsor_href_accepts_urls_without_a_scheme(api):
    created = api.post(
        "/api/v1/competitions",
        {
            "name": "Sponsored board",
            "preset": "custom",
            "scoring_basis": "criteria",
            "scoring_categories": [{"name": "Points", "points": "1", "affects_score": True}],
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    competition_id = created.data["id"]

    sponsor = api.post(
        f"/api/v1/competitions/{competition_id}/sponsors",
        {"name": "Harbour Bank", "href": "harbour.example", "visible": True},
        format="json",
    )
    assert sponsor.status_code == 201, sponsor.data
    assert sponsor.data["href"] == "https://harbour.example"

    already = api.post(
        f"/api/v1/competitions/{competition_id}/sponsors",
        {"name": "Other Co", "href": "https://other.example/path", "visible": True},
        format="json",
    )
    assert already.status_code == 201, already.data
    assert already.data["href"] == "https://other.example/path"


@pytest.mark.django_db
def test_score_assist_rejects_criteria_that_do_not_count_toward_the_table(api):
    created = api.post(
        "/api/v1/competitions",
        {
            "name": "Quiet board",
            "preset": "custom",
            "scoring_basis": "criteria",
            "scoring_categories": [
                {"name": "Attendance note", "points": "1", "affects_score": False}
            ],
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    competition_id = created.data["id"]
    detail = api.get(f"/api/v1/competitions/{competition_id}")
    category_id = detail.data["scoring_categories"][0]["id"]
    participant = Participant.objects.create(competition_id=competition_id, name="Ada")

    denied = api.post(
        f"/api/v1/competitions/{competition_id}/score-assist",
        {
            "kind": "criterion",
            "participant": str(participant.id),
            "scoring_category": category_id,
            "quantity": "8",
            "note": "Eight shifts logged on paper.",
        },
        format="json",
    )
    assert denied.status_code == 400, denied.data
    message = str(denied.data)
    assert "count toward the table" in message.lower() or "Counts toward" in message

    table = api.get(f"/api/v1/competitions/{competition_id}/standings")
    rows = table.data.get("rows") or []
    assert all(Decimal(row["points"]) == 0 for row in rows) or not rows


@pytest.mark.django_db
def test_thursday_night_rugby_seed_uses_rugby_not_soccer(db):
    command = SeedDemoCommand()
    owner = command._ensure_user("rugby-owner@example.com", "Rugby Owner", "fairmeasure")
    members = [
        command._ensure_user(f"rugby{i}@example.com", f"Player {i}", "fairmeasure")
        for i in range(4)
    ]
    competition = command._create_competition("Thursday Night Rugby", owner, members)
    assert competition.sport.lower().startswith("rugby")
    assert competition.settings_json.get("preset") == "rugby_union"
    assert competition.settings_json.get("family") == "rugby_union"
    assert "soccer" not in (competition.sport or "").lower()
    codes = set(
        ScoringCategory.objects.filter(competition=competition).values_list("code", flat=True)
    )
    assert "try" in codes
    assert "goal" not in codes
