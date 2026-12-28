"""Voting that accumulates points on custom criteria boards.

Requires ``settings_json.points_by_voting``. Each voter has a vote budget
(``settings_json.votes_per_member``, default 1) they may split across entrants.

Vote-only boards (``accumulate_as_vote_count``) use that budget once for the
whole competition: cast the full allocation, then the ballot is locked forever.
Hybrid boards lock per round only.

Tally visibility is ``secret`` or ``visible``. Who may vote is
``voting_open_to``: ``members`` or ``public`` (signed-in viewers of a public
competition). Private competitions always require membership.
"""

from __future__ import annotations

from collections import Counter

from django.db import transaction
from django.db.models import Sum
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.bus import competition_room, publish_event
from apps.core.permissions import Role, has_at_least
from apps.fixtures.services import award_criterion

from .contest import blind_label, eligible_participant_ids, entry_type
from .models import (
    Competition,
    Entry,
    Membership,
    Participant,
    ScoringCategory,
    ScoringStage,
    Vote,
    VotingRound,
)
from .views import visible_competitions

TAG = ["Voting"]

VOTES_PER_MEMBER_MIN = 1
VOTES_PER_MEMBER_MAX = 100


def points_by_voting_enabled(competition: Competition) -> bool:
    if (competition.settings_json or {}).get("points_by_voting"):
        return True
    return ScoringStage.objects.filter(
        competition=competition, mode=ScoringStage.Mode.VOTE
    ).exists()


def _stage_vote_setting(round_row: VotingRound | None, key: str):
    stage = getattr(round_row, "scoring_stage", None) if round_row is not None else None
    if stage is None:
        return None
    return (stage.voting or {}).get(key)


def accumulates_as_vote_count(competition: Competition) -> bool:
    """Vote-only board: table is vote count; one competition-wide ballot per voter."""
    return points_by_voting_enabled(competition) and bool(
        (competition.settings_json or {}).get("accumulate_as_vote_count")
    )


def votes_per_member(competition: Competition, round_row: VotingRound | None = None) -> int:
    raw = _stage_vote_setting(round_row, "votes_per_member")
    if raw is None:
        raw = (competition.settings_json or {}).get("votes_per_member")
    try:
        value = int(raw) if raw is not None and raw != "" else VOTES_PER_MEMBER_MIN
    except (TypeError, ValueError):
        value = VOTES_PER_MEMBER_MIN
    return max(VOTES_PER_MEMBER_MIN, min(VOTES_PER_MEMBER_MAX, value))


def voter_has_cast_in_competition(competition: Competition, user) -> bool:
    return Vote.objects.filter(round__competition=competition, voter=user).exists()


def voting_visibility_setting(competition: Competition) -> str:
    raw = (competition.settings_json or {}).get("voting_visibility") or "secret"
    return (
        VotingRound.Visibility.VISIBLE
        if raw == VotingRound.Visibility.VISIBLE
        else VotingRound.Visibility.SECRET
    )


def voting_open_to(competition: Competition, round_row: VotingRound | None = None) -> str:
    """Who may cast a ballot: members only, or any signed-in viewer of a public competition."""
    if competition.is_private:
        return "members"
    raw = _stage_vote_setting(round_row, "open_to")
    if raw is None:
        raw = (competition.settings_json or {}).get("voting_open_to") or "members"
    if raw != "public" and round_row is None:
        # Listing rounds: a public vote stage opens the ballot list to signed-in viewers.
        staged_public = ScoringStage.objects.filter(
            competition=competition, mode=ScoringStage.Mode.VOTE, voting__open_to="public"
        ).exists()
        return "public" if staged_public else "members"
    return "public" if raw == "public" else "members"


def _competition(user, competition_pk) -> Competition:
    return get_object_or_404(visible_competitions(user), pk=competition_pk)


def _require_member(competition: Competition, user) -> Membership:
    membership = Membership.objects.filter(competition=competition, user=user).first()
    if membership is None:
        raise PermissionDenied("Join this competition before voting.")
    return membership


