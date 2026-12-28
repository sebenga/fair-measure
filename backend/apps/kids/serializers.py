from __future__ import annotations

import re
from decimal import Decimal, InvalidOperation

from django.utils import timezone
from rest_framework import serializers

from .catalogue import DEFAULT_POINTS, EFFORT_TIERS
from .school_catalogue import SPOKE_LABELS
from .pin import valid_pin

from .models import (
    ChildProfile,
    ExamBand,
    MeasureMeta,
    Redemption,
    Reward,
    TaskTick,
)


LANGUAGES = ("en", "zu", "xh", "af", "st")
PIN_KINDS = ("digits", "picture")


def _validate_name(value: str) -> str:
    value = (value or "").strip()
    if value and not any(ch.isalpha() for ch in value):
        raise serializers.ValidationError("Enter the child's name using letters.")
    return value


def _validate_grade(value) -> str:
    text = str(value if value is not None else "").strip()
    if not text:
        return ""
    match = re.fullmatch(r"(?:grade\s*|gr\.?\s*)?(r|\d{1,2})", text, flags=re.IGNORECASE)
    if not match:
        raise serializers.ValidationError("Grade must be between 0 and 12.")
    raw = match.group(1).lower()
    grade = 0 if raw == "r" else int(raw)
    if grade > 12:
        raise serializers.ValidationError("Grade must be between 0 and 12.")
    return str(grade)


def _validate_pin(value: str) -> str:
    value = (value or "").strip()
    if not valid_pin(value):
        raise serializers.ValidationError("PIN must be exactly 4 digits.")
    return value


class GradeField(serializers.CharField):
    def __init__(self, **kwargs):
        kwargs.setdefault("required", False)
        kwargs.setdefault("allow_blank", True)
        kwargs.setdefault("allow_null", True)
        super().__init__(**kwargs)

    def to_internal_value(self, data):
        return _validate_grade(super().to_internal_value(data))


class WeeklyGoalField(serializers.Field):
    """Accepts a number (30) or the older {"target_points": 30} shape. Null means automatic."""

    def __init__(self, **kwargs):
        kwargs.setdefault("required", False)
        kwargs.setdefault("allow_null", True)
        super().__init__(**kwargs)

    def to_representation(self, value):
        return value

    def to_internal_value(self, data):
        label = "Weekly goal"
        if isinstance(data, dict):
            label = str(data.get("label") or label)[:80]
            if data.get("auto"):
                return {"auto": True, "label": label}
            raw = data.get("target_points", data.get("target", data.get("points")))
            if raw in (None, ""):
                return {"auto": True, "label": label}
        else:
            raw = data
        try:
            target = Decimal(str(raw))
        except (InvalidOperation, ValueError) as exc:
            raise serializers.ValidationError(
                "Weekly goal must be a number from 0 to 1000."
            ) from exc
        if not target.is_finite() or target < 0 or target > 1000:
            raise serializers.ValidationError("Weekly goal must be between 0 and 1000.")
        stored = int(target) if target == target.to_integral_value() else float(target)
        return {"target_points": stored, "label": label, "manual": True}


def _age_field():
    message = "Age must be a whole number from 3 to 21."
    return serializers.IntegerField(
        required=False,
        allow_null=True,
        min_value=3,
        max_value=21,
        error_messages={"min_value": message, "max_value": message, "invalid": message},
    )


class ChildProfileSerializer(serializers.ModelSerializer):
    name = serializers.CharField(source="participant.name", read_only=True)
    participant_id = serializers.UUIDField(source="participant.id", read_only=True)
    user_id = serializers.SerializerMethodField()
    avatar_url = serializers.SerializerMethodField()
    has_profile = serializers.SerializerMethodField()
    has_pin = serializers.SerializerMethodField()

    class Meta:
        model = ChildProfile
        fields = (
            "id",
            "participant_id",
            "user_id",
            "avatar_url",
            "has_profile",
            "name",
            "age",
            "grade",
            "weekly_goal",
            "streak_days",
            "lifetime_points",
            "level_key",
            "has_pin",
            "pin_kind",
            "device_lock",
            "language",
            "created_at",
        )
        read_only_fields = fields

    def get_has_pin(self, obj: ChildProfile) -> bool:
        return bool(obj.pin_hash)

    def get_user_id(self, obj: ChildProfile) -> str | None:
        user_id = obj.participant.managed_by_id
        return str(user_id) if user_id else None

    def get_avatar_url(self, obj: ChildProfile) -> str:
        # Family boards never show photos of children.
        return ""

    def get_has_profile(self, obj: ChildProfile) -> bool:
        return bool(obj.participant.managed_by_id)


