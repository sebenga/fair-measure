"""Write provider payloads into the local tables, and schedule-shaped jobs.

Nothing here is called from a template. Management commands and a couple of
read endpoints call these functions. A provider error leaves the previous rows
in place so the app can keep serving them with a last-updated time.
"""

from __future__ import annotations

import logging
from datetime import timedelta

from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from apps.leagues.budget import live_reserve, remaining
from apps.leagues.catalog import (
    FEATURED,
    pick_league,
    provider_country,
    region_for_country,
)
from apps.leagues.models import (
    FixtureEvent,
    FixtureLineup,
    FootballFixture,
    FootballLeague,
    FootballSeason,
    FootballTeam,
    LeagueTeam,
    ProviderSyncState,
    SquadPlayer,
    StandingRow,
    TeamFollow,
    TopScorer,
)
from apps.leagues.providers.base import (
    FixturePayload,
    LeaguePayload,
    ProviderError,
    ProviderPlanRestricted,
    ScorerPayload,
    SquadPayload,
    StandingPayload,
    TeamPayload,
)
from apps.leagues.status import ACTIVE, FINISHED, IN_PLAY, UPCOMING

logger = logging.getLogger(__name__)

_PLAN_BLOCK = timedelta(hours=24)


def _provider():
    from apps.leagues.providers import get_provider

    return get_provider()


def cache_ttl() -> timedelta:
    seconds = int(getattr(settings, "LEAGUES_CACHE_TTL_SECONDS", 6 * 60 * 60))
    return timedelta(seconds=max(60, seconds))


def ensure_catalog() -> int:
    """Create featured league rows. Existing rows keep admin edits and provider ids."""

    created = 0
    for entry in FEATURED:
        _, was_created = FootballLeague.objects.get_or_create(
            catalog_key=entry.key,
            defaults={
                "name": entry.name,
                "country": entry.country,
                "country_code": entry.country_code,
                "region": entry.region,
                "kind": entry.kind,
                "featured": True,
                "priority": entry.priority,
                "provider": "api-football",
            },
        )
        created += int(was_created)
    return created


def repair_featured_provider_ids() -> dict:
    """Force catalog known_provider_id onto featured leagues.

    Demo ids (provider=demo) and swapped division ids (e.g. Motsepe under PSL)
    otherwise stick forever because resolve_featured will not overwrite a stored
    id. When the id changes, clear that league's cached matches and tables so
    the next sync cannot keep the wrong competition's results.
    """

    repaired: list[str] = []
    cleared: list[str] = []
    for entry in FEATURED:
        if entry.known_provider_id is None:
            continue
        league = FootballLeague.objects.filter(catalog_key=entry.key).first()
        if league is None:
            continue
        wanted = entry.known_provider_id
        wrong = (
            league.provider != "api-football"
            or league.provider_id is None
            or league.provider_id != wanted
        )
        if not wrong:
            continue
        # Free the id if another featured/admin row is holding it.
        conflict = (
            FootballLeague.objects.filter(provider="api-football", provider_id=wanted)
            .exclude(pk=league.pk)
            .first()
        )
        if conflict is not None:
            if conflict.catalog_key and any(
                item.key == conflict.catalog_key and item.known_provider_id == wanted
                for item in FEATURED
            ):
                # The other row is the rightful owner; leave both for admin.
                logger.warning(
                    "Cannot repair %s to provider id %s; %s already owns it.",
                    entry.key,
                    wanted,
                    conflict.catalog_key,
                )
                continue
            conflict.provider_id = None
            conflict.save(update_fields=["provider_id", "updated_at"])
        previous = league.provider_id
        previous_provider = league.provider
        league.provider = "api-football"
        league.provider_id = wanted
        league.save(update_fields=["provider", "provider_id", "updated_at"])
        repaired.append(entry.key)
        # Drop rows synced under the wrong competition id.
        if previous != wanted or previous_provider != "api-football":
            FootballFixture.objects.filter(league=league).delete()
            StandingRow.objects.filter(league=league).delete()
            TopScorer.objects.filter(league=league).delete()
            LeagueTeam.objects.filter(league=league).delete()
            cleared.append(entry.key)
            logger.info(
                "Repaired %s provider id %s → %s and cleared cached matches.",
                entry.key,
                previous,
                wanted,
            )
    return {"repaired": repaired, "cleared": cleared}


