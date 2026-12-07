"""Seed the default Workplace KPI Challenge template."""

from django.db import migrations

from apps.workplace.defaults import DEFAULT_TEMPLATE, TEMPLATE_KEY


def seed(apps, schema_editor):
    template = apps.get_model("workplace", "ChallengeTemplate")
    template.objects.update_or_create(
        key=TEMPLATE_KEY,
        defaults={
            "name": DEFAULT_TEMPLATE["name"],
            "description": DEFAULT_TEMPLATE["description"],
            "config": DEFAULT_TEMPLATE,
            "is_default": True,
        },
    )


def unseed(apps, schema_editor):
    apps.get_model("workplace", "ChallengeTemplate").objects.filter(key=TEMPLATE_KEY).delete()


class Migration(migrations.Migration):
    dependencies = [("workplace", "0001_initial")]

    operations = [migrations.RunPython(seed, unseed)]
