"""Football screens. Reads come from our database; the provider stays on the server."""

from __future__ import annotations

from django.shortcuts import get_object_or_404
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.leagues.models import (
    FootballFixture,
    FootballLeague,
    FootballTeam,
    LeagueFollow,
    TeamFollow,
)
from apps.leagues.present import (
    ATTRIBUTION,
    fixtures_for,
    follows_payload,
    home_payload,
    league_card,
    league_detail,
    match_detail,
    scorers_for,
    search_payload,
    standings_for,
    status_payload,
    team_card,
    team_detail,
    updates_payload,
)
from apps.leagues.sync import (
    refresh_fixture_if_stale,
    refresh_league_if_stale,
    search_remote,
    sync_squad,
)


class FootballStatusView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(tags=["Football"], summary="Whether football data is connected", responses={200: dict})
    def get(self, request: Request) -> Response:
        return Response(status_payload())


class FootballHomeView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(
        tags=["Football"],
        summary="Leagues home",
        description=(
            "PSL snapshot, featured African and global leagues, and the caller's follows. "
            f"{ATTRIBUTION}. Reads the local cache."
        ),
        responses={200: dict},
    )
    def get(self, request: Request) -> Response:
        return Response(home_payload(request.user))


class FootballSearchView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(
        tags=["Football"],
        summary="Search leagues and teams",
        parameters=[
            OpenApiParameter("q", str, description="League, country or team name."),
            OpenApiParameter(
                "region",
                str,
                description="south_africa | africa | europe | world",
            ),
        ],
        responses={200: dict},
    )
    def get(self, request: Request) -> Response:
        query = request.query_params.get("q") or ""
        region = (request.query_params.get("region") or "").strip()
        search_remote(query)
        return Response(search_payload(query, region, request.user))


class FootballLeagueView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(tags=["Football"], summary="League summary", responses={200: dict})
    def get(self, request: Request, league_id) -> Response:
        league = get_object_or_404(FootballLeague, pk=league_id)
        meta = refresh_league_if_stale(league)
        league.refresh_from_db()
        return Response(league_detail(league, request.user, meta))


class FootballLeagueFixturesView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(
        tags=["Football"],
        summary="League fixtures",
        parameters=[
            OpenApiParameter("view", str, description="fixtures | results | live | all"),
        ],
        responses={200: dict},
    )
    def get(self, request: Request, league_id) -> Response:
        league = get_object_or_404(FootballLeague, pk=league_id)
        view = (request.query_params.get("view") or "all").strip()
        return Response(
            {
                "results": fixtures_for(league, view),
                "last_updated": league_detail(league, request.user)["last_updated"],
                "attribution": ATTRIBUTION,
            }
        )


class FootballLeagueStandingsView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(tags=["Football"], summary="League table", responses={200: dict})
    def get(self, request: Request, league_id) -> Response:
        league = get_object_or_404(FootballLeague, pk=league_id)
        return Response(
            {
                "results": standings_for(league),
                "last_updated": league_detail(league, request.user)["last_updated"],
                "attribution": ATTRIBUTION,
            }
        )


class FootballLeagueScorersView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(tags=["Football"], summary="Top scorers", responses={200: dict})
    def get(self, request: Request, league_id) -> Response:
        league = get_object_or_404(FootballLeague, pk=league_id)
        return Response(
            {
                "results": scorers_for(league),
                "last_updated": league_detail(league, request.user)["last_updated"],
                "attribution": ATTRIBUTION,
            }
        )


class FootballTeamView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(tags=["Football"], summary="Team page", responses={200: dict})
    def get(self, request: Request, team_id) -> Response:
        team = get_object_or_404(FootballTeam, pk=team_id)
        sync_squad(team)
        team.refresh_from_db()
        return Response(team_detail(team, request.user))


class FootballMatchView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(tags=["Football"], summary="Match centre", responses={200: dict})
    def get(self, request: Request, fixture_id) -> Response:
        fixture = get_object_or_404(
            FootballFixture.objects.select_related("home_team", "away_team", "league"),
            pk=fixture_id,
        )
        meta = refresh_fixture_if_stale(fixture)
        fixture.refresh_from_db()
        return Response(match_detail(fixture, meta.get("notice") or ""))


class FootballUpdatesView(APIView):
    """The caller's own follows. There is no way to ask for someone else's."""

    permission_classes = [IsAuthenticated]

    @extend_schema(tags=["Football"], summary="My updates", responses={200: dict})
    def get(self, request: Request) -> Response:
        return Response(updates_payload(request.user))


class FootballFollowsView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=["Football"], summary="Leagues and teams you follow", responses={200: dict})
    def get(self, request: Request) -> Response:
        return Response(follows_payload(request.user))


class FollowLeagueView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=["Football"], summary="Follow a league", responses={200: dict})
    def post(self, request: Request, league_id) -> Response:
        league = get_object_or_404(FootballLeague, pk=league_id)
        LeagueFollow.objects.get_or_create(user=request.user, league=league)
        return Response(league_card(league, {league.id}))

    @extend_schema(tags=["Football"], summary="Unfollow a league", responses={204: None})
    def delete(self, request: Request, league_id) -> Response:
        league = get_object_or_404(FootballLeague, pk=league_id)
        LeagueFollow.objects.filter(user=request.user, league=league).delete()
        return Response(status=204)


class FollowTeamView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=["Football"], summary="Follow a team", responses={200: dict})
    def post(self, request: Request, team_id) -> Response:
        team = get_object_or_404(FootballTeam, pk=team_id)
        TeamFollow.objects.get_or_create(user=request.user, team=team)
        return Response(team_card(team, {team.id}))

    @extend_schema(tags=["Football"], summary="Unfollow a team", responses={204: None})
    def delete(self, request: Request, team_id) -> Response:
        team = get_object_or_404(FootballTeam, pk=team_id)
        TeamFollow.objects.filter(user=request.user, team=team).delete()
        return Response(status=204)
