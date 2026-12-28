"""Kids API: family, measures, ticks, approvals, rewards, dashboard, report."""

from __future__ import annotations

from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.exceptions import AuthenticationFailed, NotAuthenticated, PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.competitions.models import Competition, ScoringCategory

from .models import ChildProfile, ExamBand, MeasureMeta, Redemption, Reward, TaskTick
from . import catalogue
from .pin import CHILD_SESSION_MAX_AGE, read_child_token
from .serializers import (
    ChildProfileSerializer,
    ChildUpdateSerializer,
    ChildWriteSerializer,
    ExamBandSerializer,
    ExamBandWriteSerializer,
    ExamScoreSerializer,
    LANGUAGES,
    MEASURE_EXTRA_FIELDS,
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
    UnlockSerializer,
)
from . import services


def _competition(pk) -> Competition:
    return get_object_or_404(Competition, pk=pk)


def _child_token(request) -> str:
    token = request.headers.get("X-Child-Token") or ""
    if not token and request.method == "GET":
        token = request.query_params.get("child_token") or ""
    if not token and request.method != "GET" and hasattr(request.data, "get"):
        token = str(request.data.get("child_token") or "")
    return token


def _child_from_token(competition: Competition, token: str, request=None) -> tuple[ChildProfile, dict]:
    data = read_child_token(token or "")
    if not data or data.get("c") != str(competition.id):
        raise AuthenticationFailed("Child session expired. Ask a parent to unlock again.")
    child = get_object_or_404(
        ChildProfile.objects.select_related("participant", "participant__competition"),
        pk=data["k"],
        participant__competition=competition,
    )
    if int(data.get("v") or 0) != child.session_version:
        raise AuthenticationFailed("Child session expired. Ask a parent to unlock again.")
    if data.get("l") and data.get("d"):
        device = request.headers.get("X-Child-Device", "") if request is not None else ""
        if device != data["d"]:
            raise AuthenticationFailed("This child session belongs to another device.")
    return child, data


def _signed_in(request) -> bool:
    return bool(request.user and request.user.is_authenticated)


def _session_child(request, competition: Competition, child_id=None):
    """The child behind an X-Child-Token, refusing any attempt to reach another child."""

    token = _child_token(request)
    if not token:
        if not _signed_in(request):
            raise NotAuthenticated()
        return None, {}
    child, data = _child_from_token(competition, token, request)
    if child_id and str(child_id) != str(child.id):
        raise PermissionDenied("This session is for another child.")
    return child, data


def _child_board(request, competition_id) -> Competition:
    if not _signed_in(request) and not _child_token(request):
        raise NotAuthenticated()
    competition = get_object_or_404(Competition.objects.alive(), pk=competition_id)
    services.require_kids(competition)
    return competition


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
            grade=data.get("grade") or "",
            pin=data.get("pin", ""),
            weekly_goal=data.get("weekly_goal") or {},
            user_id=str(data["user"]) if data.get("user") else None,
            actor=request.user,
            pin_kind=data.get("pin_kind") or "digits",
        )
        if data.get("school_track"):
            from .school import seed_school_track

            seed_school_track(child)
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
        for field in ("age", "grade", "device_lock", "language"):
            if field in data:
                value = data[field]
                setattr(child, field, "" if field == "grade" and value is None else value)
        if "weekly_goal" in data:
            child.weekly_goal = data["weekly_goal"] or {"auto": True, "label": "Weekly goal"}
        child.save()
        services.refresh_goal(child)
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
        services.set_child_pin(
            child, ser.validated_data["pin"], ser.validated_data.get("pin_kind")
        )
        return Response({"ok": True, "has_pin": True, "pin_kind": child.pin_kind})


