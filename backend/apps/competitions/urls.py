from django.urls import path
from rest_framework_nested import routers

from .voting import (
    VoteCastView,
    VotingRoundCloseView,
    VotingRoundDetailView,
    VotingRoundListCreateView,
)
from .invite_link_views import (
    InviteLinkJoinView,
    InviteLinkPreviewView,
    InviteLinkQrView,
    InviteLinkRequestView,
)
from .contest_views import ContestResultsView, EntryViewSet, ScoringStageViewSet
from .share_code import CompetitionShareCodeView
from .views import (
    CompetitionInviteCancelView,
    CompetitionInviteListView,
    CompetitionSponsorViewSet,
    CompetitionViewSet,
    PartnershipMessageViewSet,
    InviteAcceptView,
    InviteDeclineView,
    MembershipViewSet,
    MyInviteListView,
    MyPendingTeamPickListView,
    MyTeamPickListView,
    ParticipantViewSet,
    PlayerLeagueProfileView,
    PointsPolicyView,
    RosterMemberViewSet,
    RuleViewSet,
    ScoringCategoryViewSet,
    StageViewSet,
    TeamPickAcceptView,
    TeamPickDeclineView,
    TeamPickListCreateView,
    TeamManualPlayerCreateView,
    TeamDraftView,
    SampleLeagueView,
    TryDemoView,
)

# Trailing slashes are off everywhere so router-generated and hand-written
# routes share one convention and clients never hit a 301.
router = routers.SimpleRouter(trailing_slash=False)
router.register("competitions", CompetitionViewSet, basename="competition")

competition_router = routers.NestedSimpleRouter(
    router, "competitions", lookup="competition", trailing_slash=False
)
competition_router.register(
    "scoring-categories", ScoringCategoryViewSet, basename="scoring-category"
)
competition_router.register("rules", RuleViewSet, basename="rule")
competition_router.register("sponsors", CompetitionSponsorViewSet, basename="sponsor")
competition_router.register(
    "partnership-messages",
    PartnershipMessageViewSet,
    basename="partnership-message",
)
competition_router.register("stages", StageViewSet, basename="stage")
competition_router.register(
    "scoring-stages", ScoringStageViewSet, basename="scoring-stage"
)
competition_router.register("entries", EntryViewSet, basename="entry")
competition_router.register("participants", ParticipantViewSet, basename="participant")
competition_router.register("members", MembershipViewSet, basename="membership")

participant_router = routers.NestedSimpleRouter(
    competition_router, "participants", lookup="participant", trailing_slash=False
)
participant_router.register("roster", RosterMemberViewSet, basename="roster-member")

urlpatterns = [
    path("demos/sample", SampleLeagueView.as_view(), name="sample-league"),
    path("demos/try", TryDemoView.as_view(), name="try-demo"),
    path("me/invites", MyInviteListView.as_view(), name="my-invites"),
    path(
        "invites/open/qr.svg",
        InviteLinkQrView.as_view(),
        name="invite-link-qr",
    ),
    path(
        "invites/open/<str:token>",
        InviteLinkPreviewView.as_view(),
        name="invite-link-preview",
    ),
    path(
        "invites/open/<str:token>/join",
        InviteLinkJoinView.as_view(),
        name="invite-link-join",
    ),
    path(
        "invites/open/<str:token>/request",
        InviteLinkRequestView.as_view(),
        name="invite-link-request",
    ),
    path("invites/<uuid:invite_pk>/accept", InviteAcceptView.as_view(), name="invite-accept"),
    path("invites/<uuid:invite_pk>/decline", InviteDeclineView.as_view(), name="invite-decline"),
    path(
        "competitions/<uuid:competition_pk>/invites",
        CompetitionInviteListView.as_view(),
        name="competition-invites",
    ),
    path(
        "competitions/<uuid:competition_pk>/invites/<uuid:invite_pk>",
        CompetitionInviteCancelView.as_view(),
        name="competition-invite-cancel",
    ),
    path(
        "me/team-picks",
        MyPendingTeamPickListView.as_view(),
        name="my-pending-team-picks",
    ),
    path(
        "competitions/<uuid:competition_pk>/points-policy",
        PointsPolicyView.as_view(),
        name="points-policy",
    ),
    path(
        "competitions/<uuid:competition_pk>/share-code.png",
        CompetitionShareCodeView.as_view(),
        name="competition-share-code",
    ),
    path(
        "competitions/<uuid:competition_pk>/players/<uuid:user_pk>",
        PlayerLeagueProfileView.as_view(),
        name="player-league-profile",
    ),
    path(
        "competitions/<uuid:competition_pk>/draft",
        TeamDraftView.as_view(),
        name="team-draft",
    ),
    path(
        "competitions/<uuid:competition_pk>/picks",
        MyTeamPickListView.as_view(),
        name="my-team-picks",
    ),
    path(
        "competitions/<uuid:competition_pk>/picks/<uuid:pick_pk>/accept",
        TeamPickAcceptView.as_view(),
        name="team-pick-accept",
    ),
    path(
        "competitions/<uuid:competition_pk>/picks/<uuid:pick_pk>/decline",
        TeamPickDeclineView.as_view(),
        name="team-pick-decline",
    ),
    path(
        "competitions/<uuid:competition_pk>/participants/<uuid:participant_pk>/picks",
        TeamPickListCreateView.as_view(),
        name="team-picks",
    ),
    path(
        "competitions/<uuid:competition_pk>/participants/<uuid:participant_pk>/manual-players",
        TeamManualPlayerCreateView.as_view(),
        name="team-manual-players",
    ),
    path(
        "competitions/<uuid:competition_pk>/contest-results",
        ContestResultsView.as_view(),
        name="contest-results",
    ),
    path(
        "competitions/<uuid:competition_pk>/voting-rounds",
        VotingRoundListCreateView.as_view(),
        name="voting-rounds",
    ),
    path(
        "competitions/<uuid:competition_pk>/voting-rounds/<uuid:round_pk>",
        VotingRoundDetailView.as_view(),
        name="voting-round-detail",
    ),
    path(
        "competitions/<uuid:competition_pk>/voting-rounds/<uuid:round_pk>/vote",
        VoteCastView.as_view(),
        name="voting-round-vote",
    ),
    path(
        "competitions/<uuid:competition_pk>/voting-rounds/<uuid:round_pk>/close",
        VotingRoundCloseView.as_view(),
        name="voting-round-close",
    ),
    *router.urls,
    *competition_router.urls,
    *participant_router.urls,
]
