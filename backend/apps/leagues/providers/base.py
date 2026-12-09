"""Provider-neutral football records and the errors every adapter shares."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from typing import Protocol


class ProviderError(Exception):
    """The provider failed. Cached rows should be left as they are."""


class ProviderNotConfigured(ProviderError):
    """No API key. This is not a failure the user should see as an error."""


class ProviderRateLimited(ProviderError):
    """HTTP 429 or the provider's own rate-limit message."""


class ProviderPlanRestricted(ProviderError):
    """This plan cannot read that endpoint for the league or season.

    Sync remembers the refusal and skips the endpoint for a day. A paid plan
    does not return this, so those runs keep calling the endpoint.
    """


class ProviderBudgetExceeded(ProviderError):
    """Our own daily cap. The request was not sent."""

    def __init__(self, budget: int) -> None:
        self.budget = budget
        super().__init__(f"Daily football API budget of {budget} is used up.")


@dataclass(frozen=True)
class SeasonPayload:
    year: int
    start: date | None
    end: date | None
    current: bool


@dataclass(frozen=True)
class LeaguePayload:
    provider_id: int
    name: str
    country: str
    country_code: str
    logo_url: str
    kind: str
    seasons: tuple[SeasonPayload, ...] = ()


@dataclass(frozen=True)
class TeamPayload:
    provider_id: int
    name: str
    code: str = ""
    country: str = ""
    logo_url: str = ""
    venue: str = ""


@dataclass(frozen=True)
class EventPayload:
    index: int
    minute: int | None
    extra: int | None
    kind: str
    detail: str
    team_provider_id: int | None
    player_name: str
    assist_name: str


@dataclass(frozen=True)
class LineupPlayer:
    name: str
    number: int | None
    position: str


@dataclass(frozen=True)
class LineupPayload:
    team_provider_id: int
    formation: str
    coach: str
    starters: tuple[LineupPlayer, ...]
    substitutes: tuple[LineupPlayer, ...]


@dataclass(frozen=True)
class FixturePayload:
    provider_id: int
    league_provider_id: int
    season_year: int
    kickoff: datetime | None
    status: str
    status_label: str
    elapsed: int | None
    home: TeamPayload
    away: TeamPayload
    home_score: int | None
    away_score: int | None
    venue: str
    round_name: str
    events: tuple[EventPayload, ...] | None = None
    lineups: tuple[LineupPayload, ...] | None = None


@dataclass(frozen=True)
class StandingPayload:
    team: TeamPayload
    group_name: str
    rank: int
    points: int
    played: int
    won: int
    drawn: int
    lost: int
    goals_for: int
    goals_against: int
    goal_diff: int
    form: str


@dataclass(frozen=True)
class ScorerPayload:
    provider_player_id: int
    player_name: str
    team: TeamPayload | None
    rank: int
    goals: int
    assists: int | None
    appearances: int | None
    position: str


@dataclass(frozen=True)
class SquadPayload:
    provider_player_id: int
    name: str
    number: int | None
    position: str
    age: int | None


class FootballDataProvider(Protocol):
    """The only football source the rest of Fair Measure is allowed to call."""

    name: str

    def search_leagues(self, *, search: str = "", country: str = "") -> list[LeaguePayload]: ...

    def teams(self, league_id: int, season: int) -> list[TeamPayload]: ...

    def search_teams(self, search: str) -> list[TeamPayload]: ...

    def fixtures_by_date(self, day: str) -> list[FixturePayload]: ...

    def fixtures_by_ids(self, provider_ids: list[int]) -> list[FixturePayload]: ...

    def fixtures_live(self, live: str = "all") -> list[FixturePayload]: ...

    def fixtures_for_league(
        self, league_id: int, season: int, *, next_n: int | None = None, last_n: int | None = None
    ) -> list[FixturePayload]: ...

    def standings(self, league_id: int, season: int) -> list[StandingPayload]: ...

    def top_scorers(self, league_id: int, season: int) -> list[ScorerPayload]: ...

    def squad(self, team_id: int) -> list[SquadPayload]: ...
