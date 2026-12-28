from __future__ import annotations

from django.contrib.auth import get_user_model
from django.db import transaction
from decimal import Decimal

from django.db.models import Count, OuterRef, Prefetch, Q, QuerySet, Subquery
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import generics, status, viewsets
from rest_framework.views import APIView
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated, IsAuthenticatedOrReadOnly
from rest_framework.request import Request
from rest_framework.response import Response

from apps.core.throttles import TryDemoRateThrottle

from apps.core.bus import Queues, competition_room, enqueue_job, publish_event
from apps.fixtures.models import Fixture, PlayerMatchRating, ScoreEvent
from apps.core.permissions import (
    IsCompetitionAdminOrReadOnly,
    Role,
    has_at_least,
)

from .invites import (
    accept_invite,
    cancel_invite,
    decline_invite,
    own_pending_invite,
    pending_invites_for,
    send_invite,
)
from .models import (
    Competition,
    CompetitionInvite,
    CompetitionSponsor,
    Membership,
    Participant,
    PartnershipMessage,
    PointsPolicy,
    RosterMember,
    Rule,
    ScoringCategory,
    Stage,
    TeamAdmin,
    TeamPick,
)
from .presets import PRESETS, SCORING_LOCKED_MESSAGE, apply_preset, public_preset, scoring_is_locked
from .serializers import (
    squad_size_for,
    ApplyPresetSerializer,
    CompetitionDetailSerializer,
    CompetitionListSerializer,
    CompetitionSponsorSerializer,
    CompetitionInviteSerializer,
    CompetitionWriteSerializer,
    PartnershipMessageSerializer,
    MembershipSerializer,
    ParticipantBulkSerializer,
    ParticipantSerializer,
    TeamPickSerializer,
    accept_team_pick,
    create_manual_team_player,
    decline_team_pick,
    draft_payload,
    next_draft_team,
    offer_team_pick,
    retract_draft_pick,
    team_entry_is_open,
    team_entry_mode,
    user_is_team_admin,
    PointsPolicySerializer,
    RosterMemberSerializer,
    RuleSerializer,
    ScoringCategorySerializer,
    StageSerializer,
    TransferOwnershipSerializer,
    NextSeasonSerializer,
)

User = get_user_model()


def released_competitions() -> Q:
    """Public competitions the platform admin has not held back."""

    from apps.releases.services import hidden_sports

    released = Q(is_private=False, platform_hidden=False)
    family_boards = Competition.objects.filter(
        Q(settings_json__preset="kids") | Q(settings_json__has_key="kids") | Q(sport__iexact="kids")
    ).values("pk")
    released &= ~Q(pk__in=family_boards)
    hidden = hidden_sports()
    if hidden:
        # A subquery on the primary key: negating the JSON lookup directly
        # would also drop competitions that never recorded a preset.
        held_back = Competition.objects.filter(settings_json__preset__in=hidden).values("pk")
        released &= ~Q(pk__in=held_back)
    return released


def member_of(user) -> Q:
    """Competitions the user owns or is a member of.

    A subquery rather than a join: joining memberships multiplies rows (a demo
    league has hundreds of members), and de-duplicating those wide rows filled
    the Postgres disk with temporary sort files.
    """

    joined = Membership.objects.filter(user=user).values("competition_id")
    return Q(owner=user) | Q(pk__in=joined)


def invited_to(user) -> Q:
    """Private competitions with a pending invite for this person (accept via notification)."""

    waiting = CompetitionInvite.objects.filter(
        user=user, status=CompetitionInvite.Status.PENDING
    ).values("competition_id")
    return Q(pk__in=waiting)


def visible_competitions(user) -> QuerySet[Competition]:
    """Public competitions, plus ones you belong to or have been invited to.

    Platform admins see every alive competition, including private and hidden ones.
    """

    queryset = Competition.objects.select_related("owner").alive()
    if not user or not user.is_authenticated:
        return queryset.filter(released_competitions())
    from apps.releases.services import is_platform_admin

    if is_platform_admin(user):
        return queryset
    return queryset.filter(released_competitions() | member_of(user) | invited_to(user))