def resolve_featured(provider=None) -> dict:
    """Fill provider ids by asking /leagues.

    Catalog known_provider_id rows are repaired first. An id already stored on
    a league (including one set in admin) is then left alone unless repair fixed
    it. An id already held by another league, or assigned earlier in this run, is
    skipped and the league stays blank.
    """

    # Always repair known ids first (even without a key) so demo / swapped rows
    # cannot keep Motsepe results under Betway Premiership.
    repair_featured_provider_ids()

    provider = provider if provider is not None else _provider()
    if provider is None:
        return {"resolved": [], "unresolved": [], "skipped": "not_configured"}

    missing = []
    for entry in FEATURED:
        league = FootballLeague.objects.filter(catalog_key=entry.key).first()
        if league is None or league.provider_id is None:
            missing.append(entry)
    resolved: list[str] = []
    unresolved: list[str] = []
    claimed = set(
        FootballLeague.objects.filter(
            provider="api-football", provider_id__isnull=False
        ).values_list("provider_id", flat=True)
    )

    by_country: dict[str, list] = {}
    international: list = []
    for entry in missing:
        country = provider_country(entry.country)
        if country:
            by_country.setdefault(country, []).append(entry)
        else:
            international.append(entry)

    for country, entries in by_country.items():
        if remaining(reserve=live_reserve()) < 1:
            unresolved.extend(entry.key for entry in entries)
            continue
        try:
            found = provider.search_leagues(country=country)
        except ProviderError as exc:
            logger.warning("League lookup for %s failed: %s", country, exc)
            unresolved.extend(entry.key for entry in entries)
            continue
        for entry in entries:
            _apply_match(entry, found, resolved, unresolved, claimed)

    for entry in international:
        if remaining(reserve=live_reserve()) < 1:
            unresolved.append(entry.key)
            continue
        try:
            found = provider.search_leagues(search=entry.search)
        except ProviderError as exc:
            logger.warning("League lookup for %s failed: %s", entry.key, exc)
            unresolved.append(entry.key)
            continue
        _apply_match(entry, found, resolved, unresolved, claimed)

    return {"resolved": resolved, "unresolved": unresolved}


def _apply_match(
    entry, found, resolved: list[str], unresolved: list[str], claimed: set[int]
) -> None:
    match = pick_league(found, entry)
    if match is None:
        unresolved.append(entry.key)
        logger.info("No single provider league for %s; leaving it unresolved.", entry.key)
        return
    league, _ = FootballLeague.objects.get_or_create(
        catalog_key=entry.key,
        defaults={"name": entry.name, "featured": True, "priority": entry.priority},
    )
    if league.provider_id is not None:
        claimed.add(league.provider_id)
        resolved.append(entry.key)
        return
    if match.provider_id in claimed:
        logger.warning(
            "Provider id %s for %s is already assigned to another league; leaving it blank for admin.",
            match.provider_id,
            entry.key,
        )
        unresolved.append(entry.key)
        return
    if not _store_league_identity(league, match, provider_name="api-football"):
        unresolved.append(entry.key)
        return
    claimed.add(match.provider_id)
    resolved.append(entry.key)


def _provider_id_taken(provider_id: int, league: FootballLeague, *, provider_name: str) -> bool:
    if not provider_id:
        return False
    return (
        FootballLeague.objects.filter(provider=provider_name, provider_id=provider_id)
        .exclude(pk=league.pk)
        .exists()
    )


def _store_league_identity(
    league: FootballLeague, payload: LeaguePayload, *, provider_name: str
) -> bool:
    """Store the provider id, logo and seasons. Return False when the id is left blank.

    An id that was already set (for example by hand in admin) is not replaced.
    An id held by another league is not written, so the unique constraint cannot
    abort the seed.
    """

    if league.provider_id not in (None, payload.provider_id):
        logger.info("Keeping provider id %s on %s.", league.provider_id, league.catalog_key)
        return False
    assigning = league.provider_id is None
    if assigning and _provider_id_taken(payload.provider_id, league, provider_name=provider_name):
        logger.warning(
            "Provider id %s is already used; leaving %s blank for admin.",
            payload.provider_id,
            league.catalog_key or payload.name,
        )
        return False
    # Keep the curated name. The provider id, logo and seasons are what we did not know.
    league.provider = provider_name
    if assigning:
        league.provider_id = payload.provider_id
    if payload.logo_url:
        league.logo_url = payload.logo_url
    if payload.country and not league.country:
        league.country = payload.country
    if payload.country_code:
        league.country_code = payload.country_code
    current = next((season for season in payload.seasons if season.current), None)
    if current is None and payload.seasons:
        current = max(payload.seasons, key=lambda season: season.year)
    if current is not None:
        league.current_season = current.year
    try:
        with transaction.atomic():
            league.save()
    except IntegrityError:
        logger.warning(
            "Provider id %s collided while saving %s; leaving it blank for admin.",
            payload.provider_id,
            league.catalog_key or payload.name,
        )
        if league.pk:
            league.refresh_from_db()
        else:
            league.provider_id = None
        return False
    for season in payload.seasons:
        FootballSeason.objects.update_or_create(
            league=league,
            year=season.year,
            defaults={"start": season.start, "end": season.end, "is_current": season.current},
        )
    return True


