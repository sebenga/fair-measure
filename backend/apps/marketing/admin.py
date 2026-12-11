from django.contrib import admin

from .models import Enquiry, Placement, PilotSuggestion


@admin.register(Placement)
class PlacementAdmin(admin.ModelAdmin):
    list_display = ["name", "audience", "slot", "active", "display_order", "updated_at"]
    list_filter = ["audience", "slot", "active"]
    search_fields = ["name", "tagline", "body"]
    list_editable = ["active", "display_order"]


@admin.register(Enquiry)
class EnquiryAdmin(admin.ModelAdmin):
    list_display = [
        "kind",
        "organisation",
        "audience",
        "contact_name",
        "email",
        "phone",
        "created_at",
    ]
    list_filter = ["kind", "audience", "created_at"]
    search_fields = ["organisation", "contact_name", "email", "phone", "message"]
    readonly_fields = ["created_at", "updated_at"]


@admin.register(PilotSuggestion)
class PilotSuggestionAdmin(admin.ModelAdmin):
    list_display = ["title", "kind", "status", "user", "created_at"]
    list_filter = ["kind", "status", "created_at"]
    search_fields = ["title", "body", "user__email", "user__display_name"]
    list_editable = ["status"]
    readonly_fields = ["created_at", "updated_at"]
    autocomplete_fields = ["user"]
