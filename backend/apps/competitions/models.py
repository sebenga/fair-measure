"""The competition definition: what a contest is, how it scores, how it ranks.

Nothing here is sport-specific. A competition is described entirely by data:

* `ScoringCategory` rows define the ways a participant can score. The value of
  each action comes from the preset, not from the model.
* `PointsPolicy` defines how a finished fixture converts into league points and
  how ties are broken.
* `Rule` rows are free-text rules displayed to entrants.
* `Stage` allows a season to mix formats (a group phase then a knockout).

Because scoring and ranking are rows rather than code, every contest uses the
same model. The preset supplies the numbers.
"""

from __future__ import annotations

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models
from django.utils.translation import gettext_lazy as _

from apps.core.models import BaseModel, SoftDeleteModel, unique_slugify
from apps.core.permissions import Role


class Competition(SoftDeleteModel, BaseModel):
    class Format(models.TextChoices):
        LEAGUE = "league", _("League")
        KNOCKOUT = "knockout", _("Knockout")
        LEAGUE_KNOCKOUT = "league_knockout", _("League and knockout")
        GROUP_KNOCKOUT = "group_knockout", _("Groups then knockout")
        LADDER = "ladder", _("Ladder")
        FREEFORM = "freeform", _("Freeform")

    class Status(models.TextChoices):
        DRAFT = "draft", _("Draft")
        ACTIVE = "active", _("Active")
        COMPLETED = "completed", _("Completed")
        ARCHIVED = "archived", _("Archived")

    name = models.CharField(max_length=200)
    slug = models.SlugField(max_length=240, unique=True, blank=True)
    description = models.TextField(blank=True)
    # Free-text rather than a fixed enum: the platform should not have to ship a
    # release to support a sport nobody has invented yet.
    sport = models.CharField(
        max_length=80,
        blank=True,
        help_text=_("Free text: soccer, KPIs, cleaning, chess — whatever this contest is."),
    )
    logo_url = models.URLField(blank=True)
    banner_url = models.URLField(blank=True)

    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="owned_competitions",
    )
    format = models.CharField(max_length=32, choices=Format.choices, default=Format.LEAGUE)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.DRAFT)

    is_private = models.BooleanField(
        default=False, help_text=_("Private competitions are only visible to members.")
    )
    show_on_landing = models.BooleanField(
        default=False,
        help_text=_(
            "When set, this public competition is listed on the marketing landing page "
            "for visitors who have not signed in."
        ),
    )
    platform_hidden = models.BooleanField(
        default=False,
        help_text=_(
            "Set by the platform admin. Hidden competitions disappear from public "
            "lists, search and the landing page; members still see them."
        ),
    )
    open_to_scouts = models.BooleanField(
        default=False,
        help_text=_(
            "Off unless the owner turns it on. Verified scouts and clubs can then see player "
            "names, stats and results. Kids competitions cannot be opened."
        ),
    )
    whatsapp_updates = models.BooleanField(
        default=False,
        help_text=_(
            "Off unless the organiser turns it on. A weekly digest to the organiser, "
            "never a WhatsApp for every goal."
        ),
    )
    sms_updates = models.BooleanField(
        default=False,
        help_text=_(
            "Off unless the organiser turns it on. A weekly digest to the organiser, "
            "never an SMS for every goal."
        ),
    )
    paid_message_daily_limit = models.PositiveIntegerField(
        null=True,
        blank=True,
        help_text=_(
            "When set, this replaces the platform daily cap for WhatsApp and SMS. "
            "Empty keeps the platform cap."
        ),
    )
    starts_on = models.DateField(null=True, blank=True)
    ends_on = models.DateField(null=True, blank=True)
    timezone = models.CharField(max_length=64, default="UTC")
    # Which weekdays fixtures are normally played on (0 = Monday).
    match_weekdays = models.JSONField(default=list, blank=True)
    settings_json = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["status", "is_private"]),
            models.Index(fields=["show_on_landing", "status"]),
            models.Index(fields=["sport"]),
        ]

    def __str__(self) -> str:
        return self.name

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = unique_slugify(self, self.name)
        settings = self.settings_json if isinstance(self.settings_json, dict) else {}
        if (
            settings.get("preset") == "kids"
            or settings.get("kids")
            or str(self.sport or "").strip().lower() == "kids"
        ):
            self.is_private = True
            self.show_on_landing = False
            self.open_to_scouts = False
            fields = kwargs.get("update_fields")
            if fields is not None:
                kwargs["update_fields"] = list(
                    dict.fromkeys([*fields, "is_private", "show_on_landing", "open_to_scouts"])
                )
        super().save(*args, **kwargs)

    def soft_delete(self) -> None:
        from django.utils import timezone

        from apps.competitions.demo import release_demo_users_for_competition

        # Demo guest accounts must not linger after the competition is removed.
        release_demo_users_for_competition(self)
        self.deleted_at = timezone.now()
        self.show_on_landing = False
        self.save(update_fields=["deleted_at", "show_on_landing", "updated_at"])


