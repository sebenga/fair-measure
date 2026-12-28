"""Clean & Proud business rules: who may do what, and what counts as verified."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.text import slugify
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.competitions.models import Competition, Membership, Participant, TeamAdmin
from apps.core.permissions import Role, has_at_least, role_in
from apps.media_assets.models import MediaAsset

from .defaults import DEFAULT_TEMPLATE, METRICS, PRESET_KEY, TEMPLATE_KEY
from .models import (
    Award,
    Badge,
    BadgeVote,
    Challenge,
    ChallengeTemplate,
    CheckIn,
    CleanupEvent,
    CleanupSite,
    Evidence,
    Judge,
    JudgeScore,
    RecyclingEntry,
    ReviewStatus,
    ScoreAudit,
    ScoreCategory,
    ScoringRule,
    TeamProfile,
    Threshold,
    Volunteer,
)
from .scoring import sync_badges

ERASED_NAME = "Volunteer (name removed)"

# What may be added in each phase. Organisers move the challenge on from Manage.
PHASE_ALLOWS = {
    "team": {Challenge.Phase.REGISTRATION, Challenge.Phase.CLEANUPS},
    "before": {Challenge.Phase.REGISTRATION, Challenge.Phase.CLEANUPS},
    "cleanup": {Challenge.Phase.CLEANUPS, Challenge.Phase.EVIDENCE},
    "after": {Challenge.Phase.CLEANUPS, Challenge.Phase.EVIDENCE},
    "judging": {Challenge.Phase.EVIDENCE, Challenge.Phase.JUDGING},
}
PHASE_MESSAGES = {
    "team": "Team registration has closed for this challenge.",
    "before": "Before photos are taken during registration and the clean-ups.",
    "cleanup": "Clean-ups can be logged once the organiser opens the clean-up phase.",
    "after": "After photos and presentations open with the clean-up phase.",
    "judging": "Judging opens once the after photos and presentations are in.",
}


# -- the template and a competition's own copy -----------------------------


def default_template() -> ChallengeTemplate:
    template, _ = ChallengeTemplate.objects.get_or_create(
        key=TEMPLATE_KEY,
        defaults={
            "name": DEFAULT_TEMPLATE["name"],
            "description": DEFAULT_TEMPLATE["description"],
            "config": DEFAULT_TEMPLATE,
            "is_default": True,
        },
    )
    return template


def is_cleanup(competition: Competition) -> bool:
    return (competition.settings_json or {}).get("preset") == PRESET_KEY


def challenge_for(competition: Competition) -> Challenge:
    challenge = Challenge.objects.filter(competition=competition).first()
    if challenge is None:
        if not is_cleanup(competition):
            raise ValidationError(
                {"competition": "This competition is not a Clean & Proud Challenge."}
            )
        challenge = bootstrap_challenge(competition)
    return challenge


@transaction.atomic
def bootstrap_challenge(
    competition: Competition, template: ChallengeTemplate | None = None
) -> Challenge:
    """Copy the template's rules into the competition. Safe to run twice."""

    template = template or default_template()
    config = template.config or DEFAULT_TEMPLATE
    challenge, created = Challenge.objects.get_or_create(
        competition=competition,
        defaults={
            "template": template,
            "hashtag": config.get("hashtag", ""),
            "materials": config.get("materials", []),
            "stretch_targets": config.get("stretch_targets", {}),
            "minimum_targets": config.get("minimum_targets", {}),
            "milestones": config.get("milestones", []),
            "team_size_min": config.get("team_size_min", 5),
            "team_size_max": config.get("team_size_max", 15),
            "site_match_metres": config.get("site_match_metres", 150),
        },
    )
    if not created and challenge.categories.exists():
        return challenge

    badges = {}
    for index, item in enumerate(config.get("badges", [])):
        badges[item["key"]] = Badge.objects.create(
            challenge=challenge,
            key=item["key"],
            name=item["name"],
            description=item.get("description", ""),
            icon=item.get("icon", ""),
            awarded_by=item.get("awarded_by", Badge.AwardedBy.METRIC),
            metric=item.get("metric", ""),
            value=item.get("value", 0),
            display_order=index,
        )

    categories = {}
    for index, item in enumerate(config.get("categories", [])):
        category = ScoreCategory.objects.create(
            challenge=challenge,
            key=item["key"],
            name=item["name"],
            description=item.get("description", ""),
            weight=item["weight"],
            kind=item.get("kind", ScoreCategory.Kind.MEASURED),
            scaling=item.get("scaling", ScoreCategory.Scaling.RELATIVE),
            rubric=item.get("rubric", []),
            display_order=index,
        )
        categories[item["key"]] = category
        for order, rule in enumerate(item.get("rules", [])):
            ScoringRule.objects.create(
                category=category,
                label=rule["label"],
                metric=rule["metric"],
                points=rule["points"],
                points_cap=rule.get("points_cap"),
                display_order=order,
            )
        for threshold in item.get("thresholds", []):
            Threshold.objects.create(
                category=category,
                metric=threshold["metric"],
                value=threshold["value"],
                bonus_points=threshold.get("bonus", 0),
                badge=badges.get(threshold.get("badge")),
            )

    for index, item in enumerate(config.get("awards", [])):
        Award.objects.create(
            challenge=challenge,
            key=item["key"],
            name=item["name"],
            description=item.get("description", ""),
            basis=item.get("basis", Award.Basis.TOTAL),
            category=categories.get(item.get("category")),
            metric=item.get("metric", ""),
            display_order=index,
        )
    return challenge


