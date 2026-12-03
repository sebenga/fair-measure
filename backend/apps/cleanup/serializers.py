"""Request shapes for the Clean & Proud API. Responses are built in payloads.py."""

from __future__ import annotations

from decimal import Decimal

from rest_framework import serializers

from .defaults import METRICS
from .models import (
    Award,
    Challenge,
    CheckIn,
    Evidence,
    RecyclingEntry,
    ScoreCategory,
    TeamProfile,
    Volunteer,
)


class ChallengeCreateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=200)
    area = serializers.CharField(max_length=160, required=False, allow_blank=True, default="")
    description = serializers.CharField(required=False, allow_blank=True, default="")
    starts_on = serializers.DateField(required=False, allow_null=True)
    ends_on = serializers.DateField(required=False, allow_null=True)
    is_private = serializers.BooleanField(required=False, default=False)
    hashtag = serializers.CharField(max_length=60, required=False, allow_blank=True)


class PrizeSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=120)
    description = serializers.CharField(max_length=280, required=False, allow_blank=True, default="")
    sponsor = serializers.CharField(max_length=120, required=False, allow_blank=True, default="")


class MaterialSerializer(serializers.Serializer):
    key = serializers.SlugField(max_length=40)
    label = serializers.CharField(max_length=60)


class ChallengeUpdateSerializer(serializers.Serializer):
    area = serializers.CharField(max_length=160, required=False, allow_blank=True)
    hashtag = serializers.CharField(max_length=60, required=False, allow_blank=True)
    phase = serializers.ChoiceField(choices=Challenge.Phase.choices, required=False)
    prizes = PrizeSerializer(many=True, required=False)
    materials = MaterialSerializer(many=True, required=False)
    stretch_targets = serializers.DictField(
        child=serializers.ListField(child=serializers.FloatField(min_value=0)), required=False
    )
    minimum_targets = serializers.DictField(
        child=serializers.FloatField(min_value=0), required=False
    )
    team_size_min = serializers.IntegerField(min_value=1, max_value=100, required=False)
    team_size_max = serializers.IntegerField(min_value=1, max_value=100, required=False)
    site_match_metres = serializers.IntegerField(min_value=10, max_value=5000, required=False)
    highlight_video_url = serializers.URLField(required=False, allow_blank=True)

    def validate(self, attrs: dict) -> dict:
        minimum = attrs.get("team_size_min")
        maximum = attrs.get("team_size_max")
        if minimum is not None and maximum is not None and minimum > maximum:
            raise serializers.ValidationError(
                {"team_size_max": "The largest team must be at least as big as the smallest."}
            )
        return attrs

    def validate_materials(self, value: list) -> list:
        keys = [item["key"] for item in value]
        if len(set(keys)) != len(keys):
            raise serializers.ValidationError("Each material needs its own key.")
        if not value:
            raise serializers.ValidationError("Keep at least one material.")
        return value


class RubricLineSerializer(serializers.Serializer):
    key = serializers.SlugField(max_length=40)
    label = serializers.CharField(max_length=160)
    max = serializers.FloatField(min_value=0.5, max_value=1000)


class CategorySerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    description = serializers.CharField(required=False, allow_blank=True)
    weight = serializers.DecimalField(max_digits=7, decimal_places=2, min_value=Decimal("0"))
    kind = serializers.ChoiceField(choices=ScoreCategory.Kind.choices, required=False)
    scaling = serializers.ChoiceField(choices=ScoreCategory.Scaling.choices, required=False)
    rubric = RubricLineSerializer(many=True, required=False)
    display_order = serializers.IntegerField(min_value=0, required=False)
    is_active = serializers.BooleanField(required=False)

    def validate_rubric(self, value: list) -> list:
        keys = [item["key"] for item in value]
        if len(set(keys)) != len(keys):
            raise serializers.ValidationError("Each rubric line needs its own key.")
        return value