def upsert_team(
    payload: TeamPayload, *, provider_name: str = "api-football"
) -> FootballTeam | None:
    if not payload.provider_id:
        return None
    team, _ = FootballTeam.objects.update_or_create(
        provider=provider_name,
        provider_id=payload.provider_id,
        defaults={
            "name": payload.name or f"Team {payload.provider_id}",
            "code": payload.code or "",
            "country": payload.country or "",
            "logo_url": payload.logo_url or "",
            "venue": payload.venue or "",
            "last_synced_at": timezone.now(),
        },
    )
    return team


def upsert_league_payload(
    payload: LeaguePayload, *, provider_name: str = "api-football"
) -> FootballLeague:
    """Cache a league a user searched for. Featured rows keep their catalog name."""

    league = FootballLeague.objects.filter(
        provider=provider_name, provider_id=payload.provider_id
    ).first()
    if league is None:
        for entry in FEATURED:
            if (
                pick_league([payload], entry)
                and pick_league([payload], entry).provider_id == payload.provider_id
            ):
                league = FootballLeague.objects.filter(catalog_key=entry.key).first()
                if league and league.provider_id in (None, payload.provider_id):
                    break
                league = None
    if league is None:
        league = FootballLeague(
            catalog_key=f"provider-{payload.provider_id}",
            name=payload.name,
            region=region_for_country(payload.country),
            kind=payload.kind,
            featured=False,
            priority=200,
        )
    if not _store_league_identity(league, payload, provider_name=provider_name):
        owner = FootballLeague.objects.filter(
            provider=provider_name, provider_id=payload.provider_id
        ).first()
        return owner or league
    if not league.featured:
        league.name = payload.name or league.name
        league.region = region_for_country(payload.country or league.country)
        league.kind = payload.kind or league.kind
        league.save(update_fields=["name", "region", "kind", "updated_at"])
    return league


def sync_teams(league: FootballLeague, provider=None) -> int:
    provider = provider if provider is not None else _provider()
    if provider is None or not league.provider_id or not league.current_season:
        return 0
    if _skip_plan_block("teams", league, league.current_season):
        return 0
    if remaining(reserve=live_reserve()) < 1:
        return 0
    try:
        payloads = provider.teams(league.provider_id, league.current_season)
    except ProviderPlanRestricted as exc:
        _remember_plan_block("teams", league.provider_id, league.current_season, str(exc))
        logger.warning("Team list is not on this plan for %s: %s", league.name, exc)
        return 0
    except ProviderError as exc:
        logger.warning("Team sync failed for %s: %s", league.name, exc)
        return 0
    count = 0
    for payload in payloads:
        team = upsert_team(payload, provider_name=league.provider or "api-football")
        if team is None:
            continue
        LeagueTeam.objects.get_or_create(
            league=league, team=team, season_year=league.current_season
        )
        count += 1
    league.last_synced_at = timezone.now()
    league.save(update_fields=["last_synced_at", "updated_at"])
    return count


def sync_catalog(provider=None) -> dict:
    """Weekly job: resolve ids, then refresh teams for featured leagues."""

    ensure_catalog()
    provider = provider if provider is not None else _provider()
    resolved = (
        resolve_featured(provider)
        if provider
        else {"resolved": [], "unresolved": [], "skipped": "not_configured"}
    )
    teams = 0
    if provider is not None:
        for league in FootballLeague.objects.filter(featured=True, provider_id__isnull=False):
            if remaining(reserve=live_reserve()) < 1:
                break
            teams += sync_teams(league, provider)
    _mark_ran(
        "catalog",
        {
            "teams": teams,
            **{key: resolved.get(key) for key in ("resolved", "unresolved", "skipped")},
        },
    )
    return {"teams": teams, **resolved}


