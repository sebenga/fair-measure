"""Kids domain: child profiles, measure meta, approvals, rewards, badges."""

from __future__ import annotations

from django.db import models
from django.utils.translation import gettext_lazy as _

from apps.competitions.models import Competition, Participant, ScoringCategory
from apps.core.models import BaseModel


class ChildProfile(BaseModel):
    """One child in a family board — 1:1 with a Participant."""

    participant = models.OneToOneField(
        Participant,
        on_delete=models.CASCADE,
        related_name="child_profile",
    )
    age = models.PositiveSmallIntegerField(null=True, blank=True)
    grade = models.CharField(max_length=40, blank=True)
    pin_hash = models.CharField(max_length=128, blank=True)
    weekly_goal = models.JSONField(
        default=dict,
        blank=True,
        help_text=_("e.g. {target_points: 30, label: 'Earn 30 points this week'}"),
    )
    streak_days = models.PositiveIntegerField(default=0)
    streak_updated_on = models.DateField(null=True, blank=True)
    lifetime_points = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    level_key = models.CharField(max_length=40, default="seedling")
    streak_freeze_week = models.DateField(null=True, blank=True)
    pin_kind = models.CharField(max_length=12, default="digits")
    device_lock = models.BooleanField(default=False)
    session_version = models.PositiveIntegerField(default=0)
    language = models.CharField(max_length=8, default="en")
    push_token = models.CharField(max_length=512, blank=True)
    school_track = models.BooleanField(default=False)
    school_streak_days = models.PositiveIntegerField(default=0)
    school_streak_updated_on = models.DateField(null=True, blank=True)
    school_streak_freeze_week = models.DateField(null=True, blank=True)
    assessment_window_until = models.DateField(null=True, blank=True)

    class Meta:
        ordering = ["participant__name"]

    @property
    def competition(self):
        return self.participant.competition

    def __str__(self) -> str:
        return self.participant.name


class MeasureMeta(BaseModel):
    """Kids-only metadata on a ScoringCategory (frequency, archive, group)."""

    class Frequency(models.TextChoices):
        ONCE = "once", _("Once")
        DAILY = "daily", _("Daily")
        WEEKLY = "weekly", _("Weekly")
        EACH = "each", _("Each time")
        SCHOOL_DAYS = "school_days", _("School days")
        WEEKENDS = "weekends", _("Weekends")
        TERM_TIME = "term_time", _("Term time")
        HOLIDAYS = "holidays", _("School holidays")

    class Evidence(models.TextChoices):
        NONE = "none", _("None")
        NOTE = "note", _("Note")
        PARENT_WITNESSED = "parent_witnessed", _("Parent witnessed")
        WITNESS = "witness", _("School witness")

    class Track(models.TextChoices):
        HOME = "home", _("Home")
        SCHOOL = "school", _("School")

    category = models.OneToOneField(
        ScoringCategory,
        on_delete=models.CASCADE,
        related_name="measure_meta",
    )
    measure_category = models.CharField(
        max_length=40,
        blank=True,
        help_text=_("chores | education | sport | character"),
    )
    frequency = models.CharField(
        max_length=16, choices=Frequency.choices, default=Frequency.EACH
    )
    archived = models.BooleanField(default=False)
    copied_from = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="copies",
    )
    max_per_day = models.PositiveSmallIntegerField(default=1)
    cooldown_minutes = models.PositiveIntegerField(default=0)
    effort_tier = models.CharField(max_length=16, blank=True)
    definition = models.CharField(max_length=240, blank=True)
    evidence = models.CharField(max_length=20, choices=Evidence.choices, default=Evidence.NONE)
    child_label = models.CharField(max_length=60, blank=True)
    icon = models.CharField(max_length=60, blank=True)
    exclusive_group = models.CharField(max_length=40, blank=True)
    child_ids = models.JSONField(
        null=True, blank=True, default=None, help_text=_("Children this applies to; null is all.")
    )
    preset_version = models.PositiveSmallIntegerField(null=True, blank=True)
    parent_edited = models.BooleanField(default=False)
    track = models.CharField(max_length=8, choices=Track.choices, default=Track.HOME)
    school_spoke = models.CharField(max_length=24, blank=True)
    phase = models.CharField(max_length=16, blank=True)
    max_per_week = models.PositiveSmallIntegerField(null=True, blank=True)
    max_per_month = models.PositiveSmallIntegerField(null=True, blank=True)
    expected_per_week = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    assessment_window = models.BooleanField(default=False)
    holiday_only = models.BooleanField(default=False)
    no_cost_alternative = models.CharField(max_length=160, blank=True)

    class Meta:
        ordering = ["category__display_order", "category__name"]

    @property
    def competition(self):
        return self.category.competition

    def save(self, *args, **kwargs):
        if self.track == self.Track.HOME:
            from .catalogue import expected_weekly

            # Every home measure can be ticked once a day, every day.
            if self.expected_per_week is None:
                self.expected_per_week = expected_weekly(1, self.frequency, self.max_per_day)
            self.frequency = self.Frequency.DAILY
            self.max_per_day = 1
            self.cooldown_minutes = 0
            self.max_per_week = None
            self.max_per_month = None
            fields = kwargs.get("update_fields")
            if fields is not None:
                kwargs["update_fields"] = {*fields, "frequency", "max_per_day", "cooldown_minutes",
                                           "max_per_week", "max_per_month", "expected_per_week"}
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return f"{self.category.name} ({self.frequency})"


