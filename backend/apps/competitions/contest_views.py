"""Scoring stages, creative entries, judging panels and the weighted results table.

Permissions, per action:

* Stage list / detail and the results table — anyone who can read the competition
  (private boards stay members-only through ``visible_competitions``).
* Stage create / edit / open / close / judges / overrides / results preview — admins.
* Scorecards — the stage's appointed judges score; admins see progress and cards.
* Entries — approved entries are visible to readers; entrants see their own at any
  status; entrants (or admins on their behalf) submit; admins moderate.
"""

from __future__ import annotations

from decimal import Decimal, InvalidOperation

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Max, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.utils.text import slugify
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import serializers, status
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated, IsAuthenticatedOrReadOnly
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.bus import competition_room, publish_event
from apps.core.permissions import Role, has_at_least

from . import contest
from .models import (
    Competition,
    Entry,
    JudgeScore,
    Membership,
    Participant,
    RosterMember,
    ScoringCategory,
    ScoringStage,
    Stage,
    StageJudge,
    StageResultOverride,
    TeamAdmin,
    VotingRound,
)
from .presets import scoring_is_locked
from .views import CompetitionScopedViewSet, visible_competitions

User = get_user_model()
TAG = ["Contest"]
MAX_SCORECARD_ITEMS = 20
MAX_STAGES = 12
ENTRY_TYPES = ("none", "image", "video", "audio", "text", "link")
MEDIA_ENTRY_TYPES = {"image", "video", "audio"}


def is_admin(competition: Competition, user) -> bool:
    return has_at_least(competition, user, Role.ADMIN)


def user_participant_ids(competition: Competition, user) -> set[str]:
    """Entrants this person speaks for: managed profiles, roster places and team admin roles."""

    if not user or not user.is_authenticated:
        return set()
    ids = set(
        Participant.objects.filter(competition=competition, managed_by=user).values_list(
            "id", flat=True
        )
    )
    ids |= set(
        RosterMember.objects.filter(
            participant__competition=competition, user=user, is_active=True
        ).values_list("participant_id", flat=True)
    )
    ids |= set(
        TeamAdmin.objects.filter(participant__competition=competition, user=user).values_list(
            "participant_id", flat=True
        )
    )
    return {str(pk) for pk in ids}


def is_judge(stage: ScoringStage, user) -> bool:
    return bool(user and user.is_authenticated) and stage.judges.filter(user=user).exists()


def blind_for(competition: Competition, user) -> bool:
    """True while this person judges a blind stage that has not closed."""

    if not user or not user.is_authenticated:
        return False
    return StageJudge.objects.filter(
        user=user,
        stage__competition=competition,
        stage__blind=True,
    ).exclude(stage__status=ScoringStage.Status.CLOSED).exists()


def entries_locked(competition: Competition) -> str | None:
    """Why entries can no longer change, or None while they still can."""

    raw = (competition.settings_json or {}).get("entry_deadline")
    deadline = parse_datetime(str(raw)) if raw else None
    if deadline is not None and timezone.is_naive(deadline):
        deadline = timezone.make_aware(deadline)
    if deadline is not None and timezone.now() > deadline:
        return "The entry deadline has passed."
    first = ScoringStage.objects.filter(competition=competition).order_by("display_order").first()
    if first is not None and first.status == ScoringStage.Status.CLOSED:
        return f"{first.name} has closed, so entries are final."
    return None


def entries_per_entrant(competition: Competition) -> int:
    try:
        value = int((competition.settings_json or {}).get("entries_per_entrant") or 1)
    except (TypeError, ValueError):
        value = 1
    return max(1, min(value, 20))


def moderation_on(competition: Competition) -> bool:
    return bool((competition.settings_json or {}).get("entry_moderation", True))


def normalize_contest_settings(settings: dict, *, is_private: bool) -> None:
    """Validate the contest keys on settings_json in place."""

    if "entry_type" in settings:
        if settings["entry_type"] in (None, ""):
            settings["entry_type"] = "none"
        if settings["entry_type"] not in ENTRY_TYPES:
            raise ValidationError({"entry_type": f"Use one of: {', '.join(ENTRY_TYPES)}."})
    if "entries_per_entrant" in settings:
        try:
            value = int(settings["entries_per_entrant"])
        except (TypeError, ValueError):
            raise ValidationError({"entries_per_entrant": "Use a whole number from 1 to 20."})
        if not 1 <= value <= 20:
            raise ValidationError({"entries_per_entrant": "Use a whole number from 1 to 20."})
        settings["entries_per_entrant"] = value
    if settings.get("entry_deadline"):
        if parse_datetime(str(settings["entry_deadline"])) is None:
            raise ValidationError({"entry_deadline": "Use an ISO date and time."})
    if "entry_moderation" in settings:
        settings["entry_moderation"] = bool(settings["entry_moderation"])
    if "blend_weights" in settings:
        raw = settings["blend_weights"]
        if raw in (None, {}, ""):
            settings.pop("blend_weights")
        else:
            if not isinstance(raw, dict):
                raise ValidationError({"blend_weights": "Send {criteria, votes} weights."})
            clean = {}
            for key in ("criteria", "votes"):
                try:
                    clean[key] = float(Decimal(str(raw.get(key, 0))))
                except (InvalidOperation, ValueError):
                    raise ValidationError({"blend_weights": f"{key} must be a number."})
                if clean[key] < 0 or clean[key] > 1000:
                    raise ValidationError({"blend_weights": f"{key} must be 0 to 1000."})
            if clean["criteria"] + clean["votes"] <= 0:
                raise ValidationError({"blend_weights": "At least one weight must be above 0."})
            settings["blend_weights"] = clean


