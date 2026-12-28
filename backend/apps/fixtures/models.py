"""Fixtures and the score events that decide them.

A fixture's score is never entered directly. It is the sum of its `ScoreEvent`
rows, each of which references a `ScoringCategory` belonging to the competition.
That indirection is what makes the platform sport-agnostic: every scoring
action is the same write, and correcting a mistake means deleting one event
rather than recalculating a total by hand.

`FixtureSide.score` is a denormalised cache of that sum. It is recomputed inside
the same transaction as any event change, so it can never drift.
"""

from __future__ import annotations

from decimal import Decimal

from django.conf import settings
from django.db import models
from django.db.models import F, Sum
from django.utils.translation import gettext_lazy as _

from apps.competitions.models import Competition, Participant, RosterMember, ScoringCategory, Stage
from apps.core.models import BaseModel


class Fixture(BaseModel):
    class Status(models.TextChoices):
        SCHEDULED = "scheduled", _("Scheduled")
        LIVE = "live", _("Live")
        COMPLETED = "completed", _("Completed")
        CONFIRMED = "confirmed", _("Confirmed")
        DISPUTED = "disputed", _("Disputed")
        POSTPONED = "postponed", _("Postponed")
        CANCELLED = "cancelled", _("Cancelled")
        FORFEIT = "forfeit", _("Forfeit")

    competition = models.ForeignKey(
        Competition, on_delete=models.CASCADE, related_name="fixtures"
    )
    stage = models.ForeignKey(
        Stage,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="fixtures",
    )
    round_number = models.PositiveIntegerField(null=True, blank=True)
    label = models.CharField(
        max_length=160, blank=True, help_text=_("e.g. 'Quarter-final 1' or 'Week 3'.")
    )
    scheduled_at = models.DateTimeField(null=True, blank=True, db_index=True)
    # The game's time limit. A game cannot kick off without one.
    duration_minutes = models.PositiveIntegerField(null=True, blank=True)
    # 0 means an admin removed overtime for this game.
    overtime_minutes = models.PositiveIntegerField(null=True, blank=True)
    location = models.CharField(max_length=240, blank=True)
    status = models.CharField(
        max_length=16, choices=Status.choices, default=Status.SCHEDULED, db_index=True
    )
    notes = models.TextField(blank=True)
    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    # Where a timed game is: first_half, half_time, second_half, extra_time, … (see phases.py).
    # Empty for games run without the match clock.
    phase = models.CharField(max_length=20, blank=True, default="")
    # Penalty shootout kicks in order: {"side", "player", "name", "scored"}.
    shootout = models.JSONField(default=list, blank=True)
    # Match-card sign-off (Phase 1 auto-confirms on full time; Phase 2 requires referee).
    confirmed_at = models.DateTimeField(null=True, blank=True)
    confirmed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="confirmed_fixtures",
    )
    confirmation_notes = models.TextField(blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_fixtures",
    )

    class Meta:
        ordering = ["scheduled_at", "created_at"]
        indexes = [
            models.Index(fields=["competition", "status"]),
            models.Index(fields=["competition", "scheduled_at"]),
        ]

    def __str__(self) -> str:
        names = " v ".join(side.participant.name for side in self.sides.all()[:4])
        return names or f"Fixture {self.id}"

    def save(self, *args, **kwargs) -> None:
        if self._state.adding and (self.duration_minutes is None or self.overtime_minutes is None):
            from apps.competitions.presets import default_game_time

            limit, overtime = default_game_time(self.competition.settings_json)
            if self.duration_minutes is None:
                self.duration_minutes = limit
            if self.overtime_minutes is None:
                self.overtime_minutes = overtime
        super().save(*args, **kwargs)

    def kickoff_problems(self) -> list[str]:
        """What still has to be set before this game can start."""

        from .matchday import team_sheet_kickoff_problems

        problems = []
        if not self.duration_minutes:
            problems.append("Set this game's time limit before kickoff.")
        accepted_ref = self.referees.filter(
            role="referee", status="accepted"
        ).exists()
        if not accepted_ref:
            if self.referees.filter(role="referee").exists():
                problems.append("The appointed referee must accept before kickoff.")
            else:
                problems.append("Pick the match officials before kickoff.")
        problems.extend(team_sheet_kickoff_problems(self))
        return problems

    @property
    def is_counted(self) -> bool:
        """Whether this fixture should affect the league table.

        Team-sheet sports only count after the referee signs the match card
        (``confirmed``). ``completed`` is full time awaiting that sign-off.
        """

        from .counted import fixture_is_counted

        return fixture_is_counted(self)

    def mark_confirmed(self, *, user=None, notes: str = "") -> None:
        """Sign off the digital match card and freeze the result for the table."""

        from django.utils import timezone

        self.status = self.Status.CONFIRMED
        self.confirmed_at = timezone.now()
        if user is not None:
            self.confirmed_by = user
        if notes:
            self.confirmation_notes = notes[:4000]
        if self.completed_at is None:
            self.completed_at = self.confirmed_at
        self.save(
            update_fields=[
                "status",
                "confirmed_at",
                "confirmed_by",
                "confirmation_notes",
                "completed_at",
                "updated_at",
            ]
        )

    def recalculate_scores(self) -> None:
        """Recompute each side's cached score from its events, then resolve winners."""

        settings = self.competition.settings_json or {}
        if (settings.get("match_structure") or settings.get("win_condition")) and not (
            self.sides.filter(forfeited=True).exists()
        ):
            from apps.competitions.engine import settle_fixture

            settle_fixture(self)
            self._apply_shootout()
            return

        totals = (
            ScoreEvent.objects.filter(
                fixture=self,
                scoring_category__affects_score=True,
                review_status=ScoreEvent.ReviewStatus.APPROVED,
            )
            .exclude(id__in=ScoreEvent.objects.filter(fixture=self, supersedes_event__isnull=False).values("supersedes_event_id"))
            .values("side_id")
            .annotate(
                total=Sum(F("quantity") * F("scoring_category__points"), default=Decimal("0"))
            )
        )
        by_side = {row["side_id"]: row["total"] or Decimal("0") for row in totals}

        sides = list(self.sides.all())
        for side in sides:
            side.score = by_side.get(side.id, Decimal("0"))

        # Forfeits are decided by the flag, not by whatever was on the scoreboard.
        forfeiting = [side for side in sides if side.forfeited]
        if forfeiting:
            for side in sides:
                side.outcome = (
                    FixtureSide.Outcome.LOSS if side.forfeited else FixtureSide.Outcome.WIN
                )
        elif len(sides) >= 2:
            best = max(side.score for side in sides)
            winners = [side for side in sides if side.score == best]
            for side in sides:
                if len(winners) > 1:
                    side.outcome = (
                        FixtureSide.Outcome.DRAW
                        if side.score == best
                        else FixtureSide.Outcome.LOSS
                    )
                else:
                    side.outcome = (
                        FixtureSide.Outcome.WIN
                        if side.score == best
                        else FixtureSide.Outcome.LOSS
                    )
        else:
            for side in sides:
                side.outcome = FixtureSide.Outcome.PENDING

        FixtureSide.objects.bulk_update(sides, ["score", "outcome"])
        self._apply_shootout()

    def _apply_shootout(self) -> None:
        """A decided shootout settles a level game: its winner wins, the other side loses."""

        if not self.shootout:
            return
        from .phases import shootout_winner

        winner = shootout_winner(self)
        if winner is None:
            return
        for side in self.sides.all():
            outcome = FixtureSide.Outcome.WIN if str(side.id) == winner else FixtureSide.Outcome.LOSS
            if side.outcome != outcome:
                side.outcome = outcome
                side.save(update_fields=["outcome", "updated_at"])