def apply_measures(challenge: Challenge, rows: list[dict]) -> Challenge:
    """Set the challenge measures from the create form, the same way a family board starts."""

    if not rows:
        return challenge

    existing = {category.key: category for category in challenge.categories.all()}
    kept: set[str] = set()
    for index, item in enumerate(rows):
        name = str(item.get("name") or "").strip()
        if not name:
            continue
        weight = item.get("points", 0)
        description = str(item.get("description") or "")
        code = str(item.get("code") or "").strip()
        active = bool(item.get("affects_score", True))
        category = existing.get(code) if code else None
        if category is None:
            key = code if code and code not in kept and code not in existing else unique_key(
                challenge.categories, name
            )
            category = ScoreCategory.objects.create(
                challenge=challenge,
                key=key,
                name=name,
                description=description,
                weight=weight,
                kind=ScoreCategory.Kind.MEASURED,
                scaling=ScoreCategory.Scaling.RELATIVE,
                display_order=index,
                is_active=active,
            )
            existing[category.key] = category
        else:
            category.name = name
            category.description = description
            category.weight = weight
            category.display_order = index
            category.is_active = active
            category.save(
                update_fields=["name", "description", "weight", "display_order", "is_active", "updated_at"]
            )
        kept.add(category.key)

    for key, category in list(existing.items()):
        if key in kept:
            continue
        if category.judge_scores.exists():
            category.is_active = False
            category.save(update_fields=["is_active", "updated_at"])
        else:
            category.delete()
    return challenge


def default_season(start=None) -> tuple:
    """Start and end dates for a new challenge: six weeks by default."""

    start = start or timezone.localdate()
    weeks = int(DEFAULT_TEMPLATE["season_weeks"])
    return start, start + timedelta(weeks=weeks)


# -- who may do what --------------------------------------------------------


def is_organiser(challenge: Challenge, user) -> bool:
    return has_at_least(challenge.competition, user, Role.ADMIN)


def is_judge(challenge: Challenge, user) -> bool:
    if not user or not user.is_authenticated:
        return False
    return Judge.objects.filter(challenge=challenge, user=user).exists()


def manages_team(team: Participant, user) -> bool:
    """The person who registered the team, or one of its team admins."""

    if not user or not user.is_authenticated:
        return False
    if team.managed_by_id == user.id:
        return True
    return TeamAdmin.objects.filter(participant=team, user=user).exists()


def can_manage_team(challenge: Challenge, team: Participant, user) -> bool:
    return manages_team(team, user) or is_organiser(challenge, user)


def require_organiser(challenge: Challenge, user) -> None:
    if not is_organiser(challenge, user):
        raise PermissionDenied("Only the challenge organisers can do this.")


def require_team_manager(challenge: Challenge, team: Participant, user) -> None:
    if not can_manage_team(challenge, team, user):
        raise PermissionDenied("Only this team's managers or the organisers can do this.")


