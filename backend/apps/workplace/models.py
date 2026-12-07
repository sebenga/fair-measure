"""Workplace KPI Challenge models.

A challenge hangs off a normal Competition so membership, roles, invites and
privacy work as everywhere else. Points live in a ledger: totals are the sum of
approved rows, never a single editable number.
"""

from __future__ import annotations

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models
from django.utils.translation import gettext_lazy as _

from apps.competitions.models import Competition, Participant
from apps.core.models import BaseModel
from apps.media_assets.models import MediaAsset


class ReviewStatus(models.TextChoices):
    PENDING = "pending", _("Waiting for approval")
    APPROVED = "approved", _("Approved")
    REJECTED = "rejected", _("Rejected")


class ScoringType(models.TextChoices):
    OCCURRENCE = "occurrence", _("Fixed points per occurrence")
    UNIT = "unit", _("Points per unit")
    RATING = "rating", _("1–5 rating mapped to points")
    BANDS = "bands", _("Bands mapped to points")
    STREAK = "streak", _("Streak bonus")
    ONE_OFF = "one_off", _("One-off bonus")


class EvidenceKind(models.TextChoices):
    NONE = "none", _("None")
    PHOTO = "photo", _("Photo")
    FILE = "file", _("File")
    LINK = "link", _("Link")
    CLOCK_IN = "clock_in", _("Clock-in")
    ASSESSOR = "assessor", _("Assessor approval")
    SYSTEM = "system", _("System")


class ChallengeTemplate(BaseModel):
    """Reusable starting point. The Workplace KPI template is seeded."""

    key = models.SlugField(max_length=60, unique=True)
    name = models.CharField(max_length=120)
    description = models.TextField(blank=True)
    config = models.JSONField(default=dict)
    is_default = models.BooleanField(default=False)

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class Challenge(BaseModel):
    """Workplace KPI settings for one competition."""

    class Season(models.TextChoices):
        MONTHLY = "monthly", _("Monthly")
        QUARTERLY = "quarterly", _("Quarterly")
        ANNUAL = "annual", _("Annual")
        CUSTOM = "custom", _("Custom")

    class Mode(models.TextChoices):
        INDIVIDUAL = "individual", _("Individual")
        TEAM = "team", _("Team / department")
        BOTH = "both", _("Individual and team")

    class LeaderboardMode(models.TextChoices):
        ALL = "all", _("Full leaderboard")
        TOP10 = "top10", _("Top 10 only")
        HIDDEN = "hidden", _("Hidden")

    competition = models.OneToOneField(
        Competition, on_delete=models.CASCADE, related_name="workplace_challenge"
    )
    template = models.ForeignKey(
        ChallengeTemplate,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="challenges",
    )
    organisation = models.CharField(max_length=200, blank=True)
    departments = models.JSONField(default=list, blank=True)
    season = models.CharField(max_length=16, choices=Season.choices, default=Season.QUARTERLY)
    checkpoint = models.CharField(max_length=16, default="monthly")
    starts_on = models.DateField(null=True, blank=True)
    ends_on = models.DateField(null=True, blank=True)
    mode = models.CharField(max_length=16, choices=Mode.choices, default=Mode.INDIVIDUAL)
    prizes = models.JSONField(default=list, blank=True)
    assessors = models.ManyToManyField(
        settings.AUTH_USER_MODEL, blank=True, related_name="workplace_assessor_challenges"
    )
    hours_weekly_cap = models.PositiveSmallIntegerField(default=10)
    shoutout_giver_weekly_limit = models.PositiveSmallIntegerField(default=5)
    leaderboard_mode = models.CharField(
        max_length=12, choices=LeaderboardMode.choices, default=LeaderboardMode.ALL
    )
    workday_start = models.TimeField(null=True, blank=True)
    workday_end = models.TimeField(null=True, blank=True)
    office_qr_token = models.CharField(max_length=64, blank=True)

    def __str__(self) -> str:
        return f"Workplace KPI: {self.competition.name}"


