"""Workplace KPI business rules: bootstrap, log, approve, clock, reports."""

from __future__ import annotations

import secrets
from datetime import time, timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import Count, Sum
from django.utils import timezone
from django.utils.text import slugify
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.competitions.models import Competition, Participant
from apps.core.permissions import Role, has_at_least, role_in

from .defaults import DEFAULT_TEMPLATE, PRESET_KEY, TEMPLATE_KEY
from .models import (
    AuditEvent,
    Badge,
    Challenge,
    ChallengeTemplate,
    ClockEvent,
    Criterion,
    CriterionCategory,
    CriterionChangeLog,
    EvidenceKind,
    Milestone,
    PointsEntry,
    ReviewStatus,
)
from .scoring import (
    approved_total,
    category_totals,
    money,
    points_for_criterion,
    quantity_used_in_period,
    unlock_badges,
    unlock_milestones,
)


def default_template() -> ChallengeTemplate:
    """Return the shipped Workplace KPI template, kept in sync with defaults.py."""

    template, created = ChallengeTemplate.objects.get_or_create(
        key=TEMPLATE_KEY,
        defaults={
            "name": DEFAULT_TEMPLATE["name"],
            "description": DEFAULT_TEMPLATE["description"],
            "config": DEFAULT_TEMPLATE,
            "is_default": True,
        },
    )
    if not created and template.is_default:
        # New criteria land in code first; refresh the default row so creates
        # always bootstrap the current measure set.
        template.name = DEFAULT_TEMPLATE["name"]
        template.description = DEFAULT_TEMPLATE["description"]
        template.config = DEFAULT_TEMPLATE
        template.save(update_fields=["name", "description", "config", "updated_at"])
    return template


def is_workplace(competition: Competition) -> bool:
    return (competition.settings_json or {}).get("preset") == PRESET_KEY


def challenge_for(competition: Competition) -> Challenge:
    challenge = Challenge.objects.filter(competition=competition).first()
    if challenge is None:
        if not is_workplace(competition):
            raise ValidationError(
                {"competition": "This competition is not a Workplace KPI Challenge."}
            )
        challenge = bootstrap_challenge(competition)
    return challenge


def membership_role(competition: Competition, user) -> str | None:
    return role_in(competition, user)


def require_member(competition: Competition, user):
    role = role_in(competition, user)
    if role is None and not (user and user.is_staff):
        raise PermissionDenied("Join this competition to continue.")
    return role or Role.OWNER


def require_manager(competition: Competition, user):
    role = require_member(competition, user)
    challenge = Challenge.objects.filter(competition=competition).first()
    if challenge and challenge.assessors.filter(pk=user.pk).exists():
        return role
    if not has_at_least(competition, user, Role.ADMIN) and not (user and user.is_staff):
        raise PermissionDenied("Only organisers, admins or assessors can do that.")
    return role


def require_organiser(competition: Competition, user):
    require_member(competition, user)
    if not has_at_least(competition, user, Role.ADMIN) and not (user and user.is_staff):
        raise PermissionDenied("Only organisers can change this challenge.")
    return role_in(competition, user) or Role.OWNER


def participant_for_user(competition: Competition, user) -> Participant | None:
    return (
        Participant.objects.filter(competition=competition, managed_by=user, is_active=True)
        .order_by("created_at")
        .first()
    )