class CompetitionSponsor(BaseModel):
    """A sponsor shown on the competition's background, when marked visible."""

    competition = models.ForeignKey(
        Competition, on_delete=models.CASCADE, related_name="sponsors"
    )
    name = models.CharField(max_length=80)
    logo_url = models.URLField(blank=True)
    href = models.URLField(blank=True)
    visible = models.BooleanField(
        default=True,
        help_text=_("When off, the sponsor stays on the competition but is not shown to visitors."),
    )
    display_order = models.PositiveIntegerField(default=0)
    contact_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="sponsored_competitions",
        help_text=_("Optional contact who may use the Partners inbox with the owner and admins."),
    )

    class Meta:
        ordering = ["display_order", "name"]

    def __str__(self) -> str:
        return f"{self.name} · {self.competition}"


class PartnershipMessage(BaseModel):
    """Group inbox between a competition's owner, admins and partner contacts."""

    competition = models.ForeignKey(
        Competition, on_delete=models.CASCADE, related_name="partnership_messages"
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="partnership_messages",
    )
    body = models.TextField(max_length=4000)

    class Meta:
        ordering = ["created_at"]
        indexes = [models.Index(fields=["competition", "created_at"])]

    def __str__(self) -> str:
        return f"{self.author} · {self.body[:40]}"


class Membership(BaseModel):
    competition = models.ForeignKey(
        Competition, on_delete=models.CASCADE, related_name="memberships"
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="memberships"
    )
    role = models.CharField(max_length=16, choices=Role.CHOICES, default=Role.MEMBER)
    invited_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="sent_invites",
    )

    class Meta:
        ordering = ["role", "created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["competition", "user"], name="uniq_membership_per_competition"
            )
        ]

    def __str__(self) -> str:
        return f"{self.user} as {self.role} in {self.competition}"


class ScoringCategory(BaseModel):
    """One way to score, e.g. "Try" worth 5 or "Penalty" worth 3.

    Points are decimal and may be negative, which covers golf strokes, penalty
    deductions and fractional gymnastics scoring alongside whole-number sports.
    """

    competition = models.ForeignKey(
        Competition, on_delete=models.CASCADE, related_name="scoring_categories"
    )
    name = models.CharField(max_length=120)
    code = models.SlugField(
        max_length=60, help_text=_("Short stable key used by clients, e.g. 'try'.")
    )
    description = models.TextField(blank=True)
    points = models.DecimalField(max_digits=8, decimal_places=2, default=1)
    # Optional rule: cap points from one award of this criterion.
    # Null means unlimited — original scoring with no per-award ceiling.
    max_points_per_award = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
        help_text=_("Optional ceiling on points from one award of this criterion."),
    )
    # Some events (a yellow card, a timeout) should be recorded without moving
    # the score. Keeping them here means the fixture timeline stays complete.
    affects_score = models.BooleanField(default=True)
    display_order = models.PositiveIntegerField(default=0)
    icon = models.CharField(max_length=60, blank=True)
    # KPI / family-style boards group measures (attendance, delivery, chores…).
    measure_group = models.CharField(max_length=60, blank=True, default="")
    # When true, points are stored as a negative amount (deduction KPIs).
    is_deduction = models.BooleanField(
        default=False,
        help_text=_("True for deduction measures such as unplanned absence."),
    )

    class Meta:
        ordering = ["display_order", "name"]
        verbose_name_plural = "scoring categories"
        constraints = [
            models.UniqueConstraint(
                fields=["competition", "code"], name="uniq_scoring_code_per_competition"
            )
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.points})"


