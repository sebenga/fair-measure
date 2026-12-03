from django.db import migrations

from apps.cleanup.defaults import DEFAULT_TEMPLATE, TEMPLATE_KEY


def publish_measures(apps, schema_editor):
    """Copy the published measure wording onto the template and existing challenges."""

    apps.get_model("cleanup", "ChallengeTemplate").objects.filter(key=TEMPLATE_KEY).update(
        name=DEFAULT_TEMPLATE["name"],
        description=DEFAULT_TEMPLATE["description"],
        config=DEFAULT_TEMPLATE,
    )
    Category = apps.get_model("cleanup", "ScoreCategory")
    for item in DEFAULT_TEMPLATE["categories"]:
        Category.objects.filter(key=item["key"]).update(
            name=item["name"],
            description=item["description"],
        )


class Migration(migrations.Migration):

    dependencies = [
        ("cleanup", "0003_align_team_rules"),
    ]

    operations = [
        migrations.RunPython(publish_measures, migrations.RunPython.noop),
    ]
