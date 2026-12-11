"""Create the featured league list and resolve provider ids when a key is set.

    python manage.py seed_football_leagues

With API_FOOTBALL_KEY set, this asks API-Football /leagues. South African
competitions prefer the provider's own names (Premier Soccer League, 1st
Division, Cup, League Cup, 8 Cup, Diski Challenge). An id already stored, or
already held by another league, is not overwritten. Re-running does not replace
a name you changed in admin. With no key, the rows are saved and the command
tells you to run it again later.
"""

from apps.leagues.management.commands._help import COOLIFY, FootballCommand
from apps.leagues.sync import ensure_catalog, repair_featured_provider_ids, resolve_featured


class Command(FootballCommand):
    help = "Seed featured football leagues and resolve their provider ids."

    def handle(self, *args, **options):
        created = ensure_catalog()
        self.stdout.write(f"Featured leagues ready ({created} new).")
        repaired = repair_featured_provider_ids()
        if repaired.get("repaired"):
            self.stdout.write(
                self.style.WARNING(
                    "Repaired provider ids: "
                    + ", ".join(repaired["repaired"])
                    + (
                        f" (cleared stale matches for {', '.join(repaired['cleared'])})"
                        if repaired.get("cleared")
                        else ""
                    )
                )
            )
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
