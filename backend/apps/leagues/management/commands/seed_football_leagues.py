"""Create the featured league list and resolve provider ids when a key is set.

    python manage.py seed_football_leagues

League ids are not hard-coded. With API_FOOTBALL_KEY set, this asks API-Football
/leagues and stores an id only when one result is the clear match. Re-running
does not overwrite an id or a name you changed in admin. With no key, the rows
are saved and the command tells you to run it again later.
"""

from django.core.management.base import BaseCommand

from apps.leagues.management.commands._help import COOLIFY
from apps.leagues.sync import ensure_catalog, resolve_featured


class Command(BaseCommand):
    help = "Seed featured football leagues and resolve their provider ids."

    def handle(self, *args, **options):
        created = ensure_catalog()
        self.stdout.write(f"Featured leagues ready ({created} new).")
        result = resolve_featured()
        if result.get("skipped") == "not_configured":
            self.stdout.write(
                self.style.WARNING(
                    "API_FOOTBALL_KEY is not set, so provider ids were not looked up. "
                    "Set the key and run this command again. The app shows a coming-soon "
                    "state until then, unless you load sample rows with seed_football_demo."
                )
            )
            self.stdout.write(COOLIFY)
            return
        resolved = ", ".join(result.get("resolved") or []) or "none"
        unresolved = ", ".join(result.get("unresolved") or []) or "none"
        self.stdout.write(self.style.SUCCESS(f"Resolved: {resolved}"))
        self.stdout.write(f"Unresolved (set the id in admin if you know it): {unresolved}")
        self.stdout.write(COOLIFY)
