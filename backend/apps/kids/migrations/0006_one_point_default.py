from decimal import Decimal

from django.db import migrations

SYSTEM = ("reward-redemption", "exam-score")
OLD_INCOME = {"sprout": 67, "explorer": 90, "trailblazer": 95, "senior": 80}
OLD_REWARDS = {"Pocket money": 20, "Screen time": 25, "Supper choice": 15,
               "Outing": 90, "R50 cash": 100, "New book": 60}


def _old_cost(band, cost):
    if band == "sprout":
        return cost
    return max(5, int(round(cost * OLD_INCOME[band] / OLD_INCOME["sprout"] / 5) * 5))


def one_point(apps, schema_editor):
    from apps.kids.catalogue import band_key, reward_ideas

    MeasureMeta = apps.get_model("kids", "MeasureMeta")
    Competition = apps.get_model("competitions", "Competition")
    ScoringCategory = apps.get_model("competitions", "ScoringCategory")
    Reward = apps.get_model("kids", "Reward")

    untouched = MeasureMeta.objects.filter(parent_edited=False).exclude(category__code__in=SYSTEM)
    ScoringCategory.objects.filter(pk__in=untouched.values("category_id")).update(points=Decimal(1))
    MeasureMeta.objects.filter(
        track="school", category__code__regex=r"^sch-\w{4}-duty$", expected_per_week=Decimal("0.5"),
    ).update(expected_per_week=Decimal(1))

    for competition in Competition._base_manager.filter(settings_json__preset="kids").iterator():
        settings = competition.settings_json or {}
        rows = settings.get("score_types")
        if isinstance(rows, list):
            edited = set(MeasureMeta.objects.filter(
                category__competition_id=competition.pk, parent_edited=True,
            ).values_list("category__code", flat=True))
            for row in rows:
                if isinstance(row, dict) and "value" in row and row.get("key") not in edited:
                    row["value"] = 1
            competition.settings_json = settings
            competition.save(update_fields=["settings_json"])

        kids = settings.get("kids")
        band = band_key(kids.get("band") if isinstance(kids, dict) else None)
        for idea in reward_ideas(band):
            old = OLD_REWARDS.get(idea["name"])
            if old is None:
                continue
            Reward.objects.filter(
                competition_id=competition.pk, name=idea["name"], cost=Decimal(_old_cost(band, old)),
            ).update(cost=Decimal(idea["cost"]))


class Migration(migrations.Migration):
    dependencies = [("kids", "0005_home_measures_daily")]

    operations = [migrations.RunPython(one_point, migrations.RunPython.noop)]