def require_open(challenge: Challenge) -> None:
    if challenge.results_final:
        raise ValidationError(
            {"detail": "The results are final. An organiser must reopen them to make changes."}
        )


def require_phase(challenge: Challenge, what: str) -> None:
    require_open(challenge)
    if challenge.phase not in PHASE_ALLOWS[what]:
        raise ValidationError({"phase": PHASE_MESSAGES[what]})


def managed_team_ids(challenge: Challenge, user) -> list[str]:
    if not user or not user.is_authenticated:
        return []
    teams = Participant.objects.filter(
        competition=challenge.competition_id, kind=Participant.Kind.TEAM
    )
    own = set(teams.filter(managed_by=user).values_list("id", flat=True))
    own |= set(
        TeamAdmin.objects.filter(
            participant__competition=challenge.competition_id, user=user
        ).values_list("participant_id", flat=True)
    )
    return [str(value) for value in own]


# -- audit ------------------------------------------------------------------


def audit(
    challenge: Challenge,
    actor,
    action: str,
    summary: str,
    *,
    team: Participant | None = None,
    category: ScoreCategory | None = None,
    before: dict | None = None,
    after: dict | None = None,
) -> ScoreAudit:
    return ScoreAudit.objects.create(
        challenge=challenge,
        actor=actor if getattr(actor, "is_authenticated", False) else None,
        action=action,
        summary=summary[:280],
        team=team,
        category=category,
        before=before or {},
        after=after or {},
    )


# -- teams and volunteers ---------------------------------------------------


@transaction.atomic
def register_team(
    challenge: Challenge,
    user,
    *,
    name: str,
    team_type: str = TeamProfile.TeamType.COMMUNITY,
    school_name: str = "",
    community_partner: str = "",
    motto: str = "",
    logo_url: str = "",
) -> Participant:
    if not is_organiser(challenge, user):
        require_phase(challenge, "team")
    name = (name or "").strip()
    school_name, community_partner = school_name.strip(), community_partner.strip()
    if not name:
        raise ValidationError({"name": "Give the team a name."})
    missing = {}
    if not school_name:
        missing["school_name"] = "Name the school on this team."
    if not community_partner:
        missing["community_partner"] = "Name the community partner on this team."
    if missing:
        raise ValidationError(missing)
    try:
        with transaction.atomic():
            team = Participant.objects.create(
                competition=challenge.competition,
                kind=Participant.Kind.TEAM,
                name=name,
                short_name=name[:40],
                logo_url=logo_url,
                managed_by=user,
                metadata={"cleanup": True},
            )
            from apps.core.funnel import record_entrants

            record_entrants(challenge.competition, actor=user)
    except IntegrityError:
        raise ValidationError({"name": "A team with this name is already registered."}) from None
    TeamProfile.objects.create(
        participant=team,
        team_type=team_type,
        school_name=school_name,
        community_partner=community_partner,
        motto=motto.strip(),
    )
    # Registering a team makes its manager a member, so the challenge shows
    # under their competitions and stays visible if it is private.
    if role_in(challenge.competition, user) is None:
        Membership.objects.create(
            competition=challenge.competition, user=user, role=Role.MEMBER
        )
    return team


def find_volunteer(team: Participant, name: str) -> Volunteer | None:
    return Volunteer.objects.filter(
        team=team, name__iexact=name.strip(), erased_at__isnull=True
    ).first()


def _age_band(age_band: str | None, is_minor: bool) -> str:
    """Young, adult or elder. Anyone under 18 is a young person, never an elder."""

    band = age_band or (Volunteer.AgeBand.YOUNG if is_minor else Volunteer.AgeBand.ADULT)
    if band not in Volunteer.AgeBand.values:
        raise ValidationError({"age_band": "Choose young person, adult or elder."})
    if is_minor and band == Volunteer.AgeBand.ELDER:
        raise ValidationError({"age_band": "A child cannot be recorded as an elder."})
    if is_minor:
        return Volunteer.AgeBand.YOUNG
    return band


def roster_count(team: Participant) -> int:
    return Volunteer.objects.filter(team=team, erased_at__isnull=True).count()