@transaction.atomic
def bootstrap_challenge(
    competition: Competition, template: ChallengeTemplate | None = None
) -> Challenge:
    """Copy the Workplace KPI template into the competition. Safe to run twice."""

    template = template or default_template()
    config = template.config or DEFAULT_TEMPLATE
    challenge, created = Challenge.objects.get_or_create(
        competition=competition,
        defaults={
            "template": template,
            "season": config.get("season", Challenge.Season.QUARTERLY),
            "checkpoint": config.get("checkpoint", "monthly"),
            "mode": config.get("default_mode", Challenge.Mode.INDIVIDUAL),
            "hours_weekly_cap": config.get("hours_weekly_cap", 10),
            "shoutout_giver_weekly_limit": config.get("shoutout_giver_weekly_limit", 5),
            "leaderboard_mode": config.get("leaderboard_mode", Challenge.LeaderboardMode.ALL),
            "office_qr_token": secrets.token_urlsafe(18),
            "workday_start": time(8, 0),
            "workday_end": time(17, 0),
            "starts_on": competition.starts_on,
        },
    )
    for index, item in enumerate(config.get("milestones") or []):
        Milestone.objects.get_or_create(
            challenge=challenge,
            key=item["key"],
            defaults={
                "name": item["name"],
                "points": int(item["points"]),
                "reward": item.get("reward", ""),
                "icon": item.get("icon", "trophy-outline"),
                "display_order": index,
            },
        )

    category_map: dict[str, CriterionCategory] = {}
    for index, cat in enumerate(config.get("categories") or []):
        category, _ = CriterionCategory.objects.get_or_create(
            challenge=challenge,
            key=cat["key"],
            defaults={
                "name": cat["name"],
                "description": cat.get("description", ""),
                "icon": cat.get("icon", ""),
                "display_order": index,
            },
        )
        category_map[cat["key"]] = category
        for c_index, row in enumerate(cat.get("criteria") or []):
            Criterion.objects.get_or_create(
                category=category,
                key=row["key"],
                defaults={
                    "name": row["name"],
                    "description": row.get("description", ""),
                    "icon": row.get("icon", ""),
                    "scoring_type": row.get("scoring_type", "occurrence"),
                    "points": row.get("points", 0),
                    "unit": row.get("unit", ""),
                    "period_limit": row.get("period_limit"),
                    "period": row.get("period", ""),
                    "limit_scope": row.get("limit_scope", ""),
                    "bands": row.get("bands") or [],
                    "rating_map": row.get("rating_map") or {},
                    "streak_periods": row.get("streak_periods"),
                    "evidence": row.get("evidence", "none"),
                    "logged_by": row.get("logged_by") or ["self"],
                    "deduction": bool(row.get("deduction")),
                    "display_order": c_index,
                    "is_active": bool(row.get("active", True)),
                },
            )

    for index, badge in enumerate(config.get("category_badges") or []):
        Badge.objects.get_or_create(
            challenge=challenge,
            key=badge["key"],
            defaults={
                "name": badge["name"],
                "description": badge.get("description", ""),
                "icon": badge.get("icon", ""),
                "category": category_map.get(badge.get("category_key")),
                "metric": badge.get("metric", ""),
                "value": badge.get("value", 0),
                "display_order": index,
            },
        )

    settings = dict(competition.settings_json or {})
    settings["workplace"] = {
        "template": template.key,
        "season": challenge.season,
        "mode": challenge.mode,
    }
    from apps.competitions.presets import workplace_measures

    measures = workplace_measures()
    if created or not settings.get("score_types"):
        settings["score_types"] = measures
    settings.setdefault("scoring_locked", False)
    settings.setdefault("locked", False)
    settings["lock_when_started"] = False
    competition.settings_json = settings
    competition.save(update_fields=["settings_json", "updated_at"])
    ensure_kpi_scoring_categories(competition, measures=measures)
    return challenge


def ensure_kpi_scoring_categories(competition: Competition, measures: list | None = None) -> int:
    """Make sure Setup has ScoringCategory rows for every KPI measure. Returns added count."""

    from apps.competitions.models import ScoringCategory
    from apps.competitions.presets import _categories, workplace_measures

    preset = (competition.settings_json or {}).get("preset")
    if preset not in {PRESET_KEY, "kpi"}:
        return 0
    rows = _categories(measures if measures is not None else workplace_measures())
    added = 0
    for index, item in enumerate(rows):
        _, created = ScoringCategory.objects.get_or_create(
            competition=competition,
            code=item["code"],
            defaults={
                "name": item["name"],
                "description": item.get("description", ""),
                "points": item["points"],
                "affects_score": item.get("affects_score", True),
                "display_order": index,
                "measure_group": item.get("measure_group") or "",
            },
        )
        if created:
            added += 1
    return added


def audit(challenge, actor, action: str, **detail):
    AuditEvent.objects.create(
        challenge=challenge,
        actor=actor if getattr(actor, "is_authenticated", False) else None,
        action=action,
        detail={k: v for k, v in detail.items() if k not in {"participant", "entry"}},
        participant=detail.get("participant"),
        entry=detail.get("entry"),
    )


def _can_log(criterion: Criterion, role: str | None, as_peer: bool, as_self: bool) -> bool:
    allowed = set(criterion.logged_by or [])
    privileged = role in {Role.ADMIN, Role.OWNER}
    if "system" in allowed and privileged:
        return True
    if as_self and "self" in allowed:
        return True
    if as_peer and "peer" in allowed:
        return True
    if privileged and ("manager" in allowed or "assessor" in allowed):
        return True
    return False


