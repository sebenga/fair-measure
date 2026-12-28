"""A team's own sheet on its profile, with an unlimited bench, linkable to fixtures."""

from __future__ import annotations

from django.db import transaction
from django.db.models import F
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import permissions
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.competitions.models import Participant, RosterMember
from apps.competitions.serializers import pending_pick_user_ids, user_is_team_admin
from apps.competitions.views import visible_competitions
from apps.core.permissions import Role, has_at_least

from .matchday import (
    BEFORE_KICKOFF,
    TAG,
    _broadcast,
    can_manage_sheet,
    can_request_substitution,
    formation_slots,
    number_layout_slots,
    save_lineup,
    team_sheet_config,
    team_sheet_minimum,
    team_sheet_starters_required,
)
from .models import FixtureLineup, FixtureSide, TeamSheet


def _squad(participant: Participant) -> dict[str, RosterMember]:
    return {
        str(member.id): member
        for member in RosterMember.objects.filter(participant=participant, is_active=True)
    }


def _formations(config: dict) -> list[dict]:
    numbered = number_layout_slots(config)
    if numbered:
        return [{"key": "numbers", "slots": numbered}]
    return [
        {"key": key, "slots": formation_slots(key, config)}
        for key in config.get("formations") or []
    ]


def _sheet_body(sheet: TeamSheet, squad: dict[str, RosterMember]) -> dict:
    starters = [row for row in sheet.starters or [] if row.get("player") in squad]
    bench = [row for row in sheet.bench or [] if row.get("player") in squad]
    captain = str(sheet.captain_id) if sheet.captain_id else None
    if captain and not any(row["player"] == captain for row in starters):
        captain = None
    return {"formation": sheet.formation, "captain": captain, "starters": starters, "bench": bench}


def _fixture_row(side: FixtureSide, sheet: TeamSheet | None, user) -> dict:
    fixture = side.fixture
    lineup = getattr(side, "lineup", None)
    opponents = [other.participant.name for other in fixture.sides.all() if other.id != side.id]
    return {
        "fixture_id": str(fixture.id),
        "side_id": str(side.id),
        "label": fixture.label,
        "round_number": fixture.round_number,
        "opponent": ", ".join(opponents),
        "scheduled_at": fixture.scheduled_at.isoformat() if fixture.scheduled_at else None,
        "status": fixture.status,
        "has_lineup": lineup is not None,
        "linked": bool(sheet and lineup and lineup.team_sheet_id == sheet.id),
        "can_link": fixture.status in BEFORE_KICKOFF and can_manage_sheet(fixture, side, user),
    }


def _payload(
    participant: Participant, config: dict, user, warnings: list[str] | None = None
) -> dict:
    sheet = TeamSheet.objects.filter(participant=participant).first()
    squad = _squad(participant)
    sides = (
        FixtureSide.objects.filter(
            participant=participant, fixture__competition=participant.competition
        )
        .select_related("fixture", "fixture__competition", "participant", "lineup")
        .prefetch_related("fixture__sides__participant")
        .order_by(F("fixture__scheduled_at").asc(nulls_last=True), "fixture__created_at")
    )
    fixtures = []
    substitution_fixtures = []
    for side in sides:
        lineup = getattr(side, "lineup", None)
        linked = bool(sheet and lineup and lineup.team_sheet_id == sheet.id)
        if linked or side.fixture.status in BEFORE_KICKOFF:
            fixtures.append(_fixture_row(side, sheet, user))
        if lineup and can_request_substitution(side.fixture, side, user):
            substitution_fixtures.append(_fixture_row(side, sheet, user))
    substitution_fixtures.sort(key=lambda row: row["status"] != "live")
    return {
        "enabled": True,
        "config": {
            "starters": config.get("starters"),
            "starters_required": team_sheet_starters_required(config),
            "min_personnel": team_sheet_minimum(config),
            "number_layout": config.get("number_layout") or "",
            "starter_numbers": list(config.get("starter_numbers") or []),
            "bench_numbers": list(config.get("bench_numbers") or []),
        },
        "formations": _formations(config),
        "sheet": None
        if sheet is None
        else {**_sheet_body(sheet, squad), "updated_at": sheet.updated_at.isoformat()},
        "fixtures": fixtures,
        "substitution_fixtures": substitution_fixtures,
        "warnings": warnings or [],
    }


