from django.contrib import admin

from . import models


@admin.register(models.ChallengeTemplate)
class ChallengeTemplateAdmin(admin.ModelAdmin):
    list_display = ("name", "key", "is_default", "updated_at")
    search_fields = ("name", "key")


class ScoreCategoryInline(admin.TabularInline):
    model = models.ScoreCategory
    extra = 0
    fields = ("name", "key", "weight", "kind", "scaling", "display_order", "is_active")


@admin.register(models.Challenge)
class ChallengeAdmin(admin.ModelAdmin):
    list_display = ("competition", "area", "phase", "results_final", "created_at")
    list_filter = ("phase", "results_final")
    search_fields = ("competition__name", "area")
    raw_id_fields = ("competition",)
    inlines = [ScoreCategoryInline]


class ScoringRuleInline(admin.TabularInline):
    model = models.ScoringRule
    extra = 0


class ThresholdInline(admin.TabularInline):
    model = models.Threshold
    extra = 0
    raw_id_fields = ("badge",)


@admin.register(models.ScoreCategory)
class ScoreCategoryAdmin(admin.ModelAdmin):
    list_display = ("name", "challenge", "weight", "kind", "scaling", "is_active")
    list_filter = ("kind", "is_active")
    inlines = [ScoringRuleInline, ThresholdInline]


@admin.register(models.Badge)
class BadgeAdmin(admin.ModelAdmin):
    list_display = ("name", "challenge", "metric", "value")


@admin.register(models.BadgeAward)
class BadgeAwardAdmin(admin.ModelAdmin):
    list_display = ("badge", "team", "created_at")
    raw_id_fields = ("badge", "team")


@admin.register(models.TeamProfile)
class TeamProfileAdmin(admin.ModelAdmin):
    list_display = ("participant", "team_type", "school_name", "community_partner")
    list_filter = ("team_type",)
    search_fields = ("participant__name", "school_name", "community_partner")
    raw_id_fields = ("participant",)


@admin.register(models.Volunteer)
class VolunteerAdmin(admin.ModelAdmin):
    list_display = ("name", "team", "group", "age_band", "is_minor", "is_new_recruit", "erased_at")
    list_filter = ("group", "age_band", "is_minor")
    search_fields = ("name", "team__name")
    raw_id_fields = ("team", "user")


@admin.register(models.CleanupSite)
class CleanupSiteAdmin(admin.ModelAdmin):
    list_display = ("name", "team", "latitude", "longitude")
    raw_id_fields = ("challenge", "team")


class CheckInInline(admin.TabularInline):
    model = models.CheckIn
    extra = 0
    raw_id_fields = ("volunteer", "consent_recorded_by", "recorded_by")


@admin.register(models.CleanupEvent)
class CleanupEventAdmin(admin.ModelAdmin):
    list_display = ("title", "team", "starts_at", "status", "is_joint", "ward_support")
    list_filter = ("status", "is_joint", "ward_support")
    search_fields = ("title", "team__name")
    raw_id_fields = ("challenge", "team", "site", "group_photo", "reviewed_by", "created_by")
    inlines = [CheckInInline]


@admin.register(models.Evidence)
class EvidenceAdmin(admin.ModelAdmin):
    list_display = ("kind", "team", "status", "captured_at", "created_at")
    list_filter = ("kind", "status")
    raw_id_fields = (
        "challenge", "team", "event", "site", "category", "media", "reviewed_by", "submitted_by",
    )


@admin.register(models.RecyclingEntry)
class RecyclingEntryAdmin(admin.ModelAdmin):
    list_display = ("team", "material", "kg", "is_sorted", "status", "created_at")
    list_filter = ("material", "status", "is_sorted")
    raw_id_fields = ("challenge", "team", "event", "proof", "reviewed_by", "submitted_by")


@admin.register(models.Judge)
class JudgeAdmin(admin.ModelAdmin):
    list_display = ("user", "challenge", "created_at")
    raw_id_fields = ("challenge", "user")


@admin.register(models.JudgeScore)
class JudgeScoreAdmin(admin.ModelAdmin):
    list_display = ("judge", "team", "category", "total", "updated_at")
    raw_id_fields = ("challenge", "category", "team", "judge")


@admin.register(models.ScoreAudit)
class ScoreAuditAdmin(admin.ModelAdmin):
    """Read-only: the trail is evidence, so it is never edited or deleted here."""

    list_display = ("created_at", "action", "summary", "actor", "team")
    list_filter = ("action",)
    search_fields = ("summary",)

    def has_add_permission(self, request) -> bool:
        return False

    def has_change_permission(self, request, obj=None) -> bool:
        return False

    def has_delete_permission(self, request, obj=None) -> bool:
        return False


@admin.register(models.Award)
class AwardAdmin(admin.ModelAdmin):
    list_display = ("name", "challenge", "basis", "winner")
    raw_id_fields = ("challenge", "category", "winner")