def add_volunteer(
    challenge: Challenge,
    team: Participant,
    *,
    name: str,
    group: str = Volunteer.Group.RESIDENT,
    is_minor: bool = False,
    age_band: str | None = None,
    is_new_recruit: bool | None = None,
) -> Volunteer:
    name = " ".join((name or "").split())
    if not name:
        raise ValidationError({"name": "Enter the person's name."})
    band = _age_band(age_band, is_minor)
    existing = find_volunteer(team, name)
    if existing:
        updates = []
        if is_minor and not existing.is_minor:
            existing.is_minor = True
            existing.age_band = Volunteer.AgeBand.YOUNG
            updates += ["is_minor", "age_band", "updated_at"]
        elif band != existing.age_band and not existing.is_minor:
            existing.age_band = band
            updates += ["age_band", "updated_at"]
        if updates:
            existing.save(update_fields=updates)
        return existing
    if roster_count(team) >= challenge.team_size_max:
        raise ValidationError(
            {"name": f"A team can have at most {challenge.team_size_max} people."}
        )
    if is_new_recruit is None:
        # Anyone who joins after the team's first clean-up was recruited by it.
        is_new_recruit = CleanupEvent.objects.filter(
            team=team,
            status__in=(CleanupEvent.Status.SUBMITTED, CleanupEvent.Status.VERIFIED),
        ).exists()
    return Volunteer.objects.create(
        team=team,
        name=name[:120],
        group=group,
        is_minor=is_minor,
        age_band=band,
        is_new_recruit=is_new_recruit,
        notice_given_at=timezone.now(),
    )


@transaction.atomic
def erase_volunteer(volunteer: Volunteer) -> bool:
    """Remove a person's details on request.

    Someone who never checked in is deleted outright. Someone who did keeps an
    anonymous row so the verified head count they were part of stays true.
    Returns True when the row was deleted.
    """

    if not volunteer.checkins.exists():
        volunteer.delete()
        return True
    volunteer.name = ERASED_NAME
    volunteer.user = None
    volunteer.erased_at = timezone.now()
    volunteer.save(update_fields=["name", "user", "erased_at", "updated_at"])
    volunteer.checkins.update(guardian_name="")
    return False


# -- events and check-ins ---------------------------------------------------


def editable_event(event: CleanupEvent) -> None:
    if event.status in (CleanupEvent.Status.SUBMITTED, CleanupEvent.Status.VERIFIED):
        raise ValidationError(
            {"detail": "This clean-up has been sent for review and can no longer be changed."}
        )


def site_for(challenge: Challenge, team: Participant, *, site_id=None, name="", latitude=None, longitude=None):
    if site_id:
        site = CleanupSite.objects.filter(pk=site_id, challenge=challenge, team=team).first()
        if site is None:
            raise ValidationError({"site_id": "Choose one of this team's sites."})
        return site
    name = (name or "").strip()
    if not name:
        return None
    site = CleanupSite.objects.filter(challenge=challenge, team=team, name__iexact=name).first()
    if site is None:
        site = CleanupSite.objects.create(
            challenge=challenge, team=team, name=name[:160], latitude=latitude, longitude=longitude
        )
    elif site.latitude is None and latitude is not None:
        site.latitude, site.longitude = latitude, longitude
        site.save(update_fields=["latitude", "longitude", "updated_at"])
    return site


def media_for(user, media_id, *, images_only: bool = False) -> MediaAsset:
    """An uploaded file the caller owns and that has finished uploading."""

    asset = MediaAsset.objects.filter(pk=media_id, owner=user).first()
    if asset is None:
        raise ValidationError({"media_id": "Upload the file first, then attach it."})
    if asset.status not in (MediaAsset.Status.READY, MediaAsset.Status.PROCESSING):
        raise ValidationError({"media_id": "That upload did not finish. Try again."})
    if images_only and asset.kind != MediaAsset.Kind.IMAGE:
        raise ValidationError({"media_id": "Attach a photo."})
    return asset


