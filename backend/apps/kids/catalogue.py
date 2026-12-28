"""Versioned Fair Measure Kids catalogue: effort tiers, age bands, templates, rewards.

Pure data with no model imports, so the competition preset catalogue can use it.
"""

from __future__ import annotations

from datetime import date, timedelta

PRESET_VERSION = 2
DEFAULT_BAND = "explorer"
# Every measure starts at one point until a parent edits its score.
DEFAULT_POINTS = 1

# Effort tiers describe the kind of habit. Scores are set separately.
EFFORT_TIERS = {
    "quick": {"label": "Quick", "min": 1, "max": 2, "effort": "Under 5 minutes"},
    "small": {"label": "Small", "min": 3, "max": 5, "effort": "5 to 15 minutes"},
    "medium": {"label": "Medium", "min": 6, "max": 8, "effort": "15 to 30 minutes"},
    "big": {"label": "Big", "min": 9, "max": 15, "effort": "30 minutes or more, or once a week"},
    "outcome": {"label": "Outcome", "min": 10, "max": 15, "effort": "A test, project or report"},
}

# How often a child realistically earns each kind of measure in a week.
WEEKLY_OCCURRENCES = {
    "daily": 5,
    "school_days": 4,
    "weekends": 2,
    "term_time": 1,
    "weekly": 1,
    "each": 2,
    "once": 0,
}

def expected_weekly(points, frequency: str, max_per_day: int = 1) -> float:
    times = WEEKLY_OCCURRENCES.get(frequency, 0)
    if frequency in ("daily", "school_days", "weekends"):
        times *= max(1, int(max_per_day or 1))
    return float(points or 0) * times


GOAL_SHARE = 0.6
LEVEL_WEEKS = (
    ("seedling", "Seedling", 0),
    ("protea", "Protea", 4),
    ("springbok", "Springbok", 12),
    ("baobab", "Baobab", 24),
    ("big-five", "Big Five", 40),
)

_CATEGORY_LABELS = {
    "chores": "Chores",
    "education": "Education",
    "sport": "Extra-mural activities",
    "character": "Character",
}
_FREQUENCY_LABELS = {
    "daily": "daily",
    "school_days": "school days",
    "weekends": "weekends",
    "term_time": "term time",
    "weekly": "weekly",
    "each": "each time",
    "once": "once",
}


def tier_for(points) -> str:
    value = float(points or 0)
    if value <= 2:
        return "quick"
    if value <= 5:
        return "small"
    if value <= 8:
        return "medium"
    return "big"


def _m(
    key: str,
    label: str,
    value: int,
    category: str,
    frequency: str,
    definition: str,
    *,
    child_label: str = "",
    icon: str = "",
    tier: str = "",
    max_per_day: int = 1,
    evidence: str = "none",
    exclusive_group: str = "",
) -> dict:
    return {
        "key": key,
        "label": label,
        "value": DEFAULT_POINTS,
        "affects_score": True,
        "description": f"{_CATEGORY_LABELS[category]} · {_FREQUENCY_LABELS['daily']}",
        "category": category,
        "frequency": "daily",
        # Goals stay calibrated to how often the habit is realistically expected.
        "expected_per_week": expected_weekly(1, frequency, max_per_day),
        "definition": definition,
        "child_label": child_label or label,
        "icon": icon,
        "effort_tier": tier or tier_for(value),
        "max_per_day": 1,
        "evidence": evidence,
        "exclusive_group": exclusive_group,
        "preset_version": PRESET_VERSION,
    }


WITNESSED = "parent_witnessed"

SPROUT = [
    _m("dressed-self", "Dressed myself", 2, "chores", "daily",
       "Dressed myself = clothes and shoes on without help.", icon="shirt-outline"),
    _m("brush-teeth", "Brush teeth", 1, "chores", "daily",
       "Brush teeth = two minutes of brushing, morning and night.",
       icon="sparkles-outline", max_per_day=2),
    _m("school-bag", "School bag ready", 1, "chores", "school_days",
       "School bag ready = lunchbox, bottle and jersey packed.", icon="bag-handle-outline"),
    _m("reading-together", "Reading 10 minutes together", 3, "education", "daily",
       "Reading together = ten minutes with a book and a grown-up.",
       child_label="Read together", icon="book-outline"),
    _m("sprout-homework", "Homework done", 3, "education", "school_days",
       "Homework done = today's worksheet is finished and in your bag.",
       icon="pencil-outline"),
    _m("outside-play", "Outside play", 2, "sport", "daily",
       "Outside play = running, jumping or playing outside.", icon="sunny-outline"),
    _m("helped-unprompted", "Helped someone unprompted", 3, "character", "each",
       "Helped someone = you helped without anyone asking.",
       child_label="Helped someone", icon="heart-outline", evidence=WITNESSED),
]

