from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [
        ("fixtures", "0016_backfill_scoreevent_player_user"),
        ("media_assets", "0001_initial"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name="scoreevent",
            name="review_status",
            field=models.CharField(
                choices=[
                    ("approved", "Approved"),
                    ("pending", "Pending"),
                    ("rejected", "Rejected"),
                ],
                db_index=True,
                default="approved",
                help_text="Pending KPI entries do not count on the table until approved.",
                max_length=12,
            ),
        ),
        migrations.AddField(
            model_name="scoreevent",
            name="evidence_url",
            field=models.URLField(blank=True),
        ),
        migrations.AddField(
            model_name="scoreevent",
            name="evidence_media",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="+",
                to="media_assets.mediaasset",
            ),
        ),
        migrations.AddField(
            model_name="scoreevent",
            name="reviewed_by",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="reviewed_score_events",
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AddField(
            model_name="scoreevent",
            name="reviewed_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="scoreevent",
            name="review_note",
            field=models.CharField(blank=True, max_length=240),
        ),
    ]