class ExamBand(BaseModel):
    """Map an exam percentage into points for a family."""

    competition = models.ForeignKey(
        Competition, on_delete=models.CASCADE, related_name="exam_bands"
    )
    label = models.CharField(max_length=80)
    min_percent = models.DecimalField(max_digits=5, decimal_places=2)
    max_percent = models.DecimalField(max_digits=5, decimal_places=2)
    points = models.DecimalField(max_digits=8, decimal_places=2)
    display_order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["display_order", "min_percent"]

    def __str__(self) -> str:
        return f"{self.label}: {self.min_percent}-{self.max_percent}% → {self.points}"


class TaskTick(BaseModel):
    """Child marked a measure done; awaits parent approval."""

    class Status(models.TextChoices):
        PENDING = "pending", _("Pending")
        APPROVED = "approved", _("Approved")
        REJECTED = "rejected", _("Rejected")
        RETRACTED = "retracted", _("Retracted")

    competition = models.ForeignKey(
        Competition, on_delete=models.CASCADE, related_name="task_ticks"
    )
    child = models.ForeignKey(
        ChildProfile, on_delete=models.CASCADE, related_name="ticks"
    )
    category = models.ForeignKey(
        ScoringCategory, on_delete=models.CASCADE, related_name="task_ticks"
    )
    note = models.CharField(max_length=280, blank=True)
    status = models.CharField(
        max_length=16, choices=Status.choices, default=Status.PENDING
    )
    reviewed_by = models.ForeignKey(
        "accounts.User",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="reviewed_ticks",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    score_event_id = models.UUIDField(null=True, blank=True)
    review_reason = models.CharField(max_length=280, blank=True)
    event_key = models.CharField(max_length=160, blank=True)
    client_ref = models.CharField(max_length=64, blank=True)
    awarded = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    celebrate = models.JSONField(null=True, blank=True)
    celebration_seen = models.BooleanField(default=False)
    currency = models.CharField(max_length=16, default="points")
    approved_by = models.CharField(max_length=12, blank=True)
    witness = models.ForeignKey(
        "SchoolWitness", on_delete=models.SET_NULL, null=True, blank=True, related_name="ticks"
    )
    witness_label = models.CharField(max_length=80, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["competition", "status"]),
        ]

    def __str__(self) -> str:
        return f"{self.child} · {self.category.name} · {self.status}"


class Reward(BaseModel):
    class Kind(models.TextChoices):
        SCREEN_TIME = "screen_time", _("Screen time")
        SUPPER = "supper", _("Supper choice")
        OUTING = "outing", _("Outing")
        RAND = "rand", _("Rand")
        OTHER = "other", _("Other")

    competition = models.ForeignKey(
        Competition, on_delete=models.CASCADE, related_name="kids_rewards"
    )
    name = models.CharField(max_length=120)
    description = models.TextField(blank=True)
    cost = models.DecimalField(max_digits=8, decimal_places=2)
    kind = models.CharField(max_length=20, choices=Kind.choices, default=Kind.OTHER)
    active = models.BooleanField(default=True)
    display_order = models.PositiveIntegerField(default=0)
    max_per_week = models.PositiveSmallIntegerField(null=True, blank=True)
    saving_goal = models.BooleanField(default=False)

    class Meta:
        ordering = ["display_order", "cost", "name"]

    def __str__(self) -> str:
        return f"{self.name} ({self.cost})"


