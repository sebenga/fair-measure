"""School development track catalogue, banded by South African school phase.

Every item is something the child controls, costs nothing to achieve and has a
zero-rand alternative. Being selected for a team or a role is never scored.
"""

from __future__ import annotations

import re

from .catalogue import DEFAULT_POINTS, EFFORT_TIERS, PRESET_VERSION, tier_for

PHASES = {
    "foundation": {"label": "Foundation Phase", "min_grade": 0, "max_grade": 3},
    "intermediate": {"label": "Intermediate Phase", "min_grade": 4, "max_grade": 6},
    "senior": {"label": "Senior Phase", "min_grade": 7, "max_grade": 9},
    "fet": {"label": "FET Phase", "min_grade": 10, "max_grade": 12},
}
DEFAULT_PHASE = "intermediate"

SPOKES = (
    ("learning", "Learning", "Academic effort and habits"),
    ("attendance", "Attendance & readiness", "Punctuality, kit, books and diary"),
    ("extra_mural", "Extra-mural & physical", "Sport, arts, culture, clubs and PE"),
    ("leadership", "Leadership & service", "Responsibility, service and mentoring"),
    ("social", "Social & emotional", "Friendship, resilience and self-advocacy"),
    ("life_skills", "Life skills & future", "Money, time, digital safety and choices"),
)
SPOKE_LABELS = {key: label for key, label, _ in SPOKES}
HOME_TO_SPOKE = {
    "chores": "leadership",
    "education": "learning",
    "sport": "extra_mural",
    "character": "social",
}
SPOKE_TO_HOME = {
    "learning": "education",
    "attendance": "education",
    "extra_mural": "sport",
    "leadership": "character",
    "social": "character",
    "life_skills": "character",
}
SPOKE_ICONS = {
    "learning": "book-outline",
    "attendance": "time-outline",
    "extra_mural": "football-outline",
    "leadership": "people-outline",
    "social": "heart-outline",
    "life_skills": "compass-outline",
}

MIN_SPOKE_SHARE = 0.10
MAX_SPOKE_SHARE = 0.35
MIN_EFFORT_SHARE = 0.60
EXTRA_MURAL_WEEKLY_CAP = 15

SCHOOL_TIERS = {
    "quick": "In class on time, diary signed, answered a question",
    "small": "Homework handed in, read 10 minutes, PE lesson",
    "medium": "Study session of 30 to 45 minutes, club session, past paper",
    "big": "Full-attendance week, class rep duty, exam prep week",
    "outcome": "Test, exam, project or olympiad placing",
}

GROWTH_SUGGESTIONS = {
    "learning": "Try one short study session a week and ask a teacher for help early.",
    "attendance": "Pack the school bag the night before and check the diary together.",
    "extra_mural": "Pick one free activity at break or after school and show up regularly.",
    "leadership": "Take on one small class job or help a younger learner.",
    "social": "Join one group task this week and talk to an adult when something feels hard.",
    "life_skills": "Plan next week's time together and talk about one interest for the future.",
}


def grade_number(grade) -> int | None:
    text = str(grade if grade is not None else "").strip().lower()
    match = re.fullmatch(r"(?:grade\s*|gr\.?\s*)?(r|\d{1,2})", text)
    if not match:
        return None
    value = 0 if match.group(1) == "r" else int(match.group(1))
    return value if value <= 12 else None


def phase_for_grade(grade) -> str | None:
    value = grade_number(grade)
    if value is None:
        return None
    for key, row in PHASES.items():
        if row["min_grade"] <= value <= row["max_grade"]:
            return key
    return None


def phase_for_child(grade, age=None) -> str:
    phase = phase_for_grade(grade)
    if phase:
        return phase
    if age is None:
        return DEFAULT_PHASE
    return phase_for_grade(max(0, min(12, int(age) - 6))) or DEFAULT_PHASE


