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


def test_preview_and_submit_accept_multiple_words(api):
    competition, person = _board(api, dictionary="csw")
    base = f"/api/v1/competitions/{competition.id}/scrabble-words"
    words = [_word("CAT"), _word("DOG")]
    preview = api.post(
        f"{base}/preview",
        {"type": "play", "participant": str(person.id), "words": words},
        format="json",
    )
    assert preview.status_code == 200, preview.data
    expected = score_word(_word("CAT")) + score_word(_word("DOG"))
    assert preview.data["total"] == expected

    saved = api.post(
        base,
        {"type": "play", "participant": str(person.id), "words": words},
        format="json",
    )
    assert saved.status_code == 201, saved.data
    assert Decimal(saved.data["awarded"]) == Decimal(expected)


def test_letter_premiums_apply_and_bingo_bonus(api):
    competition, person = _board(api, dictionary="csw")
    url = f"/api/v1/competitions/{competition.id}/scrabble-words"
    # Q on DL + TW with bingo toggled on a short word still awards +50 when requested.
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
    assert Decimal(saved.data["awarded"]) == Decimal("146")
    assert saved.data["preview"]["bingo"] is True
    assert "Bingo (+50)" in (saved.data.get("note") or "")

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
    assert Decimal(again.data["awarded"]) == Decimal(score_word(seven) + 50)
    assert again.data["preview"]["bingo"] is True


def test_pass_exchange_and_lost_challenge_record_zero(api):
    competition, person = _board(api, dictionary="csw")
    url = f"/api/v1/competitions/{competition.id}/scrabble-words"
    play = api.post(
        url,
        {
            "type": "play",
            "participant": str(person.id),
            "bingo": False,
            "words": [_word("CAT")],
        },
        format="json",
    )
    assert play.status_code == 201, play.data
    event_id = play.data["id"]

    for kind, note in (
        ("pass", "Pass"),
        ("exchange", "Exchange"),
    ):
        response = api.post(
            url,
            {"type": kind, "participant": str(person.id)},
            format="json",
        )
        assert response.status_code == 201, response.data
        assert Decimal(response.data["awarded"]) == Decimal("0")
        assert response.data["note"] == note

    lost = api.post(
        url,
        {
            "type": "challenge_lost",
            "participant": str(person.id),
            "reverse_event": event_id,
        },
        format="json",
    )
    assert lost.status_code == 201, lost.data
    assert Decimal(lost.data["awarded"]) == Decimal("0")
    assert lost.data["reversed_event_id"] == event_id


