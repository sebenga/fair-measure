"""Clean & Proud Challenge: a community clean-up competition.

A challenge hangs off a normal `Competition`, and a team is a normal
`Participant`, so membership, roles, sponsors and privacy all work as they do
everywhere else. What is added here is what only a clean-up needs: volunteers,
events and check-ins, evidence, recycling weigh-ins, judges and their scores,
badges and trophies.

Scoring is rows, not code. A `ScoreCategory` carries a weight; a `ScoringRule`
says what earns points inside it; a `Threshold` adds a bonus at a turnout or
weight milestone. Organisers can edit or add any of them.
"""

from __future__ import annotations

import secrets

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models
from django.utils.translation import gettext_lazy as _

from apps.competitions.models import Competition, Participant
from apps.core.models import BaseModel
from apps.media_assets.models import MediaAsset


def _checkin_code() -> str:
    return secrets.token_urlsafe(9)


class ReviewStatus(models.TextChoices):
    PENDING = "pending", _("Waiting for review")
    APPROVED = "approved", _("Approved")
    REJECTED = "rejected", _("Rejected")


class ChallengeTemplate(BaseModel):
    """A reusable starting point. The default one is seeded by a migration."""

    key = models.SlugField(max_length=60, unique=True)
    name = models.CharField(max_length=120)
    description = models.TextField(blank=True)
    config = models.JSONField(
        default=dict,
        help_text=_("Categories, rules, thresholds, badges, awards and targets copied into each new challenge."),
    )
    is_default = models.BooleanField(default=False)

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class Challenge(BaseModel):
    """The clean-up settings of one competition."""

    class Phase(models.TextChoices):
        REGISTRATION = "registration", _("Registration and before photos")
        CLEANUPS = "cleanups", _("Clean-ups")
        EVIDENCE = "evidence", _("After photos and presentations")
        JUDGING = "judging", _("Judging and prize-giving")
        COMPLETE = "complete", _("Complete")

    competition = models.OneToOneField(
        Competition, on_delete=models.CASCADE, related_name="cleanup_challenge"
    )
    template = models.ForeignKey(
        ChallengeTemplate, on_delete=models.SET_NULL, null=True, blank=True, related_name="challenges"
    )
    area = models.CharField(max_length=160, blank=True, help_text=_("Area or ward being cleaned."))
    hashtag = models.CharField(max_length=60, blank=True)
    phase = models.CharField(max_length=16, choices=Phase.choices, default=Phase.REGISTRATION)
    prizes = models.JSONField(default=list, blank=True, help_text=_("[{title, description, sponsor}]"))
    materials = models.JSONField(default=list, blank=True, help_text=_("[{key, label}]"))
    stretch_targets = models.JSONField(default=dict, blank=True)
    minimum_targets = models.JSONField(
        default=dict,
        blank=True,
        help_text=_("The floor the ward set out to reach, e.g. {teams: 10, participants: 150}."),
    )
    milestones = models.JSONField(
        default=list,
        blank=True,
        help_text=_("Ward milestones shown on the home counters, e.g. 50 volunteers."),
    )
    team_size_min = models.PositiveSmallIntegerField(default=5)
    team_size_max = models.PositiveSmallIntegerField(default=15)
    site_match_metres = models.PositiveIntegerField(
        default=150,
        help_text=_("How close the after photo must be to the before photo to count as the same spot."),
    )
    highlight_video_url = models.URLField(blank=True)
    results_final = models.BooleanField(default=False)
    results_final_at = models.DateTimeField(null=True, blank=True)

    def __str__(self) -> str:
        return f"Clean & Proud: {self.competition.name}"


