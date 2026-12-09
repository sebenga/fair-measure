"""Kids API: family, measures, ticks, approvals, rewards, dashboard, report."""

from __future__ import annotations

from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.competitions.models import Competition, ScoringCategory

from .models import ChildProfile, ExamBand, MeasureMeta, Redemption, Reward, TaskTick
from .pin import read_child_token
from .serializers import (
    ChildProfileSerializer,
    ChildUpdateSerializer,
    ChildWriteSerializer,
    ExamBandSerializer,
    ExamBandWriteSerializer,
    ExamScoreSerializer,
    MeasureSerializer,
    MeasureUpdateSerializer,
    MeasureWriteSerializer,
    PinSerializer,
    RedeemWriteSerializer,
    RedemptionSerializer,
    RewardSerializer,
    RewardWriteSerializer,
    TaskTickSerializer,
    TickWriteSerializer,
)
from . import services


def _competition(pk) -> Competition:
    return get_object_or_404(Competition, pk=pk)


def _child_from_token(competition: Competition, token: str) -> ChildProfile:
    data = read_child_token(token or "")
    if not data or data.get("c") != str(competition.id):
        from rest_framework.exceptions import AuthenticationFailed

        raise AuthenticationFailed("Child session expired. Ask a parent to unlock again.")
    return get_object_or_404(
        ChildProfile,
        pk=data["k"],
        participant__competition=competition,
    )


class FamilyView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, competition_id):
        competition = _competition(competition_id)
        services.require_kids(competition)
        services.require_member(competition, request.user)
        return Response(services.family_overview(competition))


class ChildrenListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, competition_id):
        competition = _competition(competition_id)
        services.require_kids(competition)
        services.require_member(competition, request.user)
        qs = ChildProfile.objects.filter(participant__competition=competition).select_related(
            "participant", "participant__managed_by"
        )
        return Response(ChildProfileSerializer(qs, many=True).data)

    def post(self, request, competition_id):
        competition = _competition(competition_id)
        services.require_kids(competition)
        services.require_guardian(competition, request.user)
        ser = ChildWriteSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        child = services.create_child(
            competition=competition,
            name=data.get("name", ""),
            age=data.get("age"),
            grade=data.get("grade", ""),
            pin=data.get("pin", ""),
            weekly_goal=data.get("weekly_goal") or {},
            user_id=str(data["user"]) if data.get("user") else None,
            actor=request.user,
        )
        return Response(ChildProfileSerializer(child).data, status=status.HTTP_201_CREATED)


class ChildDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, competition_id, child_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        child = get_object_or_404(
            ChildProfile, pk=child_id, participant__competition=competition
        )
        ser = ChildUpdateSerializer(data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        if "name" in data:
            child.participant.name = data["name"].strip()
            child.participant.short_name = data["name"].strip()[:40]
            child.participant.save(update_fields=["name", "short_name", "updated_at"])
        for field in ("age", "grade", "weekly_goal"):
            if field in data:
                setattr(child, field, data[field])
        child.save()
        return Response(ChildProfileSerializer(child).data)

    def delete(self, request, competition_id, child_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        child = get_object_or_404(
            ChildProfile, pk=child_id, participant__competition=competition
        )
        participant = child.participant
        child.delete()
        participant.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ChildPinView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, competition_id, child_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        child = get_object_or_404(
            ChildProfile, pk=child_id, participant__competition=competition
        )
        ser = PinSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        services.set_child_pin(child, ser.validated_data["pin"])
        return Response({"ok": True, "has_pin": True})


class ChildUnlockView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, competition_id, child_id):
        competition = _competition(competition_id)
        services.require_member(competition, request.user)
        child = get_object_or_404(
            ChildProfile, pk=child_id, participant__competition=competition
        )
        ser = PinSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        token = services.unlock_child(child, ser.validated_data["pin"])
        return Response(
            {
                "child_token": token,
                "child": ChildProfileSerializer(child).data,
                "dashboard": services.child_dashboard(child),
            }
        )


class MeasuresListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, competition_id):
        competition = _competition(competition_id)
        services.require_kids(competition)
        services.require_member(competition, request.user)
        services.bootstrap_kids(competition)
        include_archived = str(request.query_params.get("archived") or "") == "1"
        qs = (
            MeasureMeta.objects.filter(category__competition=competition)
            .exclude(category__code__in=services.SYSTEM_CODES)
            .select_related("category")
        )
        if not include_archived:
            qs = qs.filter(archived=False)
        return Response(MeasureSerializer(qs, many=True).data)

    def post(self, request, competition_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        ser = MeasureWriteSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        _, meta = services.create_measure(
            competition=competition,
            name=data["name"],
            points=data["points"],
            measure_category=data.get("measure_category", ""),
            frequency=data.get("frequency", MeasureMeta.Frequency.EACH),
            description=data.get("description", ""),
        )
        return Response(MeasureSerializer(meta).data, status=status.HTTP_201_CREATED)


class MeasureDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, competition_id, measure_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        meta = get_object_or_404(
            MeasureMeta, pk=measure_id, category__competition=competition
        )
        ser = MeasureUpdateSerializer(data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        cat = meta.category
        if "name" in data:
            cat.name = data["name"]
        if "points" in data:
            cat.points = data["points"]
        if "description" in data:
            cat.description = data["description"]
        if "measure_category" in data:
            meta.measure_category = data["measure_category"]
            cat.measure_group = (data["measure_category"] or "").strip()
        cat.save()
        if "frequency" in data:
            meta.frequency = data["frequency"]
        if "archived" in data:
            meta.archived = data["archived"]
        meta.save()
        return Response(MeasureSerializer(meta).data)


class MeasureCopyView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, competition_id, measure_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        meta = get_object_or_404(
            MeasureMeta, pk=measure_id, category__competition=competition
        )
        _, copy = services.copy_measure(meta)
        return Response(MeasureSerializer(copy).data, status=status.HTTP_201_CREATED)


class MeasureArchiveView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, competition_id, measure_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        meta = get_object_or_404(
            MeasureMeta, pk=measure_id, category__competition=competition
        )
        archived = bool(request.data.get("archived", True))
        services.archive_measure(meta, archived=archived)
        return Response(MeasureSerializer(meta).data)


class TodayView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, competition_id):
        competition = _competition(competition_id)
        services.require_kids(competition)
        services.require_member(competition, request.user)
        child_id = request.query_params.get("child_id")
        token = request.headers.get("X-Child-Token") or request.query_params.get("child_token")
        if token:
            child = _child_from_token(competition, token)
        elif child_id:
            child = get_object_or_404(
                ChildProfile, pk=child_id, participant__competition=competition
            )
        else:
            return Response({"detail": "Pass child_id or child_token."}, status=400)
        return Response(
            {
                "child": ChildProfileSerializer(child).data,
                "tasks": services.todays_tasks(competition, child),
            }
        )


class TickCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, competition_id):
        competition = _competition(competition_id)
        services.require_kids(competition)
        ser = TickWriteSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        token = data.get("child_token") or request.headers.get("X-Child-Token")
        if token:
            child = _child_from_token(competition, token)
        else:
            services.require_guardian(competition, request.user)
            child_id = request.data.get("child_id")
            child = get_object_or_404(
                ChildProfile, pk=child_id, participant__competition=competition
            )
        category = get_object_or_404(
            ScoringCategory, pk=data["category_id"], competition=competition
        )
        tick = services.submit_tick(
            child=child, category=category, note=data.get("note", "")
        )
        return Response(TaskTickSerializer(tick).data, status=status.HTTP_201_CREATED)


class ApprovalsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, competition_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        ticks = (
            TaskTick.objects.filter(competition=competition, status=TaskTick.Status.PENDING)
            .select_related("child__participant", "category")
            .order_by("created_at")
        )
        redemptions = (
            Redemption.objects.filter(
                competition=competition, status=Redemption.Status.PENDING
            )
            .select_related("child__participant", "reward")
            .order_by("created_at")
        )
        return Response(
            {
                "ticks": TaskTickSerializer(ticks, many=True).data,
                "redemptions": RedemptionSerializer(redemptions, many=True).data,
            }
        )


class TickApproveView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, competition_id, tick_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        tick = get_object_or_404(TaskTick, pk=tick_id, competition=competition)
        result = services.approve_tick(tick=tick, user=request.user)
        return Response(
            {
                "tick": TaskTickSerializer(result["tick"]).data,
                "awarded": result["awarded"],
                "celebrate": result["celebrate"],
            }
        )