def _error_text(exc: ValidationError) -> str:
    detail = exc.detail
    if isinstance(detail, dict):
        detail = next(iter(detail.values()), "")
    if isinstance(detail, list):
        detail = detail[0] if detail else ""
    return str(detail)


def _fixture_name(side: FixtureSide) -> str:
    fixture = side.fixture
    opponents = ", ".join(
        other.participant.name
        for other in fixture.sides.select_related("participant")
        if other.id != side.id
    )
    return f"vs {opponents}" if opponents else (fixture.label or "the fixture")


def _clean_draft(participant: Participant, config: dict, data) -> dict:
    formation = str(data.get("formation") or "").strip()[:40]
    numbered = number_layout_slots(config)
    if numbered:
        formation = "numbers"
    elif config.get("formations") and formation and formation not in config["formations"]:
        raise ValidationError({"formation": "Choose one of this competition's formations."})
    slots = numbered or formation_slots(formation, config)

    squad = _squad(participant)
    awaiting = pending_pick_user_ids(participant)
    seen: set[str] = set()
    numbers: set[int] = set()
    taken: set[int] = set()

    def rows(key: str) -> list:
        value = data.get(key) or []
        if not isinstance(value, list) or any(not isinstance(row, dict) for row in value):
            raise ValidationError({key: "Send a list of players."})
        return value

    def clean(row: dict, role: str) -> dict:
        player_id = str(row.get("player") or "")
        member = squad.get(player_id)
        if member is None:
            raise ValidationError({role: "Pick players from this team's squad."})
        if player_id in seen:
            raise ValidationError({role: f"{member.name} is named twice."})
        if member.user_id and member.user_id in awaiting:
            raise ValidationError(
                {
                    role: f"{member.name} must accept their invite before they can be named on the team sheet."
                }
            )
        if member.availability != RosterMember.Availability.AVAILABLE:
            label = dict(RosterMember.Availability.choices).get(
                member.availability, member.availability
            )
            raise ValidationError(
                {role: f"{member.name} is {str(label).lower()} and cannot be named."}
            )
        seen.add(player_id)
        number = row.get("number")
        if number in ("", None):
            raise ValidationError({role: "Give every player on the team sheet a shirt number."})
        try:
            number = int(number)
        except (TypeError, ValueError) as exc:
            raise ValidationError({role: "Shirt numbers are whole numbers."}) from exc
        if number < 0:
            raise ValidationError({role: "Shirt numbers cannot be negative."})
        if number in numbers:
            raise ValidationError({role: "Two players have the same shirt number."})
        numbers.add(number)
        entry = {"player": player_id, "number": number}
        if role == "starters":
            slot = row.get("slot")
            if slot in ("", None):
                slot = None
            else:
                try:
                    slot = int(slot)
                except (TypeError, ValueError) as exc:
                    raise ValidationError({role: "Unknown position."}) from exc
                if slots and not 0 <= slot < len(slots):
                    raise ValidationError({role: "That position is not on the team sheet."})
                if slot in taken:
                    raise ValidationError({role: "Two players are in the same position."})
                taken.add(slot)
            entry["slot"] = slot
        return entry

    starters = [clean(row, "starters") for row in rows("starters")]
    bench = [clean(row, "bench") for row in rows("bench")]
    limit = config.get("starters")
    if limit and len(starters) > int(limit):
        raise ValidationError({"starters": f"Name at most {limit} starters."})
    captain_id = str(data.get("captain") or "")
    captain = None
    if captain_id:
        if not any(row["player"] == captain_id for row in starters):
            raise ValidationError({"captain": "The captain must be in the starting line-up."})
        captain = squad[captain_id]
    return {"formation": formation, "captain": captain, "starters": starters, "bench": bench}


