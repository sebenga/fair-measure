"""Starting-point presets.

A preset is data: how entrants score, how a match is split into units, and how
a table is ordered. The engine reads those fields and does not branch on the
preset key.
"""

from __future__ import annotations

from decimal import Decimal
from typing import TypedDict

from .catalog import OWN_GOAL, RED_CARD, YELLOW_CARD


class Preset(TypedDict, total=False):
    label: str
    icon: str
    description: str
    sport: str
    kind: str
    format: str
    contest_type: str
    participant_type: str
    formats_allowed: list[str]
    score_types: list[dict]
    match_structure: list[dict]
    win_condition: str
    draw_allowed: bool
    draw_resolution: str
    league_points: dict
    tiebreakers: list[str]
    accumulation_ranking: str
    locked: bool
    table_mode: str
    rules: list[dict]
    # Performance results (one event, many entrants), read by apps.results.
    result_type: str
    result_config: dict
    statuses: list[dict]
    official_results: bool
    placing_points: list
    dead_heat_points: str
    # Who governs the sport, shown on the competition page.
    governing_body: str
    rulebook: str
    local_body: str
    # Match-day team sheet: starters, bench, substitutions and formations.
    team_sheet: dict
    # Setup screen: variants of one sport share a family card.
    family: str
    variant: str
    family_label: str
    variant_label: str
    table_bonus: dict
    category: str


POINTS_TABLE = "points"
HEAD_TO_HEAD = "head_to_head"

SCORING_LOCKED_MESSAGE = "This preset locks scoring. Duplicate the competition to change it."

# The model uses group_knockout; presets say groups_knockout.
FORMAT_TO_MODEL = {
    "league": "league",
    "knockout": "knockout",
    "league_knockout": "league_knockout",
    "groups_knockout": "group_knockout",
    "round_robin": "league",
    "ladder": "ladder",
}


def allowed_model_formats(settings: dict | None) -> set[str] | None:
    """Model formats a competition may use, or None when anything goes."""

    allowed = (settings or {}).get("formats_allowed")
    if not allowed:
        return None
    return {FORMAT_TO_MODEL.get(item, item) for item in allowed}


def format_allowed(settings: dict | None, model_format: str | None) -> bool:
    allowed = allowed_model_formats(settings)
    if allowed is None or not model_format or model_format == "freeform":
        return True
    if model_format == "league_knockout":
        return "league_knockout" in allowed or {"league", "knockout"} <= allowed
    return model_format in allowed


def _categories(score_types: list[dict]) -> list[dict]:
    rows = []
    for item in score_types:
        is_deduction = bool(item.get("is_deduction") or item.get("deduction"))
        points = item["value"]
        if is_deduction and points is not None and Decimal(str(points)) > 0:
            points = -abs(Decimal(str(points)))
        row = {
            "name": item["label"],
            "code": item["key"],
            "points": points,
            "affects_score": item.get("affects_score", True),
            "description": item.get("description", ""),
            "measure_group": item.get("category") or item.get("measure_group") or "",
            "is_deduction": is_deduction,
        }
        if item.get("max_points_per_award") is not None:
            row["max_points_per_award"] = item["max_points_per_award"]
        rows.append(row)
    return rows


def _policy(preset: Preset) -> dict:
    league = preset.get("league_points") or {"win": 0, "draw": 0, "loss": 0}
    return {
        "win_points": league.get("win", 0),
        "draw_points": league.get("draw", 0),
        "loss_points": league.get("loss", 0),
        "bonus_win_points": 0,
        "bonus_loss_points": 0,
        "tiebreakers": list(preset.get("tiebreakers") or ["points", "score_difference", "score_for"]),
    }