# --- Stages -------------------------------------------------------------------


def _clean_scorecard(raw) -> list[dict]:
    if raw in (None, ""):
        return []
    if not isinstance(raw, list):
        raise serializers.ValidationError("Send a list of scorecard criteria.")
    if len(raw) > MAX_SCORECARD_ITEMS:
        raise serializers.ValidationError(f"Use at most {MAX_SCORECARD_ITEMS} criteria.")
    cleaned, seen = [], set()
    for index, item in enumerate(raw):
        if not isinstance(item, dict):
            raise serializers.ValidationError(f"Criterion {index + 1} must be an object.")
        label = str(item.get("label") or "").strip()[:80]
        if not label:
            raise serializers.ValidationError(f"Criterion {index + 1} needs a label.")
        key = slugify(str(item.get("key") or label))[:40] or f"c{index + 1}"
        base, counter = key, 2
        while key in seen:
            key = f"{base}-{counter}"
            counter += 1
        seen.add(key)
        try:
            low = Decimal(str(item.get("min", 0)))
            high = Decimal(str(item.get("max", 10)))
            weight = Decimal(str(item.get("weight", 1)))
        except (InvalidOperation, ValueError):
            raise serializers.ValidationError(f"{label}: min, max and weight must be numbers.")
        if high <= low:
            raise serializers.ValidationError(f"{label}: max must be above min.")
        if weight < 0 or weight > 100:
            raise serializers.ValidationError(f"{label}: weight must be 0 to 100.")
        cleaned.append(
            {
                "key": key,
                "label": label,
                "min": float(low),
                "max": float(high),
                "weight": float(weight),
                "comment": bool(item.get("comment", True)),
            }
        )
    return cleaned


def _clean_voting(raw, competition: Competition) -> dict:
    from .voting import VOTES_PER_MEMBER_MAX, VOTES_PER_MEMBER_MIN

    if raw in (None, ""):
        return {}
    if not isinstance(raw, dict):
        raise serializers.ValidationError("Send voting settings as an object.")
    out = {}
    if raw.get("votes_per_member") not in (None, ""):
        try:
            value = int(raw["votes_per_member"])
        except (TypeError, ValueError):
            raise serializers.ValidationError("Votes per member must be a whole number.")
        if not VOTES_PER_MEMBER_MIN <= value <= VOTES_PER_MEMBER_MAX:
            raise serializers.ValidationError(
                f"Votes per member must be {VOTES_PER_MEMBER_MIN} to {VOTES_PER_MEMBER_MAX}."
            )
        out["votes_per_member"] = value
    if raw.get("visibility") not in (None, ""):
        if raw["visibility"] not in (VotingRound.Visibility.SECRET, VotingRound.Visibility.VISIBLE):
            raise serializers.ValidationError("Visibility is secret or visible.")
        out["visibility"] = raw["visibility"]
    if raw.get("open_to") not in (None, ""):
        if raw["open_to"] not in ("members", "public"):
            raise serializers.ValidationError("Voting is open to members or public.")
        out["open_to"] = "members" if competition.is_private else raw["open_to"]
    return out


