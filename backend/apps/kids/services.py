"""Kids business logic: bootstrap, ticks, approvals, rewards, levels, reports."""

from __future__ import annotations

import logging
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from django.conf import settings as django_settings
from django.db import transaction
from django.db.models import Q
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
    ExamResult,
    MeasureMeta,
    Redemption,
    Reward,
    TaskTick,
    WeeklySnapshot,
)
from . import catalogue, school_calendar, school_catalogue
from .pin import hash_pin, issue_child_token, valid_pin, verify_pin

logger = logging.getLogger(__name__)

ZERO = Decimal("0")

# Bookkeeping categories the engine needs but a child never ticks.
REDEMPTION_CODE = "reward-redemption"
EXAM_CODE = "exam-score"
SYSTEM_CODES = (REDEMPTION_CODE, EXAM_CODE)

# The growth wheel always shows these slices, in this order, so it keeps its shape.
WHEEL_CATEGORIES = (
    ("chores", "Chores"),
    ("education", "Education"),
    ("sport", "Extra-mural activities"),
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
        raise ValidationError({"board": "This board is not a Fair Measure Kids family."})


def require_guardian(competition: Competition, user) -> None:
    if not has_at_least(competition, user, Role.ADMIN):
        raise PermissionDenied("Only family guardians can manage Kids settings.")


def require_member(competition: Competition, user) -> None:
    if role_in(competition, user) is None and competition.owner_id != getattr(user, "id", None):
        raise PermissionDenied("You are not part of this family board.")


def board_band(competition: Competition) -> str:
    return catalogue.band_key(kids_settings(competition).get("band"))


def _save_kids_settings(competition: Competition, **changes) -> None:
    settings = dict(competition.settings_json or {})
    settings["kids"] = {**dict(settings.get("kids") or {}), **changes}
    competition.settings_json = settings
    competition.save(update_fields=["settings_json", "updated_at"])


def _meta_from_entry(info: dict, points) -> dict:
    return {
        "measure_category": str(info.get("category") or ""),
        "frequency": str(info.get("frequency") or MeasureMeta.Frequency.EACH),
        "max_per_day": int(info.get("max_per_day") or 1),
        "effort_tier": str(info.get("effort_tier") or catalogue.tier_for(points)),
        "definition": str(info.get("definition") or ""),
        "evidence": str(info.get("evidence") or MeasureMeta.Evidence.NONE),
        "child_label": str(info.get("child_label") or ""),
        "icon": str(info.get("icon") or ""),
        "exclusive_group": str(info.get("exclusive_group") or ""),
        "preset_version": info.get("preset_version"),
        "track": str(info.get("track") or MeasureMeta.Track.HOME),
        "school_spoke": str(info.get("school_spoke") or ""),
        "phase": str(info.get("phase") or ""),
        "max_per_week": info.get("max_per_week"),
        "max_per_month": info.get("max_per_month"),
        "expected_per_week": info.get("expected_per_week"),
        "assessment_window": bool(info.get("assessment_window")),
        "holiday_only": bool(info.get("holiday_only")),
        "no_cost_alternative": str(info.get("no_cost_alternative") or ""),
    }


def seed_measure_meta(competition: Competition) -> int:
    """Attach MeasureMeta from preset score_types category/frequency fields."""

    score_types = (competition.settings_json or {}).get("score_types") or []
    by_code = {
        item.get("key"): item
        for item in score_types
        if isinstance(item, dict) and item.get("key")
    }
    created = 0
    for category in competition.scoring_categories.exclude(code=REDEMPTION_CODE).filter(
        measure_meta__isnull=True
    ):
        info = by_code.get(category.code) or catalogue.catalogue_entry(category.code) or {}
        values = _meta_from_entry(info, category.points)
        values["measure_category"] = values["measure_category"] or category.measure_group or ""
        MeasureMeta.objects.create(category=category, **values)
        created += 1
    return created


def seed_default_rewards(competition: Competition) -> None:
    settings = kids_settings(competition)
    if settings.get("rewards_seeded") or not settings.get("preset_version"):
        return
    if not Reward.objects.filter(competition=competition).exists():
        Reward.objects.bulk_create(
            [
                Reward(
                    competition=competition,
                    name=row["name"],
                    cost=Decimal(row["cost"]),
                    kind=row["kind"],
                    max_per_week=row["max_per_week"],
                    display_order=index,
                )
                for index, row in enumerate(catalogue.reward_ideas(board_band(competition)))
            ]
        )
    _save_kids_settings(competition, rewards_seeded=True)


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
    seed_default_rewards(competition)
    if django_settings.DEBUG:
        problems = catalogue.validate_catalogue()
        if problems:
            raise AssertionError(f"Kids catalogue is invalid: {problems}")


def active_measures(competition: Competition) -> list[MeasureMeta]:
    return list(
        MeasureMeta.objects.filter(category__competition=competition, archived=False)
        .exclude(category__code__in=SYSTEM_CODES)
        .select_related("category")
        .order_by("category__display_order", "category__name")
    )


def applies_to(meta: MeasureMeta, child: ChildProfile) -> bool:
    if meta.child_ids is None:
        return True
    return str(child.id) in {str(item) for item in meta.child_ids}


def child_measures(child: ChildProfile, measures: list[MeasureMeta] | None = None) -> list[MeasureMeta]:
    if measures is None:
        measures = active_measures(child.participant.competition)
    return [meta for meta in measures if applies_to(meta, child)]


def is_school(meta: MeasureMeta | None) -> bool:
    return meta is not None and meta.track == MeasureMeta.Track.SCHOOL


def measure_income(meta: MeasureMeta) -> Decimal:
    if is_school(meta):
        if meta.holiday_only or meta.frequency == MeasureMeta.Frequency.HOLIDAYS:
            return ZERO
        value = school_catalogue.school_weekly(
            meta.category.points, meta.frequency, meta.expected_per_week,
            meta.max_per_week, meta.max_per_month,
        )
        return Decimal(str(round(value, 2)))
    if meta.expected_per_week is not None:
        value = float(meta.category.points or 0) * float(meta.expected_per_week)
    else:
        value = catalogue.expected_weekly(meta.category.points, meta.frequency, meta.max_per_day)
    return Decimal(str(round(value, 2)))


def expected_income(child: ChildProfile, measures: list[MeasureMeta] | None = None) -> Decimal:
    """What this child can expect to earn in a week from their own measures."""

    total = _income(child_measures(child, measures))
    return total.quantize(Decimal("1")) if total > 0 else ZERO


def _income(measures: list[MeasureMeta]) -> Decimal:
    """Home plus school income, with the extra-mural spoke held to its weekly cap."""

    total = extra = ZERO
    for meta in measures:
        value = measure_income(meta)
        if is_school(meta) and meta.school_spoke == "extra_mural":
            extra += value
        else:
            total += value
    return total + min(extra, Decimal(school_catalogue.EXTRA_MURAL_WEEKLY_CAP))


def board_income(competition: Competition) -> Decimal:
    """Income of the board's main measure set. Never an average of the children."""

    measures = active_measures(competition)
    first = (
        ChildProfile.objects.filter(participant__competition=competition)
        .order_by("created_at", "id")
        .first()
    )
    if first is not None and any(meta.child_ids is not None for meta in measures):
        main = child_measures(first, measures)
    else:
        main = [meta for meta in measures if meta.child_ids is None]
    total = _income(main)
    if total <= 0:
        total = Decimal(str(catalogue.band_income(board_band(competition))))
    return total.quantize(Decimal("1"))


def _ladder(income: Decimal) -> list[dict]:
    base = int(income) if income > 0 else int(catalogue.band_income(catalogue.DEFAULT_BAND))
    return [
        {"key": key, "label": label, "min_points": base * weeks}
        for key, label, weeks in catalogue.LEVEL_WEEKS
    ]


def levels_for(competition: Competition, child: ChildProfile | None = None) -> list[dict]:
    settings = kids_settings(competition)
    configured = settings.get("levels")
    if settings.get("custom_levels") and isinstance(configured, list) and configured:
        return configured
    if child is not None:
        income = expected_income(child)
        if income <= 0:
            band = catalogue.band_for_age(child.age) or board_band(competition)
            income = Decimal(str(catalogue.band_income(band)))
        return _ladder(income)
    return _ladder(board_income(competition))


def level_for_points(
    competition: Competition, points: Decimal | float | int, child: ChildProfile | None = None
) -> dict:
    total = Decimal(str(points or 0))
    levels = sorted(
        levels_for(competition, child), key=lambda row: Decimal(str(row.get("min_points") or 0))
    )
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


def _is_demo_board(competition: Competition) -> bool:
    demo = (competition.settings_json or {}).get("demo_league") or {}
    return bool(isinstance(demo, dict) and demo.get("active"))


def is_demo_profile(user) -> bool:
    if getattr(user, "is_demo", False) or str(user.email).endswith("@fairmeasure.demo"):
        return True
    for participant in Participant.objects.filter(managed_by=user).select_related("competition"):
        if (participant.metadata or {}).get("demo") or _is_demo_board(participant.competition):
            return True
    return False


def related_profile_ids(user):
    """Profiles this account looks after or has an invitation link with."""

    from apps.competitions.models import CompetitionInvite, Membership

    guarded = Membership.objects.filter(
        user=user, role__in=[Role.OWNER, Role.ADMIN]
    ).values("competition_id")
    boards = Competition.objects.alive().filter(Q(owner=user) | Q(pk__in=guarded)).values("pk")
    owned = Participant.objects.filter(
        competition_id__in=boards, child_profile__isnull=False, managed_by__isnull=False
    ).values_list("managed_by_id", flat=True)
    invited_by_me = Membership.objects.filter(invited_by=user).values_list("user_id", flat=True)
    live = [CompetitionInvite.Status.PENDING, CompetitionInvite.Status.ACCEPTED]
    sent = CompetitionInvite.objects.filter(invited_by=user, status__in=live).values_list(
        "user_id", flat=True
    )
    received = CompetitionInvite.objects.filter(user=user, status__in=live).values_list(
        "invited_by_id", flat=True
    )
    ids = {user.id}
    for group in (owned, invited_by_me, sent, received):
        ids.update(item for item in group if item)
    return ids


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
    pin_kind: str = "digits",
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
    child = ChildProfile.objects.create(
        participant=participant,
        age=resolved_age,
        grade=(grade or "").strip(),
        pin_hash=hash_pin(pin) if pin else "",
        pin_kind=pin_kind or "digits",
        weekly_goal=weekly_goal or {"auto": True, "label": "Weekly goal"},
    )
    _assign_band(child)
    refresh_goal(child)
    return child


def _assign_band(child: ChildProfile) -> None:
    """Give a child from another age band their own starter set."""

    competition = child.participant.competition
    settings = kids_settings(competition)
    if not settings.get("preset_version"):
        return
    band = catalogue.band_for_age(child.age)
    if band is None:
        return
    board = board_band(competition)
    siblings = [
        str(pk)
        for pk in ChildProfile.objects.filter(participant__competition=competition)
        .exclude(pk=child.pk)
        .values_list("pk", flat=True)
    ]
    measures = active_measures(competition)
    targeted = {str(row["key"]) for row in catalogue.band_measures(band)}
    own = [meta for meta in measures if meta.category.code in targeted and meta.preset_version]
    if band == board:
        # Earlier siblings may have pinned the shared set; let this child join it.
        for meta in own:
            if meta.child_ids is not None and str(child.id) not in meta.child_ids:
                meta.child_ids = [*meta.child_ids, str(child.id)]
                meta.save(update_fields=["child_ids", "updated_at"])
        return
    if not siblings:
        # The first child sets the board's band when nobody chose one.
        if not settings.get("band_chosen") and not any(meta.parent_edited for meta in measures):
            choose_band(competition, band)
        return
    shared_codes = {str(row["key"]) for row in catalogue.band_measures(board)}
    for meta in measures:
        if meta.child_ids is None and meta.preset_version and meta.category.code in shared_codes:
            meta.child_ids = list(siblings)
            meta.save(update_fields=["child_ids", "updated_at"])
    add_catalogue_measures(competition, catalogue.band_measures(band), child_ids=[str(child.id)])


def add_catalogue_measures(
    competition: Competition, entries: list[dict], child_ids: list[str] | None = None
) -> list[MeasureMeta]:
    added = []
    for entry in entries:
        existing = MeasureMeta.objects.filter(
            category__competition=competition, category__code=entry["key"]
        ).select_related("category").first()
        if existing is not None:
            changed = []
            if existing.archived:
                existing.archived = False
                changed.append("archived")
            if existing.child_ids is not None:
                if child_ids is None:
                    existing.child_ids = None
                else:
                    existing.child_ids = list(dict.fromkeys([*existing.child_ids, *child_ids]))
                changed.append("child_ids")
            if changed:
                existing.save(update_fields=[*changed, "updated_at"])
            added.append(existing)
            continue
        category = ScoringCategory.objects.create(
            competition=competition,
            name=entry["label"],
            code=entry["key"],
            points=Decimal(str(entry["value"])),
            description=entry["description"],
            affects_score=True,
            display_order=competition.scoring_categories.count(),
            measure_group=entry["category"],
        )
        added.append(
            MeasureMeta.objects.create(
                category=category, child_ids=child_ids, **_meta_from_entry(entry, entry["value"])
            )
        )
    return added


@transaction.atomic
def choose_band(competition: Competition, band: str) -> None:
    """Swap an untouched starter set for another age band's set."""

    require_kids(competition)
    if band not in catalogue.BANDS:
        raise ValidationError({"band": "Choose Sprout, Explorer, Trailblazer or Senior."})
    old = board_band(competition)
    old_codes = {row["key"] for row in catalogue.band_measures(old)}
    for meta in MeasureMeta.objects.filter(
        category__competition=competition, category__code__in=old_codes
    ).select_related("category"):
        if meta.parent_edited or meta.copied_from_id:
            continue
        if meta.category.score_events.exists() or meta.category.task_ticks.exists():
            meta.archived = True
            meta.save(update_fields=["archived", "updated_at"])
        else:
            meta.category.delete()
    add_catalogue_measures(competition, catalogue.band_measures(band))
    old_ideas = {row["name"]: row["cost"] for row in catalogue.reward_ideas(old)}
    new_ideas = {row["name"]: row["cost"] for row in catalogue.reward_ideas(band)}
    for reward in Reward.objects.filter(competition=competition, name__in=old_ideas):
        if Decimal(reward.cost) == Decimal(old_ideas[reward.name]):
            reward.cost = Decimal(new_ideas[reward.name])
            reward.save(update_fields=["cost", "updated_at"])
    settings = dict(competition.settings_json or {})
    settings["score_types"] = catalogue.band_measures(band)
    settings["kids"] = {
        **dict(settings.get("kids") or {}),
        "band": band,
        "band_chosen": True,
        "preset_version": catalogue.PRESET_VERSION,
    }
    competition.settings_json = settings
    competition.save(update_fields=["settings_json", "updated_at"])
    refresh_goals(competition)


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
    years = min(int(age), 20) if age is not None and 1 <= int(age) <= 21 else 10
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
    pin_kind: str = "digits",
) -> ChildProfile:
    """Add a child from an existing profile, or create a new kid profile then add them."""

    require_kids(competition)
    from apps.accounts.models import User

    if pin and not valid_pin(pin):
        raise ValidationError({"pin": "PIN must be exactly 4 digits."})
    profile = user
    if profile is None and user_id:
        profile = User.objects.filter(pk=user_id, is_active=True).first()
        if profile is None or (actor is not None and profile.id not in related_profile_ids(actor)):
            raise ValidationError({"user": "Choose a profile from your own family."})
        if is_demo_profile(profile) and not _is_demo_board(competition):
            raise ValidationError({"user": "Demo profile — example only."})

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
        pin_kind=pin_kind,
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


