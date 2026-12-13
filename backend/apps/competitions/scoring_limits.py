"""Optional ceilings on custom points-board awards."""

from __future__ import annotations

from decimal import Decimal, InvalidOperation

MAX_POINTS_PER_AWARD_LIMIT = Decimal("10000")


def max_points_per_award(competition) -> Decimal | None:
    """Optional ceiling on points from one criterion award; None means unlimited."""
    settings = getattr(competition, "settings_json", None) or {}
    raw = settings.get("max_points_per_award")
    if raw in (None, ""):
        return None
    try:
        value = Decimal(str(raw))
    except (InvalidOperation, TypeError, ValueError):
        return None
    if value <= 0:
        return None
    return value


def normalize_max_points_per_award(settings: dict) -> None:
    """Optional max points for one criterion award; blank/null means unlimited.

    Raises ``ValueError`` with a settings-field message the caller can wrap.
    Blank clears to ``None`` so locked updates can still overwrite a previous max.
    """
    if "max_points_per_award" not in settings:
        return
    raw = settings.get("max_points_per_award")
    if raw in (None, ""):
        settings["max_points_per_award"] = None
        return
    try:
        value = Decimal(str(raw))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise ValueError("Max points per award must be a number.") from exc
    if value <= 0:
        raise ValueError("Max points per award must be greater than zero.")
    if value > MAX_POINTS_PER_AWARD_LIMIT:
        raise ValueError(
            f"Max points per award cannot be more than {MAX_POINTS_PER_AWARD_LIMIT}."
        )
    settings["max_points_per_award"] = format(value.normalize(), "f")
