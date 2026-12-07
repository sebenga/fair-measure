from django.contrib import admin

from .models import (
    ApiRateWindow,
    ApiUsageDay,
    FootballFixture,
    FootballLeague,
    FootballSeason,
    FootballTeam,
    LeagueFollow,
    LeagueTeam,
    ProviderSyncState,
    SquadPlayer,
    StandingRow,
    TeamFollow,
    TopScorer,
)


@admin.register(FootballLeague)
class FootballLeagueAdmin(admin.ModelAdmin):
    list_display = (
        "name",
        "country",
        "region",
        "kind",
        "featured",
        "priority",
        "provider_id",
        "current_season",
        "last_synced_at",
    )
    list_filter = ("featured", "region", "kind", "provider")
    search_fields = ("name", "country", "catalog_key", "provider_id")
    list_editable = ("featured", "priority", "region")
    ordering = ("priority", "name")


@admin.register(FootballSeason)
class FootballSeasonAdmin(admin.ModelAdmin):
    list_display = ("league", "year", "is_current", "start", "end")
    list_filter = ("is_current",)
    search_fields = ("league__name",)


@admin.register(FootballTeam)
class FootballTeamAdmin(admin.ModelAdmin):
    list_display = ("name", "country", "provider", "provider_id", "last_synced_at")
    search_fields = ("name", "country", "provider_id")


@admin.register(LeagueTeam)
class LeagueTeamAdmin(admin.ModelAdmin):
    list_display = ("league", "team", "season_year")
    search_fields = ("league__name", "team__name")


@admin.register(FootballFixture)
class FootballFixtureAdmin(admin.ModelAdmin):
    list_display = (
        "__str__",
        "league",
        "kickoff",
        "status",
        "home_score",
        "away_score",
        "last_synced_at",
    )
    list_filter = ("status", "league")
    search_fields = ("home_team__name", "away_team__name", "league__name")
    date_hierarchy = "kickoff"


@admin.register(StandingRow)
class StandingRowAdmin(admin.ModelAdmin):
    list_display = ("league", "season_year", "rank", "team", "points", "played", "form")
    list_filter = ("league", "season_year")
    search_fields = ("team__name",)


@admin.register(TopScorer)
class TopScorerAdmin(admin.ModelAdmin):
    list_display = ("rank", "player_name", "team", "league", "season_year", "goals", "assists")
    list_filter = ("league", "season_year")
    search_fields = ("player_name", "team__name")


@admin.register(SquadPlayer)
class SquadPlayerAdmin(admin.ModelAdmin):
    list_display = ("name", "team", "number", "position", "age")
    search_fields = ("name", "team__name")


@admin.register(LeagueFollow)
class LeagueFollowAdmin(admin.ModelAdmin):
    list_display = ("user", "league", "created_at")
    search_fields = ("user__email", "league__name")
    raw_id_fields = ("user", "league")


@admin.register(TeamFollow)
class TeamFollowAdmin(admin.ModelAdmin):
    list_display = ("user", "team", "created_at")
    search_fields = ("user__email", "team__name")
    raw_id_fields = ("user", "team")


@admin.register(ApiUsageDay)
class ApiUsageDayAdmin(admin.ModelAdmin):
    list_display = ("day", "request_count", "budget", "last_path", "updated_at")
    readonly_fields = ("day", "request_count", "budget", "last_path", "created_at", "updated_at")

    def has_add_permission(self, request) -> bool:
        return False


@admin.register(ApiRateWindow)
class ApiRateWindowAdmin(admin.ModelAdmin):
    list_display = ("bucket", "request_count", "updated_at")
    readonly_fields = ("bucket", "request_count", "created_at", "updated_at")

    def has_add_permission(self, request) -> bool:
        return False


@admin.register(ProviderSyncState)
class ProviderSyncStateAdmin(admin.ModelAdmin):
    list_display = ("key", "ran_at")
    readonly_fields = ("key", "ran_at", "detail", "created_at", "updated_at")