def set_child_pin(child: ChildProfile, pin: str, pin_kind: str | None = None) -> None:
    pin = (pin or "").strip()
    if not valid_pin(pin):
        raise ValidationError({"pin": "PIN must be exactly 4 digits."})
    child.pin_hash = hash_pin(pin)
    child.pin_kind = pin_kind or "digits"
    child.session_version += 1
    child.save(update_fields=["pin_hash", "pin_kind", "session_version", "updated_at"])


def unlock_child(
    child: ChildProfile, pin: str, *, device_lock: bool | None = None, device_id: str = ""
) -> str:
    if not verify_pin(pin, child.pin_hash):
        raise ValidationError({"pin": "Incorrect PIN."})
    locked = child.device_lock if device_lock is None else bool(device_lock)
    return issue_child_token(
        competition_id=child.participant.competition_id,
        child_id=child.id,
        version=child.session_version,
        device_lock=locked,
        device_id=device_id,
    )


def ensure_measure_meta(category: ScoringCategory, **defaults) -> MeasureMeta:
    meta, _ = MeasureMeta.objects.get_or_create(
        category=category,
        defaults={
            "measure_category": defaults.get("measure_category", ""),
            "frequency": defaults.get("frequency", MeasureMeta.Frequency.DAILY),
        },
    )
    return meta