@extend_schema_view(
    list=extend_schema(
        tags=["Competitions"],
        summary="List competitions you can see",
        parameters=[
            OpenApiParameter(
                "sport", str, description="Filter by type, e.g. rugby, KPIs, cleaning."
            ),
            OpenApiParameter("status", str, description="draft | active | completed | archived"),
            OpenApiParameter(
                "show_on_landing",
                bool,
                description="Only competitions featured on the marketing landing page.",
            ),
            OpenApiParameter("mine", bool, description="Only competitions you are a member of."),
            OpenApiParameter(
                "deleted",
                bool,
                description="Only competitions you own that you have deleted, so you can restore them.",
            ),
            OpenApiParameter("search", str, description="Search name, description and sport."),
        ],
    ),
    retrieve=extend_schema(tags=["Competitions"], summary="Get one competition in full"),
    create=extend_schema(tags=["Competitions"], summary="Create a competition"),
    partial_update=extend_schema(tags=["Competitions"], summary="Update a competition"),
    update=extend_schema(tags=["Competitions"], summary="Replace a competition"),
    destroy=extend_schema(tags=["Competitions"], summary="Delete a competition"),
)
class CompetitionViewSet(viewsets.ModelViewSet):
    queryset = Competition.objects.none()
    permission_classes = [IsAuthenticatedOrReadOnly, IsCompetitionAdminOrReadOnly]
    lookup_field = "pk"
    filterset_fields = ["sport", "status", "format", "is_private", "show_on_landing"]
    search_fields = ["name", "description", "sport"]
    ordering_fields = ["created_at", "name", "starts_on"]
    # An explicit default keeps pagination stable across pages.
    ordering = ["-created_at"]

    def get_queryset(self) -> QuerySet[Competition]:
        from .demo import purge_expired_demos

        purge_expired_demos()
        entrants = (
            Participant.objects.filter(competition=OuterRef("pk"))
            .order_by()
            .values("competition")
            .annotate(total=Count("pk"))
            .values("total")
        )
        def counted(queryset: QuerySet[Competition]) -> QuerySet[Competition]:
            return queryset.annotate(participant_count=Coalesce(Subquery(entrants), 0))
        user = self.request.user
        if self.action in {"restore", "purge"}:
            if not user or not user.is_authenticated:
                return Competition.objects.none()
            return counted(Competition.objects.filter(owner=user, deleted_at__isnull=False))
        if self.action == "list" and self.request.query_params.get("deleted", "").lower() in {
            "1",
            "true",
            "yes",
        }:
            if not user or not user.is_authenticated:
                return Competition.objects.none()
            return counted(
                Competition.objects.filter(owner=user, deleted_at__isnull=False)
            ).order_by("-deleted_at")
        queryset = counted(visible_competitions(user))
        if self.request.query_params.get("mine") in {"1", "true", "yes"}:
            # Anonymous callers hit Discover with mine=true; never pass AnonymousUser
            # into a UUID FK filter (that raises and surfaces as Search unavailable).
            if not self.request.user or not self.request.user.is_authenticated:
                queryset = queryset.none()
            else:
                queryset = queryset.filter(member_of(self.request.user))
        if self.action == "list":
            # Discover cards deep-link into live games; prefetch once per page.
            queryset = queryset.prefetch_related(
                Prefetch(
                    "fixtures",
                    queryset=Fixture.objects.filter(status=Fixture.Status.LIVE)
                    .prefetch_related("sides__participant")
                    .order_by("started_at", "scheduled_at", "created_at"),
                    to_attr="_live_fixtures",
                )
            )
        if self.action == "retrieve":
            # Each roster row names its account and each entrant lists its stages: fetch
            # those alongside, or a 16-team league costs one query per player.
            queryset = queryset.prefetch_related(
                Prefetch(
                    "sponsors",
                    queryset=CompetitionSponsor.objects.select_related("contact_user"),
                ),
                "scoring_categories",
                "rules",
                "stages",
                Prefetch("participants__roster", RosterMember.objects.select_related("user")),
                Prefetch("participants__picks", TeamPick.objects.select_related("user")),
                "participants__stages",
            ).select_related("points_policy")
        return queryset

    def get_serializer_class(self):
        if self.action in {"create", "update", "partial_update"}:
            return CompetitionWriteSerializer
        if self.action == "retrieve":
            return CompetitionDetailSerializer
        return CompetitionListSerializer

    def create(self, request: Request, *args, **kwargs) -> Response:
        # Write serializer is slim (no my_role). Clients keep using the detail shape.
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        detail = CompetitionDetailSerializer(
            serializer.instance, context=self.get_serializer_context()
        )
        headers = self.get_success_headers(detail.data)
        return Response(detail.data, status=status.HTTP_201_CREATED, headers=headers)

    def update(self, request: Request, *args, **kwargs) -> Response:
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)
        detail = CompetitionDetailSerializer(
            serializer.instance, context=self.get_serializer_context()
        )
        return Response(detail.data)

    def perform_destroy(self, instance: Competition) -> None:
        if instance.owner_id != self.request.user.id:
            raise PermissionDenied("Only the owner can delete a competition.")
        from apps.releases.services import can_clear_leagues

        # Platform wipe accounts (LEAGUE_RESET_EMAILS) hard-delete for testing.
        # Everyone else soft-deletes so the league can be restored.
        if can_clear_leagues(self.request.user):
            from .reset import purge_competition

            purge_competition(instance, by=self.request.user)
            return
        instance.soft_delete()

    @extend_schema(
        tags=["Competitions"],
        summary="Restore a competition you deleted",
        responses={200: CompetitionListSerializer},
    )
    @action(detail=True, methods=["post"])
    def restore(self, request: Request, pk: str | None = None) -> Response:
        competition = self.get_object()
        competition.restore()
        return Response(
            CompetitionListSerializer(competition, context=self.get_serializer_context()).data
        )

    @extend_schema(
        tags=["Competitions"],
        summary="Permanently delete a soft-deleted competition you own",
        responses={204: None},
    )
    @action(detail=True, methods=["post"], url_path="purge")
    def purge(self, request: Request, pk: str | None = None) -> Response:
        """Owner-only hard delete for competitions already in the Deleted list."""

        competition = self.get_object()
        if competition.owner_id != request.user.id:
            raise PermissionDenied("Only the owner can permanently delete a competition.")
        if not competition.is_deleted:
            raise ValidationError(
                {"detail": "Hide the competition first, then delete it permanently from Deleted."}
            )
        from .reset import purge_competition

        purge_competition(competition, by=request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(
        tags=["Competitions"],
        summary="List starting points for a competition",
        responses={200: dict},
    )
    @action(detail=False, methods=["get"], permission_classes=[])
    def presets(self, request: Request) -> Response:
        from apps.releases.services import preset_usage_counts, sport_is_live

        counts = preset_usage_counts()
        rows = []
        from .presets import HIDDEN_PRESETS

        for key, preset in PRESETS.items():
            if key in HIDDEN_PRESETS:
                continue
            if not sport_is_live(key):
                continue
            row = public_preset(key, preset)
            row["competitions"] = counts.get(key, 0)
            rows.append(row)
        rows.sort(key=lambda item: (-item["competitions"], item["label"].casefold()))
        return Response(rows)

    @extend_schema(
        tags=["Competitions"],
        summary="Apply a starting-point preset to an existing competition",
        request=ApplyPresetSerializer,
        responses={200: CompetitionDetailSerializer},
    )
    @action(detail=True, methods=["post"], url_path="apply-preset")
    def apply_preset(self, request: Request, pk: str | None = None) -> Response:
        competition = self.get_object()
        serializer = ApplyPresetSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        if scoring_is_locked(competition):
            raise PermissionDenied(SCORING_LOCKED_MESSAGE)

        with transaction.atomic():
            if serializer.validated_data["replace_existing"]:
                competition.scoring_categories.all().delete()
                competition.rules.all().delete()
            apply_preset(competition, serializer.validated_data["preset"])

        competition.refresh_from_db()
        return Response(
            CompetitionDetailSerializer(competition, context=self.get_serializer_context()).data
        )

    @extend_schema(
        tags=["Competitions"],
        summary="Advance knockout winners into the next round",
        responses={201: dict},
    )
    @action(detail=True, methods=["post"], url_path="advance")
    def advance(self, request: Request, pk: str | None = None) -> Response:
        from apps.fixtures.models import Fixture, FixtureSide

        from .engine import pair_advancers, round_winners

        competition = self.get_object()
        if not has_at_least(competition, request.user, Role.ADMIN):
            raise PermissionDenied("Only competition admins can advance a bracket.")
        if competition.format not in {"knockout", "league_knockout"}:
            raise ValidationError("Only knockout competitions have a bracket to advance.")

        from .cups import active_cup_stage, running_cup_stage

        cup_stage = None
        if competition.format == "league_knockout":
            cup_stage = running_cup_stage(competition) or active_cup_stage(competition)
        cup_fixtures = Fixture.objects.filter(competition=competition)
        if cup_stage is not None:
            cup_fixtures = cup_fixtures.filter(stage=cup_stage)

        # Ties scheduled ahead wait without sides; the round to advance from is the
        # last one whose ties all have their teams.
        rounds: dict[int, bool] = {}
        for number, sided in (
            cup_fixtures.exclude(round_number__isnull=True)
            .annotate(side_count=Count("sides"))
            .values_list("round_number", "side_count")
        ):
            rounds[number] = rounds.get(number, True) and sided > 0
        filled = [number for number, ready in rounds.items() if ready]
        latest = max(filled) if filled else None
        if latest is None:
            raise ValidationError("There is no round to advance.")
        current = list(
            cup_fixtures.filter(round_number=latest).order_by("created_at")
        )
        winners = round_winners(current)
        if not winners:
            raise ValidationError("Every match in this round needs a winner first.")
        if len(winners) < 2:
            return Response({"advanced": False, "detail": "The bracket is complete."})

        pairs, bye = pair_advancers(winners)
        waiting = list(cup_fixtures.filter(round_number=latest + 1).order_by("created_at"))
        if waiting and len(waiting) >= len(pairs):
            filled_ids = []
            with transaction.atomic():
                for fixture, (home_id, away_id) in zip(waiting, pairs):
                    if fixture.sides.exists():
                        continue
                    FixtureSide.objects.create(
                        fixture=fixture, participant_id=home_id, position=0, is_home=True
                    )
                    FixtureSide.objects.create(
                        fixture=fixture, participant_id=away_id, position=1, is_home=False
                    )
                    filled_ids.append(str(fixture.id))
            return Response(
                {"advanced": True, "round_number": latest + 1, "fixtures": filled_ids},
                status=status.HTTP_201_CREATED,
            )

        reserved = list((competition.settings_json or {}).get("cup_slot_datetimes") or [])
        raw_kickoff = reserved.pop(0) if reserved else None
        next_kickoff = parse_datetime(raw_kickoff) if isinstance(raw_kickoff, str) else raw_kickoff
        created = []
        with transaction.atomic():
            for home_id, away_id in pairs:
                fixture = Fixture.objects.create(
                    competition=competition,
                    stage=cup_stage,
                    round_number=(latest or 0) + 1,
                    label=f"{(cup_stage.name if cup_stage else 'Cup')} round {(latest or 0) + 1}",
                    scheduled_at=next_kickoff,
                    status=Fixture.Status.SCHEDULED,
                )
                FixtureSide.objects.create(
                    fixture=fixture, participant_id=home_id, position=0, is_home=True
                )
                FixtureSide.objects.create(
                    fixture=fixture, participant_id=away_id, position=1, is_home=False
                )
                created.append(str(fixture.id))
            if reserved or next_kickoff is not None:
                settings = dict(competition.settings_json or {})
                settings["cup_slot_datetimes"] = reserved
                competition.settings_json = settings
                competition.save(update_fields=["settings_json", "updated_at"])
            if bye is not None and pairs:
                # A bye waits in the following round against the next winner.
                fixture = Fixture.objects.create(
                    competition=competition,
                    stage=cup_stage,
                    round_number=(latest or 0) + 1,
                    label="Bye",
                    status=Fixture.Status.COMPLETED,
                )
                side = FixtureSide.objects.create(
                    fixture=fixture, participant_id=bye, position=0, is_home=True
                )
                side.outcome = FixtureSide.Outcome.WIN
                side.save(update_fields=["outcome", "updated_at"])
                created.append(str(fixture.id))

        return Response(
            {"advanced": True, "round_number": (latest or 0) + 1, "fixtures": created},
            status=status.HTTP_201_CREATED,
        )

    @extend_schema(
        tags=["Competitions"],
        summary="Start the next named cup after the current one finishes",
        request={"application/json": {"type": "object", "properties": {"name": {"type": "string"}, "stage": {"type": "string"}}}},
        responses={201: dict},
    )
    @action(detail=True, methods=["post"], url_path="start-cup")
    def start_cup(self, request: Request, pk: str | None = None) -> Response:
        from apps.fixtures.models import Fixture
        from apps.fixtures.serializers import FixtureListSerializer
        from apps.fixtures.services import start_named_cup

        from .cups import ensure_league_and_cup_stages

        competition = self.get_object()
        if not has_at_least(competition, request.user, Role.ADMIN):
            raise PermissionDenied("Only competition admins can start a cup.")
        if competition.format not in {"league_knockout", "league"}:
            raise ValidationError("Named cups belong on a league.")

        _, cups = ensure_league_and_cup_stages(competition)
        raw_stage = request.data.get("stage")
        raw_name = str(request.data.get("name") or "").strip()
        stage = None
        if raw_stage:
            stage = next((item for item in cups if str(item.id) == str(raw_stage)), None)
        elif raw_name:
            stage = next((item for item in cups if item.name.casefold() == raw_name.casefold()), None)
        else:
            stage = next((item for item in cups if not item.fixtures.exists()), None)
        if stage is None:
            raise ValidationError({"name": "Choose a cup that has not started yet."})

        participants = list(competition.participants.filter(is_active=True).order_by("seed", "name"))
        try:
            created = start_named_cup(competition, stage, participants)
        except ValueError as exc:
            raise ValidationError(str(exc)) from exc

        queryset = (
            Fixture.objects.filter(id__in=[fixture.id for fixture in created])
            .prefetch_related("sides__participant")
            .order_by("scheduled_at", "round_number")
        )
        return Response(
            {
                "stage": {"id": str(stage.id), "name": stage.name},
                "fixtures": FixtureListSerializer(queryset, many=True).data,
            },
            status=status.HTTP_201_CREATED,
        )

    @extend_schema(
        tags=["Competitions"],
        summary="Keep a one-hour demo instead of letting it delete",
        request=None,
        responses={200: dict},
    )
    @action(detail=True, methods=["post"], url_path="keep-demo")
    def keep_demo(self, request: Request, pk: str | None = None) -> Response:
        from .demo import keep_try_demo

        competition = self.get_object()
        if not has_at_least(competition, request.user, Role.ADMIN):
            raise PermissionDenied("Only competition admins can keep this demo.")
        payload = keep_try_demo(competition, request.user)
        self.action = "retrieve"
        competition = self.get_queryset().get(pk=competition.pk)
        publish_event(
            "competition.updated",
            {"competition_id": str(competition.id)},
            [competition_room(competition.id)],
        )
        return Response(
            {
                **payload,
                "competition": CompetitionDetailSerializer(
                    competition, context=self.get_serializer_context()
                ).data,
            },
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        tags=["Competitions"],
        summary="Fill a one-hour demo competition, or delete it",
        request=None,
        responses={200: dict, 201: dict},
    )
    @action(detail=True, methods=["post", "delete"], url_path="demo-league")
    def demo_league(self, request: Request, pk: str | None = None) -> Response:
        from .demo import clear_demo_league, generate_demo_league

        competition = self.get_object()
        if not has_at_least(competition, request.user, Role.ADMIN):
            raise PermissionDenied("Only competition admins can change the demo league.")
        if request.method == "DELETE":
            payload = clear_demo_league(competition)
            self.action = "retrieve"
            competition = self.get_queryset().get(pk=competition.pk)
            publish_event(
                "competition.updated",
                {"competition_id": str(competition.id)},
                [competition_room(competition.id)],
            )
            return Response(
                {
                    **payload,
                    "competition": CompetitionDetailSerializer(
                        competition, context=self.get_serializer_context()
                    ).data,
                },
                status=status.HTTP_200_OK,
            )
        payload = generate_demo_league(
            competition, request.user, finished=request.data.get("season") == "finished"
        )
        # Re-read through the detail queryset so the response is built from prefetched
        # rosters rather than one query per player.
        self.action = "retrieve"
        competition = self.get_queryset().get(pk=competition.pk)
        publish_event(
            "fixtures.generated",
            {"competition_id": str(competition.id), "count": payload["fixtures"]},
            [competition_room(competition.id)],
        )
        publish_event(
            "competition.updated",
            {"competition_id": str(competition.id)},
            [competition_room(competition.id)],
        )
        return Response(
            {
                **payload,
                "competition": CompetitionDetailSerializer(
                    competition, context=self.get_serializer_context()
                ).data,
            },
            status=status.HTTP_201_CREATED,
        )

    @extend_schema(
        tags=["Competitions"],
        summary="Transfer ownership to another member",
        request=TransferOwnershipSerializer,
        responses={200: CompetitionDetailSerializer},
    )
    @action(detail=True, methods=["post"], url_path="transfer-ownership")
    def transfer_ownership(self, request: Request, pk: str | None = None) -> Response:
        competition = self.get_object()
        if competition.owner_id != request.user.id:
            raise PermissionDenied("Only the current owner can transfer ownership.")

        serializer = TransferOwnershipSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        new_owner = get_object_or_404(User, pk=serializer.validated_data["user_id"])

        with transaction.atomic():
            previous_owner_id = competition.owner_id
            competition.owner = new_owner
            competition.save(update_fields=["owner"])
            Membership.objects.update_or_create(
                competition=competition, user=new_owner, defaults={"role": Role.OWNER}
            )
            Membership.objects.filter(
                competition=competition, user_id=previous_owner_id
            ).update(role=Role.ADMIN)

        publish_event(
            "competition.updated",
            {"competition_id": str(competition.id), "owner_id": str(new_owner.id)},
            [competition_room(competition.id)],
        )
        return Response(
            CompetitionDetailSerializer(competition, context=self.get_serializer_context()).data
        )

    @extend_schema(
        tags=["Competitions"],
        summary="Join a public competition",
        request=None,
        responses={201: MembershipSerializer},
    )
    @action(detail=True, methods=["post"], permission_classes=[IsAuthenticated])
    def join(self, request: Request, pk: str | None = None) -> Response:
        competition = get_object_or_404(visible_competitions(request.user), pk=pk)
        if competition.is_private:
            raise PermissionDenied("This competition is invite only.")

        membership, created = Membership.objects.get_or_create(
            competition=competition, user=request.user, defaults={"role": Role.MEMBER}
        )
        return Response(
            MembershipSerializer(membership).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )

    @extend_schema(
        tags=["Competitions"],
        summary="Follow or unfollow a public competition for feed updates",
        description=(
            "Following joins you as a viewer so Discover and the competition feed show its updates. "
            "Unfollow only removes a viewer follow — stronger roles are left alone."
        ),
        request=None,
        responses={200: MembershipSerializer, 201: MembershipSerializer, 204: None},
    )
    @action(detail=True, methods=["post", "delete"], permission_classes=[IsAuthenticated])
    def follow(self, request: Request, pk: str | None = None) -> Response:
        competition = get_object_or_404(visible_competitions(request.user), pk=pk)
        if competition.is_private:
            raise PermissionDenied("Private competitions are invite only.")

        if request.method == "DELETE":
            Membership.objects.filter(
                competition=competition, user=request.user, role=Role.VIEWER
            ).delete()
            return Response(status=status.HTTP_204_NO_CONTENT)

        membership, created = Membership.objects.get_or_create(
            competition=competition, user=request.user, defaults={"role": Role.VIEWER}
        )
        return Response(
            MembershipSerializer(membership).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )

    @extend_schema(
        tags=["Competitions"],
        summary="Schedule the next season or a knockout after the current one finishes",
        request=NextSeasonSerializer,
        responses={201: dict},
    )
    @action(detail=True, methods=["post"], url_path="next-season")
    def next_season(self, request: Request, pk: str | None = None) -> Response:
        competition = self.get_object()
        if not has_at_least(competition, request.user, Role.ADMIN):
            raise PermissionDenied("Only competition admins can schedule the next season.")

        serializer = NextSeasonSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        from .season import schedule_next

        was_open = competition.status == Competition.Status.ACTIVE
        stage, created = schedule_next(
            competition,
            kind=data["kind"],
            starts_on=data["starts_on"],
            kickoff=data["kickoff"],
            weekdays=data.get("weekdays"),
            minutes_between_fixtures=data["minutes_between_fixtures"],
            double_round=data["double_round"],
            location=data.get("location", ""),
            advance=data.get("advance"),
        )
        competition.refresh_from_db()
        from apps.core.funnel import record_fixtures, record_opened

        record_fixtures(competition, actor=request.user)
        if not was_open:
            record_opened(competition, actor=request.user)
        publish_event(
            "fixtures.generated",
            {"competition_id": str(competition.id), "count": len(created), "stage_id": str(stage.id)},
            [competition_room(competition.id)],
        )
        publish_event(
            "competition.updated",
            {"competition_id": str(competition.id)},
            [competition_room(competition.id)],
        )
        enqueue_job(
            Queues.NOTIFICATIONS,
            "fixtures-published",
            {"competition_id": str(competition.id), "count": len(created)},
        )
        from apps.fixtures.serializers import FixtureListSerializer

        queryset = (
            Fixture.objects.filter(id__in=[item.id for item in created])
            .prefetch_related("sides__participant")
            .order_by("scheduled_at", "round_number")
        )
        return Response(
            {
                "stage": StageSerializer(stage).data,
                "fixtures": FixtureListSerializer(queryset, many=True).data,
                "competition": CompetitionDetailSerializer(
                    competition, context=self.get_serializer_context()
                ).data,
            },
            status=status.HTTP_201_CREATED,
        )

    @extend_schema(tags=["Competitions"], summary="Leave a competition", request=None)
    @action(detail=True, methods=["post"], permission_classes=[IsAuthenticated])
    def leave(self, request: Request, pk: str | None = None) -> Response:
        competition = get_object_or_404(visible_competitions(request.user), pk=pk)
        if competition.owner_id == request.user.id:
            raise ValidationError("Transfer ownership before leaving your own competition.")
        Membership.objects.filter(competition=competition, user=request.user).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class CompetitionScopedViewSet(viewsets.ModelViewSet):
    """Base for everything nested under /competitions/{competition_pk}/."""

    permission_classes = [IsAuthenticatedOrReadOnly, IsCompetitionAdminOrReadOnly]
    minimum_write_role = Role.ADMIN

    def get_competition(self) -> Competition:
        if not hasattr(self, "_competition"):
            self._competition = get_object_or_404(
                visible_competitions(self.request.user),
                pk=self.kwargs["competition_pk"],
            )
        return self._competition

    def get_serializer_context(self) -> dict:
        return {**super().get_serializer_context(), "competition": self.get_competition()}

    def get_queryset(self):
        return self.queryset.filter(competition=self.get_competition())

    def _assert_can_write(self) -> None:
        if not has_at_least(self.get_competition(), self.request.user, self.minimum_write_role):
            raise PermissionDenied(
                f"You need {self.minimum_write_role} access to change this competition."
            )

    def perform_create(self, serializer) -> None:
        self._assert_can_write()
        serializer.save(competition=self.get_competition())
        self._announce("created", serializer.instance)

    def perform_update(self, serializer) -> None:
        self._assert_can_write()
        serializer.save()
        self._announce("updated", serializer.instance)

    def perform_destroy(self, instance) -> None:
        self._assert_can_write()
        instance.delete()

    def _announce(self, verb: str, instance) -> None:
        competition = self.get_competition()
        publish_event(
            f"{self.basename}.{verb}",
            {"competition_id": str(competition.id), "id": str(instance.id)},
            [competition_room(competition.id)],
        )


@extend_schema_view(
    list=extend_schema(tags=["Scoring"], summary="List a competition's scoring categories"),
    create=extend_schema(tags=["Scoring"], summary="Add a scoring category"),
    partial_update=extend_schema(tags=["Scoring"], summary="Update a scoring category"),
    destroy=extend_schema(tags=["Scoring"], summary="Delete a scoring category"),
)
class ScoringCategoryViewSet(CompetitionScopedViewSet):
    queryset = ScoringCategory.objects.all()
    serializer_class = ScoringCategorySerializer
    basename = "scoring_category"

    def _assert_scoring_editable(self) -> None:
        if scoring_is_locked(self.get_competition()):
            raise PermissionDenied(SCORING_LOCKED_MESSAGE)

    def _assert_kids_points(self, serializer) -> None:
        from apps.kids.services import is_kids_competition

        if not is_kids_competition(self.get_competition()):
            return
        data = serializer.validated_data
        points = data.get("points")
        if data.get("is_deduction") or (points is not None and points < 0):
            raise ValidationError({"points": "Family measures only add points."})

    def perform_create(self, serializer) -> None:
        self._assert_scoring_editable()
        self._assert_kids_points(serializer)
        super().perform_create(serializer)
        self._sync_kids_measure_meta(serializer.instance)

    def perform_update(self, serializer) -> None:
        self._assert_scoring_editable()
        self._assert_kids_points(serializer)
        super().perform_update(serializer)
        self._sync_kids_measure_meta(serializer.instance)

    def _sync_kids_measure_meta(self, category: ScoringCategory) -> None:
        """Keep Kids MeasureMeta.measure_category aligned with measure_group."""
        competition = category.competition
        settings = competition.settings_json or {}
        if settings.get("preset") != "kids" and not settings.get("kids"):
            return
        from apps.kids.services import ensure_measure_meta

        group = (category.measure_group or "").strip()
        meta = ensure_measure_meta(category, measure_category=group)
        meta.measure_category = group
        meta.parent_edited = True
        meta.save(update_fields=["measure_category", "parent_edited", "updated_at"])
        from apps.kids.services import refresh_goals

        refresh_goals(competition)

    def perform_destroy(self, instance: ScoringCategory) -> None:
        self._assert_can_write()
        self._assert_scoring_editable()
        if instance.score_events.exists():
            raise ValidationError(
                "This category has recorded events. Set its points to 0 instead of "
                "deleting it, so past results stay accurate."
            )
        instance.delete()


@extend_schema_view(
    list=extend_schema(tags=["Rules"], summary="List a competition's rules"),
    create=extend_schema(tags=["Rules"], summary="Add a rule"),
    partial_update=extend_schema(tags=["Rules"], summary="Update a rule"),
    destroy=extend_schema(tags=["Rules"], summary="Delete a rule"),
)
@extend_schema_view(
    list=extend_schema(tags=["Competitions"], summary="List sponsors on a competition"),
    create=extend_schema(tags=["Competitions"], summary="Add a sponsor"),
    partial_update=extend_schema(tags=["Competitions"], summary="Update a sponsor, including visibility"),
    destroy=extend_schema(tags=["Competitions"], summary="Remove a sponsor"),
)
class CompetitionSponsorViewSet(CompetitionScopedViewSet):
    queryset = CompetitionSponsor.objects.select_related("contact_user").all()
    serializer_class = CompetitionSponsorSerializer
    basename = "sponsor"

    def get_queryset(self):
        queryset = super().get_queryset()
        # Visitors only see sponsors the organiser has turned on.
        if has_at_least(self.get_competition(), self.request.user, Role.ADMIN):
            return queryset
        return queryset.filter(visible=True)


@extend_schema_view(
    list=extend_schema(tags=["Competitions"], summary="List competition inbox messages"),
    create=extend_schema(tags=["Competitions"], summary="Post to the competition inbox"),
)
class PartnershipMessageViewSet(viewsets.ModelViewSet):
    """Group inbox for the owner, admins, sponsors and signed-in profiles."""

    serializer_class = PartnershipMessageSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "post", "head", "options"]
    basename = "partnership-message"

    def get_competition(self) -> Competition:
        if not hasattr(self, "_competition"):
            self._competition = get_object_or_404(
                visible_competitions(self.request.user),
                pk=self.kwargs["competition_pk"],
            )
        return self._competition

    def get_queryset(self):
        from .partnership import can_read_partners, can_start_partners

        competition = self.get_competition()
        user = self.request.user
        if not can_read_partners(competition, user) and not can_start_partners(competition, user):
            raise PermissionDenied("Sign in to open the inbox for this competition.")
        if not can_read_partners(competition, user):
            # First visit before posting: empty thread until they write.
            return PartnershipMessage.objects.none()
        return (
            PartnershipMessage.objects.filter(competition=competition)
            .select_related("author")
            .order_by("created_at")
        )

    def perform_create(self, serializer) -> None:
        from .partnership import can_post_partners

        competition = self.get_competition()
        if not can_post_partners(competition, self.request.user):
            raise PermissionDenied("You cannot message the inbox on this competition.")
        message = serializer.save(competition=competition, author=self.request.user)
        publish_event(
            "partnership.message",
            {
                "id": str(message.id),
                "competition_id": str(competition.id),
                "author_id": str(message.author_id),
                "body": message.body,
            },
            [competition_room(competition.id)],
        )