class ChildUnlockView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, competition_id, child_id):
        competition = _competition(competition_id)
        services.require_member(competition, request.user)
        child = get_object_or_404(
            ChildProfile, pk=child_id, participant__competition=competition
        )
        ser = UnlockSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        device_lock = data.get("device_lock", child.device_lock)
        token = services.unlock_child(
            child,
            data["pin"],
            device_lock=device_lock,
            device_id=data.get("device_id") or request.headers.get("X-Child-Device", ""),
        )
        return Response(
            {
                "child_token": token,
                "expires_in": CHILD_SESSION_MAX_AGE,
                "device_lock": bool(device_lock),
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
        track = request.query_params.get("track")
        if track in MeasureMeta.Track.values:
            qs = qs.filter(track=track)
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
            frequency=data.get("frequency", MeasureMeta.Frequency.DAILY),
            description=data.get("description", ""),
            **{key: data[key] for key in MEASURE_EXTRA_FIELDS if key in data},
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
        services.update_measure(meta, ser.validated_data)
        return Response(MeasureSerializer(meta).data)


class MeasureCopyView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, competition_id, measure_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        meta = get_object_or_404(
            MeasureMeta, pk=measure_id, category__competition=competition
        )
        child_ids = request.data.get("child_ids") if hasattr(request.data, "get") else None
        if child_ids is not None:
            check = MeasureUpdateSerializer(data={"child_ids": child_ids}, partial=True)
            check.is_valid(raise_exception=True)
            child_ids = check.validated_data["child_ids"]
        _, copy = services.copy_measure(meta, child_ids=child_ids)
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
    permission_classes = [AllowAny]

    def get(self, request, competition_id):
        competition = _child_board(request, competition_id)
        child_id = request.query_params.get("child_id")
        child, session = _session_child(request, competition, child_id)
        if child is None:
            services.require_member(competition, request.user)
            if not child_id:
                return Response({"detail": "Pass child_id or child_token."}, status=400)
            child = get_object_or_404(
                ChildProfile, pk=child_id, participant__competition=competition
            )
        return Response(
            {
                "child": ChildProfileSerializer(child).data,
                "tasks": services.todays_tasks(competition, child),
                "device_lock": bool(session.get("l")),
            }
        )


class TickCreateView(APIView):
    permission_classes = [AllowAny]

    def post(self, request, competition_id):
        competition = _child_board(request, competition_id)
        ser = TickWriteSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        child_id = request.data.get("child_id")
        child, _ = _session_child(request, competition, child_id)
        witness = None
        if child is None:
            services.require_guardian(competition, request.user)
            child = get_object_or_404(
                ChildProfile, pk=child_id, participant__competition=competition
            )
            if data.get("witnessed"):
                witness = request.user
        category = get_object_or_404(
            ScoringCategory, pk=data["category_id"], competition=competition
        )
        tick = services.submit_tick(
            child=child,
            category=category,
            note=data.get("note", ""),
            subject=data.get("subject", ""),
            client_ref=data.get("client_ref", ""),
            witness=witness,
        )
        return Response(TaskTickSerializer(tick).data, status=status.HTTP_201_CREATED)


class ChildHistoryView(APIView):
    permission_classes = [AllowAny]

    def get(self, request, competition_id, child_id):
        competition = _child_board(request, competition_id)
        child, _ = _session_child(request, competition, child_id)
        if child is None:
            services.require_member(competition, request.user)
            child = get_object_or_404(
                ChildProfile, pk=child_id, participant__competition=competition
            )
        ticks = (
            TaskTick.objects.filter(child=child)
            .select_related("child__participant", "category", "category__measure_meta", "reviewed_by")
            .order_by("-created_at")[:40]
        )
        return Response(TaskTickSerializer(ticks, many=True).data)


class ChildSessionView(APIView):
    """Small updates a child can make from their own session."""

    permission_classes = [AllowAny]

    def post(self, request, competition_id, child_id):
        competition = _child_board(request, competition_id)
        child, _ = _session_child(request, competition, child_id)
        if child is None:
            services.require_guardian(competition, request.user)
            child = get_object_or_404(
                ChildProfile, pk=child_id, participant__competition=competition
            )
        if request.data.get("celebration_seen"):
            services.mark_celebrations_seen(child)
        fields = []
        language = request.data.get("language")
        if language:
            if language not in LANGUAGES:
                raise ValidationError({"language": "Choose English, isiZulu, isiXhosa, Afrikaans or Sesotho."})
            child.language = language
            fields.append("language")
        push_token = request.data.get("push_token")
        if push_token:
            child.push_token = str(push_token)[:512]
            fields.append("push_token")
        if fields:
            child.save(update_fields=[*fields, "updated_at"])
        return Response({"ok": True, "language": child.language})


class ChildDuplicateMeasuresView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, competition_id, child_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        source = get_object_or_404(ChildProfile, pk=child_id, participant__competition=competition)
        target = get_object_or_404(
            ChildProfile, pk=request.data.get("to_child_id"), participant__competition=competition
        )
        return Response({"copied": services.duplicate_child_measures(source, target)})


class ApprovalsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, competition_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        ticks = (
            TaskTick.objects.filter(competition=competition, status=TaskTick.Status.PENDING)
            .select_related("child__participant", "category", "category__measure_meta")
            .order_by("created_at")
        )
        from django.utils import timezone

        recent = (
            TaskTick.objects.filter(
                competition=competition,
                status=TaskTick.Status.APPROVED,
                reviewed_at__gte=timezone.now() - services.RETRACT_WINDOW,
            )
            .select_related("child__participant", "category", "category__measure_meta", "reviewed_by")
            .order_by("-reviewed_at")[:20]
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
                "recent": TaskTickSerializer(recent, many=True).data,
            }
        )


class ApproveAllView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, competition_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        return Response(services.approve_all(competition, request.user))


class TickRetractView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, competition_id, tick_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        tick = get_object_or_404(TaskTick, pk=tick_id, competition=competition)
        services.retract_tick(
            tick=tick, user=request.user, reason=str(request.data.get("reason") or "")
        )
        return Response(TaskTickSerializer(tick).data)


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
        services.reject_tick(
            tick=tick, user=request.user, reason=str(request.data.get("reason") or "")
        )
        return Response(TaskTickSerializer(tick).data)


class RewardsListCreateView(APIView):
    permission_classes = [AllowAny]

    def get(self, request, competition_id):
        competition = _child_board(request, competition_id)
        child, _ = _session_child(request, competition)
        if child is None:
            services.require_member(competition, request.user)
        active_only = str(request.query_params.get("active") or "1") != "0"
        qs = Reward.objects.filter(competition=competition)
        if active_only:
            qs = qs.filter(active=True)
        return Response(RewardSerializer(qs, many=True).data)

    def post(self, request, competition_id):
        if not _signed_in(request):
            raise NotAuthenticated()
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
            max_per_week=data.get("max_per_week"),
            saving_goal=data.get("saving_goal", False),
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
        if services.reward_pricing(competition, reward.cost)["needs_saving_goal"]:
            reward.saving_goal = True
        reward.save()
        return Response(RewardSerializer(reward).data)


class RedeemView(APIView):
    permission_classes = [AllowAny]

    def post(self, request, competition_id):
        competition = _child_board(request, competition_id)
        ser = RedeemWriteSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        child_id = request.data.get("child_id")
        child, _ = _session_child(request, competition, child_id)
        if child is None:
            services.require_guardian(competition, request.user)
            child = get_object_or_404(
                ChildProfile, pk=child_id, participant__competition=competition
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
    permission_classes = [AllowAny]

    def get(self, request, competition_id, child_id):
        competition = _child_board(request, competition_id)
        child, _ = _session_child(request, competition, child_id)
        if child is None:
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
            taken_on=data.get("taken_on"),
        )
        return Response(result, status=status.HTTP_201_CREATED)


class BootstrapView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, competition_id):
        competition = _competition(competition_id)
        services.require_guardian(competition, request.user)
        services.bootstrap_kids(competition)
        band = request.data.get("band") if hasattr(request.data, "get") else None
        if band:
            services.choose_band(competition, str(band))
        return Response({"ok": True, "band": services.board_band(competition)})


