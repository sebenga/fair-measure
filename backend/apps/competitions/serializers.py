from __future__ import annotations

from datetime import time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone
from django.utils.text import slugify
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied

from apps.accounts.serializers import UserSummarySerializer
from apps.core.permissions import Role, has_at_least, role_in

User = get_user_model()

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
    TeamAdmin,
    TeamPick,
    ScoringCategory,
    Stage,
)
from .catalog import RED_CARD, YELLOW_CARD
from .presets import (
    PRESETS,
    SCORING_LOCKED_MESSAGE,
    apply_preset,
    format_allowed,
    scoring_is_locked,
    unit_count_choices,
)

MATCH_EVENT_CATEGORIES = (YELLOW_CARD, RED_CARD)
HEAD_TO_HEAD_FORMATS = {"league", "knockout", "league_knockout", "group_knockout", "ladder"}


def _ensure_match_events(competition) -> None:
    """VS matches keep a timeline: scoring plus yellow and red cards."""

    if competition.format not in HEAD_TO_HEAD_FORMATS:
        return
    have = set(competition.scoring_categories.values_list("code", flat=True))
    order = competition.scoring_categories.count()
    rows = []
    for item in MATCH_EVENT_CATEGORIES:
        if item["key"] in have:
            continue
        rows.append(
            ScoringCategory(
                competition=competition,
                name=item["label"],
                code=item["key"],
                description=item.get("description") or "",
                points=item.get("value") or 0,
                affects_score=item.get("affects_score", False),
                display_order=order,
            )
        )
        order += 1
    if rows:
        ScoringCategory.objects.bulk_create(rows)
    settings = dict(competition.settings_json or {})
    changed = False
    if not settings.get("time_limit_minutes"):
        settings["time_limit_minutes"] = 90
        changed = True
    if "overtime_minutes" not in settings:
        settings["overtime_minutes"] = 0
        changed = True
    if changed:
        competition.settings_json = settings
        competition.save(update_fields=["settings_json", "updated_at"])

TABLE_BONUS_KEYS = {
    "enabled",
    "scoring_threshold",
    "scoring_points",
    "scoring_code",
    "win_margin",
    "win_points",
    "loss_margin",
    "loss_points",
}


def _optional_int(value):
    if value in (None, "", False):
        return None
    try:
        number = int(float(value))
    except (TypeError, ValueError):
        return None
    return number if number > 0 else None


def _bonus_points(value, enabled: bool) -> float:
    if not enabled or value in (None, ""):
        return 0
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0


def _normalize_table_bonus(raw: dict) -> dict:
    enabled = bool(raw.get("enabled"))
    return {
        "enabled": enabled,
        "scoring_threshold": _optional_int(raw.get("scoring_threshold")) if enabled else None,
        "scoring_points": _bonus_points(raw.get("scoring_points"), enabled),
        "scoring_code": str(raw.get("scoring_code") or "").strip() if enabled else "",
        "win_margin": _optional_int(raw.get("win_margin")) if enabled else None,
        "win_points": _bonus_points(raw.get("win_points"), enabled),
        "loss_margin": _optional_int(raw.get("loss_margin")) if enabled else None,
        "loss_points": _bonus_points(raw.get("loss_points"), enabled),
    }


def _resolve_bonus_scoring_code(competition: Competition, code: str) -> str:
    if not code:
        return ""
    needle = code.strip().lower()
    for category in competition.scoring_categories.all():
        if category.code.lower() == needle or category.name.strip().lower() == needle:
            return category.code
    return code


def _validate_game_time(settings: dict, instance) -> None:
    """A time limit, once set, stays set. Overtime can be 0, which removes it."""

    current = (getattr(instance, "settings_json", None) or {}) if instance is not None else {}
    for key in ("time_limit_minutes", "overtime_minutes"):
        if key not in settings and key in current:
            settings[key] = current[key]

    if "time_limit_minutes" in settings:
        try:
            limit = int(settings["time_limit_minutes"])
        except (TypeError, ValueError):
            limit = 0
        if limit < 1:
            raise serializers.ValidationError(
                {"settings_json": "A game needs a time limit of at least 1 minute."}
            )
        settings["time_limit_minutes"] = limit
    if "overtime_minutes" in settings:
        raw = settings["overtime_minutes"]
        try:
            overtime = 0 if raw in (None, "") else int(raw)
        except (TypeError, ValueError):
            overtime = -1
        if overtime < 0:
            raise serializers.ValidationError(
                {"settings_json": "Overtime cannot be negative. Use 0 for no overtime."}
            )
        settings["overtime_minutes"] = overtime


def _normalize_voting_settings(settings: dict) -> None:
    """Clamp votes_per_member and accumulate_as_vote_count when voting is on."""
    from apps.competitions.voting import VOTES_PER_MEMBER_MAX, VOTES_PER_MEMBER_MIN

    if not settings.get("points_by_voting"):
        settings.pop("votes_per_member", None)
        settings.pop("accumulate_as_vote_count", None)
        settings.pop("voting_open_to", None)
        return
    raw = settings.get("votes_per_member", VOTES_PER_MEMBER_MIN)
    try:
        value = int(raw) if raw not in (None, "") else VOTES_PER_MEMBER_MIN
    except (TypeError, ValueError):
        raise serializers.ValidationError(
            {"votes_per_member": "Votes per member must be a whole number."}
        )
    if value < VOTES_PER_MEMBER_MIN or value > VOTES_PER_MEMBER_MAX:
        raise serializers.ValidationError(
            {
                "votes_per_member": (
                    f"Votes per member must be between {VOTES_PER_MEMBER_MIN} and "
                    f"{VOTES_PER_MEMBER_MAX}."
                )
            }
        )
    settings["votes_per_member"] = value
    settings["accumulate_as_vote_count"] = bool(settings.get("accumulate_as_vote_count"))
    open_to = settings.get("voting_open_to") or "members"
    if open_to not in ("members", "public"):
        raise serializers.ValidationError(
            {"voting_open_to": "Use members or public."}
        )
    settings["voting_open_to"] = open_to


def _normalize_max_points_per_award(settings: dict) -> None:
    from apps.competitions.scoring_limits import normalize_max_points_per_award

    try:
        normalize_max_points_per_award(settings)
    except ValueError as exc:
        raise serializers.ValidationError({"max_points_per_award": str(exc)}) from exc


def _normalize_milestone_settings(settings: dict) -> None:
    from apps.competitions.milestones import normalize_milestone_settings

    normalize_milestone_settings(settings)


def _accumulates_as_vote_count(settings: dict | None) -> bool:
    settings = settings or {}
    return bool(settings.get("points_by_voting") and settings.get("accumulate_as_vote_count"))


def _force_vote_count_category_points(competition: Competition) -> None:
    """Score-affecting criteria are 1 point each so the table equals vote tallies."""
    ScoringCategory.objects.filter(competition=competition, affects_score=True).exclude(
        points=1
    ).update(points=1)


def _apply_game_time_to_unstarted(competition) -> None:
    from apps.fixtures.models import Fixture

    from .presets import default_game_time

    limit, overtime = default_game_time(competition.settings_json)
    competition.fixtures.filter(
        status__in=[Fixture.Status.SCHEDULED, Fixture.Status.POSTPONED]
    ).update(duration_minutes=limit, overtime_minutes=overtime)


def _preset_locks_scoring(preset_key: str | None) -> bool:
    if not preset_key or preset_key == "custom":
        return False
    preset = PRESETS.get(preset_key)
    return bool(preset and preset.get("scoring_locked", preset.get("locked", True)))


def _unique_category_code(competition, base: str) -> str:
    candidate = (base or "score")[:60]
    if competition is None:
        return candidate
    used = set(
        ScoringCategory.objects.filter(competition=competition).values_list("code", flat=True)
    )
    if candidate not in used:
        return candidate
    counter = 2
    while f"{candidate}-{counter}" in used:
        counter += 1
    return f"{candidate}-{counter}"[:60]


def _normalize_deduction_points(attrs: dict, *, instance=None) -> dict:
    """Keep deduction measures as negative per-unit values."""

    is_deduction = attrs.get(
        "is_deduction",
        False if instance is None else bool(instance.is_deduction),
    )
    if "is_deduction" in attrs:
        is_deduction = bool(attrs["is_deduction"])
    elif instance is None and attrs.get("points") is not None:
        # A negative value sent without the flag is a deduction.
        is_deduction = Decimal(str(attrs["points"])) < 0
    attrs["is_deduction"] = bool(is_deduction)
    if "points" in attrs or is_deduction:
        raw = attrs.get("points")
        if raw is None and instance is not None:
            raw = instance.points
        if raw is None:
            raw = 1
        magnitude = abs(Decimal(str(raw))) or Decimal("1")
        attrs["points"] = -magnitude if is_deduction else magnitude
    return attrs


class ScoringCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = ScoringCategory
        fields = [
            "id",
            "name",
            "code",
            "description",
            "points",
            "max_points_per_award",
            "affects_score",
            "display_order",
            "icon",
            "measure_group",
            "is_deduction",
        ]
        extra_kwargs = {
            "code": {"required": False, "allow_blank": True},
            "measure_group": {"required": False, "allow_blank": True},
            "max_points_per_award": {"required": False, "allow_null": True},
            "is_deduction": {"required": False},
        }

    def validate_max_points_per_award(self, value):
        from apps.competitions.scoring_limits import normalize_category_max_points

        try:
            return normalize_category_max_points(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate(self, attrs: dict) -> dict:
        if self.instance is None and not attrs.get("code"):
            attrs["code"] = slugify(attrs.get("name") or "")[:60] or "score"
        competition = self.context.get("competition")
        if competition is None and self.instance is not None:
            competition = self.instance.competition
        affects = attrs.get(
            "affects_score",
            True if self.instance is None else self.instance.affects_score,
        )
        if competition is not None and affects and _accumulates_as_vote_count(
            competition.settings_json
        ):
            attrs["points"] = 1
            attrs["is_deduction"] = False
        else:
            attrs = _normalize_deduction_points(attrs, instance=self.instance)
        return attrs

    def create(self, validated_data: dict) -> ScoringCategory:
        competition = validated_data.get("competition") or self.context.get("competition")
        validated_data["code"] = _unique_category_code(
            competition, validated_data.get("code") or "score"
        )
        return super().create(validated_data)


class ScoringCategoryWriteSerializer(serializers.Serializer):
    """A scoring row accepted on competition create, before the category has an id."""

    name = serializers.CharField(max_length=120)
    description = serializers.CharField(required=False, allow_blank=True, default="")
    points = serializers.DecimalField(max_digits=8, decimal_places=2, default=1)
    max_points_per_award = serializers.DecimalField(
        max_digits=10, decimal_places=2, required=False, allow_null=True
    )
    affects_score = serializers.BooleanField(default=True)
    code = serializers.SlugField(max_length=60, required=False, allow_blank=True)
    measure_group = serializers.CharField(max_length=60, required=False, allow_blank=True, default="")
    is_deduction = serializers.BooleanField(required=False)

    def validate_max_points_per_award(self, value):
        from apps.competitions.scoring_limits import normalize_category_max_points

        try:
            return normalize_category_max_points(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate(self, attrs: dict) -> dict:
        return _normalize_deduction_points(attrs)


class RuleSerializer(serializers.ModelSerializer):
    class Meta:
        model = Rule
        fields = ["id", "name", "description", "display_order"]


class PointsPolicySerializer(serializers.ModelSerializer):
    class Meta:
        model = PointsPolicy
        fields = [
            "id",
            "win_points",
            "draw_points",
            "loss_points",
            "bonus_win_margin",
            "bonus_win_points",
            "bonus_loss_margin",
            "bonus_loss_points",
            "forfeit_points",
            "tiebreakers",
            "allow_draws",
        ]

    def validate_tiebreakers(self, value: list[str]) -> list[str]:
        if not isinstance(value, list):
            raise serializers.ValidationError("Tiebreakers must be a list.")
        valid = {choice.value for choice in PointsPolicy.Tiebreaker}
        unknown = [item for item in value if item not in valid]
        if unknown:
            raise serializers.ValidationError(
                f"Unknown tiebreakers: {', '.join(map(str, unknown))}. "
                f"Choose from: {', '.join(sorted(valid))}."
            )
        if len(set(value)) != len(value):
            raise serializers.ValidationError("Tiebreakers must not repeat.")
        return value


class StageSerializer(serializers.ModelSerializer):
    finished = serializers.SerializerMethodField()
    champion = serializers.SerializerMethodField()

    class Meta:
        model = Stage
        fields = [
            "id",
            "name",
            "kind",
            "display_order",
            "starts_on",
            "ends_on",
            "advances_count",
            "finished",
            "champion",
        ]

    def get_finished(self, obj: Stage) -> bool:
        from .season import stage_is_finished

        return stage_is_finished(obj)

    def get_champion(self, obj: Stage) -> str | None:
        """League: top of table. Knockout: winner of the final (by outcome)."""

        if not self.get_finished(obj):
            return None
        if obj.kind == Stage.Kind.KNOCKOUT:
            from apps.fixtures.counted import counted_statuses
            from apps.fixtures.models import Fixture, FixtureSide

            final = (
                Fixture.objects.filter(
                    stage=obj,
                    status__in=counted_statuses(obj.competition),
                )
                .order_by("-round_number", "-created_at")
                .first()
            )
            if final is None:
                return None
            winner = final.sides.filter(outcome=FixtureSide.Outcome.WIN).select_related(
                "participant"
            ).first()
            return winner.participant.name if winner else None
        if obj.kind != Stage.Kind.LEAGUE:
            return None
        from apps.standings.models import StandingRow

        top = (
            StandingRow.objects.filter(stage=obj)
            .order_by("position")
            .values_list("participant__name", flat=True)
            .first()
        )
        if top:
            return top
        from apps.standings.services import compute_standings

        rows = compute_standings(obj.competition, obj)
        return rows[0].name if rows else None


class RosterMemberSerializer(serializers.ModelSerializer):
    user_display_name = serializers.SerializerMethodField()
    awaiting_acceptance = serializers.SerializerMethodField()

    class Meta:
        model = RosterMember
        fields = [
            "id",
            "name",
            "number",
            "position",
            "handicap",
            "user",
            "user_display_name",
            "is_active",
            "availability",
            "availability_note",
            "available_from",
            "awaiting_acceptance",
        ]
        read_only_fields = ["user_display_name", "awaiting_acceptance"]

    def get_awaiting_acceptance(self, obj: RosterMember) -> bool:
        if not obj.user_id:
            return False
        pending = self.context.get("pending_pick_users")
        if pending is not None:
            return obj.user_id in pending
        return obj.participant.picks.filter(
            user_id=obj.user_id, status=TeamPick.Status.PENDING
        ).exists()

    def validate(self, attrs):
        attrs = super().validate(attrs)
        status = attrs.get("availability", getattr(self.instance, "availability", None))
        if status == RosterMember.Availability.AVAILABLE:
            attrs["availability_note"] = ""
            attrs["available_from"] = None
        return attrs

    def _settings(self) -> dict:
        participant = self.context.get("participant") or getattr(self.instance, "participant", None)
        competition = getattr(participant, "competition", None)
        return (getattr(competition, "settings_json", None) or {}) if competition else {}

    def validate_handicap(self, value):
        if value is None:
            return value
        source = self._settings().get("head_start") or {}
        if not source:
            raise serializers.ValidationError("This competition does not use player handicaps.")
        low, high = source.get("min"), source.get("max")
        if (low is not None and value < low) or (high is not None and value > high):
            raise serializers.ValidationError(f"A handicap runs from {low} to {high}.")
        return value

    def validate_number(self, value):
        allowed = self._settings().get("roster_numbers") or []
        if value is not None and allowed and value not in allowed:
            raise serializers.ValidationError(
                f"Use a playing number: {', '.join(str(item) for item in allowed)}."
            )
        return value

    def get_user_display_name(self, obj: RosterMember) -> str:
        if obj.user_id is None:
            return ""
        return obj.user.get_full_name()


def add_profile_to_team(
    participant: Participant, user, actor, field: str = "member_ids"
) -> RosterMember:
    """Put a profile on a team.

    Members can be added by an admin. An owner or admin can add only their own
    profile, and only to one team in the league.
    """
    membership = Membership.objects.filter(competition=participant.competition, user=user).first()
    if membership is None:
        invited_by = actor if getattr(actor, "is_authenticated", False) else None
        Membership.objects.create(
            competition=participant.competition,
            user=user,
            role=Role.MEMBER,
            invited_by=invited_by,
        )
    elif membership.role in (Role.OWNER, Role.ADMIN):
        if getattr(actor, "id", None) != user.id:
            raise serializers.ValidationError(
                {field: "An admin can only add themselves to a team."}
            )
    elif membership.role != Role.MEMBER:
        raise serializers.ValidationError({field: f"{user.get_full_name()} can't join a team."})

    already = (
        RosterMember.objects.filter(participant__competition=participant.competition, user=user)
        .exclude(participant=participant)
        .exists()
    )
    if already:
        raise serializers.ValidationError(
            {field: "That profile is already on another team in this league."}
        )

    existing = participant.roster.filter(user=user).first()
    if existing is not None:
        return existing
    return RosterMember.objects.create(
        participant=participant, user=user, name=user.get_full_name()
    )


MIN_TEAM_PLAYERS = 14


def squad_size_for(competition) -> int:
    """Fewest players a team needs. Comes from the preset's team sheet."""

    settings = getattr(competition, "settings_json", None) or {}
    sheet = settings.get("team_sheet") or {}
    try:
        minimum = int(sheet.get("min_squad") or 0)
    except (TypeError, ValueError):
        minimum = 0
    if minimum > 0:
        return minimum
    try:
        starters = int(sheet.get("starters") or 0)
    except (TypeError, ValueError):
        starters = 0
    if starters >= 11:
        return MIN_TEAM_PLAYERS
    if starters > 0:
        return starters
    return MIN_TEAM_PLAYERS


def cup_every_league_rounds(competition) -> int:
    """How many league match days run before a cup game. Defaults to 3."""

    settings = getattr(competition, "settings_json", None) or {}
    try:
        every = int(settings.get("cup_every_league_rounds") or 3)
    except (TypeError, ValueError):
        every = 3
    return max(1, every)


def team_entry_is_open(competition) -> bool:
    """Picking and drafting wait until every team has been named."""
    if team_entry_mode(competition) not in {"pick", "draft"}:
        return True
    return bool((getattr(competition, "settings_json", None) or {}).get("team_entry_open"))


def team_entry_mode(competition) -> str | None:
    """How a team competition fills its squads. Unset leaves the older open flow."""
    settings = getattr(competition, "settings_json", None) or {}
    if settings.get("participant_type") in {"individual", "pair"}:
        return None
    mode = settings.get("team_entry")
    if mode in {"pick", "draft"}:
        return mode
    return None


def pending_pick_user_ids(participant: Participant) -> set:
    """Users on this team who still need to accept their pick invite."""

    return set(
        participant.picks.filter(status=TeamPick.Status.PENDING).values_list("user_id", flat=True)
    )


def user_is_team_admin(participant: Participant, user) -> bool:
    """True when the user may manage this team's roster and pre-kickoff sheets."""

    if not user or not getattr(user, "is_authenticated", False):
        return False
    user_id = getattr(user, "id", None)
    if user_id is None:
        return False
    if participant.kind == Participant.Kind.TEAM:
        if TeamAdmin.objects.filter(participant_id=participant.id, user_id=user_id).exists():
            return True
        # Legacy single manager until every team is migrated to TeamAdmin rows.
        return participant.managed_by_id == user_id
    return participant.managed_by_id == user_id


def set_team_admins(participant: Participant, user_ids: list, actor) -> None:
    """Replace this team's admin list. Competition owner/admin only; members only."""

    if participant.kind != Participant.Kind.TEAM:
        raise serializers.ValidationError({"admin_ids": "Only teams have team admins."})
    if not has_at_least(participant.competition, actor, Role.ADMIN):
        raise PermissionDenied("Only a competition owner or admin can assign team admins.")
    unique_ids = list(dict.fromkeys(str(value) for value in user_ids))
    if not unique_ids:
        TeamAdmin.objects.filter(participant=participant).delete()
        return
    members = {
        str(row.user_id): row.user_id
        for row in Membership.objects.filter(
            competition_id=participant.competition_id, user_id__in=unique_ids
        )
    }
    owner_id = str(participant.competition.owner_id) if participant.competition.owner_id else None
    if owner_id and owner_id in unique_ids:
        members[owner_id] = participant.competition.owner_id
    missing = [user_id for user_id in unique_ids if user_id not in members]
    if missing:
        raise serializers.ValidationError(
            {"admin_ids": "Every team admin must already be a member of this competition."}
        )
    keep = {members[user_id] for user_id in unique_ids}
    TeamAdmin.objects.filter(participant=participant).exclude(user_id__in=keep).delete()
    existing = set(
        TeamAdmin.objects.filter(participant=participant).values_list("user_id", flat=True)
    )
    TeamAdmin.objects.bulk_create(
        [TeamAdmin(participant=participant, user_id=user_id) for user_id in keep - existing]
    )


def squad_counts(participant: Participant) -> tuple[int, int]:
    pending_users = pending_pick_user_ids(participant)
    pending = len(pending_users)
    # Roster includes pending invitees; only count accepted (or name-only) players here.
    accepted = (
        participant.roster.filter(is_active=True)
        .exclude(user_id__in=[user_id for user_id in pending_users if user_id])
        .count()
    )
    return accepted, pending


def remove_from_team(participant: Participant, user) -> None:
    """Take a profile off this team's roster and drop competition membership if unused."""

    from apps.fixtures.models import LineupEntry

    members = list(
        RosterMember.objects.filter(participant=participant, user=user, is_active=True)
    )
    for member in members:
        LineupEntry.objects.filter(player=member).delete()
        member.delete()
    still_on_a_team = RosterMember.objects.filter(
        participant__competition_id=participant.competition_id,
        user=user,
        is_active=True,
    ).exists()
    if not still_on_a_team:
        Membership.objects.filter(
            competition_id=participant.competition_id,
            user=user,
            role=Role.MEMBER,
        ).delete()


def draft_teams(competition) -> list[Participant]:
    return list(
        competition.participants.filter(kind=Participant.Kind.TEAM, is_active=True).order_by("name")
    )


def next_draft_team(teams: list[Participant], size: int = MIN_TEAM_PLAYERS) -> Participant | None:
    """Snake order. Squad size is a minimum, not a cap — drafting can continue."""
    if not teams:
        return None
    totals = [sum(squad_counts(team)) for team in teams]
    count = len(teams)
    made = sum(totals)
    round_no, index = divmod(made, count)
    slot = index if round_no % 2 == 0 else count - 1 - index
    return teams[slot]


def draft_payload(competition) -> dict:
    teams = draft_teams(competition)
    rows = []
    for team in teams:
        accepted, pending = squad_counts(team)
        rows.append(
            {
                "id": str(team.id),
                "name": team.name,
                "accepted": accepted,
                "pending": pending,
                "total": accepted + pending,
            }
        )
    size = squad_size_for(competition)
    clock = next_draft_team(teams, size)
    drafted = (
        RosterMember.objects.filter(
            participant__competition=competition,
            participant__kind=Participant.Kind.TEAM,
            participant__is_active=True,
            is_active=True,
            user__isnull=False,
        )
        .select_related("user", "participant")
        .order_by("participant__name", "name")
    )
    return {
        "squad_size": size,
        "on_the_clock": None if clock is None else {"id": str(clock.id), "name": clock.name},
        "teams": rows,
        "picks": [
            {
                "user": str(member.user_id),
                "user_display_name": member.user.get_full_name(),
                "participant": str(member.participant_id),
                "team_name": member.participant.name,
            }
            for member in drafted
        ],
        "complete": bool(teams) and all(row["total"] >= size for row in rows),
    }


def _pick_auto_accepts(competition, user, actor) -> bool:
    """Drafted players and self-picks do not need a separate invite accept."""
    if getattr(actor, "id", None) == getattr(user, "id", None):
        return True
    return team_entry_mode(competition) == "draft"


def create_manual_team_player(
    participant: Participant,
    actor,
    *,
    display_name: str,
    given_name: str = "",
    family_name: str = "",
    date_of_birth=None,
    id_number: str = "",
    phone: str = "",
    email: str = "",
    password: str = "",
    document_file=None,
    document_kind: str | None = None,
) -> tuple[TeamPick, object]:
    """Owner/league admin/team admin creates a player and auto-joins them.

    No invite accept. Optional email/password so they can sign in later.
    Optional ID or birth-certificate scan is stored on that profile.
    """
    from django.conf import settings

    from apps.accounts.models import IdentityDocument
    from apps.competitions.invites import create_guest

    def sniff(head: bytes) -> str | None:
        if head.startswith(b"%PDF"):
            return "application/pdf"
        if head.startswith(b"\xff\xd8\xff"):
            return "image/jpeg"
        if head.startswith(b"\x89PNG\r\n\x1a\n"):
            return "image/png"
        if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
            return "image/webp"
        if head[4:8] == b"ftyp" and head[8:12] in {b"heic", b"heix", b"mif1", b"msf1"}:
            return "image/heic"
        return None

    if participant.kind != Participant.Kind.TEAM:
        raise serializers.ValidationError({"participant": "Only teams can add manual players."})
    if not team_entry_is_open(participant.competition):
        raise serializers.ValidationError(
            {"team_entry": "Add every team first, then start picking or drafting."}
        )

    name = " ".join(str(display_name or "").split()).strip()
    if not name:
        raise serializers.ValidationError({"display_name": "Enter the player's name."})

    kind = (document_kind or "").strip() or None
    if document_file is not None:
        if kind not in IdentityDocument.Kind.values:
            raise serializers.ValidationError(
                {"document_kind": "Choose ID document, birth certificate, or passport."}
            )
        if document_file.size > settings.MAX_DOCUMENT_BYTES:
            limit = settings.MAX_DOCUMENT_BYTES // (1024 * 1024)
            raise serializers.ValidationError(
                {"document": f"Documents must be {limit} MB or smaller."}
            )
        head = document_file.read(16)
        document_file.seek(0)
        if sniff(head) is None:
            raise serializers.ValidationError(
                {"document": "Upload a PDF or a photo (JPEG, PNG, WebP or HEIC)."}
            )
    elif kind:
        raise serializers.ValidationError({"document": "Choose a file to scan."})

    user = create_guest(
        name,
        given_name=given_name,
        family_name=family_name,
        date_of_birth=date_of_birth,
        id_number=id_number,
        phone=phone,
        email=email,
        password=password,
    )
    pick = offer_team_pick(participant, user, actor)
    # Manual players never wait on an invite — they are already with the team.
    if pick.status != TeamPick.Status.ACCEPTED:
        pick = confirm_team_pick(pick, actor)

    if document_file is not None and kind:
        content_type = sniff(document_file.read(16)) or "application/octet-stream"
        document_file.seek(0)
        IdentityDocument.objects.create(
            user=user,
            kind=kind,
            file=document_file,
            original_name=(getattr(document_file, "name", "") or "")[:255],
            content_type=content_type,
            size_bytes=document_file.size,
        )

    return pick, user


def offer_team_pick(participant: Participant, user, actor) -> TeamPick:
    """Put a profile on a team straight away.

    They join the roster immediately. Until they accept (pick mode), they cannot
    be named on a team sheet. Declining removes them from the team. Draft and
    self-picks are accepted at once.
    """
    if participant.kind != Participant.Kind.TEAM:
        raise serializers.ValidationError({"user": "Pick profiles onto a team."})

    from apps.competitions.demo import demo_is_active, is_demo_profile

    if is_demo_profile(user) and not demo_is_active(participant.competition):
        raise serializers.ValidationError(
            {"user": "Demo profiles belong to demos only — they cannot join a real competition."}
        )

    role = (
        Membership.objects.filter(competition=participant.competition, user=user)
        .values_list("role", flat=True)
        .first()
    )
    if role in (Role.OWNER, Role.ADMIN):
        if getattr(actor, "id", None) != user.id:
            raise serializers.ValidationError(
                {"user": "An admin can only add themselves to a team."}
            )
    elif role not in (None, Role.MEMBER):
        raise serializers.ValidationError({"user": f"{user.get_full_name()} can't join a team."})

    competition_id = participant.competition_id
    if RosterMember.objects.filter(
        participant__competition_id=competition_id, user=user, is_active=True
    ).exists():
        raise serializers.ValidationError(
            {"user": "That profile is already on a team in this league."}
        )

    pending = TeamPick.objects.filter(
        participant__competition_id=competition_id,
        user=user,
        status=TeamPick.Status.PENDING,
    ).first()
    if pending is not None:
        if pending.participant_id == participant.id:
            add_profile_to_team(participant, user, actor, field="user")
            if _pick_auto_accepts(participant.competition, user, actor):
                return confirm_team_pick(pending, actor)
            return pending
        raise serializers.ValidationError(
            {"user": "That profile already has a pick waiting in this league."}
        )

    pick = TeamPick.objects.create(
        participant=participant,
        user=user,
        invited_by=actor if getattr(actor, "is_authenticated", False) else None,
    )
    # On the team immediately; accept only unlocks the team sheet.
    add_profile_to_team(participant, user, actor, field="user")
    if _pick_auto_accepts(participant.competition, user, actor):
        return confirm_team_pick(pick, actor)
    _notify_team_invite(pick, actor, accepted=False)
    return pick


def _notify_team_invite(pick: TeamPick, actor, *, accepted: bool) -> None:
    from apps.notifications.services import notify_users

    team = pick.participant
    invited_by = actor.get_full_name() if getattr(actor, "is_authenticated", False) else "A team"
    if accepted:
        title = f"You joined {team.name}"
        body = (
            f"{invited_by} added you to {team.name} in {team.competition.name}. "
            "You can be named on the team sheet."
        )
    else:
        title = f"{team.name} picked you"
        body = (
            f"{invited_by} invited you to join {team.name} in {team.competition.name}. "
            "You are on the team now — accept to be named on a team sheet, or decline to leave."
        )
    notify_users(
        [pick.user],
        kind="team-invite",
        title=title,
        body=body,
        competition=team.competition,
        category="announcements",
        data={
            "competition_id": str(team.competition_id),
            "pick_id": str(pick.id),
            "path": f"/tabs/competitions/{team.competition_id}",
        },
    )


def confirm_team_pick(pick: TeamPick, actor=None) -> TeamPick:
    """Mark a pending pick accepted so the player can be named on team sheets."""

    if pick.status != TeamPick.Status.PENDING:
        raise serializers.ValidationError({"status": "This pick is already settled."})
    add_profile_to_team(pick.participant, pick.user, actor or pick.user, field="user")
    now = timezone.now()
    pick.status = TeamPick.Status.ACCEPTED
    pick.responded_at = now
    pick.save(update_fields=["status", "responded_at", "updated_at"])
    TeamPick.objects.filter(
        participant__competition_id=pick.participant.competition_id,
        user_id=pick.user_id,
        status=TeamPick.Status.PENDING,
    ).exclude(pk=pick.pk).update(status=TeamPick.Status.DECLINED, responded_at=now)
    if actor is not None:
        _notify_team_invite(pick, actor, accepted=True)
    return pick


def accept_team_pick(pick: TeamPick, actor) -> TeamPick:
    if pick.user_id != getattr(actor, "id", None):
        raise PermissionDenied("Only the picked profile can accept.")
    return confirm_team_pick(pick, actor)


def retract_draft_pick(member: RosterMember, actor) -> TeamPick | None:
    """Take a drafted player off the board so the pick can be made again."""

    competition = member.participant.competition
    if team_entry_mode(competition) != "draft":
        raise serializers.ValidationError({"user": "This competition does not use a draft."})
    if (
        member.appearances.exists()
        or member.lineup_entries.exists()
        or member.match_ratings.exists()
    ):
        raise serializers.ValidationError(
            {"user": "That player has already featured. You cannot undraft them."}
        )

    user = member.user
    pick = (
        TeamPick.objects.filter(
            participant=member.participant,
            user=user,
            status=TeamPick.Status.ACCEPTED,
        )
        .order_by("-responded_at", "-created_at")
        .first()
        if user is not None
        else None
    )
    member.delete()
    if pick is not None:
        pick.status = TeamPick.Status.DECLINED
        pick.responded_at = timezone.now()
        pick.save(update_fields=["status", "responded_at", "updated_at"])
    if user is not None:
        still_on_a_team = RosterMember.objects.filter(
            participant__competition=competition,
            user=user,
            is_active=True,
        ).exists()
        if not still_on_a_team:
            Membership.objects.filter(
                competition=competition,
                user=user,
                role=Role.MEMBER,
            ).delete()
    return pick


def decline_team_pick(pick: TeamPick, actor) -> TeamPick:
    """Decline or withdraw a pick. The player leaves the team."""

    is_invitee = pick.user_id == getattr(actor, "id", None)
    can_withdraw = user_is_team_admin(pick.participant, actor) or has_at_least(
        pick.participant.competition, actor, Role.ADMIN
    )
    if not is_invitee and not can_withdraw:
        raise PermissionDenied(
            "Only the picked profile, a team admin, or a competition admin can decline."
        )
    if pick.status != TeamPick.Status.PENDING:
        raise serializers.ValidationError({"status": "This pick is already settled."})
    pick.status = TeamPick.Status.DECLINED
    pick.responded_at = timezone.now()
    pick.save(update_fields=["status", "responded_at", "updated_at"])
    remove_from_team(pick.participant, pick.user)
    return pick


class TeamPickSerializer(serializers.ModelSerializer):
    user_display_name = serializers.SerializerMethodField()
    user_email = serializers.EmailField(source="user.email", read_only=True)
    team_name = serializers.CharField(source="participant.name", read_only=True)
    competition = serializers.UUIDField(source="participant.competition_id", read_only=True)
    competition_name = serializers.CharField(source="participant.competition.name", read_only=True)

    class Meta:
        model = TeamPick
        fields = [
            "id",
            "participant",
            "team_name",
            "competition",
            "competition_name",
            "user",
            "user_display_name",
            "user_email",
            "status",
            "created_at",
            "responded_at",
        ]
        read_only_fields = [
            "id",
            "participant",
            "team_name",
            "competition",
            "competition_name",
            "user_display_name",
            "user_email",
            "status",
            "created_at",
            "responded_at",
        ]

    def get_user_display_name(self, obj: TeamPick) -> str:
        return obj.user.get_full_name()


class ParticipantSerializer(serializers.ModelSerializer):
    roster = RosterMemberSerializer(many=True, read_only=True)
    pending_count = serializers.SerializerMethodField()
    pending_user_ids = serializers.SerializerMethodField()
    admins = serializers.SerializerMethodField()
    admin_ids = serializers.ListField(
        child=serializers.UUIDField(), write_only=True, required=False
    )
    stage_ids = serializers.PrimaryKeyRelatedField(
        source="stages", many=True, queryset=Stage.objects.all(), required=False
    )
    member_ids = serializers.ListField(
        child=serializers.UUIDField(), write_only=True, required=False
    )
    user = serializers.UUIDField(
        write_only=True,
        required=False,
        help_text="The profile entering, for competitions whose individuals are profiles.",
    )

    class Meta:
        model = Participant
        fields = [
            "id",
            "kind",
            "name",
            "short_name",
            "description",
            "logo_url",
            "managed_by",
            "admins",
            "admin_ids",
            "seed",
            "is_active",
            "metadata",
            "stage_ids",
            "roster",
            "pending_count",
            "pending_user_ids",
            "member_ids",
            "user",
        ]
        extra_kwargs = {"name": {"required": False}}
        read_only_fields = ["admins"]

    def _pending_picks(self, obj: Participant):
        cached = getattr(obj, "_prefetched_objects_cache", {}).get("picks")
        if cached is not None:
            return [pick for pick in cached if pick.status == TeamPick.Status.PENDING]
        return list(obj.picks.filter(status=TeamPick.Status.PENDING))

    def get_pending_count(self, obj: Participant) -> int:
        return len(self._pending_picks(obj))

    def get_pending_user_ids(self, obj: Participant) -> list[str]:
        return [str(pick.user_id) for pick in self._pending_picks(obj)]

    def get_admins(self, obj: Participant) -> list[dict]:
        if obj.kind != Participant.Kind.TEAM:
            return []
        cached = getattr(obj, "_prefetched_objects_cache", {}).get("admins")
        rows = list(cached) if cached is not None else list(
            obj.admins.select_related("user").all()
        )
        return [
            {"id": str(row.user_id), "display_name": row.user.get_full_name()}
            for row in rows
        ]

    def to_representation(self, instance: Participant) -> dict:
        self.fields["roster"].context.update(
            {
                **self.context,
                "pending_pick_users": {
                    pick.user_id for pick in self._pending_picks(instance)
                },
            }
        )
        return super().to_representation(instance)

    def validate_stage_ids(self, stages: list[Stage]) -> list[Stage]:
        competition = self.context.get("competition")
        if competition and any(stage.competition_id != competition.id for stage in stages):
            raise serializers.ValidationError("Stages must belong to the same competition.")
        return stages

    def _allowed_entrants(self) -> list[str]:
        competition = self.context.get("competition")
        settings = getattr(competition, "settings_json", None) or {}
        allowed = list(settings.get("participant_types") or [])
        primary = settings.get("participant_type") or "team"
        if primary not in allowed:
            allowed.insert(0, primary)
        return allowed or ["team"]

    def _entrant_type(self) -> str:
        return self._allowed_entrants()[0]

    def validate(self, attrs: dict) -> dict:
        from .demo import demo_is_active

        entrant_type = self._entrant_type()
        allowed = self._allowed_entrants()
        competition = self.context.get("competition")
        if self.instance is None and competition is not None and demo_is_active(competition):
            raise serializers.ValidationError(
                {
                    "name": (
                        "This is a one-hour demo. It cannot take your own entrants. "
                        "Create a new competition when you are ready to set one up."
                    )
                }
            )
        named = bool((attrs.get("name") or "").strip())
        if self.instance is None and "individual" in allowed and "pair" in allowed:
            member_ids = list(dict.fromkeys(attrs.get("member_ids") or []))
            if len(member_ids) == 2:
                if not named:
                    raise serializers.ValidationError({"name": "Name the pair."})
                attrs["kind"] = Participant.Kind.TEAM
                attrs["member_ids"] = member_ids
                return attrs
            attrs["kind"] = Participant.Kind.INDIVIDUAL
            attrs.pop("member_ids", None)
            return _as_profile_entrant(competition, attrs)
        if self.instance is None and entrant_type == "individual":
            attrs["kind"] = Participant.Kind.INDIVIDUAL
            attrs.pop("member_ids", None)
            return _as_profile_entrant(competition, attrs)
        attrs.pop("user", None)
        if self.instance is None and not named:
            raise serializers.ValidationError({"name": "Give the entrant a name."})
        if self.instance is None and entrant_type == "pair":
            attrs["kind"] = Participant.Kind.TEAM
            attrs.pop("member_ids", None)
            return attrs
        if self.instance is None:
            if attrs.get("kind") == Participant.Kind.INDIVIDUAL:
                raise serializers.ValidationError({"kind": "Add a team instead of a player."})
            attrs["kind"] = Participant.Kind.TEAM
        kind = attrs.get("kind")
        if kind is None and self.instance is not None:
            kind = self.instance.kind
        creating_team = self.instance is None and kind == Participant.Kind.TEAM
        converting = (
            self.instance is not None
            and kind == Participant.Kind.TEAM
            and self.instance.kind != Participant.Kind.TEAM
        )
        if creating_team or converting:
            competition = self.context.get("competition")
            mode = team_entry_mode(competition)
            member_ids = list(dict.fromkeys(attrs.get("member_ids") or []))
            if mode in {"pick", "draft"}:
                # Teams can still be named after picking/drafting starts (late joiners).
                # Squads are filled on the team profile, not in this create call.
                if member_ids:
                    raise serializers.ValidationError(
                        {
                            "member_ids": (
                                "Name the team first. Pick or draft players on the team profile."
                            )
                        }
                    )
                attrs.pop("member_ids", None)
            else:
                attrs.pop("member_ids", None)
        return attrs

    def create(self, validated_data: dict) -> Participant:
        member_ids = [str(value) for value in validated_data.pop("member_ids", []) or []]
        admin_ids = validated_data.pop("admin_ids", None)
        entrant_user = validated_data.pop("entrant_user", None)
        validated_data.pop("user", None)
        actor = self.context["request"].user
        with transaction.atomic():
            if entrant_user is not None:
                validated_data["managed_by"] = entrant_user
            participant = super().create(validated_data)
            if entrant_user is not None:
                _enter_profile(participant, entrant_user, actor)
            if member_ids:
                users = {str(user.id): user for user in User.objects.filter(id__in=member_ids)}
                if len(users) != len(set(member_ids)):
                    raise serializers.ValidationError({"member_ids": "Choose profiles that exist."})
                for user_id in member_ids:
                    offer_team_pick(participant, users[user_id], actor)
            if admin_ids is not None:
                set_team_admins(participant, admin_ids, actor)
        return participant

    def update(self, instance: Participant, validated_data: dict) -> Participant:
        validated_data.pop("member_ids", None)
        validated_data.pop("user", None)
        admin_ids = validated_data.pop("admin_ids", None)
        with transaction.atomic():
            participant = super().update(instance, validated_data)
            if admin_ids is not None:
                set_team_admins(participant, admin_ids, self.context["request"].user)
        return participant


class ParticipantBulkSerializer(serializers.Serializer):
    """A pasted list or a spreadsheet column. One request creates every new name."""

    names = serializers.ListField(
        child=serializers.CharField(allow_blank=True, max_length=200),
        allow_empty=False,
        max_length=200,
    )


def _as_profile_entrant(competition, attrs: dict) -> dict:
    """An individual entrant is a profile: its name comes from the profile."""

    attrs["entrant_user"] = _profile_entrant(competition, attrs.pop("user", None))
    attrs["name"] = _entrant_name(competition, attrs["entrant_user"])
    return attrs


def _profile_entrant(competition, user_id):
    """The profile entering an individual competition, once per competition."""

    if not user_id:
        raise serializers.ValidationError(
            {"user": "Search for a profile and choose who is entering."}
        )
    user = User.objects.filter(pk=user_id, is_active=True).first()
    if user is None:
        raise serializers.ValidationError({"user": "Choose a profile that exists."})
    from apps.competitions.demo import demo_is_active, is_demo_profile

    if is_demo_profile(user) and not demo_is_active(competition):
        raise serializers.ValidationError(
            {"user": "Demo profiles belong to demos only — they cannot join a real competition."}
        )
    entered = (
        RosterMember.objects.filter(participant__competition=competition, user=user).exists()
        or competition.participants.filter(managed_by=user).exists()
    )
    if entered:
        raise serializers.ValidationError({"user": "That profile is already in this competition."})
    return user


def _entrant_name(competition, user) -> str:
    name = (user.get_full_name() or user.email).strip()
    if competition.participants.filter(name=name).exists():
        name = f"{name} ({user.email})"
    return name[:200]


def _enter_profile(participant: Participant, user, actor) -> RosterMember:
    """Make the profile a member and link it to its entrant so events name them."""

    membership = Membership.objects.filter(competition=participant.competition, user=user).first()
    if membership is None:
        invited_by = actor if getattr(actor, "is_authenticated", False) else None
        Membership.objects.create(
            competition=participant.competition,
            user=user,
            role=Role.MEMBER,
            invited_by=invited_by,
        )
    elif membership.role in (Role.OWNER, Role.ADMIN):
        if getattr(actor, "id", None) != user.id:
            raise serializers.ValidationError({"user": "An admin can only enter themselves."})
    elif membership.role != Role.MEMBER:
        raise serializers.ValidationError(
            {"user": f"{user.get_full_name()} scores this competition and cannot enter it."}
        )
    return RosterMember.objects.create(
        participant=participant, user=user, name=user.get_full_name() or user.email
    )


class CompetitionInviteSerializer(serializers.ModelSerializer):
    user = UserSummarySerializer(read_only=True)
    competition_name = serializers.CharField(source="competition.name", read_only=True)
    competition_sport = serializers.CharField(source="competition.sport", read_only=True)
    competition_is_private = serializers.BooleanField(
        source="competition.is_private", read_only=True
    )
    invited_by_name = serializers.SerializerMethodField()

    class Meta:
        model = CompetitionInvite
        fields = [
            "id",
            "competition",
            "competition_name",
            "competition_sport",
            "competition_is_private",
            "user",
            "role",
            "status",
            "invited_by_name",
            "created_at",
            "responded_at",
        ]
        read_only_fields = fields

    def get_invited_by_name(self, obj: CompetitionInvite) -> str:
        return obj.invited_by.get_full_name() if obj.invited_by else ""


class MembershipSerializer(serializers.ModelSerializer):
    user = UserSummarySerializer(read_only=True)
    user_id = serializers.UUIDField(write_only=True, required=False)
    email = serializers.EmailField(write_only=True, required=False)
    member_email = serializers.EmailField(source="user.email", read_only=True)

    class Meta:
        model = Membership
        fields = ["id", "user", "user_id", "email", "member_email", "role", "created_at"]
        read_only_fields = ["id", "member_email", "created_at"]

    def validate(self, attrs: dict) -> dict:
        if self.instance is None and not attrs.get("user_id") and not attrs.get("email"):
            raise serializers.ValidationError("Provide either user_id or email.")
        return attrs

    def validate_role(self, value: str) -> str:
        # Ownership transfers are a deliberate, separate action.
        if value == Role.OWNER:
            raise serializers.ValidationError(
                "Use the transfer-ownership endpoint to change the owner."
            )
        return value


class LiveMatchSideSerializer(serializers.Serializer):
    """Compact side for Discover / list cards — name and score only."""

    name = serializers.CharField()
    short_name = serializers.CharField()
    score = serializers.CharField()
    position = serializers.IntegerField()


class LiveMatchCardSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    label = serializers.CharField()
    sides = LiveMatchSideSerializer(many=True)


class CompetitionListSerializer(serializers.ModelSerializer):
    owner = UserSummarySerializer(read_only=True)
    participant_count = serializers.IntegerField(read_only=True)
    my_role = serializers.SerializerMethodField()
    scoring_basis = serializers.SerializerMethodField()
    is_demo = serializers.SerializerMethodField()
    demo_expires_at = serializers.SerializerMethodField()
    live_count = serializers.SerializerMethodField()
    live_matches = serializers.SerializerMethodField()

    class Meta:
        model = Competition
        fields = [
            "id",
            "name",
            "slug",
            "description",
            "sport",
            "logo_url",
            "banner_url",
            "format",
            "status",
            "is_private",
            "show_on_landing",
            "open_to_scouts",
            "starts_on",
            "ends_on",
            "owner",
            "participant_count",
            "my_role",
            "scoring_basis",
            "is_demo",
            "demo_expires_at",
            "live_count",
            "live_matches",
            "deleted_at",
            "created_at",
        ]

    def get_my_role(self, obj: Competition) -> str | None:
        request = self.context.get("request")
        return role_in(obj, request.user) if request else None

    def get_scoring_basis(self, obj: Competition) -> str:
        settings = obj.settings_json or {}
        basis = settings.get("scoring_basis")
        if basis in {"results", "criteria"}:
            return basis
        if settings.get("table_mode") == "points":
            return "criteria"
        return "results"

    def get_is_demo(self, obj: Competition) -> bool:
        from .demo import demo_is_active

        return demo_is_active(obj)

    def get_demo_expires_at(self, obj: Competition) -> str | None:
        from .demo import demo_expires_at

        when = demo_expires_at(obj)
        return when.isoformat() if when is not None else None

    def get_live_count(self, obj: Competition) -> int:
        if hasattr(obj, "live_count"):
            return int(obj.live_count or 0)
        rows = getattr(obj, "_live_fixtures", None)
        return len(rows) if rows is not None else 0

    def get_live_matches(self, obj: Competition) -> list[dict]:
        rows = getattr(obj, "_live_fixtures", None)
        if not rows:
            return []
        payload = []
        for fixture in rows[:3]:
            sides = sorted(fixture.sides.all(), key=lambda side: side.position)
            payload.append(
                {
                    "id": fixture.id,
                    "label": fixture.label,
                    "sides": [
                        {
                            "name": side.participant.name,
                            "short_name": side.participant.short_name or side.participant.name,
                            "score": format(side.score.normalize(), "f")
                            if hasattr(side.score, "normalize")
                            else str(side.score),
                            "position": side.position,
                        }
                        for side in sides
                    ],
                }
            )
        return LiveMatchCardSerializer(payload, many=True).data


class CompetitionSponsorSerializer(serializers.ModelSerializer):
    contact = UserSummarySerializer(source="contact_user", read_only=True)
    contact_user_id = serializers.UUIDField(required=False, allow_null=True, write_only=True)
    # CharField so bare domains reach validate_href before URL checks run.
    href = serializers.CharField(required=False, allow_blank=True, max_length=200)

    class Meta:
        model = CompetitionSponsor
        fields = [
            "id",
            "name",
            "logo_url",
            "href",
            "visible",
            "display_order",
            "contact",
            "contact_user_id",
        ]
        read_only_fields = ["id", "contact"]

    def validate_name(self, value: str) -> str:
        name = value.strip()
        if not name:
            raise serializers.ValidationError("Give the sponsor a name.")
        return name

    def validate_href(self, value: str) -> str:
        href = (value or "").strip()
        if not href:
            return ""
        if "://" not in href:
            href = f"https://{href}"
        from django.core.exceptions import ValidationError as DjangoValidationError
        from django.core.validators import URLValidator

        try:
            URLValidator()(href)
            if len(href) > 200:
                raise DjangoValidationError("Too long.")
        except DjangoValidationError as exc:
            raise serializers.ValidationError(
                "Enter a website such as example.com or https://example.com."
            ) from exc
        return href

    def validate_contact_user_id(self, value):
        if value is None:
            return None
        user = User.objects.filter(pk=value, is_active=True).first()
        if not user:
            raise serializers.ValidationError("That person is not on Fair Measure.")
        return value

    def create(self, validated_data):
        contact_id = validated_data.pop("contact_user_id", serializers.empty)
        sponsor = super().create(validated_data)
        if contact_id is not serializers.empty:
            sponsor.contact_user_id = contact_id
            sponsor.save(update_fields=["contact_user_id", "updated_at"])
        return sponsor

    def update(self, instance, validated_data):
        contact_id = validated_data.pop("contact_user_id", serializers.empty)
        sponsor = super().update(instance, validated_data)
        if contact_id is not serializers.empty:
            sponsor.contact_user_id = contact_id
            sponsor.save(update_fields=["contact_user_id", "updated_at"])
        return sponsor


class PartnershipMessageSerializer(serializers.ModelSerializer):
    author = UserSummarySerializer(read_only=True)

    class Meta:
        model = PartnershipMessage
        fields = ["id", "author", "body", "created_at"]
        read_only_fields = ["id", "author", "created_at"]

    def validate_body(self, value: str) -> str:
        body = value.strip()
        if len(body) < 1:
            raise serializers.ValidationError("Write a short message.")
        if len(body) > 4000:
            raise serializers.ValidationError("Keep the message under 4000 characters.")
        return body


class CompetitionDetailSerializer(CompetitionListSerializer):
    scoring_categories = ScoringCategorySerializer(many=True, read_only=True)
    rules = RuleSerializer(many=True, read_only=True)
    points_policy = PointsPolicySerializer(read_only=True)
    stages = StageSerializer(many=True, read_only=True)
    participants = ParticipantSerializer(many=True, read_only=True)
    can_post = serializers.SerializerMethodField()
    scouting_eligible = serializers.SerializerMethodField(
        help_text="Whether this is a sport that can be opened to scouts."
    )
    season_finished = serializers.SerializerMethodField(
        help_text="True when every remaining fixture is finished and a new season can be scheduled."
    )
    kids_ad_bands = serializers.SerializerMethodField(
        help_text=(
            "Age bands of children on a Kids board (early/middle/teen). "
            "Empty when not a Kids board or no usable ages. Used to pick a Kids house ad."
        )
    )
    message_policy = serializers.SerializerMethodField(
        help_text="Paid-channel switches, today's sends, and the WhatsApp prices shown before opt-in."
    )
    sponsors = serializers.SerializerMethodField(
        help_text=(
            "Sponsors on this competition. Visitors receive only those marked visible. "
            "Owners and admins also receive hidden ones, so they can turn visibility on."
        )
    )
    can_partner_chat = serializers.SerializerMethodField(
        help_text="Whether the caller may open the Partners group inbox with owner and admins."
    )
    contest = serializers.SerializerMethodField(
        help_text=(
            "Staged-contest summary: whether the board has scoring stages or a weighted blend, "
            "and which kind of entry entrants submit (none when entries are off)."
        )
    )

    class Meta(CompetitionListSerializer.Meta):
        fields = [
            *CompetitionListSerializer.Meta.fields,
            "can_post",
            "scouting_eligible",
            "season_finished",
            "kids_ad_bands",
            "sponsors",
            "can_partner_chat",
            "contest",
            "message_policy",
            "whatsapp_updates",
            "sms_updates",
            "paid_message_daily_limit",
            "timezone",
            "match_weekdays",
            "settings_json",
            "scoring_categories",
            "rules",
            "points_policy",
            "stages",
            "participants",
            "updated_at",
        ]

    def to_representation(self, instance: Competition) -> dict:
        preset = (instance.settings_json or {}).get("preset")
        if preset in {"kpi", "workplace_kpi"} and not instance.scoring_categories.exists():
            from apps.workplace.services import ensure_kpi_scoring_categories

            ensure_kpi_scoring_categories(instance)
            cache = getattr(instance, "_prefetched_objects_cache", None)
            if isinstance(cache, dict):
                cache.pop("scoring_categories", None)
        return super().to_representation(instance)

    def get_contest(self, obj: Competition) -> dict:
        from .contest import entry_type, is_staged

        return {
            "staged": is_staged(obj),
            "stage_count": obj.scoring_stages.count(),
            "entry_type": entry_type(obj),
        }

    def get_can_post(self, obj: Competition) -> bool:
        from apps.social.access import takes_part

        request = self.context.get("request")
        return takes_part(obj, request.user) if request else False

    def get_scouting_eligible(self, obj: Competition) -> bool:
        from apps.scouting.catalog import sport_for_competition

        return sport_for_competition(obj.sport) is not None

    def get_season_finished(self, obj: Competition) -> bool:
        from .season import season_is_finished

        return season_is_finished(obj)

    def get_kids_ad_bands(self, obj: Competition) -> list[str]:
        from apps.kids.services import kids_ad_bands

        return kids_ad_bands(obj)

    def get_message_policy(self, obj: Competition) -> dict:
        from apps.notifications.channels import message_policy

        return message_policy(obj)

    def get_sponsors(self, obj: Competition) -> list[dict]:
        rows = list(obj.sponsors.all())
        request = self.context.get("request")
        if not request or not has_at_least(obj, request.user, Role.ADMIN):
            rows = [row for row in rows if row.visible]
        return CompetitionSponsorSerializer(rows, many=True).data

    def get_can_partner_chat(self, obj: Competition) -> bool:
        from .partnership import can_open_inbox

        request = self.context.get("request")
        if not request:
            return False
        return can_open_inbox(obj, request.user)


MAX_DAYS_AHEAD = 365


def released_preset(value: str, request) -> str:
    from apps.releases.services import feature_is_live, sport_is_live

    if value and not sport_is_live(value):
        raise serializers.ValidationError("This sport is not open yet.")
    if value == "kids" and not feature_is_live("kids"):
        raise serializers.ValidationError("Fair Measure Kids is not open yet.")
    if value == "clean_and_proud" and not feature_is_live("cleanup"):
        raise serializers.ValidationError("The Clean & Proud Challenge is not open yet.")
    return value


class CompetitionWriteSerializer(serializers.ModelSerializer):
    preset = serializers.ChoiceField(
        choices=sorted(PRESETS.keys()),
        required=False,
        write_only=True,
        help_text=(
            "Optional. Seeds scoring categories, a points policy and rules. "
            "Official presets lock that scoring. Only Custom stays editable."
        ),
    )
    scoring_categories = ScoringCategoryWriteSerializer(
        many=True,
        required=False,
        write_only=True,
        help_text=(
            "Used by Custom competitions. Official presets reject this field "
            "and keep their own scoring."
        ),
    )
    scoring_basis = serializers.ChoiceField(
        choices=["results", "criteria"],
        required=False,
        write_only=True,
        help_text="results scores fixtures as win/draw/loss. criteria sums the scoring criteria.",
    )
    league_points = serializers.DictField(
        child=serializers.DecimalField(max_digits=6, decimal_places=2),
        required=False,
        write_only=True,
        help_text="Custom VS competitions only: table points for a win, draw and loss.",
    )
    table_bonus = serializers.DictField(
        required=False,
        write_only=True,
        help_text=(
            "Custom VS competitions only: extra table points from scoring or "
            "from the winning or losing margin. Set enabled to false to switch them off."
        ),
    )

    participant_type = serializers.ChoiceField(
        choices=["team", "individual", "pair", "combination"],
        required=False,
        write_only=True,
        help_text=(
            "Custom competitions only: who takes part. Teams, individuals, pairs, or "
            "horse and rider combinations."
        ),
    )
    unit_count = serializers.IntegerField(
        required=False,
        write_only=True,
        help_text="Presets that offer it: how many periods a match has. Locked after creation.",
    )
    message_policy = serializers.SerializerMethodField(
        help_text="Paid-channel switches, today's sends, and the WhatsApp prices shown before opt-in."
    )

    def get_message_policy(self, obj: Competition) -> dict:
        from apps.notifications.channels import message_policy

        return message_policy(obj)

    def validate_entry_point(self, value: str) -> str:
        from apps.core.funnel import clean_token

        try:
            return clean_token(value)
        except ValueError as exc:
            raise serializers.ValidationError("Use letters, numbers and underscores.") from exc

    def validate_paid_message_daily_limit(self, value: int | None) -> int | None:
        if value is None:
            return None
        if value > 10000:
            raise serializers.ValidationError("Set a daily limit of 10000 or less.")
        return value

    cup_every_league_rounds = serializers.IntegerField(
        required=False,
        write_only=True,
        min_value=1,
        max_value=40,
        help_text="League and knockout: play a cup match day after this many league match days.",
    )
    cups = serializers.ListField(
        required=False,
        write_only=True,
        help_text="Named cups. Unique names. Send a name or {id, name} to rename. Only one cup runs at a time.",
    )
    entry_point = serializers.CharField(
        required=False,
        allow_blank=True,
        write_only=True,
        max_length=40,
        help_text="Where the organiser started this competition. Stored on the funnel, not the league.",
    )

    def validate_preset(self, value: str) -> str:
        return released_preset(value, self.context.get("request"))

    def _check_date_window(self, attrs: dict, starts_on) -> None:
        """New dates run from today to a year ahead; an untouched saved date is left alone."""

        tz_name = attrs.get("timezone") or getattr(self.instance, "timezone", "") or "UTC"
        try:
            today = timezone.now().astimezone(ZoneInfo(tz_name)).date()
        except (ZoneInfoNotFoundError, ValueError):
            today = timezone.localdate()

        def changed(field: str):
            value = attrs.get(field)
            if value and value != getattr(self.instance, field, None):
                return value
            return None

        errors = {}
        if new_start := changed("starts_on"):
            if new_start < today:
                errors["starts_on"] = "The start date cannot be in the past."
            elif new_start > today + timedelta(days=MAX_DAYS_AHEAD):
                errors["starts_on"] = "The start date must be within a year from today."
        if new_end := changed("ends_on"):
            latest = (starts_on or today) + timedelta(days=MAX_DAYS_AHEAD)
            if new_end < today:
                errors["ends_on"] = "The end date cannot be in the past."
            elif new_end > latest:
                errors["ends_on"] = "A competition can run for at most a year (365 days)."
        if errors:
            raise serializers.ValidationError(errors)

    def validate_league_points(self, value: dict) -> dict:
        unknown = set(value) - {"win", "draw", "loss"}
        if unknown:
            raise serializers.ValidationError("Use win, draw and loss.")
        return value

    def validate_cups(self, value: list) -> list[str]:
        from .cups import normalize_cup_entries

        if not isinstance(value, list):
            raise serializers.ValidationError("Send a list of cup names.")
        entries = normalize_cup_entries(value)
        self.context["cup_entries"] = entries
        return [entry["name"] for entry in entries]

    def validate_table_bonus(self, value: dict) -> dict:
        unknown = set(value) - TABLE_BONUS_KEYS
        if unknown:
            raise serializers.ValidationError(
                f"Unknown keys: {', '.join(sorted(unknown))}. Use {', '.join(sorted(TABLE_BONUS_KEYS))}."
            )
        return _normalize_table_bonus(value)

    class Meta:
        model = Competition
        fields = [
            "id",
            "name",
            "slug",
            "description",
            "sport",
            "logo_url",
            "banner_url",
            "format",
            "status",
            "is_private",
            "show_on_landing",
            "open_to_scouts",
            "whatsapp_updates",
            "sms_updates",
            "paid_message_daily_limit",
            "message_policy",
            "starts_on",
            "ends_on",
            "timezone",
            "match_weekdays",
            "settings_json",
            "preset",
            "scoring_categories",
            "scoring_basis",
            "league_points",
            "table_bonus",
            "participant_type",
            "unit_count",
            "cup_every_league_rounds",
            "cups",
            "entry_point",
        ]
        read_only_fields = ["id", "slug"]

    def _is_kids(self, attrs: dict) -> bool:
        """Family boards, whether the request says so or the saved competition already is one."""

        preset = attrs.get("preset")
        if preset == "kids":
            return True
        settings = attrs.get("settings_json")
        if not isinstance(settings, dict):
            settings = {}
        if self.instance is not None:
            stored = dict(self.instance.settings_json or {})
            stored.update(settings)
            settings = stored
        if settings.get("preset") == "kids" or settings.get("kids"):
            return True
        sport = attrs.get("sport")
        if not sport and preset:
            sport = (PRESETS.get(preset) or {}).get("sport", "")
        if not sport and self.instance is not None:
            sport = self.instance.sport
        return str(sport or "").strip().lower() == "kids"

    def validate_match_weekdays(self, value: list[int]) -> list[int]:
        if not isinstance(value, list) or any(
            not isinstance(day, int) or not 0 <= day <= 6 for day in value
        ):
            raise serializers.ValidationError(
                "match_weekdays must be a list of integers 0-6, where 0 is Monday."
            )
        return sorted(set(value))

    def validate(self, attrs: dict) -> dict:
        starts_on = attrs.get("starts_on", getattr(self.instance, "starts_on", None))
        ends_on = attrs.get("ends_on", getattr(self.instance, "ends_on", None))
        if starts_on and ends_on and ends_on < starts_on:
            raise serializers.ValidationError({"ends_on": "End date is before the start date."})
        self._check_date_window(attrs, starts_on)
        # Paystack unlocks: create without paid flags; turning on needs a paid
        # VisibilityPayment when keys are configured. Turning off stays free.
        from apps.billing.services import has_paid, payments_enabled

        preset_key = attrs.get("preset") or (
            (self.initial_data or {}).get("preset") if not self.instance else None
        )
        family_board = self._is_kids(attrs)
        if family_board:
            # Family boards are always private, whatever the request asks for.
            attrs["is_private"] = True
            attrs["show_on_landing"] = False

        if payments_enabled() and not family_board:
            was_private = bool(getattr(self.instance, "is_private", False)) if self.instance else False
            was_landing = (
                bool(getattr(self.instance, "show_on_landing", False)) if self.instance else False
            )
            if self.instance is None:
                # Create first, then pay from Setup — avoid orphan Paystack rows.
                # Kids keep the form's privacy (default private) so a family is not
                # published before a guardian chooses to open it.
                if preset_key != "kids":
                    attrs["is_private"] = False
                    attrs["show_on_landing"] = False
            else:
                if attrs.get("is_private") and not was_private:
                    if not has_paid(self.instance, "private"):
                        raise serializers.ValidationError(
                            {
                                "is_private": (
                                    "Pay for the private-competition unlock before turning this on."
                                )
                            }
                        )
                if attrs.get("show_on_landing") and not was_landing:
                    if attrs.get("is_private", was_private):
                        attrs["show_on_landing"] = False
                    elif not has_paid(self.instance, "landing"):
                        raise serializers.ValidationError(
                            {
                                "show_on_landing": (
                                    "Pay for landing-page placement before turning this on."
                                )
                            }
                        )

        is_private = attrs.get("is_private", getattr(self.instance, "is_private", False))
        show_on_landing = attrs.get(
            "show_on_landing", getattr(self.instance, "show_on_landing", False)
        )
        if is_private and attrs.get("show_on_landing"):
            raise serializers.ValidationError(
                {
                    "show_on_landing": (
                        "Private competitions cannot appear on the landing page. "
                        "Make the competition public first."
                    )
                }
            )
        if is_private:
            attrs["show_on_landing"] = False
        elif "show_on_landing" in attrs:
            attrs["show_on_landing"] = bool(show_on_landing)
        if self._is_kids(attrs):
            if attrs.get("open_to_scouts"):
                raise serializers.ValidationError(
                    {
                        "open_to_scouts": (
                            "Kids competitions cannot be opened to scouts."
                        )
                    }
                )
            attrs["open_to_scouts"] = False
        else:
            from apps.scouting.catalog import sport_for_competition

            preset_sport = (PRESETS.get(attrs.get("preset") or "") or {}).get("sport", "")
            sport = attrs.get("sport") or preset_sport or getattr(self.instance, "sport", "")
            scoutable = sport_for_competition(sport) is not None
            # Off unless this request turns it on. A later save must not reopen it.
            if attrs.get("open_to_scouts") and not scoutable:
                raise serializers.ValidationError(
                    {
                        "open_to_scouts": (
                            "Only sport competitions can be opened to scouts. "
                            "Choose a sport such as soccer, rugby or netball first."
                        )
                    }
                )
            if "open_to_scouts" in attrs:
                attrs["open_to_scouts"] = bool(attrs["open_to_scouts"]) and scoutable
            elif self.instance is None:
                attrs["open_to_scouts"] = False
        if self.instance is None and attrs.get("preset") == "custom":
            categories = attrs.get("scoring_categories") or []
            if not any(str(item.get("name", "")).strip() for item in categories):
                raise serializers.ValidationError(
                    {
                        "scoring_categories": (
                            "Define at least one scoring criterion before creating a custom competition."
                        )
                    }
                )
        if self.instance is None and _preset_locks_scoring(attrs.get("preset")):
            if attrs.get("scoring_categories"):
                raise PermissionDenied(SCORING_LOCKED_MESSAGE)
            if attrs.get("scoring_basis"):
                raise PermissionDenied(SCORING_LOCKED_MESSAGE)
        if "unit_count" in attrs:
            choices = unit_count_choices(attrs.get("preset")) if self.instance is None else []
            if attrs["unit_count"] not in choices:
                raise serializers.ValidationError(
                    {
                        "unit_count": (
                            f"Choose one of: {', '.join(str(value) for value in choices)}."
                            if choices
                            else "The number of periods is set by the preset and is locked."
                        )
                    }
                )
        chosen_format = attrs.get("format")
        if chosen_format:
            if self.instance is None:
                preset_key = attrs.get("preset")
                rules = (
                    {"formats_allowed": PRESETS[preset_key].get("formats_allowed")}
                    if preset_key in PRESETS and preset_key != "custom"
                    else None
                )
            else:
                rules = self.instance.settings_json
            if not format_allowed(rules, chosen_format):
                raise serializers.ValidationError(
                    {"format": "This kind of competition does not support that format."}
                )
        settings = attrs.get("settings_json")
        if isinstance(settings, dict):
            _validate_game_time(settings, self.instance)
            _normalize_voting_settings(settings)
            _normalize_max_points_per_award(settings)
            _normalize_milestone_settings(settings)
            # Private competitions always keep ballots to members.
            will_be_private = attrs.get(
                "is_private",
                getattr(self.instance, "is_private", False) if self.instance else False,
            )
            from .contest_views import normalize_contest_settings

            normalize_contest_settings(settings, is_private=bool(will_be_private))
            if will_be_private and settings.get("points_by_voting"):
                settings["voting_open_to"] = "members"
            current_mode = team_entry_mode(self.instance) if self.instance is not None else None
            incoming_mode = settings.get("team_entry")
            if current_mode in {"pick", "draft"}:
                if incoming_mode in {"pick", "draft"} and incoming_mode != current_mode:
                    raise serializers.ValidationError(
                        {
                            "team_entry": (
                                "This competition already fills teams by "
                                f"{'picking' if current_mode == 'pick' else 'drafting'}. "
                                "A league uses one method."
                            )
                        }
                    )
                settings["team_entry"] = current_mode
            current_settings = (
                dict(self.instance.settings_json or {}) if self.instance is not None else {}
            )
            if current_settings.get("team_entry_open"):
                settings["team_entry_open"] = True
            elif settings.get("team_entry_open"):
                mode = team_entry_mode(self.instance) if self.instance is not None else None
                if incoming_mode in {"pick", "draft"}:
                    mode = incoming_mode
                if mode in {"pick", "draft"}:
                    teams = 0
                    if self.instance is not None:
                        teams = self.instance.participants.filter(
                            kind=Participant.Kind.TEAM, is_active=True
                        ).count()
                    if teams < 2:
                        raise serializers.ValidationError(
                            {
                                "team_entry_open": (
                                    "Add every team first. You need at least two before picking or drafting."
                                )
                            }
                        )
        return attrs

    def update(self, instance: Competition, validated_data: dict) -> Competition:
        before = (instance.settings_json or {}).copy()
        competition = self._update(instance, validated_data)
        after = competition.settings_json or {}
        if any(
            before.get(key) != after.get(key) for key in ("time_limit_minutes", "overtime_minutes")
        ):
            _apply_game_time_to_unstarted(competition)
        if _accumulates_as_vote_count(after):
            _force_vote_count_category_points(competition)
        return competition

    # Settings that stay editable once the scoring rules are locked. Everything
    # else (score types, targets, bonuses, tie-breaks, ...) belongs to the rules.
    LOCKED_EDITABLE_SETTINGS = (
        "time_limit_minutes",
        "overtime_minutes",
        "team_entry",
        "profile_entrants",
        "level",
        "programme",
        "cup_every_league_rounds",
        "cups",
        "team_entry_open",
        "score_all_on_criterion",
        "points_by_voting",
        "voting_visibility",
        "voting_open_to",
        "votes_per_member",
        "accumulate_as_vote_count",
        "max_points_per_award",
        "points_milestone_interval",
        "points_milestones",
    )

    def _update(self, instance: Competition, validated_data: dict) -> Competition:
        cups = validated_data.pop("cups", None)
        cup_every = validated_data.pop("cup_every_league_rounds", None)
        validated_data.pop("entry_point", None)
        current = dict(instance.settings_json or {})
        new_status = validated_data.get("status")
        previous_status = instance.status
        started_locks = current.get("lock_when_started") is True
        if (
            new_status == Competition.Status.ACTIVE
            and instance.status != Competition.Status.ACTIVE
            and not instance.participants.filter(is_active=True).exists()
        ):
            raise serializers.ValidationError(
                {
                    "status": (
                        "Add at least one entrant before opening this competition. "
                        "An empty league stays in draft status because there is nobody to score."
                    )
                }
            )
        if started_locks and new_status == "draft" and instance.status not in (None, "", "draft"):
            raise serializers.ValidationError(
                {"status": "A started competition cannot go back to draft; its rules are locked."}
            )
        if "settings_json" in validated_data:
            incoming = dict(validated_data.get("settings_json") or {})
            if "lock_when_started" in current:
                incoming["lock_when_started"] = current["lock_when_started"]
            else:
                incoming.pop("lock_when_started", None)
            if scoring_is_locked(instance):
                # Start from what is stored so omitted keys are never deleted,
                # then apply only the few settings that may change.
                merged = dict(current)
                for key in self.LOCKED_EDITABLE_SETTINGS:
                    if key in incoming:
                        merged[key] = incoming[key]
                if not started_locks:
                    merged["scoring_locked"] = True
                validated_data["settings_json"] = merged
            else:
                if current.get("preset") == "kids" or current.get("kids"):
                    # A family board stays a family board, so it can never be published.
                    stored_kids = dict(current.get("kids") or {})
                    incoming_kids = incoming.get("kids")
                    incoming["kids"] = {
                        **stored_kids,
                        **(incoming_kids if isinstance(incoming_kids, dict) else {}),
                        "deductions_enabled": False,
                        "sibling_compare": False,
                        "show_on_discover": False,
                    }
                    if current.get("preset") == "kids":
                        incoming["preset"] = "kids"
                validated_data["settings_json"] = incoming
        cup_entries = self.context.get("cup_entries") if cups is not None else None
        if cups is None and isinstance(validated_data.get("settings_json"), dict):
            raw_cups = validated_data["settings_json"].get("cups")
            if raw_cups is not None:
                from .cups import normalize_cup_entries

                cup_entries = normalize_cup_entries(raw_cups)
                cups = [entry["name"] for entry in cup_entries]
        if cups is not None or cup_every is not None:
            merged = dict(validated_data.get("settings_json") or current)
            if cups is not None:
                merged["cups"] = cups
            if cup_every is not None:
                merged["cup_every_league_rounds"] = int(cup_every)
            validated_data["settings_json"] = merged
        competition = super().update(instance, validated_data)
        if (
            previous_status != Competition.Status.ACTIVE
            and competition.status == Competition.Status.ACTIVE
        ):
            from apps.core.funnel import record_opened

            record_opened(competition, actor=self.context["request"].user)
        if cup_entries is not None:
            from .cups import sync_named_cups

            sync_named_cups(competition, cup_entries)
        return competition

    @transaction.atomic
    def create(self, validated_data: dict) -> Competition:
        preset_key = validated_data.pop("preset", None)
        custom_categories = validated_data.pop("scoring_categories", None)
        scoring_basis = validated_data.pop("scoring_basis", None)
        league_points = validated_data.pop("league_points", None)
        table_bonus = validated_data.pop("table_bonus", None)
        participant_type = validated_data.pop("participant_type", None)
        unit_count = validated_data.pop("unit_count", None)
        cup_every = validated_data.pop("cup_every_league_rounds", None)
        cups = validated_data.pop("cups", None)
        user = self.context["request"].user
        entry_point = validated_data.pop("entry_point", "")

        versus = preset_key == "custom" and scoring_basis == "results"
        if preset_key == "custom" and not versus:
            scoring_basis = "criteria"
            validated_data["match_weekdays"] = []
            validated_data["format"] = "freeform"
        if versus and validated_data.get("format") in (None, "", "freeform"):
            validated_data["format"] = "league"

        if preset_key and not validated_data.get("sport"):
            validated_data["sport"] = PRESETS[preset_key]["sport"]
        if preset_key and not validated_data.get("format"):
            validated_data["format"] = PRESETS[preset_key]["format"]
        # Scrabble (and other league-only presets) always create as a league.
        if preset_key in PRESETS:
            allowed = list(PRESETS[preset_key].get("formats_allowed") or [])
            if allowed == ["league"]:
                validated_data["format"] = "league"

        competition = Competition.objects.create(owner=user, **validated_data)
        Membership.objects.create(competition=competition, user=user, role=Role.OWNER)

        if preset_key:
            apply_preset(competition, preset_key, unit_count=unit_count)
        else:
            PointsPolicy.objects.create(competition=competition)

        if custom_categories is not None and preset_key == "kids":
            from apps.kids.catalogue import DEFAULT_BAND, band_measures

            default_names = {row["label"] for row in band_measures(DEFAULT_BAND)}
            sent_names = {item.get("name") for item in custom_categories}
            if sent_names == default_names or not custom_categories:
                custom_categories = None
            else:
                custom_categories = [
                    item for item in custom_categories if float(item.get("points") or 0) > 0
                ]
        if custom_categories is not None and preset_key == "clean_and_proud":
            # Template categories stay on the challenge scoreboard. Setup/create
            # edits land on ScoringCategory rows (with measure groups), like KPI.
            competition.scoring_categories.all().delete()
            used: set[str] = set()
            rows = []
            for index, item in enumerate(custom_categories):
                base = item.get("code") or slugify(item["name"])[:60] or f"score-{index + 1}"
                code = base
                counter = 2
                while code in used:
                    code = f"{base}-{counter}"
                    counter += 1
                used.add(code)
                rows.append(
                    ScoringCategory(
                        competition=competition,
                        name=item["name"],
                        code=code[:60],
                        description=item.get("description") or "",
                        points=item["points"],
                        max_points_per_award=item.get("max_points_per_award"),
                        affects_score=item.get("affects_score", True),
                        display_order=index,
                        measure_group=item.get("measure_group") or "",
                        is_deduction=bool(item.get("is_deduction")),
                    )
                )
            ScoringCategory.objects.bulk_create(rows)
        elif custom_categories is not None and (
            preset_key in (None, "custom") or not _preset_locks_scoring(preset_key)
        ):
            competition.scoring_categories.all().delete()
            used: set[str] = set()
            rows = []
            for index, item in enumerate(custom_categories):
                base = item.get("code") or slugify(item["name"])[:60] or f"score-{index + 1}"
                code = base
                counter = 2
                while code in used:
                    code = f"{base}-{counter}"
                    counter += 1
                used.add(code)
                vote_count = _accumulates_as_vote_count(competition.settings_json)
                affects = item.get("affects_score", True)
                points = 1 if (vote_count and affects) else item["points"]
                rows.append(
                    ScoringCategory(
                        competition=competition,
                        name=item["name"],
                        code=code[:60],
                        description=item.get("description") or "",
                        points=points,
                        max_points_per_award=item.get("max_points_per_award"),
                        affects_score=affects,
                        display_order=index,
                        measure_group=item.get("measure_group") or "",
                        is_deduction=bool(item.get("is_deduction")) and not (vote_count and affects),
                    )
                )
            ScoringCategory.objects.bulk_create(rows)
            if preset_key == "kids":
                from apps.kids.services import seed_measure_meta

                seed_measure_meta(competition)

        if scoring_basis and preset_key in (None, "custom"):
            settings = dict(competition.settings_json or {})
            settings["scoring_basis"] = scoring_basis
            settings["table_mode"] = "points" if scoring_basis == "criteria" else "head_to_head"
            if preset_key == "custom":
                # Requests from before the choice existed: VS meant teams, points meant people.
                entrants = participant_type or ("team" if versus else "individual")
                settings["participant_type"] = entrants
                settings["participant_types"] = [entrants]
                if entrants == "individual":
                    settings["profile_entrants"] = True
            if versus:
                points = {"win": 3, "draw": 1, "loss": 0, **(league_points or {})}
                settings["contest_type"] = "head_to_head"
                settings["league_points"] = {key: float(value) for key, value in points.items()}
                settings["formats_allowed"] = [
                    "league",
                    "knockout",
                    "league_knockout",
                    "groups_knockout",
                    "ladder",
                ]
                if table_bonus is not None:
                    table_bonus["scoring_code"] = _resolve_bonus_scoring_code(
                        competition, table_bonus.get("scoring_code") or ""
                    )
                    settings["table_bonus"] = table_bonus
                policy_defaults = {
                    "win_points": points["win"],
                    "draw_points": points["draw"],
                    "loss_points": points["loss"],
                }
                if table_bonus is not None:
                    policy_defaults.update(
                        {
                            "bonus_win_margin": table_bonus.get("win_margin"),
                            "bonus_win_points": table_bonus.get("win_points") or 0,
                            "bonus_loss_margin": table_bonus.get("loss_margin"),
                            "bonus_loss_points": table_bonus.get("loss_points") or 0,
                        }
                    )
                PointsPolicy.objects.update_or_create(
                    competition=competition,
                    defaults=policy_defaults,
                )
            competition.settings_json = settings
            competition.save(update_fields=["settings_json", "updated_at"])

        if versus:
            _ensure_match_events(competition)

        if (
            cup_every is not None
            or cups is not None
            or competition.format == Competition.Format.LEAGUE_KNOCKOUT
        ):
            settings = dict(competition.settings_json or {})
            settings["cup_every_league_rounds"] = int(
                cup_every or settings.get("cup_every_league_rounds") or 3
            )
            competition.settings_json = settings
            competition.save(update_fields=["settings_json", "updated_at"])
            from .cups import sync_named_cups

            sync_named_cups(
                competition,
                [{"name": name} for name in (cups or settings.get("cups") or ["Cup"])],
            )

        if _accumulates_as_vote_count(competition.settings_json):
            _force_vote_count_category_points(competition)

        from apps.core.funnel import record_draft

        record_draft(competition, user, entry_point=str(entry_point or ""))
        return competition


class ApplyPresetSerializer(serializers.Serializer):
    preset = serializers.ChoiceField(choices=sorted(PRESETS.keys()))
    replace_existing = serializers.BooleanField(
        default=False,
        help_text="Delete current scoring categories and rules before applying.",
    )

    def validate_preset(self, value: str) -> str:
        return released_preset(value, self.context.get("request"))


class TransferOwnershipSerializer(serializers.Serializer):
    user_id = serializers.UUIDField()


class NextSeasonSerializer(serializers.Serializer):
    """Schedule the next season or a knockout after the current one has finished."""

    kind = serializers.ChoiceField(choices=["season", "knockout"])
    starts_on = serializers.DateField()
    kickoff = serializers.TimeField(default=time(hour=15))
    weekdays = serializers.ListField(
        child=serializers.IntegerField(min_value=0, max_value=6),
        required=False,
    )
    minutes_between_fixtures = serializers.IntegerField(default=0, min_value=0, max_value=1440)
    double_round = serializers.BooleanField(default=False)
    location = serializers.CharField(required=False, allow_blank=True, default="")
    advance = serializers.IntegerField(
        required=False,
        min_value=2,
        help_text="How many sides from the table go into a knockout. Defaults to everyone.",
    )