class ChildWriteSerializer(serializers.Serializer):
    user = serializers.UUIDField(
        required=False,
        help_text="Existing Fair Measure profile to add as a child on this board.",
    )
    name = serializers.CharField(max_length=200, required=False, allow_blank=True)
    age = _age_field()
    grade = GradeField()
    pin = serializers.CharField(required=False, allow_blank=True, max_length=12)
    pin_kind = serializers.ChoiceField(choices=PIN_KINDS, required=False)
    weekly_goal = WeeklyGoalField()
    school_track = serializers.BooleanField(required=False, default=False)

    def validate_name(self, value):
        return _validate_name(value)

    def validate_pin(self, value):
        return _validate_pin(value) if (value or "").strip() else ""

    def validate(self, attrs: dict) -> dict:
        if not attrs.get("user") and not str(attrs.get("name") or "").strip():
            raise serializers.ValidationError(
                {"name": "Enter a name, or choose a profile."}
            )
        return attrs


class ChildUpdateSerializer(serializers.Serializer):
    name = serializers.CharField(required=False, max_length=200)
    age = _age_field()
    grade = GradeField()
    weekly_goal = WeeklyGoalField()
    device_lock = serializers.BooleanField(required=False)
    language = serializers.ChoiceField(choices=LANGUAGES, required=False)

    def validate_name(self, value):
        return _validate_name(value)


class PinSerializer(serializers.Serializer):
    pin = serializers.CharField(max_length=12)
    pin_kind = serializers.ChoiceField(choices=PIN_KINDS, required=False)

    def validate_pin(self, value):
        return _validate_pin(value)


class UnlockSerializer(serializers.Serializer):
    # Older PINs may be longer than four digits, so unlocking only checks the match.
    pin = serializers.CharField(max_length=12)
    device_lock = serializers.BooleanField(required=False)
    device_id = serializers.CharField(required=False, allow_blank=True, max_length=64)


class MeasureSerializer(serializers.Serializer):
    id = serializers.UUIDField(source="category.id")
    meta_id = serializers.UUIDField(source="id")
    name = serializers.CharField(source="category.name")
    code = serializers.CharField(source="category.code")
    points = serializers.DecimalField(
        source="category.points", max_digits=8, decimal_places=2
    )
    description = serializers.CharField(source="category.description")
    measure_category = serializers.CharField()
    frequency = serializers.CharField()
    archived = serializers.BooleanField()
    max_per_day = serializers.IntegerField()
    cooldown_minutes = serializers.IntegerField()
    effort_tier = serializers.CharField()
    definition = serializers.CharField()
    evidence = serializers.CharField()
    child_label = serializers.CharField()
    icon = serializers.CharField()
    exclusive_group = serializers.CharField()
    child_ids = serializers.JSONField()
    preset_version = serializers.IntegerField(allow_null=True)
    parent_edited = serializers.BooleanField()
    track = serializers.CharField()
    school_spoke = serializers.CharField()
    phase = serializers.CharField()
    max_per_week = serializers.IntegerField(allow_null=True)
    max_per_month = serializers.IntegerField(allow_null=True)
    assessment_window = serializers.BooleanField()
    holiday_only = serializers.BooleanField()
    no_cost_alternative = serializers.CharField()


MEASURE_EXTRA_FIELDS = (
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
    "max_per_week",
    "max_per_month",
    "assessment_window",
    "holiday_only",
    "no_cost_alternative",
)


