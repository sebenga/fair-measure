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
    kind = serializers.ChoiceField(
        choices=Enquiry.Kind.choices, required=False, default=Enquiry.Kind.PARTNERSHIP
    )

    class Meta:
        model = Enquiry
        fields = [
            "kind",
            "audience",
            "organisation",
            "contact_name",
            "email",
            "phone",
            "message",
        ]

    def validate(self, attrs: dict) -> dict:
        kind = attrs.get("kind") or Enquiry.Kind.PARTNERSHIP
        attrs["kind"] = kind
        audience = (attrs.get("audience") or "").strip()
        organisation = (attrs.get("organisation") or "").strip()
        phone = (attrs.get("phone") or "").strip()
        message = (attrs.get("message") or "").strip()
        contact_name = (attrs.get("contact_name") or "").strip()

        if not contact_name:
            raise serializers.ValidationError({"contact_name": "Enter your name."})
        attrs["contact_name"] = contact_name[:160]

        if len(message) < 12:
            raise serializers.ValidationError(
                {"message": "Tell us a little more so we can help."}
            )
        attrs["message"] = message

        if kind == Enquiry.Kind.CONTACT:
            attrs["audience"] = audience or Enquiry.Audience.GENERAL
            if not organisation:
                organisation = "Contact us"
            attrs["organisation"] = organisation[:200]
            attrs["phone"] = phone
            return attrs

        # Partnership enquiry
        if audience not in {Enquiry.Audience.CORPORATE, Enquiry.Audience.GOVERNMENT}:
            raise serializers.ValidationError(
                {"audience": "Choose corporate or government."}
            )
        attrs["audience"] = audience
        if not organisation:
            raise serializers.ValidationError(
                {"organisation": "Enter the organisation name."}
            )
        attrs["organisation"] = organisation[:200]
        if len(phone) < 7:
            raise serializers.ValidationError({"phone": "Enter a cellphone number."})
        attrs["phone"] = phone
        return attrs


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