class ScoreCategory(BaseModel):
    class Kind(models.TextChoices):
        MEASURED = "measured", _("Measured from verified records")
        JUDGED = "judged", _("Scored by judges against a rubric")

    class Scaling(models.TextChoices):
        # The leading team earns the full weight and the rest a share of it, so
        # the scoreboard stays out of the total weight however large teams grow.
        RELATIVE = "relative", _("Share of the weight, measured against the leading team")
        # Raw points count as they are. A rule can still cap its own points.
        DIRECT = "direct", _("Raw points. A rule can set its own cap.")

    challenge = models.ForeignKey(Challenge, on_delete=models.CASCADE, related_name="categories")
    key = models.SlugField(max_length=60)
    name = models.CharField(max_length=120)
    description = models.TextField(blank=True)
    weight = models.DecimalField(
        max_digits=7, decimal_places=2, default=10, validators=[MinValueValidator(0)]
    )
    kind = models.CharField(max_length=12, choices=Kind.choices, default=Kind.MEASURED)
    scaling = models.CharField(max_length=12, choices=Scaling.choices, default=Scaling.RELATIVE)
    rubric = models.JSONField(default=list, blank=True, help_text=_("[{key, label, max}] for judged categories."))
    display_order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["display_order", "name"]
        verbose_name_plural = "score categories"
        constraints = [
            models.UniqueConstraint(fields=["challenge", "key"], name="uniq_cleanup_category_key")
        ]

    @property
    def competition(self):
        return self.challenge.competition

    def __str__(self) -> str:
        return f"{self.name} ({self.weight})"


class ScoringRule(BaseModel):
    category = models.ForeignKey(ScoreCategory, on_delete=models.CASCADE, related_name="rules")
    label = models.CharField(max_length=160)
    metric = models.CharField(max_length=40)
    points = models.DecimalField(max_digits=9, decimal_places=3, default=1)
    # When set, this rule stops earning once the points reach the cap.
    points_cap = models.DecimalField(
        max_digits=9, decimal_places=2, null=True, blank=True, validators=[MinValueValidator(0)]
    )
    display_order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["display_order", "created_at"]

    def __str__(self) -> str:
        return f"{self.label}: {self.points} per {self.metric}"


class Badge(BaseModel):
    challenge = models.ForeignKey(Challenge, on_delete=models.CASCADE, related_name="badges")
    key = models.SlugField(max_length=60)
    name = models.CharField(max_length=120)
    description = models.TextField(blank=True)
    icon = models.CharField(max_length=60, blank=True)

    class AwardedBy(models.TextChoices):
        METRIC = "metric", _("Earned from the verified records")
        JUDGES = "judges", _("Awarded by the judges")

    # Judges award a badge by comparing the evidence, rather than a count unlocking it.
    awarded_by = models.CharField(max_length=12, choices=AwardedBy.choices, default=AwardedBy.METRIC)
    # Empty when the badge is unlocked by a threshold or by the judges.
    metric = models.CharField(max_length=40, blank=True)
    value = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    display_order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["display_order", "name"]
        constraints = [
            models.UniqueConstraint(fields=["challenge", "key"], name="uniq_cleanup_badge_key")
        ]

    def __str__(self) -> str:
        return self.name


class Threshold(BaseModel):
    """A bonus, and usually a badge, once a team's count reaches a value."""

    category = models.ForeignKey(ScoreCategory, on_delete=models.CASCADE, related_name="thresholds")
    metric = models.CharField(max_length=40)
    value = models.DecimalField(max_digits=12, decimal_places=2, validators=[MinValueValidator(0)])
    bonus_points = models.DecimalField(max_digits=9, decimal_places=2, default=0)
    badge = models.ForeignKey(
        Badge, on_delete=models.SET_NULL, null=True, blank=True, related_name="thresholds"
    )

    class Meta:
        ordering = ["metric", "value"]

    def __str__(self) -> str:
        return f"{self.metric} >= {self.value}: +{self.bonus_points}"


class TeamProfile(BaseModel):
    """Clean-up details of a team. The team itself is a `Participant`."""

    class TeamType(models.TextChoices):
        SCHOOL = "school", _("School")
        COMMUNITY = "community", _("Community group")
        CHURCH = "church", _("Church or faith group")
        SPORTS_CLUB = "sports_club", _("Sports club")
        BUSINESS = "business", _("Business")
        OTHER = "other", _("Other")

    participant = models.OneToOneField(
        Participant, on_delete=models.CASCADE, related_name="cleanup_team"
    )
    team_type = models.CharField(max_length=16, choices=TeamType.choices, default=TeamType.COMMUNITY)
    school_name = models.CharField(max_length=160, blank=True)
    community_partner = models.CharField(max_length=160, blank=True)
    motto = models.CharField(max_length=160, blank=True)

    @property
    def competition(self):
        return self.participant.competition

    def __str__(self) -> str:
        return self.participant.name


