"""KPI / points-board feed copy for score-assist awards."""

from __future__ import annotations

from collections import defaultdict
from decimal import Decimal

from apps.social.live import _upsert
from apps.social.models import Post


def _pts_word(amount: Decimal | int | float) -> str:
    value = abs(Decimal(str(amount)))
    return "pt" if value == 1 else "pts"


def _format_pts(amount: Decimal | int | float) -> str:
    value = Decimal(str(amount))
    sign = "−" if value < 0 else ""
    magnitude = value.copy_abs().normalize()
    if magnitude == magnitude.to_integral():
        text = str(int(magnitude))
    else:
        text = format(magnitude, "f").rstrip("0").rstrip(".")
    return f"{sign}{text} {_pts_word(value)}"


def publish_kpi_awards(*, competition, events, note: str = "", author=None) -> list[Post]:
    """Post one feed item per person summarising the criteria just logged."""

    if not events:
        return []

    by_person: dict = defaultdict(list)
    for event in events:
        by_person[event.side.participant_id].append(event)

    posts: list[Post] = []
    for participant_id, rows in by_person.items():
        participant = rows[0].side.participant
        total = sum((event.points for event in rows), Decimal("0"))
        verb = "lost" if total < 0 else "earned"
        bits = []
        for event in rows:
            qty = event.quantity
            qty_text = (
                str(int(qty))
                if qty == qty.to_integral_value()
                else format(qty, "f").rstrip("0").rstrip(".")
            )
            bits.append(f"{event.scoring_category.name} ×{qty_text}")
        body = f"{participant.name} {verb} {_format_pts(total)}: {', '.join(bits)}"
        if note.strip():
            body = f"{body}\n{note.strip()}"
        key = f"kpi:{competition.id}:{rows[0].id}"
        if len(rows) > 1:
            key = f"kpi:{competition.id}:batch:{rows[0].id}"
        post = _upsert(
            competition=competition,
            author=author or rows[0].recorded_by or competition.owner,
            body=body,
            key=key,
            fixture=rows[0].fixture,
            participant=participant,
            created_at=rows[0].created_at,
        )
        if post is not None:
            posts.append(post)
    return posts