def upsert_fixture(
    payload: FixturePayload, *, provider_name: str = "api-football", notify: bool = False
) -> FootballFixture | None:
    if not payload.provider_id or payload.kickoff is None:
        return None
    league = FootballLeague.objects.filter(
        provider=provider_name, provider_id=payload.league_provider_id
    ).first()
    if league is None:
        return None
    home = upsert_team(payload.home, provider_name=provider_name)
    away = upsert_team(payload.away, provider_name=provider_name)
    if home is None or away is None:
        return None
    season_year = payload.season_year or league.current_season or payload.kickoff.year
    with transaction.atomic():
        existing = (
            FootballFixture.objects.select_for_update()
            .filter(provider=provider_name, provider_id=payload.provider_id)
            .first()
        )
        before = None
        if existing is not None:
            before = {
                "status": existing.status,
                "home_score": existing.home_score,
                "away_score": existing.away_score,
            }
        fixture, _ = FootballFixture.objects.update_or_create(
            provider=provider_name,
            provider_id=payload.provider_id,
            defaults={
                "league": league,
                "season_year": season_year,
                "home_team": home,
                "away_team": away,
                "kickoff": payload.kickoff,
                "status": payload.status or "NS",
                "status_label": payload.status_label or "",
                "elapsed": payload.elapsed,
                "home_score": payload.home_score,
                "away_score": payload.away_score,
                "venue": payload.venue or "",
                "round_name": payload.round_name or "",
                "last_synced_at": timezone.now(),
            },
        )
        if payload.events is not None:
            fixture.events.all().delete()
            FixtureEvent.objects.bulk_create(
                [
                    FixtureEvent(
                        fixture=fixture,
                        provider_index=event.index,
                        minute=event.minute,
                        extra=event.extra,
                        kind=event.kind,
                        detail=event.detail,
                        team=_team_by_provider(provider_name, event.team_provider_id),
                        player_name=event.player_name,
                        assist_name=event.assist_name,
                    )
                    for event in payload.events
                ]
            )
            fixture.events_synced_at = timezone.now()
            fixture.save(update_fields=["events_synced_at", "updated_at"])
        if payload.lineups is not None:
            fixture.lineups.all().delete()
            for lineup in payload.lineups:
                side = _team_by_provider(provider_name, lineup.team_provider_id)
                if side is None:
                    continue
                FixtureLineup.objects.create(
                    fixture=fixture,
                    team=side,
                    formation=lineup.formation,
                    coach=lineup.coach,
                    starters=[
                        {"name": player.name, "number": player.number, "position": player.position}
                        for player in lineup.starters
                    ],
                    substitutes=[
                        {"name": player.name, "number": player.number, "position": player.position}
                        for player in lineup.substitutes
                    ],
                )
    if league.current_season is None and season_year:
        league.current_season = season_year
        league.save(update_fields=["current_season", "updated_at"])
    LeagueTeam.objects.get_or_create(league=league, team=home, season_year=season_year)
    LeagueTeam.objects.get_or_create(league=league, team=away, season_year=season_year)
    if notify:
        _notify_changes(fixture, before)
    return fixture


def _team_by_provider(provider_name: str, provider_id: int | None) -> FootballTeam | None:
    if not provider_id:
        return None
    return FootballTeam.objects.filter(provider=provider_name, provider_id=provider_id).first()


def sync_fixtures_by_dates(days: list, provider=None) -> int:
    """A few date calls cover every featured league that plays, instead of one call each."""

    provider = provider if provider is not None else _provider()
    if provider is None:
        return 0
    known = set(
        FootballLeague.objects.filter(provider_id__isnull=False).values_list(
            "provider_id", flat=True
        )
    )
    stored = 0
    for day in days:
        if remaining(reserve=live_reserve()) < 1:
            break
        try:
            payloads = provider.fixtures_by_date(day.isoformat())
        except ProviderError as exc:
            logger.warning("Fixture date sync failed for %s: %s", day, exc)
            continue
        for payload in payloads:
            if payload.league_provider_id not in known:
                continue
            # Notify as soon as kick-off / goals / FT appear in the date sweep.
            if upsert_fixture(payload, notify=True):
                stored += 1
    now = timezone.now()
    FootballLeague.objects.filter(provider_id__in=known, featured=True).update(last_synced_at=now)
    return stored


def replace_standings(league: FootballLeague, rows: list[StandingPayload], season: int) -> int:
    """Replace the table only after a successful fetch. The caller keeps the old rows on error."""

    provider_name = league.provider or "api-football"
    built: list[StandingRow] = []
    for row in rows:
        team = upsert_team(row.team, provider_name=provider_name)
        if team is None:
            continue
        LeagueTeam.objects.get_or_create(league=league, team=team, season_year=season)
        built.append(
            StandingRow(
                league=league,
                season_year=season,
                team=team,
                group_name=row.group_name or "",
                rank=row.rank,
                points=row.points,
                played=row.played,
                won=row.won,
                drawn=row.drawn,
                lost=row.lost,
                goals_for=row.goals_for,
                goals_against=row.goals_against,
                goal_diff=row.goal_diff,
                form=row.form or "",
            )
        )
    with transaction.atomic():
        StandingRow.objects.filter(league=league, season_year=season).delete()
        StandingRow.objects.bulk_create(built)
    return len(built)


def _standings_season_candidates(league: FootballLeague) -> list[int]:
    """Current season first, then seasons already stored for this league."""

    years: list[int] = []
    if league.current_season:
        years.append(league.current_season)
    for season in FootballSeason.objects.filter(league=league).order_by("-year"):
        if season.year not in years:
            years.append(season.year)
    return years


def _free_plan_season_fallback(years: list[int]) -> list[int]:
    """Older seasons free API-Football plans still allow when 'current' is blocked."""

    extra = [year for year in (2024, 2023, 2022) if year not in years]
    return years + extra