def _require_voter(
    competition: Competition, user, round_row: VotingRound | None = None
) -> Membership | None:
    """Members always; non-members only when voting_open_to is public on a public competition."""
    membership = Membership.objects.filter(competition=competition, user=user).first()
    if membership is not None or competition.owner_id == getattr(user, "id", None):
        return membership
    if voting_open_to(competition, round_row) == "public":
        return None
    raise PermissionDenied("Join this competition before voting.")


def _require_admin(competition: Competition, user) -> None:
    if not has_at_least(competition, user, Role.ADMIN):
        raise PermissionDenied("Only an admin can manage voting rounds.")


def _can_see_tallies(round_row: VotingRound, user) -> bool:
    if round_row.visibility == VotingRound.Visibility.VISIBLE:
        return True
    if round_row.status == VotingRound.Status.CLOSED:
        return True
    return has_at_least(round_row.competition, user, Role.ADMIN)


def _tallies(round_row: VotingRound) -> list[dict]:
    rows = (
        Vote.objects.filter(round=round_row)
        .values("participant_id")
        .annotate(votes=Sum("quantity"))
        .order_by("-votes")
    )
    names = {
        str(p.id): p.name
        for p in Participant.objects.filter(competition=round_row.competition, is_active=True)
    }
    by_entry: dict[str, list[dict]] = {}
    for row in (
        Vote.objects.filter(round=round_row, entry__isnull=False)
        .values("participant_id", "entry_id", "entry__title", "entry__number")
        .annotate(votes=Sum("quantity"))
        .order_by("-votes")
    ):
        by_entry.setdefault(str(row["participant_id"]), []).append(
            {
                "entry_id": str(row["entry_id"]),
                "title": row["entry__title"],
                "label": blind_label(Entry(number=row["entry__number"])),
                "votes": int(row["votes"] or 0),
            }
        )
    return [
        {
            "participant_id": str(row["participant_id"]),
            "participant_name": names.get(str(row["participant_id"]), ""),
            "votes": int(row["votes"] or 0),
            **(
                {"entries": by_entry[str(row["participant_id"])]}
                if str(row["participant_id"]) in by_entry
                else {}
            ),
        }
        for row in rows
    ]


def _my_allocations(round_row: VotingRound, user) -> list[dict]:
    rows = (
        Vote.objects.filter(round=round_row, voter=user)
        .select_related("participant", "entry")
        .order_by("created_at")
    )
    return [
        {
            "participant_id": str(row.participant_id),
            "participant_name": row.participant.name,
            **(
                {"entry_id": str(row.entry_id), "entry_title": row.entry.title}
                if row.entry_id
                else {}
            ),
            "votes": row.quantity,
        }
        for row in rows
    ]


def _vote_total(round_row: VotingRound) -> int:
    total = Vote.objects.filter(round=round_row).aggregate(total=Sum("quantity"))["total"]
    return int(total or 0)


def _staged_lock(round_row: VotingRound) -> bool:
    """Stage ballots lock per round, so a vote-only contest can run several rounds."""
    return round_row.scoring_stage_id is not None


def _round_payload(round_row: VotingRound, user) -> dict:
    competition = round_row.competition
    budget = votes_per_member(competition, round_row)
    my_votes = _my_allocations(round_row, user)
    votes_used = sum(row["votes"] for row in my_votes)
    show_tallies = _can_see_tallies(round_row, user)
    first = my_votes[0] if my_votes else None
    vote_only = accumulates_as_vote_count(competition) and not _staged_lock(round_row)
    competition_cast = voter_has_cast_in_competition(competition, user) if user else False
    stage = round_row.scoring_stage
    return {
        "id": str(round_row.id),
        "competition_id": str(round_row.competition_id),
        "scoring_stage_id": str(stage.id) if stage else None,
        "scoring_stage_name": stage.name if stage else None,
        "targets": "entries" if entry_type(competition) != "none" else "entrants",
        "eligible_participant_ids": (
            sorted(eligible_participant_ids(stage)) if stage is not None else None
        ),
        "category_id": str(round_row.category_id),
        "category_name": round_row.category.name,
        "category_points": str(round_row.category.points),
        "title": round_row.title or round_row.category.name,
        "status": round_row.status,
        "visibility": round_row.visibility,
        "note": round_row.note,
        "created_at": round_row.created_at.isoformat(),
        "closed_at": round_row.closed_at.isoformat() if round_row.closed_at else None,
        "votes_per_member": budget,
        "vote_count": _vote_total(round_row),
        "my_votes": my_votes,
        "votes_used": votes_used,
        "votes_remaining": max(0, budget - votes_used),
        "vote_only": vote_only,
        "ballot_locked": bool(my_votes) or (vote_only and competition_cast),
        "competition_ballot_cast": competition_cast if vote_only else bool(my_votes),
        # Legacy single-pick shape for clients that still read my_vote.
        "my_vote": (
            {
                "participant_id": first["participant_id"],
                "participant_name": first["participant_name"],
            }
            if first
            else None
        ),
        "tallies": _tallies(round_row) if show_tallies else None,
        "tallies_hidden": not show_tallies,
    }