@transaction.atomic
def check_in(
    event: CleanupEvent,
    *,
    name: str,
    group: str = Volunteer.Group.RESIDENT,
    is_minor: bool = False,
    age_band: str | None = None,
    guardian_consent: bool | None = None,
    guardian_name: str = "",
    method: str = CheckIn.Method.NAME,
    actor=None,
    hours: Decimal | None = None,
    is_new_recruit: bool | None = None,
) -> tuple[CheckIn, bool]:
    """Check one person in at a clean-up. Returns the check-in and whether it is new.

    Someone under 18 is only checked in once a parent or guardian has answered
    whether photos of the child may be published. Checking in never depends on
    saying yes: a "no" keeps the event's photos out of the public gallery.
    """

    challenge = event.challenge
    require_phase(challenge, "cleanup")
    editable_event(event)
    if method == CheckIn.Method.QR and not event.checkin_open:
        raise ValidationError({"detail": "Check-in for this clean-up has closed."})

    volunteer = add_volunteer(
        challenge,
        event.team,
        name=name,
        group=group,
        is_minor=is_minor,
        age_band=age_band,
        is_new_recruit=is_new_recruit,
    )
    minor = volunteer.is_minor or is_minor
    guardian_name = " ".join((guardian_name or "").split())
    if minor:
        if guardian_consent is None:
            raise ValidationError(
                {
                    "guardian_consent": (
                        "A parent or guardian must say whether photos of this child "
                        "may be published before they are checked in."
                    )
                }
            )
        if not guardian_name:
            raise ValidationError(
                {"guardian_name": "Enter the name of the parent or guardian who answered."}
            )
    else:
        guardian_consent, guardian_name = None, ""

    if minor and not volunteer.is_minor:
        volunteer.is_minor = True
        volunteer.save(update_fields=["is_minor", "updated_at"])

    existing = CheckIn.objects.filter(event=event, volunteer=volunteer).first()
    if existing:
        return existing, False

    staff = actor if getattr(actor, "is_authenticated", False) else None
    checkin = CheckIn.objects.create(
        event=event,
        volunteer=volunteer,
        method=method,
        hours=hours if hours is not None else Decimal(event.duration_minutes) / Decimal(60),
        guardian_consent=guardian_consent,
        guardian_name=guardian_name[:120],
        consent_recorded_at=timezone.now() if minor else None,
        consent_recorded_by=staff if minor else None,
        recorded_by=staff,
    )
    return checkin, True


def photo_hold_event_ids(challenge: Challenge) -> set:
    """Events whose photos stay private: a child there has no guardian consent."""

    return set(
        CheckIn.objects.filter(event__challenge=challenge, volunteer__is_minor=True)
        .exclude(guardian_consent=True)
        .values_list("event_id", flat=True)
    )


def submit_event(event: CleanupEvent, user) -> CleanupEvent:
    require_phase(event.challenge, "cleanup")
    editable_event(event)
    problems = {}
    if event.group_photo_id is None:
        problems["group_photo"] = "Add a group photo of everyone at the clean-up."
    if not event.checkins.exists():
        problems["checkins"] = "Check in at least one person."
    size = roster_count(event.team)
    if size < event.challenge.team_size_min:
        problems["roster"] = (
            f"A team needs at least {event.challenge.team_size_min} people. This one has {size}."
        )
    if problems:
        raise ValidationError(problems)
    event.status = CleanupEvent.Status.SUBMITTED
    event.checkin_open = False
    event.review_note = ""
    event.save(update_fields=["status", "checkin_open", "review_note", "updated_at"])
    return event


def _decision(decision: str, note: str) -> str:
    if decision not in ("approve", "reject"):
        raise ValidationError({"decision": "Choose approve or reject."})
    if decision == "reject" and not (note or "").strip():
        raise ValidationError({"note": "Say why, so the team can fix it."})
    return decision


@transaction.atomic
def review_event(event: CleanupEvent, user, decision: str, note: str = "") -> CleanupEvent:
    challenge = event.challenge
    require_organiser(challenge, user)
    require_open(challenge)
    decision = _decision(decision, note)
    if event.status == CleanupEvent.Status.DRAFT:
        raise ValidationError({"detail": "The team has not sent this clean-up for review yet."})
    before = event.status
    event.status = (
        CleanupEvent.Status.VERIFIED if decision == "approve" else CleanupEvent.Status.REJECTED
    )
    event.review_note = (note or "").strip()[:280]
    event.reviewed_by = user
    event.reviewed_at = timezone.now()
    # A rejected event reopens so the team can correct it and send it again.
    event.checkin_open = decision == "reject"
    event.save()
    audit(
        challenge,
        user,
        f"event.{event.status}",
        f"{event.title}: {event.checkins.count()} check-ins {event.get_status_display().lower()}",
        team=event.team,
        before={"status": before},
        after={"status": event.status, "note": event.review_note},
    )
    sync_badges(challenge)
    return event