MEASURE_FIELDS = (
    "max_per_day",
    "cooldown_minutes",
    "effort_tier",
    "definition",
    "evidence",
    "child_label",
    "icon",
    "exclusive_group",
    "child_ids",
    "track",
    "school_spoke",
    "phase",
    "max_per_week",
    "max_per_month",
    "assessment_window",
    "holiday_only",
    "no_cost_alternative",
)


def _settle_track(meta: MeasureMeta, name: str) -> None:
    """Keep a measure's spoke consistent with its track and apply the fairness rules."""

    if not is_school(meta):
        meta.school_spoke = ""
        meta.phase = ""
        meta.assessment_window = False
        meta.holiday_only = False
        if meta.evidence == MeasureMeta.Evidence.WITNESS:
            meta.evidence = MeasureMeta.Evidence.PARENT_WITNESSED
        if meta.frequency == MeasureMeta.Frequency.HOLIDAYS:
            meta.frequency = MeasureMeta.Frequency.EACH
        return
    if meta.school_spoke not in school_catalogue.SPOKE_LABELS:
        meta.school_spoke = school_catalogue.HOME_TO_SPOKE.get(meta.measure_category, "learning")
    if not meta.measure_category:
        meta.measure_category = school_catalogue.SPOKE_TO_HOME[meta.school_spoke]
    problem = school_catalogue.fairness_problem(f"{name} {meta.definition}")
    if problem:
        raise ValidationError({"name": problem})


def _check_child_ids(competition: Competition, child_ids) -> list[str] | None:
    if child_ids is None:
        return None
    wanted = [str(item) for item in child_ids]
    known = {
        str(pk)
        for pk in ChildProfile.objects.filter(
            participant__competition=competition, pk__in=wanted
        ).values_list("pk", flat=True)
    }
    if set(wanted) - known:
        raise ValidationError({"child_ids": "Choose children from this family board."})
    return wanted


def short_label(name: str) -> str:
    words = (name or "").split()
    return " ".join(words[:3])


@transaction.atomic
def create_measure(
    *,
    competition: Competition,
    name: str,
    points: Decimal | str | float = catalogue.DEFAULT_POINTS,
    measure_category: str = "",
    frequency: str = MeasureMeta.Frequency.DAILY,
    description: str = "",
    **extras,
) -> tuple[ScoringCategory, MeasureMeta]:
    require_kids(competition)
    name = (name or "").strip()
    if not name:
        raise ValidationError({"name": "Enter a measure name."})
    value = Decimal(str(points))
    if value <= 0:
        raise ValidationError({"points": "Measures only add points. Use a value above 0."})
    base = slugify(name)[:50] or "measure"
    code = base
    n = 1
    while competition.scoring_categories.filter(code=code).exists() or code in SYSTEM_CODES:
        n += 1
        code = f"{base}-{n}"
    order = competition.scoring_categories.count()
    category = ScoringCategory.objects.create(
        competition=competition,
        name=name,
        code=code,
        points=value,
        description=description or "",
        affects_score=True,
        display_order=order,
        measure_group=measure_category or "",
    )
    values = {key: extras[key] for key in MEASURE_FIELDS if key in extras}
    values.setdefault("effort_tier", catalogue.tier_for(value))
    values["effort_tier"] = values["effort_tier"] or catalogue.tier_for(value)
    values.setdefault("child_label", short_label(name))
    if "child_ids" in values:
        values["child_ids"] = _check_child_ids(competition, values["child_ids"])
    meta = MeasureMeta(
        category=category,
        measure_category=measure_category or "",
        frequency=frequency or MeasureMeta.Frequency.DAILY,
        **values,
    )
    _settle_track(meta, name)
    if is_school(meta) and meta.child_ids:
        kids = ChildProfile.objects.filter(pk__in=meta.child_ids)
        phases = {school_catalogue.phase_for_child(kid.grade, kid.age) for kid in kids}
        meta.phase = phases.pop() if len(phases) == 1 else ""
    meta.save()
    refresh_goals(competition)
    return category, meta


@transaction.atomic
def update_measure(meta: MeasureMeta, data: dict) -> MeasureMeta:
    cat = meta.category
    competition = cat.competition
    for field in ("name", "points", "description"):
        if field in data:
            setattr(cat, field, data[field])
    if "measure_category" in data:
        meta.measure_category = data["measure_category"]
        cat.measure_group = (data["measure_category"] or "").strip()
    cat.save()
    was_school = is_school(meta)
    for field in ("frequency", "archived", *MEASURE_FIELDS):
        if field in data:
            setattr(meta, field, data[field])
    if "child_ids" in data:
        meta.child_ids = _check_child_ids(competition, data["child_ids"])
    if was_school and not is_school(meta) and meta.expected_per_week is None:
        meta.expected_per_week = round(school_catalogue.school_weekly(
            1, meta.frequency, None, meta.max_per_week, meta.max_per_month), 2)
    elif is_school(meta) and (
        not was_school or "frequency" in data or "max_per_week" in data or "max_per_month" in data
    ):
        meta.expected_per_week = None
    _settle_track(meta, cat.name)
    if "points" in data and meta.effort_tier not in catalogue.EFFORT_TIERS:
        meta.effort_tier = catalogue.tier_for(cat.points)
    meta.parent_edited = True
    meta.save()
    refresh_goals(competition)
    return meta


def copy_measure(meta: MeasureMeta, child_ids=None) -> tuple[ScoringCategory, MeasureMeta]:
    category = meta.category
    competition = category.competition
    name = f"{category.name} (copy)" if child_ids is None else category.name
    extras = {key: getattr(meta, key) for key in MEASURE_FIELDS}
    if child_ids is not None:
        extras["child_ids"] = child_ids
    new_cat, new_meta = create_measure(
        competition=competition,
        name=name,
        points=category.points,
        measure_category=meta.measure_category,
        frequency=meta.frequency,
        description=category.description,
        **extras,
    )
    new_meta.copied_from = meta
    new_meta.expected_per_week = meta.expected_per_week
    new_meta.save(update_fields=["copied_from", "expected_per_week", "updated_at"])
    return new_cat, new_meta


@transaction.atomic
def duplicate_child_measures(source: ChildProfile, target: ChildProfile) -> int:
    """Give ``target`` every measure ``source`` has."""

    competition = source.participant.competition
    if source.pk == target.pk or target.participant.competition_id != competition.id:
        raise ValidationError({"child_id": "Choose another child on this board."})
    count = 0
    target_phase = school_catalogue.phase_for_child(target.grade, target.age)
    for meta in child_measures(source):
        if applies_to(meta, target):
            continue
        if is_school(meta) and (
            not target.school_track or (meta.phase and meta.phase != target_phase)
        ):
            continue
        meta.child_ids = [*(meta.child_ids or []), str(target.id)]
        meta.save(update_fields=["child_ids", "updated_at"])
        count += 1
    refresh_goal(target)
    return count


def archive_measure(meta: MeasureMeta, archived: bool = True) -> MeasureMeta:
    meta.archived = archived
    meta.save(update_fields=["archived", "updated_at"])
    refresh_goals(meta.category.competition)
    return meta


def _period_start(frequency: str, day: date) -> date:
    if frequency == MeasureMeta.Frequency.WEEKLY:
        return week_bounds(day)[0]
    if frequency == MeasureMeta.Frequency.ONCE:
        return date(2000, 1, 1)
    return day


def _period_cap(meta: MeasureMeta | None) -> int:
    if meta is None:
        return 1
    if meta.frequency in (MeasureMeta.Frequency.WEEKLY, MeasureMeta.Frequency.ONCE):
        return 1
    return max(1, min(3, int(meta.max_per_day or 1)))


LIVE_TICKS = (TaskTick.Status.PENDING, TaskTick.Status.APPROVED)
EXAM_GROUP = "exam"


def event_key(group: str, subject: str, day: date) -> str:
    return f"{group}:{slugify(subject or '') or '*'}:{day.isoformat()}"


