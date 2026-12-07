from django.contrib import admin

from . import models


@admin.register(models.ChallengeTemplate)
class ChallengeTemplateAdmin(admin.ModelAdmin):
    list_display = ("name", "key", "is_default")
    search_fields = ("name", "key")


@admin.register(models.Challenge)
class ChallengeAdmin(admin.ModelAdmin):
    list_display = ("competition", "organisation", "season", "mode")
    search_fields = ("competition__name", "organisation")


@admin.register(models.CriterionCategory)
class CriterionCategoryAdmin(admin.ModelAdmin):
    list_display = ("name", "challenge", "display_order", "is_active")


@admin.register(models.Criterion)
class CriterionAdmin(admin.ModelAdmin):
    list_display = ("name", "category", "scoring_type", "points", "is_active", "is_archived")
    list_filter = ("scoring_type", "is_active", "is_archived")


@admin.register(models.PointsEntry)
class PointsEntryAdmin(admin.ModelAdmin):
    list_display = ("participant", "criterion", "points", "status", "created_at")
    list_filter = ("status",)


@admin.register(models.Milestone)
class MilestoneAdmin(admin.ModelAdmin):
    list_display = ("name", "challenge", "points", "is_active")


@admin.register(models.ClockEvent)
class ClockEventAdmin(admin.ModelAdmin):
    list_display = ("participant", "kind", "at", "source")


@admin.register(models.AuditEvent)
class AuditEventAdmin(admin.ModelAdmin):
    list_display = ("action", "challenge", "actor", "created_at")