@transaction.atomic
def log_entry(
    *,
    challenge: Challenge,
    actor,
    participant: Participant,
    criterion: Criterion,
    quantity: Decimal = Decimal("1"),
    note: str = "",
    evidence_url: str = "",
    evidence_media=None,
    rating_value: Decimal | None = None,
    band_score: Decimal | None = None,
    occurred_on=None,
    team_participant: Participant | None = None,
) -> PointsEntry:
    if criterion.is_archived or not criterion.is_active:
        raise ValidationError({"criterion": "That criterion is archived or inactive."})
    if criterion.category.challenge_id != challenge.id:
        raise ValidationError({"criterion": "Criterion is not part of this challenge."})
    if participant.competition_id != challenge.competition_id:
        raise ValidationError({"participant": "Person is not in this competition."})

    role = membership_role(challenge.competition, actor)
    as_self = participant.managed_by_id == getattr(actor, "id", None)
    as_peer = not as_self
    if not _can_log(criterion, role, as_peer=as_peer, as_self=as_self):
        if challenge.assessors.filter(pk=getattr(actor, "id", None)).exists() and "assessor" in (
            criterion.logged_by or []
        ):
            pass
        else:
            raise PermissionDenied("You cannot log this criterion.")

    quantity = money(quantity)
    if quantity <= 0 and not criterion.deduction:
        raise ValidationError({"quantity": "Enter a positive quantity."})

    # Weekly hours cap for early/late unit criteria.
    if criterion.key in {"early-arrival", "late-departure"} and criterion.period == "week":
        used = quantity_used_in_period(
            criterion=criterion, participant_id=participant.id, giver_id=None
        )
        cap = Decimal(challenge.hours_weekly_cap or criterion.period_limit or 10)
        if used + quantity > cap:
            raise ValidationError(
                {
                    "quantity": (
                        f"Weekly hours cap is {cap}. {used} already approved this week."
                    )
                }
            )

    if criterion.period_limit is not None and criterion.period:
        used = quantity_used_in_period(
            criterion=criterion,
            participant_id=participant.id,
            giver_id=actor.id if criterion.limit_scope == "giver" else None,
        )
        if used + quantity > money(criterion.period_limit):
            raise ValidationError(
                {
                    "quantity": (
                        f"Period limit is {criterion.period_limit} per {criterion.period}."
                    )
                }
            )

    points = points_for_criterion(
        criterion,
        quantity=quantity,
        rating_value=rating_value,
        band_score=band_score,
    )
    # Evidence or peer claims wait in the manager queue. Organisers may auto-approve
    # none/system items they log themselves.
    organiser = role in {Role.ADMIN, Role.OWNER} or challenge.assessors.filter(
        pk=getattr(actor, "id", None)
    ).exists()
    needs_queue = criterion.evidence in {
        EvidenceKind.ASSESSOR,
        EvidenceKind.PHOTO,
        EvidenceKind.FILE,
        EvidenceKind.LINK,
        EvidenceKind.CLOCK_IN,
    } or criterion.key == "shoutout" or (as_self and not organiser)
    status = (
        ReviewStatus.APPROVED
        if organiser and not needs_queue and criterion.evidence in {EvidenceKind.NONE, EvidenceKind.SYSTEM}
        else ReviewStatus.PENDING
    )
    if organiser and criterion.evidence in {EvidenceKind.NONE, EvidenceKind.SYSTEM} and criterion.key != "shoutout":
        status = ReviewStatus.APPROVED

    entry = PointsEntry.objects.create(
        challenge=challenge,
        participant=participant,
        criterion=criterion,
        criterion_version=criterion.version,
        quantity=quantity,
        points=points,
        status=status,
        note=note,
        evidence_url=evidence_url,
        evidence_media=evidence_media,
        rating_value=rating_value,
        band_score=band_score,
        logged_by=actor,
        occurred_on=occurred_on or timezone.localdate(),
        team_participant=team_participant,
        reviewed_by=actor if status == ReviewStatus.APPROVED else None,
        reviewed_at=timezone.now() if status == ReviewStatus.APPROVED else None,
    )
    audit(
        challenge,
        actor,
        "entry.logged",
        participant=participant,
        entry=entry,
        points=str(points),
        status=status,
    )
    if status == ReviewStatus.APPROVED:
        _after_approve(challenge, entry, actor)
    return entry