def _same_event(a: str, b: str) -> bool:
    try:
        ga, sa, da = a.split(":")
        gb, sb, db = b.split(":")
    except ValueError:
        return False
    return ga == gb and da == db and (sa == sb or "*" in (sa, sb))


def _event_taken(child: ChildProfile, key: str, *, exclude=None) -> bool:
    group, _, day = key.split(":")
    exams = ExamResult.objects.filter(child=child, taken_on=date.fromisoformat(day))
    if group == EXAM_GROUP and any(_same_event(key, row.event_key) for row in exams):
        return True
    ticks = TaskTick.objects.filter(
        child=child, status__in=LIVE_TICKS, event_key__startswith=f"{group}:",
        event_key__endswith=f":{day}",
    )
    if exclude is not None:
        ticks = ticks.exclude(pk=exclude)
    return any(_same_event(key, row) for row in ticks.values_list("event_key", flat=True))


def measure_active(meta: MeasureMeta, child: ChildProfile, day: date) -> bool:
    if is_school(meta):
        return school_calendar.measure_active(meta, child, day)
    return True


def _over_long_cap(meta: MeasureMeta, ticks: list[TaskTick], day: date) -> bool:
    days = [timezone.localtime(tick.created_at).date() for tick in ticks]
    if meta.max_per_week:
        start = week_bounds(day)[0]
        if sum(1 for d in days if d >= start) >= meta.max_per_week:
            return True
    if meta.max_per_month:
        start = day.replace(day=1)
        if sum(1 for d in days if d >= start) >= meta.max_per_month:
            return True
    return False


def extra_mural_left(child: ChildProfile, day: date, *, exclude=None) -> Decimal:
    start, end = week_bounds(day)
    ticks = TaskTick.objects.filter(
        child=child,
        status=TaskTick.Status.APPROVED,
        category__measure_meta__track=MeasureMeta.Track.SCHOOL,
        category__measure_meta__school_spoke="extra_mural",
        created_at__date__gte=start,
        created_at__date__lte=end,
    )
    if exclude is not None:
        ticks = ticks.exclude(pk=exclude)
    used = sum((Decimal(value or 0) for value in ticks.values_list("awarded", flat=True)), ZERO)
    return max(Decimal(school_catalogue.EXTRA_MURAL_WEEKLY_CAP) - used, ZERO)


def todays_tasks(competition: Competition, child: ChildProfile) -> list[dict]:
    """Measures due today for a child, with tick state."""

    today = timezone.localdate()
    now = timezone.now()
    week_start, _ = week_bounds(today)
    metas = [
        meta
        for meta in child_measures(child, active_measures(competition))
        if measure_active(meta, child, today)
    ]
    once_ids = [meta.category_id for meta in metas if meta.frequency == MeasureMeta.Frequency.ONCE]
    month_start = today.replace(day=1)
    since = min(week_start, month_start) if any(meta.max_per_month for meta in metas) else week_start
    recent = TaskTick.objects.filter(child=child).filter(
        Q(created_at__date__gte=since - timedelta(days=1)) | Q(category_id__in=once_ids)
    ).order_by("-created_at")
    excused = set()
    extra_left = None
    if any(is_school(meta) for meta in metas):
        from .models import SchoolExcuse

        excused = set(
            SchoolExcuse.objects.filter(child=child, day=today).values_list("category_id", flat=True)
        )
        extra_left = extra_mural_left(child, today)
    by_cat: dict[str, list[TaskTick]] = {}
    for tick in recent:
        by_cat.setdefault(str(tick.category_id), []).append(tick)

    rows = []
    for meta in metas:
        cat = meta.category
        start = _period_start(meta.frequency, today)
        period = [
            tick
            for tick in by_cat.get(str(cat.id), [])
            if timezone.localtime(tick.created_at).date() >= start
        ]
        live = [tick for tick in period if tick.status in LIVE_TICKS]
        cap = _period_cap(meta)
        latest = period[0] if period else None
        shown = live[0] if live else latest
        cooldown_until = None
        if meta.cooldown_minutes and live:
            until = live[0].created_at + timedelta(minutes=meta.cooldown_minutes)
            if until > now:
                cooldown_until = until
        blocked = bool(
            meta.exclusive_group
            and not live
            and _event_taken(child, event_key(meta.exclusive_group, "", today))
        )
        capped = False
        if meta.max_per_week or meta.max_per_month:
            history = [t for t in by_cat.get(str(cat.id), []) if t.status in LIVE_TICKS]
            capped = _over_long_cap(meta, history, today)
        if extra_left is not None and is_school(meta) and meta.school_spoke == "extra_mural":
            capped = capped or extra_left <= 0
        done = len(live) >= cap or blocked or capped
        if capped and not live:
            shown = next((t for t in by_cat.get(str(cat.id), []) if t.status in LIVE_TICKS), shown)
        rows.append(
            {
                "category_id": str(cat.id),
                "code": cat.code,
                "name": cat.name,
                "child_label": meta.child_label or short_label(cat.name),
                "icon": meta.icon,
                "points": str(cat.points),
                "description": cat.description,
                "definition": meta.definition,
                "evidence": meta.evidence,
                "measure_category": meta.measure_category,
                "frequency": meta.frequency,
                "done": done,
                "done_count": len(live),
                "max_per_day": cap,
                "cooldown_until": cooldown_until.isoformat() if cooldown_until else None,
                "blocked": blocked,
                "tick_status": shown.status if shown else None,
                "tick_id": str(shown.id) if shown else None,
                "note": shown.note if shown else "",
                "review_reason": shown.review_reason if shown else "",
                "track": meta.track,
                "school_spoke": meta.school_spoke,
                "no_cost_alternative": meta.no_cost_alternative,
                "approved_by": shown.approved_by if shown else "",
                "witness_label": shown.witness_label if shown else "",
                "excused": cat.id in excused,
            }
        )
    return rows


def _guardians(competition: Competition):
    from apps.accounts.models import User
    from apps.competitions.models import Membership

    ids = set(
        Membership.objects.filter(
            competition=competition, role__in=[Role.OWNER, Role.ADMIN]
        ).values_list("user_id", flat=True)
    )
    if competition.owner_id:
        ids.add(competition.owner_id)
    return list(User.objects.filter(pk__in=ids, is_active=True))


def _notify(users, competition: Competition, kind: str, title: str, body: str, tab: str) -> None:
    from apps.notifications.services import notify_users

    if not users:
        return
    try:
        with transaction.atomic():
            notify_users(
                users,
                kind=kind,
                title=title,
                body=body,
                competition=competition,
                category="score_updates",
                data={
                    "competition_id": str(competition.id),
                    "path": f"/tabs/family/{competition.id}?tab={tab}",
                },
            )
    except Exception:
        logger.exception("Kids notification %s failed", kind)


def _notify_child(child: ChildProfile, kind: str, title: str, body: str) -> None:
    from apps.notifications.models import DeviceToken
    from apps.notifications.services import send_push

    competition = child.participant.competition
    profile = child.participant.managed_by
    guardian_ids = {user.id for user in _guardians(competition)}
    if profile is not None and profile.id not in guardian_ids:
        _notify([profile], competition, kind, title, body, "family")
    token = child.push_token
    if token:
        owner = DeviceToken.objects.filter(token=token, is_active=True).values_list(
            "user_id", flat=True
        ).first()
        if owner is None:
            send_push([token], title, body, {"kind": kind, "path": f"/family/{competition.id}/child"})