class RuleViewSet(CompetitionScopedViewSet):
    queryset = Rule.objects.all()
    serializer_class = RuleSerializer
    basename = "rule"

    def _assert_rules_editable(self) -> None:
        if scoring_is_locked(self.get_competition()):
            raise PermissionDenied(SCORING_LOCKED_MESSAGE)

    def perform_create(self, serializer) -> None:
        self._assert_rules_editable()
        super().perform_create(serializer)

    def perform_update(self, serializer) -> None:
        self._assert_rules_editable()
        super().perform_update(serializer)

    def perform_destroy(self, instance: Rule) -> None:
        self._assert_can_write()
        self._assert_rules_editable()
        instance.delete()


@extend_schema_view(
    list=extend_schema(tags=["Competitions"], summary="List a competition's stages"),
    create=extend_schema(tags=["Competitions"], summary="Add a stage"),
)
class StageViewSet(CompetitionScopedViewSet):
    queryset = Stage.objects.all()
    serializer_class = StageSerializer
    basename = "stage"


@extend_schema_view(
    list=extend_schema(tags=["Participants"], summary="List participants"),
    create=extend_schema(tags=["Participants"], summary="Add a participant"),
    partial_update=extend_schema(tags=["Participants"], summary="Update a participant"),
    destroy=extend_schema(tags=["Participants"], summary="Remove a participant"),
)
class ParticipantViewSet(CompetitionScopedViewSet):
    queryset = Participant.objects.prefetch_related(
        Prefetch("roster", queryset=RosterMember.objects.select_related("user")),
        Prefetch("picks", queryset=TeamPick.objects.select_related("user")),
        Prefetch("admins", queryset=TeamAdmin.objects.select_related("user")),
        "stages",
    )
    serializer_class = ParticipantSerializer
    basename = "participant"
    search_fields = ["name", "short_name"]

    def perform_create(self, serializer) -> None:
        self._assert_can_write()
        competition = self.get_competition()
        serializer.save(competition=competition)
        from apps.core.funnel import record_entrants

        record_entrants(competition, actor=self.request.user)
        enqueue_job(
            Queues.SEARCH,
            "index-participant",
            {"participant_id": str(serializer.instance.id)},
        )
        self._announce("created", serializer.instance)

    def perform_destroy(self, instance) -> None:
        self._assert_can_write()
        # Admins may remove teams even after picking/drafting has started (e.g. a
        # late joiner that never fielded a squad). Fixture catch-up is done by
        # regenerating with replace_existing on Setup → Schedule.
        super().perform_destroy(instance)

    @extend_schema(
        tags=["Participants"],
        summary="Add many entrants from a pasted list or a spreadsheet",
        request=ParticipantBulkSerializer,
        responses=ParticipantSerializer(many=True),
    )
    @action(detail=False, methods=["post"], url_path="bulk")
    def bulk(self, request: Request, **kwargs) -> Response:
        self._assert_can_write()
        incoming = ParticipantBulkSerializer(data=request.data)
        incoming.is_valid(raise_exception=True)
        competition = self.get_competition()
        taken = {
            name.casefold()
            for name in competition.participants.values_list("name", flat=True)
        }
        created = []
        skipped: list[str] = []
        with transaction.atomic():
            for raw in incoming.validated_data["names"]:
                name = " ".join(str(raw).split()).strip()
                if not name:
                    continue
                key = name.casefold()
                if key in taken:
                    skipped.append(name)
                    continue
                serializer = self.get_serializer(data={"name": name})
                serializer.is_valid(raise_exception=True)
                self.perform_create(serializer)
                taken.add(key)
                created.append(serializer.instance)
        return Response(
            {
                "created": self.get_serializer(created, many=True).data,
                "skipped": skipped,
            },
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


@extend_schema(
    tags=["Participants"],
    parameters=[
        OpenApiParameter(
            "competition_pk", OpenApiTypes.UUID, OpenApiParameter.PATH
        ),
        OpenApiParameter(
            "participant_pk", OpenApiTypes.UUID, OpenApiParameter.PATH
        ),
    ],
)
@extend_schema_view(
    list=extend_schema(summary="List a participant's roster"),
    create=extend_schema(summary="Add a roster member"),
)
class RosterMemberViewSet(viewsets.ModelViewSet):
    queryset = RosterMember.objects.none()
    serializer_class = RosterMemberSerializer
    permission_classes = [IsAuthenticatedOrReadOnly]

    def get_participant(self) -> Participant:
        return get_object_or_404(
            Participant.objects.select_related("competition"),
            pk=self.kwargs["participant_pk"],
            competition__in=visible_competitions(self.request.user),
        )

    def get_queryset(self):
        return RosterMember.objects.filter(participant=self.get_participant()).select_related("user")

    def get_serializer_context(self) -> dict:
        context = super().get_serializer_context()
        if "participant_pk" in self.kwargs:
            context["participant"] = self.get_participant()
        return context

    def _assert_can_write(self) -> None:
        participant = self.get_participant()
        if user_is_team_admin(participant, self.request.user):
            return
        if not has_at_least(participant.competition, self.request.user, Role.ADMIN):
            raise PermissionDenied("You cannot change this roster.")

    def perform_create(self, serializer) -> None:
        self._assert_can_write()
        participant = self.get_participant()
        if participant.kind == Participant.Kind.TEAM:
            raise ValidationError(
                {"user": "Pick the profile and wait for them to accept."}
            )
        serializer.save(participant=participant)

    def perform_update(self, serializer) -> None:
        self._assert_can_write()
        serializer.save()

    def perform_destroy(self, instance) -> None:
        """Soft-delete so past match events keep their player / team attribution."""

        from django.utils import timezone

        self._assert_can_write()
        if not instance.is_active:
            return
        instance.is_active = False
        instance.left_at = timezone.now()
        instance.save(update_fields=["is_active", "left_at", "updated_at"])


@extend_schema_view(
    list=extend_schema(tags=["Members"], summary="List competition members"),
    create=extend_schema(
        tags=["Members"],
        summary="Invite someone by user id or email",
        description="Sends an invite. They become a member only once they accept it.",
        responses={201: CompetitionInviteSerializer},
    ),
    partial_update=extend_schema(tags=["Members"], summary="Change a member's role"),
    destroy=extend_schema(tags=["Members"], summary="Remove a member"),
)
class MembershipViewSet(CompetitionScopedViewSet):
    queryset = Membership.objects.select_related("user")
    serializer_class = MembershipSerializer
    basename = "membership"

    def create(self, request: Request, *args, **kwargs) -> Response:
        self._assert_can_write()
        competition = self.get_competition()
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if data.get("user_id"):
            user = get_object_or_404(User, pk=data["user_id"])
        else:
            user = User.objects.filter(email__iexact=data["email"]).first()
            if user is None:
                raise ValidationError(
                    {"email": "No Fair Measure account uses that email address yet."}
                )

        invite = send_invite(competition, user, data.get("role", Role.MEMBER), request.user)
        return Response(CompetitionInviteSerializer(invite).data, status=status.HTTP_201_CREATED)

    def perform_destroy(self, instance: Membership) -> None:
        self._assert_can_write()
        if instance.role == Role.OWNER:
            raise ValidationError("Transfer ownership before removing the owner.")
        instance.delete()

    def perform_update(self, serializer) -> None:
        self._assert_can_write()
        if serializer.instance.role == Role.OWNER:
            raise ValidationError("Transfer ownership before changing the owner's role.")
        serializer.save()


class MyInviteListView(APIView):
    """Invites waiting for the signed-in person's answer, private competitions included."""

    permission_classes = [IsAuthenticated]

    @extend_schema(tags=["Members"], responses={200: CompetitionInviteSerializer(many=True)})
    def get(self, request: Request) -> Response:
        return Response(
            CompetitionInviteSerializer(pending_invites_for(request.user), many=True).data
        )


class InviteAcceptView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=["Members"], request=None, responses={200: CompetitionInviteSerializer})
    def post(self, request: Request, invite_pk) -> Response:
        invite = own_pending_invite(request.user, invite_pk)
        accept_invite(invite)
        return Response(CompetitionInviteSerializer(invite).data)