def _after_approve(challenge: Challenge, entry: PointsEntry, actor):
    unlock_milestones(challenge, entry.participant)
    unlock_badges(challenge, entry.participant)
    _sync_standings(challenge.competition, entry.participant)
    if entry.team_participant_id:
        unlock_milestones(challenge, entry.team_participant)
        _sync_standings(challenge.competition, entry.team_participant)


def _sync_standings(competition: Competition, participant: Participant):
    """Mirror approved workplace totals onto the competition standings table."""

    from apps.competitions.models import ScoringCategory
    from apps.fixtures.services import award_criterion
    from apps.standings.models import StandingRow

    challenge = challenge_for(competition)
    total = approved_total(challenge, participant)
    category, _ = ScoringCategory.objects.get_or_create(
        competition=competition,
        code="workplace-points",
        defaults={
            "name": "Workplace points",
            "points": 1,
            "affects_score": True,
            "description": "Approved Workplace KPI ledger total.",
            "display_order": 0,
        },
    )
    row = StandingRow.objects.filter(
        competition=competition, participant=participant, stage__isnull=True
    ).first()
    current = money(row.points if row else 0)
    if total == current:
        return
    if total > current:
        try:
            award_criterion(
                competition=competition,
                participant=participant,
                category=category,
                quantity=total - current,
                note="Workplace KPI ledger",
                user=competition.owner,
            )
            return
        except Exception:
            pass
    StandingRow.objects.update_or_create(
        competition=competition,
        participant=participant,
        stage=None,
        defaults={
            "points": total,
            "score_for": total,
            "score_against": 0,
            "score_difference": total,
            "played": max(1, row.played if row else 1),
        },
    )


@transaction.atomic
def review_entry(*, entry: PointsEntry, actor, approve: bool, note: str = "") -> PointsEntry:
    require_manager(entry.challenge.competition, actor)
    if entry.status != ReviewStatus.PENDING:
        raise ValidationError({"entry": "That entry has already been reviewed."})
    entry.status = ReviewStatus.APPROVED if approve else ReviewStatus.REJECTED
    entry.reviewed_by = actor
    entry.reviewed_at = timezone.now()
    entry.review_note = note
    entry.save(
        update_fields=["status", "reviewed_by", "reviewed_at", "review_note", "updated_at"]
    )
    audit(
        entry.challenge,
        actor,
        "entry.approved" if approve else "entry.rejected",
        participant=entry.participant,
        entry=entry,
        note=note,
    )
    if approve:
        _after_approve(entry.challenge, entry, actor)
    return entry


@transaction.atomic
def clock(
    *,
    challenge: Challenge,
    user,
    kind: str,
    source: str = "app",
    qr_token: str = "",
    latitude=None,
    longitude=None,
) -> ClockEvent:
    require_member(challenge.competition, user)
    participant = participant_for_user(challenge.competition, user)
    if participant is None:
        raise ValidationError({"participant": "Add yourself as a participant first."})
    if source == "qr":
        if not challenge.office_qr_token or qr_token != challenge.office_qr_token:
            raise ValidationError({"qr_token": "That office QR code is not valid."})
    now = timezone.now()
    event = ClockEvent.objects.create(
        challenge=challenge,
        participant=participant,
        user=user,
        kind=kind,
        at=now,
        source=source,
        qr_token=qr_token,
        latitude=latitude,
        longitude=longitude,
    )
    if kind == ClockEvent.Kind.OUT:
        inbound = (
            ClockEvent.objects.filter(
                challenge=challenge,
                participant=participant,
                kind=ClockEvent.Kind.IN,
                paired_event__isnull=True,
            )
            .order_by("-at")
            .first()
        )
        if inbound:
            event.paired_event = inbound
            event.save(update_fields=["paired_event", "updated_at"])
            inbound.paired_event = event
            inbound.save(update_fields=["paired_event", "updated_at"])
            _award_time_points(challenge, participant, user, inbound, event)
    audit(challenge, user, f"clock.{kind}", participant=participant)
    return event


