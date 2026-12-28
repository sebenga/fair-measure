from __future__ import annotations

from datetime import time
from decimal import Decimal

from django.db import transaction
from rest_framework import serializers

from apps.competitions.models import Participant, ScoringCategory, Stage
from apps.competitions.scoring_limits import max_points_per_award

from .models import Fixture, FixtureSide, PlayerAppearance, PlayerMatchRating, ScoreEvent


def _award_points(category: ScoringCategory, quantity: Decimal) -> Decimal:
    if not category.affects_score:
        return Decimal("0")
    return quantity * category.points


def _require_counts_toward_table(category: ScoringCategory) -> None:
    if not category.affects_score:
        raise serializers.ValidationError(
            {
                "scoring_category": (
                    f"“{category.name}” does not count toward the table. "
                    "Turn on “Counts toward the table” in Setup, or pick another criterion."
                )
            }
        )


def _enforce_max_points_per_award(competition, category: ScoringCategory, quantity: Decimal) -> None:
    ceiling = max_points_per_award(competition, category)
    if ceiling is None:
        return
    awarded = _award_points(category, quantity)
    if awarded > ceiling:
        raise serializers.ValidationError(
            {
                "quantity": (
                    f"This award would be {awarded} points, which is above the "
                    f"maximum of {ceiling} points per award for {category.name}."
                )
            }
        )


class ParticipantRefSerializer(serializers.ModelSerializer):
    class Meta:
        model = Participant
        fields = ["id", "name", "short_name", "logo_url"]


class FixtureSideSerializer(serializers.ModelSerializer):
    participant = ParticipantRefSerializer(read_only=True)
    participant_id = serializers.PrimaryKeyRelatedField(
        source="participant", queryset=Participant.objects.all(), write_only=True
    )

    head_start = serializers.SerializerMethodField()
    can_edit_team_sheet = serializers.SerializerMethodField()

    class Meta:
        model = FixtureSide
        fields = [
            "id",
            "participant",
            "participant_id",
            "position",
            "is_home",
            "score",
            "head_start",
            "outcome",
            "forfeited",
            "can_edit_team_sheet",
        ]
        read_only_fields = ["score", "outcome"]

    def get_can_edit_team_sheet(self, obj: FixtureSide) -> bool:
        """Permission for the match-day shortcut; the frontend checks the local date."""
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if not user or not user.is_authenticated:
            return False
        fixture = obj.fixture
        if not fixture.scheduled_at or fixture.status != Fixture.Status.SCHEDULED:
            return False
        from datetime import timedelta

        from django.utils import timezone

        if abs(fixture.scheduled_at - timezone.now()) > timedelta(days=2):
            return False
        from .matchday import can_manage_sheet, team_sheet_config

        if team_sheet_config(fixture.competition) is None:
            return False
        return can_manage_sheet(fixture, obj, user)

    def get_head_start(self, obj: FixtureSide) -> str | None:
        """Goals on the board before play: fixed once scored, otherwise from the rosters."""

        settings = obj.fixture.competition.settings_json or {}
        if obj.head_start is not None:
            value = Decimal(obj.head_start)
        elif settings.get("head_start"):
            from apps.competitions.engine import fixture_head_starts

            value = fixture_head_starts(obj.fixture, settings).get(obj.id, Decimal("0"))
        else:
            return None
        return format(value.normalize(), "f")


_PROFILE_EVENT_CODES = {
    "goal",
    "own-goal",
    "yellow-card",
    "upgraded-yellow-card",
    "red-card",
    "try",
    "conversion",
    "penalty-goal",
    "drop-goal",
    "penalty-try",
    "field-goal",
    "touchdown",
    "extra-point",
    "two-point",
    "safety",
    "defensive-conversion",
    "home-run",
}
_PROFILE_EVENT_NAMES = {
    "goal",
    "own goal",
    "yellow card",
    "upgraded yellow (20 min)",
    "red card",
    "try",
    "conversion",
    "penalty goal",
    "drop goal",
    "penalty try",
    "field goal",
    "touchdown",
    "extra point",
    "two-point conversion",
    "safety",
    "returned conversion",
    "home run",
}


def _event_needs_profile(category) -> bool:
    """Goals and cards belong to a person, so the event has to name their profile."""

    if category is None:
        return False
    code = (getattr(category, "code", "") or "").strip().lower()
    name = (getattr(category, "name", "") or "").strip().lower()
    return code in _PROFILE_EVENT_CODES or name in _PROFILE_EVENT_NAMES


