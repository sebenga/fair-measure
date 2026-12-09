from __future__ import annotations

from rest_framework import serializers

from .models import (
    ChildProfile,
    ExamBand,
    MeasureMeta,
    Redemption,
    Reward,
    TaskTick,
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
            "created_at",
        )
        read_only_fields = fields

    def get_has_pin(self, obj: ChildProfile) -> bool:
        return bool(obj.pin_hash)

    def get_user_id(self, obj: ChildProfile) -> str | None:
        user_id = obj.participant.managed_by_id
        return str(user_id) if user_id else None

    def get_avatar_url(self, obj: ChildProfile) -> str:
        user = obj.participant.managed_by
        return getattr(user, "avatar_url", "") or ""

    def get_has_profile(self, obj: ChildProfile) -> bool:
        return bool(obj.participant.managed_by_id)


class ChildWriteSerializer(serializers.Serializer):
    user = serializers.UUIDField(
        required=False,
        help_text="Existing Fair Measure profile to add as a child on this board.",
    )
    name = serializers.CharField(max_length=200, required=False, allow_blank=True)
    age = serializers.IntegerField(required=False, allow_null=True, min_value=1, max_value=20)
    grade = serializers.CharField(required=False, allow_blank=True, max_length=40)
    pin = serializers.CharField(required=False, allow_blank=True, max_length=12)
    weekly_goal = serializers.DictField(required=False)

    def validate(self, attrs: dict) -> dict:
        if not attrs.get("user") and not str(attrs.get("name") or "").strip():
            raise serializers.ValidationError(
                {"name": "Enter a name, or choose a profile."}
            )
        return attrs


class ChildUpdateSerializer(serializers.Serializer):
    name = serializers.CharField(required=False, max_length=200)
    age = serializers.IntegerField(required=False, allow_null=True, min_value=1, max_value=20)
    grade = serializers.CharField(required=False, allow_blank=True, max_length=40)
    weekly_goal = serializers.DictField(required=False)


class PinSerializer(serializers.Serializer):
    pin = serializers.CharField(max_length=12)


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


class MeasureWriteSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    points = serializers.DecimalField(max_digits=8, decimal_places=2)
    measure_category = serializers.CharField(required=False, allow_blank=True, max_length=40)
    frequency = serializers.ChoiceField(
        choices=MeasureMeta.Frequency.choices, required=False, default=MeasureMeta.Frequency.EACH
    )
    description = serializers.CharField(required=False, allow_blank=True)


class MeasureUpdateSerializer(serializers.Serializer):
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


class TaskTickSerializer(serializers.ModelSerializer):
    child_id = serializers.UUIDField(source="child.id", read_only=True)
    child_name = serializers.CharField(source="child.participant.name", read_only=True)
    category_id = serializers.UUIDField(source="category.id", read_only=True)
    category_name = serializers.CharField(source="category.name", read_only=True)
    points = serializers.DecimalField(
        source="category.points", max_digits=8, decimal_places=2, read_only=True
    )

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
        )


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
        )


class RewardWriteSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    cost = serializers.DecimalField(max_digits=8, decimal_places=2)
    kind = serializers.ChoiceField(choices=Reward.Kind.choices, required=False)
    description = serializers.CharField(required=False, allow_blank=True)
    active = serializers.BooleanField(required=False)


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
