import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("core", "0001_company_legal_details"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="FunnelEvent",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid.uuid4, editable=False, primary_key=True, serialize=False
                    ),
                ),
                ("created_at", models.DateTimeField(auto_now_add=True, db_index=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("name", models.CharField(max_length=40)),
                ("competition_id", models.UUIDField(blank=True, null=True)),
                ("sport", models.CharField(blank=True, default="", max_length=80)),
                ("entry_point", models.CharField(blank=True, default="", max_length=40)),
                ("channel", models.CharField(blank=True, default="", max_length=40)),
                ("occurred_at", models.DateTimeField()),
                ("elapsed_ms", models.PositiveBigIntegerField(blank=True, null=True)),
                (
                    "actor",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="funnel_events",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "ordering": ["occurred_at", "created_at"],
            },
        ),
        migrations.AddIndex(
            model_name="funnelevent",
            index=models.Index(fields=["name", "occurred_at"], name="funnel_name_time_idx"),
        ),
        migrations.AddIndex(
            model_name="funnelevent",
            index=models.Index(
                fields=["competition_id", "occurred_at"], name="funnel_comp_time_idx"
            ),
        ),
        migrations.AddConstraint(
            model_name="funnelevent",
            constraint=models.UniqueConstraint(
                condition=models.Q(
                    name__in=[
                        "competition_draft_created",
                        "entrants_added",
                        "fixtures_generated",
                        "competition_opened",
                        "first_score_entered",
                    ]
                ),
                fields=("competition_id", "name"),
                name="uniq_funnel_milestone",
            ),
        ),
    ]
