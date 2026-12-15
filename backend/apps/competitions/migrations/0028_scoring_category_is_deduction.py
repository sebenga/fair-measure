from decimal import Decimal

from django.db import migrations, models


DEDUCTION_CODES = ("unplanned-absence", "policy-breach")


def forwards(apps, schema_editor):
    ScoringCategory = apps.get_model("competitions", "ScoringCategory")
    for row in ScoringCategory.objects.filter(code__in=DEDUCTION_CODES):
        magnitude = abs(Decimal(str(row.points or 1))) or Decimal("1")
        row.is_deduction = True
        row.points = -magnitude
        row.save(update_fields=["is_deduction", "points"])


def backwards(apps, schema_editor):
    ScoringCategory = apps.get_model("competitions", "ScoringCategory")
    for row in ScoringCategory.objects.filter(code__in=DEDUCTION_CODES):
        row.is_deduction = False
        row.points = abs(Decimal(str(row.points or 1))) or Decimal("1")
        row.save(update_fields=["is_deduction", "points"])


class Migration(migrations.Migration):
    dependencies = [
        ("competitions", "0027_scoring_category_max_points_per_award"),
    ]

    operations = [
        migrations.AddField(
            model_name="scoringcategory",
            name="is_deduction",
            field=models.BooleanField(
                default=False,
                help_text="True for deduction measures such as unplanned absence.",
            ),
        ),
        migrations.RunPython(forwards, backwards),
    ]