# -- evidence ---------------------------------------------------------------

NEEDS_PHOTO = {Evidence.Kind.BEFORE, Evidence.Kind.AFTER, Evidence.Kind.LASTING}
NEEDS_PROOF = {
    Evidence.Kind.HOUSEHOLD,
    Evidence.Kind.SCHOOL,
    Evidence.Kind.PRESENTATION,
    Evidence.Kind.CREATIVE,
    Evidence.Kind.OTHER,
}
COUNTED = {Evidence.Kind.HOUSEHOLD, Evidence.Kind.SCHOOL, Evidence.Kind.OTHER}


@transaction.atomic
def submit_evidence(challenge: Challenge, team: Participant, user, data: dict) -> Evidence:
    kind = data["kind"]
    require_phase(challenge, "before" if kind == Evidence.Kind.BEFORE else "after")

    media = media_for(user, data["media_id"]) if data.get("media_id") else None
    link = (data.get("link") or "").strip()
    caption = (data.get("caption") or "").strip()
    latitude, longitude = data.get("latitude"), data.get("longitude")
    captured_at = data.get("captured_at")
    errors: dict = {}

    if kind in NEEDS_PHOTO and (media is None or media.kind != MediaAsset.Kind.IMAGE):
        errors["media_id"] = "Attach a photo."
    if kind in NEEDS_PROOF and media is None and not link:
        errors["media_id"] = "Attach a photo or video, or paste a link."
    if kind == Evidence.Kind.SOCIAL_POST:
        if not link:
            errors["link"] = "Paste the link to the post."
        elif Evidence.objects.filter(
            challenge=challenge, kind=kind, link__iexact=link
        ).exclude(status=ReviewStatus.REJECTED).exists():
            errors["link"] = "This post has already been submitted."
    if kind in (Evidence.Kind.BEFORE, Evidence.Kind.AFTER):
        if latitude is None or longitude is None:
            errors["latitude"] = "Turn on location so the photo can be pinned on the map."
        if captured_at is None:
            errors["captured_at"] = "The date and time the photo was taken is needed."
    if kind in (Evidence.Kind.LASTING, Evidence.Kind.COMMITMENT) and not caption:
        errors["caption"] = "Describe it in a sentence."

    category = None
    if data.get("category_id"):
        category = ScoreCategory.objects.filter(pk=data["category_id"], challenge=challenge).first()
    if kind == Evidence.Kind.OTHER and category is None:
        errors["category_id"] = "Choose the scoring category this evidence is for."

    event = None
    if data.get("event_id"):
        event = CleanupEvent.objects.filter(pk=data["event_id"], challenge=challenge, team=team).first()

    site = None
    if kind in (Evidence.Kind.BEFORE, Evidence.Kind.AFTER):
        site = site_for(
            challenge,
            team,
            site_id=data.get("site_id"),
            name=data.get("site_name") or "",
            latitude=latitude,
            longitude=longitude,
        )
        if site is None:
            errors["site_name"] = "Name the spot, so the after photo can be matched to it."
        elif kind == Evidence.Kind.AFTER and not site.evidence.filter(
            kind=Evidence.Kind.BEFORE
        ).exclude(status=ReviewStatus.REJECTED).exists():
            errors["site_id"] = "This spot has no before photo yet. Add that first."
    if errors:
        raise ValidationError(errors)

    quantity = Decimal(str(data.get("quantity") or 1)) if kind in COUNTED else Decimal(1)
    return Evidence.objects.create(
        challenge=challenge,
        team=team,
        event=event,
        site=site,
        category=category,
        kind=kind,
        media=media,
        link=link,
        caption=caption[:280],
        quantity=quantity,
        latitude=latitude,
        longitude=longitude,
        captured_at=captured_at or timezone.now(),
        submitted_by=user,
    )


