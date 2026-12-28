"""School track API for parents and the scoped witness API."""

from __future__ import annotations

from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.competitions.models import Competition
from apps.core.permissions import Role, has_at_least

from . import school, services, witness
from . import school_calendar as cal
from .models import ChildProfile, SchoolWitness, SupportFlag
from .views import _child_board, _session_child
from .witness_auth import witness_token


def _guardian_child(request, competition_id, child_id) -> ChildProfile:
    competition = get_object_or_404(Competition.objects.alive(), pk=competition_id)
    services.require_kids(competition)
    services.require_guardian(competition, request.user)
    return get_object_or_404(
        ChildProfile.objects.select_related("participant__competition"),
        pk=child_id, participant__competition=competition,
    )


def _term(request) -> cal.Term:
    term = cal.find_term(request.query_params.get("term"), timezone.localdate())
    if term is None:
        raise ValidationError({"term": "Use a term such as 2026-T1."})
    return term


def _data(request) -> dict:
    return request.data if hasattr(request.data, "get") else {}


# --- Parent side -------------------------------------------------------------------


class SchoolTrackView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, competition_id, child_id):
        return Response(school.catalogue_payload(_guardian_child(request, competition_id, child_id)))

    def post(self, request, competition_id, child_id):
        child = _guardian_child(request, competition_id, child_id)
        extra = _data(request).get("extra_mural")
        if extra is not None and not isinstance(extra, list):
            raise ValidationError({"extra_mural": "Send a list of activities."})
        school.seed_school_track(child, [str(key) for key in extra] if extra is not None else None)
        return Response(school.catalogue_payload(child), status=status.HTTP_201_CREATED)

    def patch(self, request, competition_id, child_id):
        child = _guardian_child(request, competition_id, child_id)
        data = _data(request)
        if "activity" in data:
            school.set_extra_mural(child, str(data["activity"]), bool(data.get("on", True)))
        if "assessment_window" in data:
            school.raise_assessment_window(child, bool(data["assessment_window"]))
        if "measure" in data:
            school.adjust_measure(child, data["measure"], str(data.get("action") or ""), data.get("points"))
        return Response(school.catalogue_payload(child))


class InviteSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=SchoolWitness.Role.choices, default="teacher")
    label = serializers.CharField(required=False, allow_blank=True, max_length=80)
    subject = serializers.CharField(required=False, allow_blank=True, max_length=80)
    expires_at = serializers.DateTimeField(required=False, allow_null=True)


class WitnessInvitesView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, competition_id, child_id):
        child = _guardian_child(request, competition_id, child_id)
        return Response(witness.activity(child)["witnesses"])

    def post(self, request, competition_id, child_id):
        child = _guardian_child(request, competition_id, child_id)
        ser = InviteSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        return Response(witness.invite(child, user=request.user, **ser.validated_data),
                        status=status.HTTP_201_CREATED)


class WitnessInviteDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, competition_id, child_id, invite_id):
        child = _guardian_child(request, competition_id, child_id)
        witness.revoke(get_object_or_404(SchoolWitness, pk=invite_id, child=child))
        return Response(status=status.HTTP_204_NO_CONTENT)


class WitnessActivityView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, competition_id, child_id):
        return Response(witness.activity(_guardian_child(request, competition_id, child_id)))


class SupportFlagResolveView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, competition_id, child_id, flag_id):
        child = _guardian_child(request, competition_id, child_id)
        flag = get_object_or_404(SupportFlag, pk=flag_id, child=child)
        flag.resolved_at = timezone.now()
        flag.save(update_fields=["resolved_at", "updated_at"])
        return Response(school.flag_payload(flag))


class SchoolReportView(APIView):
    permission_classes = [AllowAny]

    def get(self, request, competition_id):
        competition = _child_board(request, competition_id)
        child_id = request.query_params.get("child_id")
        child, _ = _session_child(request, competition, child_id)
        guardian = False
        if child is None:
            services.require_member(competition, request.user)
            if not child_id:
                raise ValidationError({"child_id": "Choose a child."})
            child = get_object_or_404(
                ChildProfile.objects.select_related("participant__competition"),
                pk=child_id, participant__competition=competition,
            )
            guardian = has_at_least(competition, request.user, Role.ADMIN)
            if not guardian and child.participant.managed_by_id != request.user.id:
                raise PermissionDenied("Only a parent can open this report.")
        if not child.school_track:
            raise ValidationError({"school_track": "This child has no school track yet."})
        shared = str(request.query_params.get("shared") or "") in {"1", "true"}
        report = school.school_report(child, _term(request), include_flags=guardian and not shared)
        return Response(school.strip_witness_ids(report))


