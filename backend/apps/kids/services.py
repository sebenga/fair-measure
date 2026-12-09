"""Kids business logic: bootstrap, ticks, approvals, rewards, levels, reports."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from django.db import transaction
from django.utils import timezone
from django.utils.text import slugify
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.competitions.models import Competition, Participant, ScoringCategory
from apps.core.permissions import Role, has_at_least, role_in
from apps.fixtures.models import ScoreEvent
from apps.fixtures.services import award_criterion
from apps.standings.models import StandingRow

from .models import (
    BadgeDef,
    BadgeEarn,
    ChildProfile,
    ExamBand,
    MeasureMeta,
    Redemption,
    Reward,
    TaskTick,
    WeeklySnapshot,
)
from .pin import hash_pin, issue_child_token, verify_pin

ZERO = Decimal("0")

# Bookkeeping categories the engine needs but a child never ticks.
REDEMPTION_CODE = "reward-redemption"
EXAM_CODE = "exam-score"
SYSTEM_CODES = (REDEMPTION_CODE, EXAM_CODE)

# The growth wheel always shows these slices, in this order, so it keeps its shape.
WHEEL_CATEGORIES = (
    ("chores", "Chores"),
    ("education", "Education"),
    ("sport", "Sport"),
    ("character", "Character"),
)

DEFAULT_BADGES = [
    {
        "key": "streak-3",
        "name": "3-day streak",
        "description": "Tick something three days in a row.",
        "icon": "flame-outline",
        "rule": {"type": "streak_days", "value": 3},
    },
    {
        "key": "streak-7",
        "name": "Week warrior",
        "description": "A seven-day streak of effort.",
        "icon": "trophy-outline",
        "rule": {"type": "streak_days", "value": 7},
    },
    {
        "key": "first-50",
        "name": "First 50",
        "description": "Reach 50 lifetime points.",
        "icon": "star-outline",
        "rule": {"type": "lifetime_points", "value": 50},
    },
    {
        "key": "ubuntu",
        "name": "Ubuntu",
        "description": "Earn an Ubuntu moment.",
        "icon": "heart-outline",
        "rule": {"type": "measure_code", "value": "ubuntu-moment", "count": 1},
    },
]

DEFAULT_EXAM_BANDS = [
    {"label": "Below 40%", "min_percent": 0, "max_percent": 39.99, "points": 2, "display_order": 0},
    {"label": "40–49%", "min_percent": 40, "max_percent": 49.99, "points": 5, "display_order": 1},
    {"label": "50–59%", "min_percent": 50, "max_percent": 59.99, "points": 8, "display_order": 2},
    {"label": "60–69%", "min_percent": 60, "max_percent": 69.99, "points": 12, "display_order": 3},
    {"label": "70–79%", "min_percent": 70, "max_percent": 79.99, "points": 16, "display_order": 4},
    {"label": "80–89%", "min_percent": 80, "max_percent": 89.99, "points": 22, "display_order": 5},
    {"label": "90–100%", "min_percent": 90, "max_percent": 100, "points": 30, "display_order": 6},
]


def kids_settings(competition: Competition) -> dict:
    return dict((competition.settings_json or {}).get("kids") or {})


def is_kids_competition(competition: Competition) -> bool:
    settings = competition.settings_json or {}
    return settings.get("preset") == "kids" or bool(settings.get("kids"))


# Age bands for public Kids house ads. Exact ages never leave the API — only these keys.
AD_BAND_EARLY = "early"  # 0–6
AD_BAND_MIDDLE = "middle"  # 7–12
AD_BAND_TEEN = "teen"  # 13–17
AD_BAND_ORDER = (AD_BAND_EARLY, AD_BAND_MIDDLE, AD_BAND_TEEN)


def age_ad_band(age: int | None) -> str | None:
    """Map a child's age to an ad band, or None when age is missing or out of range."""

    if age is None:
        return None
    try:
        years = int(age)
    except (TypeError, ValueError):
        return None
    if years < 0 or years > 17:
        return None
    if years <= 6:
        return AD_BAND_EARLY
    if years <= 12:
        return AD_BAND_MIDDLE
    return AD_BAND_TEEN


def kids_ad_bands(competition: Competition) -> list[str]:
    """Unique ad bands present on a Kids board, in early → middle → teen order.

    Empty when this is not a Kids board, or no registered child has a usable age.
    Public visitors only see these keys — never names or exact ages.
    """

    if not is_kids_competition(competition):
        return []
    present: set[str] = set()
    for age in ChildProfile.objects.filter(participant__competition=competition).values_list(
        "age", flat=True
    ):
        band = age_ad_band(age)
        if band:
            present.add(band)
    return [band for band in AD_BAND_ORDER if band in present]


def require_kids(competition: Competition) -> None:
    if not is_kids_competition(competition):
        raise ValidationError({"competition": "This competition is not a Fair Measure Kids family."})


def require_guardian(competition: Competition, user) -> None:
    if not has_at_least(competition, user, Role.ADMIN):
        raise PermissionDenied("Only family guardians can manage Kids settings.")