EXPLORER = [
    _m("make-bed", "Make your bed", 2, "chores", "daily",
       "Make your bed = blanket straight and pillow at the top.",
       child_label="Make bed", icon="bed-outline"),
    _m("wash-dishes", "Wash the dishes", 3, "chores", "each",
       "Wash the dishes = every plate washed and on the rack.",
       child_label="Wash dishes", icon="water-outline"),
    _m("clean-room", "Clean your room", 10, "chores", "weekly",
       "Clean your room = floor clear, clothes away and desk tidy.",
       child_label="Clean room", icon="home-outline"),
    _m("homework-done", "Homework done", 5, "education", "school_days",
       "Homework done = every task in your diary is finished and in your bag.",
       icon="pencil-outline"),
    _m("reading-20", "Reading for 20 minutes", 4, "education", "daily",
       "Reading = 20 minutes with a book, no screens.",
       child_label="Read 20 minutes", icon="book-outline"),
    _m("practice", "Practice", 4, "sport", "school_days",
       "Practice = you trained for your sport or extramural.", icon="football-outline"),
    _m("kind-sibling", "Kind to a sibling", 4, "character", "each",
       "Kind to a sibling = you shared, helped or said sorry.",
       child_label="Be kind", icon="heart-outline", evidence=WITNESSED),
]

TRAILBLAZER = [
    _m("kitchen-duty", "Kitchen duty", 5, "chores", "each",
       "Kitchen duty = dishes done, counters wiped and bin checked.",
       icon="restaurant-outline"),
    _m("laundry", "Laundry", 4, "chores", "weekly",
       "Laundry = your washing sorted, hung out and folded.", icon="shirt-outline"),
    _m("study-30", "Study for 30 minutes", 6, "education", "school_days",
       "Study = 30 focused minutes on schoolwork, phone away.",
       child_label="Study 30 minutes", icon="book-outline"),
    _m("exam-prep", "Exam prep", 6, "education", "term_time",
       "Exam prep = a revision session for an upcoming test.", icon="school-outline"),
    _m("exercise", "Exercise", 5, "sport", "school_days",
       "Exercise = at least 20 minutes of moving your body.", icon="bicycle-outline"),
    _m("screen-limit", "Stayed inside today's screen limit", 5, "character", "daily",
       "Screen limit = devices off when your time is up.",
       child_label="Screen limit kept", icon="phone-portrait-outline"),
    _m("saved-money", "Saved some money", 6, "character", "weekly",
       "Saved money = some of this week's money went into savings.",
       child_label="Saved money", icon="wallet-outline"),
]

SENIOR = [
    _m("own-laundry", "Do own laundry", 6, "chores", "weekly",
       "Own laundry = washed, dried, folded and packed away yourself.",
       child_label="Own laundry", icon="shirt-outline"),
    _m("cook-meal", "Cook one meal", 8, "chores", "weekly",
       "Cook one meal = you planned and cooked a meal for the family.",
       child_label="Cook a meal", icon="restaurant-outline"),
    _m("volunteer-commitment", "Volunteer or part-time commitment", 10, "character", "weekly",
       "Commitment = you showed up for your volunteering or part-time shift.",
       child_label="Kept commitment", icon="people-outline"),
    _m("senior-study", "Study for 30 minutes", 6, "education", "school_days",
       "Study = 30 focused minutes on schoolwork, phone away.",
       child_label="Study 30 minutes", icon="book-outline"),
    _m("senior-exam-prep", "Exam prep", 6, "education", "term_time",
       "Exam prep = a revision session for an upcoming test or exam.",
       icon="school-outline"),
    _m("senior-exercise", "Exercise", 5, "sport", "school_days",
       "Exercise = at least 20 minutes of moving your body.", icon="bicycle-outline"),
    _m("senior-savings", "Saved some money", 6, "character", "weekly",
       "Saved money = some of this week's money went into savings.",
       child_label="Saved money", icon="wallet-outline"),
]

BANDS = {
    "sprout": {"label": "Sprout", "min_age": 4, "max_age": 6, "measures": SPROUT},
    "explorer": {"label": "Explorer", "min_age": 7, "max_age": 10, "measures": EXPLORER},
    "trailblazer": {"label": "Trailblazer", "min_age": 11, "max_age": 13, "measures": TRAILBLAZER},
    "senior": {"label": "Senior", "min_age": 14, "max_age": 17, "measures": SENIOR},
}

TEST_PASSED = _m("test-passed", "Test passed", 10, "education", "each",
                 "Test passed = you passed a class test.", icon="ribbon-outline",
                 tier="outcome", exclusive_group="exam")

