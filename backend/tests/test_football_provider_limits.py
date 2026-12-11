"""Per-minute pacing, duplicate provider ids, and free-plan backoff.

The provider is mocked. None of these tests call API-Football.
"""

from __future__ import annotations

from collections import Counter
from datetime import timedelta

import pytest
from django.contrib.admin.sites import site
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.test import RequestFactory
from django.utils import timezone

from apps.leagues.admin import FootballLeagueAdmin
from apps.leagues.catalog import entry_by_key, pick_league
from apps.leagues.models import ApiRateWindow, ApiUsageDay, FootballLeague, ProviderSyncState
from apps.leagues.providers.api_football import ApiFootballProvider
from apps.leagues.providers.base import (
    LeaguePayload,
    ProviderError,
    ProviderPlanRestricted,
    ProviderRateLimited,
    SeasonPayload,
)
from apps.leagues.sync import sync_standings
from apps.leagues.throttle import pace
from tests.test_football_leagues import _fixture, _league, _team

pytestmark = pytest.mark.django_db

_EMPTY = {"errors": [], "paging": {"total": 1}, "response": []}
_PLAN = {
    "errors": {"plan": "Free plans do not have access to this season. Try from 2021 to 2024."},
    "paging": {"total": 1},
    "response": [],
}
_RATE = {
    "errors": {"rateLimit": "Too many requests. Your rate limit is 10 requests per minute."},
    "paging": {"total": 1},
    "response": [],
}