class ScoreEventSerializer(serializers.ModelSerializer):
    scoring_category_name = serializers.CharField(
        source="scoring_category.name", read_only=True
    )
    points = serializers.DecimalField(
        max_digits=10, decimal_places=2, read_only=True
    )
    participant_id = serializers.UUIDField(source="side.participant_id", read_only=True)
    player_user_id = serializers.SerializerMethodField()
    minutes = serializers.IntegerField(
        required=False,
        write_only=True,
        min_value=0,
        max_value=300,
        help_text="Minutes this profile played in the fixture (for per-90 stats).",
    )

    class Meta:
        model = ScoreEvent
        fields = [
            "id",
            "side",
            "participant_id",
            "scoring_category",
            "scoring_category_name",
            "quantity",
            "points",
            "minute",
            "second",
            "period",
            "unit_index",
            "player",
            "player_user_id",
            "secondary_player",
            "player_name",
            "minutes",
            "note",
            "occurred_at",
            "source",
            "confidence",
            "client_uuid",
            "supersedes_event",
            "created_at",
        ]
        read_only_fields = ["id", "created_at"]

    def get_player_user_id(self, obj: ScoreEvent):
        if obj.player_user_id:
            return obj.player_user_id
        player = getattr(obj, "player", None)
        if player is None or player.user_id is None:
            return None
        return player.user_id

    def validate(self, attrs: dict) -> dict:
        fixture = self.context["fixture"]
        side = attrs.get("side") or getattr(self.instance, "side", None)
        category = attrs.get("scoring_category") or getattr(
            self.instance, "scoring_category", None
        )

        if side is not None and side.fixture_id != fixture.id:
            raise serializers.ValidationError({"side": "That side is not in this fixture."})
        if category is not None and category.competition_id != fixture.competition_id:
            raise serializers.ValidationError(
                {
                    "scoring_category": (
                        "That scoring category belongs to a different competition."
                    )
                }
            )
        if (
            self.instance is None
            and fixture.phase == "penalties"
            and category is not None
            and category.affects_score
        ):
            raise serializers.ValidationError(
                {"scoring_category": "The match is in a penalty shootout. Record kicks there."}
            )
        from .raters import player_stat_codes

        if category is not None and category.code in player_stat_codes(fixture.competition):
            raise serializers.ValidationError(
                {"scoring_category": "Player stats are recorded on the Raters tab."}
            )

        from apps.competitions.engine import expand_units, golden_period_decided, score_rules

        settings = fixture.competition.settings_json or {}
        rule = score_rules(settings).get(getattr(category, "code", ""), {})
        unit_index = attrs.get("unit_index", getattr(self.instance, "unit_index", None))
        if self.instance is None and category is not None and category.affects_score:
            slots = expand_units(settings.get("match_structure") or [])
            slot = next((item for item in slots if item["index"] == unit_index), None)
            if slot is not None and slot["golden"] and golden_period_decided(fixture, slots):
                raise serializers.ValidationError(
                    {"unit_index": "The golden goal has been scored. The match is over."}
                )

        player = attrs.get("player", getattr(self.instance, "player", None))
        # A team that keeps a roster names who scored; player stats (assists,
        # tackles) and other non-scoring events can be tagged or left untagged.
        # An awarded score (no shot taken) belongs to the side, not a player.
        roster_exists = (
            side is not None and side.participant.roster.filter(is_active=True).exists()
        )
        scores = category is not None and category.affects_score
        if (
            self.instance is None
            and player is None
            and not rule.get("no_player")
            and (_event_needs_profile(category) or (roster_exists and scores))
        ):
            raise serializers.ValidationError({"player": "Choose the profile this applies to."})
        if player is not None and side is not None and player.participant_id != side.participant_id:
            raise serializers.ValidationError(
                {"player": "That player is not on this side's roster."}
            )
        if self.instance is None and player is not None and category is not None:
            from .cards import assert_can_record_card

            assert_can_record_card(fixture, player.id, category)
        if player is not None and not (attrs.get("player_name") or "").strip():
            attrs["player_name"] = player.name
        if "rating" in getattr(self, "initial_data", {}):
            raise serializers.ValidationError(
                {"rating": "Ratings come from the Raters tab, from the player's recorded stats."}
            )
        if attrs.get("minutes") is not None and player is None:
            raise serializers.ValidationError(
                {"minutes": "Minutes belong to the profile who played."}
            )
        source = attrs.get("source") or ScoreEvent.Source.REFEREE
        if source == ScoreEvent.Source.ADMIN_CORRECTION:
            note = str(attrs.get("note") or "").strip()
            if len(note) < 3:
                raise serializers.ValidationError(
                    {"note": "Give a reason for this admin correction."}
                )
        return attrs

    def _save_minutes(self, event: ScoreEvent, minutes: int | None) -> None:
        save_minutes(event, minutes)

    def create(self, validated_data: dict) -> ScoreEvent:
        minutes = validated_data.pop("minutes", None)
        player = validated_data.get("player")
        side = validated_data.get("side")
        if player is not None and not validated_data.get("player_user"):
            validated_data["player_user_id"] = player.user_id
        if side is not None and not validated_data.get("team_name"):
            validated_data["team_name"] = side.participant.name
        event = super().create(validated_data)
        self._save_minutes(event, minutes)
        return event

    def update(self, instance: ScoreEvent, validated_data: dict) -> ScoreEvent:
        minutes = validated_data.pop("minutes", None)
        event = super().update(instance, validated_data)
        self._save_minutes(event, minutes)
        return event