@transaction.atomic
def submit_recycling(challenge: Challenge, team: Participant, user, data: dict) -> RecyclingEntry:
    require_phase(challenge, "cleanup")
    materials = {item["key"]: item for item in challenge.materials or []}
    material = data["material"]
    if material not in materials:
        raise ValidationError({"material": "Choose one of the materials for this challenge."})
    if not data.get("proof_id"):
        raise ValidationError(
            {"proof_id": "Attach the buy-back slip or a photo of the weigh-in."}
        )
    proof = media_for(user, data["proof_id"], images_only=True)
    event = None
    if data.get("event_id"):
        event = CleanupEvent.objects.filter(pk=data["event_id"], challenge=challenge, team=team).first()
    return RecyclingEntry.objects.create(
        challenge=challenge,
        team=team,
        event=event,
        material=material,
        kg=data["kg"],
        is_sorted=bool(data.get("is_sorted")),
        proof=proof,
        proof_kind=data.get("proof_kind") or RecyclingEntry.ProofKind.WEIGH_IN,
        captured_at=data.get("captured_at") or timezone.now(),
        submitted_by=user,
    )


@transaction.atomic
def review_record(record: Evidence | RecyclingEntry, user, decision: str, note: str = ""):
    """Approve or reject a piece of evidence or a recycling entry."""

    challenge = record.challenge
    require_organiser(challenge, user)
    require_open(challenge)
    decision = _decision(decision, note)
    before = record.status
    record.status = ReviewStatus.APPROVED if decision == "approve" else ReviewStatus.REJECTED
    record.review_note = (note or "").strip()[:280]
    record.reviewed_by = user
    record.reviewed_at = timezone.now()
    record.save()
    if isinstance(record, RecyclingEntry):
        action, what = "recycling", f"{record.kg} kg {record.material}"
    else:
        action, what = "evidence", record.get_kind_display()
    audit(
        challenge,
        user,
        f"{action}.{record.status}",
        f"{what} {record.get_status_display().lower()}",
        team=record.team,
        category=getattr(record, "category", None),
        before={"status": before},
        after={"status": record.status, "note": record.review_note},
    )
    sync_badges(challenge)
    return record


# -- judging ----------------------------------------------------------------


@transaction.atomic
def add_judge(challenge: Challenge, organiser, email: str) -> Judge:
    from django.contrib.auth import get_user_model

    require_organiser(challenge, organiser)
    user = get_user_model().objects.filter(email__iexact=(email or "").strip()).first()
    if user is None:
        raise ValidationError(
            {"email": "No Fair Measure account uses that email. Ask the judge to sign up first."}
        )
    judge, _ = Judge.objects.get_or_create(challenge=challenge, user=user)
    if role_in(challenge.competition, user) is None:
        Membership.objects.create(
            competition=challenge.competition, user=user, role=Role.MEMBER, invited_by=organiser
        )
    return judge


@transaction.atomic
def save_judge_score(
    challenge: Challenge,
    judge,
    *,
    team: Participant,
    category: ScoreCategory,
    scores: dict,
    comment: str = "",
) -> JudgeScore:
    if not is_judge(challenge, judge):
        raise PermissionDenied("Only judges appointed to this challenge can score.")
    require_phase(challenge, "judging")
    if category.kind != ScoreCategory.Kind.JUDGED or not category.is_active:
        raise ValidationError(
            {"category_id": "This category is measured from verified records, not judged."}
        )
    if manages_team(team, judge):
        raise PermissionDenied("You manage this team, so another judge must score it.")

    cleaned: dict = {}
    errors: dict = {}
    for item in category.rubric or []:
        key, maximum = item["key"], Decimal(str(item.get("max") or 0))
        if key not in scores or scores[key] in (None, ""):
            errors[key] = "Give a mark for every line of the rubric."
            continue
        try:
            value = Decimal(str(scores[key]))
        except (ArithmeticError, ValueError):
            errors[key] = "Enter a number."
            continue
        if value < 0 or value > maximum:
            errors[key] = f"Give a mark from 0 to {maximum.normalize():f}."
            continue
        cleaned[key] = float(value)
    if errors:
        raise ValidationError({"scores": errors})

    total = sum(Decimal(str(value)) for value in cleaned.values())
    existing = JudgeScore.objects.filter(category=category, team=team, judge=judge).first()
    before = (
        {"scores": existing.scores, "total": float(existing.total), "comment": existing.comment}
        if existing
        else {}
    )
    if existing:
        existing.scores, existing.total, existing.comment = cleaned, total, comment[:400]
        existing.save()
        score = existing
    else:
        score = JudgeScore.objects.create(
            challenge=challenge,
            category=category,
            team=team,
            judge=judge,
            scores=cleaned,
            total=total,
            comment=comment[:400],
        )
    audit(
        challenge,
        judge,
        "judge_score.updated" if existing else "judge_score.created",
        f"{category.name}: {team.name} scored {total.normalize():f}",
        team=team,
        category=category,
        before=before,
        after={"scores": cleaned, "total": float(total), "comment": score.comment},
    )
    return score


