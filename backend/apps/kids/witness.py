"""School witnesses: scoped, expiring access to one child's school track."""

from __future__ import annotations

import hashlib
import logging
import secrets
from datetime import datetime, time, timedelta

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from . import school
from . import school_calendar as cal
from . import services
from .models import (
    ChildProfile,
    MeasureMeta,
    SchoolExcuse,
    SchoolWitness,
    SupportFlag,
    TaskTick,
    WitnessConsent,
    WitnessNotice,
)

logger = logging.getLogger(__name__)

TOKEN_PREFIX = "fmw_"
POLICY_VERSION = "kids-witness-2026-12"
MAX_CHILDREN_PER_FAMILY = 3
MAX_INVITE_DAYS = 120
DISCLOSURE = (
    "Your name and any notes you write are shown to the child's parent. "
    "The child sees your label on what you tick."
)


def _hash(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def first_name(child: ChildProfile) -> str:
    name = (child.participant.name or "").split("(")[0].strip()
    return name.split()[0] if name else "Learner"


def default_expiry() -> datetime:
    term = cal.current_or_next(timezone.localdate())
    return timezone.make_aware(datetime.combine(term.end, time(23, 59, 59)))


def _live(witness: SchoolWitness, now=None) -> bool:
    now = now or timezone.now()
    return witness.status == SchoolWitness.Status.ACTIVE and witness.expires_at > now


@transaction.atomic
def invite(child: ChildProfile, *, user, role: str, label: str = "", expires_at=None,
           subject: str = "") -> dict:
    if not child.school_track:
        raise ValidationError({"school_track": "Start the school track before inviting a witness."})
    now = timezone.now()
    expires_at = expires_at or default_expiry()
    if expires_at <= now:
        raise ValidationError({"expires_at": "Choose an expiry in the future."})
    if expires_at > now + timedelta(days=MAX_INVITE_DAYS):
        raise ValidationError({"expires_at": "A witness invite lasts one term at most."})
    code = secrets.token_urlsafe(18)
    witness = SchoolWitness.objects.create(
        competition_id=child.participant.competition_id,
        child=child,
        role=role,
        label=(label or "").strip()[:80],
        subject=(subject or "").strip()[:80],
        code_hash=_hash(code),
        expires_at=expires_at,
        invited_by=user,
    )
    WitnessConsent.objects.create(
        child=child, witness=witness, granted_by=user, role=role, label=witness.label,
        granted_at=now, expires_at=expires_at, policy_version=POLICY_VERSION,
    )
    origin = settings.PUBLIC_APP_ORIGIN.rstrip("/")
    return {
        "invite_id": str(witness.id),
        "code": code,
        "url": f"{origin}/witness/invite/{code}",
        "expires_at": expires_at.isoformat(),
        "role": role,
        "label": witness.label,
    }


def _pending_invite(code: str, lock: bool = False) -> SchoolWitness:
    qs = SchoolWitness.objects.select_related("child__participant")
    if lock:
        qs = qs.select_for_update()
    witness = qs.filter(code_hash=_hash(code or "")).first()
    if witness is None:
        raise PermissionDenied("This invite is not valid.")
    if witness.status != SchoolWitness.Status.INVITED or witness.expires_at <= timezone.now():
        raise PermissionDenied("This invite has been used or has expired. Ask the parent for a new one.")
    return witness


def invite_preview(code: str) -> dict:
    witness = _pending_invite(code)
    return {
        "child_first_name": first_name(witness.child),
        "role": witness.role,
        "role_label": witness.get_role_display(),
        "label": witness.label,
        "expires_at": witness.expires_at.isoformat(),
        "disclosure": DISCLOSURE,
        "policy_version": POLICY_VERSION,
    }


@transaction.atomic
def accept(code: str, *, name: str, email: str = "", existing_token: str = "") -> dict:
    witness = _pending_invite(code, lock=True)
    name = (name or "").strip()[:80]
    if not name:
        raise ValidationError({"name": "Enter your name."})
    email = (email or "").strip().lower()
    now = timezone.now()
    held = list(sessions_for(existing_token)) if existing_token else []
    same = Q(pk__in=[row.pk for row in held])
    if email:
        same |= Q(email__iexact=email)
    siblings = SchoolWitness.objects.filter(
        same, competition_id=witness.competition_id, status=SchoolWitness.Status.ACTIVE,
        expires_at__gt=now,
    ).exclude(child_id=witness.child_id).values("child_id").distinct().count()
    if siblings >= MAX_CHILDREN_PER_FAMILY:
        raise PermissionDenied("A witness can hold at most three children from one family.")
    token = existing_token if held else f"{TOKEN_PREFIX}{secrets.token_urlsafe(32)}"
    witness.name = name
    witness.email = email
    witness.status = SchoolWitness.Status.ACTIVE
    witness.token_hash = _hash(token)
    witness.accepted_at = now
    witness.save(update_fields=["name", "email", "status", "token_hash", "accepted_at", "updated_at"])
    WitnessConsent.objects.filter(witness=witness).update(witness_name=name, accepted_at=now)
    services._notify(
        services._guardians(witness.competition), witness.competition, "kids.witness",
        f"{witness.display_label} joined {first_name(witness.child)}'s school track",
        "They can now tick school measures.", "school",
    )
    return {"witness_token": token, **child_card(witness), "measures": measures_for(witness)}


def sessions_for(token: str):
    if not token or not token.startswith(TOKEN_PREFIX):
        return SchoolWitness.objects.none()
    return SchoolWitness.objects.filter(
        token_hash=_hash(token),
        status=SchoolWitness.Status.ACTIVE,
        expires_at__gt=timezone.now(),
        competition__deleted_at__isnull=True,
    ).select_related("child__participant__competition")


def scoped(token: str, child_id) -> SchoolWitness:
    witness = sessions_for(token).filter(child_id=child_id).first()
    if witness is None:
        raise PermissionDenied("This witness access does not cover that child.")
    return witness


def child_card(witness: SchoolWitness) -> dict:
    child = witness.child
    return {
        "child_id": str(child.id),
        "child_first_name": first_name(child),
        "grade": school.grade_of(child),
        "phase": school.phase_payload(child),
        "witness_label": witness.display_label,
        "role": witness.role,
        "expires_at": witness.expires_at.isoformat(),
    }


def _measure(witness: SchoolWitness, measure_id) -> MeasureMeta:
    meta = MeasureMeta.objects.filter(
        Q(category_id=measure_id) | Q(pk=measure_id),
        category__competition_id=witness.competition_id,
    ).select_related("category").first()
    if meta is None or not services.is_school(meta) or meta.archived or not services.applies_to(
        meta, witness.child
    ):
        raise PermissionDenied("A witness can only use this child's school measures.")
    return meta


def measures_for(witness: SchoolWitness) -> list[dict]:
    child = witness.child
    tasks = {
        row["category_id"]: row
        for row in services.todays_tasks(child.participant.competition, child)
        if row["track"] == "school"
    }
    rows = []
    for meta in school.school_measures(child):
        task = tasks.get(str(meta.category_id))
        rows.append({
            "id": str(meta.category_id),
            "name": meta.category.name,
            "definition": meta.definition,
            "points": services._fmt(meta.category.points),
            "spoke": meta.school_spoke,
            "spoke_label": school.sc.SPOKE_LABELS.get(meta.school_spoke, ""),
            "frequency": meta.frequency,
            "evidence": meta.evidence,
            "no_cost_alternative": meta.no_cost_alternative,
            "assessment_window": meta.assessment_window,
            "active": task is not None,
            "done": bool(task and task["done"]),
            "excused": bool(task and task["excused"]),
        })
    return rows


def tick(witness: SchoolWitness, measure_id, note: str = "", subject: str = "") -> TaskTick:
    meta = _measure(witness, measure_id)
    return services.submit_tick(
        child=witness.child, category=meta.category, note=note,
        subject=subject or witness.subject, school_witness=witness,
    )


def excuse(witness: SchoolWitness, measure_id, reason: str, day=None) -> SchoolExcuse:
    meta = _measure(witness, measure_id)
    reason = (reason or "").strip()[:280]
    if not reason:
        raise ValidationError({"reason": "Say why this was missed."})
    today = timezone.localdate()
    day = day or today
    if day > today or day < today - timedelta(days=14):
        raise ValidationError({"day": "Excuse a day from the last two weeks."})
    row, _ = SchoolExcuse.objects.update_or_create(
        child=witness.child, category=meta.category, day=day,
        defaults={"witness": witness, "reason": reason},
    )
    return row


def flag(witness: SchoolWitness, kind: str, note: str = "") -> SupportFlag:
    if kind not in SupportFlag.Kind.values:
        raise ValidationError({"kind": "Choose a kind of support."})
    row = SupportFlag.objects.create(
        child=witness.child, witness=witness, witness_label=witness.display_label,
        kind=kind, note=(note or "").strip()[:500],
    )
    competition = witness.child.participant.competition
    # The notification itself stays vague; details live on the parent's school page.
    services._notify(
        services._guardians(competition), competition, "kids.support",
        f"A private note from {witness.display_label}",
        "Open the School tab to read it.", "school",
    )
    return row


def own_notes(witness: SchoolWitness) -> list[dict]:
    return [
        {"measure": row.category.name, "note": row.note, "status": row.status,
         "created_at": row.created_at.isoformat()}
        for row in witness.ticks.select_related("category").order_by("-created_at")[:30]
    ]


def notices(witness: SchoolWitness) -> list[dict]:
    return [
        {"kind": row.kind, "message": row.message, "created_at": row.created_at.isoformat()}
        for row in witness.notices.all()[:20]
    ]


def report(witness: SchoolWitness, term: cal.Term) -> dict:
    full = school.school_report(witness.child, term, include_flags=False)
    subject = witness.subject.lower()
    return {
        "child_first_name": first_name(witness.child),
        "term": full["term"],
        "phase": full["phase"],
        "spokes": full["spokes"],
        "attendance": full["attendance"],
        "extra_mural": [
            {"activity": row["activity"], "sessions": row["sessions"], "points": row["points"]}
            for row in full["extra_mural"]
        ],
        "marks": [row for row in full["marks"] if subject and row["subject"].lower() == subject],
        "witness_notes": [
            {k: v for k, v in row.items() if k != "witness_id"}
            for row in full["witness_notes"] if row["witness_id"] == str(witness.id)
        ],
        "growth_area": full["growth_area"],
    }


def tell_witness_retracted(tick: TaskTick, reason: str) -> None:
    witness = tick.witness
    message = f"A parent took back your tick for {tick.category.name}: {reason}"[:400]
    WitnessNotice.objects.create(witness=witness, kind="retracted", message=message, tick=tick)
    if witness.email and _live(witness):
        from django.core.mail import send_mail

        def send():
            try:
                send_mail("A school tick was taken back", message, None, [witness.email])
            except Exception:
                logger.exception("Witness notice email failed")

        transaction.on_commit(send)


@transaction.atomic
def revoke(witness: SchoolWitness) -> None:
    now = timezone.now()
    witness.status = SchoolWitness.Status.REVOKED
    witness.token_hash = ""
    witness.ended_at = now
    witness.save(update_fields=["status", "token_hash", "ended_at", "updated_at"])
    WitnessConsent.objects.filter(witness=witness).update(revoked_at=now)


def expire_witnesses(now=None) -> int:
    """Term-end sweep: end every witness whose access has run out."""

    now = now or timezone.now()
    return SchoolWitness.objects.filter(
        status__in=[SchoolWitness.Status.INVITED, SchoolWitness.Status.ACTIVE],
        expires_at__lte=now,
    ).update(status=SchoolWitness.Status.EXPIRED, token_hash="", ended_at=now, updated_at=now)


def activity(child: ChildProfile) -> dict:
    expire_witnesses()
    witnesses = list(child.witnesses.select_related("consent", "invited_by"))
    events = []
    for row in TaskTick.objects.filter(child=child, witness__isnull=False).select_related(
        "category"
    ).order_by("-created_at")[:40]:
        events.append({
            "kind": "tick", "id": str(row.id), "witness_label": row.witness_label,
            "measure": row.category.name, "note": row.note, "status": row.status,
            "points": services._fmt(row.awarded or 0), "review_reason": row.review_reason,
            "can_retract": row.status == TaskTick.Status.APPROVED and row.reviewed_at is not None
            and timezone.now() - row.reviewed_at <= services.RETRACT_WINDOW,
            "created_at": row.created_at.isoformat(),
        })
    for row in child.excuses.select_related("category", "witness")[:20]:
        events.append({
            "kind": "excuse", "id": str(row.id),
            "witness_label": row.witness.display_label if row.witness else "",
            "measure": row.category.name, "note": row.reason, "day": row.day.isoformat(),
            "created_at": row.created_at.isoformat(),
        })
    events.sort(key=lambda item: item["created_at"], reverse=True)
    return {
        "witnesses": [
            {
                "id": str(row.id), "role": row.role, "role_label": row.get_role_display(),
                "label": row.display_label, "name": row.name, "email": row.email,
                "subject": row.subject, "status": row.status,
                "expires_at": row.expires_at.isoformat(),
                "accepted_at": row.accepted_at.isoformat() if row.accepted_at else None,
                "consent": {
                    "granted_at": row.consent.granted_at.isoformat(),
                    "policy_version": row.consent.policy_version,
                    "revoked_at": row.consent.revoked_at.isoformat() if row.consent.revoked_at else None,
                } if hasattr(row, "consent") else None,
            }
            for row in witnesses
        ],
        "activity": events,
        "flags": [school.flag_payload(row) for row in child.support_flags.all()[:30]],
    }
