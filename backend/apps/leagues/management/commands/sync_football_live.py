"""Poll live scores only while a featured or followed match is in play.

Safe to run every minute from Coolify. It makes at most one API-Football
request, waits LIVE_POLL_SECONDS between requests, and will not send one when
API_DAILY_BUDGET is already used. Kick-off, goal and full-time notices go to
people who follow either club, through the existing in-app notification path
(and push, when Firebase is configured).
"""

from django.core.management.base import BaseCommand

from apps.leagues.management.commands._help import COOLIFY
from apps.leagues.sync import sync_live


class Command(BaseCommand):
    help = "Poll live scores for featured and followed matches. " + COOLIFY

    def handle(self, *args, **options):
        result = sync_live()
        skipped = result.get("skipped")
        if skipped:
            self.stdout.write(f"Live sync skipped ({skipped}).")
            return
        self.stdout.write(self.style.SUCCESS(f"Live fixtures updated: {result.get('updated', 0)}"))