def test_end_game_applies_leftover_penalty_and_going_out_bonus(api):
    created = api.post(
        "/api/v1/competitions",
        {
            "name": "Club Scrabble",
            "preset": "scrabble",
            "format": "league",
            "settings_json": {"scrabble_dictionary": "csw"},
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    competition = Competition.objects.get(pk=created.data["id"])
    ada = Participant.objects.create(competition=competition, name="Ada", kind="individual")
    bo = Participant.objects.create(competition=competition, name="Bo", kind="individual")
    play_url = f"/api/v1/competitions/{competition.id}/scrabble-words"
    end_url = f"{play_url}/end"

    for person, word in ((ada, "CAT"), (bo, "DOG")):
        saved = api.post(
            play_url,
            {"type": "play", "participant": str(person.id), "words": [_word(word)]},
            format="json",
        )
        assert saved.status_code == 201, saved.data

    ended = api.post(
        end_url,
        {
            "racks": [
                {"participant": str(ada.id), "letters": "QST"},
                {"participant": str(bo.id), "letters": ""},
            ]
        },
        format="json",
    )
    assert ended.status_code == 200, ended.data
    endgame = ended.data["endgame"]
    assert endgame["went_out"] == str(bo.id)
    assert endgame["stalemate"] is False
    by_name = {row["name"]: row for row in endgame["racks"]}
    assert by_name["Ada"]["unplayed"] == -12
    assert by_name["Bo"]["tiles_out"] == 12

    rows = refresh_standings(competition)
    by_id = {str(row.participant_id): row for row in rows}
    assert by_id[str(ada.id)].points == Decimal(score_word(_word("CAT"))) - 12
    assert by_id[str(bo.id)].points == Decimal(score_word(_word("DOG"))) + 12

    blocked = api.post(
        play_url,
        {"type": "play", "participant": str(ada.id), "words": [_word("CAT")]},
        format="json",
    )
    assert blocked.status_code == 400

    cleared = api.post(end_url, {"clear": True}, format="json")
    assert cleared.status_code == 200, cleared.data
    assert cleared.data["endgame"] is None
    assert cleared.data["cleared"] is True


def test_end_game_stalemate_no_bonus_and_tiebreak_prefers_pre_leftover(api):
    created = api.post(
        "/api/v1/competitions",
        {
            "name": "Stalemate night",
            "preset": "scrabble",
            "format": "league",
            "settings_json": {"scrabble_dictionary": "csw"},
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    competition = Competition.objects.get(pk=created.data["id"])
    ada = Participant.objects.create(competition=competition, name="Ada", kind="individual")
    bo = Participant.objects.create(competition=competition, name="Bo", kind="individual")
    play_url = f"/api/v1/competitions/{competition.id}/scrabble-words"
    end_url = f"{play_url}/end"

    # Ada 10, Bo 5 before leftovers. Ada leftover Q(10), Bo empty under stalemate →
    # finals both 5. Empty rack must not award a going-out bonus when stalemate is set.
    for body in (
        {"type": "play", "participant": str(ada.id), "words": [_word("CAT")]},
        {"type": "play", "participant": str(ada.id), "words": [_word("DOG")]},
        {"type": "play", "participant": str(bo.id), "words": [_word("CAT")]},
    ):
        saved = api.post(play_url, body, format="json")
        assert saved.status_code == 201, saved.data

    ended = api.post(
        end_url,
        {
            "stalemate": True,
            "racks": [
                {"participant": str(ada.id), "letters": "Q"},
                {"participant": str(bo.id), "letters": ""},
            ],
        },
        format="json",
    )
    assert ended.status_code == 200, ended.data
    assert ended.data["endgame"]["stalemate"] is True
    assert ended.data["endgame"]["went_out"] is None
    by_name = {row["name"]: row for row in ended.data["endgame"]["racks"]}
    assert by_name["Ada"]["unplayed"] == -10
    assert by_name["Ada"]["tiles_out"] == 0
    assert by_name["Bo"]["unplayed"] == 0
    assert by_name["Bo"]["tiles_out"] == 0

    rows = refresh_standings(competition)
    by_id = {str(row.participant_id): row for row in rows}
    assert by_id[str(ada.id)].points == Decimal("0")
    assert by_id[str(bo.id)].points == Decimal("5")
    # Tied finals would use category:turn; here Bo leads on score_for after stalemate.
    # Re-run with leftovers that leave equal finals to prove the pre-leftover tiebreak.
    cleared = api.post(end_url, {"clear": True}, format="json")
    assert cleared.status_code == 200, cleared.data
    ended = api.post(
        end_url,
        {
            "stalemate": True,
            "racks": [
                {"participant": str(ada.id), "letters": "K"},  # 5 → Ada 10-5=5
                {"participant": str(bo.id), "letters": ""},  # Bo 5-0=5
            ],
        },
        format="json",
    )
    assert ended.status_code == 200, ended.data
    rows = refresh_standings(competition)
    by_id = {str(row.participant_id): row for row in rows}
    assert by_id[str(ada.id)].points == Decimal("5")
    assert by_id[str(bo.id)].points == Decimal("5")
    ordered = sorted(rows, key=lambda row: row.position)
    assert str(ordered[0].participant_id) == str(ada.id)
