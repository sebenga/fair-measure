"""Sample PSL data for local screens and tests. Does not call a provider.

    python manage.py seed_football_demo

Scores, scorers and line-ups are fictional. Club and league names are the real
competitions the feature is about, so the screens look like the product.
Clear provider ids in admin before seed_football_leagues resolves real ones:
this command stamps provider=\"demo\" so it cannot be mistaken for a live feed.
"""

from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.leagues.models import (
    FixtureEvent,
    FixtureLineup,
    FootballFixture,
    FootballLeague,
    FootballTeam,
    LeagueTeam,
    SquadPlayer,
    StandingRow,
    TopScorer,
)
from apps.leagues.sync import ensure_catalog

PROVIDER = "demo"


class Command(BaseCommand):
    help = "Load a local Betway Premiership snapshot without calling API-Football."

    def handle(self, *args, **options):
        ensure_catalog()
        if FootballFixture.objects.filter(provider=PROVIDER).exists():
            self.stdout.write("Demo football data is already loaded.")
            return
        now = timezone.now()
        season = now.year
        teams = _teams()
        psl = _touch("psl", 910001, season)
        _touch("nedbank", 910003, season)
        caf = _touch("caf-cl", 910020, season)
        epl = _touch("epl", 910050, season)
        _touch("worldcup", 910061, season)

        for team in teams.values():
            LeagueTeam.objects.get_or_create(league=psl, team=team, season_year=season)

        _table(
            psl,
            season,
            [
                ("sundowns", 1, 18, 14, 3, 1, 38, 10, 28, 45, "WWWDW"),
                ("pirates", 2, 18, 11, 4, 3, 28, 14, 14, 37, "WDLWW"),
                ("stellenbosch", 3, 18, 9, 5, 4, 22, 16, 6, 32, "DWWLD"),
                ("sekhukhune", 4, 18, 8, 6, 4, 20, 15, 5, 30, "WDWLW"),
                ("chiefs", 5, 18, 7, 6, 5, 19, 18, 1, 27, "LDWDL"),
                ("supersport", 6, 18, 6, 6, 6, 18, 19, -1, 24, "DLWDW"),
                ("galaxy", 7, 18, 5, 5, 8, 16, 22, -6, 20, "LWDLD"),
                ("city", 8, 18, 4, 4, 10, 14, 26, -12, 16, "LLDWL"),
            ],
        )
        live = _fixture(
            930001,
            psl,
            season,
            teams["sundowns"],
            teams["pirates"],
            now - timedelta(minutes=70),
            "2H",
            "Second Half",
            67,
            1,
            1,
            "Loftus Versfeld",
            "Regular Season - 19",
        )
        _events(
            live,
            [
                (0, 12, "goal", "Normal Goal", teams["sundowns"], "L. Maseko", "S. Khumalo"),
                (1, 44, "goal", "Normal Goal", teams["pirates"], "K. Dlamini", "M. Naidoo"),
                (2, 51, "card", "Yellow Card", teams["pirates"], "J. Petersen", ""),
            ],
        )
        _lineup(live, teams["sundowns"], "4-3-3", "T. Mokoena", _xi("Maseko", "Ndlovu", "Khumalo"))
        _lineup(live, teams["pirates"], "4-2-3-1", "A. Dube", _xi("Dlamini", "Naidoo", "Petersen"))
        _fixture(
            930002,
            psl,
            season,
            teams["chiefs"],
            teams["stellenbosch"],
            now + timedelta(days=1, hours=2),
            "NS",
            "Not Started",
            None,
            None,
            None,
            "FNB Stadium",
            "Regular Season - 20",
        )
        _fixture(
            930003,
            psl,
            season,
            teams["pirates"],
            teams["chiefs"],
            now - timedelta(days=3),
            "FT",
            "Match Finished",
            90,
            2,
            0,
            "Orlando Stadium",
            "Regular Season - 18",
        )
        _fixture(
            930004,
            psl,
            season,
            teams["stellenbosch"],
            teams["pirates"],
            now - timedelta(days=8),
            "FT",
            "Match Finished",
            90,
            1,
            1,
            "Danie Craven Stadium",
            "Regular Season - 17",
        )
        _fixture(
            930005,
            psl,
            season,
            teams["galaxy"],
            teams["pirates"],
            now - timedelta(days=14),
            "FT",
            "Match Finished",
            90,
            0,
            1,
            "Mbombela Stadium",
            "Regular Season - 16",
        )
        _fixture(
            930006,
            psl,
            season,
            teams["pirates"],
            teams["city"],
            now - timedelta(days=21),
            "FT",
            "Match Finished",
            90,
            1,
            0,
            "Orlando Stadium",
            "Regular Season - 15",
        )
        _scorers(
            psl,
            season,
            [
                (1, "L. Maseko", teams["sundowns"], 12, 4),
                (2, "K. Dlamini", teams["pirates"], 9, 3),
                (3, "A. Jacobs", teams["stellenbosch"], 7, 2),
            ],
        )
        for index, (name, number, position) in enumerate(
            [
                ("S. Mahlangu", 1, "Goalkeeper"),
                ("J. Petersen", 2, "Defender"),
                ("T. Nkosi", 4, "Defender"),
                ("M. Naidoo", 8, "Midfielder"),
                ("K. Dlamini", 10, "Attacker"),
                ("L. Burger", 17, "Attacker"),
            ],
            start=1,
        ):
            SquadPlayer.objects.create(
                team=teams["pirates"],
                provider_player_id=8000 + index,
                name=name,
                number=number,
                position=position,
                age=24 + index,
            )

        north = _club(921001, "North Stars", "Egypt")
        atlas = _club(921002, "Atlas FC", "Morocco")
        LeagueTeam.objects.get_or_create(league=caf, team=north, season_year=season)
        LeagueTeam.objects.get_or_create(league=caf, team=atlas, season_year=season)
        _fixture(
            930020,
            caf,
            season,
            north,
            atlas,
            now + timedelta(days=2),
            "NS",
            "Not Started",
            None,
            None,
            None,
            "Cairo International Stadium",
            "Group Stage - 1",
        )
        arsenal = _club(921010, "Arsenal", "England")
        liverpool = _club(921011, "Liverpool", "England")
        for club in (arsenal, liverpool):
            LeagueTeam.objects.get_or_create(league=epl, team=club, season_year=season)
        _table(
            epl,
            season,
            [
                ("arsenal", 1, 16, 11, 4, 1, 36, 14, 22, 37, "WWWDW"),
                ("liverpool", 2, 16, 11, 3, 2, 34, 16, 18, 36, "WDWWW"),
            ],
            lookup={"arsenal": arsenal, "liverpool": liverpool},
        )
        _fixture(
            930050,
            epl,
            season,
            arsenal,
            liverpool,
            now - timedelta(days=2),
            "FT",
            "Match Finished",
            90,
            2,
            1,
            "Emirates Stadium",
            "Regular Season - 16",
        )
        self.stdout.write(self.style.SUCCESS("Demo Betway Premiership snapshot loaded."))


