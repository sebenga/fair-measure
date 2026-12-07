"""Football data providers. The rest of the app talks to `get_provider()`."""

from __future__ import annotations

from django.conf import settings

from .base import (
    FootballDataProvider,
    ProviderBudgetExceeded,
    ProviderError,
    ProviderNotConfigured,
    ProviderPlanRestricted,
    ProviderRateLimited,
)

__all__ = [
    "FootballDataProvider",
    "ProviderBudgetExceeded",
    "ProviderError",
    "ProviderNotConfigured",
    "ProviderPlanRestricted",
    "ProviderRateLimited",
    "get_provider",
]


def get_provider() -> FootballDataProvider | None:
    """The configured provider, or None when no API key is set.

    Callers show cached data or a coming-soon state. They do not raise.
    The adapter is imported here so importing this package cannot cycle
    through the request budget.
    """

    key = (getattr(settings, "API_FOOTBALL_KEY", "") or "").strip()
    if not key:
        return None
    from .api_football import ApiFootballProvider

    return ApiFootballProvider(
        api_key=key,
        base_url=getattr(settings, "API_FOOTBALL_BASE_URL", "https://v3.football.api-sports.io"),
    )