@transaction.atomic
def submit_tick(
    *,
    child: ChildProfile,
    category: ScoringCategory,
    note: str = "",
    subject: str = "",
    client_ref: str = "",
    witness=None,
    school_witness=None,
) -> TaskTick:
    competition = child.participant.competition
    child = ChildProfile.objects.select_for_update().select_related("participant").get(pk=child.pk)
    if client_ref:
        repeat = TaskTick.objects.filter(child=child, client_ref=client_ref).first()
        if repeat is not None:
            return repeat
    if category.competition_id != competition.id:
        raise ValidationError({"category": "Measure is not part of this family."})
    if category.code in SYSTEM_CODES:
        raise ValidationError({"category": "That measure cannot be ticked."})
    meta = MeasureMeta.objects.filter(category=category).first()
    if meta and meta.archived:
        raise ValidationError({"category": "This measure is archived."})
    if meta and not applies_to(meta, child):
        raise ValidationError({"category": "This measure is not on your list."})
    if Decimal(category.points or 0) <= 0:
        raise ValidationError({"category": "Measures only add points."})
    note = (note or "").strip()[:280]
    evidence = meta.evidence if meta else MeasureMeta.Evidence.NONE
    adult = witness is not None or school_witness is not None
    if evidence == MeasureMeta.Evidence.PARENT_WITNESSED and not adult:
        raise ValidationError({"category": "A grown-up awards this one when they see it."})
    if evidence == MeasureMeta.Evidence.WITNESS and not adult:
        raise ValidationError({"category": "Your teacher or coach ticks this one."})
    if evidence == MeasureMeta.Evidence.NOTE and not note and not adult:
        raise ValidationError({"note": "Add a short note about what you did."})
    today = timezone.localdate()
    frequency = meta.frequency if meta else MeasureMeta.Frequency.EACH
    if meta and not measure_active(meta, child, today):
        raise ValidationError({"category": "This measure is resting today."})
    if meta and (meta.max_per_week or meta.max_per_month):
        since = min(week_bounds(today)[0], today.replace(day=1))
        history = list(TaskTick.objects.filter(
            child=child, category=category, status__in=LIVE_TICKS, created_at__date__gte=since
        ))
        if _over_long_cap(meta, history, today):
            raise ValidationError({"category": "This measure has reached its limit for now."})
    if is_school(meta) and meta.school_spoke == "extra_mural" and extra_mural_left(child, today) <= 0:
        raise ValidationError({"category": "Extra-mural points are full for this week."})
    existing = list(
        TaskTick.objects.filter(
            child=child,
            category=category,
            status__in=LIVE_TICKS,
            created_at__date__gte=_period_start(frequency, today),
        ).order_by("-created_at")
    )
    if len(existing) >= _period_cap(meta):
        raise ValidationError({"category": "Already ticked for this period."})
    if meta and meta.cooldown_minutes and existing:
        wait = existing[0].created_at + timedelta(minutes=meta.cooldown_minutes)
        if wait > timezone.now():
            raise ValidationError({"category": "Already ticked for this period."})
    key = ""
    if meta and meta.exclusive_group:
        key = event_key(meta.exclusive_group, subject, today)
        if _event_taken(child, key):
            raise ValidationError({"category": "This event has already been counted."})
    tick = TaskTick.objects.create(
        competition=competition,
        child=child,
        category=category,
        note=note,
        event_key=key,
        client_ref=(client_ref or "")[:64],
        witness=school_witness,
        witness_label=school_witness.display_label if school_witness is not None else "",
    )
    if school_witness is not None:
        return approve_tick(tick=tick, user=None, by_witness=True)["tick"]
    if witness is not None:
        return approve_tick(tick=tick, user=witness)["tick"]
    _notify(
        _guardians(competition),
        competition,
        "kids.tick",
        f"{child.participant.name} ticked {category.name}",
        note or "Tap to approve.",
        "approvals",
    )
    return tick


def _rest_day(day: date, school_based: bool) -> bool:
    if not school_based:
        return False
    return day.weekday() >= 5 or not catalogue.in_term(day) or catalogue.is_public_holiday(day)


def _update_streak(child: ChildProfile, day: date | None = None) -> None:
    today = day or timezone.localdate()
    last = child.streak_updated_on
    if last is not None and last >= today:
        return
    if last is None:
        child.streak_days = 1
    else:
        # Weekends and school holidays never break a streak.
        school_based = True
        missed = []
        excused = _excused_days(child, last, today)
        cursor = last + timedelta(days=1)
        while cursor < today and len(missed) < 2:
            if cursor not in excused and not _rest_day(cursor, school_based):
                missed.append(cursor)
            cursor += timedelta(days=1)
        if not missed:
            child.streak_days += 1
        elif len(missed) == 1 and child.streak_freeze_week != week_bounds(missed[0])[0]:
            child.streak_freeze_week = week_bounds(missed[0])[0]
            child.streak_days += 1
        else:
            child.streak_days = 1
    child.streak_days = max(1, child.streak_days)
    child.streak_updated_on = today
    child.save(
        update_fields=["streak_days", "streak_updated_on", "streak_freeze_week", "updated_at"]
    )


def _excused_days(child: ChildProfile, after: date, before: date) -> set[date]:
    from .models import SchoolExcuse

    return set(
        SchoolExcuse.objects.filter(child=child, day__gt=after, day__lt=before).values_list(
            "day", flat=True
        )
    )


def _update_school_streak(child: ChildProfile, day: date) -> None:
    """School-days streak: weekends, holidays and excused days are skipped."""

    last = child.school_streak_updated_on
    if last is not None and last >= day:
        return
    if last is None:
        child.school_streak_days = 1
    else:
        excused = _excused_days(child, last, day)
        missed = []
        cursor = last + timedelta(days=1)
        while cursor < day and len(missed) < 2:
            if cursor not in excused and school_calendar.is_school_day(cursor):
                missed.append(cursor)
            cursor += timedelta(days=1)
        if not missed:
            child.school_streak_days += 1
        elif len(missed) == 1 and child.school_streak_freeze_week != week_bounds(missed[0])[0]:
            child.school_streak_freeze_week = week_bounds(missed[0])[0]
            child.school_streak_days += 1
        else:
            child.school_streak_days = 1
    child.school_streak_days = max(1, child.school_streak_days)
    child.school_streak_updated_on = day
    child.save(update_fields=[
        "school_streak_days", "school_streak_updated_on", "school_streak_freeze_week", "updated_at",
    ])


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
def approve_tick(
    *, tick: TaskTick, user, quantity: Decimal | None = None, by_witness: bool = False
) -> dict:
    locked = TaskTick.objects.select_for_update().get(pk=tick.pk)
    if locked.status != TaskTick.Status.PENDING:
        raise ValidationError({"status": "This tick was already reviewed."})
    child = ChildProfile.objects.select_for_update().select_related("participant").get(
        pk=tick.child_id
    )
    competition = tick.competition
    if tick.event_key and _event_taken(child, tick.event_key, exclude=tick.pk):
        raise ValidationError({"category": "This event has already been counted."})
    qty = quantity if quantity is not None else Decimal("1")
    meta = MeasureMeta.objects.filter(category_id=tick.category_id).first()
    if is_school(meta) and meta.school_spoke == "extra_mural":
        left = extra_mural_left(child, timezone.localtime(tick.created_at).date(), exclude=tick.pk)
        if left <= 0:
            raise ValidationError({"category": "Extra-mural points are full for this week."})
        worth = Decimal(tick.category.points) * qty
        if worth > left:
            qty = (left / Decimal(tick.category.points)).quantize(
                Decimal("0.01"), rounding="ROUND_DOWN"
            )
            if qty <= 0:
                raise ValidationError({"category": "Extra-mural points are full for this week."})
    level_before = level_for_points(competition, child.lifetime_points, child)
    event = award_criterion(
        competition=competition,
        participant=child.participant,
        category=tick.category,
        quantity=qty,
        note=tick.note or tick.category.name,
        user=user,
        pending=False if by_witness else None,
    )
    awarded = Decimal(event.points)
    tick.status = TaskTick.Status.APPROVED
    tick.reviewed_by = user
    tick.approved_by = "witness" if by_witness else "parent"
    tick.reviewed_at = timezone.now()
    tick.score_event_id = event.id
    tick.awarded = awarded
    child.lifetime_points = Decimal(child.lifetime_points or 0) + awarded
    level_after = level_for_points(competition, child.lifetime_points, child)
    child.level_key = str(level_after.get("key") or child.level_key)
    child.save(update_fields=["lifetime_points", "level_key", "updated_at"])
    ticked_on = timezone.localtime(tick.created_at).date()
    _update_streak(child, ticked_on)
    if is_school(meta) and school_calendar.in_term(ticked_on):
        _update_school_streak(child, ticked_on)
    badges = _evaluate_badges(child)
    celebrate = _celebrate_payload(
        child=child,
        awarded=awarded,
        level_before=level_before,
        level_after=level_after,
        badges=badges,
    )
    tick.celebrate = celebrate
    tick.celebration_seen = False
    tick.save(
        update_fields=[
            "status", "reviewed_by", "approved_by", "reviewed_at", "score_event_id", "awarded",
            "celebrate", "celebration_seen", "updated_at",
        ]
    )
    _notify_child(
        child,
        "kids.approved",
        f"{tick.witness_label} ticked this: {tick.category.name}" if by_witness
        else f"Counted: {tick.category.name}",
        f"+{_fmt(awarded)} points",
    )
    return {
        "tick": tick,
        "event_id": str(event.id),
        "awarded": str(awarded),
        "celebrate": celebrate,
    }