class _MeasureExtras(serializers.Serializer):
    max_per_day = serializers.IntegerField(required=False, min_value=1, max_value=3)
    cooldown_minutes = serializers.IntegerField(required=False, min_value=0, max_value=1440)
    effort_tier = serializers.ChoiceField(
        choices=tuple(EFFORT_TIERS), required=False, allow_blank=True
    )
    definition = serializers.CharField(required=False, allow_blank=True, max_length=240)
    evidence = serializers.ChoiceField(choices=MeasureMeta.Evidence.choices, required=False)
    child_label = serializers.CharField(required=False, allow_blank=True, max_length=60)
    icon = serializers.CharField(required=False, allow_blank=True, max_length=60)
    exclusive_group = serializers.CharField(required=False, allow_blank=True, max_length=40)
    child_ids = serializers.ListField(
        child=serializers.UUIDField(), required=False, allow_null=True
    )

    track = serializers.ChoiceField(choices=MeasureMeta.Track.choices, required=False)
    school_spoke = serializers.ChoiceField(choices=tuple(SPOKE_LABELS), required=False, allow_blank=True)
    max_per_week = serializers.IntegerField(required=False, allow_null=True, min_value=1, max_value=21)
    max_per_month = serializers.IntegerField(required=False, allow_null=True, min_value=1, max_value=31)
    assessment_window = serializers.BooleanField(required=False)
    holiday_only = serializers.BooleanField(required=False)
    no_cost_alternative = serializers.CharField(required=False, allow_blank=True, max_length=160)

    def validate_points(self, value):
        if value <= 0:
            raise serializers.ValidationError("Measures only add points. Use a value above 0.")
        return value

    def validate_child_label(self, value):
        if len(value.split()) > 3:
            raise serializers.ValidationError("Keep the child's label to three words or fewer.")
        return value

    def validate_child_ids(self, value):
        if value is None:
            return None
        return [str(item) for item in dict.fromkeys(value)]


class MeasureWriteSerializer(_MeasureExtras):
    name = serializers.CharField(max_length=120)
    points = serializers.DecimalField(max_digits=8, decimal_places=2, default=DEFAULT_POINTS)
    measure_category = serializers.CharField(required=False, allow_blank=True, max_length=40)
    frequency = serializers.ChoiceField(
        choices=MeasureMeta.Frequency.choices, required=False, default=MeasureMeta.Frequency.DAILY
    )
    description = serializers.CharField(required=False, allow_blank=True)


class MeasureUpdateSerializer(_MeasureExtras):
    name = serializers.CharField(required=False, max_length=120)
    points = serializers.DecimalField(required=False, max_digits=8, decimal_places=2)
    measure_category = serializers.CharField(required=False, allow_blank=True, max_length=40)
    frequency = serializers.ChoiceField(
        choices=MeasureMeta.Frequency.choices, required=False
    )
    description = serializers.CharField(required=False, allow_blank=True)
    archived = serializers.BooleanField(required=False)


class TickWriteSerializer(serializers.Serializer):
    category_id = serializers.UUIDField()
    note = serializers.CharField(required=False, allow_blank=True, max_length=280)
    child_token = serializers.CharField(required=False, allow_blank=True)
    subject = serializers.CharField(required=False, allow_blank=True, max_length=80)
    client_ref = serializers.CharField(required=False, allow_blank=True, max_length=64)
    witnessed = serializers.BooleanField(required=False, default=False)