class FixtureSide(BaseModel):
    """One participant's involvement in one fixture.

    Modelled as rows rather than home/away columns so the same table supports
    two-sided matches, a four-player golf group and a full-field race.
    """

    class Outcome(models.TextChoices):
        PENDING = "pending", _("Pending")
        WIN = "win", _("Win")
        DRAW = "draw", _("Draw")
        LOSS = "loss", _("Loss")

    fixture = models.ForeignKey(Fixture, on_delete=models.CASCADE, related_name="sides")
    participant = models.ForeignKey(
        Participant, on_delete=models.CASCADE, related_name="fixture_sides"
    )
    position = models.PositiveIntegerField(
        default=0, help_text=_("0 is the home side or first-listed competitor.")
    )
    is_home = models.BooleanField(default=False)
    score = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    # Goals on the board before play, fixed when the match is first scored.
    head_start = models.DecimalField(max_digits=6, decimal_places=2, null=True, blank=True)
    outcome = models.CharField(
        max_length=10, choices=Outcome.choices, default=Outcome.PENDING
    )
    forfeited = models.BooleanField(default=False)

    class Meta:
        ordering = ["position"]
        constraints = [
            models.UniqueConstraint(
                fields=["fixture", "participant"], name="uniq_participant_per_fixture"
            )
        ]

    def __str__(self) -> str:
        return f"{self.participant.name}: {self.score}"