def _s(
    key: str,
    label: str,
    value: int,
    spoke: str,
    frequency: str,
    per_week: float,
    definition: str,
    alternative: str,
    *,
    child_label: str = "",
    evidence: str = "witness",
    week: int | None = None,
    month: int | None = None,
    tier: str = "",
    window: bool = False,
    holiday: bool = False,
    group: str = "",
) -> dict:
    return {
        "key": key,
        "label": label,
        "value": DEFAULT_POINTS,
        "affects_score": True,
        "description": f"{SPOKE_LABELS[spoke]} · school",
        "category": SPOKE_TO_HOME[spoke],
        "track": "school",
        "school_spoke": spoke,
        "frequency": frequency,
        "expected_per_week": per_week,
        "definition": definition,
        "no_cost_alternative": alternative,
        "child_label": child_label or " ".join(label.split()[:3]),
        "icon": SPOKE_ICONS[spoke],
        "effort_tier": tier or tier_for(value),
        "max_per_day": 1,
        "max_per_week": week,
        "max_per_month": month,
        "evidence": evidence,
        "exclusive_group": group,
        "assessment_window": window,
        "holiday_only": holiday,
        "preset_version": PRESET_VERSION,
    }


# --- Extra-mural pool -------------------------------------------------------------

def _extra_mural(phase: str) -> list[dict]:
    young = phase == "foundation"
    rows = [
        _s("practice", "Attended a practice or club session", 4, "extra_mural", "each", 2,
           "Showed up and took part in a practice or club session.",
           "Kicked a ball or played a game with friends at break",
           child_label="Practice attended", week=3),
        _s("match", "Matched or performed (school colours)", 6, "extra_mural", "each", 0.5,
           "Took part in a match, concert or performance.",
           "Played in a class game or performed in assembly",
           child_label="Match or show", week=1),
        _s("pe", "PE lesson, full participation", 3, "extra_mural", "school_days", 1,
           "Joined in for the whole PE lesson.",
           "Joined the PE lesson in whatever clothes were allowed",
           child_label="PE lesson"),
        _s("break", "Active game at break", 2, "extra_mural", "school_days", 2,
           "Played an active game during break.",
           "A running, skipping or chasing game with no equipment",
           child_label="Break-time game", evidence="none"),
        _s("new-skill", "A new skill tried at a club or society", 5, "extra_mural", "each", 0.25,
           "Tried a skill for the first time at a club or society.",
           "Tried a new skill in class or at break",
           child_label="New skill tried", month=1),
        _s("personal-best", "Personal best beaten", 8, "extra_mural", "each", 0.25,
           "Beat your own previous best.",
           "Beat your own best in a class activity",
           child_label="Personal best", month=1),
        _s("captain", "Team captain / convenor duty done", 6, "extra_mural", "weekly", 1,
           "Carried out the duty given for this week.",
           "Led a warm-up or organised a break-time game",
           child_label="Captain duty", week=1),
        _s("official", "Club official role (secretary, equipment)", 5, "extra_mural", "weekly", 1,
           "Did the club job for this week.",
           "Helped set up or pack away for a class activity",
           child_label="Club job done", week=1),
        _s("new-activity", "Registered and attended a new activity once", 5, "extra_mural", "each",
           0.25, "Joined a new activity and went to a session.",
           "Sang in a group or joined a free lunchtime club",
           child_label="Tried new activity", month=1),
    ]
    if young:
        rows[1]["label"] = "Took part in a match or performance"
        rows[6]["label"] = "Group leader duty done"
        rows[6]["child_label"] = "Group leader duty"
    return rows


DEFAULT_EXTRA_MURAL = ("practice", "pe", "break")


# --- Core spokes per phase --------------------------------------------------------

