"""API-Football v3 adapter. https://www.api-football.com — header x-apisports-key."""

from __future__ import annotations

import logging
from datetime import date, datetime
from typing import Any

import requests

from apps.leagues.budget import consume
from apps.leagues.throttle import acquire, exhaust_window, note_remaining, read_remaining

from .base import (
    EventPayload,
    FixturePayload,
    LeaguePayload,
    LineupPayload,
    LineupPlayer,
    ProviderError,
    ProviderPlanRestricted,
    ProviderRateLimited,
    ScorerPayload,
    SeasonPayload,
    SquadPayload,
    StandingPayload,
    TeamPayload,
)

logger = logging.getLogger(__name__)

DEFAULT_BASE_URL = "https://v3.football.api-sports.io"


class ApiFootballProvider:
    name = "api-football"

    def __init__(self, api_key: str, base_url: str = DEFAULT_BASE_URL) -> None:
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")

    def search_leagues(self, *, search: str = "", country: str = "") -> list[LeaguePayload]:
        params: dict[str, Any] = {}
        if search:
            params["search"] = search
        if country:
            params["country"] = country
        return [parse_league(item) for item in self._pages("/leagues", params)]

    def teams(self, league_id: int, season: int) -> list[TeamPayload]:
        rows = self._pages("/teams", {"league": league_id, "season": season})
        return [parse_team(item) for item in rows]

    def search_teams(self, search: str) -> list[TeamPayload]:
        return [parse_team(item) for item in self._pages("/teams", {"search": search})]

    def fixtures_by_date(self, day: str) -> list[FixturePayload]:
        return [parse_fixture(item) for item in self._pages("/fixtures", {"date": day})]

    def fixtures_by_ids(self, provider_ids: list[int]) -> list[FixturePayload]:
        if not provider_ids:
            return []
        # One request covers the matches we already track. The free plan bills per
        # request, not per id, and the id list stays short (a matchday, not the world).
        joined = "-".join(str(item) for item in provider_ids[:20])
        return [
            parse_fixture(item) for item in self._pages("/fixtures", {"ids": joined}, max_pages=1)
        ]

    def fixtures_live(self, live: str = "all") -> list[FixturePayload]:
        """In-play matches worldwide (`live=all`) or for a league id list (`live=39-140`)."""

        return [
            parse_fixture(item)
            for item in self._pages("/fixtures", {"live": live or "all"}, max_pages=1)
        ]

    def fixtures_for_league(
        self, league_id: int, season: int, *, next_n: int | None = None, last_n: int | None = None
    ) -> list[FixturePayload]:
        params: dict[str, Any] = {"league": league_id, "season": season}
        if next_n:
            params["next"] = next_n
        if last_n:
            params["last"] = last_n
        return [parse_fixture(item) for item in self._pages("/fixtures", params)]

    def standings(self, league_id: int, season: int) -> list[StandingPayload]:
        rows = self._pages("/standings", {"league": league_id, "season": season}, max_pages=1)
        parsed: list[StandingPayload] = []
        for item in rows:
            parsed.extend(parse_standings(item))
        return parsed

    def top_scorers(self, league_id: int, season: int) -> list[ScorerPayload]:
        rows = self._pages(
            "/players/topscorers", {"league": league_id, "season": season}, max_pages=1
        )
        return [parse_scorer(item, index) for index, item in enumerate(rows, start=1)]

    def squad(self, team_id: int) -> list[SquadPayload]:
        rows = self._pages("/players/squads", {"team": team_id}, max_pages=1)
        players: list[SquadPayload] = []
        for item in rows:
            for player in item.get("players") or []:
                players.append(parse_squad_player(player))
        return players

    def _pages(self, path: str, params: dict[str, Any], *, max_pages: int = 2) -> list[dict]:
        first = self._get(path, params)
        rows = list(first.get("response") or [])
        total = int((first.get("paging") or {}).get("total") or 1)
        for page in range(2, min(total, max_pages) + 1):
            nxt = self._get(path, {**params, "page": page})
            rows.extend(nxt.get("response") or [])
        return rows

    def _get(self, path: str, params: dict[str, Any]) -> dict:
        # Pace first, then count. A full minute must not sleep inside a web
        # request, and it must not spend a daily-budget slot on a call we skip.
        acquire(path)
        # Count the request before it leaves, so a parallel caller cannot slip past the cap.
        consume(path)
        try:
            response = requests.get(
                f"{self.base_url}{path}",
                params={key: value for key, value in params.items() if value not in (None, "")},
                headers={"x-apisports-key": self.api_key},
                timeout=20,
            )
        except requests.RequestException as exc:
            raise ProviderError("Could not reach API-Football.") from exc
        remaining = read_remaining(getattr(response, "headers", None))
        if response.status_code == 429:
            exhaust_window()
            raise ProviderRateLimited("API-Football rate limit.")
        if response.status_code >= 400:
            raise ProviderError(f"API-Football returned HTTP {response.status_code}.")
        note_remaining(remaining)
        try:
            payload = response.json()
        except ValueError as exc:
            raise ProviderError("API-Football returned a response that was not JSON.") from exc
        errors = payload.get("errors") or []
        if errors and errors != [] and errors != {}:
            text = _errors_text(errors)
            # Plan first: a free-plan season error can mention "limit" without being a 429.
            # An errors payload keyed rateLimit is a rate limit even when the wording varies.
            if _is_plan_restriction(errors, text) and not _is_explicit_rate_limit(errors, text):
                raise ProviderPlanRestricted(text)
            if _is_explicit_rate_limit(errors, text) or _mentions_limit(text):
                # Their window is spent. Do not send the next call this minute.
                exhaust_window()
                raise ProviderRateLimited(text)
            raise ProviderError(text)
        return payload