FIXTURE_STATUS_CHOICES = Fixture.Status.choices
FIXTURE_OUTCOME_CHOICES = FixtureSide.Outcome.choices


class ScoreEvent(BaseModel):
    """A single match occurrence (goal, card, try, tackle, …).

    The fixture score is always the sum of events whose category affects the
    score. Corrections append a new event that supersedes an earlier one rather
    than rewriting history. Alias: MatchEvent.
    """

    class Source(models.TextChoices):
        REFEREE = "referee", _("Referee")
        WATCH = "watch", _("Watch")
        ASSISTANT = "assistant", _("Assistant")
        AI_CAMERA = "ai_camera", _("AI camera")
        ADMIN_CORRECTION = "admin_correction", _("Admin correction")

    fixture = models.ForeignKey(Fixture, on_delete=models.CASCADE, related_name="events")
    side = models.ForeignKey(FixtureSide, on_delete=models.CASCADE, related_name="events")
    scoring_category = models.ForeignKey(
        ScoringCategory, on_delete=models.PROTECT, related_name="score_events"
    )
    quantity = models.DecimalField(max_digits=8, decimal_places=2, default=1)
    minute = models.PositiveIntegerField(null=True, blank=True)
    second = models.PositiveSmallIntegerField(null=True, blank=True)
    period = models.CharField(max_length=40, blank=True)
    # Which expanded match unit this event belongs to (0 = first half, first hole, …).
    unit_index = models.PositiveIntegerField(null=True, blank=True)
    player = models.ForeignKey(
        RosterMember,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="score_events",
    )
    # Survives roster soft-delete / transfer so career profiles stay intact.
    player_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="score_events",
    )
    team_name = models.CharField(
        max_length=160,
        blank=True,
        help_text=_("Team the player represented when the event was recorded."),
    )
    secondary_player = models.ForeignKey(
        RosterMember,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="secondary_score_events",
        help_text=_("Assist provider, player replaced, or other linked profile."),
    )
    player_name = models.CharField(
        max_length=160,
        blank=True,
        help_text=_("Free text for competitions that do not maintain rosters."),
    )
    note = models.CharField(max_length=280, blank=True)
    occurred_at = models.DateTimeField(null=True, blank=True)

    class ReviewStatus(models.TextChoices):
        APPROVED = "approved", _("Approved")
        PENDING = "pending", _("Pending")
        REJECTED = "rejected", _("Rejected")

    review_status = models.CharField(
        max_length=12,
        choices=ReviewStatus.choices,
        default=ReviewStatus.APPROVED,
        db_index=True,
        help_text=_("Pending KPI entries do not count on the table until approved."),
    )
    evidence_url = models.URLField(blank=True)
    evidence_media = models.ForeignKey(
        "media_assets.MediaAsset",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="reviewed_score_events",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    review_note = models.CharField(max_length=240, blank=True)
    source = models.CharField(
        max_length=24,
        choices=Source.choices,
        default=Source.REFEREE,
        db_index=True,
    )
    confidence = models.DecimalField(
        max_digits=4,
        decimal_places=3,
        null=True,
        blank=True,
        help_text=_("0–1 confidence for AI-suggested events; null for human entries."),
    )
    client_uuid = models.UUIDField(
        null=True,
        blank=True,
        unique=True,
        help_text=_("Client-generated id so offline watch events can be deduped."),
    )
    supersedes_event = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="superseded_by",
    )
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="recorded_events",
    )

    class Meta:
        ordering = ["minute", "second", "created_at"]
        indexes = [
            models.Index(fields=["fixture", "created_at"]),
            models.Index(fields=["fixture", "minute", "second"]),
        ]

    def __str__(self) -> str:
        return f"{self.scoring_category.name} x{self.quantity}"

    @property
    def points(self) -> Decimal:
        if not self.scoring_category.affects_score:
            return Decimal("0")
        return self.quantity * self.scoring_category.points