class Redemption(BaseModel):
    class Status(models.TextChoices):
        PENDING = "pending", _("Pending")
        APPROVED = "approved", _("Approved")
        DENIED = "denied", _("Denied")

    competition = models.ForeignKey(
        Competition, on_delete=models.CASCADE, related_name="kids_redemptions"
    )
    child = models.ForeignKey(
        ChildProfile, on_delete=models.CASCADE, related_name="redemptions"
    )
    reward = models.ForeignKey(
        Reward, on_delete=models.CASCADE, related_name="redemptions"
    )
    status = models.CharField(
        max_length=16, choices=Status.choices, default=Status.PENDING
    )
    note = models.CharField(max_length=280, blank=True)
    reviewed_by = models.ForeignKey(
        "accounts.User",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="reviewed_redemptions",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    points_spent = models.DecimalField(max_digits=8, decimal_places=2, default=0)
    currency = models.CharField(max_length=16, default="points")

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["competition", "status"]),
        ]

    def __str__(self) -> str:
        return f"{self.child} → {self.reward.name} ({self.status})"


class BadgeDef(BaseModel):
    competition = models.ForeignKey(
        Competition, on_delete=models.CASCADE, related_name="badge_defs"
    )
    key = models.SlugField(max_length=60)
    name = models.CharField(max_length=120)
    description = models.TextField(blank=True)
    icon = models.CharField(max_length=60, blank=True)
    rule = models.JSONField(
        default=dict,
        blank=True,
        help_text=_("e.g. {type: streak_days, value: 7}"),
    )

    class Meta:
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(
                fields=["competition", "key"], name="uniq_badge_key_per_competition"
            )
        ]

    def __str__(self) -> str:
        return self.name


class BadgeEarn(BaseModel):
    badge = models.ForeignKey(BadgeDef, on_delete=models.CASCADE, related_name="earns")
    child = models.ForeignKey(
        ChildProfile, on_delete=models.CASCADE, related_name="badges"
    )
    earned_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-earned_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["badge", "child"], name="uniq_badge_earn_per_child"
            )
        ]

    @property
    def competition(self):
        return self.badge.competition

    def __str__(self) -> str:
        return f"{self.child} · {self.badge.name}"


class WeeklySnapshot(BaseModel):
    competition = models.ForeignKey(
        Competition, on_delete=models.CASCADE, related_name="weekly_snapshots"
    )
    child = models.ForeignKey(
        ChildProfile, on_delete=models.CASCADE, related_name="weekly_snapshots"
    )
    week_start = models.DateField()
    payload = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-week_start"]
        constraints = [
            models.UniqueConstraint(
                fields=["child", "week_start"], name="uniq_weekly_snapshot_per_child"
            )
        ]

    def __str__(self) -> str:
        return f"{self.child} week of {self.week_start}"


class ExamResult(BaseModel):
    """One exam award, kept so the same test is never paid twice."""

    competition = models.ForeignKey(
        Competition, on_delete=models.CASCADE, related_name="kids_exam_results"
    )
    child = models.ForeignKey(ChildProfile, on_delete=models.CASCADE, related_name="exam_results")
    subject = models.CharField(max_length=80, blank=True)
    percent = models.DecimalField(max_digits=5, decimal_places=2)
    taken_on = models.DateField()
    event_key = models.CharField(max_length=160)
    awarded = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    score_event_id = models.UUIDField(null=True, blank=True)
    celebrate = models.JSONField(null=True, blank=True)
    celebration_seen = models.BooleanField(default=False)
    currency = models.CharField(max_length=16, default="points")
    track = models.CharField(max_length=8, default="home")
    band_label = models.CharField(max_length=80, blank=True)

    class Meta:
        ordering = ["-taken_on", "-created_at"]


class SchoolCalendar(BaseModel):
    """One published school term. Dates are the learner's first and last school days."""

    country = models.CharField(max_length=2, default="ZA")
    year = models.PositiveSmallIntegerField()
    term = models.PositiveSmallIntegerField()
    starts_on = models.DateField()
    ends_on = models.DateField()
    educator_ends_on = models.DateField(null=True, blank=True)
    special_holidays = models.JSONField(default=list, blank=True)
    source_url = models.URLField(max_length=300, blank=True)

    class Meta:
        db_table = "school_calendar"
        ordering = ["country", "year", "term"]
        constraints = [
            models.UniqueConstraint(fields=["country", "year", "term"], name="uniq_school_term")
        ]

    @property
    def key(self) -> str:
        return f"{self.year}-T{self.term}"

    def __str__(self) -> str:
        return f"{self.country} {self.key}"


