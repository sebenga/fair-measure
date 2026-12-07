"""The public table can be opened with no account, and its QR only points at that page."""

import pytest

from apps.competitions.models import Competition, Participant

pytestmark = pytest.mark.django_db


def _public(user) -> Competition:
    return Competition.objects.create(
        name="Saturday Table",
        owner=user,
        sport="soccer",
        status=Competition.Status.ACTIVE,
        is_private=False,
    )


def test_a_logged_out_visitor_can_read_a_public_table(anon_api, user):
    competition = _public(user)
    Participant.objects.create(competition=competition, name="North Side", kind="team")
    detail = anon_api.get(f"/api/v1/competitions/{competition.id}")
    table = anon_api.get(f"/api/v1/competitions/{competition.id}/standings")
    assert detail.status_code == 200
    assert detail.data["name"] == "Saturday Table"
    assert table.status_code == 200
    assert table.data["rows"][0]["participant"]["name"] == "North Side"


def test_a_logged_out_visitor_cannot_read_a_private_table(anon_api, user):
    competition = _public(user)
    competition.is_private = True
    competition.save(update_fields=["is_private"])
    assert anon_api.get(f"/api/v1/competitions/{competition.id}").status_code == 404
    assert anon_api.get(f"/api/v1/competitions/{competition.id}/standings").status_code == 404


def test_the_share_code_is_a_png_of_the_public_table_link(anon_api, user):
    competition = _public(user)
    url = f"https://fair-measure.com/competitions/{competition.id}/table"
    response = anon_api.get(
        f"/api/v1/competitions/{competition.id}/share-code.png",
        {"url": url},
    )
    assert response.status_code == 200
    assert response["Content-Type"] == "image/png"
    assert response.content.startswith(b"\x89PNG")
    assert len(response.content) > 200


def test_the_share_code_refuses_a_link_that_is_not_the_table(anon_api, user):
    competition = _public(user)
    response = anon_api.get(
        f"/api/v1/competitions/{competition.id}/share-code.png",
        {"url": "https://fair-measure.com/login"},
    )
    assert response.status_code == 400