OPTIONAL_MEASURES = [
    _m("budget-kept", "Taxi fare / shopping budget kept to", 5, "character", "weekly",
       "Budget kept = you stayed inside the money you were given.",
       child_label="Budget kept", icon="bus-outline"),
    _m("load-shedding", "Load-shedding plan followed", 4, "chores", "each",
       "Load-shedding plan = devices charged and homework done before the power goes.",
       child_label="Load-shedding plan", icon="flash-outline"),
    _m("spaza-errand", "Spaza errand", 5, "chores", "each",
       "Spaza errand = bought what was asked and brought the change.", icon="basket-outline"),
    TEST_PASSED,
    _m("school-project", "School project handed in", 15, "education", "each",
       "School project = finished and handed in on time.",
       child_label="School project", icon="easel-outline", tier="outcome"),
    _m("personal-best", "Personal best", 12, "sport", "each",
       "Personal best = you beat your own best.", icon="trophy-outline",
       tier="outcome", evidence=WITNESSED),
    _m("kindness", "Kindness", 5, "character", "each",
       "Kindness = you did something good for someone else.",
       icon="heart-outline", evidence=WITNESSED),
    _m("respect", "Respect", 5, "character", "each",
       "Respect = you listened and spoke politely.", icon="hand-left-outline",
       evidence=WITNESSED),
    _m("honesty", "Honesty", 5, "character", "each",
       "Honesty = you told the truth, even when it was hard.",
       icon="shield-checkmark-outline", evidence=WITNESSED),
    _m("ubuntu-moment", "Ubuntu moment", 8, "character", "each",
       "Ubuntu moment = you helped someone without being asked.",
       icon="people-outline", evidence=WITNESSED),
]

TEMPLATES = {
    "weekday": {
        "label": "Weekday routine",
        "measures": [
            _m("tpl-uniform", "Uniform laid out", 2, "chores", "school_days",
               "Uniform laid out = tomorrow's uniform is ready tonight.",
               icon="shirt-outline"),
            _m("tpl-lunchbox", "Lunchbox emptied", 1, "chores", "school_days",
               "Lunchbox emptied = lunchbox rinsed and on the counter.",
               icon="fast-food-outline"),
            _m("tpl-diary", "Diary checked", 2, "education", "school_days",
               "Diary checked = you and a grown-up looked at tomorrow's homework.",
               icon="calendar-outline"),
        ],
    },
    "weekend": {
        "label": "Weekend",
        "measures": [
            _m("tpl-yard", "Tidy the yard", 5, "chores", "weekends",
               "Tidy the yard = litter picked up and outside things packed away.",
               child_label="Tidy yard", icon="leaf-outline"),
            _m("tpl-kasi-game", "Play outside with friends", 3, "sport", "weekends",
               "Play outside = a game outside with friends or family.",
               child_label="Play outside", icon="football-outline"),
            _m("tpl-gogo", "Call or visit family", 3, "character", "weekends",
               "Family time = you called or visited a grandparent or relative.",
               child_label="Family time", icon="call-outline"),
        ],
    },
    "exam-week": {
        "label": "Exam week",
        "measures": [
            _m("tpl-revision", "Revision session", 6, "education", "term_time",
               "Revision session = 30 minutes revising one subject.",
               icon="book-outline"),
            _m("tpl-past-paper", "Past paper done", 8, "education", "each",
               "Past paper done = one past paper written and marked.",
               icon="document-text-outline"),
            TEST_PASSED,
        ],
    },
}

# Prices for a 67-point week; each band scales them to its expected weekly income.
REWARD_BASE_INCOME = 67
REWARD_IDEAS = [
    {"name": "Pocket money", "cost": 20, "kind": "rand", "max_per_week": 1},
    {"name": "Screen time", "cost": 25, "kind": "screen_time", "max_per_week": 3},
    {"name": "Supper choice", "cost": 15, "kind": "supper", "max_per_week": 1},
    {"name": "Outing", "cost": 90, "kind": "outing", "max_per_week": 1},
    {"name": "R50 cash", "cost": 100, "kind": "rand", "max_per_week": 1},
    {"name": "New book", "cost": 60, "kind": "other", "max_per_week": 1},
]

# Legacy catalogue entries that get v2 metadata on existing boards.
LEGACY_WITNESSED = ("kindness", "respect", "honesty", "ubuntu-moment", "personal-best")
LEGACY_EXAM = ("test-passed",)


def band_for_age(age: int | None) -> str | None:
    if age is None:
        return None
    if age <= 6:
        return "sprout"
    if age <= 10:
        return "explorer"
    if age <= 13:
        return "trailblazer"
    return "senior"


def band_key(value) -> str:
    key = str(value or "").strip().lower()
    return key if key in BANDS else DEFAULT_BAND


def band_measures(value) -> list[dict]:
    return [dict(row) for row in BANDS[band_key(value)]["measures"]]