def save_minutes(event: ScoreEvent, minutes: int | None) -> None:
    if minutes is None or event.player_id is None:
        return
    PlayerAppearance.objects.update_or_create(
        fixture_id=event.fixture_id, player_id=event.player_id, defaults={"minutes": minutes}
    )


_HIGHLIGHT_CODES = _PROFILE_EVENT_CODES | {"try", "penalty-try"}


def _highlight_kind(category) -> str | None:
    """The live-ticker type for an event, or None when it is too routine to list."""

    if category is None:
        return None
    code = (category.code or "").strip().lower()
    if code.endswith("-card"):
        return code.removesuffix("-card")
    if code == "own-goal":
        return "own_goal"
    if (
        getattr(category, "affects_score", False)
        or code in _HIGHLIGHT_CODES
        or _event_needs_profile(category)
    ):
        return "score"
    return None


class PlayerMatchRatingSerializer(serializers.ModelSerializer):
    player_name = serializers.CharField(source="player.name", read_only=True)
    player_user_id = serializers.UUIDField(
        source="player.user_id", read_only=True, allow_null=True
    )

    class Meta:
        model = PlayerMatchRating
        fields = ["id", "player", "player_name", "player_user_id", "rating"]


class FixtureListSerializer(serializers.ModelSerializer):
    sides = FixtureSideSerializer(many=True, read_only=True)
    highlights = serializers.SerializerMethodField()
    phase = serializers.SerializerMethodField()

    def get_phase(self, obj) -> str:
        from .phases import current_phase

        return current_phase(obj)
    ratings = PlayerMatchRatingSerializer(many=True, read_only=True)

    def get_highlights(self, obj) -> list[dict]:
        if obj.status == Fixture.Status.SCHEDULED:
            return []
        rows = []
        for event in obj.events.all():
            kind = _highlight_kind(event.scoring_category)
            if kind is None:
                continue
            rows.append(
                {
                    "id": str(event.id),
                    "side": str(event.side_id),
                    "minute": event.minute,
                    "kind": kind,
                    "label": event.scoring_category.name,
                    "player_name": event.player_name,
                    "created_at": event.created_at,
                }
            )
        rows.sort(key=lambda row: (row["minute"] is None, row["minute"] or 0, row["created_at"]))
        return rows

    class Meta:
        model = Fixture
        fields = [
            "id",
            "competition",
            "stage",
            "round_number",
            "label",
            "scheduled_at",
            "duration_minutes",
            "overtime_minutes",
            "location",
            "status",
            "phase",
            "sides",
            "highlights",
            "ratings",
            "started_at",
            "completed_at",
        ]