class Rule(BaseModel):
    competition = models.ForeignKey(Competition, on_delete=models.CASCADE, related_name="rules")
    name = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    display_order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["display_order", "created_at"]

    def __str__(self) -> str:
        return self.name


class PointsPolicy(BaseModel):
    """How a completed fixture translates into league-table points."""

    class Tiebreaker(models.TextChoices):
        POINTS = "points", _("League points")
        SCORE_DIFFERENCE = "score_difference", _("Score difference")
        NET_SCORE_DIFFERENCE = "net_score_difference", _("Score difference without head-start goals")
        SCORE_FOR = "score_for", _("Score for")
        SCORE_AGAINST = "score_against", _("Score against (fewest first)")
        WINS = "wins", _("Wins")
        PLAYED = "played", _("Fewest played")
        HEAD_TO_HEAD = "head_to_head", _("Head to head")
        UNITS_DIFFERENCE = "units_difference", _("Units won difference")
        UNITS_FOR = "units_for", _("Units won")
        UNITS_RATIO = "units_ratio", _("Units won divided by units lost")
        SCORE_RATIO = "score_ratio", _("Score for divided by score against")
        RATE = "rate", _("Scoring rate minus the rate conceded")
        SONNEBORN_BERGER = "sonneborn_berger", _("Sum of defeated opponents' scores")
        BEST_SINGLE = "best_single", _("Best single result")
        NEXT_ATTEMPT = "next_attempt", _("Next-best attempt")
        RECENT = "recent", _("Most recent scoring activity")
        COUNTBACK = "countback", _("Countback from the last unit")
        SECONDS = "seconds", _("Second places")
        THIRDS = "thirds", _("Third places")
        PLACINGS = "placings", _("Wins, then seconds, then thirds")
        NAME = "name", _("Alphabetical")

    competition = models.OneToOneField(
        Competition, on_delete=models.CASCADE, related_name="points_policy"
    )
    win_points = models.DecimalField(max_digits=6, decimal_places=2, default=3)
    draw_points = models.DecimalField(max_digits=6, decimal_places=2, default=1)
    loss_points = models.DecimalField(max_digits=6, decimal_places=2, default=0)
    # Optional margin bonus; ignored when the thresholds are null.
    bonus_win_margin = models.PositiveIntegerField(
        null=True, blank=True, help_text=_("Award a bonus point for winning by this margin.")
    )
    bonus_win_points = models.DecimalField(max_digits=6, decimal_places=2, default=0)
    bonus_loss_margin = models.PositiveIntegerField(
        null=True,
        blank=True,
        help_text=_("Award a bonus point for losing by this margin or fewer."),
    )
    bonus_loss_points = models.DecimalField(max_digits=6, decimal_places=2, default=0)
    forfeit_points = models.DecimalField(max_digits=6, decimal_places=2, default=0)
    # Applied in order; the first difference decides the position.
    tiebreakers = models.JSONField(
        default=list,
        blank=True,
        help_text=_("Ordered list of Tiebreaker values, most significant first."),
    )
    allow_draws = models.BooleanField(default=True)

    class Meta:
        verbose_name_plural = "points policies"

    def __str__(self) -> str:
        return f"Points policy for {self.competition}"

    @property
    def effective_tiebreakers(self) -> list[str]:
        valid = {choice.value for choice in self.Tiebreaker}
        ordered = [t for t in self.tiebreakers if t in valid or str(t).startswith("category:")]
        return ordered or [
            self.Tiebreaker.POINTS,
            self.Tiebreaker.SCORE_DIFFERENCE,
            self.Tiebreaker.SCORE_FOR,
            self.Tiebreaker.NAME,
        ]


class Stage(BaseModel):
    """A phase within a competition: a group, a season, a knockout round set."""

    class Kind(models.TextChoices):
        LEAGUE = "league", _("League")
        GROUP = "group", _("Group")
        KNOCKOUT = "knockout", _("Knockout")

    competition = models.ForeignKey(Competition, on_delete=models.CASCADE, related_name="stages")
    name = models.CharField(max_length=120)
    kind = models.CharField(max_length=16, choices=Kind.choices, default=Kind.LEAGUE)
    display_order = models.PositiveIntegerField(default=0)
    starts_on = models.DateField(null=True, blank=True)
    ends_on = models.DateField(null=True, blank=True)
    advances_count = models.PositiveIntegerField(
        default=0, help_text=_("How many participants progress from this stage.")
    )

    class Meta:
        ordering = ["display_order", "created_at"]

    def __str__(self) -> str:
        return f"{self.competition.name} — {self.name}"