def _learning(phase: str) -> list[dict]:
    study = {
        "foundation": ("Read for 10 minutes", 3, "Read 10 minutes"),
        "intermediate": ("Study session", 5, "Study session"),
        "senior": ("Study session of 30 minutes", 6, "Study session"),
        "fet": ("Study session of 45 minutes", 6, "Study session"),
    }[phase]
    prep = {
        "foundation": ("Practised for a class check", 4),
        "intermediate": ("Revision for a test", 6),
        "senior": ("Past paper done", 7),
        "fet": ("Past paper done", 8),
    }[phase]
    return [
        _s("homework", "Homework handed in", 3, "learning", "school_days", 2,
           "Handed homework in on the day it was due.",
           "Handed in work written on paper from class",
           child_label="Homework handed in", week=3),
        _s("study", study[0], study[1], "learning", "each", 1 if study[1] > 3 else 2,
           "Focused study or reading time.",
           "Read a library book or revised from class notes",
           child_label=study[2], evidence="none", week=2),
        _s("asked-help", "Asked for help", 2, "learning", "each", 1,
           "Asked a teacher or classmate when stuck.",
           "Asked a question in class", week=2),
        _s("corrected", "Corrected a mistake", 3, "learning", "each", 1,
           "Fixed a mistake after feedback.",
           "Redid a question from class notes", child_label="Fixed a mistake", week=2),
        _s("past-paper", prep[0], prep[1], "learning", "each", 0.25,
           "Practised for an upcoming assessment.",
           "Practised with questions from the class textbook",
           child_label="Test practice", week=2, window=True),
        _s("test-passed", "Test passed", 10, "learning", "each", 0.25,
           "Passed a class test.",
           "Any class test written at school",
           tier="outcome", week=1, window=True, group="exam"),
    ]


def _attendance(phase: str) -> list[dict]:
    return [
        _s("on-time", "Arrived on time", 1, "attendance", "school_days", 4,
           "In class when the lesson started.",
           "Walking to school and arriving on time", child_label="On time"),
        _s("bag", "Bag packed", 1, "attendance", "school_days", 3,
           "Books and work for the day are ready.",
           "Books carried in any bag or folder", evidence="none"),
        _s("diary", "Diary signed", 2, "attendance", "each", 2,
           "Diary or homework book signed.",
           "A signed note in an exercise book", week=3),
        _s("full-week", "Full-attendance week", 9, "attendance", "weekly", 0.5,
           "Attended every school day this week.",
           "Being at school each day, however you got there",
           child_label="Full week", week=1),
    ]


def _leadership(phase: str) -> list[dict]:
    duty = {
        "foundation": "Class helper duty",
        "intermediate": "Class rep duty",
        "senior": "Class rep duty",
        "fet": "Class or grade duty",
    }[phase]
    mentor = "Reading buddy" if phase in ("foundation", "intermediate") else "Mentored a younger learner"
    return [
        _s("duty", duty, 9, "leadership", "weekly", 1,
           "Did the class job given this week.",
           "Handing out books or tidying the classroom", child_label="Class duty", week=1),
        _s("buddy", mentor, 5, "leadership", "each", 1,
           "Helped another learner with their work.",
           "Read together or explained a sum in class", child_label="Helped a learner", week=2),
        _s("clean-up", "Clean-up", 3, "leadership", "each", 1,
           "Helped clean up the classroom or school grounds.",
           "Picked up litter at school", week=2),
        _s("welcomed", "Welcomed a new learner", 4, "leadership", "each", 0.5,
           "Made a new learner feel welcome.",
           "Showed a new learner around", child_label="Welcomed someone", week=1),
    ]


def _social(phase: str) -> list[dict]:
    return [
        _s("disagreement", "Solved a disagreement without a fight", 5, "social", "each", 1,
           "Talked through a disagreement calmly.",
           "Used words to settle a disagreement", child_label="Solved it calmly", week=1),
        _s("told-adult", "Told an adult", 3, "social", "each", 1,
           "Spoke to a trusted adult when something was wrong.",
           "Talked to a teacher at school", week=1),
        _s("stood-up", "Stood up for someone", 5, "social", "each", 0.5,
           "Spoke up kindly for another learner.",
           "Included someone who was left out", child_label="Stood up", week=1),
        _s("group-task", "Joined a group task", 3, "social", "each", 1,
           "Took part in a group task.",
           "Joined a group activity in class", child_label="Group task", week=2),
    ]


