"""Local cache of football leagues, fixtures and personal follows.

Users read these rows. The provider is only contacted by sync commands and by
the on-demand refresh that fills a league the first time someone opens it.
"""

from __future__ import annotations

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models

from apps.core.models import BaseModel

from .status import FINISHED, IN_PLAY, UPCOMING


class Region(models.TextChoices):
    SOUTH_AFRICA = "south_africa", "South Africa"
    AFRICA = "africa", "Africa"
    EUROPE = "europe", "Europe"
    WORLD = "world", "World"


class FootballLeague(BaseModel):
    """A competition on the football provider, featured or cached on demand."""

    class Kind(models.TextChoices):
        LEAGUE = "league", "League"
        CUP = "cup", "Cup"

    catalog_key = models.SlugField(max_length=64, unique=True)
    provider = models.CharField(max_length=32, default="api-football")
    provider_id = models.PositiveIntegerField(null=True, blank=True)
    name = models.CharField(max_length=160)
    country = models.CharField(max_length=80, blank=True)
    country_code = models.CharField(max_length=8, blank=True)
    region = models.CharField(max_length=20, choices=Region.choices, default=Region.WORLD)
    kind = models.CharField(max_length=16, choices=Kind.choices, default=Kind.LEAGUE)
    featured = models.BooleanField(
        default=False,
        help_text="Featured leagues are seeded and refreshed on the schedule.",
    )
    priority = models.PositiveSmallIntegerField(
        default=100,
        help_text="Lower numbers appear first. The PSL is 1.",
    )
    logo_url = models.URLField(max_length=500, blank=True)
    current_season = models.PositiveSmallIntegerField(null=True, blank=True)
    last_synced_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["priority", "name"]
        verbose_name = "football league"
        constraints = [
            models.UniqueConstraint(
                fields=["provider", "provider_id"],
                condition=models.Q(provider_id__isnull=False),
                name="uniq_football_league_provider",
            )
        ]
        indexes = [
            models.Index(fields=["featured", "region"]),
            models.Index(fields=["name"]),
        ]

    def clean(self) -> None:
        super().clean()
        if self.provider_id is None:
            return
        provider = (self.provider or "api-football").strip() or "api-football"
        clash = (
            type(self)
            .objects.filter(provider=provider, provider_id=self.provider_id)
            .exclude(pk=self.pk)
            .only("name")
            .first()
        )
        if clash is not None:
            raise ValidationError(
                {
                    "provider_id": (
                        f"Provider id {self.provider_id} is already used by {clash.name}. "
                        "Leave this blank, or enter the id for this competition only."
                    )
                }
            )

    def __str__(self) -> str:
        return self.name


class FootballSeason(BaseModel):
    league = models.ForeignKey(FootballLeague, on_delete=models.CASCADE, related_name="seasons")
    year = models.PositiveSmallIntegerField()
    start = models.DateField(null=True, blank=True)
    end = models.DateField(null=True, blank=True)
    is_current = models.BooleanField(default=False)

    class Meta:
        ordering = ["-year"]
        constraints = [
            models.UniqueConstraint(fields=["league", "year"], name="uniq_football_season")
        ]

    def __str__(self) -> str:
        return f"{self.league} {self.year}"


class FootballTeam(BaseModel):
    provider = models.CharField(max_length=32, default="api-football")
    provider_id = models.PositiveIntegerField()
    name = models.CharField(max_length=160)
    short_name = models.CharField(max_length=40, blank=True)
    code = models.CharField(max_length=8, blank=True)
    country = models.CharField(max_length=80, blank=True)
    logo_url = models.URLField(max_length=500, blank=True)
    venue = models.CharField(max_length=160, blank=True)
    last_synced_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(
                fields=["provider", "provider_id"], name="uniq_football_team_provider"
            )
        ]
        indexes = [models.Index(fields=["name"])]

    def __str__(self) -> str:
        return self.name


class LeagueTeam(BaseModel):
    """A team that takes part in a league for one season."""

    league = models.ForeignKey(FootballLeague, on_delete=models.CASCADE, related_name="memberships")
    team = models.ForeignKey(FootballTeam, on_delete=models.CASCADE, related_name="memberships")
    season_year = models.PositiveSmallIntegerField()

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["league", "team", "season_year"], name="uniq_league_team_season"
            )
        ]