def _errors_text(errors: Any) -> str:
    if isinstance(errors, str):
        return errors
    if isinstance(errors, dict):
        parts = []
        for key, value in errors.items():
            if isinstance(value, (list, tuple)):
                value = " ".join(str(item) for item in value)
            parts.append(f"{key}: {value}")
        return "; ".join(parts)
    return str(errors)


def _is_explicit_rate_limit(errors: Any, text: str) -> bool:
    """True when the payload itself says rateLimit, not merely that a plan has limits."""

    if isinstance(errors, dict):
        for key in errors:
            token = "".join(ch for ch in str(key).lower() if ch.isalnum())
            if token in {"ratelimit", "rate"}:
                return True
    compact = "".join(ch for ch in text.lower() if ch.isalnum())
    return "ratelimit" in compact


def _mentions_limit(text: str) -> bool:
    lowered = text.lower()
    return "limit" in lowered or "rate" in lowered


def _is_plan_restriction(errors: Any, text: str) -> bool:
    """Free-plan replies that refuse a season or an endpoint. Paid plans do not send these."""

    lowered = text.lower()
    phrases = (
        "free plan",
        "your plan",
        "upgrade your plan",
        "do not have access",
        "does not have access",
        "don't have access",
        "not have access",
        "not included in your",
        "not available for your",
    )
    if any(phrase in lowered for phrase in phrases):
        return True
    if isinstance(errors, dict):
        keys = {str(key).lower() for key in errors}
        if "plan" in keys:
            return True
        if "season" in keys and any(
            word in lowered for word in ("access", "plan", "upgrade", "try with", "try from")
        ):
            return True
    return False


def parse_league(item: dict) -> LeaguePayload:
    league = item.get("league") or {}
    country = item.get("country") or {}
    kind = "cup" if str(league.get("type") or "").lower() == "cup" else "league"
    seasons = tuple(
        SeasonPayload(
            year=int(season["year"]),
            start=_date(season.get("start")),
            end=_date(season.get("end")),
            current=bool(season.get("current")),
        )
        for season in item.get("seasons") or []
        if season.get("year")
    )
    return LeaguePayload(
        provider_id=int(league["id"]),
        name=str(league.get("name") or ""),
        country=str(country.get("name") or ""),
        country_code=str(country.get("code") or "") or "",
        logo_url=str(league.get("logo") or ""),
        kind=kind,
        seasons=seasons,
    )


def parse_team(item: dict) -> TeamPayload:
    # Search and league lists wrap the club; a fixture side is already flat.
    team = item.get("team") or item
    venue = item.get("venue") or {}
    return TeamPayload(
        provider_id=int(team["id"]),
        name=str(team.get("name") or ""),
        code=str(team.get("code") or "") or "",
        country=str(team.get("country") or "") or "",
        logo_url=str(team.get("logo") or "") or "",
        venue=str(venue.get("name") or "") or "",
    )