SOCCER: Preset = {
    "label": "Football (Soccer)",
    "icon": "football-outline",
    "description": (
        "Each goal is worth 1. An own goal scores 1 for the other side. "
        "Yellow and red cards are recorded without points. "
        "A league match is two halves of 45 minutes. "
        "A draw shares the points. In a knockout, a draw is played out with "
        "extra time and then a penalty shoot-out. The table ranks by points, "
        "then goal difference, then goals scored, then the head-to-head result."
    ),
    "sport": "soccer",
    "kind": "sport",
    "format": "league",
    "contest_type": "head_to_head",
    "participant_type": "team",
    "formats_allowed": ["league", "knockout", "groups_knockout", "round_robin"],
    "search_aliases": ["soccer", "football", "association football", "11-a-side"],
    "score_types": [
        {"key": "goal", "label": "Goal", "value": 1, "affects_score": True},
        OWN_GOAL,
        {"key": "penalty-goal", "label": "Penalty goal", "value": 1, "affects_score": True},
        {"key": "penalty-missed", "label": "Penalty missed", "value": 0, "affects_score": False},
        {"key": "assist", "label": "Assist", "value": 0, "affects_score": False},
        YELLOW_CARD,
        {
            "key": "second-yellow",
            "label": "Second yellow",
            "value": 0,
            "affects_score": False,
            "sends_off": True,
            "ban_matches": 1,
        },
        {**RED_CARD, "sends_off": True, "ban_matches": 1},
        {"key": "substitution", "label": "Substitution", "value": 0, "affects_score": False},
        {"key": "offside", "label": "Offside", "value": 0, "affects_score": False},
        {"key": "foul", "label": "Foul", "value": 0, "affects_score": False},
        {"key": "shot", "label": "Shot", "value": 0, "affects_score": False},
        {"key": "shot-on-target", "label": "Shot on target", "value": 0, "affects_score": False},
        {"key": "save", "label": "Save", "value": 0, "affects_score": False},
        {"key": "corner", "label": "Corner", "value": 0, "affects_score": False},
        {"key": "injury", "label": "Injury", "value": 0, "affects_score": False},
        {"key": "var-note", "label": "VAR review note", "value": 0, "affects_score": False},
    ],
    "match_structure": [
        {"unit": "half", "count": 2, "minutes": 45, "affects_total": True},
        {"unit": "extra_time", "count": 2, "minutes": 15, "affects_total": True, "extra": True},
        {"unit": "penalties", "count": 1, "affects_total": False, "resolves_draw": True, "extra": True},
    ],
    "win_condition": "highest_total",
    "draw_allowed": True,
    "draw_resolution": "penalties",
    "league_points": {"win": 3, "draw": 1, "loss": 0},
    "tiebreakers": ["points", "score_difference", "score_for", "head_to_head"],
    "locked": True,
        "family": "football",
        "variant": "association",
        "family_label": "Football (Soccer)",
        "variant_label": "11-a-side",
        "team_sheet": {
            "starters": 11,
        "min_on_field": 7,
        "min_squad": 14,
        "bench_max": 12,
        "max_substitutions": 5,
        "rolling_substitutions": False,
        "keeper": "GK",
        "lines": ["DEF", "MID", "FWD"],
        "formations": [
            "4-4-2",
            "4-3-3",
            "4-2-3-1",
            "4-1-4-1",
            "4-5-1",
            "3-5-2",
            "3-4-3",
            "5-3-2",
            "5-4-1",
        ],
    },
    "discipline": {
        "enabled": True,
        "yellow_threshold": 5,
        "yellow_ban_matches": 1,
        "red_ban_matches": 1,
        "second_yellow_ban_matches": 1,
        "carry_suspensions_across_seasons": True,
        "dispute_window_hours": 24,
    },
    "rules": [
        {
            "name": "League points",
            "description": "A win is 3 points, a draw is 1, a loss is 0.",
        },
        {
            "name": "Discipline",
            "description": (
                "A red card bans a player for the next match. "
                "Every five yellow cards in the season also bans a player for the next match. "
                "Injured and suspended players cannot be named on a team sheet."
            ),
        },
        {
            "name": "Team sheet",
            "description": (
                "Each team names 11 starters and up to 12 substitutes. "
                "Up to 5 substitutions; a player taken off cannot come back on."
            ),
        },
        {
            "name": "Knockout",
            "description": "If the match is level, extra time is played, then penalties decide who advances.",
        },
    ],
}

