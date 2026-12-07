from __future__ import annotations

import csv
import io
from decimal import Decimal

from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.competitions.models import Competition, Participant

from .models import Criterion, CriterionCategory, Milestone, PointsEntry, ReviewStatus
from .serializers import (
    BadgeSerializer,
    CategorySerializer,
    ChallengeSerializer,
    ChallengeWriteSerializer,
    ClockEventSerializer,
    ClockSerializer,
    CriterionSerializer,
    CriterionWriteSerializer,
    LogEntrySerializer,
    MilestoneSerializer,
    PointsEntrySerializer,
    ReviewSerializer,
    TemplateSerializer,
)
from .services import (
    bootstrap_challenge,
    challenge_for,
    clock,
    dashboard_payload,
    default_template,
    leaderboard_payload,
    log_entry,
    participant_for_user,
    report_payload,
    require_manager,
    require_member,
    require_organiser,
    review_entry,
    unique_criterion_key,
    update_criterion,
)


class CompetitionMixin:
    permission_classes = [IsAuthenticated]

    def competition(self, competition_id) -> Competition:
        return get_object_or_404(Competition.objects.alive(), pk=competition_id)

    def challenge(self, competition_id):
        competition = self.competition(competition_id)
        require_member(competition, self.request.user)
        return challenge_for(competition)


class TemplateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(TemplateSerializer(default_template()).data)


class HomeView(CompetitionMixin, APIView):
    def get(self, request, competition_id):
        challenge = self.challenge(competition_id)
        categories = (
            CriterionCategory.objects.filter(challenge=challenge, is_active=True)
            .prefetch_related("criteria")
            .order_by("display_order")
        )
        return Response(
            {
                "challenge": ChallengeSerializer(challenge).data,
                "categories": CategorySerializer(categories, many=True).data,
                "milestones": MilestoneSerializer(
                    challenge.milestones.filter(is_active=True), many=True
                ).data,
                "badges": BadgeSerializer(challenge.badges.all(), many=True).data,
            }
        )