def require_member(competition: Competition, user) -> None:
    if role_in(competition, user) is None and competition.owner_id != getattr(user, "id", None):
        raise PermissionDenied("You are not part of this family board.")


def seed_measure_meta(competition: Competition) -> int:
    """Attach MeasureMeta from preset score_types category/frequency fields."""

    score_types = (competition.settings_json or {}).get("score_types") or []
    by_code = {
        item.get("key"): item
        for item in score_types
        if isinstance(item, dict) and item.get("key")
    }
    created = 0
    for category in competition.scoring_categories.exclude(code=REDEMPTION_CODE):
        if MeasureMeta.objects.filter(category=category).exists():
            continue
        info = by_code.get(category.code) or {}
        MeasureMeta.objects.create(
            category=category,
            measure_category=str(
                info.get("category") or category.measure_group or ""
            ),
            frequency=str(info.get("frequency") or MeasureMeta.Frequency.EACH),
        )
        created += 1
    return created


def seed_default_badges(competition: Competition) -> None:
    for item in DEFAULT_BADGES:
        BadgeDef.objects.get_or_create(
            competition=competition,
            key=item["key"],
            defaults={
                "name": item["name"],
                "description": item["description"],
                "icon": item["icon"],
                "rule": item["rule"],
            },
        )


def seed_default_exam_bands(competition: Competition) -> None:
    if ExamBand.objects.filter(competition=competition).exists():
        return
    ExamBand.objects.bulk_create(
        [
            ExamBand(
                competition=competition,
                label=row["label"],
                min_percent=row["min_percent"],
                max_percent=row["max_percent"],
                points=row["points"],
                display_order=row["display_order"],
            )
            for row in DEFAULT_EXAM_BANDS
        ]
    )


def bootstrap_kids(competition: Competition) -> None:
    """Idempotent setup after applying the kids preset."""

    require_kids(competition)
    seed_measure_meta(competition)
    seed_default_badges(competition)
    seed_default_exam_bands(competition)


def levels_for(competition: Competition) -> list[dict]:
    configured = kids_settings(competition).get("levels")
    if isinstance(configured, list) and configured:
        return configured
    return [
        {"key": "seedling", "label": "Seedling", "min_points": 0},
        {"key": "protea", "label": "Protea", "min_points": 50},
        {"key": "springbok", "label": "Springbok", "min_points": 150},
        {"key": "baobab", "label": "Baobab", "min_points": 350},
        {"key": "big-five", "label": "Big Five", "min_points": 700},
    ]


def level_for_points(competition: Competition, points: Decimal | float | int) -> dict:
    total = Decimal(str(points or 0))
    levels = sorted(levels_for(competition), key=lambda row: Decimal(str(row.get("min_points") or 0)))
    current = levels[0] if levels else {"key": "seedling", "label": "Seedling", "min_points": 0}
    for row in levels:
        if total >= Decimal(str(row.get("min_points") or 0)):
            current = row
    return current


def child_balance(child: ChildProfile) -> Decimal:
    row = StandingRow.objects.filter(
        competition=child.participant.competition_id,
        participant=child.participant,
        stage__isnull=True,
    ).first()
    if row is None:
        return ZERO
    # Criteria boards accumulate into score_for; points stays 0 with zero W/D/L.
    return Decimal(row.score_for or 0)


def week_bounds(day: date | None = None) -> tuple[date, date]:
    today = day or timezone.localdate()
    start = today - timedelta(days=today.weekday())
    end = start + timedelta(days=6)
    return start, end


def _age_from_user(user) -> int | None:
    born = getattr(user, "date_of_birth", None)
    if born is None:
        return None
    today = timezone.localdate()
    years = today.year - born.year
    if (today.month, today.day) < (born.month, born.day):
        years -= 1
    if years < 1 or years > 21:
        return None
    return years


def _profile_already_on_board(competition: Competition, user) -> bool:
    from apps.competitions.models import RosterMember

    return (
        RosterMember.objects.filter(participant__competition=competition, user=user).exists()
        or competition.participants.filter(managed_by=user).exists()
    )


def _require_kids_age_profile(user) -> None:
    """Family boards only accept profiles with a known age under 21."""

    years = _age_from_user(user)
    if years is None:
        raise ValidationError(
            {"user": "That profile needs a date of birth under 21 to join a Kids board."}
        )
    if years >= 21:
        raise ValidationError({"user": "Only profiles under 21 can join a Kids board."})