class InviteDeclineView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=["Members"], request=None, responses={200: CompetitionInviteSerializer})
    def post(self, request: Request, invite_pk) -> Response:
        invite = own_pending_invite(request.user, invite_pk)
        decline_invite(invite)
        return Response(CompetitionInviteSerializer(invite).data)


class CompetitionInviteListView(APIView):
    """Admins see who has been invited and has not answered yet."""

    permission_classes = [IsAuthenticated]

    def _competition(self, request: Request, competition_pk) -> Competition:
        competition = get_object_or_404(visible_competitions(request.user), pk=competition_pk)
        if not has_at_least(competition, request.user, Role.ADMIN):
            raise PermissionDenied("Only competition admins can see invites.")
        return competition

    @extend_schema(tags=["Members"], responses={200: CompetitionInviteSerializer(many=True)})
    def get(self, request: Request, competition_pk) -> Response:
        competition = self._competition(request, competition_pk)
        invites = competition.invites.filter(
            status=CompetitionInvite.Status.PENDING
        ).select_related("user", "invited_by", "competition")
        return Response(CompetitionInviteSerializer(invites, many=True).data)

    @extend_schema(tags=["Members"], summary="Create a signed invite link")
    def post(self, request: Request, competition_pk) -> Response:
        from .invite_link_views import create_invite_link_response

        return create_invite_link_response(request, self._competition(request, competition_pk))