GOLF_STROKE: Preset = {
    "label": "Golf (stroke play)",
    "icon": "golf-outline",
    "description": (
        "Each hole is scored in strokes. After 18 holes the lowest total wins. "
        "If two players finish on the same total, the last hole is compared, "
        "then the one before it, back to the first."
    ),
    "sport": "golf",
    "kind": "sport",
    "format": "league",
    "contest_type": "accumulation",
    "participant_type": "individual",
    "formats_allowed": ["league"],
    "score_types": [
        {
            "key": "stroke",
            "label": "Stroke",
            "value": 1,
            "affects_score": True,
            "description": "One stroke on a hole. The lowest total wins.",
        },
    ],
    "match_structure": [
        {"unit": "hole", "count": 18, "affects_total": True},
    ],
    "win_condition": "lowest_total",
    "draw_allowed": True,
    "draw_resolution": "sudden_death",
    "league_points": {"win": 0, "draw": 0, "loss": 0},
    "tiebreakers": ["countback"],
    "accumulation_ranking": "lowest_first",
    "locked": True,
    "rules": [
        {
            "name": "Stroke play",
            "description": "Add a stroke every time the ball is played. The lowest 18-hole total ranks first.",
        },
    ],
}

CUSTOM: Preset = {
    "label": "Custom",
    "icon": "construct-outline",
    "description": "You define how points are earned. Scoring stays editable.",
    "sport": "",
    "kind": "custom",
    "family": "custom",
    "family_label": "Custom",
    "variant": "blank",
    "variant_label": "Your rules",
    "format": "freeform",
    "contest_type": "accumulation",
    "participant_type": "team",
    "formats_allowed": [
        "league",
        "knockout",
        "league_knockout",
        "groups_knockout",
        "ladder",
    ],
    "score_types": [],
    "match_structure": [],
    "win_condition": "highest_total",
    "draw_allowed": True,
    "draw_resolution": "replay",
    "league_points": {"win": 0, "draw": 0, "loss": 0},
    "tiebreakers": ["points", "score_difference", "score_for"],
    "accumulation_ranking": "highest_first",
    "locked": False,
    "table_mode": POINTS_TABLE,
    "rules": [],
}

from .catalog import CATALOG
from .equestrian_presets import EQUESTRIAN_PRESETS
from .olympic_presets import GOVERNANCE, OLYMPIC_PRESETS
from .preset_groups import group_for, group_label
from .recipes import RECIPES, apply_recipe
from .rugby_presets import RUGBY_VARIANTS
from .soccer_presets import SOCCER_VARIANTS

PRESETS: dict[str, Preset] = {
    "soccer": SOCCER,
    "golf_stroke": GOLF_STROKE,
    **CATALOG,
    **SOCCER_VARIANTS,
    **RUGBY_VARIANTS,
    **OLYMPIC_PRESETS,
    **EQUESTRIAN_PRESETS,
    "custom": CUSTOM,
    **RECIPES,
}
for _key, (_body, _rulebook) in GOVERNANCE.items():
    if _key in PRESETS:
        PRESETS[_key] = {**PRESETS[_key], "governing_body": _body, "rulebook": _rulebook}

from .stat_types import STAT_SCORE_TYPES

for _key, _rows in STAT_SCORE_TYPES.items():
    if _key in PRESETS:
        _have = {item["key"] for item in PRESETS[_key].get("score_types") or []}
        _stats = {row["key"] for row in _rows}
        PRESETS[_key] = {
            **PRESETS[_key],
            "score_types": [
                # A preset that lists a player stat itself still records it as a stat.
                *(
                    {**item, "stat": True}
                    if item["key"] in _stats and not item.get("affects_score")
                    else item
                    for item in PRESETS[_key].get("score_types") or []
                ),
                *(row for row in _rows if row["key"] not in _have),
            ],
        }

# Old word-challenge key — same data as scrabble, not offered on create.
PRESETS["scrabble_words"] = {**PRESETS["scrabble"]}
HIDDEN_PRESETS = frozenset({"scrabble_words", "kpi"})

PRESET_CHOICES = [(key, value["label"]) for key, value in PRESETS.items()]