def _link_child_profile(
    *,
    competition: Competition,
    user,
    actor,
    name: str,
    age: int | None,
    grade: str,
    pin: str,
    weekly_goal: dict | None,
) -> ChildProfile:
    """Attach a Fair Measure profile to a new child entrant on this family board."""

    from apps.competitions.models import Membership, RosterMember
    from apps.core.funnel import record_entrants

    _require_kids_age_profile(user)
    if _profile_already_on_board(competition, user):
        raise ValidationError({"user": "That profile is already on this family board."})

    display = (name or user.get_full_name() or user.email).strip()[:200]
    if competition.participants.filter(name=display).exists():
        display = f"{display} ({user.email})"[:200]

    membership = Membership.objects.filter(competition=competition, user=user).first()
    if membership is None:
        Membership.objects.create(
            competition=competition,
            user=user,
            role=Role.MEMBER,
            invited_by=actor if getattr(actor, "is_authenticated", False) else None,
        )
    elif membership.role in (Role.OWNER, Role.ADMIN):
        if getattr(actor, "id", None) != user.id:
            raise ValidationError(
                {"user": "An admin can only add themselves as a child from their own profile."}
            )

    participant = Participant.objects.create(
        competition=competition,
        kind=Participant.Kind.INDIVIDUAL,
        name=display,
        short_name=display[:40],
        managed_by=user,
        metadata={"kids": True},
    )
    RosterMember.objects.create(
        participant=participant,
        user=user,
        name=user.get_full_name() or user.email,
    )
    record_entrants(competition)
    resolved_age = age if age is not None else _age_from_user(user)
    return ChildProfile.objects.create(
        participant=participant,
        age=resolved_age,
        grade=(grade or "").strip(),
        pin_hash=hash_pin(pin) if pin else "",
        weekly_goal=weekly_goal or {},
    )


def create_kid_user_profile(*, name: str, age: int | None = None) -> Any:
    """Create a Fair Measure profile for a child who does not have an account yet."""

    from uuid import uuid4

    from apps.accounts.models import User

    clean = (name or "").strip()
    if not clean:
        raise ValidationError({"name": "Enter a name."})
    email = f"kid.{uuid4().hex}@kids.fairmeasure.app"
    parts = clean.split(None, 1)
    extras: dict[str, Any] = {
        "display_name": clean[:120],
        "given_name": parts[0][:80],
        "family_name": (parts[1][:80] if len(parts) > 1 else ""),
        "email_verified": False,
        "headline": "Fair Measure Kids",
    }
    # Always store a DOB so Kids search (under 21) can include them.
    years = int(age) if age is not None and 1 <= int(age) <= 20 else 10
    extras["date_of_birth"] = date(timezone.localdate().year - years, 1, 1)
    return User.objects.create_user(email=email, password=None, **extras)


@transaction.atomic
def create_child(
    *,
    competition: Competition,
    name: str = "",
    age: int | None = None,
    grade: str = "",
    pin: str = "",
    weekly_goal: dict | None = None,
    user=None,
    user_id: str | None = None,
    actor=None,
) -> ChildProfile:
    """Add a child from an existing profile, or create a new kid profile then add them."""

    require_kids(competition)
    from apps.accounts.models import User

    profile = user
    if profile is None and user_id:
        profile = User.objects.filter(pk=user_id, is_active=True).first()
        if profile is None:
            raise ValidationError({"user": "Choose a profile that exists."})

    if profile is None:
        clean_name = (name or "").strip()
        if not clean_name:
            raise ValidationError({"name": "Enter a name, or choose a profile."})
        profile = create_kid_user_profile(name=clean_name, age=age)

    return _link_child_profile(
        competition=competition,
        user=profile,
        actor=actor,
        name=(name or "").strip(),
        age=age,
        grade=grade,
        pin=pin,
        weekly_goal=weekly_goal,
    )


def ensure_child_has_profile(child: ChildProfile, *, actor=None) -> ChildProfile:
    """Backfill a Fair Measure profile onto a legacy free-text child."""

    participant = child.participant
    if participant.managed_by_id:
        return child
    user = create_kid_user_profile(name=participant.name, age=child.age)
    from apps.competitions.models import Membership, RosterMember

    if not Membership.objects.filter(competition=participant.competition, user=user).exists():
        Membership.objects.create(
            competition=participant.competition,
            user=user,
            role=Role.MEMBER,
            invited_by=actor if getattr(actor, "is_authenticated", False) else None,
        )
    participant.managed_by = user
    participant.save(update_fields=["managed_by", "updated_at"])
    if not RosterMember.objects.filter(participant=participant, user=user).exists():
        RosterMember.objects.create(
            participant=participant,
            user=user,
            name=user.get_full_name() or user.email,
        )
    return child


def set_child_pin(child: ChildProfile, pin: str) -> None:
    pin = (pin or "").strip()
    if len(pin) < 4:
        raise ValidationError({"pin": "PIN must be at least 4 digits."})
    child.pin_hash = hash_pin(pin)
    child.save(update_fields=["pin_hash", "updated_at"])


def unlock_child(child: ChildProfile, pin: str) -> str:
    if not verify_pin(pin, child.pin_hash):
        raise ValidationError({"pin": "Incorrect PIN."})
    return issue_child_token(
        competition_id=child.participant.competition_id,
        child_id=child.id,
    )


def ensure_measure_meta(category: ScoringCategory, **defaults) -> MeasureMeta:
    meta, _ = MeasureMeta.objects.get_or_create(
        category=category,
        defaults={
            "measure_category": defaults.get("measure_category", ""),
            "frequency": defaults.get("frequency", MeasureMeta.Frequency.EACH),
        },
    )
    return meta


