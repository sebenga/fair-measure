from django.db import migrations, models


def mark_existing_demo_users(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    User.objects.filter(email__iendswith="@fairmeasure.demo").update(is_demo=True)


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0005_user_cover_url"),
    ]

    operations = [
        migrations.AddField(
            model_name="user",
            name="is_demo",
            field=models.BooleanField(
                db_index=True,
                default=False,
                help_text="True for throwaway demo profiles; hidden from real competitions and pickers.",
            ),
        ),
        migrations.RunPython(mark_existing_demo_users, migrations.RunPython.noop),
    ]