@transaction.atomic
def cast_badge_vote(challenge: Challenge, judge, *, team: Participant, badge: Badge, awarded: bool) -> BadgeVote:
    """A judge says whether a team has earned a badge they award by looking."""

    if not is_judge(challenge, judge):
        raise PermissionDenied("Only judges appointed to this challenge can award badges.")
    require_phase(challenge, "judging")
    if badge.awarded_by != Badge.AwardedBy.JUDGES:
        raise ValidationError({"badge_id": "This badge is earned from the records, not awarded by a judge."})
    if manages_team(team, judge):
        raise PermissionDenied("You manage this team, so another judge must decide.")
    vote, _ = BadgeVote.objects.update_or_create(
        badge=badge,
        team=team,
        judge=judge,
        defaults={"awarded": awarded},
    )
    audit(
        challenge,
        judge,
        "badge.awarded" if awarded else "badge.withheld",
        f"{badge.name}: {team.name} {'awarded' if awarded else 'not awarded'}",
        team=team,
        after={"awarded": awarded},
    )
    sync_badges(challenge)
    return vote


# -- scoring set-up ---------------------------------------------------------


def unique_key(queryset, base: str) -> str:
    base = slugify(base)[:50] or "item"
    key, counter = base, 2
    while queryset.filter(key=key).exists():
        key = f"{base}-{counter}"
        counter += 1
    return key


def check_metric(metric: str) -> str:
    if metric not in METRICS:
        raise ValidationError({"metric": "Choose one of the listed things to count."})
    return metric


def snapshot(instance, fields: list[str]) -> dict:
    out = {}
    for field in fields:
        value = getattr(instance, field)
        out[field] = float(value) if isinstance(value, Decimal) else value
    return out


# -- results ----------------------------------------------------------------


@transaction.atomic
def finalise_results(challenge: Challenge, user) -> Challenge:
    from .scoring import Scoreboard, provisional_awards

    require_organiser(challenge, user)
    if challenge.results_final:
        return challenge
    board = Scoreboard(challenge)
    sync_badges(challenge, board)
    winners = {}
    for row in provisional_awards(challenge, board):
        Award.objects.filter(pk=row["id"]).update(
            winner_id=row["winner_id"], winning_value=row["value"]
        )
        winners[row["name"]] = row["winner_name"]
    challenge.results_final = True
    challenge.results_final_at = timezone.now()
    challenge.phase = Challenge.Phase.COMPLETE
    challenge.save(update_fields=["results_final", "results_final_at", "phase", "updated_at"])
    audit(challenge, user, "results.final", "Results made final", after={"winners": winners})
    return challenge


@transaction.atomic
def reopen_results(challenge: Challenge, user) -> Challenge:
    require_organiser(challenge, user)
    if not challenge.results_final:
        return challenge
    challenge.results_final = False
    challenge.results_final_at = None
    challenge.phase = Challenge.Phase.JUDGING
    challenge.save(update_fields=["results_final", "results_final_at", "phase", "updated_at"])
    Award.objects.filter(challenge=challenge).update(winner=None, winning_value=None)
    audit(challenge, user, "results.reopened", "Results reopened for changes")
    return challenge


def is_cleanup_competition(competition) -> bool:
    return (competition.settings_json or {}).get("preset") == "clean_and_proud"
