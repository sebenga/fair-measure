"""Accumulation Scrabble word challenge: dictionary, scoring, and standings."""

from __future__ import annotations

from decimal import Decimal

import pytest

from apps.competitions.models import Competition, Participant
from apps.competitions.scrabble.dictionary import (
    assert_words_valid,
    is_valid_word,
    load_lexicon,
    normalize_lexicon,
)
from apps.competitions.scrabble.scoring import score_move, score_word
from apps.standings.models import StandingRow
from apps.standings.services import refresh_standings
from rest_framework.exceptions import ValidationError

pytestmark = pytest.mark.django_db


def _word(text, *, letter_mults=None, word_mult=1, blanks=(), news=None, ids=None):
    tiles = []
    for index, char in enumerate(text):
        tile = {
            "letter": char,
            "blank": index in blanks,
            "letter_mult": (letter_mults or {}).get(index, 1),
            "new": True if news is None else news.get(index, True),
        }
        if ids and index in ids:
            tile["id"] = ids[index]
        tiles.append(tile)
    return {"text": text, "tiles": tiles, "word_mult": word_mult}


def test_normalize_lexicon_defaults_and_accepts_known_keys():
    assert normalize_lexicon(None) == "csw"
    assert normalize_lexicon("TWL") == "twl"
    assert normalize_lexicon("weird") == "csw"


def test_shipped_wordlists_accept_and_reject():
    assert is_valid_word("CAT", "csw")
    assert is_valid_word("CAT", "twl")
    assert is_valid_word("COLOUR", "csw")
    assert not is_valid_word("COLOUR", "twl")
    assert is_valid_word("COLOR", "twl")
    assert not is_valid_word("NOTAWORD", "csw")
    assert not is_valid_word("A", "csw")  # too short
    with pytest.raises(ValidationError) as raised:
        assert_words_valid(["CAT", "NOTAWORD"], "csw")
    assert "NOTAWORD" in str(raised.value)
    assert len(load_lexicon("csw")) > 100


def test_online_english_dictionary_accepts_missing_local_words(monkeypatch, settings):
    settings.SCRABBLE_ONLINE_DICTIONARY = True

    def fake_lookup(word: str):
        return str(word).upper() == "MISSION"

    monkeypatch.setattr(
        "apps.competitions.scrabble.dictionary.lookup_english_online",
        fake_lookup,
    )
    assert "MISSION" not in load_lexicon("csw")
    assert is_valid_word("MISSION", "csw")
    assert_words_valid(["MISSION"], "csw")
    with pytest.raises(ValidationError):
        assert_words_valid(["NOTAWORDXYZ"], "csw")


def test_score_math_blanks_premiums_and_bingo():
    plain = score_word(_word("CAT"))
    assert plain == 5
    assert score_word(_word("CAT", letter_mults={0: 3})) == 11
    assert score_word(_word("CAT", word_mult=2)) == 10
    blanked = score_word(_word("QUIZ", letter_mults={3: 3}, blanks={3}))
    assert blanked == 12
    premium = _word("QUIZ", letter_mults={0: 2}, word_mult=3)
    total, bingo = score_move({"type": "play", "words": [premium]})
    assert total == 96
    assert bingo is False
    seven = _word("MEASURE")
    total, bingo = score_move({"type": "play", "words": [seven]})
    assert bingo is True
    assert total == score_word(seven) + 50