class CriterionCategory(BaseModel):
    challenge = models.ForeignKey(Challenge, on_delete=models.CASCADE, related_name="categories")
    key = models.SlugField(max_length=60)
    name = models.CharField(max_length=120)
    description = models.TextField(blank=True)
    icon = models.CharField(max_length=60, blank=True)
    display_order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["display_order", "name"]
        verbose_name_plural = "criterion categories"
        constraints = [
            models.UniqueConstraint(
                fields=["challenge", "key"], name="uniq_workplace_category_key"
            )
        ]

    def __str__(self) -> str:
        return self.name


class Criterion(BaseModel):
    """One measurable habit or result. Edits apply going forward only."""

    category = models.ForeignKey(
        CriterionCategory, on_delete=models.CASCADE, related_name="criteria"
    )
    key = models.SlugField(max_length=80)
    name = models.CharField(max_length=160)
    description = models.TextField(blank=True)
    icon = models.CharField(max_length=60, blank=True)
    scoring_type = models.CharField(
        max_length=16, choices=ScoringType.choices, default=ScoringType.OCCURRENCE
    )
    points = models.DecimalField(max_digits=9, decimal_places=2, default=0)
    unit = models.CharField(max_length=40, blank=True)
    period_limit = models.DecimalField(
        max_digits=9, decimal_places=2, null=True, blank=True, validators=[MinValueValidator(0)]
    )
    period = models.CharField(max_length=16, blank=True, help_text=_("day, week, month, quarter"))
    limit_scope = models.CharField(
        max_length=16,
        blank=True,
        default="",
        help_text=_("Empty = subject. 'giver' limits peer shout-outs per giver."),
    )
    bands = models.JSONField(default=list, blank=True)
    rating_map = models.JSONField(
        default=dict,
        blank=True,
        help_text=_("{1: points, 2: points, … 5: points}"),
    )
    streak_periods = models.PositiveSmallIntegerField(null=True, blank=True)
    evidence = models.CharField(
        max_length=16, choices=EvidenceKind.choices, default=EvidenceKind.NONE
    )
    logged_by = models.JSONField(default=list, blank=True)
    deduction = models.BooleanField(default=False)
    display_order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    is_archived = models.BooleanField(default=False)
    version = models.PositiveIntegerField(default=1)

    class Meta:
        ordering = ["display_order", "name"]
        constraints = [
            models.UniqueConstraint(
                fields=["category", "key"], name="uniq_workplace_criterion_key"
            )
        ]

    @property
    def challenge(self):
        return self.category.challenge

    def __str__(self) -> str:
        return self.name


class CriterionChangeLog(BaseModel):
    """Every criterion edit is logged; past ledger rows stay as awarded."""

    challenge = models.ForeignKey(
        Challenge, on_delete=models.CASCADE, related_name="criterion_changes"
    )
    criterion = models.ForeignKey(
        Criterion, on_delete=models.SET_NULL, null=True, blank=True, related_name="changes"
    )
    criterion_key = models.SlugField(max_length=80)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    before = models.JSONField(default=dict, blank=True)
    after = models.JSONField(default=dict, blank=True)
    note = models.CharField(max_length=240, blank=True)

    class Meta:
        ordering = ["-created_at"]


class Milestone(BaseModel):
    challenge = models.ForeignKey(Challenge, on_delete=models.CASCADE, related_name="milestones")
    key = models.SlugField(max_length=60)
    name = models.CharField(max_length=120)
    points = models.PositiveIntegerField()
    reward = models.CharField(max_length=240, blank=True)
    icon = models.CharField(max_length=60, blank=True)
    for_team = models.BooleanField(default=False)
    display_order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["points", "display_order"]
        constraints = [
            models.UniqueConstraint(
                fields=["challenge", "key"], name="uniq_workplace_milestone_key"
            )
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.points})"


class Badge(BaseModel):
    challenge = models.ForeignKey(Challenge, on_delete=models.CASCADE, related_name="badges")
    key = models.SlugField(max_length=60)
    name = models.CharField(max_length=120)
    description = models.TextField(blank=True)
    icon = models.CharField(max_length=60, blank=True)
    category = models.ForeignKey(
        CriterionCategory,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="badges",
    )
    metric = models.CharField(max_length=60, blank=True)
    value = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    display_order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["display_order", "name"]
        constraints = [
            models.UniqueConstraint(fields=["challenge", "key"], name="uniq_workplace_badge_key")
        ]

    def __str__(self) -> str:
        return self.name


