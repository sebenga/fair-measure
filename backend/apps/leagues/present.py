"""JSON the football screens read. Logos stay empty unless LEAGUES_SHOW_LOGOS is on."""

from __future__ import annotations

from django.conf import settings
from django.db.models import Q
from django.utils import timezone

from apps.leagues.catalog import initials, region_for_country
from apps.leagues.models import (
    FootballFixture,
    FootballLeague,
    FootballTeam,
    LeagueFollow,
    StandingRow,
    TeamFollow,
)
from apps.leagues.status import FINISHED, IN_PLAY, UPCOMING
from apps.leagues.sync import configured

ATTRIBUTION = "Data: API-Football"


def show_logos() -> bool:
    return bool(getattr(settings, "LEAGUES_SHOW_LOGOS", False))


def coming_soon() -> bool:
    """No key and nothing cached yet: the screen explains, it does not error."""

    if configured():
        return False
    return not FootballFixture.objects.exists() and not StandingRow.objects.exists()


def logo(url: str) -> str | None:
    if not show_logos() or not url:
        return None
    return url


def iso(value) -> str | None:
    if value is None:
        return None
    return value.isoformat()


def follow_sets(user) -> tuple[set, set]:
    if not user or not getattr(user, "is_authenticated", False):
        return set(), set()
    leagues = set(LeagueFollow.objects.filter(user=user).values_list("league_id", flat=True))
    teams = set(TeamFollow.objects.filter(user=user).values_list("team_id", flat=True))
    return leagues, teams


def league_card(league: FootballLeague, followed: set | None = None) -> dict:
    return {
        "id": str(league.id),
        "name": league.name,
        "country": league.country,
        "country_code": league.country_code,
        "region": league.region,
        "kind": league.kind,
        "featured": league.featured,
        "logo_url": logo(league.logo_url),
        "initials": initials(league.name),
        "current_season": league.current_season,
        "following": league.id in (followed or set()),
        "last_updated": iso(league.last_synced_at),
    }


def team_card(team: FootballTeam, followed: set | None = None) -> dict:
    return {
        "id": str(team.id),
        "name": team.name,
        "code": team.code,
        "country": team.country,
        "logo_url": logo(team.logo_url),
        "initials": initials(team.name),
        "venue": team.venue,
        "following": team.id in (followed or set()),
        "last_updated": iso(team.last_synced_at),
    }


def fixture_card(fixture: FootballFixture) -> dict:
    return {
        "id": str(fixture.id),
        "league_id": str(fixture.league_id),
        "league_name": fixture.league.name,
        "season": fixture.season_year,
        "kickoff": iso(fixture.kickoff),
        "status": fixture.status,
        "status_label": fixture.status_label,
        "elapsed": fixture.elapsed,
        "venue": fixture.venue,
        "round": fixture.round_name,
        "home": _side(fixture.home_team, fixture.home_score),
        "away": _side(fixture.away_team, fixture.away_score),
        "last_updated": iso(fixture.last_synced_at),
    }


def _side(team: FootballTeam, score: int | None) -> dict:
    card = team_card(team)
    card["score"] = score
    return card


def status_payload() -> dict:
    return {
        "configured": configured(),
        "coming_soon": coming_soon(),
        "show_logos": show_logos(),
        "attribution": ATTRIBUTION,
        "live_poll_seconds": int(getattr(settings, "LIVE_POLL_SECONDS", 300)),
    }


def home_payload(user) -> dict:
    followed_leagues, followed_teams = follow_sets(user)
    psl = FootballLeague.objects.filter(catalog_key="psl").first()
    featured = FootballLeague.objects.filter(featured=True).order_by("priority", "name")
    south_africa = [
        league_card(league, followed_leagues)
        for league in featured
        if league.region == "south_africa" and league.catalog_key != "psl"
    ]
    africa = [
        league_card(league, followed_leagues) for league in featured if league.region == "africa"
    ]
    global_leagues = [
        league_card(league, followed_leagues)
        for league in featured
        if league.region in {"europe", "world"}
    ]
    payload = {
        **status_payload(),
        "psl": _psl_block(psl, followed_leagues) if psl else None,
        "south_africa": south_africa,
        "africa": africa,
        "global": global_leagues,
        "following": _following_block(user, followed_leagues, followed_teams),
    }
    return payload


def _psl_block(league: FootballLeague, followed: set) -> dict:
    now = timezone.now()
    fixtures = league.fixtures.select_related("home_team", "away_team", "league")
    live = [fixture_card(fixture) for fixture in fixtures.filter(status__in=IN_PLAY).order_by("kickoff")[:4]]
    upcoming = [
        fixture_card(fixture)
        for fixture in fixtures.filter(status__in=UPCOMING, kickoff__gte=now).order_by("kickoff")[:3]
    ]
    recent = [
        fixture_card(fixture)
        for fixture in fixtures.filter(status__in=FINISHED).order_by("-kickoff")[:3]
    ]
    table = standings_for(league)[:6]
    stamps = [league.last_synced_at]
    latest_fixture = fixtures.order_by("-last_synced_at").first()
    if latest_fixture:
        stamps.append(latest_fixture.last_synced_at)
    last_updated = max((stamp for stamp in stamps if stamp), default=None)
    return {
        "league": league_card(league, followed),
        "live": live,
        "next_fixtures": upcoming,
        "recent_results": recent,
        "table": table,
        "table_season": _table_season(league),
        "last_updated": iso(last_updated),
    }