def _board(api, *, dictionary="csw"):
    created = api.post(
        "/api/v1/competitions",
        {
            "name": "Word night",
            "preset": "scrabble",
            "format": "league",
            "settings_json": {"scrabble_dictionary": dictionary},
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    competition = Competition.objects.get(pk=created.data["id"])
    assert competition.settings_json.get("preset") == "scrabble"
    assert competition.settings_json.get("scrabble_dictionary") == dictionary
    assert competition.settings_json.get("table_mode") == "points"
    assert competition.settings_json.get("contest_type") == "accumulation"
    assert competition.settings_json.get("formats_allowed") == ["league"]
    person = Participant.objects.create(
        competition=competition, name="Ada", kind="individual"
    )
    return competition, person


def test_create_scrabble_preset_is_league_accumulation_with_dictionary(api):
    presets = api.get("/api/v1/competitions/presets")
    assert presets.status_code == 200
    keys = {item["key"] for item in presets.data}
    assert "scrabble" in keys
    assert "scrabble_words" not in keys
    row = next(item for item in presets.data if item["key"] == "scrabble")
    assert row["table_mode"] == "points"
    assert row["contest_type"] == "accumulation"
    assert row["formats_allowed"] == ["league"]
    assert row["scrabble_dictionary"] == "csw"
    assert {item["key"] for item in row["dictionaries"]} == {"csw", "twl"}


def test_preview_rejects_invalid_word_and_accepts_valid(api):
    competition, person = _board(api, dictionary="twl")
    base = f"/api/v1/competitions/{competition.id}/scrabble-words"
    bad = api.post(
        f"{base}/preview",
        {
            "type": "play",
            "participant": str(person.id),
            "words": [_word("COLOUR")],
        },
        format="json",
    )
    assert bad.status_code == 400
    assert "COLOUR" in str(bad.data)

    good = api.post(
        f"{base}/preview",
        {
            "type": "play",
            "participant": str(person.id),
            "words": [_word("COLOR")],
        },
        format="json",
    )
    assert good.status_code == 200, good.data
    assert good.data["total"] == score_word(_word("COLOR"))
    assert good.data["dictionary"] == "twl"


def test_submit_word_play_updates_standings(api):
    competition, person = _board(api, dictionary="csw")
    url = f"/api/v1/competitions/{competition.id}/scrabble-words"
    play = _word("QUIZ", letter_mults={0: 2}, word_mult=3)
    saved = api.post(
        url,
        {
            "type": "play",
            "participant": str(person.id),
            "words": [play],
            "bingo": False,
        },
        format="json",
    )
    assert saved.status_code == 201, saved.data
    assert Decimal(saved.data["awarded"]) == Decimal("96")
    assert "QUIZ" in saved.data["note"]

    rows = refresh_standings(competition)
    by_id = {str(row.participant_id): row for row in rows}
    standing = by_id[str(person.id)]
    assert standing.points == Decimal("96")
    assert standing.score_for == Decimal("96")
    persisted = StandingRow.objects.get(competition=competition, participant=person)
    assert persisted.points == Decimal("96")


def test_csw_accepts_colour_on_submit(api):
    competition, person = _board(api, dictionary="csw")
    url = f"/api/v1/competitions/{competition.id}/scrabble-words"
    saved = api.post(
        url,
        {
            "type": "play",
            "participant": str(person.id),
            "words": [_word("COLOUR")],
        },
        format="json",
    )
    assert saved.status_code == 201, saved.data
    assert Decimal(saved.data["awarded"]) == Decimal(score_word(_word("COLOUR")))


def test_letter_premiums_apply_and_bingo_is_excluded(api):
    competition, person = _board(api, dictionary="csw")
    url = f"/api/v1/competitions/{competition.id}/scrabble-words"
    # Q on DL + TW, and a 7-letter word must not get +50 bingo.
    quiz = _word("QUIZ", letter_mults={0: 2}, word_mult=3)
    saved = api.post(
        url,
        {
            "type": "play",
            "participant": str(person.id),
            "bingo": True,
            "words": [quiz],
        },
        format="json",
    )
    assert saved.status_code == 201, saved.data
    assert Decimal(saved.data["awarded"]) == Decimal("96")
    assert saved.data["preview"]["bingo"] is False

    seven = _word("MEASURE")
    again = api.post(
        url,
        {
            "type": "play",
            "participant": str(person.id),
            "bingo": True,
            "words": [seven],
        },
        format="json",
    )
    assert again.status_code == 201, again.data
    assert Decimal(again.data["awarded"]) == Decimal(score_word(seven))
    assert again.data["preview"]["bingo"] is False