class Volunteer(BaseModel):
    """A person on a team.

    Kept to the minimum needed to verify turnout and print a certificate: a
    name, a broad group, and whether they are under 18. No identity numbers,
    birth dates, addresses or contact details are stored. Names are only shown
    to the team's managers and the organisers.
    """

    class Group(models.TextChoices):
        LEARNER = "learner", _("Learner")
        RESIDENT = "resident", _("Resident")
        EDUCATOR = "educator", _("Educator")
        BUSINESS = "business", _("Business volunteer")
        OTHER = "other", _("Other")

    class AgeBand(models.TextChoices):
        YOUNG = "young", _("Young person")
        ADULT = "adult", _("Adult")
        ELDER = "elder", _("Elder")

    team = models.ForeignKey(
        Participant, on_delete=models.CASCADE, related_name="cleanup_volunteers"
    )
    name = models.CharField(max_length=120)
    group = models.CharField(max_length=12, choices=Group.choices, default=Group.RESIDENT)
    is_minor = models.BooleanField(default=False)
    age_band = models.CharField(max_length=8, choices=AgeBand.choices, default=AgeBand.ADULT)
    is_new_recruit = models.BooleanField(
        default=False, help_text=_("Joined after the team's first clean-up.")
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="cleanup_volunteering",
    )
    # POPIA: the person (or their guardian) was told what is kept and why.
    notice_given_at = models.DateTimeField(null=True, blank=True)
    erased_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["name"]
        indexes = [models.Index(fields=["team", "name"])]

    @property
    def competition(self):
        return self.team.competition

    def __str__(self) -> str:
        return self.name


class CleanupSite(BaseModel):
    """A spot a team is cleaning, pinned on the map."""

    challenge = models.ForeignKey(Challenge, on_delete=models.CASCADE, related_name="sites")
    team = models.ForeignKey(Participant, on_delete=models.CASCADE, related_name="cleanup_sites")
    name = models.CharField(max_length=160)
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class CleanupEvent(BaseModel):
    class Status(models.TextChoices):
        DRAFT = "draft", _("Open")
        SUBMITTED = "submitted", _("Waiting for review")
        VERIFIED = "verified", _("Verified")
        REJECTED = "rejected", _("Rejected")

    challenge = models.ForeignKey(Challenge, on_delete=models.CASCADE, related_name="events")
    team = models.ForeignKey(Participant, on_delete=models.CASCADE, related_name="cleanup_events")
    site = models.ForeignKey(
        CleanupSite, on_delete=models.SET_NULL, null=True, blank=True, related_name="events"
    )
    title = models.CharField(max_length=160)
    starts_at = models.DateTimeField()
    duration_minutes = models.PositiveIntegerField(default=120)
    notes = models.TextField(blank=True)
    is_joint = models.BooleanField(
        default=False, help_text=_("A school and a community group cleaned together.")
    )
    partner_name = models.CharField(max_length=160, blank=True)
    ward_support = models.BooleanField(default=False)
    ward_support_note = models.CharField(max_length=200, blank=True)
    group_photo = models.ForeignKey(
        MediaAsset, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    # Printed as a QR code at the site. Anyone holding it can check in while open.
    checkin_code = models.CharField(max_length=24, unique=True, default=_checkin_code)
    checkin_open = models.BooleanField(default=True)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.DRAFT)
    review_note = models.CharField(max_length=280, blank=True)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )

    class Meta:
        ordering = ["-starts_at"]
        indexes = [models.Index(fields=["challenge", "status"])]

    @property
    def competition(self):
        return self.challenge.competition

    def __str__(self) -> str:
        return f"{self.title} ({self.team})"