def _award_time_points(challenge, participant, user, clock_in: ClockEvent, clock_out: ClockEvent):
    start = challenge.workday_start or time(8, 0)
    end = challenge.workday_end or time(17, 0)
    local_in = timezone.localtime(clock_in.at)
    local_out = timezone.localtime(clock_out.at)
    # Early hours before workday start.
    work_start = local_in.replace(hour=start.hour, minute=start.minute, second=0, microsecond=0)
    if local_in < work_start:
        early = Decimal(str((work_start - local_in).total_seconds() / 3600))
        criterion = Criterion.objects.filter(
            category__challenge=challenge, key="early-arrival", is_active=True
        ).first()
        if criterion and early > 0:
            try:
                log_entry(
                    challenge=challenge,
                    actor=user,
                    participant=participant,
                    criterion=criterion,
                    quantity=early.quantize(Decimal("0.01")),
                    note="Clock-in early arrival",
                )
            except ValidationError:
                pass
    # Late hours after workday end.
    work_end = local_out.replace(hour=end.hour, minute=end.minute, second=0, microsecond=0)
    if local_out > work_end:
        late = Decimal(str((local_out - work_end).total_seconds() / 3600))
        criterion = Criterion.objects.filter(
            category__challenge=challenge, key="late-departure", is_active=True
        ).first()
        if criterion and late > 0:
            try:
                log_entry(
                    challenge=challenge,
                    actor=user,
                    participant=participant,
                    criterion=criterion,
                    quantity=late.quantize(Decimal("0.01")),
                    note="Clock-out late departure",
                )
            except ValidationError:
                pass
    # On-time day if clock-in was not after start.
    if local_in <= work_start + timedelta(minutes=5):
        criterion = Criterion.objects.filter(
            category__challenge=challenge, key="on-time-day", is_active=True
        ).first()
        if criterion:
            already = PointsEntry.objects.filter(
                challenge=challenge,
                participant=participant,
                criterion=criterion,
                occurred_on=local_in.date(),
                status__in=[ReviewStatus.PENDING, ReviewStatus.APPROVED],
            ).exists()
            if not already:
                try:
                    log_entry(
                        challenge=challenge,
                        actor=user,
                        participant=participant,
                        criterion=criterion,
                        quantity=Decimal("1"),
                        note="On-time day from clock-in",
                        occurred_on=local_in.date(),
                    )
                except ValidationError:
                    pass


def dashboard_payload(challenge: Challenge, participant: Participant, user) -> dict:
    total = approved_total(challenge, participant)
    milestones = list(challenge.milestones.filter(is_active=True).order_by("points"))
    next_ms = next((m for m in milestones if m.points > total), None)
    prev_points = 0
    for m in milestones:
        if m.points <= total:
            prev_points = m.points
        else:
            break
    progress = 0
    if next_ms and next_ms.points > prev_points:
        progress = float((total - prev_points) / (next_ms.points - prev_points) * 100)
    awards = list(
        participant.workplace_milestone_awards.filter(challenge=challenge).select_related(
            "milestone"
        )
    )
    badges = list(
        participant.workplace_badge_awards.filter(challenge=challenge).select_related("badge")
    )
    recent = list(
        PointsEntry.objects.filter(challenge=challenge, participant=participant)
        .select_related("criterion", "criterion__category")
        .order_by("-created_at")[:12]
    )
    return {
        "total": float(total),
        "categories": [
            {**row, "points": float(row["points"])} for row in category_totals(challenge, participant)
        ],
        "next_milestone": (
            {
                "key": next_ms.key,
                "name": next_ms.name,
                "points": next_ms.points,
                "reward": next_ms.reward,
            }
            if next_ms
            else None
        ),
        "progress_pct": round(min(100, max(0, progress)), 1),
        "milestones_earned": [
            {
                "key": a.milestone.key,
                "name": a.milestone.name,
                "points": a.milestone.points,
                "reward": a.milestone.reward,
                "celebrated": a.celebrated,
            }
            for a in awards
        ],
        "badges": [
            {"key": a.badge.key, "name": a.badge.name, "icon": a.badge.icon, "description": a.badge.description}
            for a in badges
        ],
        "recent": [
            {
                "id": str(e.id),
                "criterion": e.criterion.name,
                "category": e.criterion.category.name,
                "points": float(e.points),
                "status": e.status,
                "created_at": e.created_at.isoformat(),
                "note": e.note,
            }
            for e in recent
        ],
    }