class MatchUnit(BaseModel):
    """One block of a match, copied from the preset. The engine never names a sport."""

    competition = models.ForeignKey(
        Competition, on_delete=models.CASCADE, related_name="match_units"
    )
    display_order = models.PositiveIntegerField(default=0)
    unit = models.CharField(max_length=40)
    count = models.PositiveIntegerField(default=1)
    minutes = models.PositiveIntegerField(null=True, blank=True)
    best_of = models.PositiveIntegerField(null=True, blank=True)
    first_to = models.PositiveIntegerField(null=True, blank=True)
    win_by = models.PositiveIntegerField(null=True, blank=True)
    tiebreak_at = models.PositiveIntegerField(null=True, blank=True)
    affects_total = models.BooleanField(default=True)
    resolves_draw = models.BooleanField(default=False)

    class Meta:
        ordering = ["display_order", "created_at"]

    def __str__(self) -> str:
        return self.unit


class Participant(BaseModel):
    """A team, an individual, a pair — whatever competes.

    A team profile is made of people who hold the Member role in the league.
    """

    class Kind(models.TextChoices):
        INDIVIDUAL = "individual", _("Player")
        TEAM = "team", _("Team")

    competition = models.ForeignKey(
        Competition, on_delete=models.CASCADE, related_name="participants"
    )
    kind = models.CharField(max_length=16, choices=Kind.choices, default=Kind.INDIVIDUAL)
    name = models.CharField(max_length=200)
    short_name = models.CharField(max_length=40, blank=True)
    description = models.TextField(blank=True)
    logo_url = models.URLField(blank=True)
    # Optional: links a participant to a real account so they get notifications.
    managed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="managed_participants",
    )
    stages = models.ManyToManyField(Stage, blank=True, related_name="participants")
    seed = models.PositiveIntegerField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    metadata = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(
                fields=["competition", "name"], name="uniq_participant_name_per_competition"
            )
        ]

    def __str__(self) -> str:
        return self.name


class TeamAdmin(BaseModel):
    """A competition member who may manage this team's sheets before kickoff."""

    participant = models.ForeignKey(
        Participant, on_delete=models.CASCADE, related_name="admins"
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="team_admin_roles",
    )

    class Meta:
        ordering = ["created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["participant", "user"], name="uniq_team_admin_per_participant"
            )
        ]

    def __str__(self) -> str:
        return f"{self.user_id} admin of {self.participant_id}"


# Module-level aliases so drf-spectacular's ENUM_NAME_OVERRIDES can import them;
# it resolves dotted paths and cannot reach an attribute of a nested class.
COMPETITION_STATUS_CHOICES = Competition.Status.choices
COMPETITION_FORMAT_CHOICES = Competition.Format.choices
STAGE_KIND_CHOICES = Stage.Kind.choices


class TeamPick(BaseModel):
    """A profile invited onto a team.

    They are added to the roster as soon as they are picked. Accepting unlocks
    the team sheet; declining removes them from the team.
    """

    class Status(models.TextChoices):
        PENDING = "pending", _("Waiting for the player")
        ACCEPTED = "accepted", _("Accepted")
        DECLINED = "declined", _("Declined")

    participant = models.ForeignKey(Participant, on_delete=models.CASCADE, related_name="picks")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="team_picks"
    )
    invited_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="team_picks_sent",
    )
    status = models.CharField(
        max_length=16, choices=Status.choices, default=Status.PENDING, db_index=True
    )
    responded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["participant", "user"],
                condition=models.Q(status="pending"),
                name="unique_pending_pick_per_team",
            )
        ]

    def __str__(self) -> str:
        return f"{self.user_id} → {self.participant_id} ({self.status})"