class SchoolWitness(BaseModel):
    """A teacher, coach or tutor invited to witness one child's school track."""

    class Role(models.TextChoices):
        TEACHER = "teacher", _("Teacher")
        COACH = "coach", _("Coach")
        AFTERCARE = "aftercare", _("Aftercare")
        TUTOR = "tutor", _("Tutor")
        COUNSELLOR = "counsellor", _("Counsellor")

    class Status(models.TextChoices):
        INVITED = "invited", _("Invited")
        ACTIVE = "active", _("Active")
        REVOKED = "revoked", _("Revoked")
        EXPIRED = "expired", _("Expired")

    competition = models.ForeignKey(
        Competition, on_delete=models.CASCADE, related_name="school_witnesses"
    )
    child = models.ForeignKey(ChildProfile, on_delete=models.CASCADE, related_name="witnesses")
    role = models.CharField(max_length=16, choices=Role.choices, default=Role.TEACHER)
    label = models.CharField(max_length=80, blank=True)
    subject = models.CharField(max_length=80, blank=True)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.INVITED)
    code_hash = models.CharField(max_length=64, unique=True)
    token_hash = models.CharField(max_length=64, blank=True, db_index=True)
    expires_at = models.DateTimeField()
    invited_by = models.ForeignKey(
        "accounts.User", on_delete=models.SET_NULL, null=True, related_name="+"
    )
    name = models.CharField(max_length=80, blank=True)
    email = models.EmailField(blank=True)
    accepted_at = models.DateTimeField(null=True, blank=True)
    ended_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]

    @property
    def display_label(self) -> str:
        return self.label or self.name or self.get_role_display()


class WitnessConsent(BaseModel):
    """POPIA record of who was given access to a child's school track."""

    child = models.ForeignKey(ChildProfile, on_delete=models.CASCADE, related_name="consents")
    witness = models.OneToOneField(SchoolWitness, on_delete=models.CASCADE, related_name="consent")
    granted_by = models.ForeignKey(
        "accounts.User", on_delete=models.SET_NULL, null=True, related_name="+"
    )
    role = models.CharField(max_length=16)
    label = models.CharField(max_length=80, blank=True)
    witness_name = models.CharField(max_length=80, blank=True)
    granted_at = models.DateTimeField()
    accepted_at = models.DateTimeField(null=True, blank=True)
    expires_at = models.DateTimeField()
    revoked_at = models.DateTimeField(null=True, blank=True)
    policy_version = models.CharField(max_length=20)

    class Meta:
        ordering = ["-granted_at"]


class SchoolExcuse(BaseModel):
    """A missed school measure the child could not help. Never breaks a streak."""

    child = models.ForeignKey(ChildProfile, on_delete=models.CASCADE, related_name="excuses")
    category = models.ForeignKey(ScoringCategory, on_delete=models.CASCADE, related_name="+")
    witness = models.ForeignKey(
        SchoolWitness, on_delete=models.SET_NULL, null=True, related_name="excuses"
    )
    day = models.DateField()
    reason = models.CharField(max_length=280)

    class Meta:
        ordering = ["-day", "-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["child", "category", "day"], name="uniq_school_excuse")
        ]


class SupportFlag(BaseModel):
    """A private support concern. Never scored and never shown to the child."""

    class Kind(models.TextChoices):
        LEARNING_SUPPORT = "learning_support_needed", _("Learning support needed")
        EXTRA_CLASS = "extra_class_recommended", _("Extra class recommended")
        READING_SUPPORT = "reading_support", _("Reading support")
        WELLBEING = "wellbeing_concern", _("Wellbeing concern")
        TRANSPORT = "transport_problem", _("Transport problem")
        COST = "cost_barrier", _("Cost barrier")
        OTHER = "other", _("Other")

    child = models.ForeignKey(ChildProfile, on_delete=models.CASCADE, related_name="support_flags")
    witness = models.ForeignKey(
        SchoolWitness, on_delete=models.SET_NULL, null=True, related_name="flags"
    )
    witness_label = models.CharField(max_length=80, blank=True)
    kind = models.CharField(max_length=32, choices=Kind.choices)
    note = models.CharField(max_length=500, blank=True)
    resolved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]


class WitnessNotice(BaseModel):
    """Something the witness must be told, such as a retracted tick."""

    witness = models.ForeignKey(SchoolWitness, on_delete=models.CASCADE, related_name="notices")
    kind = models.CharField(max_length=24)
    message = models.CharField(max_length=400)
    tick = models.ForeignKey(TaskTick, on_delete=models.SET_NULL, null=True, related_name="+")

    class Meta:
        ordering = ["-created_at"]