class FixtureDetailSerializer(FixtureListSerializer):
    events = ScoreEventSerializer(many=True, read_only=True)
    referees = serializers.SerializerMethodField()
    kickoff_problems = serializers.SerializerMethodField()
    raters_count = serializers.SerializerMethodField()
    knockout = serializers.SerializerMethodField()
    shootout = serializers.SerializerMethodField()

    class Meta(FixtureListSerializer.Meta):
        fields = [
            *FixtureListSerializer.Meta.fields,
            "knockout",
            "shootout",
            "notes",
            "events",
            "referees",
            "raters_count",
            "kickoff_problems",
            "created_at",
        ]

    def get_knockout(self, obj) -> bool:
        from .phases import is_knockout

        return is_knockout(obj)

    def get_shootout(self, obj) -> dict | None:
        from .phases import shootout_state

        return shootout_state(obj)

    def get_raters_count(self, obj) -> int:
        return obj.raters.count()

    def get_kickoff_problems(self, obj) -> list[str]:
        if obj.status != Fixture.Status.SCHEDULED:
            return []
        from .officials import kickoff_problems_for

        request = self.context.get("request")
        user = getattr(request, "user", None) if request is not None else None
        return kickoff_problems_for(obj, user)

    def get_referees(self, obj) -> list[dict]:
        rows = obj.referees.all()
        return [
            {
                "id": str(row.user_id),
                "display_name": row.user.get_full_name(),
                "email": row.user.email,
            }
            for row in rows
        ]


class FixtureWriteSerializer(serializers.ModelSerializer):
    sides = FixtureSideSerializer(many=True, required=False)

    class Meta:
        model = Fixture
        fields = [
            "id",
            "stage",
            "round_number",
            "label",
            "scheduled_at",
            "duration_minutes",
            "overtime_minutes",
            "location",
            "status",
            "notes",
            "sides",
        ]
        # Status / phase / score change only through workflow endpoints.
        read_only_fields = ["id", "status"]

    def validate_duration_minutes(self, value: int | None) -> int | None:
        if value is None or value < 1:
            raise serializers.ValidationError("A game needs a time limit of at least 1 minute.")
        return value

    def validate_sides(self, sides: list[dict]) -> list[dict]:
        competition = self.context["competition"]
        participants = [side["participant"] for side in sides]
        if len({p.id for p in participants}) != len(participants):
            raise serializers.ValidationError("A participant cannot play against itself.")
        for participant in participants:
            if participant.competition_id != competition.id:
                raise serializers.ValidationError(
                    f"'{participant.name}' is not in this competition."
                )
        return sides

    def validate_stage(self, stage: Stage | None) -> Stage | None:
        competition = self.context["competition"]
        if stage is not None and stage.competition_id != competition.id:
            raise serializers.ValidationError("That stage belongs to a different competition.")
        return stage

    @transaction.atomic
    def create(self, validated_data: dict) -> Fixture:
        sides_data = validated_data.pop("sides", [])
        fixture = Fixture.objects.create(**validated_data)
        FixtureSide.objects.bulk_create(
            [
                FixtureSide(
                    fixture=fixture,
                    participant=side["participant"],
                    position=side.get("position", index),
                    is_home=side.get("is_home", index == 0),
                    forfeited=side.get("forfeited", False),
                )
                for index, side in enumerate(sides_data)
            ]
        )
        return fixture

    @transaction.atomic
    def update(self, instance: Fixture, validated_data: dict) -> Fixture:
        # Ignore any client attempt to rewrite status/score via PATCH.
        validated_data.pop("status", None)
        validated_data.pop("phase", None)
        if instance.status not in {
            Fixture.Status.SCHEDULED,
            Fixture.Status.POSTPONED,
        }:
            # Location / schedule edits only before kick-off.
            validated_data.pop("scheduled_at", None)
        sides_data = validated_data.pop("sides", None)
        # Do not let PATCH rewrite side scores or outcomes.
        if sides_data is not None and instance.status not in {
            Fixture.Status.SCHEDULED,
            Fixture.Status.POSTPONED,
        }:
            sides_data = None
        fixture = super().update(instance, validated_data)

        if sides_data is not None:
            # Replacing the line-up discards recorded events for removed sides,
            # which cascade from FixtureSide.
            keep_ids = []
            for index, side in enumerate(sides_data):
                obj, _ = FixtureSide.objects.update_or_create(
                    fixture=fixture,
                    participant=side["participant"],
                    defaults={
                        "position": side.get("position", index),
                        "is_home": side.get("is_home", index == 0),
                        "forfeited": side.get("forfeited", False),
                    },
                )
                keep_ids.append(obj.id)
            fixture.sides.exclude(id__in=keep_ids).delete()

        fixture.recalculate_scores()
        return fixture


