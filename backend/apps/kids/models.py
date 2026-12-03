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

    class Meta:
        ordering = ["category__display_order", "category__name"]

    @property
    def competition(self):
        return self.category.competition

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