# --- Witness side ------------------------------------------------------------------


class _WitnessView(APIView):
    authentication_classes: list = []
    permission_classes = [AllowAny]

    def token(self, request) -> str:
        token = witness_token(request)
        if not token or not witness.sessions_for(token).exists():
            raise PermissionDenied("Witness access has ended. Ask the parent for a new invite.")
        return token

    def scoped(self, request, child_id) -> SchoolWitness:
        return witness.scoped(self.token(request), child_id)


class AcceptSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=80)
    email = serializers.EmailField(required=False, allow_blank=True)


class WitnessInvitePreviewView(_WitnessView):
    def get(self, request, code):
        return Response(witness.invite_preview(code))


class WitnessAcceptView(_WitnessView):
    def post(self, request, code):
        ser = AcceptSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        return Response(
            witness.accept(code, existing_token=witness_token(request), **ser.validated_data),
            status=status.HTTP_201_CREATED,
        )


class WitnessChildrenView(_WitnessView):
    def get(self, request):
        rows = witness.sessions_for(self.token(request)).order_by("created_at")
        seen, cards = set(), []
        for row in rows:
            if row.child_id not in seen:
                seen.add(row.child_id)
                cards.append(witness.child_card(row))
        return Response(cards)


class WitnessMeasuresView(_WitnessView):
    def get(self, request, child_id):
        row = self.scoped(request, child_id)
        today = timezone.localdate()
        return Response({
            **witness.child_card(row),
            "measures": witness.measures_for(row),
            "notes": witness.own_notes(row),
            "notices": witness.notices(row),
            "extra_mural": school.extra_mural_choices(row.child),
            "in_term": cal.in_term(today),
            "assessment_window": cal.in_assessment_window(today, row.child.assessment_window_until),
            "flag_kinds": [{"key": key, "label": label} for key, label in SupportFlag.Kind.choices],
            "terms": cal.available_terms(today),
        })


class WitnessTickSerializer(serializers.Serializer):
    measure_id = serializers.UUIDField()
    note = serializers.CharField(required=False, allow_blank=True, max_length=280)
    subject = serializers.CharField(required=False, allow_blank=True, max_length=80)


class WitnessTickView(_WitnessView):
    def post(self, request, child_id):
        row = self.scoped(request, child_id)
        ser = WitnessTickSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        tick = witness.tick(row, data["measure_id"], data.get("note", ""), data.get("subject", ""))
        return Response({
            "id": str(tick.id),
            "status": tick.status,
            "approved_by": tick.approved_by,
            "witness_label": tick.witness_label,
            "awarded": services._fmt(tick.awarded),
            "measure": tick.category.name,
        }, status=status.HTTP_201_CREATED)


class ExcuseSerializer(serializers.Serializer):
    measure_id = serializers.UUIDField()
    reason = serializers.CharField(max_length=280)
    day = serializers.DateField(required=False)


class WitnessExcuseView(_WitnessView):
    def post(self, request, child_id):
        row = self.scoped(request, child_id)
        ser = ExcuseSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        excuse = witness.excuse(row, data["measure_id"], data["reason"], data.get("day"))
        return Response({"id": str(excuse.id), "day": excuse.day.isoformat(),
                         "reason": excuse.reason}, status=status.HTTP_201_CREATED)


class WitnessFlagView(_WitnessView):
    def post(self, request, child_id):
        row = self.scoped(request, child_id)
        data = _data(request)
        flag = witness.flag(row, str(data.get("kind") or ""), str(data.get("note") or ""))
        return Response({"id": str(flag.id), "kind": flag.kind, "note": flag.note,
                         "created_at": flag.created_at.isoformat()},
                        status=status.HTTP_201_CREATED)


class WitnessSettingsView(_WitnessView):
    """The witness can open an assessment window or pick an extra-mural activity."""

    def post(self, request, child_id):
        row = self.scoped(request, child_id)
        data = _data(request)
        if "assessment_window" in data:
            school.raise_assessment_window(row.child, bool(data["assessment_window"]))
        if "activity" in data:
            school.set_extra_mural(row.child, str(data["activity"]), bool(data.get("on", True)))
        today = timezone.localdate()
        return Response({
            "assessment_window": cal.in_assessment_window(today, row.child.assessment_window_until),
            "extra_mural": school.extra_mural_choices(row.child),
        })


class WitnessReportView(_WitnessView):
    def get(self, request, child_id):
        row = self.scoped(request, child_id)
        return Response(witness.report(row, _term(request)))