def scoring_is_locked(competition) -> bool:
    settings = competition.settings_json or {}
    preset_key = settings.get("preset") or ""
    # KPI boards stay editable so organisers can add custom measures any time.
    if preset_key in {"kpi", "workplace_kpi"}:
        return False
    if settings.get("lock_when_started"):
        status = getattr(competition, "status", None)
        return status not in {None, "", "draft"}
    if "scoring_locked" in settings:
        return bool(settings["scoring_locked"])
    if "locked" in settings:
        return bool(settings["locked"])
    preset = PRESETS.get(preset_key)
    if preset is None:
        return False
    return bool(preset.get("locked", preset.get("key") != "custom"))


GOVERNANCE_KEYS = ("governing_body", "rulebook", "local_body")


def governance(preset: Preset) -> dict:
    return {key: preset.get(key, "") for key in GOVERNANCE_KEYS}


DEFAULT_TEAM_SHEET = {
    "starters": None,
    "bench_max": None,
    "max_substitutions": None,
    "rolling_substitutions": False,
    "keeper": "",
    "lines": [],
    "formations": [],
}


def _team_sheet_settings(preset: Preset) -> dict:
    """Every team competition stores a team sheet. Individual sports leave it empty."""

    sheet = dict(preset.get("team_sheet") or {})
    if (preset.get("participant_type") or "team") != "team":
        return sheet
    return {**DEFAULT_TEAM_SHEET, **sheet}


def challenge_measures() -> list[dict]:
    """Clean & Proud rules as KPI-style measures, grouped by category."""

    from apps.cleanup.defaults import DEFAULT_TEMPLATE

    rows: list[dict] = []
    for cat in DEFAULT_TEMPLATE.get("categories") or []:
        cat_key = cat.get("key") or ""
        cat_name = cat.get("name") or cat_key
        rules = cat.get("rules") or []
        if rules:
            for rule in rules:
                bits = [cat_name, rule.get("metric") or ""]
                rows.append(
                    {
                        "key": f"{cat_key}-{rule.get('key') or rule.get('metric') or 'rule'}",
                        "label": rule.get("label") or rule.get("key") or cat_name,
                        "value": float(rule.get("points") or 0),
                        "affects_score": True,
                        "description": rule.get("description")
                        or cat.get("description")
                        or " · ".join(part for part in bits if part),
                        "category": cat_key,
                        "measure_group": cat_key,
                    }
                )
            continue
        rows.append(
            {
                "key": cat_key,
                "label": cat_name,
                "value": float(cat.get("weight") or 0),
                "affects_score": True,
                "description": cat.get("description") or "",
                "category": cat_key,
                "measure_group": cat_key,
            }
        )
    return rows


def cleanup_measure_groups() -> list[dict]:
    """Group labels for Clean & Proud (Area cleaned → Creativity)."""

    from apps.cleanup.defaults import DEFAULT_TEMPLATE

    return [
        {"key": cat["key"], "label": cat["name"]}
        for cat in DEFAULT_TEMPLATE.get("categories") or []
        if cat.get("key")
    ]


def workplace_measures() -> list[dict]:
    """Attendance → conduct criteria for KPI / Workplace KPI competitions.

    Competition scoring uses a standard ±1 point per unit and an Out of 10
    ceiling per measure. Deduction templates (unplanned absence, policy breach)
    seed as −1 with ``is_deduction`` so logging units subtracts from the table.
    """

    from apps.workplace.defaults import DEFAULT_TEMPLATE

    rows: list[dict] = []
    for cat in DEFAULT_TEMPLATE.get("categories") or []:
        cat_key = cat.get("key") or ""
        cat_name = cat.get("name") or cat_key
        for item in cat.get("criteria") or []:
            scoring = item.get("scoring_type") or "occurrence"
            unit = (item.get("unit") or "").strip()
            bits = [cat_name, scoring]
            if unit:
                bits.append(unit)
            if item.get("active") is False:
                bits.append("inactive")
            is_deduction = bool(item.get("deduction"))
            rows.append(
                {
                    "key": item["key"],
                    "label": item["name"],
                    # KPI boards score 1 per unit (or −1 for deductions) with Out of 10.
                    "value": -1 if is_deduction else 1,
                    "max_points_per_award": 10,
                    "is_deduction": is_deduction,
                    "affects_score": True,
                    "description": item.get("description") or " · ".join(bits),
                    "category": cat_key,
                    "scoring_type": scoring,
                    "unit": unit,
                    "active": bool(item.get("active", True)),
                }
            )
    return rows


