"""Organiser funnel. One named event per step, readable in one query.

The five-step path is signup, draft, entrants, fixtures, then the first score.
`five_step_funnel()` counts those steps with a single grouped query.
"""

from __future__ import annotations

import re
from datetime import timedelta

from django.db import IntegrityError, transaction
from django.db.models import Count
from django.utils import timezone

from .models import FunnelEvent

STARTED = "competition_create_started"
DRAFT = "competition_draft_created"
ENTRANTS = "entrants_added"
FIXTURES = "fixtures_generated"
OPENED = "competition_opened"
FIRST_SCORE = "first_score_entered"
INVITE_SENT = "invite_sent"
INVITE_ACCEPTED = "invite_accepted"
SHARE_TABLE = "share_table"
OFFLINE_SYNC = "scoring_offline_sync"

STEPS = (
    STARTED,
    DRAFT,
    ENTRANTS,
    FIXTURES,
    OPENED,
    FIRST_SCORE,
    INVITE_SENT,
    INVITE_ACCEPTED,
    SHARE_TABLE,
    OFFLINE_SYNC,
)

# signup → draft → entrants → fixtures → first score
FIVE_STEPS = (STARTED, DRAFT, ENTRANTS, FIXTURES, FIRST_SCORE)

# Reaching the step once is the drop-off signal. Later repeats stay one row.
ONCE = frozenset({DRAFT, ENTRANTS, FIXTURES, OPENED, FIRST_SCORE})

# The browser can only report what the server never sees.
CLIENT_STEPS = frozenset({STARTED, SHARE_TABLE, OFFLINE_SYNC})

TOKEN = re.compile(r"^[a-z0-9_]{1,40}$")


def clean_token(value: str, *, required: bool = False) -> str:
    text = str(value or "").strip().lower()[:40]
    if not text:
        if required:
            raise ValueError("required")
        return ""
    if TOKEN.fullmatch(text) is None:
        raise ValueError("token")
    return text


def record_funnel(
    name: str,
    *,
    competition=None,
    sport: str = "",
    entry_point: str = "",
    channel: str = "",
    actor=None,
) -> FunnelEvent | None:
    """Append one step. Milestone steps are stored once per competition."""

    if name not in STEPS:
        raise ValueError(name)
    competition_id = getattr(competition, "id", None)
    sport = (sport or getattr(competition, "sport", "") or "")[:80]
    entry_point = (entry_point or "")[:40]
    channel = (channel or "")[:40]
    actor_id = getattr(actor, "id", None) if getattr(actor, "is_authenticated", True) else None
    try:
        with transaction.atomic():
            if competition_id and name in ONCE:
                if FunnelEvent.objects.filter(competition_id=competition_id, name=name).exists():
                    return None
            previous = None
            if competition_id:
                previous = (
                    FunnelEvent.objects.filter(competition_id=competition_id)
                    .order_by("-occurred_at", "-created_at")
                    .first()
                )
            if previous is not None:
                if not entry_point:
                    entry_point = previous.entry_point
                if not sport:
                    sport = previous.sport
            now = timezone.now()
            elapsed = None
            if previous is not None:
                elapsed = max(0, int((now - previous.occurred_at).total_seconds() * 1000))
            return FunnelEvent.objects.create(
                name=name,
                competition_id=competition_id,
                sport=sport,
                entry_point=entry_point,
                channel=channel,
                occurred_at=now,
                elapsed_ms=elapsed,
                actor_id=actor_id,
            )
    except IntegrityError:
        return None


def record_started(actor, entry_point: str, sport: str = "") -> FunnelEvent | None:
    event = record_funnel(STARTED, entry_point=entry_point, sport=sport, actor=actor)
    if event is not None and event.competition_id is None:
        _attach_late_start(event, actor)
    return event


def _attach_late_start(event: FunnelEvent, actor) -> None:
    """A draft that landed before this signup event still belongs to the same path."""

    if actor is None or not getattr(actor, "is_authenticated", False):
        return
    cutoff = event.occurred_at - timedelta(minutes=10)
    draft = (
        FunnelEvent.objects.filter(name=DRAFT, actor=actor, occurred_at__gte=cutoff)
        .order_by("-occurred_at")
        .first()
    )
    if draft is None or draft.competition_id is None:
        return
    if FunnelEvent.objects.filter(name=STARTED, competition_id=draft.competition_id).exists():
        return
    event.competition_id = draft.competition_id
    event.sport = draft.sport or event.sport
    event.entry_point = event.entry_point or draft.entry_point
    event.occurred_at = draft.occurred_at - timedelta(milliseconds=1)
    event.elapsed_ms = None
    event.save(
        update_fields=[
            "competition_id",
            "sport",
            "entry_point",
            "occurred_at",
            "elapsed_ms",
            "updated_at",
        ]
    )


def record_draft(competition, actor, entry_point: str = "") -> None:
    point = (entry_point or "")[:40]
    if getattr(actor, "is_authenticated", False):
        started = (
            FunnelEvent.objects.filter(
                name=STARTED, actor=actor, competition_id__isnull=True
            )
            .order_by("-occurred_at")
            .first()
        )
        if started is not None:
            started.competition_id = competition.id
            started.sport = (getattr(competition, "sport", "") or started.sport or "")[:80]
            if point and not started.entry_point:
                started.entry_point = point
            started.save(update_fields=["competition_id", "sport", "entry_point", "updated_at"])
            point = started.entry_point or point
    record_funnel(DRAFT, competition=competition, entry_point=point, actor=actor)
    if getattr(competition, "status", "") == "active":
        record_funnel(OPENED, competition=competition, entry_point=point, actor=actor)


def record_entrants(competition, actor=None) -> None:
    record_funnel(ENTRANTS, competition=competition, actor=actor)


def record_fixtures(competition, actor=None) -> None:
    record_funnel(FIXTURES, competition=competition, actor=actor)


def record_opened(competition, actor=None) -> None:
    record_funnel(OPENED, competition=competition, actor=actor)


def record_first_score(competition, actor=None) -> None:
    record_funnel(FIRST_SCORE, competition=competition, actor=actor)


def record_invite_sent(competition, actor=None) -> None:
    record_funnel(INVITE_SENT, competition=competition, actor=actor)


def record_invite_accepted(competition, actor=None) -> None:
    record_funnel(INVITE_ACCEPTED, competition=competition, actor=actor)


def five_step_funnel(competition_id=None) -> list[dict]:
    """Count signup → draft → entrants → fixtures → first score in one query."""

    rows = FunnelEvent.objects.filter(name__in=FIVE_STEPS)
    if competition_id is not None:
        rows = rows.filter(competition_id=competition_id)
    counted = {
        row["name"]: row
        for row in rows.values("name").annotate(
            events=Count("id"),
            competitions=Count("competition_id", distinct=True),
        )
    }
    return [
        {
            "step": index,
            "name": name,
            "events": counted.get(name, {}).get("events", 0),
            "competitions": counted.get(name, {}).get("competitions", 0),
        }
        for index, name in enumerate(FIVE_STEPS, start=1)
    ]
