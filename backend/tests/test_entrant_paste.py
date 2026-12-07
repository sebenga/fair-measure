"""A pasted list or a spreadsheet column becomes entrants in one request."""

import pytest

pytestmark = pytest.mark.django_db

EIGHT = [
    "North Side",
    "South Side",
    "East End",
    "West Riding",
    "Central",
    "Harbour",
    "Riverside",
    "Hilltop",
]


def _league(api, name="Saturday list"):
    response = api.post(
        "/api/v1/competitions",
        {"name": name, "preset": "soccer", "status": "draft"},
        format="json",
    )
    assert response.status_code == 201, response.data
    return response.data["id"]


def test_a_pasted_list_of_eight_creates_eight_entrants(api):
    competition_id = _league(api)
    response = api.post(
        f"/api/v1/competitions/{competition_id}/participants/bulk",
        {"names": [*EIGHT[:4], "", "north side", *EIGHT[4:]]},
        format="json",
    )
    assert response.status_code == 201, response.data
    created = sorted(row["name"] for row in response.data["created"])
    assert created == sorted(EIGHT)
    assert response.data["skipped"] == ["north side"]
    listed = api.get(f"/api/v1/competitions/{competition_id}/participants")
    assert listed.status_code == 200
    assert len(listed.data["results"]) == 8


def test_names_already_in_the_league_are_skipped(api):
    competition_id = _league(api, "Second paste")
    first = api.post(
        f"/api/v1/competitions/{competition_id}/participants/bulk",
        {"names": ["North Side"]},
        format="json",
    )
    assert first.status_code == 201, first.data
    again = api.post(
        f"/api/v1/competitions/{competition_id}/participants/bulk",
        {"names": ["North Side", "New Town"]},
        format="json",
    )
    assert again.status_code == 201, again.data
    assert [row["name"] for row in again.data["created"]] == ["New Town"]
    assert again.data["skipped"] == ["North Side"]


def test_a_logged_out_visitor_cannot_paste_entrants(anon_api, api):
    competition_id = _league(api, "Closed list")
    response = anon_api.post(
        f"/api/v1/competitions/{competition_id}/participants/bulk",
        {"names": ["North Side"]},
        format="json",
    )
    assert response.status_code in (401, 403)
