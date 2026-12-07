from django.urls import path

from . import views

BASE = "workplace/competitions/<uuid:competition_id>"

urlpatterns = [
    path("workplace/template", views.TemplateView.as_view(), name="workplace-template"),
    path(f"{BASE}/bootstrap", views.BootstrapView.as_view(), name="workplace-bootstrap"),
    path(f"{BASE}/home", views.HomeView.as_view(), name="workplace-home"),
    path(f"{BASE}/challenge", views.ChallengeDetailView.as_view(), name="workplace-challenge"),
    path(f"{BASE}/dashboard", views.DashboardView.as_view(), name="workplace-dashboard"),
    path(f"{BASE}/categories", views.CategoriesView.as_view(), name="workplace-categories"),
    path(
        f"{BASE}/categories/<uuid:category_id>/criteria",
        views.CriteriaView.as_view(),
        name="workplace-criteria",
    ),
    path(
        f"{BASE}/criteria/<uuid:criterion_id>",
        views.CriterionDetailView.as_view(),
        name="workplace-criterion",
    ),
    path(f"{BASE}/milestones", views.MilestonesView.as_view(), name="workplace-milestones"),
    path(f"{BASE}/log", views.LogView.as_view(), name="workplace-log"),
    path(f"{BASE}/approvals", views.ApprovalQueueView.as_view(), name="workplace-approvals"),
    path(
        f"{BASE}/entries/<uuid:entry_id>/review",
        views.ReviewView.as_view(),
        name="workplace-review",
    ),
    path(f"{BASE}/clock", views.ClockView.as_view(), name="workplace-clock"),
    path(f"{BASE}/leaderboard", views.LeaderboardView.as_view(), name="workplace-leaderboard"),
    path(f"{BASE}/report", views.ReportView.as_view(), name="workplace-report"),
]
