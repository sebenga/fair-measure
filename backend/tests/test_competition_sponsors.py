"""Sponsors on a competition, and who is allowed to see them."""

from __future__ import annotations

import pytest

pytestmark = pytest.mark.django_db


def test_visible_sponsors_show_on_the_competition_and_hidden_ones_do_not(api, anon_api):
    created = api.post("/api/v1/competitions", {"name": "Sunday Soccer", "preset": "soccer"}, format="json")
    assert created.status_code == 201
    competition_id = created.data["id"]

    shown = api.post(
        f"/api/v1/competitions/{competition_id}/sponsors",
        {"name": "Millwater", "logo_url": "https://example.com/logo.png", "visible": True},
        format="json",
    )
    hidden = api.post(
        f"/api/v1/competitions/{competition_id}/sponsors",
        {"name": "Quiet Co", "visible": False},
        format="json",
    )
    assert shown.status_code == 201
    assert hidden.status_code == 201

    owner = api.get(f"/api/v1/competitions/{competition_id}")
    owner_names = {row["name"] for row in owner.data["sponsors"]}
    assert owner_names == {"Millwater", "Quiet Co"}

    public = anon_api.get(f"/api/v1/competitions/{competition_id}")
    assert public.status_code == 200
    assert [row["name"] for row in public.data["sponsors"]] == ["Millwater"]

    public_list = anon_api.get(f"/api/v1/competitions/{competition_id}/sponsors")
    assert public_list.status_code == 200
    assert [row["name"] for row in public_list.data["results"]] == ["Millwater"]

    turned_on = api.patch(
        f"/api/v1/competitions/{competition_id}/sponsors/{hidden.data['id']}",
        {"visible": True},
        format="json",
    )
    assert turned_on.status_code == 200
    again = anon_api.get(f"/api/v1/competitions/{competition_id}/sponsors")
    assert {row["name"] for row in again.data["results"]} == {"Millwater", "Quiet Co"}