class GenerateFixturesSerializer(serializers.Serializer):
    method = serializers.ChoiceField(
        choices=["round_robin", "knockout", "league_knockout"], default="round_robin"
    )
    cup_every_league_rounds = serializers.IntegerField(
        required=False,
        min_value=1,
        max_value=40,
        help_text="League and knockout: a cup match day after this many league match days.",
    )
    cups = serializers.ListField(
        child=serializers.CharField(max_length=120),
        required=False,
        help_text="Named cups. Unique names. Only one cup runs at a time.",
    )
    participant_ids = serializers.ListField(
        child=serializers.UUIDField(),
        required=False,
        help_text="Defaults to every active participant in the competition.",
    )
    stage_id = serializers.UUIDField(required=False, allow_null=True)
    starts_on = serializers.DateField(
        required=False,
        allow_null=True,
        help_text="Defaults to the competition's start date when omitted.",
    )
    ends_on = serializers.DateField(
        required=False,
        allow_null=True,
        help_text="Random timing: last date a match day may fall on. Defaults to a span based on rounds.",
    )
    weekdays = serializers.ListField(
        child=serializers.IntegerField(min_value=0, max_value=6),
        required=False,
        help_text="0 is Monday. Defaults to the competition's match_weekdays.",
    )
    kickoff = serializers.TimeField(default=time(hour=15))
    kickoff_latest = serializers.TimeField(
        required=False,
        allow_null=True,
        help_text="Random timing: latest kick-off. Earliest is `kickoff`.",
    )
    randomise_times = serializers.BooleanField(
        default=False,
        help_text="Pick match days and kick-off times at random inside the date and time window.",
    )
    minutes_between_fixtures = serializers.IntegerField(default=0, min_value=0, max_value=1440)
    double_round = serializers.BooleanField(
        default=False, help_text="Play every pairing twice, home and away."
    )
    location = serializers.CharField(required=False, allow_blank=True, default="")
    replace_existing = serializers.BooleanField(
        default=False,
        help_text="Delete existing scheduled fixtures before generating. "
        "Completed fixtures are never deleted.",
    )

    def validate_cups(self, value: list) -> list[str]:
        from apps.competitions.cups import normalize_cup_names

        return normalize_cup_names(value)

    def to_internal_value(self, data):
        # A blank date is the same as leaving it out, so the competition date can fill in.
        if isinstance(data, dict) and data.get("starts_on") in ("", None):
            data = data.copy()
            data.pop("starts_on", None)
        return super().to_internal_value(data)

    def validate(self, attrs: dict) -> dict:
        if not attrs.get("starts_on"):
            competition = self.context.get("competition")
            saved = getattr(competition, "starts_on", None) if competition is not None else None
            if saved is None:
                raise serializers.ValidationError(
                    {
                        "starts_on": (
                            "Set a start date on the competition before generating the schedule."
                        )
                    }
                )
            attrs["starts_on"] = saved
        starts = attrs.get("starts_on")
        ends = attrs.get("ends_on")
        if starts and ends and ends < starts:
            raise serializers.ValidationError(
                {"ends_on": "The last match day must be on or after the first."}
            )
        earliest = attrs.get("kickoff")
        latest = attrs.get("kickoff_latest")
        if earliest and latest:
            earliest_m = earliest.hour * 60 + earliest.minute
            latest_m = latest.hour * 60 + latest.minute
            if latest_m < earliest_m:
                raise serializers.ValidationError(
                    {"kickoff_latest": "Latest kick-off must be on or after the earliest."}
                )
        return attrs


class BulkScoreEventSerializer(serializers.Serializer):
    """Record several events at once, e.g. when catching up after a match."""

    events = ScoreEventSerializer(many=True)


class FixtureStatusSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=Fixture.Status.choices)


class CriterionRoundEntrySerializer(serializers.Serializer):
    participant = serializers.PrimaryKeyRelatedField(queryset=Participant.objects.all())
    quantity = serializers.DecimalField(max_digits=8, decimal_places=2)