class _Clock:
    def __init__(self, start: float) -> None:
        self.now = start
        self.slept: list[float] = []

    def time(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.slept.append(seconds)
        self.now += seconds


class _Response:
    def __init__(self, payload: dict, headers: dict | None = None, status: int = 200) -> None:
        self.status_code = status
        self.headers = headers or {}
        self._payload = payload

    def json(self) -> dict:
        return self._payload


def _install_clock(monkeypatch, start: float = 1_700_000_000.0) -> _Clock:
    clock = _Clock(start)
    monkeypatch.setattr("apps.leagues.throttle.time.time", clock.time)
    monkeypatch.setattr("apps.leagues.throttle.time.sleep", clock.sleep)
    return clock


def _patch_http(
    monkeypatch,
    payload: dict,
    response_headers: dict | None = None,
    stamps: list | None = None,
    clock=None,
):
    calls: list[str] = []

    def fake_get(url, params=None, headers=None, timeout=None):
        calls.append(url)
        if stamps is not None and clock is not None:
            stamps.append(clock.now)
        return _Response(payload, headers=response_headers)

    monkeypatch.setattr("apps.leagues.providers.api_football.requests.get", fake_get)
    return calls


class _Lookup:
    """Country search returns the scripted leagues. Nothing else does."""

    name = "fake"

    def __init__(self, leagues: list[LeaguePayload]) -> None:
        self.leagues = leagues

    def search_leagues(self, *, search: str = "", country: str = ""):
        if country == "South-Africa":
            return list(self.leagues)
        return []


class _SyncProvider:
    name = "fake"

    def __init__(self) -> None:
        self.calls: list[tuple] = []
        self.plan = False
        self.error: Exception | None = None

    def search_leagues(self, *, search: str = "", country: str = ""):
        self.calls.append(("leagues", search, country))
        return []

    def teams(self, league_id: int, season: int):
        self.calls.append(("teams", league_id, season))
        self._maybe_fail()
        return []

    def search_teams(self, search: str):
        return []

    def fixtures_by_date(self, day: str):
        self.calls.append(("date", day))
        return []

    def fixtures_by_ids(self, provider_ids: list[int]):
        return []

    def fixtures_for_league(self, league_id, season, *, next_n=None, last_n=None):
        return []

    def standings(self, league_id: int, season: int):
        self.calls.append(("standings", league_id, season))
        self._maybe_fail()
        return []

    def top_scorers(self, league_id: int, season: int):
        self.calls.append(("scorers", league_id, season))
        self._maybe_fail()
        return []

    def squad(self, team_id: int):
        return []

    def _maybe_fail(self) -> None:
        if self.plan:
            raise ProviderPlanRestricted("Free plans do not have access to this season.")
        if self.error is not None:
            raise self.error


def _sa(provider_id: int, name: str, kind: str = "cup") -> LeaguePayload:
    return LeaguePayload(
        provider_id,
        name,
        "South-Africa",
        "ZA",
        "",
        kind,
        (SeasonPayload(2026, None, None, True),),
    )


def test_commands_wait_and_never_exceed_the_per_minute_limit(settings, monkeypatch):
    settings.API_FOOTBALL_KEY = "test-key"
    settings.API_DAILY_BUDGET = 100
    settings.API_PER_MINUTE_LIMIT = 3
    settings.LEAGUES_LIVE_RESERVE = 0
    clock = _install_clock(monkeypatch)
    stamps: list[float] = []
    _patch_http(monkeypatch, _EMPTY, stamps=stamps, clock=clock)

    call_command("seed_football_leagues")

    assert len(stamps) > 3
    assert clock.slept
    counts = Counter(int(stamp) // 60 for stamp in stamps)
    assert max(counts.values()) <= 3
    assert sum(row.request_count for row in ApiRateWindow.objects.all()) == len(stamps)
    assert not ApiRateWindow.objects.filter(request_count__gt=3).exists()


def test_web_request_does_not_block_and_serves_the_cache(anon_api, settings, monkeypatch):
    settings.API_FOOTBALL_KEY = "test-key"
    settings.API_DAILY_BUDGET = 90
    settings.API_PER_MINUTE_LIMIT = 1
    settings.LEAGUES_LIVE_RESERVE = 0
    clock = _install_clock(monkeypatch)

    def fail_sleep(seconds: float) -> None:
        raise AssertionError(f"web request slept for {seconds}s")

    monkeypatch.setattr("apps.leagues.throttle.time.sleep", fail_sleep)
    calls = _patch_http(monkeypatch, _EMPTY, clock=clock)

    league = _league(last_synced_at=timezone.now() - timedelta(days=3))
    home = _team(1, "Orlando Pirates")
    away = _team(2, "Kaizer Chiefs")
    _fixture(league, home, away, provider_id=42)
    with pace("wait"):
        ApiFootballProvider(api_key="test-key").search_leagues(search="warm")
    assert len(calls) == 1
    spent = ApiUsageDay.objects.get().request_count

    page = anon_api.get(f"/api/v1/football/leagues/{league.id}")
    assert page.status_code == 200
    body = page.json()
    assert body["league"]["name"] == "Betway Premiership"
    assert body["stale"] is True
    assert "saved" in body["notice"].lower()
    fixtures = anon_api.get(f"/api/v1/football/leagues/{league.id}/fixtures")
    assert fixtures.status_code == 200
    assert fixtures.json()["results"][0]["home"]["name"] == "Orlando Pirates"
    assert len(calls) == 1
    assert ApiUsageDay.objects.get().request_count == spent


@pytest.mark.parametrize(
    "header",
    ["x-ratelimit-remaining", "X-RateLimit-Remaining", "x-ratelimit-requests-remaining"],
)
def test_rate_limit_header_makes_the_next_command_wait(header, settings, monkeypatch):
    settings.API_DAILY_BUDGET = 20
    settings.API_PER_MINUTE_LIMIT = 10
    clock = _install_clock(monkeypatch)
    stamps: list[float] = []
    _patch_http(monkeypatch, _EMPTY, response_headers={header: "0"}, stamps=stamps, clock=clock)
    provider = ApiFootballProvider(api_key="test-key")

    with pace("wait"):
        provider.search_leagues(search="first")
        provider.search_leagues(search="second")

    assert len(stamps) == 2
    assert int(stamps[0]) // 60 != int(stamps[1]) // 60
    assert clock.slept


def test_ratelimit_error_payload_is_not_hammered(settings, monkeypatch):
    settings.API_DAILY_BUDGET = 20
    settings.API_PER_MINUTE_LIMIT = 10
    clock = _install_clock(monkeypatch)
    stamps: list[float] = []
    calls = _patch_http(monkeypatch, _RATE, stamps=stamps, clock=clock)
    provider = ApiFootballProvider(api_key="test-key")

    with pace("wait"):
        with pytest.raises(ProviderRateLimited):
            provider.search_leagues(search="first")
        with pytest.raises(ProviderRateLimited):
            provider.search_leagues(search="second")
    with pace("skip"):
        with pytest.raises(ProviderRateLimited):
            provider.search_leagues(search="web")

    assert len(calls) == 2
    assert int(stamps[0]) // 60 != int(stamps[1]) // 60
    assert clock.slept


def test_plan_error_is_not_a_minute_backoff(settings, monkeypatch):
    settings.API_DAILY_BUDGET = 20
    settings.API_PER_MINUTE_LIMIT = 10
    clock = _install_clock(monkeypatch)
    _patch_http(monkeypatch, _PLAN, clock=clock)
    provider = ApiFootballProvider(api_key="test-key")

    with pace("wait"):
        with pytest.raises(ProviderPlanRestricted):
            provider.standings(288, 2025)
        with pytest.raises(ProviderPlanRestricted):
            provider.standings(288, 2025)

    assert clock.slept == []


def test_south_african_competitions_prefer_known_provider_names():
    rows = [
        _sa(288, "Premier Soccer League", "league"),
        _sa(289, "1st Division", "league"),
        _sa(507, "Cup"),
        _sa(508, "League Cup"),
        _sa(509, "8 Cup"),
        _sa(734, "Diski Challenge", "league"),
    ]
    expected = {
        "psl": 288,
        "motsepe": 289,
        "nedbank": 507,
        "carling": 508,
        "mtn8": 509,
        "diski": 734,
    }
    for key, provider_id in expected.items():
        assert pick_league(rows, entry_by_key(key)).provider_id == provider_id
    only_cup = [_sa(507, "Cup")]
    assert pick_league(only_cup, entry_by_key("nedbank")).provider_id == 507
    assert pick_league(only_cup, entry_by_key("carling")) is None


def test_duplicate_provider_ids_are_skipped_without_crashing(monkeypatch):
    # Zambia has no known_provider_id, so a tied lookup must leave it blank.
    monkeypatch.setattr(
        "apps.leagues.sync._provider",
        lambda: _Lookup(
            [
                LeaguePayload(1, "Super League", "Zambia", "ZM", "", "league", ()),
                LeaguePayload(2, "Super League", "Zambia", "ZM", "", "league", ()),
            ]
        ),
    )
    call_command("seed_football_leagues")
    zambia = FootballLeague.objects.get(catalog_key="zambia")
    assert zambia.provider_id is None


def test_existing_provider_id_is_not_overwritten(monkeypatch):
    call_command("seed_football_leagues")
    # EPL has no known_provider_id, so an admin id must stick.
    league = FootballLeague.objects.get(catalog_key="epl")
    league.provider_id = 111
    league.name = "Custom Premier League"
    league.save(update_fields=["provider_id", "name", "updated_at"])
    monkeypatch.setattr(
        "apps.leagues.sync._provider",
        lambda: _Lookup(
            [
                LeaguePayload(
                    39,
                    "Premier League",
                    "England",
                    "GB",
                    "",
                    "league",
                    (),
                )
            ]
        ),
    )
    call_command("seed_football_leagues")
    league.refresh_from_db()
    assert league.provider_id == 111
    assert league.name == "Custom Premier League"


def test_known_provider_ids_repair_swapped_or_demo_rows(monkeypatch):
    monkeypatch.setattr(
        "apps.leagues.sync._provider",
        lambda: _Lookup(
            [
                _sa(288, "Premier Soccer League", "league"),
                _sa(289, "1st Division", "league"),
            ]
        ),
    )
    call_command("seed_football_leagues")
    psl = FootballLeague.objects.get(catalog_key="psl")
    motsepe = FootballLeague.objects.get(catalog_key="motsepe")
    # Simulate Motsepe fixtures wrongly stored under Betway Premiership.
    psl.provider = "demo"
    psl.provider_id = 289
    psl.save(update_fields=["provider", "provider_id", "updated_at"])
    motsepe.provider_id = None
    motsepe.save(update_fields=["provider_id", "updated_at"])
    from apps.leagues.models import FootballFixture, FootballTeam

    home = FootballTeam.objects.create(provider="demo", provider_id=1, name="Milford FC")
    away = FootballTeam.objects.create(provider="demo", provider_id=2, name="Amazulu")
    FootballFixture.objects.create(
        provider="demo",
        provider_id=99,
        league=psl,
        season_year=2026,
        home_team=home,
        away_team=away,
        kickoff="2026-12-09T17:30:00Z",
        status="FT",
    )
    call_command("seed_football_leagues")
    psl.refresh_from_db()
    motsepe.refresh_from_db()
    assert psl.provider == "api-football"
    assert psl.provider_id == 288
    assert motsepe.provider_id == 289
    assert FootballFixture.objects.filter(league=psl).count() == 0


def test_known_ids_are_stored_when_the_provider_returns_them(monkeypatch):
    monkeypatch.setattr(
        "apps.leagues.sync._provider",
        lambda: _Lookup(
            [
                _sa(288, "Premier Soccer League", "league"),
                _sa(289, "1st Division", "league"),
                _sa(507, "Cup"),
                _sa(508, "League Cup"),
                _sa(509, "8 Cup"),
                _sa(734, "Diski Challenge", "league"),
            ]
        ),
    )
    call_command("seed_football_leagues")
    stored = {
        league.catalog_key: league.provider_id
        for league in FootballLeague.objects.filter(
            catalog_key__in=["psl", "motsepe", "nedbank", "carling", "mtn8", "diski"]
        )
    }
    assert stored == {
        "psl": 288,
        "motsepe": 289,
        "nedbank": 507,
        "carling": 508,
        "mtn8": 509,
        "diski": 734,
    }


def test_plan_restriction_is_skipped_for_a_day_then_retried(settings, monkeypatch):
    settings.API_DAILY_BUDGET = 90
    settings.LEAGUES_LIVE_RESERVE = 0
    provider = _SyncProvider()
    provider.plan = True
    monkeypatch.setattr("apps.leagues.sync._provider", lambda: provider)
    league = _league()

    call_command("sync_football_fixtures")
    call_command("sync_football_catalog")
    # Featured leagues with known ids each try current then free-plan fallbacks.
    assert _named(provider, "standings") >= 1
    assert _named(provider, "scorers") >= 1
    first_standings = _named(provider, "standings")
    provider.calls.clear()

    call_command("sync_football_fixtures")
    call_command("sync_football_catalog")
    assert _named(provider, "standings") == 0
    assert _named(provider, "scorers") == 0
    assert _named(provider, "teams") == 0

    ProviderSyncState.objects.filter(key__startswith="plan:").update(
        ran_at=timezone.now() - timedelta(hours=25)
    )
    provider.calls.clear()
    call_command("sync_football_fixtures")
    call_command("sync_football_catalog")
    assert _named(provider, "standings") == first_standings
    assert _named(provider, "scorers") >= 1
    assert ProviderSyncState.objects.filter(key__startswith="plan:standings:").exists()


def test_other_provider_errors_are_retried_and_a_paid_plan_is_not_blocked():
    league = _league()
    failing = _SyncProvider()
    failing.error = ProviderError("Could not reach API-Football.")
    assert sync_standings(league, failing) == -1
    assert sync_standings(league, failing) == -1
    assert _named(failing, "standings") == 2
    assert not ProviderSyncState.objects.filter(key__startswith="plan:").exists()

    working = _SyncProvider()
    assert sync_standings(league, working) == 0
    assert sync_standings(league, working) == 0
    assert _named(working, "standings") == 2


def test_admin_duplicate_provider_id_is_a_form_error():
    """The admin form rejects a duplicate id instead of saving into a 500."""

    keeper = _league(
        catalog_key="nedbank", name="Nedbank Cup", provider_id=507, kind="cup", priority=3
    )
    other = _league(
        catalog_key="carling",
        name="Carling Knockout",
        provider_id=None,
        kind="cup",
        priority=4,
    )
    with pytest.raises(ValidationError) as caught:
        other.provider_id = 507
        other.full_clean()
    assert "already used by Nedbank Cup" in str(caught.value)

    admin = get_user_model().objects.create_superuser(
        email="admin@example.com", password="s3cret-password", display_name="Admin"
    )
    request = RequestFactory().post("/admin/leagues/footballleague/")
    request.user = admin
    form_class = FootballLeagueAdmin(FootballLeague, site).get_form(request, other)
    form = form_class(
        {
            "catalog_key": other.catalog_key,
            "provider": "api-football",
            "provider_id": "507",
            "name": other.name,
            "country": "South Africa",
            "country_code": "ZA",
            "region": "south_africa",
            "kind": "cup",
            "featured": "on",
            "priority": "4",
            "logo_url": "",
            "current_season": "",
        },
        instance=other,
    )
    assert form.is_valid() is False
    assert "already used by Nedbank Cup" in form.errors["provider_id"][0]
    other.refresh_from_db()
    assert other.provider_id is None
    keeper.refresh_from_db()
    assert keeper.provider_id == 507


def _named(provider: _SyncProvider, name: str) -> int:
    return sum(1 for call in provider.calls if call[0] == name)
