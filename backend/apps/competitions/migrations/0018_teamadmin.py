import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def seed_from_managed_by(apps, schema_editor):
    Participant = apps.get_model("competitions", "Participant")
    TeamAdmin = apps.get_model("competitions", "TeamAdmin")
    rows = []
    for team in Participant.objects.filter(
        kind="team", managed_by_id__isnull=False
    ).only("id", "managed_by_id"):
        rows.append(TeamAdmin(participant_id=team.id, user_id=team.managed_by_id))
    if rows:
        TeamAdmin.objects.bulk_create(rows, ignore_conflicts=True)


class Migration(migrations.Migration):

    dependencies = [
        ("competitions", "0017_open_scoutable_competitions"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="TeamAdmin",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid.uuid4, editable=False, primary_key=True, serialize=False
                    ),
                ),
                ("created_at", models.DateTimeField(auto_now_add=True, db_index=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "participant",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="admins",
                        to="competitions.participant",
                    ),
                ),
                (
                    "user",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="team_admin_roles",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "ordering": ["created_at"],
            },
        ),
        migrations.AddConstraint(
            model_name="teamadmin",
            constraint=models.UniqueConstraint(
                fields=("participant", "user"),
                name="uniq_team_admin_per_participant",
            ),
        ),
        migrations.RunPython(seed_from_managed_by, migrations.RunPython.noop),
    ]