# Public name used by matchday / referee / AI docs. Same table as ScoreEvent.
MatchEvent = ScoreEvent


class PlayerMatchRating(BaseModel):
    """One rating for a roster profile in one fixture."""

    fixture = models.ForeignKey(Fixture, on_delete=models.CASCADE, related_name="ratings")
    player = models.ForeignKey(
        RosterMember, on_delete=models.CASCADE, related_name="match_ratings"
    )
    rating = models.DecimalField(max_digits=3, decimal_places=1)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["fixture", "player"], name="unique_player_match_rating"
            )
        ]

    def __str__(self) -> str:
        return f"{self.player} {self.rating}"


class PlayerAppearance(BaseModel):
    """Minutes a roster profile played in one fixture, for per-90 stats.

    Optional: a profile with an event or a rating but no row here is counted as
    playing the fixture's full regulation time.
    """

    fixture = models.ForeignKey(Fixture, on_delete=models.CASCADE, related_name="appearances")
    player = models.ForeignKey(
        RosterMember, on_delete=models.CASCADE, related_name="appearances"
    )
    minutes = models.PositiveIntegerField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["fixture", "player"], name="uniq_player_appearance")
        ]

    def __str__(self) -> str:
        return f"{self.player} {self.minutes} min"


class FixtureReferee(BaseModel):
    """An appointed match official (MatchOfficial) for one fixture."""

    class Role(models.TextChoices):
        REFEREE = "referee", _("Referee")
        ASSISTANT_1 = "assistant_referee_1", _("Assistant referee 1")
        ASSISTANT_2 = "assistant_referee_2", _("Assistant referee 2")
        FOURTH_OFFICIAL = "fourth_official", _("Fourth official")
        TMO = "tmo", _("TMO")
        MATCH_COMMISSIONER = "match_commissioner", _("Match commissioner")

    class Status(models.TextChoices):
        INVITED = "invited", _("Invited")
        ACCEPTED = "accepted", _("Accepted")
        DECLINED = "declined", _("Declined")

    fixture = models.ForeignKey(Fixture, on_delete=models.CASCADE, related_name="referees")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="referee_assignments"
    )
    role = models.CharField(max_length=32, choices=Role.choices, default=Role.REFEREE)
    status = models.CharField(
        max_length=16, choices=Status.choices, default=Status.ACCEPTED, db_index=True
    )
    appointed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="official_appointments_made",
    )
    responded_at = models.DateTimeField(null=True, blank=True)
    stand_in = models.BooleanField(
        default=False,
        help_text=_("Admin appointed a stand-in referee; logged for the audit trail."),
    )
    appointment_note = models.CharField(max_length=400, blank=True)
    # When set, this official was delegated live duties by the referee or an admin.
    delegated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="official_delegations_made",
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["fixture", "user"], name="uniq_referee_per_fixture")
        ]

    def __str__(self) -> str:
        return f"{self.user_id} {self.role} {self.fixture_id}"


