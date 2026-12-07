"""Weekly: resolve any missing league ids, then refresh teams for featured leagues.

See seed_football_leagues for the Coolify schedule.
"""

from django.core.management.base import BaseCommand

from apps.leagues.management.commands._help import COOLIFY
from apps.leagues.sync import sync_catalog


class Command(BaseCommand):
    help = "Weekly sync of featured leagues and their teams. " + COOLIFY

    def handle(self, *args, **options):
        result = sync_catalog()
        if result.get("skipped") == "not_configured":
            self.stdout.write(self.style.WARNING("API_FOOTBALL_KEY is not set. Nothing was requested."))
            return
        self.stdout.write(self.style.SUCCESS(f"Teams updated: {result.get('teams', 0)}"))
        unresolved = result.get("unresolved") or []
        if unresolved:
            self.stdout.write(f"Still unresolved: {', '.join(unresolved)}")