class CheckIn(BaseModel):
    class Method(models.TextChoices):
        NAME = "name", _("Name entered by the team")
        QR = "qr", _("Scanned the site QR code")

    event = models.ForeignKey(CleanupEvent, on_delete=models.CASCADE, related_name="checkins")
    volunteer = models.ForeignKey(Volunteer, on_delete=models.CASCADE, related_name="checkins")
    method = models.CharField(max_length=8, choices=Method.choices, default=Method.NAME)
    hours = models.DecimalField(max_digits=5, decimal_places=2, default=2)
    # Under-18s only. None means an adult; True or False is the guardian's answer
    # on whether photos of the child may be published.
    guardian_consent = models.BooleanField(null=True, blank=True)
    guardian_name = models.CharField(max_length=120, blank=True)
    consent_recorded_at = models.DateTimeField(null=True, blank=True)
    consent_recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )

    class Meta:
        ordering = ["created_at"]
        constraints = [
            models.UniqueConstraint(fields=["event", "volunteer"], name="uniq_cleanup_checkin")
        ]

    def __str__(self) -> str:
        return f"{self.volunteer} at {self.event}"


class Evidence(BaseModel):
    class Kind(models.TextChoices):
        BEFORE = "before", _("Before photo")
        AFTER = "after", _("After photo")
        SOCIAL_POST = "social_post", _("Social media post")
        HOUSEHOLD = "household_signup", _("Households signed up")
        SCHOOL = "school_signup", _("Schools signed up")
        LASTING = "lasting_project", _("Lasting project")
        COMMITMENT = "monthly_commitment", _("Monthly clean-up commitment")
        PRESENTATION = "presentation", _("Presentation")
        CREATIVE = "creative", _("Creative work")
        OTHER = "other", _("Other evidence")

    challenge = models.ForeignKey(Challenge, on_delete=models.CASCADE, related_name="evidence")
    team = models.ForeignKey(Participant, on_delete=models.CASCADE, related_name="cleanup_evidence")
    event = models.ForeignKey(
        CleanupEvent, on_delete=models.SET_NULL, null=True, blank=True, related_name="evidence"
    )
    site = models.ForeignKey(
        CleanupSite, on_delete=models.SET_NULL, null=True, blank=True, related_name="evidence"
    )
    category = models.ForeignKey(
        ScoreCategory, on_delete=models.SET_NULL, null=True, blank=True, related_name="evidence"
    )
    kind = models.CharField(max_length=24, choices=Kind.choices)
    media = models.ForeignKey(
        MediaAsset, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    link = models.URLField(blank=True, max_length=500)
    caption = models.CharField(max_length=280, blank=True)
    quantity = models.DecimalField(
        max_digits=9, decimal_places=2, default=1, validators=[MinValueValidator(0)]
    )
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    captured_at = models.DateTimeField(null=True, blank=True)
    status = models.CharField(
        max_length=12, choices=ReviewStatus.choices, default=ReviewStatus.PENDING
    )
    review_note = models.CharField(max_length=280, blank=True)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )

    class Meta:
        ordering = ["-created_at"]
        verbose_name_plural = "evidence"
        indexes = [models.Index(fields=["challenge", "status", "kind"])]

    @property
    def competition(self):
        return self.challenge.competition

    def __str__(self) -> str:
        return f"{self.get_kind_display()} · {self.team}"


class RecyclingEntry(BaseModel):
    class ProofKind(models.TextChoices):
        BUYBACK_SLIP = "buyback_slip", _("Buy-back slip")
        WEIGH_IN = "weigh_in", _("Weigh-in photo")

    challenge = models.ForeignKey(Challenge, on_delete=models.CASCADE, related_name="recycling")
    team = models.ForeignKey(Participant, on_delete=models.CASCADE, related_name="cleanup_recycling")
    event = models.ForeignKey(
        CleanupEvent, on_delete=models.SET_NULL, null=True, blank=True, related_name="recycling"
    )
    material = models.CharField(max_length=40)
    kg = models.DecimalField(max_digits=9, decimal_places=2, validators=[MinValueValidator(0.01)])
    is_sorted = models.BooleanField(default=False)
    proof = models.ForeignKey(
        MediaAsset, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    proof_kind = models.CharField(
        max_length=16, choices=ProofKind.choices, default=ProofKind.WEIGH_IN
    )
    captured_at = models.DateTimeField(null=True, blank=True)
    status = models.CharField(
        max_length=12, choices=ReviewStatus.choices, default=ReviewStatus.PENDING
    )
    review_note = models.CharField(max_length=280, blank=True)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )

    class Meta:
        ordering = ["-created_at"]
        verbose_name_plural = "recycling entries"
        indexes = [models.Index(fields=["challenge", "status"])]

    @property
    def competition(self):
        return self.challenge.competition

    def __str__(self) -> str:
        return f"{self.kg} kg {self.material} · {self.team}"