class ChallengeDetailView(CompetitionMixin, APIView):
    def get(self, request, competition_id):
        return Response(ChallengeSerializer(self.challenge(competition_id)).data)

    def patch(self, request, competition_id):
        challenge = self.challenge(competition_id)
        require_organiser(challenge.competition, request.user)
        serializer = ChallengeWriteSerializer(challenge, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(ChallengeSerializer(challenge).data)


class DashboardView(CompetitionMixin, APIView):
    def get(self, request, competition_id):
        challenge = self.challenge(competition_id)
        participant_id = request.query_params.get("participant_id")
        if participant_id:
            require_manager(challenge.competition, request.user)
            participant = get_object_or_404(
                Participant, pk=participant_id, competition=challenge.competition
            )
        else:
            participant = participant_for_user(challenge.competition, request.user)
            if participant is None:
                return Response(
                    {"detail": "Add yourself as a participant to open your dashboard."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        return Response(
            {
                "participant": {"id": str(participant.id), "name": participant.name},
                **dashboard_payload(challenge, participant, request.user),
            }
        )


class CategoriesView(CompetitionMixin, APIView):
    def get(self, request, competition_id):
        challenge = self.challenge(competition_id)
        rows = (
            CriterionCategory.objects.filter(challenge=challenge)
            .prefetch_related("criteria")
            .order_by("display_order")
        )
        return Response(CategorySerializer(rows, many=True).data)

    def post(self, request, competition_id):
        challenge = self.challenge(competition_id)
        require_organiser(challenge.competition, request.user)
        name = str(request.data.get("name") or "").strip()
        if not name:
            return Response({"name": "Name is required."}, status=400)
        from django.utils.text import slugify

        base = slugify(name)[:60] or "category"
        key = base
        n = 2
        while CriterionCategory.objects.filter(challenge=challenge, key=key).exists():
            key = f"{base}-{n}"
            n += 1
        category = CriterionCategory.objects.create(
            challenge=challenge,
            key=key,
            name=name,
            description=str(request.data.get("description") or ""),
            icon=str(request.data.get("icon") or ""),
            display_order=int(request.data.get("display_order") or 0),
        )
        return Response(CategorySerializer(category).data, status=201)


class CriteriaView(CompetitionMixin, APIView):
    def post(self, request, competition_id, category_id):
        challenge = self.challenge(competition_id)
        require_organiser(challenge.competition, request.user)
        category = get_object_or_404(CriterionCategory, pk=category_id, challenge=challenge)
        serializer = CriterionWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        criterion = Criterion.objects.create(
            category=category,
            key=unique_criterion_key(category, data["name"]),
            **data,
        )
        return Response(CriterionSerializer(criterion).data, status=201)


class CriterionDetailView(CompetitionMixin, APIView):
    def patch(self, request, competition_id, criterion_id):
        challenge = self.challenge(competition_id)
        criterion = get_object_or_404(
            Criterion, pk=criterion_id, category__challenge=challenge
        )
        update_criterion(criterion=criterion, actor=request.user, data=request.data)
        return Response(CriterionSerializer(criterion).data)

    def post(self, request, competition_id, criterion_id):
        """Duplicate a criterion."""
        challenge = self.challenge(competition_id)
        require_organiser(challenge.competition, request.user)
        source = get_object_or_404(
            Criterion, pk=criterion_id, category__challenge=challenge
        )
        copy = Criterion.objects.create(
            category=source.category,
            key=unique_criterion_key(source.category, f"{source.name} copy"),
            name=f"{source.name} (copy)",
            description=source.description,
            icon=source.icon,
            scoring_type=source.scoring_type,
            points=source.points,
            unit=source.unit,
            period_limit=source.period_limit,
            period=source.period,
            limit_scope=source.limit_scope,
            bands=source.bands,
            rating_map=source.rating_map,
            streak_periods=source.streak_periods,
            evidence=source.evidence,
            logged_by=source.logged_by,
            deduction=source.deduction,
            display_order=source.display_order + 1,
        )
        return Response(CriterionSerializer(copy).data, status=201)


class MilestonesView(CompetitionMixin, APIView):
    def get(self, request, competition_id):
        challenge = self.challenge(competition_id)
        return Response(
            MilestoneSerializer(challenge.milestones.all(), many=True).data
        )

    def put(self, request, competition_id):
        challenge = self.challenge(competition_id)
        require_organiser(challenge.competition, request.user)
        rows = request.data if isinstance(request.data, list) else request.data.get("milestones")
        if not isinstance(rows, list):
            return Response({"milestones": "Send a list of milestones."}, status=400)
        from django.utils.text import slugify

        keep = []
        for index, row in enumerate(rows):
            key = slugify(str(row.get("key") or row.get("name") or f"m-{index}"))[:60] or f"m-{index}"
            milestone, _ = Milestone.objects.update_or_create(
                challenge=challenge,
                key=key,
                defaults={
                    "name": str(row.get("name") or key),
                    "points": int(row.get("points") or 0),
                    "reward": str(row.get("reward") or ""),
                    "icon": str(row.get("icon") or "trophy-outline"),
                    "for_team": bool(row.get("for_team")),
                    "display_order": index,
                    "is_active": bool(row.get("is_active", True)),
                },
            )
            keep.append(milestone.id)
        challenge.milestones.exclude(id__in=keep).update(is_active=False)
        return Response(
            MilestoneSerializer(challenge.milestones.filter(is_active=True), many=True).data
        )


class LogView(CompetitionMixin, APIView):
    def post(self, request, competition_id):
        challenge = self.challenge(competition_id)
        serializer = LogEntrySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if data.get("participant_id"):
            participant = get_object_or_404(
                Participant, pk=data["participant_id"], competition=challenge.competition
            )
        else:
            participant = participant_for_user(challenge.competition, request.user)
            if participant is None:
                return Response(
                    {"participant_id": "Add yourself as a participant first."},
                    status=400,
                )
        criterion = get_object_or_404(
            Criterion, pk=data["criterion_id"], category__challenge=challenge
        )
        team = None
        if data.get("team_participant_id"):
            team = get_object_or_404(
                Participant,
                pk=data["team_participant_id"],
                competition=challenge.competition,
            )
        entry = log_entry(
            challenge=challenge,
            actor=request.user,
            participant=participant,
            criterion=criterion,
            quantity=data.get("quantity") or Decimal("1"),
            note=data.get("note") or "",
            evidence_url=data.get("evidence_url") or "",
            rating_value=data.get("rating_value"),
            band_score=data.get("band_score"),
            occurred_on=data.get("occurred_on"),
            team_participant=team,
        )
        return Response(PointsEntrySerializer(entry).data, status=201)


class ApprovalQueueView(CompetitionMixin, APIView):
    def get(self, request, competition_id):
        challenge = self.challenge(competition_id)
        require_manager(challenge.competition, request.user)
        rows = (
            PointsEntry.objects.filter(challenge=challenge, status=ReviewStatus.PENDING)
            .select_related("criterion", "criterion__category", "participant")
            .order_by("created_at")
        )
        return Response(PointsEntrySerializer(rows, many=True).data)


class ReviewView(CompetitionMixin, APIView):
    def post(self, request, competition_id, entry_id):
        challenge = self.challenge(competition_id)
        entry = get_object_or_404(PointsEntry, pk=entry_id, challenge=challenge)
        serializer = ReviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        entry = review_entry(
            entry=entry,
            actor=request.user,
            approve=serializer.validated_data["approve"],
            note=serializer.validated_data.get("note") or "",
        )
        return Response(PointsEntrySerializer(entry).data)


class ClockView(CompetitionMixin, APIView):
    def get(self, request, competition_id):
        challenge = self.challenge(competition_id)
        participant = participant_for_user(challenge.competition, request.user)
        rows = challenge.clock_events.filter(user=request.user).order_by("-at")[:40]
        return Response(
            {
                "workday_start": challenge.workday_start,
                "workday_end": challenge.workday_end,
                "office_qr_token": (
                    challenge.office_qr_token
                    if require_member(challenge.competition, request.user)
                    else ""
                ),
                "participant_id": str(participant.id) if participant else None,
                "events": ClockEventSerializer(rows, many=True).data,
            }
        )

    def post(self, request, competition_id):
        challenge = self.challenge(competition_id)
        serializer = ClockSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        event = clock(
            challenge=challenge,
            user=request.user,
            kind=data["kind"],
            source=data.get("source") or "app",
            qr_token=data.get("qr_token") or "",
            latitude=data.get("latitude"),
            longitude=data.get("longitude"),
        )
        return Response(ClockEventSerializer(event).data, status=201)


class LeaderboardView(CompetitionMixin, APIView):
    def get(self, request, competition_id):
        challenge = self.challenge(competition_id)
        return Response(leaderboard_payload(challenge, request.user))


class ReportView(CompetitionMixin, APIView):
    def get(self, request, competition_id):
        challenge = self.challenge(competition_id)
        payload = report_payload(challenge, request.user)
        if request.query_params.get("format") == "csv":
            buffer = io.StringIO()
            writer = csv.writer(buffer)
            writer.writerow(["Name", "Points"])
            for row in payload["people"]:
                writer.writerow([row["name"], row["points"]])
            response = HttpResponse(buffer.getvalue(), content_type="text/csv")
            response["Content-Disposition"] = 'attachment; filename="workplace-kpi.csv"'
            return response
        return Response(payload)


class BootstrapView(CompetitionMixin, APIView):
    """Ensure the challenge rows exist (idempotent)."""

    def post(self, request, competition_id):
        competition = self.competition(competition_id)
        require_organiser(competition, request.user)
        challenge = bootstrap_challenge(competition)
        return Response(ChallengeSerializer(challenge).data)
