"""Optional ceilings on custom points-board awards."""

from __future__ import annotations

from decimal import Decimal, InvalidOperation

MAX_POINTS_PER_AWARD_LIMIT = Decimal("10000")


def _parse_ceiling(raw) -> Decimal | None:
    if raw in (None, ""):
        return None
    try:
        value = Decimal(str(raw))
    except (InvalidOperation, TypeError, ValueError):
        return None
    if value <= 0:
        return None
    return value


def max_points_per_award(competition, category=None) -> Decimal | None:
    """Ceiling for one award of this criterion.

    Prefers the criterion's own ``max_points_per_award`` rule. When that is
    unset, falls back to a legacy competition-wide setting, then to unlimited
    (original scoring).
    """
    if category is not None:
        own = _parse_ceiling(getattr(category, "max_points_per_award", None))
        if own is not None:
            return own
    settings = getattr(competition, "settings_json", None) or {}
    return _parse_ceiling(settings.get("max_points_per_award"))


def normalize_max_points_per_award(settings: dict) -> None:
    """Optional legacy competition-wide max; blank/null means unlimited.

    Prefer setting the ceiling on each scoring criterion. This settings key is
    kept so older boards keep working until organisers move the rule per
    criterion.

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


def normalize_category_max_points(raw) -> Decimal | None:
    """Parse an optional per-criterion max; blank/null means unlimited."""
    if raw in (None, ""):
        return None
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
    return value