class TickRejectView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, competition_id, tick_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        tick = get_object_or_404(TaskTick, pk=tick_id, competition=competition)
        services.reject_tick(tick=tick, user=request.user)
        return Response(TaskTickSerializer(tick).data)


class RewardsListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, competition_id):
        competition = _competition(competition_id)
        services.require_kids(competition)
        services.require_member(competition, request.user)
        active_only = str(request.query_params.get("active") or "1") != "0"
        qs = Reward.objects.filter(competition=competition)
        if active_only:
            qs = qs.filter(active=True)
        return Response(RewardSerializer(qs, many=True).data)

    def post(self, request, competition_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        ser = RewardWriteSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        reward = services.create_reward(
            competition=competition,
            name=data["name"],
            cost=data["cost"],
            kind=data.get("kind", Reward.Kind.OTHER),
            description=data.get("description", ""),
        )
        return Response(RewardSerializer(reward).data, status=status.HTTP_201_CREATED)


class RewardDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, competition_id, reward_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        reward = get_object_or_404(Reward, pk=reward_id, competition=competition)
        ser = RewardWriteSerializer(data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        for field, value in ser.validated_data.items():
            setattr(reward, field, value)
        reward.save()
        return Response(RewardSerializer(reward).data)


class RedeemView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, competition_id):
        competition = _competition(competition_id)
        services.require_kids(competition)
        ser = RedeemWriteSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        token = data.get("child_token") or request.headers.get("X-Child-Token")
        if token:
            child = _child_from_token(competition, token)
        else:
            services.require_guardian(competition, request.user)
            child = get_object_or_404(
                ChildProfile,
                pk=request.data.get("child_id"),
                participant__competition=competition,
            )
        reward = get_object_or_404(
            Reward, pk=data["reward_id"], competition=competition
        )
        redemption = services.request_redemption(
            child=child, reward=reward, note=data.get("note", "")
        )
        return Response(
            RedemptionSerializer(redemption).data, status=status.HTTP_201_CREATED
        )


class RedemptionApproveView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, competition_id, redemption_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        redemption = get_object_or_404(
            Redemption, pk=redemption_id, competition=competition
        )
        services.approve_redemption(redemption=redemption, user=request.user)
        return Response(RedemptionSerializer(redemption).data)


class RedemptionDenyView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, competition_id, redemption_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        redemption = get_object_or_404(
            Redemption, pk=redemption_id, competition=competition
        )
        services.deny_redemption(redemption=redemption, user=request.user)
        return Response(RedemptionSerializer(redemption).data)


class DashboardView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, competition_id, child_id):
        competition = _competition(competition_id)
        services.require_kids(competition)
        services.require_member(competition, request.user)
        child = get_object_or_404(
            ChildProfile, pk=child_id, participant__competition=competition
        )
        return Response(services.child_dashboard(child))


class WeeklyReportView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, competition_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        child_id = request.query_params.get("child_id")
        child = None
        if child_id:
            child = get_object_or_404(
                ChildProfile, pk=child_id, participant__competition=competition
            )
        return Response(services.build_weekly_report(competition, child))


class ExamBandsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, competition_id):
        competition = _competition(competition_id)
        services.require_kids(competition)
        services.require_member(competition, request.user)
        services.seed_default_exam_bands(competition)
        qs = ExamBand.objects.filter(competition=competition)
        return Response(ExamBandSerializer(qs, many=True).data)

    def post(self, request, competition_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        ser = ExamBandWriteSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        band = ExamBand.objects.create(competition=competition, **ser.validated_data)
        return Response(ExamBandSerializer(band).data, status=status.HTTP_201_CREATED)


class ExamScoreView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, competition_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        ser = ExamScoreSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        child = get_object_or_404(
            ChildProfile, pk=data["child_id"], participant__competition=competition
        )
        result = services.score_exam_percent(
            child=child,
            percent=data["percent"],
            subject=data.get("subject", ""),
            user=request.user,
        )
        return Response(result, status=status.HTTP_201_CREATED)


class BootstrapView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, competition_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        services.bootstrap_kids(competition)
        return Response({"ok": True})
