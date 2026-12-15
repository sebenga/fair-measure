"""Accumulation Scrabble word plays: validate, score, award standings points."""

from __future__ import annotations

from decimal import Decimal

from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.competitions.models import Competition, Participant, ScoringCategory
from apps.competitions.scrabble.dictionary import assert_words_valid, lexicon_for_competition
from apps.competitions.scrabble.scoring import apply_endgame, preview_move, validate_move
from apps.competitions.scrabble.tiles import default_tile_set
from apps.competitions.views import visible_competitions
from apps.core.bus import competition_room, publish_event
from apps.core.permissions import Role, has_at_least
from apps.fixtures.models import Fixture, ScoreEvent
from apps.fixtures.services import award_criterion
from apps.standings.models import StandingRow
from apps.standings.services import refresh_standings

ENDGAME_CODES = ("unplayed", "tiles-out")


def _reverse_challenged_turn(*, competition: Competition, request_data: dict, challenger) -> str | None:
    """Optionally remove the challenged turn's points after a lost challenge.

    Pass ``reverse_event`` (score-assist / ScoreEvent id) to delete that award.
    """

    event_id = request_data.get("reverse_event") or request_data.get("challenged_event")
    if not event_id:
        return None
    event = (
        ScoreEvent.objects.filter(
            id=event_id,
            fixture__competition=competition,
            scoring_category__code="turn",
        )
        .select_related("fixture")
        .first()
    )
    if event is None:
        raise ValidationError({"reverse_event": "That turn was not found on this board."})
    fixture = event.fixture
    event.delete()
    # One criterion award = one synthetic fixture; drop it so the table stays clean.
    if fixture is not None and not fixture.events.exists():
        fixture.delete()
    refresh_standings(competition)
    return str(event_id)


def _competition(request: Request, competition_pk) -> Competition:
    competition = get_object_or_404(visible_competitions(request.user), pk=competition_pk)
    settings = competition.settings_json or {}
    preset = settings.get("preset")
    is_words_board = preset in {"scrabble", "scrabble_words"} and (
        settings.get("table_mode") == "points"
        or settings.get("contest_type") == "accumulation"
    )
    if not is_words_board:
        raise ValidationError({"competition": "This competition is not a Scrabble word challenge."})
    if not has_at_least(competition, request.user, Role.SCORER):
        raise PermissionDenied("Only a scorer, admin, or owner can record word plays.")
    return competition


def _tile_set(competition: Competition) -> str:
    return default_tile_set(competition.settings_json)


def _game_ended(competition: Competition) -> bool:
    return bool((competition.settings_json or {}).get("scrabble_endgame"))


def _preview_payload(competition: Competition, move: dict) -> dict:
    tile_set = _tile_set(competition)
    lexicon = lexicon_for_competition(competition)
    # League word challenge may include the main word plus cross words, so allow
    # more newly placed tiles than a single 7-tile rack. Bingo (+50) still applies
    # when seven new tiles are used on the turn (or when the scorer toggles it).
    cleaned = validate_move(move, tile_set=tile_set, max_new_tiles=30, allow_bingo=True)
    kind = cleaned["type"]
    if kind in {"pass", "exchange", "challenge_lost"}:
        preview = preview_move(
            cleaned,
            tile_set,
            max_new_tiles=30,
            allow_bingo=True,
        )
        preview["dictionary"] = lexicon
        return preview
    if kind != "play":
        raise ValidationError({"type": "Use play, pass, exchange or challenge_lost."})
    texts = [word["text"] for word in cleaned["words"]]
    if not texts:
        raise ValidationError({"words": "Enter at least one word."})
    assert_words_valid(texts, lexicon)
    preview = preview_move(
        cleaned,
        tile_set,
        max_new_tiles=30,
        allow_bingo=True,
    )
    preview["dictionary"] = lexicon
    return preview


