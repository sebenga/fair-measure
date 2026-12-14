"""Platform-admin analytics: registrations, competitions, demos, sign-ins."""

from __future__ import annotations

from collections import Counter
from datetime import date, datetime, timedelta
from typing import Any

from django.contrib.auth import get_user_model
from django.db.models import Count
from django.db.models.functions import TruncDate
from django.utils import timezone

from apps.competitions.demo import DEMO_EMAIL_DOMAIN
from apps.competitions.models import Competition

User = get_user_model()

RANGES = {"7d": 7, "30d": 30, "90d": 90}
DEFAULT_RANGE = "30d"


def parse_range(raw: str | None) -> tuple[str, int]:
    key = (raw or DEFAULT_RANGE).strip().lower()
    if key not in RANGES:
        key = DEFAULT_RANGE
    return key, RANGES[key]


def _real_users():
    """People who registered — not one-hour demo guest accounts."""
    return User.objects.filter(is_active=True, is_demo=False).exclude(
        email__iendswith=f"@{DEMO_EMAIL_DOMAIN}"
    )


def _alive_competitions():
    return Competition.objects.alive()


def _is_demo_qs(qs):
    """Competitions that were started as a try-demo (settings_json.demo_league)."""
    return qs.filter(settings_json__demo_league__isnull=False)


def _demo_kind(competition: Competition) -> str:
    settings = competition.settings_json or {}
    info = settings.get("demo_league") or {}
    kind = (info.get("kind") or settings.get("preset") or competition.sport or "").strip()
    return kind or "unknown"


def _day_map(rows) -> dict[date, int]:
    out: dict[date, int] = {}
    for row in rows:
        day = row["day"]
        if isinstance(day, datetime):
            day = day.date()
        if day is None:
            continue
        out[day] = int(row["n"] or 0)
    return out


def _fill_series(start: date, end: date, counts: dict[date, int]) -> list[dict[str, Any]]:
    series: list[dict[str, Any]] = []
    cursor = start
    while cursor <= end:
        series.append({"date": cursor.isoformat(), "count": counts.get(cursor, 0)})
        cursor += timedelta(days=1)
    return series


def _mask_email(email: str) -> str:
    local, _, domain = (email or "").partition("@")
    if not domain:
        return "***"
    keep = local[:2] if len(local) >= 2 else (local[:1] or "*")
    return f"{keep}***@{domain}"


def build_analytics(*, range_key: str | None = None) -> dict[str, Any]:
    key, days = parse_range(range_key)
    now = timezone.now()
    start_dt = now - timedelta(days=days - 1)
    start_day = timezone.localtime(start_dt).date()
    end_day = timezone.localtime(now).date()
    # Align start_dt to beginning of local start_day for range filters.
    start_dt = timezone.make_aware(datetime.combine(start_day, datetime.min.time()))

    users = _real_users()
    comps = _alive_competitions()
    demos = _is_demo_qs(comps)

    users_lifetime = users.count()
    users_range = users.filter(date_joined__gte=start_dt).count()

    comps_lifetime = comps.count()
    comps_range = comps.filter(created_at__gte=start_dt).count()
    comps_active = comps.filter(status=Competition.Status.ACTIVE).count()

    demos_lifetime = demos.count()
    demos_range = demos.filter(created_at__gte=start_dt).count()

    sign_ins_range = users.filter(last_login__gte=start_dt).count()

    reg_by_day = _day_map(
        users.filter(date_joined__gte=start_dt)
        .annotate(day=TruncDate("date_joined"))
        .values("day")
        .annotate(n=Count("id"))
        .order_by("day")
    )
    comp_by_day = _day_map(
        comps.filter(created_at__gte=start_dt)
        .annotate(day=TruncDate("created_at"))
        .values("day")
        .annotate(n=Count("id"))
        .order_by("day")
    )
    demo_by_day = _day_map(
        demos.filter(created_at__gte=start_dt)
        .annotate(day=TruncDate("created_at"))
        .values("day")
        .annotate(n=Count("id"))
        .order_by("day")
    )
    sign_by_day = _day_map(
        users.filter(last_login__gte=start_dt)
        .annotate(day=TruncDate("last_login"))
        .values("day")
        .annotate(n=Count("id"))
        .order_by("day")
    )

    by_sport = list(
        comps.values("sport")
        .annotate(count=Count("id"))
        .order_by("-count", "sport")[:20]
    )
    sport_rows = [
        {"sport": (row["sport"] or "unspecified").strip() or "unspecified", "count": row["count"]}
        for row in by_sport
    ]

    by_status = list(
        comps.values("status").annotate(count=Count("id")).order_by("-count", "status")
    )

    kind_counts: Counter[str] = Counter()
    for competition in demos.only("settings_json", "sport"):
        kind_counts[_demo_kind(competition)] += 1
    demos_by_kind = [
        {"kind": kind, "count": count} for kind, count in kind_counts.most_common(20)
    ]

    recent_users = [
        {
            "display_name": (u.display_name or "").strip() or "Member",
            "email_masked": _mask_email(u.email),
            "joined_at": u.date_joined.isoformat(),
        }
        for u in users.order_by("-date_joined")[:15]
    ]

    return {
        "range": key,
        "from": start_day.isoformat(),
        "to": end_day.isoformat(),
        "totals": {
            "users": {"lifetime": users_lifetime, "range": users_range},
            "competitions_created": {"lifetime": comps_lifetime, "range": comps_range},
            "competitions_active": {"lifetime": comps_active, "range": comps_active},
            "demos_started": {"lifetime": demos_lifetime, "range": demos_range},
            "sign_ins": {"lifetime": sign_ins_range, "range": sign_ins_range},
        },
        "series": {
            "registrations": _fill_series(start_day, end_day, reg_by_day),
            "competitions": _fill_series(start_day, end_day, comp_by_day),
            "demos": _fill_series(start_day, end_day, demo_by_day),
            "sign_ins": _fill_series(start_day, end_day, sign_by_day),
        },
        "tables": {
            "competitions_by_sport": sport_rows,
            "competitions_by_status": by_status,
            "demos_by_kind": demos_by_kind,
            "recent_registrations": recent_users,
        },
        "traffic": {"connected": False, "provider": None},
    }