def kpi_measure_groups() -> list[dict]:
    """Group labels for KPI boards (Attendance, Delivery, …)."""

    from apps.workplace.defaults import DEFAULT_TEMPLATE

    return [
        {"key": cat["key"], "label": cat["name"]}
        for cat in DEFAULT_TEMPLATE.get("categories") or []
        if cat.get("key")
    ]


def kids_measure_groups() -> list[dict]:
    """Group labels for Fair Measure Kids boards (Chores → Character)."""

    return [
        {"key": "chores", "label": "Chores"},
        {"key": "education", "label": "Education"},
        {"key": "sport", "label": "Extra-mural activities"},
        {"key": "character", "label": "Character"},
    ]


def preset_score_types(key: str, preset: Preset | None = None) -> list[dict]:
    """Score types shown in Setup / create — including seeded challenge measures."""

    if key == "clean_and_proud":
        return challenge_measures()
    if key in {"workplace_kpi", "kpi"}:
        return workplace_measures()
    source = preset if preset is not None else PRESETS.get(key) or {}
    return list(source.get("score_types") or [])


def public_preset(key: str, preset: Preset) -> dict:
    score_types = preset_score_types(key, preset)
    categories = _categories(score_types)
    contest = preset.get("contest_type", HEAD_TO_HEAD)
    table_mode = preset.get("table_mode") or (
        POINTS_TABLE if contest == "accumulation" else HEAD_TO_HEAD
    )
    return {
        "key": key,
        "label": preset["label"],
        "icon": preset.get("icon", "trophy-outline"),
        "description": preset.get("description", ""),
        "sport": preset.get("sport", ""),
        "kind": preset.get("kind", "sport"),
        "group": group_for(key) if preset.get("kind", "sport") == "sport" else "",
        "group_label": group_label(key) if preset.get("kind", "sport") == "sport" else "",
        "format": preset.get("format", "league"),
        "formats_allowed": list(preset.get("formats_allowed") or []),
        "contest_type": contest,
        "participant_type": preset.get("participant_type", "team"),
        "score_types": score_types,
        "match_structure": list(preset.get("match_structure") or []),
        "win_condition": preset.get("win_condition", "highest_total"),
        "draw_allowed": bool(preset.get("draw_allowed", True)),
        "draw_resolution": preset.get("draw_resolution", "replay"),
        "league_points": dict(preset.get("league_points") or {}),
        "tiebreakers": list(preset.get("tiebreakers") or []),
        "accumulation_ranking": preset.get("accumulation_ranking"),
        "locked": bool(preset.get("locked", key != "custom")),
        "lock_when_started": bool(preset.get("lock_when_started")),
        "table_mode": table_mode,
        "scoring_locked": bool(preset.get("locked", key != "custom")),
        "scoring_categories": [
            {
                "name": item["name"],
                "code": item["code"],
                "points": str(item["points"]),
                "affects_score": item.get("affects_score", True),
                "description": item.get("description", ""),
                "measure_group": item.get("measure_group") or "",
                **(
                    {"max_points_per_award": str(item["max_points_per_award"])}
                    if item.get("max_points_per_award") is not None
                    else {}
                ),
            }
            for item in categories
        ],
        "measure_groups": (
            kpi_measure_groups()
            if key in {"kpi", "workplace_kpi"}
            else cleanup_measure_groups()
            if key == "clean_and_proud"
            else kids_measure_groups()
            if key == "kids"
            else []
        ),
        "rules": list(preset.get("rules") or []),
        "result_type": preset.get("result_type"),
        "official_results": bool(preset.get("official_results")),
        "unit_count_options": dict(preset.get("unit_count_options") or {}),
        "team_sheet": _team_sheet_settings(preset),
        "discipline": dict(preset.get("discipline") or {}),
        "category": preset.get("category") or "",
        "family": preset.get("family") or "",
        "variant": preset.get("variant") or "",
        "family_label": preset.get("family_label") or "",
        "variant_label": preset.get("variant_label") or "",
        "search_aliases": list(preset.get("search_aliases") or []),
        "recipe": preset.get("recipe") or None,
        "table_bonus": dict(preset.get("table_bonus") or {}),
        "tile_set": preset.get("tile_set") or "",
        "scrabble_dictionary": preset.get("scrabble_dictionary") or "",
        "dictionaries": (
            [{"key": "csw", "label": "CSW (Collins)"}, {"key": "twl", "label": "TWL (NASPA)"}]
            if key == "scrabble"
            else []
        ),
        **governance(preset),
    }