def _table_season(league: FootballLeague) -> int | None:
    season = league.current_season
    if season and league.standings.filter(season_year=season).exists():
        return season
    return (
        league.standings.order_by("-season_year").values_list("season_year", flat=True).first()
    )


def _following_block(user, followed_leagues: set, followed_teams: set) -> dict:
    if not followed_leagues and not followed_teams:
        return {"leagues": [], "teams": []}
    leagues = FootballLeague.objects.filter(id__in=followed_leagues).order_by("priority", "name")
    teams = FootballTeam.objects.filter(id__in=followed_teams).order_by("name")
    return {
        "leagues": [league_card(league, followed_leagues) for league in leagues],
        "teams": [team_card(team, followed_teams) for team in teams],
    }


def standing_card(row: StandingRow) -> dict:
    return {
        "rank": row.rank,
        "team": team_card(row.team),
        "played": row.played,
        "won": row.won,
        "drawn": row.drawn,
        "lost": row.lost,
        "goals_for": row.goals_for,
        "goals_against": row.goals_against,
        "goal_diff": row.goal_diff,
        "points": row.points,
        "form": row.form,
        "group": row.group_name,
    }


def league_detail(league: FootballLeague, user, meta: dict | None = None) -> dict:
    followed, _ = follow_sets(user)
    meta = meta or {}
    return {
        **status_payload(),
        "league": league_card(league, followed),
        "stale": bool(meta.get("stale")),
        "notice": meta.get("notice") or "",
        "last_updated": iso(league.last_synced_at),
    }


def fixtures_for(league: FootballLeague, view: str) -> list[dict]:
    now = timezone.now()
    queryset = league.fixtures.select_related("home_team", "away_team", "league")
    if view == "live":
        queryset = queryset.filter(status__in=IN_PLAY)
    elif view == "results":
        queryset = queryset.filter(status__in=FINISHED).order_by("-kickoff")
    elif view == "fixtures":
        queryset = queryset.filter(status__in=UPCOMING, kickoff__gte=now - timedelta_grace()).order_by("kickoff")
    else:
        queryset = queryset.order_by("kickoff")
    return [fixture_card(fixture) for fixture in queryset[:80]]


def timedelta_grace():
    from datetime import timedelta

    return timedelta(hours=2)


def standings_for(league: FootballLeague) -> list[dict]:
    rows = league.standings.select_related("team")
    season = _table_season(league)
    if season:
        rows = rows.filter(season_year=season)
    return [standing_card(row) for row in rows.order_by("group_name", "rank")[:40]]


def scorers_for(league: FootballLeague) -> list[dict]:
    season = league.current_season
    rows = league.scorers.select_related("team")
    if season:
        rows = rows.filter(season_year=season)
    payload = []
    for row in rows.order_by("rank")[:25]:
        payload.append(
            {
                "rank": row.rank,
                "player_name": row.player_name,
                "team": team_card(row.team) if row.team_id else None,
                "goals": row.goals,
                "assists": row.assists,
                "appearances": row.appearances,
                "position": row.position,
            }
        )
    return payload


def match_detail(fixture: FootballFixture, notice: str = "") -> dict:
    events = [
        {
            "minute": event.minute,
            "extra": event.extra,
            "kind": event.kind,
            "detail": event.detail,
            "team_id": str(event.team_id) if event.team_id else None,
            "player_name": event.player_name,
            "assist_name": event.assist_name,
        }
        for event in fixture.events.select_related("team")
    ]
    lineups = [
        {
            "team": team_card(lineup.team),
            "formation": lineup.formation,
            "coach": lineup.coach,
            "starters": lineup.starters,
            "substitutes": lineup.substitutes,
        }
        for lineup in fixture.lineups.select_related("team")
    ]
    return {
        **status_payload(),
        "match": fixture_card(fixture),
        "events": events,
        "lineups": lineups,
        "notice": notice,
        "last_updated": iso(fixture.last_synced_at or fixture.events_synced_at),
    }