def create_measure(
    *,
    competition: Competition,
    name: str,
    points: Decimal | str | float,
    measure_category: str = "",
    frequency: str = MeasureMeta.Frequency.EACH,
    description: str = "",
) -> tuple[ScoringCategory, MeasureMeta]:
    require_kids(competition)
    name = (name or "").strip()
    if not name:
        raise ValidationError({"name": "Enter a measure name."})
    base = slugify(name)[:50] or "measure"
    code = base
    n = 1
    while competition.scoring_categories.filter(code=code).exists():
        n += 1
        code = f"{base}-{n}"
    order = competition.scoring_categories.count()
    category = ScoringCategory.objects.create(
        competition=competition,
        name=name,
        code=code,
        points=Decimal(str(points)),
        description=description or "",
        affects_score=True,
        display_order=order,
        measure_group=measure_category or "",
    )
    meta = MeasureMeta.objects.create(
        category=category,
        measure_category=measure_category or "",
        frequency=frequency or MeasureMeta.Frequency.EACH,
    )
    return category, meta


def copy_measure(meta: MeasureMeta) -> tuple[ScoringCategory, MeasureMeta]:
    category = meta.category
    competition = category.competition
    name = f"{category.name} (copy)"
    new_cat, new_meta = create_measure(
        competition=competition,
        name=name,
        points=category.points,
        measure_category=meta.measure_category,
        frequency=meta.frequency,
        description=category.description,
    )
    new_meta.copied_from = meta
    new_meta.save(update_fields=["copied_from", "updated_at"])
    return new_cat, new_meta


def archive_measure(meta: MeasureMeta, archived: bool = True) -> MeasureMeta:
    meta.archived = archived
    meta.save(update_fields=["archived", "updated_at"])
    return meta


def _period_key(frequency: str, day: date) -> str:
    if frequency == MeasureMeta.Frequency.DAILY:
        return day.isoformat()
    if frequency == MeasureMeta.Frequency.WEEKLY:
        start, _ = week_bounds(day)
        return start.isoformat()
    if frequency == MeasureMeta.Frequency.ONCE:
        return "once"
    return f"each-{timezone.now().isoformat()}"


def todays_tasks(competition: Competition, child: ChildProfile) -> list[dict]:
    """Measures due today for a child, with tick state."""

    today = timezone.localdate()
    week_start, _ = week_bounds(today)
    metas = (
        MeasureMeta.objects.filter(category__competition=competition, archived=False)
        .exclude(category__code__in=SYSTEM_CODES)
        .select_related("category")
        .order_by("category__display_order", "category__name")
    )
    recent = (
        TaskTick.objects.filter(child=child, created_at__date__gte=week_start - timedelta(days=7))
        .select_related("category")
        .order_by("-created_at")
    )
    latest_by_cat: dict[str, TaskTick] = {}
    for tick in recent:
        latest_by_cat.setdefault(str(tick.category_id), tick)

    rows = []
    for meta in metas:
        cat = meta.category
        period = _period_key(meta.frequency, today)
        tick = latest_by_cat.get(str(cat.id))
        done = False
        status = None
        if tick:
            tick_period = _period_key(
                meta.frequency, timezone.localtime(tick.created_at).date()
            )
            if meta.frequency == MeasureMeta.Frequency.EACH:
                # "Each time" measures can be ticked again once a parent has reviewed
                # the last one; until then the child sees it waiting.
                if tick.status == TaskTick.Status.PENDING:
                    done = True
                    status = tick.status
            elif tick_period == period and tick.status != TaskTick.Status.REJECTED:
                done = True
                status = tick.status
            elif meta.frequency == MeasureMeta.Frequency.ONCE and tick.status != TaskTick.Status.REJECTED:
                done = True
                status = tick.status
        rows.append(
            {
                "category_id": str(cat.id),
                "code": cat.code,
                "name": cat.name,
                "points": str(cat.points),
                "description": cat.description,
                "measure_category": meta.measure_category,
                "frequency": meta.frequency,
                "done": done,
                "tick_status": status,
                "tick_id": str(tick.id) if tick and done else None,
            }
        )
    return rows


@transaction.atomic
def submit_tick(
    *,
    child: ChildProfile,
    category: ScoringCategory,
    note: str = "",
) -> TaskTick:
    competition = child.participant.competition
    if category.competition_id != competition.id:
        raise ValidationError({"category": "Measure is not part of this family."})
    meta = MeasureMeta.objects.filter(category=category).first()
    if meta and meta.archived:
        raise ValidationError({"category": "This measure is archived."})
    today = timezone.localdate()
    frequency = meta.frequency if meta else MeasureMeta.Frequency.EACH
    if frequency != MeasureMeta.Frequency.EACH:
        period_start = today
        if frequency == MeasureMeta.Frequency.WEEKLY:
            period_start, _ = week_bounds(today)
        elif frequency == MeasureMeta.Frequency.ONCE:
            period_start = date(2000, 1, 1)
        existing = TaskTick.objects.filter(
            child=child,
            category=category,
            status__in=[TaskTick.Status.PENDING, TaskTick.Status.APPROVED],
            created_at__date__gte=period_start,
        ).exists()
        if existing:
            raise ValidationError({"category": "Already ticked for this period."})
    return TaskTick.objects.create(
        competition=competition,
        child=child,
        category=category,
        note=(note or "").strip()[:280],
    )


