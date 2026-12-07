"""The empty list opens one shared finished league, and it is not theirs."""

import pytest

pytestmark = pytest.mark.django_db


def test_the_sample_league_is_public_finished_and_reused(api, anon_api):
    first = anon_api.get("/api/v1/demos/sample")
    assert first.status_code == 200, first.data
    competition_id = first.data["competition_id"]
    assert first.data["name"] == "A finished league"

    again = anon_api.get("/api/v1/demos/sample")
    assert again.status_code == 200
    assert again.data["competition_id"] == competition_id

    detail = anon_api.get(f"/api/v1/competitions/{competition_id}")
    assert detail.status_code == 200, detail.data
    assert detail.data["name"] == "A finished league"
    assert detail.data["is_private"] is False
    assert detail.data["show_on_landing"] is False
    assert len(detail.data["participants"]) >= 8

    standings = anon_api.get(f"/api/v1/competitions/{competition_id}/standings")
    assert standings.status_code == 200, standings.data
    assert standings.data["rows"]

    mine = api.get("/api/v1/competitions", {"mine": "true"})
    assert mine.status_code == 200
    assert competition_id not in {row["id"] for row in mine.data["results"]}
