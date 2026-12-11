"""Football leagues: adapter, budget, cache, search and private follows.

Provider tests use a fake or a stubbed HTTP call. None of them touch API-Football.
"""

from __future__ import annotations

from datetime import timedelta

import pytest
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from apps.leagues.catalog import entry_by_key, pick_league
from apps.leagues.models import (
    ApiUsageDay,
    FootballFixture,
    FootballLeague,
    FootballTeam,
    LeagueFollow,
    LeagueTeam,
    ProviderSyncState,
    StandingRow,
    TeamFollow,
)
from apps.leagues.providers.api_football import (
    ApiFootballProvider,
    parse_fixture,
    parse_league,
    parse_standings,
)
from apps.leagues.providers.base import (
    EventPayload,
    FixturePayload,
    LeaguePayload,
    ProviderBudgetExceeded,
    ProviderRateLimited,
    SeasonPayload,
    StandingPayload,
    TeamPayload,
)
from apps.leagues.sync import (
    refresh_league_if_stale,
    resolve_featured,
    sync_live,
    sync_standings,
)
from apps.notifications.models import Notification

pytestmark = pytest.mark.django_db


class FakeProvider:
    name = "fake"

    def __init__(self):
        self.calls: list[tuple] = []
        self.leagues: list[LeaguePayload] = []
        self.by_ids: list[FixturePayload] = []
        self.standing_rows: list[StandingPayload] = []
        self.error: Exception | None = None

    def search_leagues(self, *, search: str = "", country: str = ""):
        self.calls.append(("leagues", search, country))
        if country == "South-Africa":
            return list(self.leagues)
        return []

    def teams(self, league_id: int, season: int):
        self.calls.append(("teams", league_id, season))
        return []

    def search_teams(self, search: str):
        self.calls.append(("teams-search", search))
        return []

    def fixtures_by_date(self, day: str):
        self.calls.append(("date", day))
        return []

    def fixtures_by_ids(self, provider_ids: list[int]):
        self.calls.append(("ids", tuple(provider_ids)))
        if self.error:
            raise self.error
        return list(self.by_ids)

    def fixtures_live(self, live: str = "all"):
        self.calls.append(("live", live))
        return []

    def fixtures_for_league(self, league_id, season, *, next_n=None, last_n=None):
        self.calls.append(("league-fixtures", league_id, next_n, last_n))
        if self.error:
            raise self.error
        return []

    def standings(self, league_id: int, season: int):
        self.calls.append(("standings", league_id, season))
        if self.error:
            raise self.error
        return list(self.standing_rows)

    def top_scorers(self, league_id: int, season: int):
        self.calls.append(("scorers", league_id, season))
        return []

    def squad(self, team_id: int):
        self.calls.append(("squad", team_id))
        return []


def _league(**overrides) -> FootballLeague:
    fields = {
        "catalog_key": "psl",
        "name": "Betway Premiership",
        "country": "South Africa",
        "region": "south_africa",
        "featured": True,
        "priority": 1,
        "provider": "api-football",
        "provider_id": 501,
        "current_season": 2026,
    }
    fields.update(overrides)
    return FootballLeague.objects.create(**fields)


def _team(provider_id: int, name: str, **overrides) -> FootballTeam:
    fields = {
        "provider": "api-football",
        "provider_id": provider_id,
        "name": name,
        "country": "South Africa",
    }
    fields.update(overrides)
    return FootballTeam.objects.create(**fields)


def _fixture(league, home, away, **overrides) -> FootballFixture:
    fields = {
        "provider": "api-football",
        "provider_id": 9001,
        "league": league,
        "season_year": league.current_season or 2026,
        "home_team": home,
        "away_team": away,
        "kickoff": timezone.now(),
        "status": "NS",
        "home_score": 0,
        "away_score": 0,
    }
    fields.update(overrides)
    return FootballFixture.objects.create(**fields)


def _block_network(monkeypatch):
    def explode(*args, **kwargs):
        raise AssertionError("provider HTTP was called")

    monkeypatch.setattr("apps.leagues.providers.api_football.requests.get", explode)


