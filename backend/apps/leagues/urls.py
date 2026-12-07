from django.urls import path

from .views import (
    FollowLeagueView,
    FollowTeamView,
    FootballFollowsView,
    FootballHomeView,
    FootballLeagueFixturesView,
    FootballLeagueScorersView,
    FootballLeagueStandingsView,
    FootballLeagueView,
    FootballMatchView,
    FootballSearchView,
    FootballStatusView,
    FootballTeamView,
    FootballUpdatesView,
)

urlpatterns = [
    path("football/status", FootballStatusView.as_view(), name="football-status"),
    path("football/home", FootballHomeView.as_view(), name="football-home"),
    path("football/search", FootballSearchView.as_view(), name="football-search"),
    path("football/updates", FootballUpdatesView.as_view(), name="football-updates"),
    path("football/follows", FootballFollowsView.as_view(), name="football-follows"),
    path("football/leagues/<uuid:league_id>", FootballLeagueView.as_view(), name="football-league"),
    path(
        "football/leagues/<uuid:league_id>/fixtures",
        FootballLeagueFixturesView.as_view(),
        name="football-league-fixtures",
    ),
    path(
        "football/leagues/<uuid:league_id>/standings",
        FootballLeagueStandingsView.as_view(),
        name="football-league-standings",
    ),
    path(
        "football/leagues/<uuid:league_id>/scorers",
        FootballLeagueScorersView.as_view(),
        name="football-league-scorers",
    ),
    path(
        "football/leagues/<uuid:league_id>/follow",
        FollowLeagueView.as_view(),
        name="football-league-follow",
    ),
    path("football/teams/<uuid:team_id>", FootballTeamView.as_view(), name="football-team"),
    path(
        "football/teams/<uuid:team_id>/follow",
        FollowTeamView.as_view(),
        name="football-team-follow",
    ),
    path(
        "football/matches/<uuid:fixture_id>",
        FootballMatchView.as_view(),
        name="football-match",
    ),
]
