"""Daily request counter for the football provider.

The free API-Football plan allows 100 requests a day. `API_DAILY_BUDGET`
(default 90) is the number Fair Measure will actually send. The check and the
increment happen in one transaction, before the HTTP call, so the cap holds
even when two syncs overlap.
"""

from __future__ import annotations

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.leagues.models import ApiUsageDay
from apps.leagues.providers.base import ProviderBudgetExceeded


def budget_limit() -> int:
    try:
        return max(0, int(settings.API_DAILY_BUDGET))
    except (TypeError, ValueError, AttributeError):
        return 90


def live_reserve() -> int:
    try:
        return max(0, int(getattr(settings, "LEAGUES_LIVE_RESERVE", 15)))
    except (TypeError, ValueError):
        return 15


def usage_today() -> ApiUsageDay:
    today = timezone.localdate()
    row, _ = ApiUsageDay.objects.get_or_create(
        day=today,
        defaults={"request_count": 0, "budget": budget_limit()},
    )
    return row


def remaining(*, reserve: int = 0) -> int:
    row = usage_today()
    return max(0, budget_limit() - reserve - row.request_count)


def consume(path: str) -> None:
    limit = budget_limit()
    today = timezone.localdate()
    ApiUsageDay.objects.get_or_create(
        day=today,
        defaults={"request_count": 0, "budget": limit},
    )
    with transaction.atomic():
        row = ApiUsageDay.objects.select_for_update().get(day=today)
        if row.request_count >= limit:
            raise ProviderBudgetExceeded(limit)
        row.request_count += 1
        row.budget = limit
        row.last_path = (path or "")[:180]
        row.save(update_fields=["request_count", "budget", "last_path", "updated_at"])