def _life_skills(phase: str) -> list[dict]:
    future = {
        "foundation": ("Talked about what I enjoy", 5, "Shared an interest or a dream job in class."),
        "intermediate": ("Signed up for an activity", 5, "Chose and signed up for an activity."),
        "senior": ("Subject or career guidance session", 5, "Took part in a subject choice or career session."),
        "fet": ("Career guidance or bursary application", 5, "Worked on a career plan or a bursary application."),
    }[phase]
    return [
        _s("money-plan", "School money spent as planned", 4, "life_skills", "weekly", 1,
           "Stuck to a plan for money or resources.",
           "Planned how to use time or shared supplies",
           child_label="Kept my plan", evidence="none", week=1),
        _s("time-plan", "Planned my week", 4, "life_skills", "weekly", 1,
           "Wrote down what needs doing this week.",
           "A list in an exercise book", evidence="none", week=1),
        _s("digital", "Digital safety choice", 3, "life_skills", "each", 1,
           "Made a safe choice online or learned a safety rule.",
           "Learned an online safety rule in class", child_label="Stayed safe online", week=1),
        _s("future", future[0], future[1], "life_skills", "each", 0.5, future[2],
           "A free class discussion or guidance lesson",
           child_label="Future planning", week=1),
    ]


HOLIDAYS = [
    _s("holiday-reading", "Holiday reading", 4, "learning", "daily", 5,
       "Read for fun during the holidays.", "Read a library or borrowed book",
       evidence="none", holiday=True),
    _s("holiday-project", "Holiday project", 6, "life_skills", "weekly", 1,
       "Worked on a project during the holidays.", "A project made from things at home",
       evidence="none", week=1, holiday=True),
    _s("holiday-helper", "Helper at home", 3, "leadership", "daily", 5,
       "Helped at home during the holidays.", "Any helpful job at home",
       evidence="none", holiday=True),
    _s("library-visit", "Library visit", 5, "learning", "each", 1,
       "Visited a library.", "A free public or community library",
       evidence="none", week=1, holiday=True),
]


def _for_phase(phase: str, rows: list[dict]) -> list[dict]:
    return [{**row, "key": f"sch-{phase[:4]}-{row['key']}", "phase": phase, "base": row["key"]}
            for row in rows]


def extra_mural_pool(phase: str) -> list[dict]:
    return _for_phase(phase, _extra_mural(phase))


def holiday_set() -> list[dict]:
    return [{**row, "key": f"sch-{row['key']}", "phase": "", "base": row["key"]} for row in HOLIDAYS]


def phase_set(phase: str, extra_mural: list[str] | None = None) -> list[dict]:
    phase = phase if phase in PHASES else DEFAULT_PHASE
    chosen = set(DEFAULT_EXTRA_MURAL if extra_mural is None else extra_mural)
    core = _for_phase(
        phase,
        [*_learning(phase), *_attendance(phase), *_leadership(phase), *_social(phase),
         *_life_skills(phase)],
    )
    pool = [row for row in extra_mural_pool(phase) if row["base"] in chosen or row["key"] in chosen]
    return [*core, *pool]


def all_school_measures() -> list[dict]:
    rows = []
    for phase in PHASES:
        pool = extra_mural_pool(phase)
        rows += phase_set(phase, [row["base"] for row in pool])
    return rows + holiday_set()


def school_entry(code: str) -> dict | None:
    return next((row for row in all_school_measures() if row["key"] == code), None)


def school_weekly(points, frequency: str, expected=None, week=None, month=None) -> float:
    if expected is not None:
        times = float(expected)
    elif month:
        times = month / 4
    elif frequency == "school_days":
        times = 4
    elif frequency == "daily":
        times = 5
    elif frequency in ("weekly", "term_time"):
        times = 1
    elif frequency == "once":
        times = 0
    else:
        times = 1
    if week:
        times = min(times, week)
    if month:
        times = min(times, month / 4)
    return float(points or 0) * times


def spoke_totals(rows) -> dict[str, dict[str, float]]:
    """Expected weekly points per spoke from (spoke, weekly, is_outcome) rows."""

    totals = {key: {"total": 0.0, "outcome": 0.0} for key, _, _ in SPOKES}
    for spoke, weekly, outcome in rows:
        if spoke not in totals:
            continue
        totals[spoke]["total"] += weekly
        if outcome:
            totals[spoke]["outcome"] += weekly
    extra = totals["extra_mural"]
    if extra["total"] > EXTRA_MURAL_WEEKLY_CAP:
        scale = EXTRA_MURAL_WEEKLY_CAP / extra["total"]
        extra["outcome"] *= scale
        extra["total"] = float(EXTRA_MURAL_WEEKLY_CAP)
    return totals


