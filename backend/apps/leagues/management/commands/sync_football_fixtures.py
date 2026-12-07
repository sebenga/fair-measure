"""A few times a day: fixtures around today, then standings while budget remains.

One date query covers every league we already know, so this stays inside the
free-plan budget instead of calling each league separately. Standings refresh
when the table is missing, older than 12 hours, or a match in that league
finished in the last two days. A reserve (LEAGUES_LIVE_RESERVE, default 15)
is left for the live poller. If the plan refuses standings or top scorers for
a league and season, that endpoint is skipped for 24 hours.
"""

from apps.leagues.management.commands._help import COOLIFY, FootballCommand
from apps.leagues.sync import sync_featured_fixtures


class Command(FootballCommand):
    help = "Sync fixtures and standings for featured leagues. " + COOLIFY

    def handle(self, *args, **options):
        result = sync_featured_fixtures()
        if result.get("skipped") == "not_configured":
            self.stdout.write(
                self.style.WARNING("API_FOOTBALL_KEY is not set. Served data is unchanged.")
            )
            return
        self.stdout.write(
            self.style.SUCCESS(
                f"Fixtures stored: {result.get('fixtures', 0)}. "
                f"Tables refreshed: {result.get('standings', 0)}."
            )
        )