def _fmt(value) -> str:
    number = Decimal(str(value or 0))
    return str(int(number)) if number == number.to_integral_value() else str(number.normalize())


@transaction.atomic
def reject_tick(*, tick: TaskTick, user, reason: str = "") -> TaskTick:
    locked = TaskTick.objects.select_for_update().get(pk=tick.pk)
    if locked.status != TaskTick.Status.PENDING:
        raise ValidationError({"status": "This tick was already reviewed."})
    tick.status = TaskTick.Status.REJECTED
    tick.reviewed_by = user
    tick.reviewed_at = timezone.now()
    tick.review_reason = (reason or "").strip()[:280]
    tick.save(
        update_fields=["status", "reviewed_by", "reviewed_at", "review_reason", "updated_at"]
    )
    _notify_child(
        tick.child,
        "kids.rejected",
        f"Not this time: {tick.category.name}",
        tick.review_reason or "Ask a grown-up what to try next.",
    )
    return tick


RETRACT_WINDOW = timedelta(hours=24)


@transaction.atomic
def retract_tick(*, tick: TaskTick, user, reason: str) -> TaskTick:
    from apps.standings.services import refresh_standings

    reason = (reason or "").strip()[:280]
    if not reason:
        raise ValidationError({"reason": "Say why this award is being taken back."})
    locked = TaskTick.objects.select_for_update().get(pk=tick.pk)
    if locked.status != TaskTick.Status.APPROVED:
        raise ValidationError({"status": "Only an approved award can be taken back."})
    if not locked.reviewed_at or timezone.now() - locked.reviewed_at > RETRACT_WINDOW:
        raise ValidationError({"status": "Awards can only be taken back within 24 hours."})
    child = ChildProfile.objects.select_for_update().select_related("participant").get(
        pk=tick.child_id
    )
    event = ScoreEvent.objects.filter(pk=tick.score_event_id).select_related("fixture").first()
    points = Decimal(event.points) if event else Decimal(tick.awarded or 0)
    if child_balance(child) - reserved_points(child) < points:
        raise ValidationError({"status": "These points have already been spent."})
    if event is not None:
        event.fixture.delete()
        refresh_standings(tick.competition)
    tick.status = TaskTick.Status.RETRACTED
    tick.review_reason = reason
    tick.reviewed_by = user
    tick.reviewed_at = timezone.now()
    tick.score_event_id = None
    tick.celebration_seen = True
    tick.save(
        update_fields=[
            "status", "review_reason", "reviewed_by", "reviewed_at", "score_event_id",
            "celebration_seen", "updated_at",
        ]
    )
    _sync_lifetime(child)
    _notify_child(child, "kids.retracted", f"Not this time: {tick.category.name}", reason)
    if tick.witness_id:
        from .witness import tell_witness_retracted

        tell_witness_retracted(tick, reason)
    return tick


def reward_pricing(competition: Competition, cost, income: Decimal | None = None) -> dict:
    income = income if income is not None else board_income(competition)
    cost = Decimal(str(cost or 0))
    weeks = float(cost / income) if income > 0 else 0.0
    return {
        "weeks": round(weeks, 2),
        "min": int(income * Decimal("0.3")),
        "max": int(income * 3),
        "needs_saving_goal": weeks > 3,
    }


def create_reward(
    *,
    competition: Competition,
    name: str,
    cost: Decimal | str | float,
    kind: str = Reward.Kind.OTHER,
    description: str = "",
    max_per_week: int | None = None,
    saving_goal: bool = False,
) -> Reward:
    require_kids(competition)
    name = (name or "").strip()
    if not name:
        raise ValidationError({"name": "Enter a reward name."})
    value = Decimal(str(cost))
    if value <= 0:
        raise ValidationError({"cost": "A reward must cost more than 0 points."})
    return Reward.objects.create(
        competition=competition,
        name=name,
        cost=value,
        kind=kind or Reward.Kind.OTHER,
        description=(description or "").strip(),
        display_order=competition.kids_rewards.count(),
        max_per_week=max_per_week,
        saving_goal=bool(saving_goal) or reward_pricing(competition, value)["needs_saving_goal"],
    )


def reserved_points(child: ChildProfile) -> Decimal:
    costs = Redemption.objects.filter(child=child, status=Redemption.Status.PENDING).values_list(
        "reward__cost", flat=True
    )
    return sum((Decimal(cost) for cost in costs), ZERO)


@transaction.atomic
def request_redemption(*, child: ChildProfile, reward: Reward, note: str = "") -> Redemption:
    if not reward.active:
        raise ValidationError({"reward": "This reward is not available."})
    if reward.competition_id != child.participant.competition_id:
        raise ValidationError({"reward": "Reward is not part of this family."})
    child = ChildProfile.objects.select_for_update().select_related("participant").get(pk=child.pk)
    if Redemption.objects.filter(
        child=child, reward=reward, status=Redemption.Status.PENDING
    ).exists():
        raise ValidationError({"reward": "Already requested. Waiting for a parent."})
    balance = child_balance(child) - reserved_points(child)
    if balance < reward.cost:
        raise ValidationError({"reward": f"Not enough points. Balance is {_fmt(balance)}."})
    if reward.max_per_week:
        start, _ = week_bounds()
        used = Redemption.objects.filter(
            child=child,
            reward=reward,
            status__in=[Redemption.Status.PENDING, Redemption.Status.APPROVED],
            created_at__date__gte=start,
        ).count()
        if used >= reward.max_per_week:
            raise ValidationError({"reward": "That reward is used up for this week."})
    redemption = Redemption.objects.create(
        competition=reward.competition,
        child=child,
        reward=reward,
        note=(note or "").strip()[:280],
    )
    _notify(
        _guardians(reward.competition),
        reward.competition,
        "kids.redeem",
        f"{child.participant.name} asked for {reward.name}",
        f"{_fmt(reward.cost)} points",
        "approvals",
    )
    return redemption


@transaction.atomic
def approve_redemption(*, redemption: Redemption, user) -> Redemption:
    locked = Redemption.objects.select_for_update().get(pk=redemption.pk)
    if locked.status != Redemption.Status.PENDING:
        raise ValidationError({"status": "Already reviewed."})
    child = ChildProfile.objects.select_for_update().select_related("participant").get(
        pk=redemption.child_id
    )
    competition = redemption.competition
    cost = Decimal(redemption.reward.cost)
    balance = child_balance(child)
    if cost <= 0 or balance < cost:
        raise ValidationError({"reward": "Child no longer has enough points."})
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