class _TeamSheetView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def _team(self, request: Request, competition_pk, participant_pk) -> Participant:
        participant = get_object_or_404(
            Participant.objects.select_related("competition"),
            pk=participant_pk,
            competition_id=competition_pk,
            competition__in=visible_competitions(request.user),
        )
        if not (
            has_at_least(participant.competition, request.user, Role.ADMIN)
            or user_is_team_admin(participant, request.user)
        ):
            raise PermissionDenied(
                "Only this team's admins or a competition admin can manage its team sheet."
            )
        return participant

    def _config(self, participant: Participant) -> dict:
        config = team_sheet_config(participant.competition)
        if config is None or participant.kind != Participant.Kind.TEAM:
            raise ValidationError("This entrant does not use team sheets.")
        return config


class ProfileTeamSheetView(_TeamSheetView):
    @extend_schema(
        tags=TAG, summary="A team's own sheet and the fixtures it can link to", responses=dict
    )
    def get(self, request: Request, competition_pk, participant_pk) -> Response:
        participant = self._team(request, competition_pk, participant_pk)
        config = team_sheet_config(participant.competition)
        if config is None or participant.kind != Participant.Kind.TEAM:
            return Response({"enabled": False})
        return Response(_payload(participant, config, request.user))

    @extend_schema(
        tags=TAG,
        summary="Save a team's own sheet",
        description=(
            "Body: {formation, captain, starters: [{player, slot, number}], bench: [{player, number}]}. "
            "The bench is unlimited. Linked fixtures that have not kicked off are updated too."
        ),
        request=dict,
        responses=dict,
    )
    def put(self, request: Request, competition_pk, participant_pk) -> Response:
        participant = self._team(request, competition_pk, participant_pk)
        config = self._config(participant)
        draft = _clean_draft(participant, config, request.data)
        with transaction.atomic():
            sheet, _ = TeamSheet.objects.update_or_create(
                participant=participant, defaults={**draft, "updated_by": request.user}
            )
        warnings: list[str] = []
        body = _sheet_body(sheet, _squad(participant))
        linked = sheet.lineups.filter(fixture__status__in=BEFORE_KICKOFF).select_related(
            "fixture", "fixture__competition", "side", "side__participant"
        )
        for lineup in linked:
            if not can_manage_sheet(lineup.fixture, lineup.side, request.user):
                continue
            try:
                save_lineup(
                    lineup.fixture, lineup.side, config, body, request.user, team_sheet=sheet
                )
            except ValidationError as exc:
                warnings.append(f"{_fixture_name(lineup.side)} was not updated: {_error_text(exc)}")
                continue
            _broadcast(lineup.fixture)
        return Response(_payload(participant, config, request.user, warnings))


class ProfileTeamSheetLinkView(_TeamSheetView):
    def _side(self, participant: Participant, fixture_pk) -> FixtureSide:
        return get_object_or_404(
            FixtureSide.objects.select_related("fixture", "fixture__competition", "participant"),
            participant=participant,
            fixture_id=fixture_pk,
            fixture__competition=participant.competition,
        )

    @extend_schema(
        tags=TAG, summary="Link a team's sheet to a fixture", request=None, responses=dict
    )
    def post(self, request: Request, competition_pk, participant_pk, fixture_pk) -> Response:
        participant = self._team(request, competition_pk, participant_pk)
        config = self._config(participant)
        side = self._side(participant, fixture_pk)
        sheet = TeamSheet.objects.filter(participant=participant).first()
        if sheet is None:
            raise ValidationError("Save the team sheet before linking it to a fixture.")
        if side.fixture.status not in BEFORE_KICKOFF:
            raise ValidationError("A team sheet can only be linked before kickoff.")
        if not can_manage_sheet(side.fixture, side, request.user):
            raise PermissionDenied("You cannot change this team's sheet for that fixture.")
        body = _sheet_body(sheet, _squad(participant))
        save_lineup(side.fixture, side, config, body, request.user, team_sheet=sheet)
        _broadcast(side.fixture)
        return Response(_payload(participant, config, request.user))

    @extend_schema(tags=TAG, summary="Unlink a team's sheet from a fixture", responses=dict)
    def delete(self, request: Request, competition_pk, participant_pk, fixture_pk) -> Response:
        participant = self._team(request, competition_pk, participant_pk)
        config = self._config(participant)
        side = self._side(participant, fixture_pk)
        FixtureLineup.objects.filter(side=side, team_sheet__participant=participant).update(
            team_sheet=None
        )
        _broadcast(side.fixture)
        return Response(_payload(participant, config, request.user))
