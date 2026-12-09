"""CSW / TWL word validation for Scrabble word challenges."""

from __future__ import annotations

import gzip
from functools import lru_cache
from pathlib import Path

from rest_framework.exceptions import ValidationError

LEXICONS = ("csw", "twl")
DEFAULT_LEXICON = "csw"
WORDLIST_DIR = Path(__file__).resolve().parent / "wordlists"


def normalize_lexicon(value: str | None) -> str:
    key = str(value or DEFAULT_LEXICON).strip().lower()
    return key if key in LEXICONS else DEFAULT_LEXICON


@lru_cache(maxsize=4)
def load_lexicon(name: str) -> frozenset[str]:
    lexicon = normalize_lexicon(name)
    path = WORDLIST_DIR / f"{lexicon}.txt.gz"
    if not path.exists():
        raise ValidationError({"dictionary": f"Word list '{lexicon}' is not installed."})
    with gzip.open(path, "rt", encoding="utf-8") as handle:
        words = {
            line.strip().upper()
            for line in handle
            if line.strip() and line.strip().isalpha()
        }
    return frozenset(words)


def is_valid_word(word: str, lexicon: str = DEFAULT_LEXICON) -> bool:
    text = str(word or "").strip().upper()
    if not text.isalpha() or len(text) < 2:
        return False
    return text in load_lexicon(lexicon)


def assert_words_valid(words: list[str], lexicon: str = DEFAULT_LEXICON) -> None:
    """Raise if any word is missing from the chosen lexicon."""

    invalid = []
    for word in words:
        text = str(word or "").strip().upper()
        if not text or not is_valid_word(text, lexicon):
            invalid.append(text or "(empty)")
    if invalid:
        joined = ", ".join(invalid)
        label = normalize_lexicon(lexicon).upper()
        raise ValidationError(
            {"words": f"Not in the {label} word list: {joined}."}
        )


def lexicon_for_competition(competition) -> str:
    settings = competition.settings_json or {}
    return normalize_lexicon(settings.get("scrabble_dictionary"))