@transaction.atomic
def score_exam_percent(
    *,
    child: ChildProfile,
    percent: Decimal | float | str,
    subject: str = "",
    user,
    taken_on: date | None = None,
) -> dict:
    """Award points from exam % using bands + optional improvement bonus."""

    competition = child.participant.competition
    require_kids(competition)
    child = ChildProfile.objects.select_for_update().select_related("participant").get(pk=child.pk)
    pct = Decimal(str(percent))
    if pct < 0 or pct > 100:
        raise ValidationError({"percent": "Enter a percentage between 0 and 100."})
    subject = (subject or "").strip()
    day = taken_on or timezone.localdate()
    key = event_key(EXAM_GROUP, subject, day)
    if any(
        _same_event(key, row)
        for row in ExamResult.objects.filter(child=child, taken_on=day).values_list(
            "event_key", flat=True
        )
    ):
        raise ValidationError({"subject": "This exam has already been scored for that day."})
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
    previous = ExamResult.objects.filter(child=child)
    if subject:
        previous = previous.filter(subject__iexact=subject)
    prior_row = previous.order_by("-taken_on", "-created_at").first()
    prior = Decimal(prior_row.percent) if prior_row else None
    if prior is None and not ExamResult.objects.filter(child=child).exists():
        last = (
            ScoreEvent.objects.filter(side__participant=child.participant, note__startswith="Exam:")
            .order_by("-created_at")
            .first()
        )
        if last is not None:
            # Parse prior % from note "Exam: 72% · Maths"
            try:
                prior = Decimal(str(last.note).split("%")[0].split()[-1])
            except Exception:
                prior = None
    if prior is not None and pct > prior:
        bonus = improvement_cfg

    # One award per event: resolve a matching outcome measure instead of stacking.
    already = ZERO
    resolved = []
    for tick in TaskTick.objects.filter(
        child=child,
        status__in=LIVE_TICKS,
        event_key__startswith=f"{EXAM_GROUP}:",
        event_key__endswith=f":{day.isoformat()}",
    ):
        if not _same_event(key, tick.event_key):
            continue
        if tick.status == TaskTick.Status.PENDING:
            tick.status = TaskTick.Status.REJECTED
            tick.review_reason = "the exam mark already covers this test"
            tick.reviewed_by = user
            tick.reviewed_at = timezone.now()
            tick.save(
                update_fields=["status", "review_reason", "reviewed_by", "reviewed_at", "updated_at"]
            )
        else:
            already += Decimal(tick.awarded or tick.category.points)
        resolved.append(str(tick.id))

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
    level_before = level_for_points(competition, child.lifetime_points, child)
    note = f"Exam: {pct}% · {subject or band.label}"
    total_qty = max(points + bonus - already, ZERO)
    event = None
    awarded = ZERO
    if total_qty > 0:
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
    level_after = level_for_points(competition, child.lifetime_points, child)
    child.level_key = str(level_after.get("key") or child.level_key)
    child.save(update_fields=["lifetime_points", "level_key", "updated_at"])
    badges = _evaluate_badges(child)
    celebrate = _celebrate_payload(
        child=child,
        awarded=awarded,
        level_before=level_before,
        level_after=level_after,
        badges=badges,
    )
    ExamResult.objects.create(
        competition=competition,
        child=child,
        subject=subject,
        percent=pct,
        taken_on=day,
        event_key=key,
        awarded=awarded,
        score_event_id=event.id if event else None,
        celebrate=celebrate,
        track=MeasureMeta.Track.SCHOOL if child.school_track else MeasureMeta.Track.HOME,
        band_label=band.label,
    )
    _notify_child(
        child, "kids.exam", f"Exam counted: {subject or 'your mark'}", f"+{_fmt(awarded)} points"
    )
    return {
        "band": band.label,
        "band_points": str(points),
        "improvement_bonus": str(bonus),
        "awarded": str(awarded),
        "event_id": str(event.id) if event else None,
        "event_key": key,
        "resolved_ticks": resolved,
        "celebrate": celebrate,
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


def _wheel_targets(child: ChildProfile, keys: list[str], weeks: Decimal = Decimal(1)) -> dict:
    measures = [meta for meta in child_measures(child) if not is_school(meta)]
    income = expected_income(child, measures)
    goal = _goal_target(child, income)
    floor = max(income, goal) / Decimal(max(len(keys), 1))
    if floor <= 0:
        floor = Decimal(str(catalogue.band_income(board_band(child.participant.competition)))) / 4
    targets = {key: ZERO for key in keys}
    for meta in measures:
        if meta.measure_category in targets:
            targets[meta.measure_category] += measure_income(meta)
    return {key: max(value, floor) * weeks for key, value in targets.items()}


def _wheel_slices(
    events, competition: Competition | None = None, targets: dict | None = None
) -> list[dict]:
    """Earned points per measure group, each against this child's own target.

    Only points earned count: spending on rewards is not growth going backwards.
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
        if is_school(meta):
            continue
        key = meta.measure_category if meta and meta.measure_category in known else "other"
        buckets[key] = buckets.get(key, ZERO) + points
    targets = targets or {}
    fallback = max(targets.values(), default=ZERO)
    slices = []
    for key, value in buckets.items():
        if key == "other" and value == ZERO:
            continue
        target = targets.get(key) or fallback
        percent = min(100, round(float(value / target) * 100)) if target > 0 else 0
        slices.append(
            {
                "key": key,
                "label": known.get(key, "Other"),
                "points": str(value),
                "target": str(target.quantize(Decimal("1")) if target else 0),
                "percent": percent,
            }
        )
    return slices


def _events_between(child: ChildProfile, start: date, end: date):
    return ScoreEvent.objects.filter(
        side__participant=child.participant,
        # A corrected award is replaced by the event that supersedes it.
        superseded_by__isnull=True,
        created_at__date__gte=start,
        created_at__date__lte=end,
    ).select_related("scoring_category", "scoring_category__measure_meta")


def growth_wheel(child: ChildProfile, start: date | None = None, end: date | None = None) -> list[dict]:
    """This week's points per measure group, against the child's own weekly target."""

    competition = child.participant.competition
    if start is None or end is None:
        start, end = week_bounds()
    weeks = Decimal(max(1, round(((end - start).days + 1) / 7)))
    keys = [key for key, _ in _wheel_categories(competition)]
    events = list(_events_between(child, start, end))
    if any(event.scoring_category and event.scoring_category.code == EXAM_CODE for event in events):
        school_exams = set(
            ExamResult.objects.filter(child=child, track=MeasureMeta.Track.SCHOOL).values_list(
                "score_event_id", flat=True
            )
        )
        events = [event for event in events if event.id not in school_exams]
    return _wheel_slices(events, competition, _wheel_targets(child, keys, weeks))


def level_progress(
    competition: Competition, points: Decimal | float | int, child: ChildProfile | None = None
) -> dict:
    """Where a child stands between their current level and the next one."""

    total = Decimal(str(points or 0))
    levels = sorted(
        levels_for(competition, child), key=lambda row: Decimal(str(row.get("min_points") or 0))
    )
    current = level_for_points(competition, total, child)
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


def _goal_is_auto(goal) -> bool:
    if not isinstance(goal, dict) or not goal:
        return True
    if goal.get("auto"):
        return True
    if goal.get("manual"):
        return False
    # Goals saved before v2 were typed in by a parent; keep any real value.
    return not goal.get("target_points")


def _auto_goal(income: Decimal) -> int:
    return round(float(income) * catalogue.GOAL_SHARE)


def _goal_target(child: ChildProfile, income: Decimal | None = None) -> Decimal:
    goal = child.weekly_goal or {}
    if _goal_is_auto(goal):
        return Decimal(_auto_goal(expected_income(child) if income is None else income))
    return Decimal(str(goal.get("target_points") or 0))


def refresh_goal(child: ChildProfile, measures: list[MeasureMeta] | None = None) -> None:
    goal = child.weekly_goal or {}
    if not _goal_is_auto(goal):
        return
    updated = {
        "target_points": _auto_goal(expected_income(child, measures)),
        "label": (goal.get("label") if isinstance(goal, dict) else "") or "Weekly goal",
        "auto": True,
    }
    if updated != goal:
        child.weekly_goal = updated
        child.save(update_fields=["weekly_goal", "updated_at"])


def refresh_goals(competition: Competition) -> None:
    measures = active_measures(competition)
    for child in ChildProfile.objects.filter(participant__competition=competition).select_related(
        "participant"
    ):
        refresh_goal(child, measures)


def weekly_goal_progress(child: ChildProfile) -> dict:
    goal = child.weekly_goal if isinstance(child.weekly_goal, dict) else {}
    income = expected_income(child)
    target = _goal_target(child, income)
    start, end = week_bounds()
    events = ScoreEvent.objects.filter(
        side__participant=child.participant,
        superseded_by__isnull=True,
        created_at__date__gte=start,
        created_at__date__lte=end,
    ).select_related("scoring_category")
    earned = ZERO
    for event in events:
        pts = Decimal(event.points or 0)
        if pts > 0:
            earned += pts
    auto = _goal_is_auto(goal)
    warning = ""
    if not auto and income > 0 and target > 0:
        share = target / income
        if share < Decimal("0.3"):
            warning = f"This goal is low. About {_auto_goal(income)} fits these measures."
        elif share > 1:
            warning = f"This goal is more than these measures can earn in a week ({_fmt(income)})."
    return {
        "label": goal.get("label") or "Weekly goal",
        "target_points": _fmt(target),
        "earned_points": str(earned),
        "progress": float(earned / target) if target > 0 else 0.0,
        "week_start": start.isoformat(),
        "week_end": end.isoformat(),
        "auto": auto,
        "expected_income": _fmt(income),
        "suggested": str(_auto_goal(income)),
        "warning": warning,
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
    level = level_for_points(child.participant.competition, earned, child)
    child.level_key = str(level.get("key") or child.level_key)
    child.save(update_fields=["lifetime_points", "level_key", "updated_at"])


def _pending_celebration(child: ChildProfile) -> dict | None:
    rows = [
        (row.reviewed_at, {**row.celebrate, "witness_label": row.witness_label}, row.category.name)
        for row in TaskTick.objects.filter(
            child=child, status=TaskTick.Status.APPROVED, celebration_seen=False,
            celebrate__isnull=False,
        ).select_related("category")
    ] + [
        (row.created_at, row.celebrate, row.subject or "Exam")
        for row in ExamResult.objects.filter(
            child=child, celebration_seen=False, celebrate__isnull=False
        )
    ]
    if not rows:
        return None
    rows.sort(key=lambda item: item[0])
    latest = dict(rows[-1][1])
    latest["awarded"] = str(sum((Decimal(str(item[1].get("awarded") or 0)) for item in rows), ZERO))
    latest["level_up"] = any(item[1].get("level_up") for item in rows)
    latest["badges"] = [badge for item in rows for badge in item[1].get("badges") or []]
    latest["count"] = len(rows)
    latest["measure"] = rows[-1][2]
    latest["measures"] = [item[2] for item in rows][-3:]
    return latest


def mark_celebrations_seen(child: ChildProfile) -> None:
    TaskTick.objects.filter(child=child, celebration_seen=False, celebrate__isnull=False).update(
        celebration_seen=True
    )
    ExamResult.objects.filter(child=child, celebration_seen=False).update(celebration_seen=True)


def child_dashboard(child: ChildProfile) -> dict:
    competition = child.participant.competition
    balance = child_balance(child)
    wheel = growth_wheel(child)
    _sync_lifetime(child)
    level = level_for_points(competition, child.lifetime_points, child)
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
    goal = weekly_goal_progress(child)
    from .school import school_summary
    return {
        "child_id": str(child.id),
        "participant_id": str(child.participant_id),
        "user_id": str(profile.id) if profile else None,
        "avatar_url": "",
        "has_profile": bool(profile),
        "name": child.participant.name,
        "age": child.age,
        "grade": child.grade,
        "band": catalogue.band_for_age(child.age) or board_band(competition),
        "balance": str(balance),
        "available": str(max(balance - reserved_points(child), ZERO)),
        "lifetime_points": str(child.lifetime_points),
        "level": level,
        "level_progress": level_progress(competition, child.lifetime_points, child),
        "pending_reward_ids": pending_rewards,
        "streak_days": child.streak_days,
        "streak_freeze_used": child.streak_freeze_week == week_bounds()[0],
        "growth_wheel": wheel,
        **school_summary(child),
        "weekly_goal": goal,
        "expected_income": goal["expected_income"],
        "badges": badges,
        "has_pin": bool(child.pin_hash),
        "pin_kind": child.pin_kind,
        "device_lock": child.device_lock,
        "language": child.language,
        "celebrate": _pending_celebration(child),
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
        from .school import school_wheel

        wheel = growth_wheel(kid, start, end)
        school = school_wheel(kid, start, end)
        by_cat: dict[str, Decimal] = {row["key"]: Decimal(row["points"]) for row in wheel}
        total = sum(by_cat.values(), ZERO) + sum((Decimal(row["points"]) for row in school), ZERO)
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
            "school_wheel": school,
            "streak_days": kid.streak_days,
            "level": level_for_points(competition, kid.lifetime_points, kid),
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
        "band": board_band(competition),
        "board_income": _fmt(board_income(competition)),
        "term_prompt": catalogue.term_end_prompt(timezone.localdate()),
        "school_prompt": _school_prompt(children),
    }


def _school_prompt(children: list[dict]) -> dict | None:
    if not any(row.get("school_track") for row in children):
        return None
    term = school_calendar.term_end_prompt(timezone.localdate())
    return term.payload() if term else None


def approve_all(competition: Competition, user) -> dict:
    approved, failed, total = 0, [], ZERO
    for tick in TaskTick.objects.filter(
        competition=competition, status=TaskTick.Status.PENDING
    ).select_related("child__participant", "category", "competition").order_by("created_at"):
        try:
            result = approve_tick(tick=tick, user=user)
        except ValidationError:
            failed.append(str(tick.id))
            continue
        approved += 1
        total += Decimal(result["awarded"])
    for redemption in Redemption.objects.filter(
        competition=competition, status=Redemption.Status.PENDING
    ).select_related("reward", "competition").order_by("created_at"):
        try:
            approve_redemption(redemption=redemption, user=user)
        except ValidationError:
            failed.append(str(redemption.id))
            continue
        approved += 1
    return {"approved": approved, "awarded": str(total), "failed": failed}


def catalogue_payload(competition: Competition) -> dict:
    band = board_band(competition)
    return {
        "preset_version": catalogue.PRESET_VERSION,
        "band": band,
        "effort_tiers": [{"key": key, **row} for key, row in catalogue.EFFORT_TIERS.items()],
        "bands": [
            {
                "key": key,
                "label": row["label"],
                "min_age": row["min_age"],
                "max_age": row["max_age"],
                "measures": row["measures"],
                "weekly_income": round(catalogue.band_income(key)),
            }
            for key, row in catalogue.BANDS.items()
        ],
        "templates": [
            {"key": key, "label": row["label"], "measures": row["measures"]}
            for key, row in catalogue.TEMPLATES.items()
        ],
        "optional_measures": catalogue.OPTIONAL_MEASURES,
        "reward_ideas": catalogue.reward_ideas(band),
    }


def build_term_report(competition: Competition, child: ChildProfile | None = None) -> dict:
    today = timezone.localdate()
    number, start, end = catalogue.current_term(today)
    children = (
        [child]
        if child is not None
        else list(
            ChildProfile.objects.filter(participant__competition=competition)
            .select_related("participant")
            .order_by("participant__name")
        )
    )
    upto = max(end, today)
    rows = []
    for kid in children:
        marks = ExamResult.objects.filter(child=kid, taken_on__gte=start, taken_on__lte=upto)
        joined = max(start, timezone.localtime(kid.created_at).date())
        wheel = growth_wheel(kid, min(joined, today), today)
        rows.append(
            {
                "child_id": str(kid.id),
                "name": kid.participant.name,
                "marks": [
                    {
                        "subject": row.subject or "Exam",
                        "percent": _fmt(row.percent),
                        "taken_on": row.taken_on.isoformat(),
                        "awarded": _fmt(row.awarded),
                    }
                    for row in marks.order_by("subject", "taken_on")
                ],
                "growth_wheel": wheel,
                "total_points": str(sum((Decimal(item["points"]) for item in wheel), ZERO)),
                "level": level_for_points(competition, kid.lifetime_points, kid),
            }
        )
    return {
        "term": number,
        "label": f"Term {number} report",
        "term_start": start.isoformat(),
        "term_end": end.isoformat(),
        "children": rows,
    }


DIGEST_HOUR = 19


def send_evening_digests(now=None) -> int:
    """One fixed evening summary for each family's guardians."""

    from zoneinfo import ZoneInfo

    from apps.notifications.models import Notification

    moment = (now or timezone.now()).astimezone(ZoneInfo("Africa/Johannesburg"))
    if moment.hour < DIGEST_HOUR:
        return 0
    day_start = moment.replace(hour=0, minute=0, second=0, microsecond=0)
    board_ids = set(
        TaskTick.objects.filter(status=TaskTick.Status.PENDING).values_list(
            "competition_id", flat=True
        )
    ) | set(
        Redemption.objects.filter(status=Redemption.Status.PENDING).values_list(
            "competition_id", flat=True
        )
    )
    sent = 0
    for competition in Competition.objects.alive().filter(pk__in=board_ids):
        if _is_demo_board(competition):
            continue
        if Notification.objects.filter(
            competition=competition, kind="kids.digest", created_at__gte=day_start
        ).exists():
            continue
        ticks = TaskTick.objects.filter(competition=competition, status=TaskTick.Status.PENDING).count()
        redemptions = list(
            Redemption.objects.filter(
                competition=competition, status=Redemption.Status.PENDING
            ).select_related("reward")
        )
        count = ticks + len(redemptions)
        if not count:
            continue
        body = f"{count} thing{'s' if count != 1 else ''} to approve"
        rands = sum(_rand_value(row.reward) for row in redemptions)
        if rands:
            body += f" · R{rands} waiting in the shop"
        elif redemptions:
            body += f" · {len(redemptions)} waiting in the shop"
        _notify(_guardians(competition), competition, "kids.digest", competition.name, body, "approvals")
        sent += 1
    return sent


def _rand_value(reward: Reward) -> int:
    import re

    if reward.kind != Reward.Kind.RAND:
        return 0
    match = re.search(r"R\s?(\d+)", f"{reward.name} {reward.description}")
    return int(match.group(1)) if match else 0