def sync_standings(league: FootballLeague, provider=None) -> int:
    provider = provider if provider is not None else _provider()
    if provider is None or not league.provider_id:
        return 0
    if remaining(reserve=live_reserve()) < 1:
        return 0
    last_error: Exception | None = None
    seasons = _standings_season_candidates(league)
    if not seasons:
        seasons = [timezone.localdate().year]
    expanded = False
    index = 0
    while index < len(seasons):
        season = seasons[index]
        index += 1
        if _skip_plan_block("standings", league, season):
            continue
        if remaining(reserve=live_reserve()) < 1:
            break
        try:
            rows = provider.standings(league.provider_id, season)
        except ProviderPlanRestricted as exc:
            _remember_plan_block("standings", league.provider_id, season, str(exc))
            logger.warning("Standings are not on this plan for %s %s: %s", league.name, season, exc)
            last_error = exc
            if not expanded:
                seasons = _free_plan_season_fallback(seasons)
                expanded = True
            continue
        except ProviderError as exc:
            logger.warning("Standings sync failed for %s %s: %s", league.name, season, exc)
            last_error = exc
            return -1
        count = replace_standings(league, rows, season)
        league.last_synced_at = timezone.now()
        # Keep provider "current", but remember a season we can actually serve.
        if not league.current_season:
            league.current_season = season
            league.save(update_fields=["last_synced_at", "current_season", "updated_at"])
        else:
            league.save(update_fields=["last_synced_at", "updated_at"])
        if season != league.current_season:
            logger.info(
                "Stored %s standings for season %s (provider current is %s).",
                league.name,
                season,
                league.current_season,
            )
        return count
    if last_error is not None:
        return -1
    return 0


def sync_scorers(league: FootballLeague, provider=None) -> int:
    provider = provider if provider is not None else _provider()
    season = league.current_season
    if provider is None or not league.provider_id or not season:
        return 0
    if _skip_plan_block("scorers", league, season):
        return 0
    if remaining(reserve=live_reserve()) < 1:
        return 0
    try:
        rows = provider.top_scorers(league.provider_id, season)
    except ProviderPlanRestricted as exc:
        _remember_plan_block("scorers", league.provider_id, season, str(exc))
        logger.warning("Top scorers are not on this plan for %s: %s", league.name, exc)
        return -1
    except ProviderError as exc:
        logger.warning("Scorer sync failed for %s: %s", league.name, exc)
        return -1
    return _replace_scorers(league, rows, season)


def _replace_scorers(league: FootballLeague, rows: list[ScorerPayload], season: int) -> int:
    provider_name = league.provider or "api-football"
    built = []
    for row in rows:
        team = upsert_team(row.team, provider_name=provider_name) if row.team else None
        built.append(
            TopScorer(
                league=league,
                season_year=season,
                team=team,
                provider_player_id=row.provider_player_id,
                player_name=row.player_name,
                rank=row.rank,
                goals=row.goals,
                assists=row.assists,
                appearances=row.appearances,
                position=row.position,
            )
        )
    with transaction.atomic():
        TopScorer.objects.filter(league=league, season_year=season).delete()
        TopScorer.objects.bulk_create(built)
    return len(built)


def sync_squad(team: FootballTeam, provider=None) -> int:
    provider = provider if provider is not None else _provider()
    if provider is None or team.provider != "api-football":
        return 0
    fresh = team.last_synced_at and timezone.now() - team.last_synced_at < cache_ttl()
    if fresh and team.squad.exists():
        return team.squad.count()
    if remaining(reserve=live_reserve()) < 1:
        return team.squad.count()
    try:
        rows = provider.squad(team.provider_id)
    except ProviderError as exc:
        logger.warning("Squad sync failed for %s: %s", team.name, exc)
        return -1
    return _replace_squad(team, rows)


def _replace_squad(team: FootballTeam, rows: list[SquadPayload]) -> int:
    built = [
        SquadPlayer(
            team=team,
            provider_player_id=row.provider_player_id,
            name=row.name,
            number=row.number,
            position=row.position,
            age=row.age,
        )
        for row in rows
        if row.name
    ]
    with transaction.atomic():
        team.squad.all().delete()
        SquadPlayer.objects.bulk_create(built)
        team.last_synced_at = timezone.now()
        team.save(update_fields=["last_synced_at", "updated_at"])
    return len(built)