def test_adapter_parses_league_fixture_events_and_table():
    league = parse_league(
        {
            "league": {"id": 4242, "name": "Betway Premiership", "type": "League", "logo": "https://cdn.example/psl.png"},
            "country": {"name": "South-Africa", "code": "ZA"},
            "seasons": [{"year": 2026, "start": "2025-08-01", "end": "2026-05-20", "current": True}],
        }
    )
    assert league.provider_id == 4242
    assert league.kind == "league"
    assert league.seasons[0].current is True
    assert league.country == "South-Africa"

    fixture = parse_fixture(
        {
            "fixture": {
                "id": 77,
                "date": "2026-03-01T13:30:00+00:00",
                "venue": {"name": "Orlando Stadium"},
                "status": {"long": "First Half", "short": "1H", "elapsed": 23},
            },
            "league": {"id": 4242, "season": 2026, "round": "Regular Season - 19"},
            "teams": {
                "home": {"id": 1, "name": "Orlando Pirates"},
                "away": {"id": 2, "name": "Kaizer Chiefs"},
            },
            "goals": {"home": 1, "away": 0},
            "events": [
                {
                    "time": {"elapsed": 23, "extra": None},
                    "team": {"id": 1, "name": "Orlando Pirates"},
                    "player": {"id": 9, "name": "K. Dlamini"},
                    "assist": {"id": None, "name": None},
                    "type": "Goal",
                    "detail": "Normal Goal",
                }
            ],
            "lineups": [
                {
                    "team": {"id": 1},
                    "formation": "4-2-3-1",
                    "startXI": [{"player": {"name": "K. Dlamini", "number": 10, "pos": "F"}}],
                    "substitutes": [],
                    "coach": {"name": "A. Dube"},
                }
            ],
        }
    )
    assert fixture.status == "1H"
    assert fixture.events is not None
    assert fixture.events[0].kind == "goal"
    assert fixture.lineups is not None
    assert fixture.lineups[0].starters[0].number == 10

    rows = parse_standings(
        {
            "league": {
                "standings": [
                    [
                        {
                            "rank": 1,
                            "team": {"id": 1, "name": "Mamelodi Sundowns"},
                            "points": 45,
                            "goalsDiff": 20,
                            "group": "Premiership",
                            "form": "WWW",
                            "all": {
                                "played": 18,
                                "win": 14,
                                "draw": 3,
                                "lose": 1,
                                "goals": {"for": 38, "against": 18},
                            },
                        }
                    ]
                ]
            }
        }
    )
    assert rows[0].points == 45
    assert rows[0].won == 14
    assert rows[0].team.name == "Mamelodi Sundowns"


def test_request_sends_the_key_header_and_counts_usage(settings, monkeypatch):
    settings.API_FOOTBALL_KEY = "test-key-not-real"
    settings.API_DAILY_BUDGET = 90
    captured = {}

    class Response:
        status_code = 200

        def json(self):
            return {"errors": [], "paging": {"total": 1}, "response": []}

    def fake_get(url, params=None, headers=None, timeout=None):
        captured["url"] = url
        captured["headers"] = headers
        captured["params"] = params
        return Response()

    monkeypatch.setattr("apps.leagues.providers.api_football.requests.get", fake_get)
    ApiFootballProvider(api_key="test-key-not-real").search_leagues(search="premiership")

    assert captured["headers"]["x-apisports-key"] == "test-key-not-real"
    assert captured["url"] == "https://v3.football.api-sports.io/leagues"
    assert captured["params"]["search"] == "premiership"
    assert ApiUsageDay.objects.get().request_count == 1


def test_budget_is_never_exceeded(settings, monkeypatch):
    settings.API_DAILY_BUDGET = 1
    ApiUsageDay.objects.create(day=timezone.localdate(), request_count=1, budget=1)
    _block_network(monkeypatch)
    with pytest.raises(ProviderBudgetExceeded):
        ApiFootballProvider(api_key="test-key").search_leagues(search="psl")
    assert ApiUsageDay.objects.get().request_count == 1