class CompetitionInviteCancelView(CompetitionInviteListView):
    @extend_schema(tags=["Members"], responses={204: None})
    def delete(self, request: Request, competition_pk, invite_pk) -> Response:
        competition = self._competition(request, competition_pk)
        cancel_invite(get_object_or_404(competition.invites, pk=invite_pk))
        return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema_view(
    get=extend_schema(tags=["Scoring"], summary="Get the points policy"),
    patch=extend_schema(tags=["Scoring"], summary="Update the points policy"),
)
class PointsPolicyView(generics.RetrieveUpdateAPIView):
    """A competition has exactly one points policy, so this is a singleton resource."""

    serializer_class = PointsPolicySerializer
    permission_classes = [IsAuthenticatedOrReadOnly]
    http_method_names = ["get", "patch", "head", "options"]

    def get_competition(self) -> Competition:
        return get_object_or_404(
            visible_competitions(self.request.user), pk=self.kwargs["competition_pk"]
        )

    def get_object(self) -> PointsPolicy:
        policy, _ = PointsPolicy.objects.get_or_create(competition=self.get_competition())
        return policy

    def perform_update(self, serializer) -> None:
        competition = self.get_competition()
        if not has_at_least(competition, self.request.user, Role.ADMIN):
            raise PermissionDenied("Only competition admins can change the points policy.")
        if scoring_is_locked(competition):
            raise PermissionDenied(SCORING_LOCKED_MESSAGE)
        serializer.save()

        # Every row of the league table is derived from this policy.
        enqueue_job(Queues.STANDINGS, "recompute", {"competition_id": str(competition.id)})
        publish_event(
            "standings.stale",
            {"competition_id": str(competition.id)},
            [competition_room(competition.id)],
        )