def balance_report(rows) -> dict:
    totals = spoke_totals(rows)
    overall = sum(row["total"] for row in totals.values())
    spokes = []
    for key, label, _ in SPOKES:
        total = totals[key]["total"]
        share = total / overall if overall else 0.0
        effort = 1 - totals[key]["outcome"] / total if total else 1.0
        spokes.append({
            "key": key,
            "label": label,
            "expected_points": round(total, 2),
            "share": round(share, 4),
            "effort_share": round(effort, 4),
            "balanced": MIN_SPOKE_SHARE <= share <= MAX_SPOKE_SHARE,
            "effort_ok": effort >= MIN_EFFORT_SHARE,
        })
    return {
        "expected_points": round(overall, 2),
        "spokes": spokes,
        "balanced": all(row["balanced"] for row in spokes),
        "effort_ok": all(row["effort_ok"] for row in spokes),
    }


def catalogue_balance(entries: list[dict]) -> dict:
    return balance_report(
        (row["school_spoke"],
         school_weekly(row["value"], row["frequency"], row["expected_per_week"],
                       row["max_per_week"], row["max_per_month"]),
         row["effort_tier"] == "outcome")
        for row in entries if not row.get("holiday_only")
    )


# --- Fairness lint ----------------------------------------------------------------

COST_OR_TRANSPORT = re.compile(
    r"\b(owns|owned|own (boots|kit|trumpet|instrument|laptop|phone|bike)|bought|buy|paid|pay for|"
    r"fees?|on the bus|bus with|lift club|driven|drove|taxi|tour|excursion|camp|"
    r"has a (own|new)|private lessons?|data bundle|airtime)\b",
    re.IGNORECASE,
)
SELECTION = re.compile(
    r"\b(made the (first|second|a|b)?\s*team|made the team|got the lead|lead role|"
    r"selected|chosen for|picked for|elected|won the (match|race|cup|trophy)|"
    r"came first|top of the class|prefect)\b",
    re.IGNORECASE,
)
SUPPORT_ONLY = re.compile(
    r"\b(fail(ed|ing)?|absent|sick|ill|wellbeing concern|support needed|cannot afford)\b",
    re.IGNORECASE,
)


def fairness_problem(text: str) -> str:
    if SELECTION.search(text or ""):
        return "Being chosen is a celebration note. Score showing up instead."
    if COST_OR_TRANSPORT.search(text or ""):
        return "School measures cannot need money, equipment or transport."
    if SUPPORT_ONLY.search(text or ""):
        return "That is a support case. Raise a private support flag instead."
    return ""


def validate_school_catalogue() -> list[str]:
    problems: list[str] = []
    for row in all_school_measures():
        if row["effort_tier"] not in EFFORT_TIERS:
            problems.append(f"{row['key']}: unknown effort tier {row['effort_tier']}")
        if row["value"] != DEFAULT_POINTS:
            problems.append(f"{row['key']}: starts at {row['value']} points")
        if len(row["child_label"].split()) > 3:
            problems.append(f"{row['key']}: child label is longer than three words")
        if not row["no_cost_alternative"]:
            problems.append(f"{row['key']}: no zero-rand alternative")
        issue = fairness_problem(f"{row['label']} {row['definition']} {row['no_cost_alternative']}")
        if issue:
            problems.append(f"{row['key']}: {issue}")
    for phase in PHASES:
        report = catalogue_balance(phase_set(phase))
        for spoke in report["spokes"]:
            if not spoke["balanced"]:
                problems.append(f"{phase}: {spoke['key']} holds {spoke['share']:.0%}")
            if not spoke["effort_ok"]:
                problems.append(f"{phase}: {spoke['key']} effort is {spoke['effort_share']:.0%}")
    return problems