def test_seed_and_sync_without_a_key_make_no_request(settings, monkeypatch):
    settings.API_FOOTBALL_KEY = ""
    _block_network(monkeypatch)
    call_command("seed_football_leagues")
    call_command("sync_football_catalog")
    call_command("sync_football_fixtures")
    call_command("sync_football_live")
    league = FootballLeague.objects.get(catalog_key="psl")
    assert league.featured is True
    # Known catalog ids are stamped locally without calling the provider.
    assert league.provider_id == 288
    assert league.name == "Betway Premiership"


def test_resolve_stores_a_clear_provider_match_and_not_a_guess(settings, monkeypatch):
    settings.API_FOOTBALL_KEY = ""
    call_command("seed_football_leagues")
    fake = FakeProvider()
    fake.leagues = [
        LeaguePayload(
            provider_id=4242,
            name="Botola Pro",
            country="Morocco",
            country_code="MA",
            logo_url="https://cdn.example/botola.png",
            kind="league",
            seasons=(SeasonPayload(2026, None, None, True),),
        )
    ]

    def _search(*, search: str = "", country: str = ""):
        fake.calls.append(("leagues", search, country))
        if country == "Morocco":
            return list(fake.leagues)
        return []

    fake.search_leagues = _search  # type: ignore[method-assign]
    monkeypatch.setattr("apps.leagues.sync._provider", lambda: fake)
    # Morocco has no known_provider_id, so resolve must store the clear match.
    FootballLeague.objects.filter(catalog_key="morocco").update(provider_id=None)
    result = resolve_featured()
    league = FootballLeague.objects.get(catalog_key="morocco")
    assert league.provider_id == 4242
    assert league.current_season == 2026
    assert "morocco" in result["resolved"]
    assert "zambia" in result["unresolved"]


def test_pick_league_does_not_guess_a_tie():
    entry = entry_by_key("zambia")
    one = LeaguePayload(1, "Super League", "Zambia", "ZM", "", "league", ())
    two = LeaguePayload(2, "Super League", "Zambia", "ZM", "", "league", ())
    assert pick_league([one, two], entry) is None

    morocco = entry_by_key("morocco")
    exact = LeaguePayload(
        5, "Botola Pro", "Morocco", "MA", "", "league", (SeasonPayload(2026, None, None, True),)
    )
    other = LeaguePayload(6, "Botola 2", "Morocco", "MA", "", "league", ())
    assert pick_league([other, exact], morocco).provider_id == 5


def test_provider_error_keeps_the_cached_table():
    league = _league()
    team = _team(1, "Mamelodi Sundowns")
    StandingRow.objects.create(
        league=league, season_year=2026, team=team, rank=1, points=45, played=18, form="WWW"
    )
    fake = FakeProvider()
    fake.error = ProviderRateLimited("daily limit")
    assert sync_standings(league, fake) == -1
    assert StandingRow.objects.get(league=league).points == 45
    assert league.standings.count() == 1


def test_a_fresh_league_is_not_fetched_again():
    league = _league(last_synced_at=timezone.now())
    home = _team(1, "Orlando Pirates")
    away = _team(2, "Kaizer Chiefs")
    _fixture(league, home, away)
    fake = FakeProvider()
    result = refresh_league_if_stale(league, fake)
    assert result["refreshed"] is False
    assert not any(call[0] == "league-fixtures" for call in fake.calls)


def test_stale_refresh_serves_cache_when_the_provider_fails():
    league = _league(last_synced_at=timezone.now() - timedelta(days=3))
    home = _team(1, "Orlando Pirates")
    away = _team(2, "Kaizer Chiefs")
    LeagueTeam.objects.create(league=league, team=home, season_year=2026)
    saved = _fixture(league, home, away, provider_id=42)
    fake = FakeProvider()
    fake.error = ProviderRateLimited("slow down")
    result = refresh_league_if_stale(league, fake)
    assert result["stale"] is True
    assert "saved" in result["notice"].lower()
    assert FootballFixture.objects.get(pk=saved.pk).provider_id == 42


