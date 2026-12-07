"""Per-minute pace for API-Football.

The free plan allows 10 requests each minute. The daily counter does not know
about that, so a sync that fires several calls at once spends them on HTTP 429s
(and those rejected calls still count against the daily budget).

The window is one database row per clock minute. The website, the every-minute
live command, and the other syncs all read and write that row, so together they
stay inside `API_PER_MINUTE_LIMIT`. Django's local-memory cache is per process,
which would not share the window with a scheduled task, so this does not use it.

Management commands wait until the next minute. A page view must not wait: the
call is skipped and the screen keeps the saved rows.
"""

from __future__ import annotations

import logging
import sys
import time
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar

from django.conf import settings
from django.db import IntegrityError, transaction

from apps.leagues.models import ApiRateWindow
from apps.leagues.providers.base import ProviderRateLimited

logger = logging.getLogger(__name__)

# "wait" for management commands, "skip" for anything serving a web request.
_mode: ContextVar[str | None] = ContextVar("leagues_api_pace", default=None)

_REMAINING_HEADERS = (
    "x-ratelimit-remaining",
    "x-ratelimit-requests-remaining",
)


@contextmanager
def pace(mode: str) -> Iterator[None]:
    """`wait` lets a command sleep. `skip` returns immediately when the window is full."""

    token = _mode.set(mode)
    try:
        yield
    finally:
        _mode.reset(token)


def per_minute_limit() -> int:
    try:
        return max(1, int(settings.API_PER_MINUTE_LIMIT))
    except (TypeError, ValueError, AttributeError):
        return 10


def should_wait() -> bool:
    mode = _mode.get()
    if mode == "wait":
        return True
    if mode == "skip":
        return False
    return _inside_management_command()


def acquire(path: str = "") -> None:
    """Reserve one request in the current minute.

    Commands sleep until the window rolls over. Web requests raise
    `ProviderRateLimited` without sleeping and without touching the daily budget,
    because this runs before the request is counted.
    """

    limit = per_minute_limit()
    while True:
        bucket = int(time.time()) // 60
        if _take_slot(bucket, limit):
            return
        if not should_wait():
            logger.info(
                "Per-minute API-Football limit (%s) is full; skipping %s and serving cache.",
                limit,
                path or "request",
            )
            raise ProviderRateLimited("API-Football per-minute limit is full. Serving saved data.")
        before = time.time()
        _sleep_until_next_minute()
        if time.time() <= before:
            raise ProviderRateLimited("API-Football per-minute limit is full. Serving saved data.")


def note_remaining(header_remaining: int | None) -> None:
    """Raise our counter when the provider says fewer calls remain than we think.

    A daily quota (a remaining count above the per-minute limit) is ignored.
    Zero remaining fills the current minute so the next call waits or skips.
    """

    if header_remaining is None:
        return
    limit = per_minute_limit()
    if header_remaining > limit:
        return
    used = limit - max(header_remaining, 0)
    bucket = int(time.time()) // 60
    _ensure_window(bucket)
    with transaction.atomic():
        row = ApiRateWindow.objects.select_for_update().get(bucket=bucket)
        if row.request_count < used:
            row.request_count = used
            row.save(update_fields=["request_count", "updated_at"])


def exhaust_window() -> None:
    """Treat the current minute as spent. Used after a rate-limit response."""

    note_remaining(0)


def read_remaining(headers) -> int | None:
    """Read the first rate-limit remaining header the provider sent, if any."""

    if not headers:
        return None
    try:
        pairs = list(headers.items())
    except AttributeError:
        return None
    lowered = {str(key).lower(): value for key, value in pairs}
    for name in _REMAINING_HEADERS:
        raw = lowered.get(name)
        if raw is None or raw == "":
            continue
        try:
            return int(str(raw).strip())
        except (TypeError, ValueError):
            continue
    return None


def _take_slot(bucket: int, limit: int) -> bool:
    _ensure_window(bucket)
    _prune(bucket)
    with transaction.atomic():
        row = ApiRateWindow.objects.select_for_update().get(bucket=bucket)
        if row.request_count >= limit:
            return False
        row.request_count += 1
        row.save(update_fields=["request_count", "updated_at"])
        return True


def _ensure_window(bucket: int) -> None:
    try:
        with transaction.atomic():
            ApiRateWindow.objects.get_or_create(bucket=bucket, defaults={"request_count": 0})
    except IntegrityError:
        # Another process created this minute's row first.
        ApiRateWindow.objects.get(bucket=bucket)


def _prune(bucket: int) -> None:
    ApiRateWindow.objects.filter(bucket__lt=bucket - 180).delete()


def _sleep_until_next_minute() -> None:
    now = time.time()
    wait = (60 - (now % 60)) + 0.05
    if wait < 0.2:
        wait = 0.2
    wait = min(wait, 61.0)
    logger.info("API-Football per-minute window is full; waiting %.1fs.", wait)
    time.sleep(wait)


def _inside_management_command() -> bool:
    frame = sys._getframe()
    while frame is not None:
        if (
            frame.f_code.co_name == "execute"
            and frame.f_globals.get("__name__") == "django.core.management.base"
        ):
            return True
        frame = frame.f_back
    return False
