"""WhatsApp and SMS are paid. They stay off until an organiser opts in.

Automated notices on those channels are one weekly digest to the organiser,
not a message per goal. Anything that sends them has to come through
``send_paid_messages``, which stops at the daily cap.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.competitions.models import Competition

from .models import PaidMessage

logger = logging.getLogger(__name__)

PAID_CHANNELS = {PaidMessage.Channel.WHATSAPP, PaidMessage.Channel.SMS}


def message_policy(competition: Competition) -> dict:
    """What the organiser is shown before they turn a paid channel on."""

    return {
        "whatsapp": competition.whatsapp_updates,
        "sms": competition.sms_updates,
        "daily_limit": competition.paid_message_daily_limit,
        "platform_daily_cap": settings.PAID_CHANNEL_DAILY_CAP,
        "effective_daily_cap": effective_daily_cap(competition),
        "sent_today": sent_today(competition),
        "whatsapp_utility_cents": settings.WHATSAPP_UTILITY_CENTS,
        "whatsapp_marketing_cents": settings.WHATSAPP_MARKETING_CENTS,
        "digest": "weekly",
        "digest_recipient": "organiser",
    }


def effective_daily_cap(competition: Competition) -> int:
    """The platform cap, unless the organiser has saved their own limit."""

    if competition.paid_message_daily_limit is None:
        return settings.PAID_CHANNEL_DAILY_CAP
    return competition.paid_message_daily_limit


def sent_today(competition: Competition, now: datetime | None = None) -> int:
    moment = now or timezone.now()
    start = moment.astimezone(timezone.get_current_timezone()).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    return PaidMessage.objects.filter(competition=competition, sent_at__gte=start).count()


def channel_enabled(competition: Competition, channel: str) -> bool:
    if channel == PaidMessage.Channel.WHATSAPP:
        return competition.whatsapp_updates
    if channel == PaidMessage.Channel.SMS:
        return competition.sms_updates
    return False


def deliver_paid(channel: str, user, title: str, body: str) -> None:
    """Hand one allowed message to a provider. There is no provider wired up."""

    logger.info("Paid %s to %s not handed to a provider: %s", channel, getattr(user, "pk", None), title)


def send_paid_messages(
    competition: Competition,
    channel: str,
    recipients,
    *,
    kind: str,
    title: str,
    body: str = "",
) -> int:
    """Send on WhatsApp or SMS, or send nothing.

    A channel that is off sends zero. A channel that is on still cannot pass
    the daily cap. A saved ``paid_message_daily_limit`` is the only way past
    the platform cap.
    """

    if channel not in PAID_CHANNELS:
        raise ValueError("In-app and web push are not paid channels.")
    if not channel_enabled(competition, channel):
        return 0
    people = [person for person in recipients if person is not None]
    if not people:
        return 0

    with transaction.atomic():
        locked = Competition.objects.select_for_update().get(pk=competition.pk)
        if not channel_enabled(locked, channel):
            return 0
        room = max(0, effective_daily_cap(locked) - sent_today(locked))
        allowed = people[:room]
        rows = [
            PaidMessage(
                competition=locked,
                channel=channel,
                recipient=person,
                kind=kind[:40],
                title=title[:180],
                body=body[:400],
            )
            for person in allowed
        ]
        PaidMessage.objects.bulk_create(rows)
    for person in allowed:
        deliver_paid(channel, person, title, body)
    return len(allowed)


def weekly_digest_body(competition: Competition, now: datetime) -> str:
    """One line for the week. Empty when there is nothing worth paying to send."""

    from apps.fixtures.models import Fixture, ScoreEvent

    since = now - timedelta(days=7)
    events = ScoreEvent.objects.filter(
        fixture__competition=competition, created_at__gte=since
    ).count()
    played = Fixture.objects.filter(
        competition=competition, completed_at__gte=since
    ).count()
    if events == 0 and played == 0:
        return ""
    parts = []
    if played:
        parts.append(f"{played} match" if played == 1 else f"{played} matches")
    if events:
        parts.append(f"{events} score event" if events == 1 else f"{events} score events")
    return (
        f"This week in {competition.name}: {', '.join(parts)}. "
        "Open the league in Fair Measure for the table."
    )[:400]


def send_weekly_digests(now: datetime | None = None) -> dict:
    """One paid digest per opted-in channel, to the organiser, at most weekly."""

    moment = now or timezone.now()
    window = moment - timedelta(days=6)
    sent = 0
    considered = 0
    rows = Competition.objects.alive().filter(
        Q(whatsapp_updates=True) | Q(sms_updates=True)
    ).select_related("owner")
    for competition in rows:
        body = weekly_digest_body(competition, moment)
        if not body or not competition.owner_id or not competition.owner.is_active:
            continue
        considered += 1
        title = f"{competition.name}: this week"[:180]
        for channel in PAID_CHANNELS:
            if not channel_enabled(competition, channel):
                continue
            if PaidMessage.objects.filter(
                competition=competition,
                channel=channel,
                kind="weekly_digest",
                sent_at__gte=window,
            ).exists():
                continue
            sent += send_paid_messages(
                competition,
                channel,
                [competition.owner],
                kind="weekly_digest",
                title=title,
                body=body,
            )
    return {"competitions": considered, "sent": sent}