class Judge(BaseModel):
    challenge = models.ForeignKey(Challenge, on_delete=models.CASCADE, related_name="judges")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="cleanup_judging"
    )

    class Meta:
        ordering = ["created_at"]
        constraints = [
            models.UniqueConstraint(fields=["challenge", "user"], name="uniq_cleanup_judge")
        ]

    def __str__(self) -> str:
        return f"{self.user} judges {self.challenge}"


class JudgeScore(BaseModel):
    challenge = models.ForeignKey(Challenge, on_delete=models.CASCADE, related_name="judge_scores")
    category = models.ForeignKey(ScoreCategory, on_delete=models.CASCADE, related_name="judge_scores")
    team = models.ForeignKey(Participant, on_delete=models.CASCADE, related_name="cleanup_judge_scores")
    judge = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="cleanup_scores"
    )
    scores = models.JSONField(default=dict, help_text=_("{rubric key: marks}"))
    total = models.DecimalField(max_digits=7, decimal_places=2, default=0)
    comment = models.CharField(max_length=400, blank=True)

    class Meta:
        ordering = ["-updated_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["category", "team", "judge"], name="uniq_cleanup_judge_score"
            )
        ]

    def __str__(self) -> str:
        return f"{self.judge} · {self.team} · {self.category.name}: {self.total}"


class ScoreAudit(BaseModel):
    """Every change that can move a score, who made it, and what it was before."""

    challenge = models.ForeignKey(Challenge, on_delete=models.CASCADE, related_name="audit")
    team = models.ForeignKey(
        Participant, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    category = models.ForeignKey(
        ScoreCategory, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    action = models.CharField(max_length=60)
    summary = models.CharField(max_length=280)
    before = models.JSONField(default=dict, blank=True)
    after = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["challenge", "-created_at"])]

    def __str__(self) -> str:
        return self.summary


class BadgeVote(BaseModel):
    """A judge's yes or no for a badge they award by looking at the evidence."""

    badge = models.ForeignKey(Badge, on_delete=models.CASCADE, related_name="votes")
    team = models.ForeignKey(Participant, on_delete=models.CASCADE, related_name="cleanup_badge_votes")
    judge = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="cleanup_badge_votes"
    )
    awarded = models.BooleanField(default=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["badge", "team", "judge"], name="uniq_cleanup_badge_vote")
        ]

    def __str__(self) -> str:
        return f"{self.judge} · {self.badge.name} · {self.team}"


class BadgeAward(BaseModel):
    badge = models.ForeignKey(Badge, on_delete=models.CASCADE, related_name="awards")
    team = models.ForeignKey(Participant, on_delete=models.CASCADE, related_name="cleanup_badges")

    class Meta:
        ordering = ["created_at"]
        constraints = [
            models.UniqueConstraint(fields=["badge", "team"], name="uniq_cleanup_badge_award")
        ]

    def __str__(self) -> str:
        return f"{self.team} · {self.badge.name}"


class Award(BaseModel):
    """A trophy. The winner is worked out live until the results are made final."""

    class Basis(models.TextChoices):
        TOTAL = "total", _("Highest total score")
        CATEGORY = "category", _("Highest score in one category")
        METRIC = "metric", _("Highest verified count")

    challenge = models.ForeignKey(Challenge, on_delete=models.CASCADE, related_name="awards")
    key = models.SlugField(max_length=60)
    name = models.CharField(max_length=120)
    description = models.TextField(blank=True)
    basis = models.CharField(max_length=12, choices=Basis.choices, default=Basis.TOTAL)
    category = models.ForeignKey(
        ScoreCategory, on_delete=models.SET_NULL, null=True, blank=True, related_name="awards"
    )
    metric = models.CharField(max_length=40, blank=True)
    winner = models.ForeignKey(
        Participant, on_delete=models.SET_NULL, null=True, blank=True, related_name="cleanup_awards"
    )
    winning_value = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    display_order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["display_order", "name"]
        constraints = [
            models.UniqueConstraint(fields=["challenge", "key"], name="uniq_cleanup_award_key")
        ]

    def __str__(self) -> str:
        return self.name