def _metric(value: str) -> str:
    if value not in METRICS:
        raise serializers.ValidationError("Choose one of the listed things to count.")
    return value


class RuleSerializer(serializers.Serializer):
    label = serializers.CharField(max_length=160)
    metric = serializers.CharField(max_length=40, validators=[_metric])
    points = serializers.DecimalField(max_digits=9, decimal_places=3)
    points_cap = serializers.DecimalField(
        max_digits=9, decimal_places=2, min_value=Decimal("0"), required=False, allow_null=True
    )
    is_active = serializers.BooleanField(required=False)


class ThresholdSerializer(serializers.Serializer):
    metric = serializers.CharField(max_length=40, validators=[_metric])
    value = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0"))
    bonus_points = serializers.DecimalField(max_digits=9, decimal_places=2, required=False)
    badge_id = serializers.UUIDField(required=False, allow_null=True)
    badge_name = serializers.CharField(max_length=120, required=False, allow_blank=True)


class BadgeSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    description = serializers.CharField(required=False, allow_blank=True)
    icon = serializers.CharField(max_length=60, required=False, allow_blank=True)
    metric = serializers.CharField(max_length=40, required=False, allow_blank=True)
    value = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0"), required=False)

    def validate_metric(self, value: str) -> str:
        return _metric(value) if value else value


class AwardSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    description = serializers.CharField(required=False, allow_blank=True)
    basis = serializers.ChoiceField(choices=Award.Basis.choices)
    category_id = serializers.UUIDField(required=False, allow_null=True)
    metric = serializers.CharField(max_length=40, required=False, allow_blank=True)

    def validate_metric(self, value: str) -> str:
        return _metric(value) if value else value


class TeamSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=200)
    team_type = serializers.ChoiceField(choices=TeamProfile.TeamType.choices, required=False)
    school_name = serializers.CharField(max_length=160, required=False, allow_blank=True)
    community_partner = serializers.CharField(max_length=160, required=False, allow_blank=True)
    motto = serializers.CharField(max_length=160, required=False, allow_blank=True)
    logo_url = serializers.URLField(required=False, allow_blank=True)

    def validate(self, attrs: dict) -> dict:
        if self.partial:
            return attrs
        missing = {}
        if not (attrs.get("school_name") or "").strip():
            missing["school_name"] = "Name the school on this team."
        if not (attrs.get("community_partner") or "").strip():
            missing["community_partner"] = "Name the community partner on this team."
        if missing:
            raise serializers.ValidationError(missing)
        return attrs


class VolunteerSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    group = serializers.ChoiceField(choices=Volunteer.Group.choices, required=False)
    is_minor = serializers.BooleanField(required=False)
    age_band = serializers.ChoiceField(choices=Volunteer.AgeBand.choices, required=False)
    is_new_recruit = serializers.BooleanField(required=False)


class EventSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=160)
    starts_at = serializers.DateTimeField()
    duration_minutes = serializers.IntegerField(min_value=15, max_value=24 * 60, required=False)
    notes = serializers.CharField(required=False, allow_blank=True)
    site_id = serializers.UUIDField(required=False, allow_null=True)
    site_name = serializers.CharField(max_length=160, required=False, allow_blank=True)
    latitude = serializers.DecimalField(max_digits=9, decimal_places=6, required=False, allow_null=True)
    longitude = serializers.DecimalField(max_digits=9, decimal_places=6, required=False, allow_null=True)
    is_joint = serializers.BooleanField(required=False)
    partner_name = serializers.CharField(max_length=160, required=False, allow_blank=True)
    ward_support = serializers.BooleanField(required=False)
    ward_support_note = serializers.CharField(max_length=200, required=False, allow_blank=True)
    group_photo_id = serializers.UUIDField(required=False, allow_null=True)
    checkin_open = serializers.BooleanField(required=False)

    def validate(self, attrs: dict) -> dict:
        if attrs.get("is_joint") and not (attrs.get("partner_name") or "").strip():
            if not self.partial or "partner_name" in attrs:
                raise serializers.ValidationError(
                    {"partner_name": "Name the school or group you cleaned with."}
                )
        return attrs


class CheckInSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    group = serializers.ChoiceField(choices=Volunteer.Group.choices, required=False)
    is_minor = serializers.BooleanField(required=False, default=False)
    age_band = serializers.ChoiceField(choices=Volunteer.AgeBand.choices, required=False)
    is_new_recruit = serializers.BooleanField(required=False, allow_null=True, default=None)
    guardian_consent = serializers.BooleanField(required=False, allow_null=True, default=None)
    guardian_name = serializers.CharField(max_length=120, required=False, allow_blank=True, default="")
    hours = serializers.DecimalField(
        max_digits=5, decimal_places=2, min_value=Decimal("0"), max_value=Decimal("24"), required=False, allow_null=True
    )
    method = serializers.ChoiceField(choices=CheckIn.Method.choices, required=False)


class BulkCheckInSerializer(serializers.Serializer):
    people = CheckInSerializer(many=True, allow_empty=False)


class EvidenceSerializer(serializers.Serializer):
    kind = serializers.ChoiceField(choices=Evidence.Kind.choices)
    media_id = serializers.UUIDField(required=False, allow_null=True)
    link = serializers.URLField(max_length=500, required=False, allow_blank=True)
    caption = serializers.CharField(max_length=280, required=False, allow_blank=True)
    quantity = serializers.DecimalField(
        max_digits=9, decimal_places=2, min_value=Decimal("0"), required=False, allow_null=True
    )
    latitude = serializers.DecimalField(max_digits=9, decimal_places=6, required=False, allow_null=True)
    longitude = serializers.DecimalField(max_digits=9, decimal_places=6, required=False, allow_null=True)
    captured_at = serializers.DateTimeField(required=False, allow_null=True)
    site_id = serializers.UUIDField(required=False, allow_null=True)
    site_name = serializers.CharField(max_length=160, required=False, allow_blank=True)
    event_id = serializers.UUIDField(required=False, allow_null=True)
    category_id = serializers.UUIDField(required=False, allow_null=True)

    def validate(self, attrs: dict) -> dict:
        latitude, longitude = attrs.get("latitude"), attrs.get("longitude")
        if latitude is not None and not -90 <= latitude <= 90:
            raise serializers.ValidationError({"latitude": "Latitude runs from -90 to 90."})
        if longitude is not None and not -180 <= longitude <= 180:
            raise serializers.ValidationError({"longitude": "Longitude runs from -180 to 180."})
        return attrs


class RecyclingSerializer(serializers.Serializer):
    material = serializers.CharField(max_length=40)
    kg = serializers.DecimalField(max_digits=9, decimal_places=2, min_value=Decimal("0.01"))
    is_sorted = serializers.BooleanField(required=False, default=False)
    proof_id = serializers.UUIDField(required=False, allow_null=True)
    proof_kind = serializers.ChoiceField(choices=RecyclingEntry.ProofKind.choices, required=False)
    captured_at = serializers.DateTimeField(required=False, allow_null=True)
    event_id = serializers.UUIDField(required=False, allow_null=True)


class ReviewSerializer(serializers.Serializer):
    decision = serializers.ChoiceField(choices=["approve", "reject"])
    note = serializers.CharField(max_length=280, required=False, allow_blank=True, default="")


class JudgeAddSerializer(serializers.Serializer):
    email = serializers.EmailField()


class JudgeBadgeSerializer(serializers.Serializer):
    team_id = serializers.UUIDField()
    badge_id = serializers.UUIDField()
    awarded = serializers.BooleanField()


class JudgeScoreSerializer(serializers.Serializer):
    team_id = serializers.UUIDField()
    category_id = serializers.UUIDField()
    scores = serializers.DictField()
    comment = serializers.CharField(max_length=400, required=False, allow_blank=True, default="")