def leaderboard_payload(challenge: Challenge, user) -> dict:
    require_member(challenge.competition, user)
    if challenge.leaderboard_mode == Challenge.LeaderboardMode.HIDDEN:
        if not has_at_least(challenge.competition, user, Role.ADMIN):
            return {"mode": "hidden", "rows": []}
    rows = (
        PointsEntry.objects.filter(challenge=challenge, status=ReviewStatus.APPROVED)
        .values("participant_id", "participant__name")
        .annotate(total=Sum("points"))
        .order_by("-total", "participant__name")
    )
    data = [
        {
            "participant_id": str(row["participant_id"]),
            "name": row["participant__name"],
            "points": float(money(row["total"])),
        }
        for row in rows
    ]
    if challenge.leaderboard_mode == Challenge.LeaderboardMode.TOP10:
        data = data[:10]
    return {"mode": challenge.leaderboard_mode, "rows": data}


def report_payload(challenge: Challenge, user) -> dict:
    require_manager(challenge.competition, user)
    by_person = leaderboard_payload(challenge, user)["rows"]
    by_category = (
        PointsEntry.objects.filter(challenge=challenge, status=ReviewStatus.APPROVED)
        .values("criterion__category__key", "criterion__category__name")
        .annotate(total=Sum("points"))
        .order_by("-total")
    )
    milestones = (
        challenge.milestone_awards.values("milestone__name", "milestone__points")
        .annotate(count=Count("id"))
        .order_by("milestone__points")
    )
    attendance = (
        ClockEvent.objects.filter(challenge=challenge)
        .values("kind")
        .annotate(count=Count("id"))
    )
    return {
        "people": by_person,
        "categories": [
            {
                "key": row["criterion__category__key"],
                "name": row["criterion__category__name"],
                "points": float(money(row["total"])),
            }
            for row in by_category
        ],
        "milestones": [
            {
                "name": row["milestone__name"],
                "points": row["milestone__points"],
                "count": row["count"],
            }
            for row in milestones
        ],
        "attendance": {row["kind"]: row["count"] for row in attendance},
    }


@transaction.atomic
def update_criterion(*, criterion: Criterion, actor, data: dict) -> Criterion:
    require_organiser(criterion.category.challenge.competition, actor)
    before = {
        "name": criterion.name,
        "points": str(criterion.points),
        "scoring_type": criterion.scoring_type,
        "period_limit": str(criterion.period_limit) if criterion.period_limit is not None else None,
        "is_active": criterion.is_active,
        "is_archived": criterion.is_archived,
        "bands": criterion.bands,
        "logged_by": criterion.logged_by,
        "evidence": criterion.evidence,
    }
    for field in (
        "name",
        "description",
        "icon",
        "scoring_type",
        "unit",
        "period",
        "limit_scope",
        "evidence",
        "deduction",
        "display_order",
        "is_active",
        "is_archived",
        "streak_periods",
    ):
        if field in data:
            setattr(criterion, field, data[field])
    if "points" in data:
        criterion.points = data["points"]
    if "period_limit" in data:
        criterion.period_limit = data["period_limit"]
    if "bands" in data:
        criterion.bands = data["bands"]
    if "rating_map" in data:
        criterion.rating_map = data["rating_map"]
    if "logged_by" in data:
        criterion.logged_by = data["logged_by"]
    criterion.version += 1
    criterion.save()
    CriterionChangeLog.objects.create(
        challenge=criterion.category.challenge,
        criterion=criterion,
        criterion_key=criterion.key,
        actor=actor,
        before=before,
        after={
            "name": criterion.name,
            "points": str(criterion.points),
            "scoring_type": criterion.scoring_type,
            "period_limit": str(criterion.period_limit) if criterion.period_limit is not None else None,
            "is_active": criterion.is_active,
            "is_archived": criterion.is_archived,
            "bands": criterion.bands,
            "logged_by": criterion.logged_by,
            "evidence": criterion.evidence,
            "version": criterion.version,
        },
        note="Criterion updated; applies to future entries only.",
    )
    audit(criterion.category.challenge, actor, "criterion.updated", criterion=criterion.key)
    return criterion


def unique_criterion_key(category: CriterionCategory, name: str) -> str:
    base = slugify(name)[:60] or "criterion"
    key = base
    n = 2
    while Criterion.objects.filter(category=category, key=key).exists():
        key = f"{base}-{n}"
        n += 1
    return key