def game_time_from_structure(structure: list[dict] | None) -> tuple[int | None, int]:
    """Regulation minutes from the first timed block, overtime from the timed blocks after it."""

    timed = [block for block in structure or [] if block.get("minutes")]
    if not timed:
        return None, 0
    first, *rest = timed
    regulation = int(first.get("count") or 1) * int(first["minutes"])
    overtime = sum(int(block.get("count") or 1) * int(block["minutes"]) for block in rest)
    return regulation, overtime


def default_game_time(settings: dict | None) -> tuple[int | None, int]:
    """The competition's time limit and overtime, falling back to its match structure."""

    settings = settings or {}
    derived_limit, derived_overtime = game_time_from_structure(settings.get("match_structure"))
    try:
        limit = int(settings.get("time_limit_minutes") or 0) or None
    except (TypeError, ValueError):
        limit = None
    raw_overtime = settings.get("overtime_minutes")
    try:
        overtime = derived_overtime if raw_overtime is None else max(int(raw_overtime), 0)
    except (TypeError, ValueError):
        overtime = derived_overtime
    return limit or derived_limit, overtime


def unit_count_choices(preset_key: str | None) -> list[int]:
    """Period counts a preset lets the owner pick when creating a competition."""

    options = (PRESETS.get(preset_key or "") or {}).get("unit_count_options") or {}
    return [int(value) for value in options.get("options") or []]


def with_unit_count(preset: dict, unit_count: int | None) -> dict:
    """The preset with its main period count set; the choice is locked afterwards."""

    options = preset.get("unit_count_options") or {}
    if not options:
        return preset
    count = int(unit_count or options.get("default") or 0)
    if not count:
        return preset
    structure = [
        {**block, "count": count}
        if block.get("unit") == options.get("unit") and not block.get("extra")
        else dict(block)
        for block in preset.get("match_structure") or []
    ]
    return {**preset, "match_structure": structure, "unit_count": count}