def _ensure_endgame_categories(competition: Competition) -> dict[str, ScoringCategory]:
    """Older Scrabble boards only have `turn`; create leftover categories if needed."""

    specs = (
        ("unplayed", "Unplayed tiles", Decimal("-1"), "Leftover rack tiles at the end of the game."),
        ("tiles-out", "Going-out bonus", Decimal("1"), "Opponents’ leftover tile values for going out."),
    )
    by_code: dict[str, ScoringCategory] = {}
    order = competition.scoring_categories.count()
    for code, name, points, description in specs:
        category = competition.scoring_categories.filter(code=code).first()
        if category is None:
            category = ScoringCategory.objects.create(
                competition=competition,
                code=code,
                name=name,
                points=points,
                affects_score=True,
                description=description,
                display_order=order,
            )
            order += 1
        by_code[code] = category
    return by_code


def _clear_endgame_awards(competition: Competition) -> None:
    fixture_ids = list(
        ScoreEvent.objects.filter(
            fixture__competition=competition,
            scoring_category__code__in=ENDGAME_CODES,
        ).values_list("fixture_id", flat=True)
    )
    if fixture_ids:
        Fixture.objects.filter(id__in=fixture_ids).delete()


def _endgame_payload(competition: Competition) -> dict | None:
    return (competition.settings_json or {}).get("scrabble_endgame")


class ScrabbleWordsPreviewView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=["Scrabble words"], summary="Preview a Scrabble word play (dictionary + score)")
    def post(self, request: Request, competition_pk) -> Response:
        competition = _competition(request, competition_pk)
        return Response(_preview_payload(competition, request.data))


class ScrabbleWordsPlayView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=["Scrabble words"], summary="Submit a Scrabble word play to the league table")
    def post(self, request: Request, competition_pk) -> Response:
        competition = _competition(request, competition_pk)
        if _game_ended(competition):
            raise ValidationError(
                {
                    "competition": "This game has ended. Undo end game before recording more words."
                }
            )
        participant_id = request.data.get("participant")
        if not participant_id:
            raise ValidationError({"participant": "Choose who scored the word."})
        participant = get_object_or_404(
            Participant.objects.filter(competition=competition),
            pk=participant_id,
        )
        preview = _preview_payload(competition, request.data)
        category = competition.scoring_categories.filter(code="turn").first()
        if category is None:
            raise ValidationError({"scoring": "This board is missing the word-play scoring category."})

        kind = preview.get("type") or "play"
        reversed_id = None
        if kind == "challenge_lost":
            reversed_id = _reverse_challenged_turn(
                competition=competition,
                request_data=request.data,
                challenger=request.user,
            )

        if kind == "pass":
            note = "Pass"
        elif kind == "exchange":
            note = "Exchange"
        elif kind == "challenge_lost":
            note = "Lost challenge"
            if reversed_id:
                note = f"Lost challenge · reversed turn {reversed_id}"
        else:
            words = preview.get("words") or []
            main = words[0]["text"] if words else "WORD"
            note_parts = [row.get("breakdown") or row.get("text") for row in words]
            note = f"{main}: " + "; ".join(str(part) for part in note_parts if part)
            if preview.get("bingo"):
                note = f"{note} · Bingo (+50)"

        event = award_criterion(
            competition=competition,
            participant=participant,
            category=category,
            quantity=Decimal(int(preview["total"])),
            note=note[:280],
            user=request.user,
        )
        publish_event(
            "standings.updated",
            {"competition_id": str(competition.id)},
            [competition_room(competition.id)],
        )
        return Response(
            {
                "id": str(event.id),
                "awarded": str(event.points),
                "note": event.note,
                "preview": preview,
                "participant_id": str(participant.id),
                "reversed_event_id": reversed_id,
            },
            status=status.HTTP_201_CREATED,
        )


