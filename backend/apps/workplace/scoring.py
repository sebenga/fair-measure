"""Compute points from criterion rules and keep totals auditable."""

from __future__ import annotations

from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.db.models import Sum
from django.utils import timezone

from .models import (
    BadgeAward,
    Criterion,
    MilestoneAward,
    PointsEntry,
    ReviewStatus,
    ScoringType,
)

ZERO = Decimal("0")
CENT = Decimal("0.01")


def money(value) -> Decimal:
    return Decimal(str(value or 0)).quantize(CENT, rounding=ROUND_HALF_UP)


def points_for_criterion(
    criterion: Criterion,
    *,
    quantity: Decimal = Decimal("1"),
    rating_value: Decimal | None = None,
    band_score: Decimal | None = None,
) -> Decimal:
    """Resolve points for one entry from the criterion's scoring type."""

    scoring = criterion.scoring_type
    base = money(criterion.points)

    if scoring == ScoringType.OCCURRENCE:
        return money(base * quantity)

    if scoring == ScoringType.UNIT:
        return money(base * quantity)

    if scoring == ScoringType.ONE_OFF:
        return base

    if scoring == ScoringType.STREAK:
        return base

    if scoring == ScoringType.RATING:
        rating = rating_value if rating_value is not None else quantity
        mapping = criterion.rating_map or {
            "1": 1,
            "2": 3,
            "3": 6,
            "4": 10,
            "5": 15,
        }
        key = str(int(Decimal(str(rating))))
        return money(mapping.get(key, mapping.get(int(key), 0)))

    if scoring == ScoringType.BANDS:
        score = band_score if band_score is not None else quantity
        score = Decimal(str(score))
        for band in criterion.bands or []:
            low = Decimal(str(band.get("min", 0)))
            high = Decimal(str(band.get("max", 0)))
            if low <= score <= high:
                return money(band.get("points", 0))
        return ZERO

    return money(base * quantity)


def period_window(period: str, when=None):
    """Return (start, end) datetime for a limit period."""

    now = when or timezone.now()
    if timezone.is_naive(now):
        now = timezone.make_aware(now)
    day = now.date()
    period = (period or "").lower()
    midnight = datetime.min.time()
    if period == "day":
        start = timezone.make_aware(datetime.combine(day, midnight))
        return start, start + timedelta(days=1)
    if period == "week":
        start_day = day - timedelta(days=day.weekday())
        start = timezone.make_aware(datetime.combine(start_day, midnight))
        return start, start + timedelta(days=7)
    if period == "month":
        start = timezone.make_aware(datetime.combine(day.replace(day=1), midnight))
        if day.month == 12:
            end = start.replace(year=day.year + 1, month=1)
        else:
            end = start.replace(month=day.month + 1)
        return start, end
    if period == "quarter":
        q = (day.month - 1) // 3
        start_month = q * 3 + 1
        start = timezone.make_aware(
            datetime.combine(day.replace(month=start_month, day=1), midnight)
        )
        end_month = start_month + 3
        if end_month > 12:
            end = start.replace(year=day.year + 1, month=end_month - 12)
        else:
            end = start.replace(month=end_month)
        return start, end
    return None, None


def quantity_used_in_period(
    *,
    criterion: Criterion,
    participant_id,
    giver_id=None,
    when=None,
) -> Decimal:
    if not criterion.period_limit or not criterion.period:
        return ZERO
    start, end = period_window(criterion.period, when)
    if start is None:
        return ZERO
    rows = PointsEntry.objects.filter(
        criterion=criterion,
        status=ReviewStatus.APPROVED,
        created_at__gte=start,
        created_at__lt=end,
    )
    if criterion.limit_scope == "giver" and giver_id:
        rows = rows.filter(logged_by_id=giver_id)
    else:
        rows = rows.filter(participant_id=participant_id)
    total = rows.aggregate(total=Sum("quantity"))["total"]
    return money(total or 0)


def approved_total(challenge, participant) -> Decimal:
    total = (
        PointsEntry.objects.filter(
            challenge=challenge,
            participant=participant,
            status=ReviewStatus.APPROVED,
        ).aggregate(total=Sum("points"))["total"]
        or 0
    )
    return money(total)


def category_totals(challenge, participant) -> list[dict]:
    rows = (
        PointsEntry.objects.filter(
            challenge=challenge,
            participant=participant,
            status=ReviewStatus.APPROVED,
        )
        .values("criterion__category__key", "criterion__category__name", "criterion__category__icon")
        .annotate(total=Sum("points"))
        .order_by("criterion__category__name")
    )
    return [
        {
            "key": row["criterion__category__key"],
            "name": row["criterion__category__name"],
            "icon": row["criterion__category__icon"] or "",
            "points": money(row["total"]),
        }
        for row in rows
    ]


def unlock_milestones(challenge, participant) -> list:
    total = approved_total(challenge, participant)
    unlocked = []
    for milestone in challenge.milestones.filter(is_active=True).order_by("points"):
        if total < milestone.points:
            continue
        award, created = MilestoneAward.objects.get_or_create(
            challenge=challenge,
            milestone=milestone,
            participant=participant,
            defaults={"points_at_award": total},
        )
        if created:
            unlocked.append(award)
    return unlocked


def unlock_badges(challenge, participant) -> list:
    """Award category badges from approved entry counts / quantities."""

    from django.db.models import Count

    unlocked = []
    metrics = {
        "early_hours": money(
            PointsEntry.objects.filter(
                challenge=challenge,
                participant=participant,
                status=ReviewStatus.APPROVED,
                criterion__key="early-arrival",
            ).aggregate(total=Sum("quantity"))["total"]
            or 0
        ),
        "on_time_tasks": money(
            PointsEntry.objects.filter(
                challenge=challenge,
                participant=participant,
                status=ReviewStatus.APPROVED,
                criterion__key="on-time-delivery",
            ).aggregate(total=Count("id"))["total"]
            or 0
        ),
        "shoutouts_received": money(
            PointsEntry.objects.filter(
                challenge=challenge,
                participant=participant,
                status=ReviewStatus.APPROVED,
                criterion__key="shoutout",
            ).aggregate(total=Count("id"))["total"]
            or 0
        ),
        "knowledge_shares": money(
            PointsEntry.objects.filter(
                challenge=challenge,
                participant=participant,
                status=ReviewStatus.APPROVED,
                criterion__key="knowledge-share",
            ).aggregate(total=Count("id"))["total"]
            or 0
        ),
        "client_wins": money(
            PointsEntry.objects.filter(
                challenge=challenge,
                participant=participant,
                status=ReviewStatus.APPROVED,
                criterion__key__in=["client-compliment", "first-time-fix"],
            ).aggregate(total=Count("id"))["total"]
            or 0
        ),
        "values_ubuntu": money(
            PointsEntry.objects.filter(
                challenge=challenge,
                participant=participant,
                status=ReviewStatus.APPROVED,
                criterion__key="values-ubuntu",
            ).aggregate(total=Count("id"))["total"]
            or 0
        ),
        "on_time_streak_days": ZERO,  # filled by services when streaks are tracked
    }
    for badge in challenge.badges.all():
        current = metrics.get(badge.metric, ZERO)
        if current < money(badge.value):
            continue
        award, created = BadgeAward.objects.get_or_create(
            challenge=challenge,
            badge=badge,
            participant=participant,
            defaults={"value_at_award": current},
        )
        if created:
            unlocked.append(award)
    return unlocked