def apply_preset(competition, preset_key: str, *, unit_count: int | None = None) -> None:
    """Copy a preset's scoring, structure, and ranking onto a competition."""

    from .models import MatchUnit, PointsPolicy, Rule, ScoringCategory

    preset = PRESETS.get(preset_key)
    if preset is None:
        raise ValueError(f"Unknown preset '{preset_key}'.")
    preset = with_unit_count(preset, unit_count)
    score_types = preset_score_types(preset_key, preset)
    kids_existing = False
    if preset_key == "kids":
        from apps.kids.catalogue import band_measures

        stored = dict(competition.settings_json or {})
        stored_kids = dict(stored.get("kids") or {})
        kids_existing = stored.get("preset") == "kids" and competition.scoring_categories.exists()
        if kids_existing:
            # A catalogue update never overwrites a family's own measures.
            score_types = list(stored.get("score_types") or [])
        else:
            score_types = band_measures(stored_kids.get("band"))

    # Re-applying a preset updates categories it already added instead of
    # stacking a second copy of every score type.
    desired_codes = set()
    for index, item in enumerate([] if kids_existing else _categories(score_types)):
        desired_codes.add(item["code"])
        values = {
            "name": item["name"],
            "description": item.get("description", ""),
            "points": item["points"],
            "affects_score": item.get("affects_score", True),
            "display_order": index,
            "measure_group": item.get("measure_group") or "",
            "is_deduction": bool(item.get("is_deduction")),
        }
        if item.get("max_points_per_award") is not None:
            values["max_points_per_award"] = item["max_points_per_award"]
        current = competition.scoring_categories.filter(code=item["code"]).first()
        if current is None:
            ScoringCategory.objects.create(competition=competition, code=item["code"], **values)
        else:
            for field, value in values.items():
                # Keep organiser edits to group when re-applying a preset later.
                if field == "measure_group" and current.measure_group and not value:
                    continue
                # Keep organiser edits to points / Out of / deduction on editable KPI boards.
                if (
                    preset_key in {"kpi", "workplace_kpi"}
                    and field in {"points", "max_points_per_award", "is_deduction"}
                    and current.pk
                ):
                    continue
                setattr(current, field, value)
            current.save()
    # Locked presets (e.g. Scrabble moving from match to word challenge) drop
    # score types that are no longer part of the preset.
    if desired_codes and bool(preset.get("locked", preset_key != "custom")):
        competition.scoring_categories.exclude(code__in=desired_codes).delete()

    PointsPolicy.objects.update_or_create(
        competition=competition, defaults=_policy(preset)
    )

    competition.match_units.all().delete()
    MatchUnit.objects.bulk_create(
        [
            MatchUnit(
                competition=competition,
                display_order=index,
                unit=block.get("unit") or "unit",
                count=int(block.get("count") or block.get("best_of") or 1),
                minutes=block.get("minutes"),
                best_of=block.get("best_of"),
                first_to=block.get("first_to"),
                win_by=block.get("win_by"),
                tiebreak_at=block.get("tiebreak_at"),
                affects_total=bool(block.get("affects_total", True)),
                resolves_draw=bool(block.get("resolves_draw", False)),
            )
            for index, block in enumerate(preset.get("match_structure") or [])
        ]
    )

    contest = preset.get("contest_type", HEAD_TO_HEAD)
    table_mode = preset.get("table_mode") or (
        POINTS_TABLE if contest == "accumulation" else HEAD_TO_HEAD
    )
    locked = bool(preset.get("locked", preset_key != "custom"))
    settings = dict(competition.settings_json or {})
    kept_dictionary = str(settings.get("scrabble_dictionary") or "").strip().lower()
    settings.update(
        {
            "preset": preset_key,
            "table_mode": table_mode,
            "scoring_basis": "criteria" if table_mode == POINTS_TABLE else "results",
            "scoring_locked": locked,
            "locked": locked,
            "icon": preset.get("icon", ""),
            "description": preset.get("description", ""),
            "contest_type": contest,
            "participant_type": preset.get("participant_type", "team"),
            "formats_allowed": list(preset.get("formats_allowed") or []),
            "match_structure": list(preset.get("match_structure") or []),
            "win_condition": preset.get("win_condition", "highest_total"),
            "draw_allowed": bool(preset.get("draw_allowed", True)),
            "draw_resolution": preset.get("draw_resolution", "replay"),
            "league_points": dict(preset.get("league_points") or {}),
            "tiebreakers": list(preset.get("tiebreakers") or []),
            "accumulation_ranking": preset.get("accumulation_ranking"),
            "score_types": score_types,
            "participant_types": list(preset.get("participant_types") or []),
            "bonuses": list(preset.get("bonuses") or []),
            "rate_basis": preset.get("rate_basis") or {},
            "countback_windows": list(preset.get("countback_windows") or []),
            "placing_points": list(preset.get("placing_points") or []),
            "handicap": bool(preset.get("handicap")),
            "performance": preset.get("performance"),
            "lock_when_started": bool(preset.get("lock_when_started")),
            "target": preset.get("target"),
            "result_type": preset.get("result_type"),
            "result_config": dict(preset.get("result_config") or {}),
            "statuses": list(preset.get("statuses") or []),
            "official_results": bool(preset.get("official_results")),
            "dead_heat_points": preset.get("dead_heat_points") or "full",
            "head_start": dict(preset.get("head_start") or {}),
            "match_awards": list(preset.get("match_awards") or []),
            "player_stats": list(preset.get("player_stats") or []),
            "roster_numbers": list(preset.get("roster_numbers") or []),
            "team_sheet": _team_sheet_settings(preset),
            "discipline": dict(preset.get("discipline") or {}),
            "unit_count": preset.get("unit_count"),
            "category": preset.get("category") or "",
            "family": preset.get("family") or "",
            "variant": preset.get("variant") or "",
            "table_bonus": dict(preset.get("table_bonus") or {}),
            "tile_set": preset.get("tile_set") or "",
            "scrabble_dictionary": kept_dictionary
            or str(preset.get("scrabble_dictionary") or "").strip().lower()
            or "",
            **governance(preset),
            "category_better": {
                item["key"]: item["better"]
                for item in score_types
                if item.get("better")
            },
        }
    )
    regulation, overtime = game_time_from_structure(preset.get("match_structure"))
    if regulation and not settings.get("time_limit_minutes"):
        settings["time_limit_minutes"] = regulation
        settings.setdefault("overtime_minutes", overtime)
    group_presets = {"kpi", "workplace_kpi", "clean_and_proud", "kids"}
    if preset_key in group_presets:
        groups = (
            kpi_measure_groups()
            if preset_key in {"kpi", "workplace_kpi"}
            else cleanup_measure_groups()
            if preset_key == "clean_and_proud"
            else kids_measure_groups()
        )
        settings.setdefault("measure_groups_enabled", True)
        settings.setdefault("measure_groups", groups)

    if preset_key == "kids":
        settings["score_all_on_criterion"] = False
        settings["show_on_discover"] = False
        kids_groups = settings.get("measure_groups") or kids_measure_groups()
        settings["kids"] = {
            **{
                "deductions_enabled": False,
                "sibling_compare": False,
                "show_on_discover": False,
                "improvement_bonus": 10,
                "categories": (
                    [
                        {"key": row["key"], "label": row["label"]}
                        for row in kids_groups
                        if isinstance(row, dict) and row.get("key")
                    ]
                    or [
                        {"key": "chores", "label": "Chores"},
                        {"key": "education", "label": "Education"},
                        {"key": "sport", "label": "Extra-mural activities"},
                        {"key": "character", "label": "Character"},
                    ]
                ),
            },
            **dict(settings.get("kids") or {}),
        }
        from apps.kids.catalogue import BANDS, PRESET_VERSION, band_key

        kids = settings["kids"]
        if not kids_existing:
            kids["band_chosen"] = kids.get("band") in BANDS
            kids["band"] = band_key(kids.get("band"))
            kids["preset_version"] = PRESET_VERSION
        kids["deductions_enabled"] = False
        kids["sibling_compare"] = False
        kids["show_on_discover"] = False
        # Family boards are always private and stay off scouting.
        competition.open_to_scouts = False
        competition.is_private = True
        competition.show_on_landing = False
    competition.settings_json = settings
    update_fields = ["settings_json", "updated_at"]
    # League-only presets (e.g. Scrabble word challenge) cannot keep a cup format.
    allowed_formats = list(preset.get("formats_allowed") or [])
    if allowed_formats == ["league"] and competition.format != "league":
        competition.format = "league"
        update_fields.append("format")
    if preset_key == "kids":
        update_fields.extend(["open_to_scouts", "is_private", "show_on_landing"])
    competition.save(update_fields=update_fields)
    if preset_key == "kids":
        from apps.kids.services import bootstrap_kids

        bootstrap_kids(competition)
    if preset_key == "clean_and_proud":
        from apps.cleanup.services import bootstrap_challenge

        bootstrap_challenge(competition)
    if preset_key == "workplace_kpi":
        from apps.workplace.services import bootstrap_challenge as bootstrap_workplace

        bootstrap_workplace(competition)
    if preset.get("recipe"):
        apply_recipe(competition, preset["recipe"])

    existing_rules = set(competition.rules.values_list("name", flat=True))
    Rule.objects.bulk_create(
        [
            Rule(
                competition=competition,
                name=item["name"],
                description=item["description"],
                display_order=index,
            )
            for index, item in enumerate(preset.get("rules") or [])
            if item["name"] not in existing_rules
        ]
    )
