from rest_framework import serializers

from apps.accounts.serializers import UserSummarySerializer

from .models import Enquiry, Placement, PilotSuggestion


class PlacementSerializer(serializers.ModelSerializer):
    class Meta:
        model = Placement
        fields = [
            "id",
            "audience",
            "slot",
            "name",
            "tagline",
            "body",
            "cta_label",
            "cta_url",
            "logo_url",
            "image_url",
            "display_order",
        ]


class EnquiryWriteSerializer(serializers.ModelSerializer):
    class Meta:
        model = Enquiry
        fields = ["audience", "organisation", "contact_name", "email", "phone", "message"]

    def validate_phone(self, value: str) -> str:
        text = value.strip()
        if len(text) < 7:
            raise serializers.ValidationError("Enter a cellphone number.")
        return text

    def validate_message(self, value: str) -> str:
        text = value.strip()
        if len(text) < 12:
            raise serializers.ValidationError("Tell us a little more about the partnership.")
        return text


class PilotSuggestionWriteSerializer(serializers.ModelSerializer):
    class Meta:
        model = PilotSuggestion
        fields = ["kind", "title", "body"]

    def validate_title(self, value: str) -> str:
        text = value.strip()
        if len(text) < 4:
            raise serializers.ValidationError("Give the idea a short title.")
        return text[:160]

    def validate_body(self, value: str) -> str:
        text = value.strip()
        if len(text) < 12:
            raise serializers.ValidationError("Tell us a little more about the idea.")
        return text


class PilotSuggestionSerializer(serializers.ModelSerializer):
    user = UserSummarySerializer(read_only=True)

    class Meta:
        model = PilotSuggestion
        fields = ["id", "kind", "title", "body", "status", "user", "created_at"]
        read_only_fields = fields