class RefereeProfile(BaseModel):
    """Qualification and availability for users who officiate matches."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="referee_profile"
    )
    qualification_level = models.CharField(max_length=80, blank=True)
    federation_number = models.CharField(max_length=80, blank=True)
    sports = models.JSONField(default=list, blank=True)
    verified = models.BooleanField(default=False)
    photo_url = models.URLField(blank=True)
    availability = models.TextField(blank=True)
    bio = models.TextField(blank=True)

    def __str__(self) -> str:
        return f"RefereeProfile({self.user_id})"


class MatchAuditLog(BaseModel):
    """Append-only trail of match actions (who, when, device, source)."""

    fixture = models.ForeignKey(Fixture, on_delete=models.CASCADE, related_name="audit_log")
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="match_audit_actions",
    )
    action = models.CharField(max_length=80)
    detail = models.TextField(blank=True)
    source = models.CharField(max_length=40, blank=True)
    device = models.CharField(max_length=120, blank=True)
    payload = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["fixture", "created_at"])]

    def __str__(self) -> str:
        return f"{self.action} @ {self.fixture_id}"


class WatchDeviceToken(BaseModel):
    """Short-lived, match-scoped token for the referee watch PWA."""

    fixture = models.ForeignKey(Fixture, on_delete=models.CASCADE, related_name="watch_tokens")
    official = models.ForeignKey(
        FixtureReferee,
        on_delete=models.CASCADE,
        related_name="watch_tokens",
        null=True,
        blank=True,
    )
    code = models.CharField(max_length=6, db_index=True)
    token = models.CharField(max_length=64, unique=True, db_index=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="watch_tokens_created",
    )
    expires_at = models.DateTimeField()
    revoked_at = models.DateTimeField(null=True, blank=True)
    last_seen_at = models.DateTimeField(null=True, blank=True)
    device_label = models.CharField(max_length=80, blank=True)

    class Meta:
        indexes = [models.Index(fields=["fixture", "code"])]

    @property
    def is_active(self) -> bool:
        from django.utils import timezone

        if self.revoked_at is not None:
            return False
        return self.expires_at > timezone.now()

    def __str__(self) -> str:
        return f"WatchToken {self.code} @ {self.fixture_id}"


class MatchDispute(BaseModel):
    """Team manager challenge of a confirmed result (default window: 24h)."""

    class Status(models.TextChoices):
        OPEN = "open", _("Open")
        UPHELD = "upheld", _("Upheld")
        REJECTED = "rejected", _("Rejected")

    fixture = models.ForeignKey(Fixture, on_delete=models.CASCADE, related_name="disputes")
    raised_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="match_disputes_raised"
    )
    reason = models.TextField()
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.OPEN)
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="match_disputes_resolved",
    )
    resolution_note = models.TextField(blank=True)
    resolved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"Dispute {self.status} @ {self.fixture_id}"


class FixtureRater(BaseModel):
    """A profile appointed to rate the players in one match. Never someone who plays."""

    fixture = models.ForeignKey(Fixture, on_delete=models.CASCADE, related_name="raters")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="rater_assignments"
    )
    assigned_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+"
    )

    class Meta:
        ordering = ["created_at"]
        constraints = [
            models.UniqueConstraint(fields=["fixture", "user"], name="uniq_rater_per_fixture")
        ]

    def __str__(self) -> str:
        return f"{self.user_id} rates {self.fixture_id}"


class RaterScore(BaseModel):
    """One rater's mark for one player. The player's match rating is the raters' average."""

    fixture = models.ForeignKey(Fixture, on_delete=models.CASCADE, related_name="rater_scores")
    rater = models.ForeignKey(FixtureRater, on_delete=models.CASCADE, related_name="scores")
    player = models.ForeignKey(RosterMember, on_delete=models.CASCADE, related_name="rater_scores")
    rating = models.DecimalField(max_digits=3, decimal_places=1)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["rater", "player"], name="uniq_rater_score")
        ]

    def __str__(self) -> str:
        return f"{self.player} {self.rating}"


