"""Fixture generation reuses the competition start date instead of asking again."""

from datetime import date

import pytest

pytestmark = pytest.mark.django_db


def test_generate_uses_the_competition_start_date_when_the_request_omits_it(
    api, competition, participants
):
    competition.starts_on = date(2026, 9, 5)
    competition.match_weekdays = [5]
    competition.save(update_fields=["starts_on", "match_weekdays"])

    omitted = api.post(
        f"/api/v1/competitions/{competition.id}/fixtures/generate",
        {"method": "round_robin", "kickoff": "15:00:00"},
        format="json",
    )
    assert omitted.status_code == 201, omitted.data
    assert "2026-09-05" in {row["scheduled_at"][:10] for row in omitted.data}

    competition.fixtures.all().delete()
    blank = api.post(
        f"/api/v1/competitions/{competition.id}/fixtures/generate",
        {"method": "round_robin", "starts_on": "", "kickoff": "15:00:00"},
        format="json",
    )
    assert blank.status_code == 201, blank.data
    assert "2026-09-05" in {row["scheduled_at"][:10] for row in blank.data}


def test_generate_asks_for_a_start_date_only_when_the_competition_has_none(
    api, competition, participants
):
    assert competition.starts_on is None
    response = api.post(
        f"/api/v1/competitions/{competition.id}/fixtures/generate",
        {"method": "round_robin", "kickoff": "15:00:00"},
        format="json",
    )
    assert response.status_code == 400
    detail = response.data["error"]["detail"]["starts_on"]
    text = detail[0] if isinstance(detail, list) else str(detail)
    assert "start date" in text.lower()
    assert "required" not in text.lower()