def sync_featured_fixtures(provider=None) -> dict:
    """A few times a day: scores for recent dates, then standings while budget remains."""

    ensure_catalog()
    provider = provider if provider is not None else _provider()
    if provider is None:
        return {"skipped": "not_configured", "fixtures": 0, "standings": 0}
    if FootballLeague.objects.filter(featured=True, provider_id__isnull=True).exists():
        resolve_featured(provider)
    today = timezone.localdate()
    days = [today + timedelta(days=offset) for offset in (-1, 0, 1, 2)]
    fixtures = sync_fixtures_by_dates(days, provider)
    standings = 0
    for league in FootballLeague.objects.filter(featured=True, provider_id__isnull=False).order_by(
        "priority"
    ):
        if remaining(reserve=live_reserve()) < 1:
            break
        stale = league.last_synced_at is None or timezone.now() - league.last_synced_at > timedelta(
            hours=12
        )
        played_recently = league.fixtures.filter(
            status__in=FINISHED,
            kickoff__gte=timezone.now() - timedelta(days=2),
        ).exists()
        if not stale and not played_recently and league.standings.exists():
            continue
        result = sync_standings(league, provider)
        if result > 0:
            standings += 1
        if remaining(reserve=live_reserve()) < 1:
            break
        sync_scorers(league, provider)
    summary = {"fixtures": fixtures, "standings": standings}
    _mark_ran("fixtures", summary)
    return summary


def matches_worth_polling():
    """Featured or followed matches that could still change."""

    now = timezone.now()
    followed_teams = TeamFollow.objects.values("team_id")
    followed_leagues = FootballLeague.objects.filter(follows__isnull=False).values("id")
    window = FootballFixture.objects.filter(
        kickoff__gte=now - timedelta(hours=3),
        kickoff__lte=now + timedelta(minutes=15),
        status__in=ACTIVE,
    )
    tracked = (
        Q(league__featured=True)
        | Q(league_id__in=followed_leagues)
        | Q(home_team_id__in=followed_teams)
        | Q(away_team_id__in=followed_teams)
    )
    live = FootballFixture.objects.filter(status__in=IN_PLAY).filter(tracked)
    return (window.filter(tracked) | live).distinct()


def _matchday_window_open() -> bool:
    """True when a featured/followed fixture is near kick-off (worth a live scan)."""

    now = timezone.now()
    followed_teams = TeamFollow.objects.values("team_id")
    followed_leagues = FootballLeague.objects.filter(follows__isnull=False).values("id")
    tracked = (
        Q(league__featured=True)
        | Q(league_id__in=followed_leagues)
        | Q(home_team_id__in=followed_teams)
        | Q(away_team_id__in=followed_teams)
    )
    return FootballFixture.objects.filter(
        tracked,
        kickoff__gte=now - timedelta(hours=3),
        kickoff__lte=now + timedelta(minutes=30),
    ).exists()


def sync_live(provider=None) -> dict:
    """Refresh in-play matches as soon as the poll interval and budget allow.

    Prefer updating fixtures we already track. When budget remains, also pull
    `/fixtures?live=all` so newly kicked-off featured/followed matches enter the
    Updates feed without waiting for the next date sweep.
    """

    provider = provider if provider is not None else _provider()
    if provider is None:
        return {"skipped": "not_configured", "updated": 0}
    candidates = list(matches_worth_polling())
    state = ProviderSyncState.objects.filter(key="live").first()
    interval = int(getattr(settings, "LIVE_POLL_SECONDS", 300))
    if (
        state
        and state.ran_at
        and timezone.now() - state.ran_at < timedelta(seconds=max(15, interval))
    ):
        return {"skipped": "poll_interval", "updated": 0}
    if remaining() < 1:
        return {"skipped": "budget", "updated": 0}

    known = set(
        FootballLeague.objects.filter(provider_id__isnull=False).values_list(
            "provider_id", flat=True
        )
    )
    payloads: list = []
    used_live_endpoint = False
    provider_ids = [
        fixture.provider_id for fixture in candidates if fixture.provider == "api-football"
    ][:20]

    try:
        if provider_ids:
            payloads.extend(provider.fixtures_by_ids(provider_ids))
        # Discover newly live matches for leagues we store. Skip on quiet days so
        # the free-plan budget is not spent every minute on an empty live scan.
        scan_live = remaining(reserve=live_reserve()) >= 1 and hasattr(provider, "fixtures_live")
        if scan_live and (provider_ids or _matchday_window_open()):
            live_rows = provider.fixtures_live("all")
            used_live_endpoint = True
            seen = {row.provider_id for row in payloads}
            for row in live_rows:
                if row.league_provider_id not in known:
                    continue
                if row.provider_id in seen:
                    continue
                payloads.append(row)
                seen.add(row.provider_id)
        elif not provider_ids:
            return {"skipped": "nothing_in_play", "updated": 0}
    except ProviderError as exc:
        logger.warning("Live sync failed: %s", exc)
        # Wait out the poll interval instead of retrying a failing call every cron tick.
        _mark_ran("live", {"updated": 0, "error": True})
        return {"skipped": "provider_error", "updated": 0, "notice": str(exc)}

    if not payloads and not candidates:
        _mark_ran("live", {"updated": 0, "live_scan": used_live_endpoint})
        return {"skipped": "nothing_in_play", "updated": 0}

    updated = 0
    for payload in payloads:
        if upsert_fixture(payload, notify=True):
            updated += 1
    _mark_ran("live", {"updated": updated, "live_scan": used_live_endpoint})
    return {"updated": updated}