class FootballFixture(BaseModel):
    provider = models.CharField(max_length=32, default="api-football")
    provider_id = models.PositiveIntegerField()
    league = models.ForeignKey(FootballLeague, on_delete=models.CASCADE, related_name="fixtures")
    season_year = models.PositiveSmallIntegerField()
    home_team = models.ForeignKey(
        FootballTeam, on_delete=models.CASCADE, related_name="home_fixtures"
    )
    away_team = models.ForeignKey(
        FootballTeam, on_delete=models.CASCADE, related_name="away_fixtures"
    )
    kickoff = models.DateTimeField(db_index=True)
    status = models.CharField(max_length=8, default="NS")
    status_label = models.CharField(max_length=40, blank=True)
    elapsed = models.PositiveSmallIntegerField(null=True, blank=True)
    home_score = models.SmallIntegerField(null=True, blank=True)
    away_score = models.SmallIntegerField(null=True, blank=True)
    venue = models.CharField(max_length=160, blank=True)
    round_name = models.CharField(max_length=120, blank=True)
    last_synced_at = models.DateTimeField(null=True, blank=True)
    events_synced_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["kickoff"]
        constraints = [
            models.UniqueConstraint(
                fields=["provider", "provider_id"], name="uniq_football_fixture_provider"
            )
        ]
        indexes = [
            models.Index(fields=["league", "kickoff"]),
            models.Index(fields=["status", "kickoff"]),
        ]

    def __str__(self) -> str:
        return f"{self.home_team} vs {self.away_team}"

    @property
    def is_live(self) -> bool:
        return self.status in IN_PLAY

    @property
    def is_finished(self) -> bool:
        return self.status in FINISHED

    @property
    def is_upcoming(self) -> bool:
        return self.status in UPCOMING


class FixtureEvent(BaseModel):
    class Kind(models.TextChoices):
        GOAL = "goal", "Goal"
        CARD = "card", "Card"
        SUBST = "subst", "Substitution"
        VAR = "var", "VAR"
        OTHER = "other", "Other"

    fixture = models.ForeignKey(FootballFixture, on_delete=models.CASCADE, related_name="events")
    provider_index = models.PositiveSmallIntegerField(default=0)
    minute = models.PositiveSmallIntegerField(null=True, blank=True)
    extra = models.PositiveSmallIntegerField(null=True, blank=True)
    kind = models.CharField(max_length=12, choices=Kind.choices, default=Kind.OTHER)
    detail = models.CharField(max_length=80, blank=True)
    team = models.ForeignKey(
        FootballTeam,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="fixture_events",
    )
    player_name = models.CharField(max_length=120, blank=True)
    assist_name = models.CharField(max_length=120, blank=True)

    class Meta:
        ordering = ["provider_index"]
        constraints = [
            models.UniqueConstraint(
                fields=["fixture", "provider_index"], name="uniq_fixture_event_index"
            )
        ]


class FixtureLineup(BaseModel):
    fixture = models.ForeignKey(FootballFixture, on_delete=models.CASCADE, related_name="lineups")
    team = models.ForeignKey(FootballTeam, on_delete=models.CASCADE, related_name="lineups")
    formation = models.CharField(max_length=20, blank=True)
    coach = models.CharField(max_length=120, blank=True)
    starters = models.JSONField(default=list, blank=True)
    substitutes = models.JSONField(default=list, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["fixture", "team"], name="uniq_fixture_lineup")
        ]


class StandingRow(BaseModel):
    league = models.ForeignKey(FootballLeague, on_delete=models.CASCADE, related_name="standings")
    season_year = models.PositiveSmallIntegerField()
    team = models.ForeignKey(FootballTeam, on_delete=models.CASCADE, related_name="standings")
    group_name = models.CharField(max_length=80, blank=True)
    rank = models.PositiveSmallIntegerField()
    points = models.SmallIntegerField(default=0)
    played = models.PositiveSmallIntegerField(default=0)
    won = models.PositiveSmallIntegerField(default=0)
    drawn = models.PositiveSmallIntegerField(default=0)
    lost = models.PositiveSmallIntegerField(default=0)
    goals_for = models.SmallIntegerField(default=0)
    goals_against = models.SmallIntegerField(default=0)
    goal_diff = models.SmallIntegerField(default=0)
    form = models.CharField(max_length=20, blank=True)

    class Meta:
        ordering = ["group_name", "rank"]
        constraints = [
            models.UniqueConstraint(
                fields=["league", "season_year", "team", "group_name"],
                name="uniq_football_standing_row",
            )
        ]