class PlayerLeagueProfileView(APIView):
    """Bio, scoring timeline and per-game ratings for one profile in one league."""

    permission_classes = [IsAuthenticated]

    @extend_schema(tags=["Competitions"], summary="A profile's bio, league stats and timeline")
    def get(self, request: Request, competition_pk, user_pk) -> Response:
        from django.db.models import Q

        competition = get_object_or_404(visible_competitions(request.user), pk=competition_pk)
        person = get_object_or_404(User, pk=user_pk, is_active=True)
        roster = (
            RosterMember.objects.filter(
                participant__competition=competition, user=person, is_active=True
            )
            .select_related("participant")
            .first()
        )
        events = list(
            ScoreEvent.objects.filter(fixture__competition=competition)
            .filter(Q(player_user=person) | Q(player__user=person))
            .select_related(
                "scoring_category", "fixture", "fixture__stage", "side__participant"
            )
            .order_by("-created_at")
        )
        ratings = PlayerMatchRating.objects.filter(
            fixture__competition=competition, player__user=person
        ).select_related("fixture")

        def _bucket_totals(event_list) -> dict[str, dict]:
            totals: dict[str, dict] = {}
            for event in event_list:
                code = event.scoring_category.code
                bucket = totals.setdefault(
                    code,
                    {
                        "category": event.scoring_category.name,
                        "count": Decimal("0"),
                        "points": Decimal("0"),
                        "affects_score": event.scoring_category.affects_score,
                    },
                )
                bucket["count"] += event.quantity
                bucket["points"] += event.points
            return totals

        def _totals_payload(totals: dict[str, dict]) -> list[dict]:
            return [
                {
                    "category": bucket["category"],
                    "code": code,
                    "count": format(bucket["count"], "f"),
                    "points": format(bucket["points"], "f"),
                    "affects_score": bucket["affects_score"],
                }
                for code, bucket in totals.items()
            ]

        career_totals = _bucket_totals(events)
        by_stage: dict[str, dict] = {}
        for event in events:
            stage = event.fixture.stage
            stage_id = str(stage.id) if stage else "none"
            bucket = by_stage.setdefault(
                stage_id,
                {
                    "stage_id": str(stage.id) if stage else None,
                    "stage_name": stage.name if stage else "Unassigned",
                    "team": event.team_name or event.side.participant.name,
                    "events": [],
                },
            )
            bucket["events"].append(event)
            if event.team_name or event.side_id:
                bucket["team"] = event.team_name or event.side.participant.name

        seasons = [
            {
                "stage_id": row["stage_id"],
                "stage_name": row["stage_name"],
                "team": row["team"],
                "totals": _totals_payload(_bucket_totals(row["events"])),
            }
            for row in by_stage.values()
        ]

        return Response(
            {
                "profile": {
                    "id": str(person.id),
                    "display_name": person.get_full_name(),
                    "avatar_url": person.avatar_url,
                    "bio": person.bio,
                    "headline": person.headline,
                    "city": person.city,
                    "country": person.country,
                    "experience": person.experience,
                    "education": person.education,
                    "skills": person.skills,
                    "languages": person.languages,
                },
                "team": (
                    None
                    if roster is None
                    else {"id": str(roster.participant_id), "name": roster.participant.name}
                ),
                "totals": _totals_payload(career_totals),
                "career_totals": _totals_payload(career_totals),
                "seasons": seasons,
                "timeline": [
                    {
                        "id": str(event.id),
                        "fixture_id": str(event.fixture_id),
                        "fixture_label": event.fixture.label or "Fixture",
                        "stage_id": str(event.fixture.stage_id) if event.fixture.stage_id else None,
                        "stage_name": (
                            event.fixture.stage.name if event.fixture.stage_id else None
                        ),
                        "minute": event.minute,
                        "period": event.period,
                        "category": event.scoring_category.name,
                        "quantity": format(event.quantity, "f"),
                        "points": format(event.points, "f"),
                        "team": event.team_name or event.side.participant.name,
                        "occurred_at": event.occurred_at,
                        "created_at": event.created_at,
                    }
                    for event in events
                ],
                "ratings": [
                    {
                        "fixture_id": str(rating.fixture_id),
                        "fixture_label": rating.fixture.label or "Fixture",
                        "rating": format(rating.rating, "f"),
                        "scheduled_at": rating.fixture.scheduled_at,
                    }
                    for rating in ratings.order_by("-created_at")
                ],
            }
        )