def _update_streak(child: ChildProfile) -> None:
    today = timezone.localdate()
    if child.streak_updated_on == today:
        return
    if child.streak_updated_on == today - timedelta(days=1):
        child.streak_days += 1
    else:
        child.streak_days = 1
    child.streak_updated_on = today
    child.save(update_fields=["streak_days", "streak_updated_on", "updated_at"])


def _evaluate_badges(child: ChildProfile) -> list[BadgeEarn]:
    earned: list[BadgeEarn] = []
    for badge in BadgeDef.objects.filter(competition=child.participant.competition):
        if BadgeEarn.objects.filter(badge=badge, child=child).exists():
            continue
        rule = badge.rule or {}
        kind = rule.get("type")
        ok = False
        if kind == "streak_days":
            ok = child.streak_days >= int(rule.get("value") or 0)
        elif kind == "lifetime_points":
            ok = child.lifetime_points >= Decimal(str(rule.get("value") or 0))
        elif kind == "measure_code":
            code = str(rule.get("value") or "")
            count = int(rule.get("count") or 1)
            have = ScoreEvent.objects.filter(
                side__participant=child.participant,
                scoring_category__code=code,
            ).count()
            ok = have >= count
        if ok:
            earned.append(BadgeEarn.objects.create(badge=badge, child=child))
    return earned


def _celebrate_payload(
    *,
    child: ChildProfile,
    awarded: Decimal,
    level_before: dict,
    level_after: dict,
    badges: list[BadgeEarn],
) -> dict:
    celebrate: dict[str, Any] = {
        "awarded": str(awarded),
        "level": level_after,
        "level_up": level_before.get("key") != level_after.get("key"),
        "streak_days": child.streak_days,
        "badges": [
            {"key": b.badge.key, "name": b.badge.name, "icon": b.badge.icon}
            for b in badges
        ],
    }
    return celebrate


@transaction.atomic
def approve_tick(*, tick: TaskTick, user, quantity: Decimal | None = None) -> dict:
    if tick.status != TaskTick.Status.PENDING:
        raise ValidationError({"status": "This tick was already reviewed."})
    child = tick.child
    competition = tick.competition
    qty = quantity if quantity is not None else Decimal("1")
    level_before = level_for_points(competition, child.lifetime_points)
    event = award_criterion(
        competition=competition,
        participant=child.participant,
        category=tick.category,
        quantity=qty,
        note=tick.note or tick.category.name,
        user=user,
    )
    awarded = Decimal(event.points)
    tick.status = TaskTick.Status.APPROVED
    tick.reviewed_by = user
    tick.reviewed_at = timezone.now()
    tick.score_event_id = event.id
    tick.save(
        update_fields=["status", "reviewed_by", "reviewed_at", "score_event_id", "updated_at"]
    )
    child.lifetime_points = Decimal(child.lifetime_points or 0) + awarded
    level_after = level_for_points(competition, child.lifetime_points)
    child.level_key = str(level_after.get("key") or child.level_key)
    child.save(update_fields=["lifetime_points", "level_key", "updated_at"])
    _update_streak(child)
    badges = _evaluate_badges(child)
    return {
        "tick": tick,
        "event_id": str(event.id),
        "awarded": str(awarded),
        "celebrate": _celebrate_payload(
            child=child,
            awarded=awarded,
            level_before=level_before,
            level_after=level_after,
            badges=badges,
        ),
    }


@transaction.atomic
def reject_tick(*, tick: TaskTick, user) -> TaskTick:
    if tick.status != TaskTick.Status.PENDING:
        raise ValidationError({"status": "This tick was already reviewed."})
    tick.status = TaskTick.Status.REJECTED
    tick.reviewed_by = user
    tick.reviewed_at = timezone.now()
    tick.save(update_fields=["status", "reviewed_by", "reviewed_at", "updated_at"])
    return tick


def create_reward(
    *,
    competition: Competition,
    name: str,
    cost: Decimal | str | float,
    kind: str = Reward.Kind.OTHER,
    description: str = "",
) -> Reward:
    require_kids(competition)
    name = (name or "").strip()
    if not name:
        raise ValidationError({"name": "Enter a reward name."})
    return Reward.objects.create(
        competition=competition,
        name=name,
        cost=Decimal(str(cost)),
        kind=kind or Reward.Kind.OTHER,
        description=(description or "").strip(),
        display_order=competition.kids_rewards.count(),
    )


