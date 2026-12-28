"""School development track: seeding, the school wheel and the term report."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from . import school_calendar as cal
from . import school_catalogue as sc
from . import services
from .models import ChildProfile, ExamBand, ExamResult, MeasureMeta, SchoolExcuse, SupportFlag, TaskTick

ZERO = Decimal("0")


def phase_of(child: ChildProfile) -> str:
    return sc.phase_for_child(child.grade, child.age)


def phase_payload(child: ChildProfile) -> dict:
    key = phase_of(child)
    return {"key": key, **sc.PHASES[key]}


def grade_of(child: ChildProfile) -> str:
    value = sc.grade_number(child.grade)
    return "" if value is None else str(value)


def school_measures(child: ChildProfile) -> list[MeasureMeta]:
    return [meta for meta in services.child_measures(child) if services.is_school(meta)]


@transaction.atomic
def seed_school_track(child: ChildProfile, extra_mural: list[str] | None = None) -> list[MeasureMeta]:
    """Give this child the school set for their phase. Safe to run again."""

    competition = child.participant.competition
    services.require_kids(competition)
    phase = phase_of(child)
    pool = {row["base"] for row in sc.extra_mural_pool(phase)} | {
        row["key"] for row in sc.extra_mural_pool(phase)
    }
    if extra_mural is not None:
        unknown = [key for key in extra_mural if key not in pool]
        if unknown:
            raise ValidationError({"extra_mural": "Choose activities from this phase's list."})
    # A child moving up a phase leaves the old phase's set behind.
    for meta in school_measures(child):
        if meta.phase and meta.phase != phase and meta.child_ids is not None:
            meta.child_ids = [pk for pk in meta.child_ids if str(pk) != str(child.id)]
            meta.save(update_fields=["child_ids", "updated_at"])
    entries = [*sc.phase_set(phase, extra_mural), *sc.holiday_set()]
    added = services.add_catalogue_measures(competition, entries, child_ids=[str(child.id)])
    child.school_track = True
    child.save(update_fields=["school_track", "updated_at"])
    services.refresh_goal(child)
    return added


@transaction.atomic
def set_extra_mural(child: ChildProfile, key: str, on: bool) -> MeasureMeta:
    competition = child.participant.competition
    entry = next(
        (row for row in sc.extra_mural_pool(phase_of(child)) if key in (row["key"], row["base"])),
        None,
    )
    if entry is None:
        raise ValidationError({"key": "Choose an activity from this phase's list."})
    if on:
        meta = services.add_catalogue_measures(competition, [entry], child_ids=[str(child.id)])[0]
    else:
        meta = MeasureMeta.objects.filter(
            category__competition=competition, category__code=entry["key"]
        ).select_related("category").first()
        if meta is None:
            raise ValidationError({"key": "That activity is not on this child's list."})
        ids = meta.child_ids
        if ids is None:
            ids = [str(pk) for pk in ChildProfile.objects.filter(
                participant__competition=competition).values_list("pk", flat=True)]
        meta.child_ids = [pk for pk in ids if str(pk) != str(child.id)]
        meta.save(update_fields=["child_ids", "updated_at"])
    services.refresh_goal(child)
    return meta


@transaction.atomic
def adjust_measure(child: ChildProfile, meta_id, action: str, points=None) -> None:
    """Move, remove or rescore one measure for this child only, leaving siblings' lists alone."""

    if action not in ("home", "school", "remove", "points"):
        raise ValidationError({"action": "Choose home, school, remove or points."})
    if action == "points":
        try:
            points = Decimal(str(points)).quantize(Decimal("0.01"))
        except (ArithmeticError, ValueError):
            raise ValidationError({"points": "Enter a number of points."}) from None
        if not points.is_finite() or points <= 0 or points >= 1_000_000:
            raise ValidationError({"points": "Measures only add points. Use a value above 0."})
    competition = child.participant.competition
    meta = next((row for row in services.child_measures(child) if str(row.id) == str(meta_id)), None)
    if meta is None:
        raise ValidationError({"measure": "That measure is not on this child's list."})
    ids = meta.child_ids
    if ids is None:
        ids = [str(pk) for pk in ChildProfile.objects.filter(
            participant__competition=competition).values_list("pk", flat=True)]
    others = [str(pk) for pk in ids if str(pk) != str(child.id)]
    if action == "school":
        problem = sc.fairness_problem(f"{meta.category.name} {meta.definition}")
        if problem:
            raise ValidationError({"name": problem})
    if others:
        meta.child_ids = others
        meta.save(update_fields=["child_ids", "updated_at"])
        if action != "remove":
            _, meta = services.copy_measure(meta, [str(child.id)])
    elif action == "remove":
        services.archive_measure(meta)
    if action == "points":
        services.update_measure(meta, {"points": points})
    elif action != "remove":
        services.update_measure(meta, {"track": action})
        if action == "school" and meta.phase != phase_of(child):
            meta.phase = phase_of(child)
            meta.save(update_fields=["phase", "updated_at"])
    services.refresh_goals(competition)