class TeamSheet(BaseModel):
    """A team's own editable sheet on its profile, which can be linked to fixtures."""

    participant = models.OneToOneField(
        Participant, on_delete=models.CASCADE, related_name="team_sheet"
    )
    formation = models.CharField(max_length=40, blank=True)
    captain = models.ForeignKey(
        RosterMember, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    # [{player, slot, number}] and [{player, number}]; the bench has no limit.
    starters = models.JSONField(default=list, blank=True)
    bench = models.JSONField(default=list, blank=True)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+"
    )

    def __str__(self) -> str:
        return f"{self.participant.name} team sheet"


class FixtureLineup(BaseModel):
    """One side's team sheet for one fixture: the shape, who starts and who is on the bench."""

    fixture = models.ForeignKey(Fixture, on_delete=models.CASCADE, related_name="lineups")
    side = models.OneToOneField(FixtureSide, on_delete=models.CASCADE, related_name="lineup")
    formation = models.CharField(max_length=40, blank=True)
    captain = models.ForeignKey(
        RosterMember, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+"
    )
    team_sheet = models.ForeignKey(
        TeamSheet, on_delete=models.SET_NULL, null=True, blank=True, related_name="lineups"
    )
    unlimited_bench = models.BooleanField(default=False)

    def __str__(self) -> str:
        return f"{self.side.participant.name} {self.formation}".strip()


class LineupEntry(BaseModel):
    class Role(models.TextChoices):
        STARTER = "starter", _("Starting")
        BENCH = "bench", _("Substitute")

    lineup = models.ForeignKey(FixtureLineup, on_delete=models.CASCADE, related_name="entries")
    player = models.ForeignKey(
        RosterMember, on_delete=models.CASCADE, related_name="lineup_entries"
    )
    role = models.CharField(max_length=10, choices=Role.choices, default=Role.STARTER)
    # Index into the formation's slots; empty for the bench.
    slot = models.PositiveIntegerField(null=True, blank=True)
    position = models.CharField(max_length=20, blank=True)
    number = models.PositiveIntegerField(null=True, blank=True)
    order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["order", "created_at"]
        constraints = [
            models.UniqueConstraint(fields=["lineup", "player"], name="uniq_player_per_lineup")
        ]

    def __str__(self) -> str:
        return f"{self.player} ({self.role})"


class Substitution(BaseModel):
    class Reason(models.TextChoices):
        TACTICAL = "tactical", _("Tactical")
        INJURY = "injury", _("Injury")
        OTHER = "other", _("Other")

    fixture = models.ForeignKey(Fixture, on_delete=models.CASCADE, related_name="substitutions")
    side = models.ForeignKey(FixtureSide, on_delete=models.CASCADE, related_name="substitutions")
    player_off = models.ForeignKey(RosterMember, on_delete=models.CASCADE, related_name="+")
    player_on = models.ForeignKey(RosterMember, on_delete=models.CASCADE, related_name="+")
    minute = models.PositiveIntegerField(null=True, blank=True)
    reason = models.CharField(max_length=12, choices=Reason.choices, default=Reason.TACTICAL)
    note = models.CharField(max_length=280, blank=True)
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+"
    )

    class Meta:
        ordering = ["created_at"]

    def __str__(self) -> str:
        return f"{self.player_on} for {self.player_off}"