@transaction.atomic
def request_redemption(*, child: ChildProfile, reward: Reward, note: str = "") -> Redemption:
    if not reward.active:
        raise ValidationError({"reward": "This reward is not available."})
    if reward.competition_id != child.participant.competition_id:
        raise ValidationError({"reward": "Reward is not part of this family."})
    balance = child_balance(child)
    if balance < reward.cost:
        raise ValidationError({"reward": f"Not enough points. Balance is {balance}."})
    if Redemption.objects.filter(
        child=child, reward=reward, status=Redemption.Status.PENDING
    ).exists():
        raise ValidationError({"reward": "Already requested. Waiting for a parent."})
    return Redemption.objects.create(
        competition=reward.competition,
        child=child,
        reward=reward,
        note=(note or "").strip()[:280],
    )


@transaction.atomic
def approve_redemption(*, redemption: Redemption, user) -> Redemption:
    if redemption.status != Redemption.Status.PENDING:
        raise ValidationError({"status": "Already reviewed."})
    child = redemption.child
    competition = redemption.competition
    cost = Decimal(redemption.reward.cost)
    balance = child_balance(child)
    if balance < cost:
        raise ValidationError({"reward": "Child no longer has enough points."})
    settings = kids_settings(competition)
    # Deduct via a negative award on a synthetic "redemption" category if deductions on,
    # otherwise still deduct using a dedicated scoring category so balance updates.
    redeem_cat, _ = ScoringCategory.objects.get_or_create(
        competition=competition,
        code=REDEMPTION_CODE,
        defaults={
            "name": "Reward redemption",
            "points": Decimal("-1"),
            "affects_score": True,
            "description": "Points spent on rewards",
            "display_order": 9999,
        },
    )
    if Decimal(redeem_cat.points) != Decimal("-1"):
        redeem_cat.points = Decimal("-1")
        redeem_cat.save(update_fields=["points", "updated_at"])
    # Always allow spending; parent-facing deductions for behaviour stay gated separately.
    award_criterion(
        competition=competition,
        participant=child.participant,
        category=redeem_cat,
        quantity=cost,
        note=f"Redeemed: {redemption.reward.name}",
        user=user,
    )
    redemption.status = Redemption.Status.APPROVED
    redemption.points_spent = cost
    redemption.reviewed_by = user
    redemption.reviewed_at = timezone.now()
    redemption.save(
        update_fields=[
            "status",
            "points_spent",
            "reviewed_by",
            "reviewed_at",
            "updated_at",
        ]
    )
    return redemption


@transaction.atomic
def deny_redemption(*, redemption: Redemption, user) -> Redemption:
    if redemption.status != Redemption.Status.PENDING:
        raise ValidationError({"status": "Already reviewed."})
    redemption.status = Redemption.Status.DENIED
    redemption.reviewed_by = user
    redemption.reviewed_at = timezone.now()
    redemption.save(update_fields=["status", "reviewed_by", "reviewed_at", "updated_at"])
    return redemption


def score_exam_percent(
    *,
    child: ChildProfile,
    percent: Decimal | float | str,
    subject: str = "",
    user,
) -> dict:
    """Award points from exam % using bands + optional improvement bonus."""

    competition = child.participant.competition
    require_kids(competition)
    pct = Decimal(str(percent))
    if pct < 0 or pct > 100:
        raise ValidationError({"percent": "Enter a percentage between 0 and 100."})
    band = (
        ExamBand.objects.filter(
            competition=competition,
            min_percent__lte=pct,
            max_percent__gte=pct,
        )
        .order_by("display_order")
        .first()
    )
    if band is None:
        raise ValidationError({"percent": "No exam band covers this percentage."})
    points = Decimal(band.points)
    bonus = ZERO
    improvement_cfg = Decimal(str(kids_settings(competition).get("improvement_bonus") or 10))
    # Last exam ScoreEvent tagged in note
    last = (
        ScoreEvent.objects.filter(
            side__participant=child.participant,
            note__startswith="Exam:",
        )
        .order_by("-created_at")
        .first()
    )
    if last is not None:
        # Parse prior % from note "Exam: 72% · Maths"
        try:
            prior = Decimal(str(last.note).split("%")[0].split()[-1])
            if pct > prior:
                bonus = improvement_cfg
        except Exception:
            bonus = ZERO
    exam_cat, _ = ScoringCategory.objects.get_or_create(
        competition=competition,
        code=EXAM_CODE,
        defaults={
            "name": "Exam result",
            "points": Decimal("1"),
            "affects_score": True,
            "description": "Points from exam percentage bands",
            "display_order": 9000,
        },
    )
    ensure_measure_meta(exam_cat, measure_category="education", frequency=MeasureMeta.Frequency.EACH)
    level_before = level_for_points(competition, child.lifetime_points)
    note = f"Exam: {pct}% · {subject or band.label}"
    total_qty = points + bonus
    event = award_criterion(
        competition=competition,
        participant=child.participant,
        category=exam_cat,
        quantity=total_qty,
        note=note,
        user=user,
    )
    awarded = Decimal(event.points)
    child.lifetime_points = Decimal(child.lifetime_points or 0) + awarded
    level_after = level_for_points(competition, child.lifetime_points)
    child.level_key = str(level_after.get("key") or child.level_key)
    child.save(update_fields=["lifetime_points", "level_key", "updated_at"])
    badges = _evaluate_badges(child)
    return {
        "band": band.label,
        "band_points": str(points),
        "improvement_bonus": str(bonus),
        "awarded": str(awarded),
        "event_id": str(event.id),
        "celebrate": _celebrate_payload(
            child=child,
            awarded=awarded,
            level_before=level_before,
            level_after=level_after,
            badges=badges,
        ),
    }


