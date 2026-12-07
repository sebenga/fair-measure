from pathlib import Path

import pytest

from apps.competitions.models import Competition, Participant
from apps.competitions.public_page import PUBLIC_PAGE_CACHE
from apps.fixtures.models import Fixture, FixtureSide

pytestmark = pytest.mark.django_db


@pytest.fixture
def spa_dir(tmp_path: Path, settings):
    settings.SPA_DIR = tmp_path
    return tmp_path


def _public(user) -> Competition:
    return Competition.objects.create(
        name="Saturday Table",
        owner=user,
        sport="soccer",
        status=Competition.Status.ACTIVE,
        is_private=False,
        description="A community league.",
    )


def test_public_table_is_html_and_cached_at_the_edge(anon_api, user):
    competition = _public(user)
    Participant.objects.create(competition=competition, name="North Side", kind="team")

    response = anon_api.get(f"/competitions/{competition.id}/table")

    assert response.status_code == 200
    assert "text/html" in response["Content-Type"]
    assert response["Cache-Control"] == PUBLIC_PAGE_CACHE
    body = response.content
    assert b"Saturday Table" in body
    assert b"North Side" in body
    assert b"Football" in body
    assert b"<script" not in body
    assert "public" in response["Cache-Control"]
    assert "s-maxage=300" in response["Cache-Control"]


def test_public_root_and_standings_show_the_table(anon_api, user):
    competition = _public(user)
    Participant.objects.create(competition=competition, name="South Side", kind="team")

    root = anon_api.get(f"/competitions/{competition.id}")
    standings = anon_api.get(f"/competitions/{competition.id}/standings/")

    assert root.status_code == 200
    assert b"South Side" in root.content
    assert standings.status_code == 200
    assert b"South Side" in standings.content


def test_public_fixtures_list_the_match(anon_api, user):
    competition = _public(user)
    home = Participant.objects.create(competition=competition, name="North Side", kind="team")
    away = Participant.objects.create(competition=competition, name="South Side", kind="team")
    fixture = Fixture.objects.create(
        competition=competition, status=Fixture.Status.COMPLETED, round_number=1
    )
    FixtureSide.objects.create(fixture=fixture, participant=home, position=0, score="2")
    FixtureSide.objects.create(fixture=fixture, participant=away, position=1, score="1")

    response = anon_api.get(f"/competitions/{competition.id}/fixtures")

    assert response.status_code == 200
    assert b"North Side" in response.content
    assert b"South Side" in response.content
    assert "2\u20131".encode() in response.content
    assert response["Cache-Control"] == PUBLIC_PAGE_CACHE


def test_a_private_league_is_not_in_the_public_html(anon_api, user):
    competition = _public(user)
    competition.is_private = True
    competition.save(update_fields=["is_private"])
    Participant.objects.create(competition=competition, name="Hidden Club", kind="team")

    response = anon_api.get(f"/competitions/{competition.id}/table")

    # A private league falls through to the app shell, which has no league data,
    # and that shell is not an edge-cached public page.
    assert b"Hidden Club" not in response.content
    assert b"Saturday Table" not in response.content
    assert "s-maxage" not in response.get("Cache-Control", "")


def test_hashed_spa_asset_is_cached_at_the_edge(anon_api, spa_dir):
    (spa_dir / "main-ABCD1234.js").write_text("console.log(1)", encoding="utf-8")

    response = anon_api.get("/main-ABCD1234.js")

    assert response.status_code == 200
    assert response["Cache-Control"] == "public, max-age=31536000, immutable"