class ScoringStageSerializer(serializers.ModelSerializer):
    categories = serializers.PrimaryKeyRelatedField(
        many=True, queryset=ScoringCategory.objects.all(), required=False
    )
    fixture_stage = serializers.PrimaryKeyRelatedField(
        queryset=Stage.objects.all(), required=False, allow_null=True
    )
    judges = serializers.SerializerMethodField()
    is_judge = serializers.SerializerMethodField()
    progress = serializers.SerializerMethodField()
    voting_round_count = serializers.SerializerMethodField()

    class Meta:
        model = ScoringStage
        fields = [
            "id",
            "name",
            "display_order",
            "mode",
            "status",
            "weight",
            "advances_count",
            "categories",
            "criteria_weights",
            "voting",
            "scorecard",
            "rollup",
            "blind",
            "hide_judges",
            "fixture_stage",
            "advanced_participant_ids",
            "opened_at",
            "closed_at",
            "judges",
            "is_judge",
            "progress",
            "voting_round_count",
        ]
        read_only_fields = [
            "status",
            "advanced_participant_ids",
            "opened_at",
            "closed_at",
        ]

    def _viewer(self):
        request = self.context.get("request")
        return getattr(request, "user", None)

    def get_judges(self, obj: ScoringStage) -> list[dict]:
        user = self._viewer()
        competition = obj.competition
        if not is_admin(competition, user) and obj.hide_judges and obj.status != obj.Status.CLOSED:
            return []
        return [
            {
                "user_id": str(row.user_id),
                "display_name": getattr(row.user, "display_name", "") or row.user.email.split("@")[0],
            }
            for row in obj.judges.select_related("user")
        ]

    def get_is_judge(self, obj: ScoringStage) -> bool:
        return is_judge(obj, self._viewer())

    def get_progress(self, obj: ScoringStage) -> dict | None:
        if obj.mode != ScoringStage.Mode.PANEL:
            return None
        user = self._viewer()
        if not (is_admin(obj.competition, user) or is_judge(obj, user)):
            return None
        return contest.judging_progress(obj)

    def get_voting_round_count(self, obj: ScoringStage) -> int:
        return obj.voting_rounds.count()

    def validate_scorecard(self, value):
        return _clean_scorecard(value)

    def validate_voting(self, value):
        return _clean_voting(value, self.context["competition"])

    def validate_criteria_weights(self, value):
        if value in (None, ""):
            return {}
        if not isinstance(value, dict):
            raise serializers.ValidationError("Send criterion code → weight.")
        out = {}
        for code, weight in value.items():
            try:
                number = float(Decimal(str(weight)))
            except (InvalidOperation, ValueError):
                raise serializers.ValidationError(f"{code}: weight must be a number.")
            if number < 0 or number > 100:
                raise serializers.ValidationError(f"{code}: weight must be 0 to 100.")
            out[str(code)[:60]] = number
        return out

    def validate_weight(self, value):
        if value < 0 or value > 1000:
            raise serializers.ValidationError("Stage weight must be 0 to 1000.")
        return value

    def validate_categories(self, value):
        competition = self.context["competition"]
        if any(category.competition_id != competition.id for category in value):
            raise serializers.ValidationError("Pick measures from this competition.")
        return value

    def validate_fixture_stage(self, value):
        if value is not None and value.competition_id != self.context["competition"].id:
            raise serializers.ValidationError("Pick a phase from this competition.")
        return value

    def validate(self, attrs):
        instance = self.instance
        mode = attrs.get("mode", getattr(instance, "mode", ScoringStage.Mode.CRITERIA))
        if instance is not None and "mode" in attrs and attrs["mode"] != instance.mode:
            if instance.status != ScoringStage.Status.UPCOMING:
                raise serializers.ValidationError(
                    {"mode": "Change the scoring mode before the stage opens."}
                )
        if instance is not None and "scorecard" in attrs and instance.judge_scores.exists():
            old = {item["key"] for item in instance.scorecard or []}
            new = {item["key"] for item in attrs["scorecard"]}
            if old != new:
                raise serializers.ValidationError(
                    {"scorecard": "Judges have scored already. Keep the same criteria."}
                )
        if mode == ScoringStage.Mode.MATCHES and not attrs.get(
            "fixture_stage", getattr(instance, "fixture_stage", None)
        ):
            competition = self.context["competition"]
            first = competition.stages.order_by("display_order").first()
            if first is None:
                raise serializers.ValidationError(
                    {"fixture_stage": "Create fixtures first, then link this stage to them."}
                )
            attrs["fixture_stage"] = first
        return attrs


def _announce(competition: Competition, event: str, payload: dict) -> None:
    publish_event(
        event,
        {"competition_id": str(competition.id), **payload},
        [competition_room(competition.id)],
    )


def _enable_voting(competition: Competition, stage: ScoringStage) -> None:
    """A vote stage needs ballots, so switch voting on for the board."""

    if stage.mode != ScoringStage.Mode.VOTE:
        return
    settings = dict(competition.settings_json or {})
    if settings.get("points_by_voting") is True:
        return
    settings["points_by_voting"] = True
    if competition.is_private:
        settings["voting_open_to"] = "members"
    competition.settings_json = settings
    competition.save(update_fields=["settings_json", "updated_at"])


def _stage_target_payload(
    stage: ScoringStage, participant: Participant, entry: Entry | None, *, blind: bool, index: int
) -> dict:
    if entry is not None:
        label = contest.blind_label(entry)
        payload = {
            "target_id": str(entry.id),
            "entry_id": str(entry.id),
            "label": label,
            "title": entry.title,
            "description": entry.description,
            "kind": entry.kind,
            "media_url": entry.media.url if entry.media else "",
            "thumbnail_url": entry.media.thumbnail_url if entry.media else "",
            "text_body": entry.text_body,
            "link_url": entry.link_url,
        }
    else:
        letters = contest.blind_label(Entry(number=index)).replace("Entry", "Entrant")
        payload = {
            "target_id": str(participant.id),
            "entry_id": None,
            "label": letters,
            "title": "",
            "description": "",
            "kind": "",
            "media_url": "",
            "thumbnail_url": "",
            "text_body": "",
            "link_url": "",
        }
    if blind:
        payload["participant_id"] = None
        payload["participant_name"] = None
    else:
        payload["participant_id"] = str(participant.id)
        payload["participant_name"] = participant.name
        if entry is None:
            payload["label"] = participant.name
    return payload