class CompetitionInvite(BaseModel):
    """An invitation to join a competition. The person becomes a member only once they accept."""

    class Status(models.TextChoices):
        PENDING = "pending", _("Waiting for an answer")
        ACCEPTED = "accepted", _("Accepted")
        DECLINED = "declined", _("Declined")
        CANCELLED = "cancelled", _("Cancelled")

    competition = models.ForeignKey(
        Competition, on_delete=models.CASCADE, related_name="invites"
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="competition_invites"
    )
    role = models.CharField(max_length=16, choices=Role.CHOICES, default=Role.MEMBER)
    invited_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="competition_invites_sent",
    )
    status = models.CharField(
        max_length=16, choices=Status.choices, default=Status.PENDING, db_index=True
    )
    responded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["competition", "user"],
                condition=models.Q(status="pending"),
                name="unique_pending_competition_invite",
            )
        ]

    def __str__(self) -> str:
        return f"{self.user_id} → {self.competition_id} as {self.role} ({self.status})"


class CompetitionInviteLink(BaseModel):
    """A signed link an organiser shares.

    Open QR links (no email) stay reusable until they expire. Email invites are
    one-person links: the recipient must have a Fair Measure profile first.
    """

    competition = models.ForeignKey(
        Competition, on_delete=models.CASCADE, related_name="invite_links"
    )
    role = models.CharField(max_length=16, choices=Role.CHOICES)
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=40, blank=True)
    expires_at = models.DateTimeField(db_index=True)
    used_at = models.DateTimeField(null=True, blank=True)
    used_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="invite_links_used",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="invite_links_sent",
    )

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"link to {self.competition_id} as {self.role}"


class RosterMember(BaseModel):
    """An individual within a participant, so events can name a scorer."""

    class Availability(models.TextChoices):
        AVAILABLE = "available", _("Available")
        INJURED = "injured", _("Injured")
        SUSPENDED = "suspended", _("Suspended")

    participant = models.ForeignKey(Participant, on_delete=models.CASCADE, related_name="roster")
    name = models.CharField(max_length=160)
    number = models.PositiveIntegerField(null=True, blank=True, validators=[MinValueValidator(0)])
    position = models.CharField(max_length=60, blank=True)
    handicap = models.DecimalField(
        max_digits=5,
        decimal_places=1,
        null=True,
        blank=True,
        help_text=_("Playing handicap, where the competition's preset uses one."),
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="roster_entries",
    )
    is_active = models.BooleanField(default=True)
    left_at = models.DateTimeField(
        null=True,
        blank=True,
        help_text=_("When the player left this squad. Soft-delete keeps match history."),
    )
    availability = models.CharField(
        max_length=12,
        choices=Availability.choices,
        default=Availability.AVAILABLE,
        help_text=_("Injured and suspended players cannot be named on a team sheet."),
    )
    availability_note = models.CharField(max_length=200, blank=True)
    available_from = models.DateField(
        null=True, blank=True, help_text=_("When an injured or suspended player is expected back.")
    )

    class Meta:
        ordering = ["number", "name"]

    @property
    def is_available(self) -> bool:
        return self.availability == self.Availability.AVAILABLE

    def __str__(self) -> str:
        return self.name


class VotingRound(BaseModel):
    """A membership ballot that awards scoring-criterion units when closed.

    Used by custom points boards with ``settings_json.points_by_voting``. Each
    member has a per-round vote budget (``settings_json.votes_per_member``,
    default 1) they may split across entrants; closing awards
    ``votes_received × category.points`` via the normal criterion path.
    """

    class Status(models.TextChoices):
        OPEN = "open", _("Open")
        CLOSED = "closed", _("Closed")

    class Visibility(models.TextChoices):
        SECRET = "secret", _("Secret")
        VISIBLE = "visible", _("Visible")

    competition = models.ForeignKey(
        Competition, on_delete=models.CASCADE, related_name="voting_rounds"
    )
    category = models.ForeignKey(
        ScoringCategory, on_delete=models.CASCADE, related_name="voting_rounds"
    )
    scoring_stage = models.ForeignKey(
        "ScoringStage",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="voting_rounds",
        help_text=_("The scoring stage this ballot feeds. Empty keeps the board-wide behaviour."),
    )
    title = models.CharField(max_length=200, blank=True)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.OPEN)
    visibility = models.CharField(
        max_length=12, choices=Visibility.choices, default=Visibility.SECRET
    )
    note = models.CharField(max_length=280, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="opened_voting_rounds",
    )
    closed_at = models.DateTimeField(null=True, blank=True)
    closed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="closed_voting_rounds",
    )

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return self.title or f"Vote · {self.category.name}"