class PointsEntry(BaseModel):
    """One ledger row. Approved rows sum to a person's (or team's) total."""

    challenge = models.ForeignKey(Challenge, on_delete=models.CASCADE, related_name="entries")
    participant = models.ForeignKey(
        Participant, on_delete=models.CASCADE, related_name="workplace_entries"
    )
    criterion = models.ForeignKey(
        Criterion, on_delete=models.PROTECT, related_name="entries"
    )
    criterion_version = models.PositiveIntegerField(default=1)
    quantity = models.DecimalField(max_digits=12, decimal_places=3, default=1)
    points = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    status = models.CharField(
        max_length=12, choices=ReviewStatus.choices, default=ReviewStatus.PENDING
    )
    note = models.TextField(blank=True)
    evidence_url = models.URLField(blank=True)
    evidence_media = models.ForeignKey(
        MediaAsset, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    rating_value = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    band_score = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    logged_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="workplace_logged_entries",
    )
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="workplace_reviewed_entries",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    review_note = models.CharField(max_length=240, blank=True)
    occurred_on = models.DateField(null=True, blank=True)
    team_participant = models.ForeignKey(
        Participant,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="workplace_team_entries",
        help_text=_("Department team that also receives these points in team mode."),
    )
    metadata = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["challenge", "status"]),
            models.Index(fields=["participant", "status"]),
        ]

    def __str__(self) -> str:
        return f"{self.participant_id}: {self.points} ({self.status})"


class ClockEvent(BaseModel):
    """Built-in clock-in / clock-out, optionally tied to an office QR."""

    class Kind(models.TextChoices):
        IN = "in", _("Clock in")
        OUT = "out", _("Clock out")

    challenge = models.ForeignKey(Challenge, on_delete=models.CASCADE, related_name="clock_events")
    participant = models.ForeignKey(
        Participant, on_delete=models.CASCADE, related_name="workplace_clock_events"
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="workplace_clock_events"
    )
    kind = models.CharField(max_length=8, choices=Kind.choices)
    at = models.DateTimeField()
    source = models.CharField(max_length=24, default="app")  # app | qr | csv
    qr_token = models.CharField(max_length=64, blank=True)
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    paired_event = models.ForeignKey(
        "self", on_delete=models.SET_NULL, null=True, blank=True, related_name="pair"
    )
    points_entry = models.ForeignKey(
        PointsEntry, on_delete=models.SET_NULL, null=True, blank=True, related_name="clock_events"
    )

    class Meta:
        ordering = ["-at"]


class MilestoneAward(BaseModel):
    challenge = models.ForeignKey(
        Challenge, on_delete=models.CASCADE, related_name="milestone_awards"
    )
    milestone = models.ForeignKey(Milestone, on_delete=models.CASCADE, related_name="awards")
    participant = models.ForeignKey(
        Participant, on_delete=models.CASCADE, related_name="workplace_milestone_awards"
    )
    points_at_award = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    celebrated = models.BooleanField(default=False)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["milestone", "participant"], name="uniq_workplace_milestone_award"
            )
        ]


class BadgeAward(BaseModel):
    challenge = models.ForeignKey(Challenge, on_delete=models.CASCADE, related_name="badge_awards")
    badge = models.ForeignKey(Badge, on_delete=models.CASCADE, related_name="awards")
    participant = models.ForeignKey(
        Participant, on_delete=models.CASCADE, related_name="workplace_badge_awards"
    )
    value_at_award = models.DecimalField(max_digits=12, decimal_places=2, default=0)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["badge", "participant"], name="uniq_workplace_badge_award"
            )
        ]


class AuditEvent(BaseModel):
    """Every points change and sensitive action, for fairness reviews."""

    challenge = models.ForeignKey(Challenge, on_delete=models.CASCADE, related_name="audit_events")
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    action = models.CharField(max_length=60)
    detail = models.JSONField(default=dict, blank=True)
    participant = models.ForeignKey(
        Participant, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    entry = models.ForeignKey(
        PointsEntry, on_delete=models.SET_NULL, null=True, blank=True, related_name="audit_events"
    )

    class Meta:
        ordering = ["-created_at"]