def _card_payload(card: JudgeScore | None) -> dict | None:
    if card is None:
        return None
    return {
        "marks": card.marks,
        "comments": card.comments,
        "comment": card.comment,
        "updated_at": card.updated_at.isoformat(),
    }


@extend_schema_view(
    list=extend_schema(tags=TAG, summary="List scoring stages"),
    retrieve=extend_schema(tags=TAG, summary="Get a scoring stage"),
    create=extend_schema(tags=TAG, summary="Add a scoring stage"),
    partial_update=extend_schema(tags=TAG, summary="Update a scoring stage"),
    destroy=extend_schema(tags=TAG, summary="Delete a scoring stage"),
)
class ScoringStageViewSet(CompetitionScopedViewSet):
    queryset = ScoringStage.objects.prefetch_related("categories")
    serializer_class = ScoringStageSerializer
    basename = "scoring_stage"
    http_method_names = ["get", "post", "patch", "put", "delete"]

    def _assert_editable(self) -> None:
        competition = self.get_competition()
        if scoring_is_locked(competition):
            raise PermissionDenied("This preset locks scoring, so it cannot have custom stages.")

    def perform_create(self, serializer) -> None:
        self._assert_can_write()
        self._assert_editable()
        competition = self.get_competition()
        if competition.scoring_stages.count() >= MAX_STAGES:
            raise ValidationError({"stages": f"Use at most {MAX_STAGES} stages."})
        if "display_order" not in serializer.validated_data:
            top = competition.scoring_stages.aggregate(top=Max("display_order"))["top"]
            serializer.validated_data["display_order"] = (top or 0) + 1 if top is not None else 0
        serializer.save(competition=competition)
        _enable_voting(competition, serializer.instance)
        self._announce("created", serializer.instance)

    def perform_update(self, serializer) -> None:
        self._assert_editable()
        super().perform_update(serializer)
        _enable_voting(serializer.instance.competition, serializer.instance)

    def perform_destroy(self, instance: ScoringStage) -> None:
        self._assert_can_write()
        if instance.judge_scores.exists() or instance.voting_rounds.exists():
            raise ValidationError(
                {"stage": "This stage already has ballots or judge marks. Close it instead."}
            )
        instance.delete()

    def _stage(self, pk) -> ScoringStage:
        return get_object_or_404(ScoringStage, pk=pk, competition=self.get_competition())

    def _respond(self, stage: ScoringStage, code=status.HTTP_200_OK) -> Response:
        stage.refresh_from_db()
        return Response(self.get_serializer(stage).data, status=code)

    @extend_schema(tags=TAG, summary="Open a stage for scoring, voting or judging")
    @action(detail=True, methods=["post"])
    def open(self, request: Request, competition_pk=None, pk=None) -> Response:
        self._assert_can_write()
        stage = self._stage(pk)
        if stage.status == ScoringStage.Status.OPEN:
            return self._respond(stage)
        if stage.mode == ScoringStage.Mode.PANEL:
            if not stage.scorecard:
                raise ValidationError({"scorecard": "Add at least one scorecard criterion first."})
            if not stage.judges.exists():
                raise ValidationError({"judges": "Appoint at least one judge first."})
        stage.status = ScoringStage.Status.OPEN
        stage.opened_at = timezone.now()
        stage.closed_at = None
        stage.advanced_participant_ids = []
        stage.save(update_fields=["status", "opened_at", "closed_at", "advanced_participant_ids", "updated_at"])
        _announce(stage.competition, "contest.stage_opened", {"stage_id": str(stage.id)})
        return self._respond(stage)

    @extend_schema(tags=TAG, summary="Close a stage and record who advances")
    @action(detail=True, methods=["post"])
    def close(self, request: Request, competition_pk=None, pk=None) -> Response:
        self._assert_can_write()
        stage = self._stage(pk)
        if stage.status == ScoringStage.Status.CLOSED:
            return self._respond(stage)
        if stage.voting_rounds.filter(status=VotingRound.Status.OPEN).exists():
            raise ValidationError({"stage": "Close this stage's open ballots first."})
        stage.status = ScoringStage.Status.CLOSED
        stage.closed_at = timezone.now()
        stage.save(update_fields=["status", "closed_at", "updated_at"])
        stage.advanced_participant_ids = contest.close_stage(stage)
        stage.save(update_fields=["advanced_participant_ids", "updated_at"])
        _announce(stage.competition, "contest.stage_closed", {"stage_id": str(stage.id)})
        _announce(stage.competition, "standings.updated", {})
        return self._respond(stage)

    @extend_schema(tags=TAG, summary="List or appoint judges for a panel stage")
    @action(detail=True, methods=["get", "post"])
    def judges(self, request: Request, competition_pk=None, pk=None) -> Response:
        stage = self._stage(pk)
        competition = stage.competition
        if request.method == "GET":
            return Response(self.get_serializer(stage).data["judges"])
        self._assert_can_write()
        if stage.mode != ScoringStage.Mode.PANEL:
            raise ValidationError({"stage": "Only judging-panel stages have judges."})
        user_id = request.data.get("user")
        if not user_id:
            raise ValidationError({"user": "Pick a member to appoint."})
        member = Membership.objects.filter(competition=competition, user_id=user_id).first()
        if member is None and str(competition.owner_id) != str(user_id):
            raise ValidationError({"user": "Judges must be members. Invite them first."})
        StageJudge.objects.get_or_create(stage=stage, user_id=user_id)
        return self._respond(stage, status.HTTP_201_CREATED)

    @extend_schema(tags=TAG, summary="Remove a judge")
    @action(detail=True, methods=["delete"], url_path=r"judges/(?P<user_pk>[0-9a-f-]+)")
    def remove_judge(self, request: Request, competition_pk=None, pk=None, user_pk=None) -> Response:
        self._assert_can_write()
        stage = self._stage(pk)
        if stage.judge_scores.filter(judge_id=user_pk).exists():
            raise ValidationError({"judge": "This judge has scored already."})
        StageJudge.objects.filter(stage=stage, user_id=user_pk).delete()
        return self._respond(stage)

    @extend_schema(tags=TAG, summary="Scorecards: what a judge scores, or judging progress for admins")
    @action(detail=True, methods=["get"])
    def scorecards(self, request: Request, competition_pk=None, pk=None) -> Response:
        stage = self._stage(pk)
        competition = stage.competition
        admin = is_admin(competition, request.user)
        judge = is_judge(stage, request.user)
        if not (admin or judge):
            raise PermissionDenied("Only this stage's judges and the admins can open scorecards.")
        if stage.mode != ScoringStage.Mode.PANEL:
            raise ValidationError({"stage": "Only judging-panel stages have scorecards."})
        blind = stage.blind and stage.status != ScoringStage.Status.CLOSED and judge and not admin
        mine = {
            (str(card.participant_id), str(card.entry_id or "")): card
            for card in JudgeScore.objects.filter(stage=stage, judge=request.user)
        } if judge else {}
        targets = []
        for index, (participant, entry) in enumerate(contest.judging_targets(stage), start=1):
            row = _stage_target_payload(stage, participant, entry, blind=blind, index=index)
            row["my_card"] = _card_payload(
                mine.get((str(participant.id), str(entry.id) if entry else ""))
            )
            targets.append(row)
        payload = {
            "stage_id": str(stage.id),
            "status": stage.status,
            "blind": stage.blind,
            "scorecard": stage.scorecard,
            "rollup": stage.rollup,
            "is_judge": judge,
            "targets": targets,
            "progress": contest.judging_progress(stage),
        }
        if admin:
            payload["cards"] = [
                {
                    "judge_id": str(card.judge_id),
                    "judge_name": getattr(card.judge, "display_name", "") or card.judge.email,
                    "target_id": str(card.entry_id or card.participant_id),
                    "participant_name": card.participant.name,
                    "percent": str(contest._q(contest.card_percent(stage.scorecard, card.marks))),
                    **_card_payload(card),
                }
                for card in JudgeScore.objects.filter(stage=stage).select_related(
                    "judge", "participant"
                )
            ]
        return Response(payload)

    @extend_schema(tags=TAG, summary="Submit or change your scorecard for one entry")
    @action(detail=True, methods=["put"], url_path=r"scorecards/(?P<target_pk>[0-9a-f-]+)")
    def score(self, request: Request, competition_pk=None, pk=None, target_pk=None) -> Response:
        stage = self._stage(pk)
        if not is_judge(stage, request.user):
            raise PermissionDenied("Only this stage's judges can score.")
        if stage.status != ScoringStage.Status.OPEN:
            raise ValidationError({"stage": "Judging is not open."})
        targets = {
            str(entry.id if entry else participant.id): (participant, entry)
            for participant, entry in contest.judging_targets(stage)
        }
        if target_pk not in targets:
            raise ValidationError({"target": "That entry is not in this stage."})
        participant, entry = targets[target_pk]
        raw_marks = request.data.get("marks")
        if not isinstance(raw_marks, dict):
            raise ValidationError({"marks": "Send a mark for each scorecard criterion."})
        marks, comments = {}, {}
        raw_comments = request.data.get("comments") or {}
        for item in stage.scorecard:
            key = item["key"]
            if raw_marks.get(key) in (None, ""):
                raise ValidationError({"marks": f"Give a mark for {item['label']}."})
            try:
                value = Decimal(str(raw_marks[key]))
            except (InvalidOperation, ValueError):
                raise ValidationError({"marks": f"{item['label']} must be a number."})
            if value < Decimal(str(item["min"])) or value > Decimal(str(item["max"])):
                raise ValidationError(
                    {"marks": f"{item['label']} must be {item['min']:g} to {item['max']:g}."}
                )
            marks[key] = float(value)
            note = str(raw_comments.get(key) or "").strip()[:500] if isinstance(raw_comments, dict) else ""
            if note:
                comments[key] = note
        lookup = {"stage": stage, "judge": request.user}
        if entry is not None:
            lookup["entry"] = entry
        else:
            lookup["participant"] = participant
            lookup["entry__isnull"] = True
        card = JudgeScore.objects.filter(**lookup).first()
        if card is None:
            card = JudgeScore(stage=stage, judge=request.user, participant=participant, entry=entry)
        card.marks = marks
        card.comments = comments
        card.comment = str(request.data.get("comment") or "").strip()[:1000]
        card.save()
        return Response({"target_id": target_pk, "my_card": _card_payload(card)})

    @extend_schema(tags=TAG, summary="Override an entrant's stage score (audited)")
    @action(detail=True, methods=["get", "post"])
    def overrides(self, request: Request, competition_pk=None, pk=None) -> Response:
        stage = self._stage(pk)
        if not is_admin(stage.competition, request.user):
            raise PermissionDenied("Only an admin can see or make overrides.")
        if request.method == "POST":
            participant = get_object_or_404(
                Participant, pk=request.data.get("participant"), competition=stage.competition
            )
            note = str(request.data.get("note") or "").strip()[:280]
            if not note:
                raise ValidationError({"note": "Say why the score is being overridden."})
            raw = request.data.get("percent")
            percent = None
            if raw not in (None, ""):
                try:
                    percent = Decimal(str(raw))
                except (InvalidOperation, ValueError):
                    raise ValidationError({"percent": "Use a number from 0 to 100."})
                if percent < 0 or percent > 100:
                    raise ValidationError({"percent": "Use a number from 0 to 100."})
            view = contest.StageView(
                key=str(stage.id), name=stage.name, mode=stage.mode,
                weight=Decimal(str(stage.weight)), status=stage.status, row=stage,
                category_ids={str(c.id) for c in stage.categories.all()} or None,
            )
            current = contest.stage_result(stage.competition, view, include_open=True).percent
            StageResultOverride.objects.create(
                stage=stage,
                participant=participant,
                percent=percent,
                previous_percent=current.get(str(participant.id)),
                note=note,
                created_by=request.user,
            )
            _announce(stage.competition, "standings.updated", {})
        rows = StageResultOverride.objects.filter(stage=stage).select_related(
            "participant", "created_by"
        )
        return Response(
            [
                {
                    "id": str(row.id),
                    "participant_id": str(row.participant_id),
                    "participant_name": row.participant.name,
                    "percent": str(row.percent) if row.percent is not None else None,
                    "previous_percent": (
                        str(row.previous_percent) if row.previous_percent is not None else None
                    ),
                    "note": row.note,
                    "created_by": (
                        getattr(row.created_by, "display_name", "") or row.created_by.email
                        if row.created_by
                        else ""
                    ),
                    "created_at": row.created_at.isoformat(),
                }
                for row in rows
            ],
            status=status.HTTP_201_CREATED if request.method == "POST" else status.HTTP_200_OK,
        )