class Vote(BaseModel):
    """Votes a member allocates to one entrant in a round (may be part of a budget)."""

    round = models.ForeignKey(VotingRound, on_delete=models.CASCADE, related_name="votes")
    voter = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="competition_votes"
    )
    participant = models.ForeignKey(
        Participant, on_delete=models.CASCADE, related_name="votes_received"
    )
    entry = models.ForeignKey(
        "Entry",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="votes",
        help_text=_("Set when the ballot targets a submission; participant is its entrant."),
    )
    quantity = models.PositiveIntegerField(default=1)

    class Meta:
        ordering = ["created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["round", "voter", "participant"],
                condition=models.Q(entry__isnull=True),
                name="uniq_vote_per_round_voter_participant",
            ),
            models.UniqueConstraint(
                fields=["round", "voter", "entry"],
                condition=models.Q(entry__isnull=False),
                name="uniq_vote_per_round_voter_entry",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.voter_id} → {self.participant_id} ×{self.quantity} ({self.round_id})"


class ScoringStage(BaseModel):
    """One ordered scoring round of a custom competition.

    Distinct from `Stage`, which is a fixture phase (season, group, knockout) that
    standings are scoped to. A scoring stage says how entrants are ranked in that
    round and how much the round counts towards the final table. A competition
    with no scoring stages keeps its board-wide scoring exactly as before.
    """

    class Mode(models.TextChoices):
        CRITERIA = "criteria", _("Prescribed criteria")
        VOTE = "vote", _("Vote")
        PANEL = "panel", _("Judging panel")
        MATCHES = "matches", _("Match results")

    class Status(models.TextChoices):
        UPCOMING = "upcoming", _("Upcoming")
        OPEN = "open", _("Open")
        CLOSED = "closed", _("Closed")

    class Rollup(models.TextChoices):
        MEAN = "mean", _("Mean of judges")
        SUM = "sum", _("Sum of judges")
        TRIMMED = "trimmed", _("Mean after dropping highest and lowest")

    competition = models.ForeignKey(
        Competition, on_delete=models.CASCADE, related_name="scoring_stages"
    )
    name = models.CharField(max_length=120)
    display_order = models.PositiveIntegerField(default=0)
    mode = models.CharField(max_length=12, choices=Mode.choices, default=Mode.CRITERIA)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.UPCOMING)
    weight = models.DecimalField(
        max_digits=6,
        decimal_places=2,
        default=100,
        validators=[MinValueValidator(0)],
        help_text=_("Share of the final table. Weights are scaled to 100% across stages."),
    )
    advances_count = models.PositiveIntegerField(
        default=0, help_text=_("Top entrants who go through to the next stage. 0 means everyone.")
    )
    # Criteria mode: which measures count. Empty means every scoring measure
    # that is not fed by a ballot.
    categories = models.ManyToManyField(
        ScoringCategory, blank=True, related_name="scoring_stages"
    )
    criteria_weights = models.JSONField(
        default=dict, blank=True, help_text=_("Criterion code → relative weight (default 1).")
    )
    # Vote mode: ballot settings for this stage; empty keys fall back to the board.
    voting = models.JSONField(default=dict, blank=True)
    # Panel mode: [{key, label, min, max, weight}] plus how judge marks combine.
    scorecard = models.JSONField(default=list, blank=True)
    rollup = models.CharField(max_length=10, choices=Rollup.choices, default=Rollup.MEAN)
    blind = models.BooleanField(
        default=False, help_text=_("Judges see anonymous labels instead of entrant names.")
    )
    hide_judges = models.BooleanField(
        default=False, help_text=_("Entrants do not see who judged until results are out.")
    )
    # Matches mode: the fixture phase whose table this stage reads.
    fixture_stage = models.ForeignKey(
        Stage,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="scoring_stages",
    )
    advanced_participant_ids = models.JSONField(default=list, blank=True)
    opened_at = models.DateTimeField(null=True, blank=True)
    closed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["display_order", "created_at"]

    def __str__(self) -> str:
        return f"{self.competition.name} — {self.name}"