class ScoreAssistSerializer(serializers.Serializer):
    """An admin records a criterion award, a whole-board round, or a win/draw/loss."""

    kind = serializers.ChoiceField(choices=["criterion", "criterion_round", "result"])
    participant = serializers.PrimaryKeyRelatedField(
        queryset=Participant.objects.all(), required=False
    )
    scoring_category = serializers.PrimaryKeyRelatedField(
        queryset=ScoringCategory.objects.all(), required=False
    )
    quantity = serializers.DecimalField(
        max_digits=8, decimal_places=2, required=False, default=Decimal("1")
    )
    entries = CriterionRoundEntrySerializer(many=True, required=False)
    home = serializers.PrimaryKeyRelatedField(
        queryset=Participant.objects.all(), required=False
    )
    away = serializers.PrimaryKeyRelatedField(
        queryset=Participant.objects.all(), required=False
    )
    outcome = serializers.ChoiceField(
        choices=["home", "away", "draw"], required=False
    )
    note = serializers.CharField(max_length=280, allow_blank=True, required=False, default="")
    evidence_url = serializers.URLField(required=False, allow_blank=True, default="")
    evidence_media = serializers.UUIDField(required=False, allow_null=True)

    def validate(self, attrs: dict) -> dict:
        competition = self.context["competition"]
        kind = attrs["kind"]
        if kind == "criterion":
            participant = attrs.get("participant")
            category = attrs.get("scoring_category")
            if participant is None or category is None:
                raise serializers.ValidationError(
                    "Choose a participant and a scoring criterion."
                )
            if not attrs.get("note", "").strip():
                raise serializers.ValidationError(
                    {"note": "Describe how these points were accumulated."}
                )
            if participant.competition_id != competition.id:
                raise serializers.ValidationError("That participant is not in this competition.")
            if category.competition_id != competition.id:
                raise serializers.ValidationError("That scoring criterion belongs to another competition.")
            if attrs["quantity"] == 0:
                raise serializers.ValidationError({"quantity": "Enter what was achieved."})
            _require_counts_toward_table(category)
            _enforce_max_points_per_award(competition, category, attrs["quantity"])
        elif kind == "criterion_round":
            settings = competition.settings_json or {}
            preset = str(settings.get("preset") or "")
            kpi_board = preset in {"kpi", "workplace_kpi"}
            if not settings.get("score_all_on_criterion") and not kpi_board:
                raise serializers.ValidationError(
                    {
                        "kind": (
                            "Turn on “score everyone on one criterion” in this "
                            "competition's scoring options first."
                        )
                    }
                )
            category = attrs.get("scoring_category")
            entries = list(attrs.get("entries") or [])
            if category is None:
                raise serializers.ValidationError(
                    {"scoring_category": "Choose the criterion for this round."}
                )
            if category.competition_id != competition.id:
                raise serializers.ValidationError(
                    "That scoring criterion belongs to another competition."
                )
            _require_counts_toward_table(category)
            if not attrs.get("note", "").strip():
                raise serializers.ValidationError(
                    {"note": "Describe how these points were accumulated."}
                )
            if not entries:
                raise serializers.ValidationError(
                    {"entries": "Enter at least one achievement for this round."}
                )
            seen: set = set()
            cleaned = []
            for row in entries:
                participant = row["participant"]
                quantity = row["quantity"]
                if participant.competition_id != competition.id:
                    raise serializers.ValidationError(
                        f"'{participant.name}' is not in this competition."
                    )
                if participant.id in seen:
                    raise serializers.ValidationError(
                        {"entries": f"{participant.name} is listed twice."}
                    )
                if quantity == 0:
                    continue
                _enforce_max_points_per_award(competition, category, quantity)
                seen.add(participant.id)
                cleaned.append({"participant": participant, "quantity": quantity})
            if not cleaned:
                raise serializers.ValidationError(
                    {"entries": "Enter at least one achievement for this round."}
                )
            attrs["entries"] = cleaned
        else:
            home = attrs.get("home")
            away = attrs.get("away")
            if home is None or away is None or not attrs.get("outcome"):
                raise serializers.ValidationError("Choose both sides and a result.")
            if home.id == away.id:
                raise serializers.ValidationError("A participant cannot play against itself.")
            for participant in (home, away):
                if participant.competition_id != competition.id:
                    raise serializers.ValidationError(
                        f"'{participant.name}' is not in this competition."
                    )
        media_id = attrs.pop("evidence_media", None)
        if media_id:
            from apps.media_assets.models import MediaAsset

            media = MediaAsset.objects.filter(pk=media_id).first()
            if media is None:
                raise serializers.ValidationError(
                    {"evidence_media": "That evidence file was not found."}
                )
            attrs["evidence_media"] = media
        else:
            attrs["evidence_media"] = None
        return attrs