def refresh_league_if_stale(league: FootballLeague, provider=None) -> dict:
    """On-demand fill for a league page. Fresh cache, a missing key, or a low budget skips the call."""

    if (
        league.last_synced_at
        and timezone.now() - league.last_synced_at < cache_ttl()
        and league.fixtures.exists()
    ):
        return {"refreshed": False, "stale": False, "notice": ""}
    provider = provider if provider is not None else _provider()
    if provider is None or league.provider != "api-football" or not league.provider_id:
        has_rows = league.fixtures.exists() or league.standings.exists()
        return {
            "refreshed": False,
            "stale": not has_rows,
            "notice": "",
        }
    if remaining(reserve=live_reserve()) < 4:
        return {
            "refreshed": False,
            "stale": True,
            "notice": _saved_notice(league),
        }
    season = league.current_season or timezone.localdate().year
    try:
        if not league.memberships.exists():
            sync_teams(league, provider)
        # Prefer a full season pull. Free plans reject `next` / `last` and some
        # current seasons — fall through to standings with older seasons.
        try:
            for payload in provider.fixtures_for_league(league.provider_id, season):
                upsert_fixture(payload, notify=True)
        except ProviderPlanRestricted as exc:
            logger.info("Season fixtures not on plan for %s %s: %s", league.name, season, exc)
            for fallback in _standings_season_candidates(league):
                if fallback == season:
                    continue
                try:
                    for payload in provider.fixtures_for_league(league.provider_id, fallback):
                        upsert_fixture(payload, notify=True)
                    break
                except ProviderPlanRestricted:
                    continue
                except ProviderError as inner:
                    logger.warning("Fixture refresh failed for %s: %s", league.name, inner)
                    break
        sync_standings(league, provider)
        sync_scorers(league, provider)
    except ProviderError as exc:
        logger.warning("On-demand refresh failed for %s: %s", league.name, exc)
        return {"refreshed": False, "stale": True, "notice": _saved_notice(league)}
    league.last_synced_at = timezone.now()
    league.current_season = league.current_season or season
    league.save(update_fields=["last_synced_at", "current_season", "updated_at"])
    notice = ""
    table_season = (
        league.standings.order_by("-season_year").values_list("season_year", flat=True).first()
    )
    if (
        table_season
        and league.current_season
        and table_season != league.current_season
    ):
        notice = (
            f"Table shows the {table_season} season — the current season is not on this "
            "API plan yet."
        )
    return {"refreshed": True, "stale": False, "notice": notice}


def refresh_fixture_if_stale(fixture: FootballFixture, provider=None) -> dict:
    if fixture.provider != "api-football":
        return {"refreshed": False, "notice": ""}
    fresh = fixture.events_synced_at and timezone.now() - fixture.events_synced_at < timedelta(
        minutes=10
    )
    if fresh or fixture.status in UPCOMING:
        return {"refreshed": False, "notice": ""}
    provider = provider if provider is not None else _provider()
    if provider is None or remaining(reserve=live_reserve()) < 1:
        return {"refreshed": False, "notice": _saved_notice(fixture.league)}
    try:
        payloads = provider.fixtures_by_ids([fixture.provider_id])
    except ProviderError as exc:
        logger.warning("Fixture refresh failed: %s", exc)
        return {"refreshed": False, "notice": _saved_notice(fixture.league)}
    for payload in payloads:
        upsert_fixture(payload, notify=False)
    return {"refreshed": True, "notice": ""}


def search_remote(query: str, provider=None) -> None:
    """Cache leagues and clubs matching a search. Failures stay on the local results."""

    provider = provider if provider is not None else _provider()
    if provider is None or len(query.strip()) < 3 or remaining(reserve=live_reserve()) < 2:
        return
    try:
        for payload in provider.search_leagues(search=query.strip())[:8]:
            upsert_league_payload(payload)
    except ProviderError as exc:
        logger.info("Remote league search skipped: %s", exc)
        return
    if remaining(reserve=live_reserve()) < 1:
        return
    try:
        for payload in provider.search_teams(query.strip())[:8]:
            upsert_team(payload)
    except ProviderError as exc:
        logger.info("Remote team search skipped: %s", exc)


def _saved_notice(league: FootballLeague) -> str:
    if league.last_synced_at:
        stamp = timezone.localtime(league.last_synced_at).strftime("%d %b %H:%M")
        return f"Showing saved data. Last updated {stamp}."
    return "Showing saved data."


