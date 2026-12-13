from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("competitions", "0026_scoring_category_measure_group"),
    ]

    operations = [
        migrations.AddField(
            model_name="scoringcategory",
            name="max_points_per_award",
            field=models.DecimalField(
                blank=True,
                decimal_places=2,
                help_text="Optional ceiling on points from one award of this criterion.",
                max_digits=10,
                null=True,
            ),
        ),
    ]
