from django.contrib import admin

from .models import CompanyLegalDetails, FunnelEvent


@admin.register(CompanyLegalDetails)
class CompanyLegalDetailsAdmin(admin.ModelAdmin):
    list_display = ("legal_name", "registration_number", "email", "updated_at")
    readonly_fields = ("id", "created_at", "updated_at")

    def has_add_permission(self, request) -> bool:
        if CompanyLegalDetails.objects.exists():
            return False
        return super().has_add_permission(request)

    def has_delete_permission(self, request, obj=None) -> bool:
        return False


@admin.register(FunnelEvent)
class FunnelEventAdmin(admin.ModelAdmin):
    list_display = (
        "name",
        "competition_id",
        "sport",
        "entry_point",
        "channel",
        "occurred_at",
        "elapsed_ms",
    )
    list_filter = ("name", "entry_point", "sport")
    search_fields = ("competition_id", "name")
    readonly_fields = (
        "id",
        "name",
        "competition_id",
        "sport",
        "entry_point",
        "channel",
        "occurred_at",
        "elapsed_ms",
        "actor",
        "created_at",
        "updated_at",
    )

    def has_add_permission(self, request) -> bool:
        return False

    def has_change_permission(self, request, obj=None) -> bool:
        return False
