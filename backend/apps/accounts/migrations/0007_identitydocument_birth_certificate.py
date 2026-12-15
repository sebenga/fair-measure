from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0006_user_is_demo"),
    ]

    operations = [
        migrations.AlterField(
            model_name="identitydocument",
            name="kind",
            field=models.CharField(
                choices=[
                    ("passport", "Passport"),
                    ("national_id", "ID document"),
                    ("birth_certificate", "Birth certificate"),
                ],
                max_length=20,
            ),
        ),
    ]