class CatalogueView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, competition_id):
        competition = _competition(competition_id)
        services.require_kids(competition)
        services.require_member(competition, request.user)
        return Response(services.catalogue_payload(competition))

    def post(self, request, competition_id):
        competition = _competition(competition_id)
        services.require_kids(competition)
        services.require_guardian(competition, request.user)
        template = request.data.get("template")
        keys = request.data.get("keys") or []
        child_ids = request.data.get("child_ids")
        if child_ids is not None:
            check = MeasureUpdateSerializer(data={"child_ids": child_ids}, partial=True)
            check.is_valid(raise_exception=True)
            child_ids = services._check_child_ids(competition, check.validated_data["child_ids"])
        if template:
            if template not in catalogue.TEMPLATES:
                raise ValidationError({"template": "Choose a template."})
            entries = catalogue.TEMPLATES[template]["measures"]
        elif request.data.get("band"):
            band = str(request.data["band"])
            if band not in catalogue.BANDS:
                raise ValidationError({"band": "Choose an age band."})
            entries = catalogue.band_measures(band)
        else:
            entries = [row for row in (catalogue.catalogue_entry(str(key)) for key in keys) if row]
        if not entries:
            raise ValidationError({"keys": "Choose at least one measure."})
        added = services.add_catalogue_measures(competition, entries, child_ids=child_ids)
        services.refresh_goals(competition)
        return Response(MeasureSerializer(added, many=True).data, status=status.HTTP_201_CREATED)


class TermReportView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, competition_id):
        competition = _competition(competition_id)
        services.require_kids(competition)
        services.require_guardian(competition, request.user)
        child_id = request.query_params.get("child_id")
        child = None
        if child_id:
            child = get_object_or_404(
                ChildProfile, pk=child_id, participant__competition=competition
            )
        return Response(services.build_term_report(competition, child))