def _touch(key: str, provider_id: int, season: int) -> FootballLeague:
    league = FootballLeague.objects.get(catalog_key=key)
    league.provider = PROVIDER
    league.provider_id = provider_id
    league.current_season = season
    league.featured = True
    league.last_synced_at = timezone.now()
    league.save()
    return league


def _club(provider_id: int, name: str, country: str, venue: str = "") -> FootballTeam:
    team, _ = FootballTeam.objects.get_or_create(
        provider=PROVIDER,
        provider_id=provider_id,
        defaults={"name": name, "country": country, "venue": venue, "last_synced_at": timezone.now()},
    )
    return team


def _teams() -> dict[str, FootballTeam]:
    rows = [
        ("sundowns", 920001, "Mamelodi Sundowns", "Loftus Versfeld"),
        ("pirates", 920002, "Orlando Pirates", "Orlando Stadium"),
        ("stellenbosch", 920003, "Stellenbosch FC", "Danie Craven Stadium"),
        ("sekhukhune", 920004, "Sekhukhune United", "Peter Mokaba Stadium"),
        ("chiefs", 920005, "Kaizer Chiefs", "FNB Stadium"),
        ("supersport", 920006, "SuperSport United", "Lucas Moripe Stadium"),
        ("galaxy", 920007, "TS Galaxy", "Mbombela Stadium"),
        ("city", 920008, "Cape Town City", "Cape Town Stadium"),
    ]
    return {key: _club(provider_id, name, "South Africa", venue) for key, provider_id, name, venue in rows}


def _table(league, season, rows, lookup=None):
    clubs = lookup or _teams()
    for key, rank, played, won, drawn, lost, goals_for, goals_against, goal_diff, points, form in rows:
        StandingRow.objects.create(
            league=league,
            season_year=season,
            team=clubs[key],
            rank=rank,
            played=played,
            won=won,
            drawn=drawn,
            lost=lost,
            goals_for=goals_for,
            goals_against=goals_against,
            goal_diff=goal_diff,
            points=points,
            form=form,
        )


def _fixture(
    provider_id,
    league,
    season,
    home,
    away,
    kickoff,
    status,
    label,
    elapsed,
    home_score,
    away_score,
    venue,
    round_name,
) -> FootballFixture:
    return FootballFixture.objects.create(
        provider=PROVIDER,
        provider_id=provider_id,
        league=league,
        season_year=season,
        home_team=home,
        away_team=away,
        kickoff=kickoff,
        status=status,
        status_label=label,
        elapsed=elapsed,
        home_score=home_score,
        away_score=away_score,
        venue=venue,
        round_name=round_name,
        last_synced_at=timezone.now(),
        events_synced_at=timezone.now(),
    )


def _events(fixture, rows) -> None:
    for index, minute, kind, detail, team, player, assist in rows:
        FixtureEvent.objects.create(
            fixture=fixture,
            provider_index=index,
            minute=minute,
            kind=kind,
            detail=detail,
            team=team,
            player_name=player,
            assist_name=assist,
        )


def _lineup(fixture, team, formation, coach, players) -> None:
    FixtureLineup.objects.create(
        fixture=fixture,
        team=team,
        formation=formation,
        coach=coach,
        starters=[{"name": name, "number": number, "position": position} for name, number, position in players],
        substitutes=[],
    )


def _xi(one: str, two: str, three: str):
    names = [
        ("S. Mahlangu", 1, "G"),
        ("T. Nkosi", 2, "D"),
        ("B. Molefe", 4, "D"),
        ("R. van Wyk", 5, "D"),
        ("P. Botha", 3, "D"),
        (two, 6, "M"),
        ("A. Sithole", 8, "M"),
        (three, 10, "M"),
        ("L. Burger", 7, "F"),
        (one, 9, "F"),
        ("K. Adams", 11, "F"),
    ]
    return names


def _scorers(league, season, rows) -> None:
    for rank, name, team, goals, assists in rows:
        TopScorer.objects.create(
            league=league,
            season_year=season,
            team=team,
            provider_player_id=7000 + rank,
            player_name=name,
            rank=rank,
            goals=goals,
            assists=assists,
            appearances=18,
            position="Attacker",
        )