def _parse_allocations(
    data, budget: int, *, require_full_budget: bool = False
) -> list[tuple[str, int, bool]]:
    """Return [(participant_or_entry_id, votes, is_entry), ...] validated against the budget."""
    raw_allocations = data.get("allocations")
    if raw_allocations is None:
        participant_id = data.get("participant")
        entry_id = data.get("entry")
        if participant_id in (None, "") and entry_id in (None, ""):
            raise ValidationError(
                {"allocations": "Provide allocations, or a single participant for a one-vote ballot."}
            )
        # Single pick spends the full budget on that entrant.
        raw_allocations = [
            {"entry": entry_id, "votes": budget}
            if entry_id not in (None, "")
            else {"participant": participant_id, "votes": budget}
        ]

    if not isinstance(raw_allocations, list):
        raise ValidationError({"allocations": "Send a list of {participant, votes} objects."})
    if not raw_allocations:
        raise ValidationError({"allocations": "Allocate at least one vote."})

    parsed: list[tuple[str, int, bool]] = []
    seen: set[str] = set()
    total = 0
    for index, row in enumerate(raw_allocations):
        if not isinstance(row, dict):
            raise ValidationError({"allocations": f"Item {index} must be an object."})
        is_entry = row.get("entry") not in (None, "")
        target = row.get("entry") if is_entry else row.get("participant")
        if target in (None, ""):
            raise ValidationError({"allocations": f"Item {index} needs a participant."})
        key = str(target)
        if key in seen:
            raise ValidationError({"allocations": "Each entrant may appear only once."})
        seen.add(key)
        try:
            votes = int(row.get("votes"))
        except (TypeError, ValueError):
            raise ValidationError({"allocations": f"Item {index} needs a whole-number votes count."})
        if votes < 1:
            raise ValidationError({"allocations": "Each allocation must be at least 1 vote."})
        total += votes
        parsed.append((key, votes, is_entry))

    if total > budget:
        raise ValidationError(
            {
                "allocations": (
                    f"You have {budget} vote{'s' if budget != 1 else ''} to cast; "
                    f"you tried to use {total}."
                )
            }
        )
    if require_full_budget and total != budget:
        raise ValidationError(
            {
                "allocations": (
                    f"Use all {budget} vote{'s' if budget != 1 else ''} in one ballot "
                    f"(you allocated {total})."
                )
            }
        )
    return parsed


class VotingRoundListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=TAG, summary="List voting rounds")
    def get(self, request: Request, competition_pk) -> Response:
        competition = _competition(request.user, competition_pk)
        _require_voter(competition, request.user)
        if not points_by_voting_enabled(competition):
            return Response([])
        rounds = (
            VotingRound.objects.filter(competition=competition)
            .select_related("category", "scoring_stage")
            .order_by("-created_at")[:50]
        )
        return Response([_round_payload(row, request.user) for row in rounds])

    @extend_schema(tags=TAG, summary="Open a voting round")
    def post(self, request: Request, competition_pk) -> Response:
        competition = _competition(request.user, competition_pk)
        _require_admin(competition, request.user)
        if not points_by_voting_enabled(competition):
            raise ValidationError(
                {"points_by_voting": "Turn on points by voting in this competition's scoring options."}
            )
        stage = None
        stage_id = request.data.get("scoring_stage")
        if stage_id not in (None, ""):
            stage = get_object_or_404(ScoringStage, pk=stage_id, competition=competition)
            if stage.mode != ScoringStage.Mode.VOTE:
                raise ValidationError({"scoring_stage": "Ballots belong to a vote stage."})
            if stage.status != ScoringStage.Status.OPEN:
                raise ValidationError({"scoring_stage": f"Open {stage.name} before its ballots."})
        category_id = request.data.get("scoring_category") or request.data.get("category")
        if category_id in (None, "") and stage is not None:
            category, _created = ScoringCategory.objects.get_or_create(
                competition=competition,
                code="stage-votes",
                defaults={"name": "Votes", "points": 1, "affects_score": True},
            )
        else:
            category = get_object_or_404(
                ScoringCategory, pk=category_id, competition=competition, affects_score=True
            )
        title = str(request.data.get("title") or "").strip()[:200]
        note = str(request.data.get("note") or "").strip()[:280]
        raw_visibility = request.data.get("visibility")
        if raw_visibility in {
            VotingRound.Visibility.SECRET,
            VotingRound.Visibility.VISIBLE,
        }:
            visibility = raw_visibility
        elif raw_visibility in (None, ""):
            stage_visibility = (stage.voting or {}).get("visibility") if stage else None
            visibility = stage_visibility or voting_visibility_setting(competition)
        else:
            raise ValidationError(
                {"visibility": "Use secret (private) or visible (public)."}
            )
        round_row = VotingRound.objects.create(
            competition=competition,
            category=category,
            scoring_stage=stage,
            title=title,
            note=note,
            visibility=visibility,
            created_by=request.user,
        )
        publish_event(
            competition_room(str(competition.id)),
            "voting.round_opened",
            {"round_id": str(round_row.id)},
        )
        return Response(_round_payload(round_row, request.user), status=status.HTTP_201_CREATED)


class VotingRoundDetailView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=TAG, summary="Get a voting round")
    def get(self, request: Request, competition_pk, round_pk) -> Response:
        competition = _competition(request.user, competition_pk)
        round_row = get_object_or_404(
            VotingRound.objects.select_related("category", "competition", "scoring_stage"),
            pk=round_pk,
            competition=competition,
        )
        _require_voter(competition, request.user, round_row)
        return Response(_round_payload(round_row, request.user))


