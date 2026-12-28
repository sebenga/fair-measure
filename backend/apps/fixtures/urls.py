from django.urls import path

from .awards import FixtureAwardsView, PlayerStatsView
from .matchday import (
    MatchReportView,
    SubstitutionRequestsView,
    SubstitutionRequestView,
    SubstitutionsView,
    SubstitutionView,
    TeamSheetsView,
    TeamSheetView,
)
from .raters import FixtureRatersView, RaterPlayerStatsView, RaterScoresView
from .scrabble import (
    ScrabbleBoardView,
    ScrabbleMovesView,
    ScrabbleMoveView,
    ScrabblePreviewView,
    ScrabbleRacksView,
)
from .team_sheet import ProfileTeamSheetLinkView, ProfileTeamSheetView
from .views import (
    FixtureRefereeView,
    FixtureViewSet,
    KpiPeriodCloseView,
    KpiReportView,
    RefereeAppointmentRespondView,
    RefereeDashboardView,
    ScoreAssistApprovalsView,
    ScoreAssistReviewView,
    ScoreAssistView,
    ScoreEventViewSet,
)
from .watch import WatchClaimView, WatchPairView, WatchStateView, WatchSyncView
from apps.competitions.scrabble.word_play import (
    ScrabbleWordsEndView,
    ScrabbleWordsPlayView,
    ScrabbleWordsPreviewView,
)

fixture_list = FixtureViewSet.as_view({"get": "list", "post": "create"})
fixture_detail = FixtureViewSet.as_view(
    {"get": "retrieve", "patch": "partial_update", "delete": "destroy"}
)
fixture_generate = FixtureViewSet.as_view({"post": "generate"})
fixture_set_status = FixtureViewSet.as_view({"post": "set_status"})
fixture_phase = FixtureViewSet.as_view({"post": "phase"})
fixture_shootout = FixtureViewSet.as_view({"post": "shootout", "delete": "shootout"})
fixture_confirm = FixtureViewSet.as_view({"post": "confirm"})
fixture_dispute = FixtureViewSet.as_view({"post": "dispute"})

event_list = ScoreEventViewSet.as_view({"get": "list", "post": "create"})
event_detail = ScoreEventViewSet.as_view(
    {"get": "retrieve", "patch": "partial_update", "delete": "destroy"}
)
event_bulk = ScoreEventViewSet.as_view({"post": "bulk"})