class TaskTickSerializer(serializers.ModelSerializer):
    child_id = serializers.UUIDField(source="child.id", read_only=True)
    child_name = serializers.CharField(source="child.participant.name", read_only=True)
    category_id = serializers.UUIDField(source="category.id", read_only=True)
    category_name = serializers.CharField(source="category.name", read_only=True)
    points = serializers.DecimalField(
        source="category.points", max_digits=8, decimal_places=2, read_only=True
    )
    frequency = serializers.SerializerMethodField()
    ordinal_today = serializers.SerializerMethodField()
    reviewed_by_name = serializers.SerializerMethodField()
    track = serializers.SerializerMethodField()

    class Meta:
        model = TaskTick
        fields = (
            "id",
            "child_id",
            "child_name",
            "category_id",
            "category_name",
            "points",
            "note",
            "status",
            "created_at",
            "reviewed_at",
            "review_reason",
            "event_key",
            "frequency",
            "ordinal_today",
            "reviewed_by_name",
            "approved_by",
            "witness_label",
            "currency",
            "track",
        )

    def get_frequency(self, obj: TaskTick) -> str:
        meta = getattr(obj.category, "measure_meta", None)
        return meta.frequency if meta else "each"

    def get_ordinal_today(self, obj: TaskTick) -> int:
        day = timezone.localtime(obj.created_at).date()
        return (
            TaskTick.objects.filter(
                child_id=obj.child_id,
                category_id=obj.category_id,
                created_at__date=day,
                created_at__lte=obj.created_at,
                status__in=[TaskTick.Status.PENDING, TaskTick.Status.APPROVED],
            ).count()
            or 1
        )

    def get_track(self, obj: TaskTick) -> str:
        meta = getattr(obj.category, "measure_meta", None)
        return meta.track if meta else "home"

    def get_reviewed_by_name(self, obj: TaskTick) -> str:
        if obj.approved_by == "witness" and obj.status == TaskTick.Status.APPROVED:
            return obj.witness_label
        user = obj.reviewed_by
        if user is None:
            return ""
        return user.get_full_name() or user.email.split("@")[0]


class RewardSerializer(serializers.ModelSerializer):
    class Meta:
        model = Reward
        fields = (
            "id",
            "name",
            "description",
            "cost",
            "kind",
            "active",
            "display_order",
            "max_per_week",
            "saving_goal",
        )


class RewardWriteSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    cost = serializers.DecimalField(max_digits=8, decimal_places=2)
    kind = serializers.ChoiceField(choices=Reward.Kind.choices, required=False)
    description = serializers.CharField(required=False, allow_blank=True)
    active = serializers.BooleanField(required=False)
    max_per_week = serializers.IntegerField(
        required=False, allow_null=True, min_value=1, max_value=50
    )
    saving_goal = serializers.BooleanField(required=False)

    def validate_cost(self, value):
        if value <= 0:
            raise serializers.ValidationError("A reward must cost more than 0 points.")
        return value


class RedemptionSerializer(serializers.ModelSerializer):
    child_id = serializers.UUIDField(source="child.id", read_only=True)
    child_name = serializers.CharField(source="child.participant.name", read_only=True)
    reward_id = serializers.UUIDField(source="reward.id", read_only=True)
    reward_name = serializers.CharField(source="reward.name", read_only=True)
    cost = serializers.DecimalField(
        source="reward.cost", max_digits=8, decimal_places=2, read_only=True
    )

    class Meta:
        model = Redemption
        fields = (
            "id",
            "child_id",
            "child_name",
            "reward_id",
            "reward_name",
            "cost",
            "status",
            "note",
            "points_spent",
            "currency",
            "created_at",
            "reviewed_at",
        )


class RedeemWriteSerializer(serializers.Serializer):
    reward_id = serializers.UUIDField()
    note = serializers.CharField(required=False, allow_blank=True, max_length=280)
    child_token = serializers.CharField(required=False, allow_blank=True)


class ExamBandSerializer(serializers.ModelSerializer):
    class Meta:
        model = ExamBand
        fields = (
            "id",
            "label",
            "min_percent",
            "max_percent",
            "points",
            "display_order",
        )


class ExamBandWriteSerializer(serializers.Serializer):
    label = serializers.CharField(max_length=80)
    min_percent = serializers.DecimalField(max_digits=5, decimal_places=2)
    max_percent = serializers.DecimalField(max_digits=5, decimal_places=2)
    points = serializers.DecimalField(max_digits=8, decimal_places=2)
    display_order = serializers.IntegerField(required=False, default=0)


class ExamScoreSerializer(serializers.Serializer):
    child_id = serializers.UUIDField()
    percent = serializers.DecimalField(max_digits=5, decimal_places=2)
    subject = serializers.CharField(required=False, allow_blank=True, max_length=80)
    taken_on = serializers.DateField(required=False)