def team_detail(team: FootballTeam, user) -> dict:
    _, followed = follow_sets(user)
    now = timezone.now()
    played = (
        FootballFixture.objects.filter(Q(home_team=team) | Q(away_team=team), status__in=FINISHED)
        .select_related("home_team", "away_team", "league")
        .order_by("-kickoff")
    )
    results = [fixture_card(fixture) for fixture in played[:6]]
    form = [_mark(fixture, team) for fixture in played[:5]]
    upcoming = (
        FootballFixture.objects.filter(
            Q(home_team=team) | Q(away_team=team),
            status__in=UPCOMING,
            kickoff__gte=now - timedelta_grace(),
        )
        .select_related("home_team", "away_team", "league")
        .order_by("kickoff")
        .first()
    )
    live = (
        FootballFixture.objects.filter(Q(home_team=team) | Q(away_team=team), status__in=IN_PLAY)
        .select_related("home_team", "away_team", "league")
        .order_by("kickoff")
        .first()
    )
    position = (
        StandingRow.objects.filter(team=team)
        .select_related("league", "team")
        .order_by("league__priority", "-season_year")
        .first()
    )
    squad = [
        {
            "name": player.name,
            "number": player.number,
            "position": player.position,
            "age": player.age,
        }
        for player in team.squad.all()[:40]
    ]
    stamps = [team.last_synced_at]
    if position:
        stamps.append(position.updated_at)
    return {
        **status_payload(),
        "team": team_card(team, followed),
        "next_match": fixture_card(live or upcoming) if (live or upcoming) else None,
        "results": results,
        "form": form,
        "position": (
            {
                "league_id": str(position.league_id),
                "league_name": position.league.name,
                "rank": position.rank,
                "points": position.points,
                "played": position.played,
            }
            if position
            else None
        ),
        "squad": squad,
        "last_updated": iso(max((stamp for stamp in stamps if stamp), default=None)),
    }


def _mark(fixture: FootballFixture, team: FootballTeam) -> str:
    home_goals = fixture.home_score or 0
    away_goals = fixture.away_score or 0
    if home_goals == away_goals:
        return "D"
    won = (fixture.home_team_id == team.id and home_goals > away_goals) or (
        fixture.away_team_id == team.id and away_goals > home_goals
    )
    return "W" if won else "L"


def search_payload(query: str, region: str, user) -> dict:
    followed_leagues, followed_teams = follow_sets(user)
    text = query.strip()
    leagues = FootballLeague.objects.all()
    teams = FootballTeam.objects.all()
    if text:
        leagues = leagues.filter(
            Q(name__icontains=text) | Q(country__icontains=text) | Q(catalog_key__icontains=text)
        )
        teams = teams.filter(
            Q(name__icontains=text) | Q(short_name__icontains=text) | Q(country__icontains=text)
        )
    if region in {"south_africa", "africa", "europe", "world"}:
        leagues = leagues.filter(region=region)
        teams = _teams_in_region(teams, region)
    if not text:
        teams = teams.none()
        if not region:
            leagues = leagues.filter(featured=True)
    return {
        **status_payload(),
        "query": text,
        "region": region,
        "leagues": [league_card(league, followed_leagues) for league in leagues.order_by("priority", "name")[:20]],
        "teams": [team_card(team, followed_teams) for team in teams.order_by("name")[:20]],
    }


def _teams_in_region(teams, region: str):
    linked_ids = set(teams.filter(memberships__league__region=region).values_list("id", flat=True))
    country_ids = [
        team.id
        for team in teams.exclude(id__in=linked_ids).only("id", "country")[:50]
        if region_for_country(team.country) == region
    ]
    return teams.filter(id__in=linked_ids.union(country_ids))


def updates_payload(user) -> dict:
    followed_leagues, followed_teams = follow_sets(user)
    now = timezone.now()
    # Followed clubs/leagues first; featured competitions fill the feed so live
    # and upcoming appear as soon as sync lands even before someone follows.
    base = FootballFixture.objects.filter(
        Q(league_id__in=followed_leagues)
        | Q(home_team_id__in=followed_teams)
        | Q(away_team_id__in=followed_teams)
        | Q(league__featured=True)
    ).select_related("home_team", "away_team", "league")
    live = [fixture_card(fixture) for fixture in base.filter(status__in=IN_PLAY).order_by("kickoff")[:10]]
    upcoming = [
        fixture_card(fixture)
        for fixture in base.filter(status__in=UPCOMING, kickoff__gte=now - timedelta_grace()).order_by("kickoff")[:12]
    ]
    results = [
        fixture_card(fixture)
        for fixture in base.filter(status__in=FINISHED).order_by("-kickoff")[:12]
    ]
    from apps.notifications.models import Notification

    notes = Notification.objects.filter(user=user, kind__startswith="football.").order_by("-created_at")[:8]
    return {
        **status_payload(),
        "live": live,
        "upcoming": upcoming,
        "results": results,
        "notifications": [
            {
                "id": str(note.id),
                "kind": note.kind,
                "title": note.title,
                "body": note.body,
                "created_at": iso(note.created_at),
                "read_at": iso(note.read_at),
                "match_id": (note.data or {}).get("match_id"),
                "path": (note.data or {}).get("path"),
            }
            for note in notes
        ],
    }


def follows_payload(user) -> dict:
    followed_leagues, followed_teams = follow_sets(user)
    return _following_block(user, followed_leagues, followed_teams)