def extra_mural_choices(child: ChildProfile) -> list[dict]:
    chosen = {meta.category.code: meta for meta in school_measures(child)}
    return [
        {
            "key": row["key"],
            "label": row["label"],
            "points": float(chosen[row["key"]].category.points) if row["key"] in chosen else row["value"],
            "frequency": row["frequency"],
            "max_per_week": row["max_per_week"],
            "max_per_month": row["max_per_month"],
            "evidence": row["evidence"],
            "no_cost_alternative": row["no_cost_alternative"],
            "chosen": row["key"] in chosen,
        }
        for row in sc.extra_mural_pool(phase_of(child))
    ]


def balance(child: ChildProfile, measures: list[MeasureMeta] | None = None) -> dict:
    measures = school_measures(child) if measures is None else measures
    return sc.balance_report(
        (meta.school_spoke, float(services.measure_income(meta)), meta.effort_tier == "outcome")
        for meta in measures
    )


def _school_events(child: ChildProfile, start: date, end: date):
    events = list(services._events_between(child, start, end))
    exams = set(
        ExamResult.objects.filter(child=child, track="school").values_list("score_event_id", flat=True)
    )
    for event in events:
        category = event.scoring_category
        if category is None or Decimal(event.points or 0) <= 0:
            continue
        meta = getattr(category, "measure_meta", None)
        if services.is_school(meta):
            yield meta.school_spoke or "learning", event
        elif event.id in exams:
            yield "learning", event


def school_wheel(child: ChildProfile, start: date | None = None, end: date | None = None) -> list[dict]:
    """Six spokes, each against this child's own expected school points."""

    if not child.school_track:
        return []
    if start is None or end is None:
        start, end = services.week_bounds()
    weeks = Decimal(max(1, round(((end - start).days + 1) / 7)))
    expected = {row["key"]: Decimal(str(row["expected_points"])) for row in balance(child)["spokes"]}
    earned = {key: ZERO for key, _, _ in sc.SPOKES}
    for spoke, event in _school_events(child, start, end):
        earned[spoke] = earned.get(spoke, ZERO) + Decimal(event.points)
    rows = []
    for key, label, covers in sc.SPOKES:
        target = expected[key] * weeks
        points = earned[key]
        rows.append({
            "key": key,
            "label": label,
            "covers": covers,
            "points": str(points),
            "target": str(target.quantize(Decimal("1"))),
            "expected_points": str(target.quantize(Decimal("1"))),
            "percent": min(100, round(float(points / target) * 100)) if target > 0 else 0,
        })
    return rows


def school_summary(child: ChildProfile) -> dict:
    """What every view of the child may show. Never includes support flags."""

    if not child.school_track:
        return {"school_track": False, "school_wheel": [], "school_phase": None,
                "school_streak_days": 0}
    today = timezone.localdate()
    return {
        "school_track": True,
        "school_wheel": school_wheel(child),
        "school_phase": phase_payload(child),
        "school_streak_days": child.school_streak_days,
        "school_in_term": cal.in_term(today),
        "assessment_window": cal.in_assessment_window(today, child.assessment_window_until),
    }


