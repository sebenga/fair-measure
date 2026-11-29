"""Sport competitions that scouting covers are always open to scouts."""

from django.db import migrations


def open_scoutable(apps, schema_editor):
    from apps.scouting.catalog import sport_for_competition

    Competition = apps.get_model("competitions", "Competition")
    for competition in Competition.objects.filter(open_to_scouts=False).iterator():
        if sport_for_competition(competition.sport or ""):
            Competition.objects.filter(pk=competition.pk).update(open_to_scouts=True)


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("competitions", "0016_vote_quantity_budget"),
    ]

    operations = [
        migrations.RunPython(open_scoutable, noop_reverse),
    ]
