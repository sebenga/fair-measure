from collections import defaultdict

from django.db import migrations
from django.db.models import Count, Q


def bench_extra_starters(apps, schema_editor):
    """Move players named as starters beyond the competition's limit onto the bench."""

    from apps.fixtures.matchday import team_sheet_config

    Competition = apps.get_model("competitions", "Competition")
    FixtureLineup = apps.get_model("fixtures", "FixtureLineup")
    LineupEntry = apps.get_model("fixtures", "LineupEntry")
    played_models = [
        apps.get_model("fixtures", name)
        for name in ("ScoreEvent", "PlayerAppearance", "PlayerMatchRating")
    ]

    competition_ids = FixtureLineup.objects.values("fixture__competition_id").distinct()
    for competition in Competition.objects.filter(id__in=competition_ids):
        config = team_sheet_config(competition) or {}
        try:
            limit = int(config.get("starters") or 0)
        except (TypeError, ValueError):
            continue
        if limit <= 0:
            continue
        lineups = list(
            FixtureLineup.objects.filter(fixture__competition=competition)
            .annotate(n=Count("entries", filter=Q(entries__role="starter")))
            .filter(n__gt=limit)
        )
        if not lineups:
            continue

        fixture_ids = {lineup.fixture_id for lineup in lineups}
        played = set()
        for model in played_models:
            played.update(
                model.objects.filter(fixture_id__in=fixture_ids, player_id__isnull=False)
                .values_list("fixture_id", "player_id")
                .distinct()
            )

        starters = defaultdict(list)
        for entry in LineupEntry.objects.filter(
            lineup_id__in=[lineup.id for lineup in lineups], role="starter"
        ).order_by("order", "created_at"):
            starters[entry.lineup_id].append(entry)

        changed = []
        for lineup in lineups:
            rows = starters[lineup.id]
            starting, extra = rows[:limit], rows[limit:]

            def active(entry, fixture_id=lineup.fixture_id):
                return (fixture_id, entry.player_id) in played

            if not config.get("number_layout"):
                idle = [
                    index
                    for index, entry in enumerate(starting)
                    if index > 0
                    and entry.player_id != lineup.captain_id
                    and not active(entry)
                ]
                for offset, entry in enumerate(extra):
                    if not idle:
                        break
                    if not (active(entry) or entry.player_id == lineup.captain_id):
                        continue
                    index = idle.pop()
                    out = starting[index]
                    entry.slot, out.slot = out.slot, entry.slot
                    entry.position, out.position = out.position, entry.position
                    entry.order, out.order = out.order, entry.order
                    starting[index], extra[offset] = entry, out
                    changed.append(entry)
            for entry in extra:
                entry.role = "bench"
                entry.slot = None
                changed.append(entry)
        LineupEntry.objects.bulk_update(
            changed, ["role", "slot", "position", "order"], batch_size=500
        )


class Migration(migrations.Migration):
    dependencies = [
        ("fixtures", "0018_team_sheet"),
    ]

    operations = [
        migrations.RunPython(bench_extra_starters, migrations.RunPython.noop),
    ]
