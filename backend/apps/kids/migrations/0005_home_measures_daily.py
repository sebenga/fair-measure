from django.db import migrations

WEEKLY = {"daily": 5, "school_days": 4, "weekends": 2, "term_time": 1, "weekly": 1, "each": 2, "once": 0}
LABELS = {"school days", "weekends", "term time", "weekly", "each time", "once"}


def _expected(frequency, per_day):
    times = WEEKLY.get(frequency, 0)
    if frequency in ("daily", "school_days", "weekends"):
        times *= max(1, int(per_day or 1))
    return times


def _describe(text):
    head, sep, tail = (text or "").rpartition(" · ")
    return f"{head} · daily" if sep and tail in LABELS else text


def make_daily(apps, schema_editor):
    MeasureMeta = apps.get_model("kids", "MeasureMeta")
    Competition = apps.get_model("competitions", "Competition")
    for meta in MeasureMeta.objects.filter(track="home").select_related("category").iterator():
        if meta.expected_per_week is None:
            meta.expected_per_week = _expected(meta.frequency, meta.max_per_day)
        meta.frequency = "daily"
        meta.max_per_day = 1
        meta.cooldown_minutes = 0
        meta.max_per_week = None
        meta.max_per_month = None
        meta.save(update_fields=["expected_per_week", "frequency", "max_per_day",
                                 "cooldown_minutes", "max_per_week", "max_per_month"])
        category = meta.category
        described = _describe(category.description)
        if described != category.description:
            category.description = described
            category.save(update_fields=["description"])

    for competition in Competition._base_manager.filter(settings_json__preset="kids").iterator():
        settings = competition.settings_json or {}
        rows = settings.get("score_types")
        if not isinstance(rows, list):
            continue
        for row in rows:
            if isinstance(row, dict) and row.get("frequency") in WEEKLY:
                row.setdefault("expected_per_week", _expected(row["frequency"], row.get("max_per_day")))
                row["frequency"] = "daily"
                row["max_per_day"] = 1
                if row.get("description"):
                    row["description"] = _describe(row["description"])
        competition.settings_json = settings
        competition.save(update_fields=["settings_json"])


class Migration(migrations.Migration):
    dependencies = [("kids", "0004_extra_mural_label")]

    operations = [migrations.RunPython(make_daily, migrations.RunPython.noop)]