def all_catalogue_measures() -> list[dict]:
    rows: dict[str, dict] = {}
    for band in BANDS.values():
        for row in band["measures"]:
            rows[row["key"]] = row
    for row in OPTIONAL_MEASURES:
        rows[row["key"]] = row
    for template in TEMPLATES.values():
        for row in template["measures"]:
            rows[row["key"]] = row
    return list(rows.values())


def catalogue_entry(code: str) -> dict | None:
    for row in all_catalogue_measures():
        if row["key"] == code:
            return row
    return None


def band_income(value) -> float:
    return sum(
        float(row["value"]) * row["expected_per_week"]
        for row in BANDS[band_key(value)]["measures"]
    )


def reward_ideas(value) -> list[dict]:
    scale = band_income(value) / REWARD_BASE_INCOME
    ideas = []
    for row in REWARD_IDEAS:
        ideas.append({**row, "cost": max(1, round(row["cost"] * scale))})
    return ideas


def validate_catalogue() -> list[str]:
    """Every catalogue measure starts at one point, and every band is sized right."""

    problems: list[str] = []
    for row in all_catalogue_measures():
        if row["effort_tier"] not in EFFORT_TIERS:
            problems.append(f"{row['key']}: unknown effort tier {row['effort_tier']}")
        if row["value"] != DEFAULT_POINTS:
            problems.append(f"{row['key']}: starts at {row['value']} points")
        if len(row["child_label"].split()) > 3:
            problems.append(f"{row['key']}: child label is longer than three words")
        if not row["definition"]:
            problems.append(f"{row['key']}: missing definition")
    for key, band in BANDS.items():
        measures = band["measures"]
        if not 7 <= len(measures) <= 9:
            problems.append(f"{key}: {len(measures)} measures")
        if any(row["frequency"] != "daily" or row["max_per_day"] != 1 for row in measures):
            problems.append(f"{key}: home measures must be once a day")
    return problems


# --- South African school calendar ---------------------------------------------

# Department of Basic Education public school terms (approximate where unpublished).
SA_TERMS = {
    2025: [((1, 15), (3, 28)), ((4, 8), (6, 27)), ((7, 22), (10, 3)), ((10, 13), (12, 12))],
    2026: [((1, 14), (3, 27)), ((4, 8), (6, 26)), ((7, 21), (9, 23)), ((10, 6), (12, 9))],
    2027: [((1, 13), (3, 19)), ((4, 6), (6, 25)), ((7, 20), (9, 22)), ((10, 5), (12, 8))],
}
_TYPICAL_TERMS = [((1, 14), (3, 27)), ((4, 7), (6, 26)), ((7, 21), (9, 25)), ((10, 6), (12, 10))]

_FIXED_HOLIDAYS = ((1, 1), (3, 21), (4, 27), (5, 1), (6, 16), (8, 9), (9, 24), (12, 16), (12, 25), (12, 26))


def _easter(year: int) -> date:
    a, b, c = year % 19, year // 100, year % 100
    d, e = divmod(b, 4)
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    month, day = divmod(h + l - 7 * m + 114, 31)
    return date(year, month, day + 1)


def is_public_holiday(day: date) -> bool:
    if (day.month, day.day) in _FIXED_HOLIDAYS:
        return True
    previous = day - timedelta(days=1)
    if day.weekday() == 0 and (previous.month, previous.day) in _FIXED_HOLIDAYS:
        return True
    easter = _easter(day.year)
    return day in (easter - timedelta(days=2), easter + timedelta(days=1))


def school_terms(year: int) -> list[tuple[date, date]]:
    return [
        (date(year, *start), date(year, *end))
        for start, end in SA_TERMS.get(year, _TYPICAL_TERMS)
    ]


def in_term(day: date) -> bool:
    return any(start <= day <= end for start, end in school_terms(day.year))


def is_school_day(day: date) -> bool:
    return day.weekday() < 5 and in_term(day) and not is_public_holiday(day)


def current_term(day: date) -> tuple[int, date, date]:
    """The term running on ``day``, or the one that most recently ended."""

    terms = school_terms(day.year)
    found = None
    for index, (start, end) in enumerate(terms, start=1):
        if start <= day:
            found = (index, start, end)
    if found is None:
        start, end = school_terms(day.year - 1)[-1]
        return 4, start, end
    return found


TERM_END_MONTHS = {3: 1, 6: 2, 9: 3, 12: 4}


def term_end_prompt(day: date) -> int | None:
    return TERM_END_MONTHS.get(day.month)


def frequency_active(frequency: str, day: date) -> bool:
    if frequency == "school_days":
        return is_school_day(day)
    if frequency == "weekends":
        return day.weekday() >= 5
    if frequency == "term_time":
        return in_term(day)
    return True
