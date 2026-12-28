from django.urls import path

from . import school_views, views

_KID = "kids/competitions/<uuid:competition_id>/children/<uuid:child_id>"
_WITNESS = "witness/children/<uuid:child_id>"

urlpatterns = [
    path(
        "kids/competitions/<uuid:competition_id>/family",
        views.FamilyView.as_view(),
        name="kids-family",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/bootstrap",
        views.BootstrapView.as_view(),
        name="kids-bootstrap",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/children",
        views.ChildrenListCreateView.as_view(),
        name="kids-children",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/children/<uuid:child_id>",
        views.ChildDetailView.as_view(),
        name="kids-child-detail",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/children/<uuid:child_id>/pin",
        views.ChildPinView.as_view(),
        name="kids-child-pin",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/children/<uuid:child_id>/unlock",
        views.ChildUnlockView.as_view(),
        name="kids-child-unlock",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/children/<uuid:child_id>/dashboard",
        views.DashboardView.as_view(),
        name="kids-dashboard",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/measures",
        views.MeasuresListCreateView.as_view(),
        name="kids-measures",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/measures/<uuid:measure_id>",
        views.MeasureDetailView.as_view(),
        name="kids-measure-detail",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/measures/<uuid:measure_id>/copy",
        views.MeasureCopyView.as_view(),
        name="kids-measure-copy",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/measures/<uuid:measure_id>/archive",
        views.MeasureArchiveView.as_view(),
        name="kids-measure-archive",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/today",
        views.TodayView.as_view(),
        name="kids-today",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/ticks",
        views.TickCreateView.as_view(),
        name="kids-ticks",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/approvals",
        views.ApprovalsView.as_view(),
        name="kids-approvals",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/ticks/<uuid:tick_id>/approve",
        views.TickApproveView.as_view(),
        name="kids-tick-approve",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/ticks/<uuid:tick_id>/reject",
        views.TickRejectView.as_view(),
        name="kids-tick-reject",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/rewards",
        views.RewardsListCreateView.as_view(),
        name="kids-rewards",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/rewards/<uuid:reward_id>",
        views.RewardDetailView.as_view(),
        name="kids-reward-detail",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/redeem",
        views.RedeemView.as_view(),
        name="kids-redeem",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/redemptions/<uuid:redemption_id>/approve",
        views.RedemptionApproveView.as_view(),
        name="kids-redemption-approve",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/redemptions/<uuid:redemption_id>/deny",
        views.RedemptionDenyView.as_view(),
        name="kids-redemption-deny",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/weekly-report",
        views.WeeklyReportView.as_view(),
        name="kids-weekly-report",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/exam-bands",
        views.ExamBandsView.as_view(),
        name="kids-exam-bands",
    ),
    path(
        "kids/competitions/<uuid:competition_id>/exam-score",
        views.ExamScoreView.as_view(),
        name="kids-exam-score",
    ),
    path("kids/competitions/<uuid:competition_id>/children/<uuid:child_id>/history", views.ChildHistoryView.as_view(), name="kids-child-history"),
    path("kids/competitions/<uuid:competition_id>/children/<uuid:child_id>/session", views.ChildSessionView.as_view(), name="kids-child-session"),
    path("kids/competitions/<uuid:competition_id>/children/<uuid:child_id>/duplicate-measures", views.ChildDuplicateMeasuresView.as_view(), name="kids-child-duplicate"),
    path("kids/competitions/<uuid:competition_id>/approvals/approve-all", views.ApproveAllView.as_view(), name="kids-approve-all"),
    path("kids/competitions/<uuid:competition_id>/ticks/<uuid:tick_id>/retract", views.TickRetractView.as_view(), name="kids-tick-retract"),
    path("kids/competitions/<uuid:competition_id>/catalogue", views.CatalogueView.as_view(), name="kids-catalogue"),
    path("kids/competitions/<uuid:competition_id>/term-report", views.TermReportView.as_view(), name="kids-term-report"),
]

urlpatterns += [
    path(f"{_KID}/school-track", school_views.SchoolTrackView.as_view(), name="kids-school-track"),
    path(f"{_KID}/witness-invites", school_views.WitnessInvitesView.as_view(), name="kids-witness-invites"),
    path(f"{_KID}/witness-invites/<uuid:invite_id>", school_views.WitnessInviteDetailView.as_view(), name="kids-witness-invite"),
    path(f"{_KID}/witness-activity", school_views.WitnessActivityView.as_view(), name="kids-witness-activity"),
    path(f"{_KID}/support-flags/<uuid:flag_id>/resolve", school_views.SupportFlagResolveView.as_view(), name="kids-support-flag-resolve"),
    path("kids/competitions/<uuid:competition_id>/school-report", school_views.SchoolReportView.as_view(), name="kids-school-report"),
    path("witness/invites/<str:code>", school_views.WitnessInvitePreviewView.as_view(), name="witness-invite"),
    path("witness/invites/<str:code>/accept", school_views.WitnessAcceptView.as_view(), name="witness-accept"),
    path("witness/me/children", school_views.WitnessChildrenView.as_view(), name="witness-children"),
    path(f"{_WITNESS}/measures", school_views.WitnessMeasuresView.as_view(), name="witness-measures"),
    path(f"{_WITNESS}/ticks", school_views.WitnessTickView.as_view(), name="witness-ticks"),
    path(f"{_WITNESS}/excuse", school_views.WitnessExcuseView.as_view(), name="witness-excuse"),
    path(f"{_WITNESS}/flags", school_views.WitnessFlagView.as_view(), name="witness-flags"),
    path(f"{_WITNESS}/settings", school_views.WitnessSettingsView.as_view(), name="witness-settings"),
    path(f"{_WITNESS}/report", school_views.WitnessReportView.as_view(), name="witness-report"),
]
