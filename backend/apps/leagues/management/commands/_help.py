"""Shared Coolify notes for the football management commands."""

from django.core.management.base import BaseCommand

from apps.leagues.throttle import pace

COOLIFY = """
Coolify → your app → Scheduled Tasks. The command runs in the app container
(working directory /app, the image that already has this code):

  Weekly, Sunday 02:10 UTC — leagues and teams
    python manage.py sync_football_catalog

  A few times a day, for example 06:10, 12:10 and 18:10 UTC — scores and tables
    python manage.py sync_football_fixtures

  Every minute — live scores. The command itself waits LIVE_POLL_SECONDS, does
  nothing when no featured or followed match is in play, and never passes
  API_DAILY_BUDGET (default 90, under the free plan's 100) or
  API_PER_MINUTE_LIMIT (default 10). Commands wait for the next minute instead
  of sending a request the free plan would reject.
    python manage.py sync_football_live

Set API_FOOTBALL_KEY on the service first. Without it these commands exit
quietly and the app shows a coming-soon state until data has been saved.
"""


class FootballCommand(BaseCommand):
    """Football commands may sleep until the per-minute API window frees a slot.

    Page views use the same provider and must not sleep. They never enter this
    block, so a full minute skips the call and the screen keeps the saved rows.
    """

    def execute(self, *args, **options):
        with pace("wait"):
            return super().execute(*args, **options)
