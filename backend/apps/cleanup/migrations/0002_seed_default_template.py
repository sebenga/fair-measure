"""Seed the default Clean & Proud Challenge template."""

from django.db import migrations

from apps.cleanup.defaults import DEFAULT_TEMPLATE, TEMPLATE_KEY


def seed(apps, schema_editor):
    template = apps.get_model("cleanup", "ChallengeTemplate")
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
    apps.get_model("cleanup", "ChallengeTemplate").objects.filter(key=TEMPLATE_KEY).delete()


class Migration(migrations.Migration):
    dependencies = [("cleanup", "0001_initial")]

    operations = [migrations.RunPython(seed, unseed)]