def test_search_groups_leagues_and_teams_and_filters_region(anon_api, settings):
    settings.API_FOOTBALL_KEY = ""
    psl = _league()
    epl = _league(
        catalog_key="epl",
        name="Premier League",
        country="England",
        region="europe",
        provider_id=39,
        priority=50,
    )
    pirates = _team(2, "Orlando Pirates")
    arsenal = _team(3, "Arsenal", country="England")
    LeagueTeam.objects.create(league=psl, team=pirates, season_year=2026)
    LeagueTeam.objects.create(league=epl, team=arsenal, season_year=2026)

    pirates_hit = anon_api.get("/api/v1/football/search", {"q": "pirate"}).json()
    assert [row["name"] for row in pirates_hit["teams"]] == ["Orlando Pirates"]
    assert pirates_hit["leagues"] == []

    south_africa = anon_api.get(
        "/api/v1/football/search", {"q": "prem", "region": "south_africa"}
    ).json()
    assert [row["name"] for row in south_africa["leagues"]] == ["Betway Premiership"]
    europe = anon_api.get("/api/v1/football/search", {"q": "prem", "region": "europe"}).json()
    assert [row["name"] for row in europe["leagues"]] == ["Premier League"]
    assert anon_api.get("/api/v1/football/search", {"q": "arsenal", "region": "south_africa"}).json()[
        "teams"
    ] == []


def test_follows_belong_only_to_the_signed_in_user(api, other_user, settings):
    settings.API_FOOTBALL_KEY = ""
    league = _league(provider="demo", provider_id=1)
    team = _team(7, "Orlando Pirates", provider="demo")
    anon = APIClient()
    assert anon.post(f"/api/v1/football/leagues/{league.id}/follow").status_code == 401
    assert anon.get("/api/v1/football/updates").status_code == 401

    followed = api.post(f"/api/v1/football/leagues/{league.id}/follow").json()
    assert followed["following"] is True
    api.post(f"/api/v1/football/teams/{team.id}/follow")

    mine = api.get("/api/v1/football/follows").json()
    assert [row["id"] for row in mine["leagues"]] == [str(league.id)]
    assert [row["id"] for row in mine["teams"]] == [str(team.id)]

    other = APIClient()
    other.force_authenticate(other_user)
    assert other.get("/api/v1/football/follows?user=someone-else").json() == {
        "leagues": [],
        "teams": [],
    }
    assert other.get(f"/api/v1/football/leagues/{league.id}").json()["league"]["following"] is False
    assert api.get(f"/api/v1/football/leagues/{league.id}").json()["league"]["following"] is True
    assert LeagueFollow.objects.filter(user=other_user).count() == 0
    assert TeamFollow.objects.filter(user=other_user).count() == 0


def test_updates_feed_includes_featured_and_followed(api, user, settings):
    settings.API_FOOTBALL_KEY = ""
    featured = _league(provider="demo", featured=True, catalog_key="psl-featured")
    other = _league(
        provider="demo",
        name="Other Cup",
        featured=False,
        provider_id=999,
        catalog_key="other-cup",
    )
    pirates = _team(2, "Orlando Pirates", provider="demo")
    chiefs = _team(5, "Kaizer Chiefs", provider="demo")
    _fixture(featured, pirates, chiefs, provider="demo", provider_id=1, status="1H", home_score=1, away_score=0)
    _fixture(
        featured,
        chiefs,
        _team(3, "Stellenbosch FC", provider="demo"),
        provider="demo",
        provider_id=2,
        kickoff=timezone.now() + timedelta(days=1),
    )
    private_home = _team(8, "Private FC", provider="demo")
    private_away = _team(9, "Quiet United", provider="demo")
    _fixture(
        other,
        private_home,
        private_away,
        provider="demo",
        provider_id=3,
        status="1H",
        home_score=2,
        away_score=1,
    )
    TeamFollow.objects.create(user=user, team=private_home)
    feed = api.get("/api/v1/football/updates").json()
    titles = [f"{row['home']['name']} vs {row['away']['name']}" for row in feed["live"] + feed["upcoming"]]
    # Featured board is visible without a follow.
    assert "Orlando Pirates vs Kaizer Chiefs" in titles
    assert "Kaizer Chiefs vs Stellenbosch FC" in titles
    # Non-featured only appears when the user follows a side.
    assert "Private FC vs Quiet United" in titles


