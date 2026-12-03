from django.urls import path

from . import views

BASE = "cleanup/competitions/<uuid:competition_id>"

urlpatterns = [
    path("cleanup/template", views.TemplateView.as_view(), name="cleanup-template"),
    path("cleanup/challenges", views.ChallengeCreateView.as_view(), name="cleanup-create"),
    path("cleanup/checkin/<str:code>", views.PublicCheckInView.as_view(), name="cleanup-public-checkin"),
    path("cleanup/checkin/<str:code>/qr.svg", views.CheckInQrView.as_view(), name="cleanup-checkin-qr"),
    # Reading
    path(f"{BASE}/home", views.HomeView.as_view(), name="cleanup-home"),
    path(f"{BASE}/leaderboard", views.LeaderboardView.as_view(), name="cleanup-leaderboard"),
    path(f"{BASE}/gallery", views.GalleryView.as_view(), name="cleanup-gallery"),
    path(f"{BASE}/report", views.ReportView.as_view(), name="cleanup-report"),
    path(f"{BASE}/report.pdf", views.ReportPdfView.as_view(), name="cleanup-report-pdf"),
    # Settings and scoring set-up
    path(f"{BASE}/challenge", views.ChallengeDetailView.as_view(), name="cleanup-challenge"),
    path(f"{BASE}/scoring", views.ScoringView.as_view(), name="cleanup-scoring"),
    path(f"{BASE}/categories", views.CategoryListView.as_view(), name="cleanup-categories"),
    path(f"{BASE}/categories/<uuid:category_id>", views.CategoryDetailView.as_view(), name="cleanup-category"),
    path(f"{BASE}/categories/<uuid:category_id>/rules", views.RuleListView.as_view(), name="cleanup-rules"),
    path(f"{BASE}/rules/<uuid:rule_id>", views.RuleDetailView.as_view(), name="cleanup-rule"),
    path(f"{BASE}/categories/<uuid:category_id>/thresholds", views.ThresholdListView.as_view(), name="cleanup-thresholds"),
    path(f"{BASE}/thresholds/<uuid:threshold_id>", views.ThresholdDetailView.as_view(), name="cleanup-threshold"),
    path(f"{BASE}/badges", views.BadgeListView.as_view(), name="cleanup-badges"),
    path(f"{BASE}/badges/<uuid:badge_id>", views.BadgeDetailView.as_view(), name="cleanup-badge"),
    path(f"{BASE}/awards", views.AwardListView.as_view(), name="cleanup-awards"),
    path(f"{BASE}/awards/<uuid:award_id>", views.AwardDetailView.as_view(), name="cleanup-award"),
    # Teams and volunteers
    path(f"{BASE}/teams", views.TeamListView.as_view(), name="cleanup-teams"),
    path(f"{BASE}/teams/<uuid:team_id>", views.TeamDetailView.as_view(), name="cleanup-team"),
    path(f"{BASE}/teams/<uuid:team_id>/volunteers", views.VolunteerListView.as_view(), name="cleanup-volunteers"),
    path(f"{BASE}/volunteers/<uuid:volunteer_id>", views.VolunteerDetailView.as_view(), name="cleanup-volunteer"),
    path(f"{BASE}/teams/<uuid:team_id>/certificates", views.CertificatesView.as_view(), name="cleanup-certificates"),
    path(f"{BASE}/teams/<uuid:team_id>/certificates.pdf", views.CertificatesPdfView.as_view(), name="cleanup-certificates-pdf"),
    # Events and check-ins
    path(f"{BASE}/teams/<uuid:team_id>/events", views.EventListView.as_view(), name="cleanup-events"),
    path(f"{BASE}/events/<uuid:event_id>", views.EventDetailView.as_view(), name="cleanup-event"),
    path(f"{BASE}/events/<uuid:event_id>/checkins", views.EventCheckInView.as_view(), name="cleanup-event-checkins"),
    path(f"{BASE}/events/<uuid:event_id>/submit", views.EventSubmitView.as_view(), name="cleanup-event-submit"),
    path(f"{BASE}/events/<uuid:event_id>/review", views.EventReviewView.as_view(), name="cleanup-event-review"),
    path(f"{BASE}/checkins/<uuid:checkin_id>", views.CheckInDetailView.as_view(), name="cleanup-checkin"),
    # Evidence and recycling
    path(f"{BASE}/teams/<uuid:team_id>/evidence", views.EvidenceListView.as_view(), name="cleanup-evidence"),
    path(f"{BASE}/evidence/<uuid:evidence_id>", views.EvidenceDetailView.as_view(), name="cleanup-evidence-detail"),
    path(f"{BASE}/evidence/<uuid:evidence_id>/review", views.EvidenceReviewView.as_view(), name="cleanup-evidence-review"),
    path(f"{BASE}/teams/<uuid:team_id>/recycling", views.RecyclingListView.as_view(), name="cleanup-recycling"),
    path(f"{BASE}/recycling/<uuid:entry_id>", views.RecyclingDetailView.as_view(), name="cleanup-recycling-detail"),
    path(f"{BASE}/recycling/<uuid:entry_id>/review", views.RecyclingReviewView.as_view(), name="cleanup-recycling-review"),
    path(f"{BASE}/review-queue", views.ReviewQueueView.as_view(), name="cleanup-review-queue"),
    # Judging, audit and results
    path(f"{BASE}/judges", views.JudgeListView.as_view(), name="cleanup-judges"),
    path(f"{BASE}/judges/<uuid:judge_id>", views.JudgeDetailView.as_view(), name="cleanup-judge"),
    path(f"{BASE}/judging", views.JudgingView.as_view(), name="cleanup-judging"),
    path(f"{BASE}/judging/scores", views.JudgeScoreView.as_view(), name="cleanup-judge-score"),
    path(f"{BASE}/judging/badges", views.JudgeBadgeView.as_view(), name="cleanup-judge-badge"),
    path(f"{BASE}/audit", views.AuditView.as_view(), name="cleanup-audit"),
    path(f"{BASE}/results/finalise", views.ResultsFinalView.as_view(), name="cleanup-results-final"),
    path(f"{BASE}/results/reopen", views.ResultsReopenView.as_view(), name="cleanup-results-reopen"),
]