def _plan_key(endpoint: str, provider_id: int, season: int) -> str:
    return f"plan:{endpoint}:{provider_id}:{season}"[:40]


def _plan_blocked(endpoint: str, provider_id: int, season: int) -> bool:
    state = ProviderSyncState.objects.filter(key=_plan_key(endpoint, provider_id, season)).first()
    if state is None or state.ran_at is None:
        return False
    return timezone.now() - state.ran_at < _PLAN_BLOCK


def _skip_plan_block(endpoint: str, league: FootballLeague, season: int) -> bool:
    if not _plan_blocked(endpoint, league.provider_id, season):
        return False
    logger.info(
        "Skipping %s for %s %s; this plan refused it within the last 24 hours.",
        endpoint,
        league.name,
        season,
    )
    return True


def _remember_plan_block(endpoint: str, provider_id: int, season: int, message: str) -> None:
    ProviderSyncState.objects.update_or_create(
        key=_plan_key(endpoint, provider_id, season),
        defaults={
            "ran_at": timezone.now(),
            "detail": {
                "endpoint": endpoint,
                "season": season,
                "reason": (message or "")[:300],
            },
        },
    )


def _mark_ran(key: str, detail: dict) -> None:
    ProviderSyncState.objects.update_or_create(
        key=key,
        defaults={"ran_at": timezone.now(), "detail": detail},
    )


def _notify_followers(fixture: FootballFixture):
    from django.contrib.auth import get_user_model

    User = get_user_model()
    return User.objects.filter(
        Q(football_team_follows__team=fixture.home_team)
        | Q(football_team_follows__team=fixture.away_team)
        | Q(football_league_follows__league=fixture.league)
    ).distinct()


def _notify_changes(fixture: FootballFixture, before: dict | None) -> None:
    from apps.notifications.services import notify_users

    users = _notify_followers(fixture)
    if not users:
        return
    data = {
        "match_id": str(fixture.id),
        "league_id": str(fixture.league_id),
        "path": f"/tabs/football/matches/{fixture.id}",
    }
    title_match = f"{fixture.home_team.name} vs {fixture.away_team.name}"
    score = _scoreline(fixture)

    # First time we store a near-term fixture: surface it on the Updates feed alerts.
    if before is None:
        if fixture.status in IN_PLAY:
            notify_users(
                users,
                kind="football.kickoff",
                title=f"Live: {title_match}",
                body=score if fixture.home_score is not None else fixture.league.name,
                category="score_updates",
                data=data,
            )
        elif fixture.status in FINISHED:
            notify_users(
                users,
                kind="football.fulltime",
                title=f"Full time: {title_match}",
                body=score,
                category="score_updates",
                data=data,
            )
        elif fixture.status in UPCOMING and fixture.kickoff:
            horizon = timezone.now() + timedelta(hours=48)
            if fixture.kickoff <= horizon:
                notify_users(
                    users,
                    kind="football.upcoming",
                    title=f"Upcoming: {title_match}",
                    body=fixture.league.name,
                    category="score_updates",
                    data=data,
                )
        return

    old_status = before["status"]
    if old_status in UPCOMING and fixture.status in IN_PLAY:
        notify_users(
            users,
            kind="football.kickoff",
            title=f"Kick-off: {title_match}",
            body=fixture.league.name,
            category="score_updates",
            data=data,
        )
    old_total = (before["home_score"] or 0) + (before["away_score"] or 0)
    new_total = (fixture.home_score or 0) + (fixture.away_score or 0)
    if fixture.home_score is not None and new_total > old_total:
        scorer = _latest_scorer(fixture)
        body = f"{score}" + (f" — {scorer}" if scorer else "")
        notify_users(
            users,
            kind="football.goal",
            title=f"Goal: {title_match}",
            body=body,
            category="score_updates",
            data=data,
        )
    if old_status not in FINISHED and fixture.status in FINISHED:
        notify_users(
            users,
            kind="football.fulltime",
            title=f"Full time: {title_match}",
            body=score,
            category="score_updates",
            data=data,
        )


def _scoreline(fixture: FootballFixture) -> str:
    home = "-" if fixture.home_score is None else str(fixture.home_score)
    away = "-" if fixture.away_score is None else str(fixture.away_score)
    return f"{fixture.home_team.name} {home}-{away} {fixture.away_team.name}"


def _latest_scorer(fixture: FootballFixture) -> str:
    event = fixture.events.filter(kind=FixtureEvent.Kind.GOAL).order_by("-provider_index").first()
    if event is None or not event.player_name:
        return ""
    minute = f"{event.minute}'" if event.minute is not None else ""
    return f"{event.player_name} {minute}".strip()


def configured() -> bool:
    return bool((getattr(settings, "API_FOOTBALL_KEY", "") or "").strip())
