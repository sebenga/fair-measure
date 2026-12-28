"""School terms read from the ``school_calendar`` table."""

from __future__ import annotations

import time
from dataclasses import dataclass
from datetime import date, timedelta

from . import catalogue

COUNTRY = "ZA"
ASSESSMENT_DAYS = 14
_CACHE_SECONDS = 300
_cache: dict[str, tuple[float, list]] = {}

# Seed data for the data migration and the load command. Runtime reads the table.
DBE_2026 = "https://www.gov.za/sites/default/files/gcis_document/202502/52178gon5901.pdf"
DBE_2027 = "https://www.gov.za/sites/default/files/gcis_document/202502/52178gon5902.pdf"

SEED_TERMS = [
    (2026, 1, "2026-01-14", "2026-03-27", None, [], DBE_2026),
    (2026, 2, "2026-04-08", "2026-06-26", None, ["2026-06-15"], DBE_2026),
    (2026, 3, "2026-07-21", "2026-09-23", None, [], DBE_2026),
    # Learners close on 9 December; 11 December is the educators' closing day.
    (2026, 4, "2026-10-06", "2026-12-09", "2026-12-11", [], DBE_2026),
    (2027, 1, "2027-01-13", "2027-03-19", None, [], DBE_2027),
    (2027, 2, "2027-04-06", "2027-06-25", None, ["2027-04-26"], DBE_2027),
    (2027, 3, "2027-07-20", "2027-09-22", None, [], DBE_2027),
    (2027, 4, "2027-10-05", "2027-12-08", "2027-12-10", [], DBE_2027),
]

# Learner school days published in the DBE summary table, used to verify a load.
PUBLISHED_SCHOOL_DAYS = {
    (2026, 1): 53, (2026, 2): 54, (2026, 3): 46, (2026, 4): 47,
    (2027, 1): 48, (2027, 2): 56, (2027, 3): 46, (2027, 4): 47,
}


@dataclass(frozen=True)
class Term:
    year: int
    number: int
    start: date
    end: date
    holidays: frozenset = frozenset()

    @property
    def key(self) -> str:
        return f"{self.year}-T{self.number}"

    @property
    def label(self) -> str:
        return f"Term {self.number} {self.year}"

    def payload(self) -> dict:
        return {
            "key": self.key,
            "label": self.label,
            "year": self.year,
            "number": self.number,
            "starts_on": self.start.isoformat(),
            "ends_on": self.end.isoformat(),
        }


def count_school_days(start: date, end: date, holidays=()) -> int:
    total = 0
    day = start
    while day <= end:
        if day.weekday() < 5 and not catalogue.is_public_holiday(day) and day not in holidays:
            total += 1
        day += timedelta(days=1)
    return total


def load_seed(model) -> int:
    """Write the published terms, refusing any term whose school days disagree."""

    loaded = 0
    for year, number, start, end, educator_end, holidays, source in SEED_TERMS:
        starts, ends = date.fromisoformat(start), date.fromisoformat(end)
        special = {date.fromisoformat(day) for day in holidays}
        expected = PUBLISHED_SCHOOL_DAYS.get((year, number))
        actual = count_school_days(starts, ends, special)
        if expected is not None and actual != expected:
            raise ValueError(f"{year}-T{number} has {actual} school days; DBE lists {expected}.")
        model.objects.update_or_create(
            country=COUNTRY,
            year=year,
            term=number,
            defaults={
                "starts_on": starts,
                "ends_on": ends,
                "educator_ends_on": date.fromisoformat(educator_end) if educator_end else None,
                "special_holidays": list(holidays),
                "source_url": source,
            },
        )
        loaded += 1
    clear_cache()
    return loaded


def clear_cache() -> None:
    _cache.clear()


def _stored() -> list[Term]:
    hit = _cache.get(COUNTRY)
    if hit and time.monotonic() - hit[0] < _CACHE_SECONDS:
        return hit[1]
    from .models import SchoolCalendar

    rows = [
        Term(row.year, row.term, row.starts_on, row.ends_on,
             frozenset(date.fromisoformat(day) for day in row.special_holidays or []))
        for row in SchoolCalendar.objects.filter(country=COUNTRY).order_by("starts_on")
    ]
    _cache[COUNTRY] = (time.monotonic(), rows)
    return rows


def terms_in(year: int) -> list[Term]:
    rows = [term for term in _stored() if term.year == year]
    if rows:
        return rows
    # Years nobody has loaded yet fall back to a typical calendar.
    return [
        Term(year, index, start, end)
        for index, (start, end) in enumerate(catalogue.school_terms(year), start=1)
    ]


def term_on(day: date) -> Term | None:
    return next((term for term in terms_in(day.year) if term.start <= day <= term.end), None)


def in_term(day: date) -> bool:
    return term_on(day) is not None


def is_school_day(day: date) -> bool:
    term = term_on(day)
    return (
        term is not None
        and day.weekday() < 5
        and day not in term.holidays
        and not catalogue.is_public_holiday(day)
    )


def current_or_last(day: date) -> Term:
    earlier = [term for term in terms_in(day.year) if term.start <= day]
    return earlier[-1] if earlier else terms_in(day.year - 1)[-1]


def current_or_next(day: date) -> Term:
    ahead = [term for term in terms_in(day.year) if term.end >= day]
    return ahead[0] if ahead else terms_in(day.year + 1)[0]


def previous_term(term: Term) -> Term:
    if term.number > 1:
        return terms_in(term.year)[term.number - 2]
    return terms_in(term.year - 1)[-1]


def find_term(key: str | None, today: date) -> Term | None:
    if not key:
        return current_or_last(today)
    try:
        year, number = str(key).upper().split("-T")
        year_n, number_n = int(year), int(number)
    except ValueError:
        return None
    if not 2000 <= year_n <= 2100:
        return None
    return next((term for term in terms_in(year_n) if term.number == number_n), None)


def in_assessment_window(day: date, raised_until: date | None = None) -> bool:
    term = term_on(day)
    if term is None:
        return False
    if raised_until is not None and day <= raised_until:
        return True
    return day >= term.end - timedelta(days=ASSESSMENT_DAYS)


def school_days_between(start: date, end: date) -> int:
    total, day = 0, start
    while day <= end:
        total += is_school_day(day)
        day += timedelta(days=1)
    return total


def measure_active(meta, child, day: date) -> bool:
    frequency = meta.frequency
    if meta.holiday_only or frequency == "holidays":
        return not in_term(day)
    if not in_term(day):
        return False
    if meta.assessment_window and not in_assessment_window(day, child.assessment_window_until):
        return False
    if frequency == "school_days":
        return is_school_day(day)
    if frequency == "weekends":
        return day.weekday() >= 5
    return True


def term_end_prompt(day: date) -> Term | None:
    """The term whose report is due: its last week and the holidays after it."""

    term = current_or_last(day)
    if day >= term.end - timedelta(days=7):
        return term
    return None


def available_terms(today: date) -> list[dict]:
    rows = [*terms_in(today.year - 1), *terms_in(today.year)]
    return [term.payload() for term in reversed(rows) if term.start <= today][:4]
