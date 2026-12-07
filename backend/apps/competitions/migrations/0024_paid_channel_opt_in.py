from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("competitions", "0023_invite_links"),
    ]

    operations = [
        migrations.AddField(
            model_name="competition",
            name="whatsapp_updates",
            field=models.BooleanField(
                default=False,
                help_text=(
                    "Off unless the organiser turns it on. A weekly digest to the organiser, "
                    "never a WhatsApp for every goal."
                ),
            ),
        ),
        migrations.AddField(
            model_name="competition",
            name="sms_updates",
            field=models.BooleanField(
                default=False,
                help_text=(
                    "Off unless the organiser turns it on. A weekly digest to the organiser, "
                    "never an SMS for every goal."
                ),
            ),
        ),
        migrations.AddField(
            model_name="competition",
            name="paid_message_daily_limit",
            field=models.PositiveIntegerField(
                blank=True,
                null=True,
                help_text=(
                    "When set, this replaces the platform daily cap for WhatsApp and SMS. "
                    "Empty keeps the platform cap."
                ),
            ),
        ),
    ]
