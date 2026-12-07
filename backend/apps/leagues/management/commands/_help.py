"""Shared Coolify notes for the football management commands."""

COOLIFY = """
Coolify → your app → Scheduled Tasks. The command runs in the app container
(working directory /app, the image that already has this code):

  Weekly, Sunday 02:10 UTC — leagues and teams
    python manage.py sync_football_catalog

  A few times a day, for example 06:10, 12:10 and 18:10 UTC — scores and tables
    python manage.py sync_football_fixtures

  Every minute — live scores. The command itself waits LIVE_POLL_SECONDS, does
  nothing when no featured or followed match is in play, and never passes
  API_DAILY_BUDGET (default 90, under the free plan's 100).
    python manage.py sync_football_live

Set API_FOOTBALL_KEY on the service first. Without it these commands exit
quietly and the app shows a coming-soon state until data has been saved.
"""