class ScrabbleWordsEndView(APIView):
    """Apply leftover-tile penalties and optional going-out bonus on the league table."""

    permission_classes = [IsAuthenticated]

    @extend_schema(tags=["Scrabble words"], summary="Read Scrabble end-game adjustments")
    def get(self, request: Request, competition_pk) -> Response:
        competition = _competition(request, competition_pk)
        return Response({"endgame": _endgame_payload(competition)})

    @extend_schema(
        tags=["Scrabble words"],
        summary="End the Scrabble game: leftover penalties and going-out bonus",
    )
    def post(self, request: Request, competition_pk) -> Response:
        competition = _competition(request, competition_pk)
        if request.data.get("clear"):
            with transaction.atomic():
                _clear_endgame_awards(competition)
                settings = dict(competition.settings_json or {})
                settings.pop("scrabble_endgame", None)
                competition.settings_json = settings
                competition.save(update_fields=["settings_json", "updated_at"])
                refresh_standings(competition)
            publish_event(
                "standings.updated",
                {"competition_id": str(competition.id)},
                [competition_room(competition.id)],
            )
            return Response({"endgame": None, "cleared": True})

        raw = list(request.data.get("racks") or [])
        if not raw:
            raise ValidationError({"racks": "Enter each player’s remaining tiles."})
        stalemate = bool(request.data.get("stalemate"))
        participants = {
            str(row.id): row for row in Participant.objects.filter(competition=competition)
        }
        if not participants:
            raise ValidationError({"racks": "Add players before ending the game."})

        racks = []
        seen: set[str] = set()
        for row in raw:
            participant_id = str(row.get("participant") or row.get("side") or "")
            if participant_id not in participants:
                raise ValidationError({"racks": "Each rack must belong to a player in this game."})
            if participant_id in seen:
                raise ValidationError({"racks": "Give each player only one rack."})
            seen.add(participant_id)
            racks.append({"side": participant_id, "letters": row.get("letters") or ""})

        missing = [pid for pid in participants if pid not in seen]
        if missing:
            raise ValidationError(
                {"racks": "Enter a rack for every player (leave blank if they went out)."}
            )

        tile_set = _tile_set(competition)
        adjustments = apply_endgame(racks, tile_set, stalemate=stalemate)
        categories = _ensure_endgame_categories(competition)

        with transaction.atomic():
            # Drop any previous leftover awards before snapshotting pre-adjustment totals.
            _clear_endgame_awards(competition)
            refresh_standings(competition)
            pre_scores = {
                str(row.participant_id): str(row.score_for)
                for row in StandingRow.objects.filter(competition=competition, stage__isnull=True)
            }
            went_out_id = None
            applied = []
            for row in adjustments:
                participant = participants[str(row["side"])]
                letters = row["letters"]
                if row["unplayed"]:
                    award_criterion(
                        competition=competition,
                        participant=participant,
                        category=categories["unplayed"],
                        quantity=Decimal(abs(row["unplayed"])),
                        note=f"Leftover tiles: {letters or '—'}",
                        user=request.user,
                    )
                if row["tiles_out"]:
                    award_criterion(
                        competition=competition,
                        participant=participant,
                        category=categories["tiles-out"],
                        quantity=Decimal(row["tiles_out"]),
                        note="Going-out bonus from opponents’ leftover tiles",
                        user=request.user,
                    )
                    went_out_id = str(participant.id)
                applied.append(
                    {
                        "participant": str(participant.id),
                        "name": participant.name,
                        "letters": letters,
                        "value": row["value"],
                        "unplayed": row["unplayed"],
                        "tiles_out": row["tiles_out"],
                    }
                )

            endgame = {
                "racks": applied,
                "went_out": went_out_id,
                "stalemate": stalemate or went_out_id is None,
                "pre_scores": pre_scores,
                "applied_at": timezone.now().isoformat(),
                "applied_by": request.user.get_username() or str(request.user.pk),
            }
            settings = dict(competition.settings_json or {})
            settings["scrabble_endgame"] = endgame
            # Prefer word-play total as the leftover-tiebreaker for older boards.
            policy = getattr(competition, "points_policy", None)
            if policy is not None:
                ordered = list(policy.tiebreakers or [])
                if "category:turn" not in ordered:
                    insert_at = 1 if ordered else 0
                    ordered.insert(insert_at, "category:turn")
                    policy.tiebreakers = ordered
                    policy.save(update_fields=["tiebreakers", "updated_at"])
            competition.settings_json = settings
            competition.save(update_fields=["settings_json", "updated_at"])
            refresh_standings(competition)

        publish_event(
            "standings.updated",
            {"competition_id": str(competition.id)},
            [competition_room(competition.id)],
        )
        return Response({"endgame": endgame}, status=status.HTTP_200_OK)