class StageJudge(BaseModel):
    """A person appointed to score entries in one judging-panel stage."""

    stage = models.ForeignKey(ScoringStage, on_delete=models.CASCADE, related_name="judges")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="judging_stages"
    )

    class Meta:
        ordering = ["created_at"]
        constraints = [
            models.UniqueConstraint(fields=["stage", "user"], name="uniq_judge_per_stage")
        ]

    def __str__(self) -> str:
        return f"{self.user_id} judges {self.stage_id}"


class Entry(BaseModel):
    """A creative submission (photo, video, pitch, bake…) owned by one entrant."""

    class Kind(models.TextChoices):
        IMAGE = "image", _("Image")
        VIDEO = "video", _("Video")
        AUDIO = "audio", _("Audio")
        TEXT = "text", _("Text")
        LINK = "link", _("Link")

    class Status(models.TextChoices):
        PENDING = "pending", _("Waiting for review")
        APPROVED = "approved", _("Approved")
        REJECTED = "rejected", _("Rejected")
        DISQUALIFIED = "disqualified", _("Disqualified")

    competition = models.ForeignKey(Competition, on_delete=models.CASCADE, related_name="entries")
    participant = models.ForeignKey(Participant, on_delete=models.CASCADE, related_name="entries")
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="competition_entries",
    )
    number = models.PositiveIntegerField(
        help_text=_("Order of submission in the competition; drives the blind label.")
    )
    kind = models.CharField(max_length=10, choices=Kind.choices)
    title = models.CharField(max_length=160)
    description = models.TextField(max_length=2000, blank=True)
    media = models.ForeignKey(
        "media_assets.MediaAsset",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="competition_entries",
    )
    text_body = models.TextField(max_length=10000, blank=True)
    link_url = models.URLField(max_length=600, blank=True)
    status = models.CharField(
        max_length=14, choices=Status.choices, default=Status.PENDING, db_index=True
    )
    moderation_note = models.CharField(max_length=280, blank=True)
    moderated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="moderated_entries",
    )
    moderated_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["number"]
        verbose_name_plural = "entries"
        constraints = [
            models.UniqueConstraint(
                fields=["competition", "number"], name="uniq_entry_number_per_competition"
            )
        ]

    def __str__(self) -> str:
        return self.title


class JudgeScore(BaseModel):
    """One judge's private scorecard for one entry (or entrant) in a panel stage."""

    stage = models.ForeignKey(ScoringStage, on_delete=models.CASCADE, related_name="judge_scores")
    judge = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="judge_scores"
    )
    participant = models.ForeignKey(
        Participant, on_delete=models.CASCADE, related_name="judge_scores"
    )
    entry = models.ForeignKey(
        Entry, on_delete=models.CASCADE, null=True, blank=True, related_name="judge_scores"
    )
    marks = models.JSONField(default=dict, help_text=_("Scorecard key → mark."))
    comments = models.JSONField(default=dict, blank=True, help_text=_("Scorecard key → comment."))
    comment = models.CharField(max_length=1000, blank=True)

    class Meta:
        ordering = ["created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["stage", "judge", "participant"],
                condition=models.Q(entry__isnull=True),
                name="uniq_judge_score_per_entrant",
            ),
            models.UniqueConstraint(
                fields=["stage", "judge", "entry"],
                condition=models.Q(entry__isnull=False),
                name="uniq_judge_score_per_entry",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.judge_id} scored {self.entry_id or self.participant_id}"


class StageResultOverride(BaseModel):
    """An admin's audited replacement for one entrant's stage percentage."""

    stage = models.ForeignKey(ScoringStage, on_delete=models.CASCADE, related_name="overrides")
    participant = models.ForeignKey(
        Participant, on_delete=models.CASCADE, related_name="stage_overrides"
    )
    percent = models.DecimalField(
        max_digits=6, decimal_places=2, null=True, blank=True,
        help_text=_("Replacement score out of 100. Empty clears an earlier override."),
    )
    previous_percent = models.DecimalField(max_digits=6, decimal_places=2, null=True, blank=True)
    note = models.CharField(max_length=280)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="stage_overrides_made",
    )

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"Override {self.participant_id} in {self.stage_id}"


SCORING_STAGE_MODE_CHOICES = ScoringStage.Mode.choices
SCORING_STAGE_STATUS_CHOICES = ScoringStage.Status.choices
ENTRY_STATUS_CHOICES = Entry.Status.choices
ENTRY_KIND_CHOICES = Entry.Kind.choices