def _visible_competition(request: Request, competition_pk):
    competition = get_object_or_404(Competition, pk=competition_pk)
    if not visible_competitions(request.user).filter(pk=competition.pk).exists():
        raise PermissionDenied("You cannot see this competition.")
    return competition


def _can_manage_team(request: Request, participant: Participant) -> bool:
    if user_is_team_admin(participant, request.user):
        return True
    return has_at_least(participant.competition, request.user, Role.ADMIN)


class TeamPickListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request, competition_pk, participant_pk):
        competition = _visible_competition(request, competition_pk)
        participant = get_object_or_404(Participant, pk=participant_pk, competition=competition)
        picks = (
            TeamPick.objects.filter(participant=participant)
            .select_related("user", "participant__competition")
            .order_by("-created_at")
        )
        return Response(TeamPickSerializer(picks, many=True).data)

    def post(self, request: Request, competition_pk, participant_pk):
        competition = _visible_competition(request, competition_pk)
        participant = get_object_or_404(Participant, pk=participant_pk, competition=competition)
        if not _can_manage_team(request, participant):
            raise PermissionDenied("You cannot pick players for this team.")
        if not team_entry_is_open(competition):
            raise ValidationError(
                {"team_entry": "Add every team first, then start picking or drafting."}
            )
        user_id = request.data.get("user")
        email = str(request.data.get("email") or "").strip()
        if user_id:
            user = get_object_or_404(get_user_model(), pk=user_id)
        elif email:
            user = get_user_model().objects.filter(email__iexact=email).first()
            if user is None:
                raise ValidationError(
                    {"email": "No Fair Measure account uses that email address yet."}
                )
        else:
            raise ValidationError({"user": "Choose a profile."})
        pick = offer_team_pick(participant, user, request.user)
        return Response(TeamPickSerializer(pick).data, status=status.HTTP_201_CREATED)


