"""CSV export and period close helpers for Workplace KPI / points boards."""

from __future__ import annotations

import csv
import io
from datetime import date, timedelta
from decimal import Decimal

from django.utils import timezone

from apps.competitions.models import Competition
from apps.fixtures.counted import counted_statuses
from apps.fixtures.models import Fixture
from apps.standings.models import StandingRow
from apps.standings.services import criteria_breakdown, refresh_standings


def _short_date(value: date | None) -> str:
    if value is None:
        return ""
    return value.strftime("%d %b %Y").lstrip("0").replace(" 0", " ")


def _period_label(competition: Competition, starts: date | None, index: int) -> str:
    settings = competition.settings_json or {}
    kind = str(settings.get("kpi_period") or "quarter").lower()
    if kind == "semester":
        return f"S{index}"
    if kind == "year":
        year = starts.year if starts else timezone.localdate().year
        return f"Y{year}"
    if starts:
        return f"Q{(starts.month - 1) // 3 + 1}"
    return f"Q{index}"


def kpi_period_banner(competition: Competition) -> str | None:
    starts = competition.starts_on
    if not starts:
        return None
    ends = competition.ends_on
    settings = competition.settings_json or {}
    history = list(settings.get("kpi_period_history") or [])
    label = _period_label(competition, starts, len(history) + 1)
    if ends:
        return f"{label}: {_short_date(starts)} – {_short_date(ends)}"
    return f"{label} from {_short_date(starts)}"


def build_kpi_report_csv(competition: Competition) -> str:
    """Standings + per-entry rows for the current KPI period."""

    refresh_standings(competition)
    rows = list(
        StandingRow.objects.filter(competition=competition, stage=None)
        .select_related("participant")
        .order_by("position")
    )
    if not rows:
        rows = list(
            StandingRow.objects.filter(competition=competition)
            .select_related("participant")
            .order_by("position")
        )
    breakdown = criteria_breakdown(competition)
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        [
            "section",
            "rank",
            "person",
            "total_points",
            "group",
            "criterion",
            "date",
            "units",
            "points",
            "note",
            "review_status",
        ]
    )
    names = {str(row.participant_id): row.participant.name for row in rows}
    for row in rows:
        writer.writerow(
            [
                "standing",
                row.position,
                row.participant.name,
                str(row.points),
                "",
                "",
                "",
                "",
                "",
                "",
                "",
            ]
        )
    for participant_id, categories in breakdown.items():
        name = names.get(participant_id, participant_id)
        group_totals: dict[str, Decimal] = {}
        for category in categories:
            group = category.get("measure_group") or "other"
            group_totals[group] = group_totals.get(group, Decimal("0")) + Decimal(
                str(category.get("total") or 0)
            )
            for entry in category.get("entries") or []:
                writer.writerow(
                    [
                        "entry",
                        "",
                        name,
                        "",
                        group,
                        category.get("name") or "",
                        (entry.get("created_at") or "")[:10],
                        entry.get("quantity") or "",
                        entry.get("awarded") or "",
                        entry.get("note") or "",
                        entry.get("review_status") or "approved",
                    ]
                )
        for group, total in sorted(group_totals.items()):
            writer.writerow(
                [
                    "group",
                    "",
                    name,
                    str(total),
                    group,
                    "",
                    "",
                    "",
                    "",
                    "",
                    "",
                ]
            )
    return buffer.getvalue()


def _add_months(start: date, months: int) -> date:
    month = start.month - 1 + months
    year = start.year + month // 12
    month = month % 12 + 1
    days_in_month = [
        31,
        29 if year % 4 == 0 and (year % 100 != 0 or year % 400 == 0) else 28,
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
    ][month - 1]
    return date(year, month, min(start.day, days_in_month))


def close_kpi_period(competition: Competition, *, user) -> dict:
    """Archive current standings and roll starts/ends into the next period."""

    settings = dict(competition.settings_json or {})
    preset = str(settings.get("preset") or "")
    if preset not in {"kpi", "workplace_kpi"} and settings.get("table_mode") != "points":
        raise ValueError("Period close is only for KPI / points boards.")

    starts = competition.starts_on or timezone.localdate()
    ends = competition.ends_on
    kind = str(settings.get("kpi_period") or "quarter").lower()
    months = 12 if kind == "year" else 6 if kind == "semester" else 3

    refresh_standings(competition)
    standings = list(
        StandingRow.objects.filter(competition=competition)
        .select_related("participant")
        .order_by("position")
    )
    snapshot = [
        {
            "rank": row.position,
            "participant_id": str(row.participant_id),
            "name": row.participant.name,
            "points": str(row.points),
        }
        for row in standings
    ]
    history = list(settings.get("kpi_period_history") or [])
    label = _period_label(competition, starts, len(history) + 1)
    history.append(
        {
            "label": label,
            "starts_on": starts.isoformat(),
            "ends_on": ends.isoformat() if ends else None,
            "archived_at": timezone.now().isoformat(),
            "archived_by": str(getattr(user, "id", "")),
            "standings": snapshot,
        }
    )
    settings["kpi_period_history"] = history

    Fixture.objects.filter(
        competition=competition,
        status__in=counted_statuses(competition),
    ).update(status=Fixture.Status.CANCELLED, updated_at=timezone.now())

    next_start = (ends + timedelta(days=1)) if ends else _add_months(starts, months)
    next_end = _add_months(next_start, months) - timedelta(days=1)
    competition.starts_on = next_start
    competition.ends_on = next_end
    competition.settings_json = settings
    competition.save(update_fields=["starts_on", "ends_on", "settings_json", "updated_at"])
    refresh_standings(competition)
    return {
        "archived_label": label,
        "starts_on": next_start.isoformat(),
        "ends_on": next_end.isoformat(),
        "history_count": len(history),
    }