def test_goal_and_kickoff_notify_followers_only(user, other_user, settings):
    settings.API_FOOTBALL_KEY = "test-key"
    settings.LIVE_POLL_SECONDS = 15
    league = _league()
    home = _team(1, "Mamelodi Sundowns")
    away = _team(2, "Orlando Pirates")
    fixture = _fixture(league, home, away, provider_id=77, home_score=0, away_score=0, status="NS")
    TeamFollow.objects.create(user=user, team=home)
    fake = FakeProvider()
    fake.by_ids = [
        FixturePayload(
            provider_id=77,
            league_provider_id=league.provider_id,
            season_year=2026,
            kickoff=timezone.now(),
            status="1H",
            status_label="First Half",
            elapsed=12,
            home=TeamPayload(1, "Mamelodi Sundowns"),
            away=TeamPayload(2, "Orlando Pirates"),
            home_score=1,
            away_score=0,
            venue="Loftus Versfeld",
            round_name="Regular Season - 19",
            events=(EventPayload(0, 12, None, "goal", "Normal Goal", 1, "L. Maseko", ""),),
        )
    ]
    assert sync_live(fake)["updated"] == 1
    assert set(Notification.objects.filter(user=user).values_list("kind", flat=True)) == {
        "football.goal",
        "football.kickoff",
    }
    assert Notification.objects.filter(user=other_user).count() == 0
    note = Notification.objects.get(user=user, kind="football.goal")
    assert note.data["path"] == f"/tabs/football/matches/{fixture.id}"
    assert "L. Maseko" in note.body

    state = ProviderSyncState.objects.get(key="live")
    state.ran_at = timezone.now() - timedelta(hours=1)
    state.save(update_fields=["ran_at"])
    sync_live(fake)
    assert Notification.objects.filter(user=user, kind="football.goal").count() == 1


def test_live_sync_skips_a_quiet_day_and_a_spent_budget(settings):
    settings.API_DAILY_BUDGET = 2
    fake = FakeProvider()
    assert sync_live(fake)["skipped"] == "nothing_in_play"
    assert fake.calls == []

    league = _league()
    home = _team(1, "Orlando Pirates")
    away = _team(2, "Kaizer Chiefs")
    _fixture(league, home, away, status="1H")
    TeamFollow.objects.create(user=_user(), team=home)
    ApiUsageDay.objects.update_or_create(
        day=timezone.localdate(),
        defaults={"request_count": 2, "budget": 2},
    )
    assert sync_live(fake)["skipped"] == "budget"
    assert fake.calls == []


def test_logos_stay_hidden_unless_the_setting_is_on(anon_api, settings):
    settings.API_FOOTBALL_KEY = ""
    settings.LEAGUES_SHOW_LOGOS = False
    league = _league(provider="demo", logo_url="https://cdn.example/crest.png")
    hidden = anon_api.get(f"/api/v1/football/leagues/{league.id}").json()
    assert hidden["league"]["logo_url"] is None
    assert hidden["show_logos"] is False
    settings.LEAGUES_SHOW_LOGOS = True
    shown = anon_api.get(f"/api/v1/football/leagues/{league.id}").json()
    assert shown["league"]["logo_url"] == "https://cdn.example/crest.png"


def test_missing_key_and_empty_cache_is_coming_soon(anon_api, settings):
    settings.API_FOOTBALL_KEY = ""
    response = anon_api.get("/api/v1/football/home")
    assert response.status_code == 200
    body = response.json()
    assert body["coming_soon"] is True
    assert body["configured"] is False
    assert body["attribution"] == "Data: API-Football"
    assert body["psl"] is None


def _user():
    from django.contrib.auth import get_user_model

    return get_user_model().objects.create_user(
        email="follower@example.com", password="s3cret-password", display_name="Follower"
    )