class TeamManualPlayerCreateView(APIView):
    """Create a player profile with no phone/account and auto-join them to the team."""

    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=["Participants"],
        summary="Create a player without a Fair Measure account and add them to the team",
        description=(
            "For owners, league admins and team admins. Creates a guest profile, "
            "joins the team immediately (no invite accept), and optionally stores an "
            "ID or birth-certificate scan on that profile."
        ),
        request={"multipart/form-data": dict},
        responses={201: TeamPickSerializer},
    )
    def post(self, request: Request, competition_pk, participant_pk):
        competition = _visible_competition(request, competition_pk)
        participant = get_object_or_404(Participant, pk=participant_pk, competition=competition)
        if not _can_manage_team(request, participant):
            raise PermissionDenied("You cannot add players for this team.")

        dob_raw = str(request.data.get("date_of_birth") or "").strip()
        date_of_birth = None
        if dob_raw:
            from datetime import date

            try:
                date_of_birth = date.fromisoformat(dob_raw)
            except ValueError as exc:
                raise ValidationError({"date_of_birth": "Use YYYY-MM-DD."}) from exc

        from apps.competitions.invites import is_guest_account

        pick, user = create_manual_team_player(
            participant,
            request.user,
            display_name=str(request.data.get("display_name") or ""),
            given_name=str(request.data.get("given_name") or ""),
            family_name=str(request.data.get("family_name") or ""),
            date_of_birth=date_of_birth,
            id_number=str(request.data.get("id_number") or ""),
            phone=str(request.data.get("phone") or ""),
            email=str(request.data.get("email") or ""),
            password=str(request.data.get("password") or ""),
            document_file=request.FILES.get("document"),
            document_kind=str(request.data.get("document_kind") or "").strip() or None,
        )
        payload = TeamPickSerializer(pick).data
        payload["created_user"] = {
            "id": str(user.id),
            "display_name": user.get_full_name(),
            "email": user.email,
            "date_of_birth": user.date_of_birth.isoformat() if user.date_of_birth else None,
            "id_number": user.id_number,
            "is_guest": is_guest_account(user),
            "can_login": bool(user.has_usable_password()),
        }
        return Response(payload, status=status.HTTP_201_CREATED)


def _pending_picks_for(user, competition=None):
    picks = TeamPick.objects.filter(user=user, status=TeamPick.Status.PENDING).select_related(
        "user", "participant__competition"
    )
    if competition is not None:
        picks = picks.filter(participant__competition=competition)
    return picks.order_by("-created_at")


def _own_team_pick(user, competition_pk, pick_pk) -> TeamPick:
    """The invited player can always answer their own pick, even on a private league."""

    return get_object_or_404(
        TeamPick.objects.select_related("participant__competition", "user"),
        pk=pick_pk,
        participant__competition_id=competition_pk,
        user=user,
    )


class MyPendingTeamPickListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request):
        return Response(TeamPickSerializer(_pending_picks_for(request.user), many=True).data)


class MyTeamPickListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request, competition_pk):
        competition = _visible_competition(request, competition_pk)
        return Response(TeamPickSerializer(_pending_picks_for(request.user, competition), many=True).data)


class TeamPickAcceptView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request, competition_pk, pick_pk):
        pick = _own_team_pick(request.user, competition_pk, pick_pk)
        accept_team_pick(pick, request.user)
        pick.refresh_from_db()
        return Response(TeamPickSerializer(pick).data)


class TeamPickDeclineView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request, competition_pk, pick_pk):
        pick = TeamPick.objects.select_related("participant__competition", "user").filter(
            pk=pick_pk, participant__competition_id=competition_pk
        ).first()
        if pick is None:
            raise PermissionDenied("You cannot see this competition.")
        # Invitee or admin/manager — decline_team_pick also removes them from the roster.
        if pick.user_id == request.user.id or _can_manage_team(request, pick.participant):
            _visible_competition(request, competition_pk)
            decline_team_pick(pick, request.user)
        else:
            raise PermissionDenied("Only the picked profile or a team manager can decline.")
        pick.refresh_from_db()
        return Response(TeamPickSerializer(pick).data)


class TeamDraftView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request, competition_pk):
        competition = _visible_competition(request, competition_pk)
        if team_entry_mode(competition) != "draft":
            raise ValidationError({"team_entry": "This competition picks teams directly."})
        return Response(draft_payload(competition))

    def post(self, request: Request, competition_pk):
        competition = _visible_competition(request, competition_pk)
        if team_entry_mode(competition) != "draft":
            raise ValidationError({"team_entry": "This competition picks teams directly."})
        if not has_at_least(competition, request.user, Role.ADMIN):
            raise PermissionDenied("You cannot run the draft.")
        if not team_entry_is_open(competition):
            raise ValidationError(
                {"team_entry": "Add every team first, then start the draft."}
            )
        user_id = request.data.get("user")
        if not user_id:
            raise ValidationError({"user": "Choose a profile to draft."})
        existing = (
            RosterMember.objects.filter(
                participant__competition=competition,
                participant__kind=Participant.Kind.TEAM,
                user_id=user_id,
                is_active=True,
            )
            .select_related("participant", "user")
            .first()
        )
        if existing is not None:
            pick = retract_draft_pick(existing, request.user)
            payload = {"undrafted": True, **draft_payload(competition)}
            if pick is not None:
                payload["pick"] = TeamPickSerializer(pick).data
            return Response(payload)
        team = next_draft_team(
            list(
                competition.participants.filter(kind=Participant.Kind.TEAM, is_active=True).order_by(
                    "name"
                )
            ),
            squad_size_for(competition),
        )
        if team is None:
            raise ValidationError({"user": "Name a team before you draft."})
        user = get_object_or_404(get_user_model(), pk=user_id)
        pick = offer_team_pick(team, user, request.user)
        return Response(
            {"pick": TeamPickSerializer(pick).data, **draft_payload(competition)},
            status=status.HTTP_201_CREATED,
        )


@extend_schema(
    tags=["Competitions"],
    summary="Start a one-hour soccer or custom demo from the landing page",
    request={"application/json": {"type": "object", "properties": {"kind": {"type": "string"}}}},
    responses={201: dict},
)
class SampleLeagueView(APIView):
    """The finished league a new organiser can open before they create their own."""

    permission_classes = [AllowAny]

    @extend_schema(
        tags=["Competitions"],
        summary="Open the shared finished sample league",
        responses={200: None},
    )
    def get(self, request: Request) -> Response:
        from .demo import ensure_sample_league

        competition = ensure_sample_league()
        return Response(
            {"competition_id": str(competition.id), "name": competition.name}
        )


class TryDemoView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [TryDemoRateThrottle]

    def post(self, request: Request) -> Response:
        from .demo import start_try_demo
        from .serializers import CompetitionDetailSerializer

        payload = start_try_demo(request.user, str(request.data.get("kind") or ""))
        competition = (
            Competition.objects.select_related("points_policy", "owner")
            .prefetch_related(
                "scoring_categories",
                "rules",
                "stages",
                Prefetch("participants__roster", RosterMember.objects.select_related("user")),
            )
            .get(pk=payload["competition_id"])
        )
        publish_event(
            "fixtures.generated",
            {"competition_id": str(competition.id), "count": payload.get("fixtures", 0)},
            [competition_room(competition.id)],
        )
        publish_event(
            "competition.updated",
            {"competition_id": str(competition.id)},
            [competition_room(competition.id)],
        )
        return Response(
            {
                **payload,
                "competition": CompetitionDetailSerializer(
                    competition, context={"request": request}
                ).data,
            },
            status=status.HTTP_201_CREATED,
        )