class SubstitutionRequest(BaseModel):
    """A team admin's request for a substitution, decided by the referee."""

    class Status(models.TextChoices):
        PENDING = "pending", _("Pending")
        APPROVED = "approved", _("Approved")
        DECLINED = "declined", _("Declined")
        CANCELLED = "cancelled", _("Cancelled")

    fixture = models.ForeignKey(
        Fixture, on_delete=models.CASCADE, related_name="substitution_requests"
    )
    side = models.ForeignKey(
        FixtureSide, on_delete=models.CASCADE, related_name="substitution_requests"
    )
    player_off = models.ForeignKey(RosterMember, on_delete=models.CASCADE, related_name="+")
    player_on = models.ForeignKey(RosterMember, on_delete=models.CASCADE, related_name="+")
    minute = models.PositiveIntegerField(null=True, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+"
    )
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    substitution = models.OneToOneField(
        Substitution, on_delete=models.SET_NULL, null=True, blank=True, related_name="request"
    )

    class Meta:
        ordering = ["created_at"]

    def __str__(self) -> str:
        return f"{self.player_on} for {self.player_off} ({self.status})"


class MatchReport(BaseModel):
    """The officials' account of a finished match, read alongside the recorded facts."""

    fixture = models.OneToOneField(Fixture, on_delete=models.CASCADE, related_name="report")
    summary = models.TextField(blank=True)
    attendance = models.PositiveIntegerField(null=True, blank=True)
    conditions = models.CharField(max_length=240, blank=True)
    incidents = models.TextField(blank=True)
    injuries = models.TextField(blank=True)
    written_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+"
    )
    submitted_at = models.DateTimeField(null=True, blank=True)

    def __str__(self) -> str:
        return f"Report for {self.fixture_id}"


class ScrabbleMove(BaseModel):
    """One turn in a word-entry match. The stored total is always recomputed on the server."""

    class Kind(models.TextChoices):
        PLAY = "play", _("Play")
        PASS = "pass", _("Pass")
        EXCHANGE = "exchange", _("Exchange")
        CHALLENGE_LOST = "challenge_lost", _("Lost challenge")

    fixture = models.ForeignKey(Fixture, on_delete=models.CASCADE, related_name="scrabble_moves")
    side = models.ForeignKey(FixtureSide, on_delete=models.CASCADE, related_name="scrabble_moves")
    turn_no = models.PositiveIntegerField()
    kind = models.CharField(max_length=20, choices=Kind.choices, default=Kind.PLAY)
    words = models.JSONField(default=list)
    total = models.IntegerField(default=0)
    bingo = models.BooleanField(default=False)
    event = models.OneToOneField(
        ScoreEvent, on_delete=models.SET_NULL, null=True, blank=True, related_name="scrabble_move"
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+"
    )
    note = models.CharField(max_length=280, blank=True)

    class Meta:
        ordering = ["turn_no", "created_at"]

    def __str__(self) -> str:
        return f"{self.side_id} turn {self.turn_no}: {self.total}"


class ScrabbleEndgame(BaseModel):
    """Remaining racks after the last play, used to apply unplayed-tile scores."""

    fixture = models.OneToOneField(Fixture, on_delete=models.CASCADE, related_name="scrabble_endgame")
    racks = models.JSONField(default=list)
    went_out_id = models.UUIDField(null=True, blank=True)
    applied_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+"
    )


class FixtureAward(BaseModel):
    """A per-match award the preset names, such as a best player or a best horse."""

    fixture = models.ForeignKey(Fixture, on_delete=models.CASCADE, related_name="awards")
    key = models.CharField(max_length=40)
    player = models.ForeignKey(
        RosterMember,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="awards",
    )
    horse = models.ForeignKey(
        "horses.Horse",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="awards",
    )
    name = models.CharField(max_length=160, blank=True)
    awarded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+"
    )

    class Meta:
        ordering = ["created_at"]
        constraints = [
            models.UniqueConstraint(fields=["fixture", "key"], name="uniq_award_per_fixture")
        ]

    def __str__(self) -> str:
        return f"{self.key}: {self.name}"
