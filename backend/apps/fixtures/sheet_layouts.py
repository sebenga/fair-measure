"""Sport-specific team-sheet layouts and discipline styles used by match day."""

from __future__ import annotations

# (jersey, row, column, columns_in_row) — higher rows render toward the far try-line.
NUMBER_LAYOUTS: dict[str, list[tuple[int, int, int, int]]] = {
    "rugby_15": [
        (15, 5, 0, 1),
        (14, 4, 0, 4),
        (13, 4, 1, 4),
        (12, 4, 2, 4),
        (11, 4, 3, 4),
        (10, 3, 0, 2),
        (9, 3, 1, 2),
        (8, 2, 0, 3),
        (7, 2, 1, 3),
        (6, 2, 2, 3),
        (5, 1, 0, 2),
        (4, 1, 1, 2),
        (1, 0, 0, 3),
        (2, 0, 1, 3),
        (3, 0, 2, 3),
    ],
    "rugby_13": [
        (1, 5, 0, 1),
        (5, 4, 0, 4),
        (4, 4, 1, 4),
        (3, 4, 2, 4),
        (2, 4, 3, 4),
        (6, 3, 0, 2),
        (7, 3, 1, 2),
        (13, 2, 0, 3),
        (12, 2, 1, 3),
        (11, 2, 2, 3),
        (10, 1, 0, 2),
        (8, 1, 1, 2),
        (9, 0, 0, 1),
    ],
}


def layout_defaults(settings: dict) -> dict:
    """Numbered-shirt defaults for older boards saved without a layout."""

    from apps.competitions.catalog import RUGBY_13_SHEET, RUGBY_15_SHEET

    family = str(settings.get("family") or "")
    preset = str(settings.get("preset") or "")
    if family == "rugby_union" or preset == "rugby_union":
        return dict(RUGBY_15_SHEET)
    if family == "rugby_league" or preset == "rugby_league":
        return dict(RUGBY_13_SHEET)
    return {}


def discipline_style(competition) -> str:
    from .cards import is_rugby_competition

    return "rugby" if is_rugby_competition(competition) else "association"
