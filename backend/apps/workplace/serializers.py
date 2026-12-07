from __future__ import annotations

from rest_framework import serializers

from .models import (
    Badge,
    Challenge,
    ChallengeTemplate,
    ClockEvent,
    Criterion,
    CriterionCategory,
    Milestone,
    PointsEntry,
)


class TemplateSerializer(serializers.ModelSerializer):
    class Meta:
        model = ChallengeTemplate
        fields = ("id", "key", "name", "description", "config", "is_default")


class ChallengeSerializer(serializers.ModelSerializer):
    name = serializers.CharField(source="competition.name", read_only=True)
    competition_id = serializers.UUIDField(read_only=True)
    assessor_ids = serializers.SerializerMethodField()

    def get_assessor_ids(self, obj):
        return [str(pk) for pk in obj.assessors.values_list("pk", flat=True)]

    class Meta:
        model = Challenge
        fields = (
            "id",
            "competition_id",
            "name",
            "organisation",
            "departments",
            "season",
            "checkpoint",
            "starts_on",
            "ends_on",
            "mode",
            "prizes",
            "assessor_ids",
            "hours_weekly_cap",
            "shoutout_giver_weekly_limit",
            "leaderboard_mode",
            "workday_start",
            "workday_end",
            "office_qr_token",
        )
        read_only_fields = ("id", "competition_id", "name", "office_qr_token")


class ChallengeWriteSerializer(serializers.ModelSerializer):
    class Meta:
        model = Challenge
        fields = (
            "organisation",
            "departments",
            "season",
            "checkpoint",
            "starts_on",
            "ends_on",
            "mode",
            "prizes",
            "hours_weekly_cap",
            "shoutout_giver_weekly_limit",
            "leaderboard_mode",
            "workday_start",
            "workday_end",
        )


class CriterionSerializer(serializers.ModelSerializer):
    category_key = serializers.CharField(source="category.key", read_only=True)
    category_name = serializers.CharField(source="category.name", read_only=True)

    class Meta:
        model = Criterion
        fields = (
            "id",
            "key",
            "name",
            "description",
            "icon",
            "scoring_type",
            "points",
            "unit",
            "period_limit",
            "period",
            "limit_scope",
            "bands",
            "rating_map",
            "streak_periods",
            "evidence",
            "logged_by",
            "deduction",
            "display_order",
            "is_active",
            "is_archived",
            "version",
            "category_key",
            "category_name",
            "category",
        )
        read_only_fields = ("id", "key", "version", "category_key", "category_name")


class CriterionWriteSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=160)
    description = serializers.CharField(required=False, allow_blank=True, default="")
    icon = serializers.CharField(required=False, allow_blank=True, default="")
    scoring_type = serializers.ChoiceField(
        choices=[
            "occurrence",
            "unit",
            "rating",
            "bands",
            "streak",
            "one_off",
        ],
        default="occurrence",
    )
    points = serializers.DecimalField(max_digits=9, decimal_places=2, default=0)
    unit = serializers.CharField(required=False, allow_blank=True, default="")
    period_limit = serializers.DecimalField(
        max_digits=9, decimal_places=2, required=False, allow_null=True
    )
    period = serializers.CharField(required=False, allow_blank=True, default="")
    limit_scope = serializers.CharField(required=False, allow_blank=True, default="")
    bands = serializers.ListField(required=False, default=list)
    rating_map = serializers.DictField(required=False, default=dict)
    streak_periods = serializers.IntegerField(required=False, allow_null=True)
    evidence = serializers.ChoiceField(
        choices=["none", "photo", "file", "link", "clock_in", "assessor", "system"],
        default="none",
    )
    logged_by = serializers.ListField(
        child=serializers.CharField(), required=False, default=list
    )
    deduction = serializers.BooleanField(required=False, default=False)
    display_order = serializers.IntegerField(required=False, default=0)
    is_active = serializers.BooleanField(required=False, default=True)


class CategorySerializer(serializers.ModelSerializer):
    criteria = CriterionSerializer(many=True, read_only=True)

    class Meta:
        model = CriterionCategory
        fields = (
            "id",
            "key",
            "name",
            "description",
            "icon",
            "display_order",
            "is_active",
            "criteria",
        )


class MilestoneSerializer(serializers.ModelSerializer):
    class Meta:
        model = Milestone
        fields = (
            "id",
            "key",
            "name",
            "points",
            "reward",
            "icon",
            "for_team",
            "display_order",
            "is_active",
        )


class BadgeSerializer(serializers.ModelSerializer):
    class Meta:
        model = Badge
        fields = (
            "id",
            "key",
            "name",
            "description",
            "icon",
            "metric",
            "value",
            "display_order",
            "category",
        )


class PointsEntrySerializer(serializers.ModelSerializer):
    criterion_name = serializers.CharField(source="criterion.name", read_only=True)
    category_name = serializers.CharField(source="criterion.category.name", read_only=True)
    participant_name = serializers.CharField(source="participant.name", read_only=True)

    class Meta:
        model = PointsEntry
        fields = (
            "id",
            "participant",
            "participant_name",
            "criterion",
            "criterion_name",
            "category_name",
            "quantity",
            "points",
            "status",
            "note",
            "evidence_url",
            "rating_value",
            "band_score",
            "occurred_on",
            "created_at",
            "reviewed_at",
            "review_note",
        )


class LogEntrySerializer(serializers.Serializer):
    participant_id = serializers.UUIDField(required=False)
    criterion_id = serializers.UUIDField()
    quantity = serializers.DecimalField(max_digits=12, decimal_places=3, default=1)
    note = serializers.CharField(required=False, allow_blank=True, default="")
    evidence_url = serializers.URLField(required=False, allow_blank=True, default="")
    rating_value = serializers.DecimalField(
        max_digits=5, decimal_places=2, required=False, allow_null=True
    )
    band_score = serializers.DecimalField(
        max_digits=8, decimal_places=2, required=False, allow_null=True
    )
    occurred_on = serializers.DateField(required=False, allow_null=True)
    team_participant_id = serializers.UUIDField(required=False, allow_null=True)


class ReviewSerializer(serializers.Serializer):
    approve = serializers.BooleanField()
    note = serializers.CharField(required=False, allow_blank=True, default="")


class ClockSerializer(serializers.Serializer):
    kind = serializers.ChoiceField(choices=["in", "out"])
    source = serializers.ChoiceField(choices=["app", "qr", "csv"], default="app")
    qr_token = serializers.CharField(required=False, allow_blank=True, default="")
    latitude = serializers.DecimalField(
        max_digits=9, decimal_places=6, required=False, allow_null=True
    )
    longitude = serializers.DecimalField(
        max_digits=9, decimal_places=6, required=False, allow_null=True
    )


class ClockEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = ClockEvent
        fields = (
            "id",
            "kind",
            "at",
            "source",
            "latitude",
            "longitude",
            "paired_event",
        )