def parse_fixture(item: dict) -> FixturePayload:
    fixture = item.get("fixture") or {}
    league = item.get("league") or {}
    teams = item.get("teams") or {}
    goals = item.get("goals") or {}
    status = fixture.get("status") or {}
    venue = fixture.get("venue") or {}
    events = None
    if "events" in item and item["events"] is not None:
        events = tuple(
            parse_event(event, index) for index, event in enumerate(item.get("events") or [])
        )
    lineups = None
    if "lineups" in item and item["lineups"] is not None:
        lineups = tuple(parse_lineup(row) for row in item.get("lineups") or [])
    return FixturePayload(
        provider_id=int(fixture["id"]),
        league_provider_id=int(league.get("id") or 0),
        season_year=int(league.get("season") or 0),
        kickoff=_datetime(fixture.get("date")),
        status=str(status.get("short") or "NS"),
        status_label=str(status.get("long") or ""),
        elapsed=_int(status.get("elapsed")),
        home=parse_team(teams.get("home") or {"id": 0, "name": "Home"}),
        away=parse_team(teams.get("away") or {"id": 0, "name": "Away"}),
        home_score=_int(goals.get("home")),
        away_score=_int(goals.get("away")),
        venue=str(venue.get("name") or "") or "",
        round_name=str(league.get("round") or "") or "",
        events=events,
        lineups=lineups,
    )


def parse_event(item: dict, index: int) -> EventPayload:
    clock = item.get("time") or {}
    team = item.get("team") or {}
    player = item.get("player") or {}
    assist = item.get("assist") or {}
    raw_kind = str(item.get("type") or "").lower()
    if "goal" in raw_kind:
        kind = "goal"
    elif "card" in raw_kind:
        kind = "card"
    elif "subst" in raw_kind:
        kind = "subst"
    elif "var" in raw_kind:
        kind = "var"
    else:
        kind = "other"
    return EventPayload(
        index=index,
        minute=_int(clock.get("elapsed")),
        extra=_int(clock.get("extra")),
        kind=kind,
        detail=str(item.get("detail") or ""),
        team_provider_id=_int(team.get("id")),
        player_name=str(player.get("name") or ""),
        assist_name=str(assist.get("name") or "") if assist.get("name") else "",
    )


def parse_lineup(item: dict) -> LineupPayload:
    team = item.get("team") or {}
    coach = item.get("coach") or {}

    def players(key: str) -> tuple[LineupPlayer, ...]:
        rows = []
        for entry in item.get(key) or []:
            player = entry.get("player") or entry
            rows.append(
                LineupPlayer(
                    name=str(player.get("name") or ""),
                    number=_int(player.get("number")),
                    position=str(player.get("pos") or player.get("position") or ""),
                )
            )
        return tuple(rows)

    return LineupPayload(
        team_provider_id=int(team.get("id") or 0),
        formation=str(item.get("formation") or ""),
        coach=str(coach.get("name") or ""),
        starters=players("startXI"),
        substitutes=players("substitutes"),
    )


def parse_standings(item: dict) -> list[StandingPayload]:
    league = item.get("league") or item
    groups = league.get("standings") or []
    parsed: list[StandingPayload] = []
    for group in groups:
        rows = group if isinstance(group, list) else [group]
        for row in rows:
            team = parse_team(row.get("team") or {})
            overall = row.get("all") or {}
            goals = overall.get("goals") or {}
            parsed.append(
                StandingPayload(
                    team=team,
                    group_name=str(row.get("group") or ""),
                    rank=int(row.get("rank") or 0),
                    points=int(row.get("points") or 0),
                    played=int(overall.get("played") or 0),
                    won=int(overall.get("win") or 0),
                    drawn=int(overall.get("draw") or 0),
                    lost=int(overall.get("lose") or 0),
                    goals_for=int(goals.get("for") or 0),
                    goals_against=int(goals.get("against") or 0),
                    goal_diff=int(row.get("goalsDiff") or 0),
                    form=str(row.get("form") or ""),
                )
            )
    return parsed


def parse_scorer(item: dict, rank: int) -> ScorerPayload:
    player = item.get("player") or {}
    statistics = (item.get("statistics") or [{}])[0]
    team_raw = statistics.get("team") or {}
    games = statistics.get("games") or {}
    goals = statistics.get("goals") or {}
    team = parse_team(team_raw) if team_raw.get("id") else None
    return ScorerPayload(
        provider_player_id=int(player.get("id") or 0),
        player_name=str(player.get("name") or ""),
        team=team,
        rank=rank,
        goals=int(goals.get("total") or 0),
        assists=_int(goals.get("assists")),
        appearances=_int(
            games.get("appearences")
            if games.get("appearences") is not None
            else games.get("appearances")
        ),
        position=str(games.get("position") or ""),
    )


def parse_squad_player(item: dict) -> SquadPayload:
    return SquadPayload(
        provider_player_id=int(item.get("id") or 0),
        name=str(item.get("name") or ""),
        number=_int(item.get("number")),
        position=str(item.get("position") or ""),
        age=_int(item.get("age")),
    )


def _date(value: Any) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def _datetime(value: Any) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None


def _int(value: Any) -> int | None:
    if value is None or value == "":
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None