class TopScorer(BaseModel):
    league = models.ForeignKey(FootballLeague, on_delete=models.CASCADE, related_name="scorers")
    season_year = models.PositiveSmallIntegerField()
    team = models.ForeignKey(
        FootballTeam, null=True, blank=True, on_delete=models.SET_NULL, related_name="scorers"
    )
    provider_player_id = models.PositiveIntegerField(default=0)
    player_name = models.CharField(max_length=120)
    rank = models.PositiveSmallIntegerField(default=0)
    goals = models.PositiveSmallIntegerField(default=0)
    assists = models.PositiveSmallIntegerField(null=True, blank=True)
    appearances = models.PositiveSmallIntegerField(null=True, blank=True)
    position = models.CharField(max_length=40, blank=True)

    class Meta:
        ordering = ["rank", "-goals"]
        constraints = [
            models.UniqueConstraint(
                fields=["league", "season_year", "provider_player_id", "player_name"],
                name="uniq_top_scorer",
            )
        ]


class SquadPlayer(BaseModel):
    team = models.ForeignKey(FootballTeam, on_delete=models.CASCADE, related_name="squad")
    provider_player_id = models.PositiveIntegerField(default=0)
    name = models.CharField(max_length=120)
    number = models.PositiveSmallIntegerField(null=True, blank=True)
    position = models.CharField(max_length=40, blank=True)
    age = models.PositiveSmallIntegerField(null=True, blank=True)

    class Meta:
        ordering = ["position", "number", "name"]
        constraints = [
            models.UniqueConstraint(
                fields=["team", "provider_player_id", "name"], name="uniq_squad_player"
            )
        ]


class LeagueFollow(BaseModel):
    """A user following a league. Personal information under POPIA."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="football_league_follows",
    )
    league = models.ForeignKey(FootballLeague, on_delete=models.CASCADE, related_name="follows")

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "league"], name="uniq_league_follow")
        ]
        indexes = [models.Index(fields=["user"])]

    def __str__(self) -> str:
        return f"{self.user} follows {self.league}"


class TeamFollow(BaseModel):
    """A user following a club. Personal information under POPIA."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="football_team_follows",
    )
    team = models.ForeignKey(FootballTeam, on_delete=models.CASCADE, related_name="follows")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "team"], name="uniq_team_follow")]
        indexes = [models.Index(fields=["user"])]

    def __str__(self) -> str:
        return f"{self.user} follows {self.team}"


class ApiUsageDay(BaseModel):
    """How many provider requests Fair Measure has made on one calendar day."""

    day = models.DateField(unique=True)
    request_count = models.PositiveIntegerField(default=0)
    budget = models.PositiveIntegerField(default=90)
    last_path = models.CharField(max_length=180, blank=True)

    class Meta:
        ordering = ["-day"]
        verbose_name = "API usage day"

    def __str__(self) -> str:
        return f"{self.day}: {self.request_count}/{self.budget}"


class ApiRateWindow(BaseModel):
    """How many provider requests have been reserved in one clock minute.

    One row per minute, shared by the website and every management command.
    The free plan allows 10 requests a minute; `API_PER_MINUTE_LIMIT` is the
    number Fair Measure will send.
    """

    bucket = models.PositiveBigIntegerField(unique=True)
    request_count = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["-bucket"]
        verbose_name = "API rate window"

    def __str__(self) -> str:
        return f"{self.bucket}: {self.request_count}"


class ProviderSyncState(BaseModel):
    """Last time a named sync ran. The live poller uses this to honour its interval."""

    key = models.CharField(max_length=40, unique=True)
    ran_at = models.DateTimeField(null=True, blank=True)
    detail = models.JSONField(default=dict, blank=True)

    def __str__(self) -> str:
        return self.key
