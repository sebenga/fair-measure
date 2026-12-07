import pytest
from django.test import override_settings

from apps.competitions.models import Competition, Membership
from apps.core.jobs import dispatch_notification
from apps.core.permissions import Role
from apps.notifications.channels import send_paid_messages, send_weekly_digests
from apps.notifications.models import Notification, PaidMessage

pytestmark = pytest.mark.django_db


def test_a_new_competition_sends_no_paid_messages(api):
    created = api.post(
        "/api/v1/competitions",
        {"name": "Quiet league", "preset": "soccer", "status": "draft"},
        format="json",
    )
    assert created.status_code == 201, created.data
    detail = api.get(f"/api/v1/competitions/{created.data['id']}").data
    policy = detail["message_policy"]
    assert policy["whatsapp"] is False
    assert policy["sms"] is False
    assert policy["platform_daily_cap"] == 20
    assert policy["whatsapp_utility_cents"] == 12
    assert policy["whatsapp_marketing_cents"] == 62
    assert policy["digest"] == "weekly"
    assert policy["digest_recipient"] == "organiser"
    assert PaidMessage.objects.count() == 0

    competition = Competition.objects.get(pk=created.data["id"])
    Membership.objects.get_or_create(
        competition=competition, user=competition.owner, defaults={"role": Role.MEMBER}
    )
    dispatch_notification(
        "fixture-reminder",
        {"competition_id": str(competition.id), "body": "Kickoff soon"},
    )
    assert Notification.objects.filter(competition=competition).exists()
    assert PaidMessage.objects.count() == 0
    assert send_paid_messages(
        competition, "whatsapp", [competition.owner], kind="blast", title="Goal", body="1-0"
    ) == 0


def test_paid_sends_stop_at_the_daily_cap_until_the_organiser_raises_it(user):
    competition = Competition.objects.create(
        name="Capped", owner=user, whatsapp_updates=True, sms_updates=False
    )
    with override_settings(PAID_CHANNEL_DAILY_CAP=3):
        sent = send_paid_messages(
            competition,
            "whatsapp",
            [user, user, user, user, user],
            kind="blast",
            title="Goal",
            body="Another goal",
        )
        assert sent == 3
        assert send_paid_messages(
            competition, "whatsapp", [user], kind="blast", title="Goal", body="Again"
        ) == 0
        assert PaidMessage.objects.filter(competition=competition).count() == 3

        competition.paid_message_daily_limit = 4
        competition.save(update_fields=["paid_message_daily_limit"])
        assert send_paid_messages(
            competition, "whatsapp", [user, user], kind="blast", title="Goal", body="Raised"
        ) == 1
        assert PaidMessage.objects.filter(competition=competition).count() == 4


def test_weekly_digest_is_one_message_to_the_organiser(user, monkeypatch):
    competition = Competition.objects.create(
        name="Digest", owner=user, whatsapp_updates=True, sms_updates=True
    )
    monkeypatch.setattr(
        "apps.notifications.channels.weekly_digest_body",
        lambda competition, now: "This week in Digest: 3 score events.",
    )
    first = send_weekly_digests()
    second = send_weekly_digests()
    assert first["sent"] == 2
    assert second["sent"] == 0
    assert PaidMessage.objects.filter(competition=competition, kind="weekly_digest").count() == 2
    assert set(PaidMessage.objects.values_list("channel", flat=True)) == {"whatsapp", "sms"}
    assert set(PaidMessage.objects.values_list("recipient_id", flat=True)) == {user.id}


def test_an_empty_week_does_not_spend_a_paid_message(user):
    Competition.objects.create(name="Quiet week", owner=user, whatsapp_updates=True)
    assert send_weekly_digests()["sent"] == 0
    assert PaidMessage.objects.count() == 0


def test_the_organiser_can_turn_whatsapp_on(api):
    created = api.post(
        "/api/v1/competitions",
        {"name": "Opt in", "preset": "soccer", "status": "draft"},
        format="json",
    )
    assert created.status_code == 201, created.data
    turned_on = api.patch(
        f"/api/v1/competitions/{created.data['id']}",
        {"whatsapp_updates": True},
        format="json",
    )
    assert turned_on.status_code == 200, turned_on.data
    assert turned_on.data["whatsapp_updates"] is True
    assert turned_on.data["message_policy"]["whatsapp"] is True
    assert turned_on.data["sms_updates"] is False
