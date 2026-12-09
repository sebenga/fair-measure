"""Word validation for Scrabble word challenges.

Local CSW/TWL gzip lists are checked first. When a word is missing (or the list
is a small stub), we confirm it against the Free Dictionary API so common
English words like MISSION are accepted without shipping a full lexicon.
"""

from __future__ import annotations

import gzip
import logging
from functools import lru_cache
from pathlib import Path

import requests
from django.conf import settings
from django.core.cache import cache
from rest_framework.exceptions import ValidationError

LEXICONS = ("csw", "twl")
DEFAULT_LEXICON = "csw"
WORDLIST_DIR = Path(__file__).resolve().parent / "wordlists"
ONLINE_CACHE_TTL = 60 * 60 * 24 * 7  # one week
ONLINE_TIMEOUT_SECONDS = 4
logger = logging.getLogger(__name__)


def normalize_lexicon(value: str | None) -> str:
    key = str(value or DEFAULT_LEXICON).strip().lower()
    return key if key in LEXICONS else DEFAULT_LEXICON


def online_dictionary_enabled() -> bool:
    return bool(getattr(settings, "SCRABBLE_ONLINE_DICTIONARY", True))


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


def _online_cache_key(word: str) -> str:
    return f"scrabble:en-dict:{word}"


def lookup_english_online(word: str) -> bool | None:
    """Return True/False from Free Dictionary API, or None if the lookup failed."""

    text = str(word or "").strip().lower()
    if not text.isalpha() or len(text) < 2:
        return False

    cached = cache.get(_online_cache_key(text.upper()))
    if cached is not None:
        return bool(cached)

    url = f"https://api.dictionaryapi.dev/api/v2/entries/en/{text}"
    try:
        response = requests.get(url, timeout=ONLINE_TIMEOUT_SECONDS)
    except requests.RequestException as exc:
        logger.warning("Online dictionary lookup failed for %s: %s", text, exc)
        return None

    if response.status_code == 200:
        cache.set(_online_cache_key(text.upper()), True, ONLINE_CACHE_TTL)
        return True
    if response.status_code == 404:
        cache.set(_online_cache_key(text.upper()), False, ONLINE_CACHE_TTL)
        return False

    logger.warning(
        "Online dictionary unexpected status %s for %s",
        response.status_code,
        text,
    )
    return None


def is_valid_word(word: str, lexicon: str = DEFAULT_LEXICON) -> bool:
    text = str(word or "").strip().upper()
    if not text.isalpha() or len(text) < 2:
        return False
    if text in load_lexicon(lexicon):
        return True
    if not online_dictionary_enabled():
        return False
    online = lookup_english_online(text)
    return bool(online)


def assert_words_valid(words: list[str], lexicon: str = DEFAULT_LEXICON) -> None:
    """Raise if any word is missing from the chosen lexicon / English reference."""

    invalid = []
    offline_misses = []
    for word in words:
        text = str(word or "").strip().upper()
        if not text or not text.isalpha() or len(text) < 2:
            invalid.append(text or "(empty)")
            continue
        if text in load_lexicon(lexicon):
            continue
        if not online_dictionary_enabled():
            invalid.append(text)
            continue
        online = lookup_english_online(text)
        if online is True:
            continue
        if online is False:
            invalid.append(text)
        else:
            offline_misses.append(text)

    if offline_misses and not invalid:
        joined = ", ".join(offline_misses)
        raise ValidationError(
            {
                "words": (
                    f"Could not reach the online English dictionary to verify: {joined}. "
                    "Try again in a moment."
                )
            }
        )
    if invalid or offline_misses:
        bad = invalid + offline_misses
        joined = ", ".join(bad)
        label = normalize_lexicon(lexicon).upper()
        raise ValidationError(
            {
                "words": (
                    f"Not a recognised English word "
                    f"(checked {label} list and online dictionary): {joined}."
                )
            }
        )


def lexicon_for_competition(competition) -> str:
    settings_json = competition.settings_json or {}
    return normalize_lexicon(settings_json.get("scrabble_dictionary"))