urlpatterns = [
    path(
        "competitions/<uuid:competition_pk>/fixtures",
        fixture_list,
        name="fixture-list",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/generate",
        fixture_generate,
        name="fixture-generate",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:pk>",
        fixture_detail,
        name="fixture-detail",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:pk>/set-status",
        fixture_set_status,
        name="fixture-set-status",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:pk>/phase",
        fixture_phase,
        name="fixture-phase",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:pk>/shootout",
        fixture_shootout,
        name="fixture-shootout",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:pk>/confirm",
        fixture_confirm,
        name="fixture-confirm",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:pk>/dispute",
        fixture_dispute,
        name="fixture-dispute",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:fixture_pk>/referees",
        FixtureRefereeView.as_view(),
        name="fixture-referees",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:fixture_pk>/awards",
        FixtureAwardsView.as_view(),
        name="fixture-awards",
    ),
    path(
        "competitions/<uuid:competition_pk>/participants/<uuid:participant_pk>/team-sheet",
        ProfileTeamSheetView.as_view(),
        name="profile-team-sheet",
    ),
    path(
        "competitions/<uuid:competition_pk>/participants/<uuid:participant_pk>/team-sheet/fixtures/<uuid:fixture_pk>",
        ProfileTeamSheetLinkView.as_view(),
        name="profile-team-sheet-link",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:fixture_pk>/team-sheets",
        TeamSheetsView.as_view(),
        name="fixture-team-sheets",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:fixture_pk>/team-sheets/<uuid:side_pk>",
        TeamSheetView.as_view(),
        name="fixture-team-sheet",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:fixture_pk>/substitutions",
        SubstitutionsView.as_view(),
        name="fixture-substitutions",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:fixture_pk>/substitutions/<uuid:sub_pk>",
        SubstitutionView.as_view(),
        name="fixture-substitution",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:fixture_pk>/substitution-requests",
        SubstitutionRequestsView.as_view(),
        name="fixture-substitution-requests",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:fixture_pk>/substitution-requests/<uuid:request_pk>",
        SubstitutionRequestView.as_view(),
        name="fixture-substitution-request",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:fixture_pk>/raters",
        FixtureRatersView.as_view(),
        name="fixture-raters",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:fixture_pk>/raters/ratings",
        RaterScoresView.as_view(),
        name="fixture-rater-scores",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:fixture_pk>/raters/stats",
        RaterPlayerStatsView.as_view(),
        name="fixture-rater-stats",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:fixture_pk>/scrabble",
        ScrabbleBoardView.as_view(),
        name="fixture-scrabble",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:fixture_pk>/scrabble/preview",
        ScrabblePreviewView.as_view(),
        name="fixture-scrabble-preview",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:fixture_pk>/scrabble/moves",
        ScrabbleMovesView.as_view(),
        name="fixture-scrabble-moves",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:fixture_pk>/scrabble/moves/<uuid:move_pk>",
        ScrabbleMoveView.as_view(),
        name="fixture-scrabble-move",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:fixture_pk>/scrabble/racks",
        ScrabbleRacksView.as_view(),
        name="fixture-scrabble-racks",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:fixture_pk>/report",
        MatchReportView.as_view(),
        name="fixture-report",
    ),
    path(
        "competitions/<uuid:competition_pk>/player-stats",
        PlayerStatsView.as_view(),
        name="competition-player-stats",
    ),
    path(
        "competitions/<uuid:competition_pk>/score-assist",
        ScoreAssistView.as_view(),
        name="score-assist",
    ),
    path(
        "competitions/<uuid:competition_pk>/score-assist/approvals",
        ScoreAssistApprovalsView.as_view(),
        name="score-assist-approvals",
    ),
    path(
        "competitions/<uuid:competition_pk>/score-assist/<uuid:event_pk>/review",
        ScoreAssistReviewView.as_view(),
        name="score-assist-review",
    ),
    path(
        "competitions/<uuid:competition_pk>/kpi-report",
        KpiReportView.as_view(),
        name="kpi-report",
    ),
    path(
        "competitions/<uuid:competition_pk>/kpi-period/close",
        KpiPeriodCloseView.as_view(),
        name="kpi-period-close",
    ),
    path(
        "competitions/<uuid:competition_pk>/scrabble-words/preview",
        ScrabbleWordsPreviewView.as_view(),
        name="scrabble-words-preview",
    ),
    path(
        "competitions/<uuid:competition_pk>/scrabble-words/end",
        ScrabbleWordsEndView.as_view(),
        name="scrabble-words-end",
    ),
    path(
        "competitions/<uuid:competition_pk>/scrabble-words",
        ScrabbleWordsPlayView.as_view(),
        name="scrabble-words-play",
    ),
    path("fixtures/<uuid:fixture_pk>/events", event_list, name="score-event-list"),
    path("fixtures/<uuid:fixture_pk>/events/bulk", event_bulk, name="score-event-bulk"),
    path(
        "fixtures/<uuid:fixture_pk>/events/<uuid:pk>",
        event_detail,
        name="score-event-detail",
    ),
    path("referees/me", RefereeDashboardView.as_view(), name="referee-dashboard"),
    path(
        "referees/appointments/<uuid:appointment_pk>/respond",
        RefereeAppointmentRespondView.as_view(),
        name="referee-appointment-respond",
    ),
    path(
        "competitions/<uuid:competition_pk>/fixtures/<uuid:fixture_pk>/watch/pair",
        WatchPairView.as_view(),
        name="watch-pair",
    ),
    path("fixtures/<uuid:fixture_pk>/watch/claim", WatchClaimView.as_view(), name="watch-claim"),
    path("fixtures/<uuid:fixture_pk>/watch/sync", WatchSyncView.as_view(), name="watch-sync"),
    path("fixtures/<uuid:fixture_pk>/watch/state", WatchStateView.as_view(), name="watch-state"),
]