class VoteCastView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=TAG, summary="Cast or change your vote allocation")
    def put(self, request: Request, competition_pk, round_pk) -> Response:
        competition = _competition(request.user, competition_pk)
        if not points_by_voting_enabled(competition):
            _require_voter(competition, request.user)
            raise ValidationError({"points_by_voting": "Voting is not enabled for this competition."})
        round_row = get_object_or_404(
            VotingRound.objects.select_related("category", "competition", "scoring_stage"),
            pk=round_pk,
            competition=competition,
        )
        _require_voter(competition, request.user, round_row)
        if round_row.status != VotingRound.Status.OPEN:
            raise ValidationError({"round": "This voting round is closed."})

        budget = votes_per_member(competition, round_row)
        vote_only = accumulates_as_vote_count(competition) and not _staged_lock(round_row)
        allocations = _parse_allocations(
            request.data, budget, require_full_budget=vote_only
        )
        entry_ids = [target for target, _votes, is_entry in allocations if is_entry]
        entries = {
            str(e.id): e
            for e in Entry.objects.filter(
                competition=competition, id__in=entry_ids, status=Entry.Status.APPROVED
            )
        }
        if len(entries) != len(entry_ids):
            raise ValidationError({"allocations": "One or more entries are not open for voting."})
        resolved: list[tuple[str, Entry | None, int]] = [
            (str(entries[target].participant_id), entries[target], votes)
            if is_entry
            else (target, None, votes)
            for target, votes, is_entry in allocations
        ]
        participant_ids = [pid for pid, _entry, _votes in resolved]
        participants = {
            str(p.id): p
            for p in Participant.objects.filter(
                competition=competition, id__in=participant_ids, is_active=True
            )
        }
        missing = [pid for pid in participant_ids if pid not in participants]
        if missing:
            raise ValidationError({"allocations": "One or more entrants are not in this competition."})
        if round_row.scoring_stage_id is not None:
            eligible = eligible_participant_ids(round_row.scoring_stage)
            if any(pid not in eligible for pid in participant_ids):
                raise ValidationError(
                    {"allocations": "Only entrants who went through to this stage can get votes."}
                )
        if not entries and len(set(participant_ids)) != len(participant_ids):
            raise ValidationError({"allocations": "Each entrant may appear only once."})

        with transaction.atomic():
            # Vote-only: one ballot for the whole competition.
            # Hybrid: one ballot per round (no changing after cast).
            if vote_only:
                already = (
                    Vote.objects.select_for_update()
                    .filter(round__competition=competition, voter=request.user)
                    .exists()
                )
                lock_message = (
                    "You already cast your ballot in this competition. "
                    f"Each person gets {budget} vote{'s' if budget != 1 else ''} "
                    "in total and cannot vote again."
                )
            else:
                already = (
                    Vote.objects.select_for_update()
                    .filter(round=round_row, voter=request.user)
                    .exists()
                )
                lock_message = (
                    "You already cast your ballot in this round. "
                    "Each person gets one ballot; it cannot be changed."
                )
            if already:
                raise ValidationError({"vote": lock_message})
            Vote.objects.bulk_create(
                [
                    Vote(
                        round=round_row,
                        voter=request.user,
                        participant=participants[pid],
                        entry=entry,
                        quantity=votes,
                    )
                    for pid, entry, votes in resolved
                ]
            )

        publish_event(
            competition_room(str(competition.id)),
            "voting.vote_cast",
            {"round_id": str(round_row.id), "vote_count": _vote_total(round_row)},
        )
        payload = _round_payload(round_row, request.user)
        return Response(
            {
                "round": payload,
                "vote": (
                    {
                        "id": None,
                        "participant_id": payload["my_vote"]["participant_id"],
                        "participant_name": payload["my_vote"]["participant_name"],
                    }
                    if payload["my_vote"]
                    else None
                ),
                "allocations": payload["my_votes"],
            }
        )


class VotingRoundCloseView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=TAG, summary="Close a voting round and award points")
    def post(self, request: Request, competition_pk, round_pk) -> Response:
        competition = _competition(request.user, competition_pk)
        _require_admin(competition, request.user)
        round_row = get_object_or_404(
            VotingRound.objects.select_related("category", "competition"),
            pk=round_pk,
            competition=competition,
        )
        if round_row.status == VotingRound.Status.CLOSED:
            return Response(_round_payload(round_row, request.user))

        votes = list(Vote.objects.filter(round=round_row).select_related("participant"))
        if not votes:
            raise ValidationError({"votes": "No votes to award yet."})

        counts: Counter[str] = Counter()
        for vote in votes:
            counts[str(vote.participant_id)] += vote.quantity
        participants = {
            str(p.id): p
            for p in Participant.objects.filter(
                competition=competition, id__in=counts.keys(), is_active=True
            )
        }
        label = round_row.title or round_row.category.name
        note = (round_row.note or f"Voting round: {label}").strip()[:280]

        from apps.competitions.milestones import milestone_payloads, snapshot_before

        before = snapshot_before(competition, participants.keys())
        with transaction.atomic():
            for participant_id, quantity in counts.items():
                participant = participants.get(participant_id)
                if participant is None:
                    continue
                award_criterion(
                    competition=competition,
                    participant=participant,
                    category=round_row.category,
                    quantity=quantity,
                    note=note,
                    user=request.user,
                )
            round_row.status = VotingRound.Status.CLOSED
            round_row.closed_at = timezone.now()
            round_row.closed_by = request.user
            round_row.save(update_fields=["status", "closed_at", "closed_by", "updated_at"])

        publish_event(
            competition_room(str(competition.id)),
            "voting.round_closed",
            {"round_id": str(round_row.id)},
        )
        publish_event(
            competition_room(str(competition.id)),
            "standings.updated",
            {"competition_id": str(competition.id)},
        )
        payload = _round_payload(round_row, request.user)
        payload["milestones"] = milestone_payloads(
            competition=competition,
            before=before,
            participants=participants,
        )
        return Response(payload)
