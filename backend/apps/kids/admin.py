from django.contrib import admin

from . import models


@admin.register(models.ChildProfile)
class ChildProfileAdmin(admin.ModelAdmin):
    list_display = ("participant", "age", "grade", "level_key", "streak_days")
    search_fields = ("participant__name",)


@admin.register(models.MeasureMeta)
class MeasureMetaAdmin(admin.ModelAdmin):
    list_display = ("category", "measure_category", "frequency", "archived")


@admin.register(models.TaskTick)
class TaskTickAdmin(admin.ModelAdmin):
    list_display = ("child", "category", "status", "created_at")
    list_filter = ("status",)


@admin.register(models.Reward)
class RewardAdmin(admin.ModelAdmin):
    list_display = ("name", "competition", "cost", "kind", "active")


@admin.register(models.Redemption)
class RedemptionAdmin(admin.ModelAdmin):
    list_display = ("child", "reward", "status", "created_at")
    list_filter = ("status",)


@admin.register(models.ExamBand)
class ExamBandAdmin(admin.ModelAdmin):
    list_display = ("label", "competition", "min_percent", "max_percent", "points")


@admin.register(models.BadgeDef)
class BadgeDefAdmin(admin.ModelAdmin):
    list_display = ("name", "key", "competition")


@admin.register(models.BadgeEarn)
class BadgeEarnAdmin(admin.ModelAdmin):
    list_display = ("child", "badge", "earned_at")


@admin.register(models.WeeklySnapshot)
class WeeklySnapshotAdmin(admin.ModelAdmin):
    list_display = ("child", "week_start", "competition")