def raise_assessment_window(child: ChildProfile, on: bool = True) -> None:
    today = timezone.localdate()
    term = cal.term_on(today)
    if on and term is None:
        raise ValidationError({"assessment_window": "Assessment windows open during term."})
    child.assessment_window_until = (
        min(term.end, today + timedelta(days=cal.ASSESSMENT_DAYS)) if on else None
    )
    child.save(update_fields=["assessment_window_until", "updated_at"])


def flag_payload(flag: SupportFlag) -> dict:
    return {
        "id": str(flag.id),
        "kind": flag.kind,
        "label": flag.get_kind_display(),
        "note": flag.note,
        "witness_label": flag.witness_label,
        "created_at": flag.created_at.isoformat(),
        "resolved_at": flag.resolved_at.isoformat() if flag.resolved_at else None,
    }


def _band_label(result: ExamResult, bands: list[ExamBand]) -> str:
    if result.band_label:
        return result.band_label
    for band in bands:
        if band.min_percent <= result.percent <= band.max_percent:
            return band.label
    return ""


def school_report(child: ChildProfile, term: cal.Term, *, include_flags: bool) -> dict:
    """One child's School Development Report for one term. No ranking of any kind."""

    today = timezone.localdate()
    end = min(term.end, today)
    joined = timezone.localtime(child.created_at).date()
    ticks = list(
        TaskTick.objects.filter(
            child=child,
            status=TaskTick.Status.APPROVED,
            category__measure_meta__track=MeasureMeta.Track.SCHOOL,
            created_at__date__gte=term.start,
            created_at__date__lte=term.end,
        ).select_related("category", "category__measure_meta").order_by("created_at")
    )
    if ticks:
        joined = min(joined, timezone.localtime(ticks[0].created_at).date())
    start = max(term.start, joined) if joined <= term.end else term.start
    spokes = school_wheel(child, start, max(start, end))
    excuses = list(SchoolExcuse.objects.filter(child=child, day__gte=term.start, day__lte=term.end))
    excused_days = {row.day for row in excuses}

    present = {
        timezone.localtime(tick.created_at).date()
        for tick in ticks
        if tick.category.measure_meta.school_spoke == "attendance"
    }
    present = {day for day in present if cal.is_school_day(day)}
    window_days = cal.school_days_between(start, end) if end >= start else 0
    excused_school = sum(1 for day in excused_days if start <= day <= end and cal.is_school_day(day))
    expected_days = max(window_days - excused_school, len(present))

    activities: dict = {}
    participation: dict[str, int] = {}
    for tick in ticks:
        spoke = tick.category.measure_meta.school_spoke
        participation[spoke] = participation.get(spoke, 0) + 1
        if spoke != "extra_mural":
            continue
        row = activities.setdefault(tick.category_id, {
            "activity": tick.category.name, "sessions": 0, "points": ZERO, "witness": "",
        })
        row["sessions"] += 1
        row["points"] += Decimal(tick.awarded or 0)
        row["witness"] = tick.witness_label or row["witness"]

    bands = list(ExamBand.objects.filter(competition_id=child.participant.competition_id))
    before = cal.previous_term(term)
    last_marks: dict[str, list[Decimal]] = {}
    for row in ExamResult.objects.filter(child=child, taken_on__gte=before.start, taken_on__lte=before.end):
        last_marks.setdefault(row.subject.lower(), []).append(Decimal(row.percent))
    marks = []
    for row in ExamResult.objects.filter(
        child=child, taken_on__gte=term.start, taken_on__lte=term.end
    ).order_by("subject", "taken_on"):
        prior = last_marks.get(row.subject.lower())
        delta = Decimal(row.percent) - sum(prior) / len(prior) if prior else None
        marks.append({
            "subject": row.subject or "Exam",
            "mark": services._fmt(row.percent),
            "band": _band_label(row, bands),
            "points": services._fmt(row.awarded),
            "delta_vs_last_term": round(float(delta), 1) if delta is not None else None,
            "taken_on": row.taken_on.isoformat(),
        })

    notes = [
        {"witness_label": tick.witness_label, "note": tick.note,
         "created_at": tick.created_at.isoformat(), "witness_id": str(tick.witness_id)}
        for tick in reversed(ticks) if tick.witness_id and tick.note
    ]

    for row in spokes:
        row["sessions"] = participation.get(row["key"], 0)

    highlights = []
    for row in sorted(spokes, key=lambda item: -item["sessions"])[:3]:
        if row["sessions"]:
            highlights.append(f"{row['label']}: {row['sessions']} time{'s' if row['sessions'] != 1 else ''}")
    for row in activities.values():
        highlights.append(f"{row['activity']} × {row['sessions']}")
    for mark in marks:
        if mark["delta_vs_last_term"] and mark["delta_vs_last_term"] > 0:
            highlights.append(f"{mark['subject']} up {mark['delta_vs_last_term']:g} points on last term")

    growth = None
    if spokes:
        weakest = min(spokes, key=lambda item: item["percent"])
        growth = {"spoke": weakest["key"], "label": weakest["label"],
                  "suggestion": sc.GROWTH_SUGGESTIONS[weakest["key"]]}

    report = {
        "child_id": str(child.id),
        "name": child.participant.name,
        "grade": grade_of(child),
        "term": term.payload(),
        "phase": phase_payload(child),
        "spokes": spokes,
        "attendance": {
            "days_present": len(present),
            "days_expected": expected_days,
            "days_excused": excused_school,
            "rate": round(len(present) / expected_days, 3) if expected_days else 0,
        },
        "extra_mural": [{**row, "points": services._fmt(row["points"])} for row in activities.values()],
        "marks": marks,
        "witness_notes": notes[:12],
        "highlights": highlights[:6],
        "growth_area": growth,
        "total_points": services._fmt(sum((Decimal(row["points"]) for row in spokes), ZERO)),
    }
    if include_flags:
        report["flags"] = [
            flag_payload(flag)
            for flag in SupportFlag.objects.filter(
                child=child, created_at__date__gte=term.start,
                created_at__date__lte=max(term.end, today) if term == cal.current_or_last(today) else term.end,
            )
        ]
    return report