def _wheel_categories(competition: Competition | None) -> list[tuple[str, str]]:
    """Ordered (key, label) slices for the growth wheel."""

    settings = getattr(competition, "settings_json", None) or {}
    groups = settings.get("measure_groups")
    if isinstance(groups, list) and groups:
        rows: list[tuple[str, str]] = []
        for row in groups:
            if not isinstance(row, dict):
                continue
            key = str(row.get("key") or "").strip()
            if not key:
                continue
            label = str(row.get("label") or key).strip() or key
            rows.append((key, label))
        if rows:
            return rows
    kids = settings.get("kids") if isinstance(settings.get("kids"), dict) else {}
    cats = kids.get("categories") if isinstance(kids, dict) else None
    if isinstance(cats, list) and cats:
        rows = []
        for row in cats:
            if not isinstance(row, dict):
                continue
            key = str(row.get("key") or "").strip()
            if not key:
                continue
            label = str(row.get("label") or key).strip() or key
            rows.append((key, label))
        if rows:
            return rows
    return list(WHEEL_CATEGORIES)


def _wheel_slices(events, competition: Competition | None = None) -> list[dict]:
    """Earned points per measure group, as slices of one child's own total.

    Only points earned count: spending on rewards is not growth going backwards.
    The percentages describe the child's own balance between areas, never a
    comparison with a sibling.
    """

    known = dict(_wheel_categories(competition))
    buckets: dict[str, Decimal] = {key: ZERO for key in known}
    for event in events:
        category = event.scoring_category
        if category is None or category.code == REDEMPTION_CODE:
            continue
        points = Decimal(event.points or 0)
        if points <= 0:
            continue
        meta = getattr(category, "measure_meta", None)
        key = meta.measure_category if meta and meta.measure_category in known else "other"
        buckets[key] = buckets.get(key, ZERO) + points
    total = sum(buckets.values(), ZERO)
    slices = []
    for key, value in buckets.items():
        if key == "other" and value == ZERO:
            continue
        slices.append(
            {
                "key": key,
                "label": known.get(key, "Other"),
                "points": str(value),
                "percent": round(float(value / total) * 100) if total > 0 else 0,
            }
        )
    return slices


def growth_wheel(child: ChildProfile) -> list[dict]:
    """Everything a child has earned so far, split by measure group."""

    events = ScoreEvent.objects.filter(
        side__participant=child.participant,
        # A corrected award is replaced by the event that supersedes it.
        superseded_by__isnull=True,
    ).select_related("scoring_category", "scoring_category__measure_meta")
    return _wheel_slices(events, child.competition)


def level_progress(competition: Competition, points: Decimal | float | int) -> dict:
    """Where a child stands between their current level and the next one."""

    total = Decimal(str(points or 0))
    levels = sorted(
        levels_for(competition), key=lambda row: Decimal(str(row.get("min_points") or 0))
    )
    current = level_for_points(competition, total)
    floor = Decimal(str(current.get("min_points") or 0))
    upcoming = next(
        (row for row in levels if Decimal(str(row.get("min_points") or 0)) > total), None
    )
    number = next(
        (index + 1 for index, row in enumerate(levels) if row.get("key") == current.get("key")),
        1,
    )
    if upcoming is None:
        return {"number": number, "next": None, "points_to_next": "0", "progress": 1.0}
    ceiling = Decimal(str(upcoming.get("min_points") or 0))
    span = ceiling - floor
    return {
        "number": number,
        "next": upcoming,
        "points_to_next": str(ceiling - total),
        "progress": float((total - floor) / span) if span > 0 else 0.0,
    }


def weekly_goal_progress(child: ChildProfile) -> dict:
    goal = child.weekly_goal or {}
    target = Decimal(str(goal.get("target_points") or 0))
    start, end = week_bounds()
    events = ScoreEvent.objects.filter(
        side__participant=child.participant,
        created_at__date__gte=start,
        created_at__date__lte=end,
    ).select_related("scoring_category")
    earned = ZERO
    for event in events:
        pts = Decimal(event.points or 0)
        if pts > 0:
            earned += pts
    return {
        "label": goal.get("label") or "Weekly goal",
        "target_points": str(target),
        "earned_points": str(earned),
        "progress": float(earned / target) if target > 0 else 0.0,
        "week_start": start.isoformat(),
        "week_end": end.isoformat(),
    }


