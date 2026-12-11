from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("marketing", "0005_pilot_suggestion"),
    ]

    operations = [
        migrations.AddField(
            model_name="enquiry",
            name="kind",
            field=models.CharField(
                choices=[("partnership", "Partnership"), ("contact", "Contact us")],
                db_index=True,
                default="partnership",
                max_length=20,
            ),
        ),
        migrations.AlterField(
            model_name="enquiry",
            name="audience",
            field=models.CharField(
                blank=True,
                choices=[
                    ("corporate", "Corporate"),
                    ("government", "Government"),
                    ("general", "General"),
                ],
                max_length=20,
            ),
        ),
        migrations.AlterField(
            model_name="enquiry",
            name="organisation",
            field=models.CharField(
                blank=True,
                help_text="Organisation for partnerships, or subject line for Contact Us.",
                max_length=200,
            ),
        ),
        migrations.AlterField(
            model_name="enquiry",
            name="phone",
            field=models.CharField(blank=True, max_length=32),
        ),
    ]