def strip_witness_ids(report: dict) -> dict:
    report["witness_notes"] = [
        {k: v for k, v in row.items() if k != "witness_id"} for row in report["witness_notes"]
    ]
    return report


def catalogue_payload(child: ChildProfile) -> dict:
    measures = school_measures(child)
    today = timezone.localdate()
    return {
        "school_track": child.school_track,
        "phase": phase_payload(child),
        "balance": balance(child, measures),
        "extra_mural": extra_mural_choices(child),
        "extra_mural_cap": sc.EXTRA_MURAL_WEEKLY_CAP,
        "tiers": [{"key": key, "example": text} for key, text in sc.SCHOOL_TIERS.items()],
        "term": cal.current_or_last(today).payload(),
        "in_term": cal.in_term(today),
        "terms": cal.available_terms(today),
        "assessment_window": cal.in_assessment_window(today, child.assessment_window_until),
    }


def send_school_report_prompts(today: date | None = None) -> int:
    """Tell each family once that this term's School Development Report is ready."""

    from apps.competitions.models import Competition
    from apps.notifications.models import Notification

    today = today or timezone.localdate()
    term = cal.current_or_last(today)
    if not term.end <= today <= term.end + timedelta(days=21):
        return 0
    kind = f"kids.school-report.{term.key}"
    boards = ChildProfile.objects.filter(school_track=True).values("participant__competition_id")
    sent = 0
    for competition in Competition.objects.alive().filter(pk__in=boards):
        if services._is_demo_board(competition):
            continue
        if Notification.objects.filter(competition=competition, kind=kind).exists():
            continue
        services._notify(
            services._guardians(competition), competition, kind,
            f"{term.label} School Development Report",
            "Your child's one-page report for the parent-teacher meeting is ready.", "school",
        )
        sent += 1
    return sent
