from django.db import migrations

NEW = "Extra-mural activities"
OLD = {"Sport", "Sport and extramurals"}


def _relabel(rows):
    changed = False
    for row in rows if isinstance(rows, list) else []:
        if isinstance(row, dict) and row.get("key") == "sport" and row.get("label") in OLD:
            row["label"] = NEW
            changed = True
    return changed


def relabel(apps, schema_editor):
    Competition = apps.get_model("competitions", "Competition")
    ScoringCategory = apps.get_model("competitions", "ScoringCategory")
    for competition in Competition._base_manager.filter(settings_json__preset="kids").iterator():
        settings = competition.settings_json or {}
        changed = _relabel(settings.get("measure_groups"))
        kids = settings.get("kids")
        if isinstance(kids, dict):
            changed = _relabel(kids.get("categories")) or changed
        if changed:
            competition.settings_json = settings
            competition.save(update_fields=["settings_json"])
        for category in ScoringCategory._base_manager.filter(
            competition=competition, description__startswith="Sport · "
        ):
            category.description = NEW + category.description[len("Sport"):]
            category.save(update_fields=["description"])


class Migration(migrations.Migration):
    dependencies = [("kids", "0003_school_track")]

    operations = [migrations.RunPython(relabel, migrations.RunPython.noop)]