class ContestResultsView(APIView):
    """The weighted final table with each entrant's split per stage."""

    permission_classes = [IsAuthenticatedOrReadOnly]

    @extend_schema(tags=TAG, summary="Weighted results across scoring stages")
    def get(self, request: Request, competition_pk) -> Response:
        competition = get_object_or_404(visible_competitions(request.user), pk=competition_pk)
        preview = request.query_params.get("preview") in {"1", "true", "yes"}
        if preview and not is_admin(competition, request.user):
            raise PermissionDenied("Only an admin can preview results before stages close.")
        return Response(contest.contest_results(competition, include_open=preview))


# --- Entries ------------------------------------------------------------------


class EntrySerializer(serializers.ModelSerializer):
    participant = serializers.PrimaryKeyRelatedField(
        queryset=Participant.objects.all(), required=False
    )
    media = serializers.PrimaryKeyRelatedField(
        queryset=Entry._meta.get_field("media").related_model.objects.all(),
        required=False,
        allow_null=True,
    )
    label = serializers.SerializerMethodField()
    participant_name = serializers.SerializerMethodField()
    media_url = serializers.SerializerMethodField()
    thumbnail_url = serializers.SerializerMethodField()
    media_status = serializers.SerializerMethodField()
    is_mine = serializers.SerializerMethodField()
    vote_count = serializers.SerializerMethodField()

    class Meta:
        model = Entry
        fields = [
            "id",
            "number",
            "label",
            "participant",
            "participant_name",
            "kind",
            "title",
            "description",
            "media",
            "media_url",
            "thumbnail_url",
            "media_status",
            "text_body",
            "link_url",
            "status",
            "moderation_note",
            "moderated_at",
            "is_mine",
            "vote_count",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["number", "kind", "status", "moderation_note", "moderated_at"]

    def _blind(self) -> bool:
        return bool(self.context.get("blind"))

    def get_label(self, obj: Entry) -> str:
        return contest.blind_label(obj)

    def get_participant_name(self, obj: Entry) -> str | None:
        return None if self._blind() and not self.get_is_mine(obj) else obj.participant.name

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if self._blind() and not self.get_is_mine(instance):
            data["participant"] = None
        return data

    def get_media_url(self, obj: Entry) -> str:
        return obj.media.url if obj.media else ""

    def get_thumbnail_url(self, obj: Entry) -> str:
        return obj.media.thumbnail_url if obj.media else ""

    def get_media_status(self, obj: Entry) -> str | None:
        return obj.media.status if obj.media else None

    def get_is_mine(self, obj: Entry) -> bool:
        mine = self.context.get("my_participants") or set()
        user = getattr(self.context.get("request"), "user", None)
        return str(obj.participant_id) in mine or (
            bool(user and user.is_authenticated) and obj.submitted_by_id == user.id
        )

    def get_vote_count(self, obj: Entry) -> int | None:
        if not self.context.get("show_votes"):
            return None
        return sum(vote.quantity for vote in obj.votes.all())

    def validate_participant(self, value):
        if value.competition_id != self.context["competition"].id or not value.is_active:
            raise serializers.ValidationError("Pick an entrant in this competition.")
        return value

    def validate_link_url(self, value):
        if value and not value.startswith(("http://", "https://")):
            value = f"https://{value}"
        return value

    def validate(self, attrs):
        competition: Competition = self.context["competition"]
        kind = contest.entry_type(competition)
        if kind == "none":
            raise serializers.ValidationError(
                {"entry_type": "This competition does not take submissions."}
            )
        request = self.context["request"]
        admin = is_admin(competition, request.user)
        mine = self.context.get("my_participants") or set()
        instance: Entry | None = self.instance
        if instance is None:
            if not admin and not mine:
                raise PermissionDenied("Join as an entrant before submitting.")
            participant = attrs.get("participant")
            if participant is None:
                if len(mine) != 1:
                    raise serializers.ValidationError(
                        {"participant": "Pick which entrant this entry is for."}
                    )
                participant = Participant.objects.get(pk=next(iter(mine)))
                attrs["participant"] = participant
            if not admin and str(participant.id) not in mine:
                raise PermissionDenied("You can only submit for an entrant you belong to.")
            taken = Entry.objects.filter(competition=competition, participant=participant).exclude(
                status__in=[Entry.Status.REJECTED, Entry.Status.DISQUALIFIED]
            ).count()
            limit = entries_per_entrant(competition)
            if taken >= limit:
                raise serializers.ValidationError(
                    {"entries": f"Each entrant may submit {limit} entr{'y' if limit == 1 else 'ies'}."}
                )
        elif "participant" in attrs and attrs["participant"].id != instance.participant_id:
            raise serializers.ValidationError({"participant": "An entry stays with its entrant."})

        media = attrs.get("media", getattr(instance, "media", None))
        text_body = attrs.get("text_body", getattr(instance, "text_body", ""))
        link_url = attrs.get("link_url", getattr(instance, "link_url", ""))
        if kind in MEDIA_ENTRY_TYPES:
            if media is None:
                raise serializers.ValidationError({"media": f"Upload the {kind} for this entry."})
            if media.kind != kind:
                raise serializers.ValidationError({"media": f"This competition takes {kind} entries."})
            owner_ok = media.owner_id == request.user.id or (
                instance is not None and media.pk == instance.media_id
            )
            if not owner_ok:
                raise serializers.ValidationError({"media": "Upload your own file for this entry."})
            if media.status == media.Status.FAILED:
                raise serializers.ValidationError({"media": "That upload failed. Try again."})
        if kind == "text" and not str(text_body or "").strip():
            raise serializers.ValidationError({"text_body": "Write the entry text."})
        if kind == "link" and not link_url:
            raise serializers.ValidationError({"link_url": "Add the link for this entry."})
        attrs["kind"] = kind
        return attrs


@extend_schema_view(
    list=extend_schema(tags=TAG, summary="List entries (gallery)"),
    retrieve=extend_schema(tags=TAG, summary="Get an entry"),
    create=extend_schema(tags=TAG, summary="Submit an entry"),
    partial_update=extend_schema(tags=TAG, summary="Edit an entry"),
    destroy=extend_schema(tags=TAG, summary="Withdraw an entry"),
)
class EntryViewSet(CompetitionScopedViewSet):
    queryset = Entry.objects.select_related("participant", "media").prefetch_related("votes")
    serializer_class = EntrySerializer
    basename = "entry"
    http_method_names = ["get", "post", "patch", "delete"]
    # Entrants write their own entries; admin-only writes are checked per action.
    permission_classes = [IsAuthenticatedOrReadOnly]

    def _mine(self) -> set[str]:
        if not hasattr(self, "_my_participants"):
            self._my_participants = user_participant_ids(self.get_competition(), self.request.user)
        return self._my_participants

    def get_serializer_context(self) -> dict:
        competition = self.get_competition()
        user = self.request.user
        admin = is_admin(competition, user)
        context = super().get_serializer_context()
        context["my_participants"] = self._mine()
        context["blind"] = blind_for(competition, user) and not admin
        context["show_votes"] = admin
        return context

    def get_queryset(self):
        competition = self.get_competition()
        qs = super().get_queryset()
        user = self.request.user
        if is_admin(competition, user):
            status_filter = self.request.query_params.get("status")
            return qs.filter(status=status_filter) if status_filter else qs
        visible = Q(status=Entry.Status.APPROVED)
        if user.is_authenticated:
            visible |= Q(participant_id__in=self._mine()) | Q(submitted_by=user)
        return qs.filter(visible)

    def _assert_owner_can_edit(self, entry: Entry) -> None:
        competition = self.get_competition()
        if is_admin(competition, self.request.user):
            return
        mine = str(entry.participant_id) in self._mine() or entry.submitted_by_id == self.request.user.id
        if not mine:
            raise PermissionDenied("You can only change your own entries.")
        if entry.status == Entry.Status.DISQUALIFIED:
            raise PermissionDenied("This entry was disqualified.")
        reason = entries_locked(competition)
        if reason:
            raise PermissionDenied(reason)

    def perform_create(self, serializer) -> None:
        competition = self.get_competition()
        user = self.request.user
        admin = is_admin(competition, user)
        if not admin:
            if not self._mine():
                raise PermissionDenied("Join as an entrant before submitting.")
            reason = entries_locked(competition)
            if reason:
                raise PermissionDenied(reason)
        with transaction.atomic():
            Competition.objects.select_for_update().filter(pk=competition.pk).first()
            top = Entry.objects.filter(competition=competition).aggregate(top=Max("number"))["top"]
            approved = admin or not moderation_on(competition)
            serializer.save(
                competition=competition,
                submitted_by=user,
                number=(top or 0) + 1,
                status=Entry.Status.APPROVED if approved else Entry.Status.PENDING,
            )
        self._announce("created", serializer.instance)

    def perform_update(self, serializer) -> None:
        entry = serializer.instance
        self._assert_owner_can_edit(entry)
        competition = self.get_competition()
        extra = {}
        if (
            not is_admin(competition, self.request.user)
            and moderation_on(competition)
            and entry.status == Entry.Status.APPROVED
        ):
            extra["status"] = Entry.Status.PENDING
        serializer.save(**extra)
        self._announce("updated", serializer.instance)

    def perform_destroy(self, instance: Entry) -> None:
        self._assert_owner_can_edit(instance)
        if instance.judge_scores.exists() or instance.votes.exists():
            raise ValidationError({"entry": "Judges or voters have used this entry. Disqualify it instead."})
        instance.delete()

    @extend_schema(tags=TAG, summary="Approve, reject or disqualify an entry")
    @action(detail=True, methods=["post"])
    def moderate(self, request: Request, competition_pk=None, pk=None) -> Response:
        competition = self.get_competition()
        if not is_admin(competition, request.user):
            raise PermissionDenied("Only an admin can moderate entries.")
        entry = get_object_or_404(Entry, pk=pk, competition=competition)
        new_status = request.data.get("status")
        if new_status not in Entry.Status.values:
            raise ValidationError({"status": "Use pending, approved, rejected or disqualified."})
        entry.status = new_status
        entry.moderation_note = str(request.data.get("note") or "").strip()[:280]
        entry.moderated_by = request.user
        entry.moderated_at = timezone.now()
        entry.save(update_fields=["status", "moderation_note", "moderated_by", "moderated_at", "updated_at"])
        self._announce("updated", entry)
        return Response(self.get_serializer(entry).data)

    @extend_schema(tags=TAG, summary="Submission rules and what this viewer may do")
    @action(detail=False, methods=["get"])
    def rules(self, request: Request, competition_pk=None) -> Response:
        competition = self.get_competition()
        mine = self._mine()
        admin = is_admin(competition, request.user)
        return Response(
            {
                "entry_type": contest.entry_type(competition),
                "entries_per_entrant": entries_per_entrant(competition),
                "entry_deadline": (competition.settings_json or {}).get("entry_deadline") or None,
                "moderation": moderation_on(competition),
                "locked_reason": entries_locked(competition),
                "can_submit": admin or (bool(mine) and entries_locked(competition) is None),
                "my_participants": [
                    {"id": str(p.id), "name": p.name}
                    for p in Participant.objects.filter(id__in=mine)
                ],
                "blind": blind_for(competition, request.user) and not admin,
            }
        )