def _sync_lifetime(child: ChildProfile) -> None:
    """Keep the stored lifetime total equal to what the score events add up to.

    Points a parent adds straight from the scoring screen never pass through an
    approval, so without this the level bar would lag behind the growth wheel.
    Spending on rewards is left out, exactly as it is when a tick is approved.
    """

    events = (
        ScoreEvent.objects.filter(
            side__participant=child.participant, superseded_by__isnull=True
        )
        .exclude(scoring_category__code=REDEMPTION_CODE)
        .select_related("scoring_category")
    )
    earned = sum((Decimal(event.points or 0) for event in events), ZERO)
    if Decimal(child.lifetime_points or 0) == earned:
        return
    child.lifetime_points = earned
    level = level_for_points(child.participant.competition, earned)
    child.level_key = str(level.get("key") or child.level_key)
    child.save(update_fields=["lifetime_points", "level_key", "updated_at"])


def child_dashboard(child: ChildProfile) -> dict:
    competition = child.participant.competition
    balance = child_balance(child)
    wheel = growth_wheel(child)
    _sync_lifetime(child)
    level = level_for_points(competition, child.lifetime_points)
    badges = [
        {
            "key": earn.badge.key,
            "name": earn.badge.name,
            "icon": earn.badge.icon,
            "earned_at": earn.earned_at.isoformat(),
        }
        for earn in child.badges.select_related("badge").all()
    ]
    pending_rewards = [
        str(reward_id)
        for reward_id in child.redemptions.filter(
            status=Redemption.Status.PENDING
        ).values_list("reward_id", flat=True)
    ]
    profile = child.participant.managed_by
    return {
        "child_id": str(child.id),
        "participant_id": str(child.participant_id),
        "user_id": str(profile.id) if profile else None,
        "avatar_url": getattr(profile, "avatar_url", "") or "",
        "has_profile": bool(profile),
        "name": child.participant.name,
        "age": child.age,
        "grade": child.grade,
        "balance": str(balance),
        "lifetime_points": str(child.lifetime_points),
        "level": level,
        "level_progress": level_progress(competition, child.lifetime_points),
        "pending_reward_ids": pending_rewards,
        "streak_days": child.streak_days,
        "growth_wheel": wheel,
        "weekly_goal": weekly_goal_progress(child),
        "badges": badges,
        "has_pin": bool(child.pin_hash),
    }


def build_weekly_report(competition: Competition, child: ChildProfile | None = None) -> dict:
    start, end = week_bounds()
    children = (
        [child]
        if child is not None
        else list(
            ChildProfile.objects.filter(participant__competition=competition)
            .select_related("participant")
            .order_by("participant__name")
        )
    )
    reports = []
    for kid in children:
        events = ScoreEvent.objects.filter(
            side__participant=kid.participant,
            superseded_by__isnull=True,
            created_at__date__gte=start,
            created_at__date__lte=end,
        ).select_related("scoring_category", "scoring_category__measure_meta")
        wheel = _wheel_slices(events)
        by_cat: dict[str, Decimal] = {row["key"]: Decimal(row["points"]) for row in wheel}
        total = sum(by_cat.values(), ZERO)
        suggestions = []
        if by_cat.get("education", ZERO) < by_cat.get("chores", ZERO):
            suggestions.append(
                f"{kid.participant.name} earned more on chores than education this week — "
                "a reading streak could balance the growth wheel."
            )
        if kid.streak_days >= 3:
            suggestions.append(
                f"Celebrate the {kid.streak_days}-day streak — keep the Ubuntu energy going."
            )
        if total == ZERO:
            suggestions.append(
                f"No ticks approved yet for {kid.participant.name} this week. "
                "Pick one daily measure to start the habit."
            )
        payload = {
            "child_id": str(kid.id),
            "name": kid.participant.name,
            "total_points": str(total),
            "by_category": {k: str(v) for k, v in by_cat.items()},
            "growth_wheel": wheel,
            "streak_days": kid.streak_days,
            "level": level_for_points(competition, kid.lifetime_points),
            "weekly_goal": weekly_goal_progress(kid),
            "suggestions": suggestions,
        }
        WeeklySnapshot.objects.update_or_create(
            competition=competition,
            child=kid,
            week_start=start,
            defaults={"payload": payload},
        )
        reports.append(payload)
    return {
        "week_start": start.isoformat(),
        "week_end": end.isoformat(),
        "children": reports,
    }


def family_overview(competition: Competition) -> dict:
    require_kids(competition)
    bootstrap_kids(competition)
    children = []
    for child in (
        ChildProfile.objects.filter(participant__competition=competition)
        .select_related("participant", "participant__managed_by")
        .order_by("participant__name")
    ):
        ensure_child_has_profile(child)
        children.append(child_dashboard(child))
    pending_ticks = TaskTick.objects.filter(
        competition=competition, status=TaskTick.Status.PENDING
    ).count()
    pending_redemptions = Redemption.objects.filter(
        competition=competition, status=Redemption.Status.PENDING
    ).count()
    return {
        "competition_id": str(competition.id),
        "name": competition.name,
        "settings": kids_settings(competition),
        "children": children,
        "pending_approvals": pending_ticks,
        "pending_redemptions": pending_redemptions,
        "levels": levels_for(competition),
    }
