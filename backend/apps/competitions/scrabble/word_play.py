"""Accumulation Scrabble word plays: validate, score, award standings points."""

from __future__ import annotations

from decimal import Decimal

from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.competitions.models import Competition, Participant
from apps.competitions.scrabble.dictionary import assert_words_valid, lexicon_for_competition
from apps.competitions.scrabble.scoring import preview_move, validate_move
from apps.competitions.scrabble.tiles import default_tile_set
from apps.competitions.views import visible_competitions
from apps.core.bus import competition_room, publish_event
from apps.core.permissions import Role, has_at_least
from apps.fixtures.services import award_criterion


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


def _preview_payload(competition: Competition, move: dict) -> dict:
    tile_set = _tile_set(competition)
    lexicon = lexicon_for_competition(competition)
    # League word challenge: no bingo, words may be longer than a 7-tile rack.
    cleaned = validate_move(move, tile_set=tile_set, max_new_tiles=15, allow_bingo=False)
    if cleaned["type"] != "play":
        raise ValidationError({"type": "Submit a word play."})
    texts = [word["text"] for word in cleaned["words"]]
    assert_words_valid(texts, lexicon)
    preview = preview_move(
        cleaned,
        tile_set,
        max_new_tiles=15,
        allow_bingo=False,
    )
    preview["dictionary"] = lexicon
    return preview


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

        words = preview.get("words") or []
        main = words[0]["text"] if words else "WORD"
        note_parts = [row.get("breakdown") or row.get("text") for row in words]
        note = f"{main}: " + "; ".join(str(part) for part in note_parts if part)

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
            },
            status=status.HTTP_201_CREATED,
        )
