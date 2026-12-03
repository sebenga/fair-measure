"""What each screen receives.

Public payloads carry counts, never names: a volunteer's name is only sent to
their team's managers and to the organisers. Photos from an event where a
child has no guardian consent are left out of everything public.
"""

from __future__ import annotations

from django.db.models import Count
from django.utils import timezone

from apps.competitions.models import Participant

from .defaults import METRICS, PHASES
from .models import (
    BadgeAward,
    Challenge,
    CheckIn,
    CleanupEvent,
    CleanupSite,
    Evidence,
    Judge,
    RecyclingEntry,
    ReviewStatus,
    ScoreCategory,
    Volunteer,
)
from .scoring import Scoreboard, money, provisional_awards, site_pairs, stretch_target
from .services import is_judge, is_organiser, managed_team_ids, photo_hold_event_ids

COUNTER_LABELS = [
    ("teams", "Teams", "teams"),
    ("participants", "People taking part", "people"),
    ("recycled_kg", "Recycled", "kg"),
    ("sites", "Sites cleaned", "sites"),
    ("hours", "Volunteer hours", "hours"),
]
GALLERY_KINDS = (
    Evidence.Kind.LASTING,
    Evidence.Kind.CREATIVE,
    Evidence.Kind.PRESENTATION,
)


def iso(value):
    return value.isoformat() if value else None


def coordinate(value):
    return float(value) if value is not None else None


def media_data(asset) -> dict | None:
    if asset is None:
        return None
    return {
        "id": str(asset.id),
        "kind": asset.kind,
        "url": asset.url,
        "thumbnail_url": asset.thumbnail_url or (asset.url if asset.kind == "image" else ""),
        "status": asset.status,
    }


def evidence_data(row: Evidence, *, review: bool = False) -> dict:
    data = {
        "id": str(row.id),
        "kind": row.kind,
        "kind_label": row.get_kind_display(),
        "team_id": str(row.team_id),
        "team_name": row.team.name,
        "site_id": str(row.site_id) if row.site_id else None,
        "site_name": row.site.name if row.site_id else "",
        "event_id": str(row.event_id) if row.event_id else None,
        "category_id": str(row.category_id) if row.category_id else None,
        "media": media_data(row.media),
        "link": row.link,
        "caption": row.caption,
        "quantity": money(row.quantity),
        "latitude": coordinate(row.latitude),
        "longitude": coordinate(row.longitude),
        "captured_at": iso(row.captured_at),
        "received_at": iso(row.created_at),
        "status": row.status,
    }
    if review:
        data["review_note"] = row.review_note
        data["reviewed_at"] = iso(row.reviewed_at)
    return data


def recycling_data(row: RecyclingEntry) -> dict:
    return {
        "id": str(row.id),
        "team_id": str(row.team_id),
        "team_name": row.team.name,
        "event_id": str(row.event_id) if row.event_id else None,
        "material": row.material,
        "kg": money(row.kg),
        "is_sorted": row.is_sorted,
        "proof": media_data(row.proof),
        "proof_kind": row.proof_kind,
        "captured_at": iso(row.captured_at),
        "received_at": iso(row.created_at),
        "status": row.status,
        "review_note": row.review_note,
    }


def checkin_data(row: CheckIn) -> dict:
    return {
        "id": str(row.id),
        "volunteer_id": str(row.volunteer_id),
        "name": row.volunteer.name,
        "group": row.volunteer.group,
        "is_minor": row.volunteer.is_minor,
        "age_band": row.volunteer.age_band,
        "guardian_consent": row.guardian_consent,
        "guardian_name": row.guardian_name,
        "method": row.method,
        "hours": money(row.hours),
    }


def event_data(event: CleanupEvent, *, private: bool = False, hold: bool = False) -> dict:
    """An event. `private` adds what only managers and organisers may see."""

    data = {
        "id": str(event.id),
        "team_id": str(event.team_id),
        "team_name": event.team.name,
        "title": event.title,
        "starts_at": iso(event.starts_at),
        "duration_minutes": event.duration_minutes,
        "site_id": str(event.site_id) if event.site_id else None,
        "site_name": event.site.name if event.site_id else "",
        "is_joint": event.is_joint,
        "partner_name": event.partner_name,
        "ward_support": event.ward_support,
        "status": event.status,
        "checkins_count": getattr(event, "checkins_total", None),
        "group_photo": None if (hold and not private) else media_data(event.group_photo),
    }
    if data["checkins_count"] is None:
        data["checkins_count"] = event.checkins.count()
    if private:
        data.update(
            {
                "notes": event.notes,
                "ward_support_note": event.ward_support_note,
                "checkin_code": event.checkin_code,
                "checkin_open": event.checkin_open,
                "review_note": event.review_note,
                "photo_hold": hold,
                "checkins": [
                    checkin_data(row)
                    for row in event.checkins.select_related("volunteer").order_by("volunteer__name")
                ],
            }
        )
    return data


def viewer(challenge: Challenge, user) -> dict:
    return {
        "authenticated": bool(user and user.is_authenticated),
        "organiser": is_organiser(challenge, user),
        "judge": is_judge(challenge, user),
        "team_ids": managed_team_ids(challenge, user),
    }


def phases(challenge: Challenge) -> list[dict]:
    order = [item["key"] for item in PHASES]
    current = order.index(challenge.phase) if challenge.phase in order else len(order)
    rows = []
    for index, item in enumerate(PHASES):
        state = "done" if index < current else "current" if index == current else "next"
        rows.append({**item, "state": state})
    return rows


def challenge_data(challenge: Challenge) -> dict:
    competition = challenge.competition
    return {
        "competition_id": str(competition.id),
        "name": competition.name,
        "description": competition.description,
        "banner_url": competition.banner_url,
        "logo_url": competition.logo_url,
        "starts_on": iso(competition.starts_on),
        "ends_on": iso(competition.ends_on),
        "is_private": competition.is_private,
        "area": challenge.area,
        "hashtag": challenge.hashtag,
        "phase": challenge.phase,
        "phase_label": challenge.get_phase_display(),
        "phases": phases(challenge),
        "prizes": challenge.prizes or [],
        "materials": challenge.materials or [],
        "stretch_targets": challenge.stretch_targets or {},
        "minimum_targets": challenge.minimum_targets or {},
        "team_size_min": challenge.team_size_min,
        "team_size_max": challenge.team_size_max,
        "site_match_metres": challenge.site_match_metres,
        "highlight_video_url": challenge.highlight_video_url,
        "results_final": challenge.results_final,
    }


def sponsors_data(challenge: Challenge) -> list[dict]:
    return [
        {"id": str(row.id), "name": row.name, "logo_url": row.logo_url, "href": row.href}
        for row in challenge.competition.sponsors.filter(visible=True)
    ]


def sites_data(challenge: Challenge, pairs: dict | None = None, team=None) -> list[dict]:
    pairs = site_pairs(challenge) if pairs is None else pairs
    sites = CleanupSite.objects.filter(challenge=challenge).select_related("team")
    if team is not None:
        sites = sites.filter(team=team)
    return [
        {
            "id": str(site.id),
            "name": site.name,
            "latitude": coordinate(site.latitude),
            "longitude": coordinate(site.longitude),
            "team_id": str(site.team_id),
            "team_name": site.team.name,
            "cleaned": bool(pairs.get(site.id)),
        }
        for site in sites
    ]


def counters(challenge: Challenge, totals: dict) -> list[dict]:
    targets = challenge.stretch_targets or {}
    minimums = challenge.minimum_targets or {}
    rows = []
    for key, label, unit in COUNTER_LABELS:
        value = totals[key]
        rows.append(
            {
                "key": key,
                "label": label,
                "unit": unit,
                "value": value,
                "minimum": minimums.get(key),
                "target": stretch_target(targets.get(key) or [], float(value)),
            }
        )
    return rows


def milestones(challenge: Challenge, totals: dict) -> list[dict]:
    """Ward milestones, such as 50 verified volunteers. Separate from team badges."""

    rows = []
    for item in challenge.milestones or []:
        current = totals.get(item.get("metric"), 0)
        value = float(item.get("value") or 0)
        rows.append(
            {
                "key": item.get("key", ""),
                "name": item.get("name", ""),
                "description": item.get("description", ""),
                "icon": item.get("icon", ""),
                "value": value,
                "current": current,
                "reached": current >= value > 0,
            }
        )
    return rows


def team_summary(row: dict) -> dict:
    metrics = row["metrics"]
    return {
        "team_id": row["team_id"],
        "name": row["name"],
        "logo_url": row["logo_url"],
        "team_type": row["team_type"],
        "total": row["total"],
        "rank": row["rank"],
        "participants": int(metrics.get("verified_participant", 0)),
        "recycled_kg": metrics.get("recycled_kg", 0),
        "sites": int(metrics.get("site_cleaned", 0)),
        "hours": metrics.get("volunteer_hours", 0),
        "scores": {key: value["score"] for key, value in row["categories"].items()},
    }


def measures(challenge: Challenge) -> list[dict]:
    """Starter measures, with the points and how each one is scored."""

    return [
        {
            "id": str(category.id),
            "key": category.key,
            "name": category.name,
            "points": money(category.weight),
            "how": category.description,
            "kind": category.kind,
        }
        for category in ScoreCategory.objects.filter(challenge=challenge, is_active=True).order_by(
            "display_order", "name"
        )
    ]


def home(challenge: Challenge, user) -> dict:
    board = Scoreboard(challenge)
    totals = board.totals()
    who = viewer(challenge, user)
    data = {
        "challenge": challenge_data(challenge),
        "counters": counters(challenge, totals),
        "totals": totals,
        "sites": sites_data(challenge),
        "top_teams": [team_summary(row) for row in board.rows[:5]],
        "viewer": who,
        "sponsors": sponsors_data(challenge),
        "badges_earned": BadgeAward.objects.filter(badge__challenge=challenge).count(),
        "milestones": milestones(challenge, totals),
        "measures": measures(challenge),
    }
    if who["organiser"]:
        data["pending_reviews"] = (
            CleanupEvent.objects.filter(
                challenge=challenge, status=CleanupEvent.Status.SUBMITTED
            ).count()
            + Evidence.objects.filter(challenge=challenge, status=ReviewStatus.PENDING).count()
            + RecyclingEntry.objects.filter(challenge=challenge, status=ReviewStatus.PENDING).count()
        )
    return data


def pair_data(site: CleanupSite, pair: dict) -> dict:
    return {
        "site_id": str(site.id),
        "site_name": site.name,
        "team_id": str(site.team_id),
        "team_name": site.team.name,
        "latitude": coordinate(site.latitude),
        "longitude": coordinate(site.longitude),
        "distance_m": pair["distance_m"],
        "before": {
            "url": pair["before"].media.url if pair["before"].media else "",
            "captured_at": iso(pair["before"].captured_at),
        },
        "after": {
            "url": pair["after"].media.url if pair["after"].media else "",
            "captured_at": iso(pair["after"].captured_at),
        },
    }


def gallery(challenge: Challenge, *, team=None, include_held: bool = False, pairs: dict | None = None) -> dict:
    """Before and after pairs, then other approved photos and videos."""

    held = set() if include_held else photo_hold_event_ids(challenge)
    pairs = site_pairs(challenge) if pairs is None else pairs
    sites = CleanupSite.objects.filter(challenge=challenge).select_related("team")
    if team is not None:
        sites = sites.filter(team=team)
    transformations = []
    for site in sites:
        pair = pairs.get(site.id)
        if not pair:
            continue
        if pair["before"].event_id in held or pair["after"].event_id in held:
            continue
        transformations.append(pair_data(site, pair))

    rows = Evidence.objects.filter(
        challenge=challenge, status=ReviewStatus.APPROVED, kind__in=GALLERY_KINDS
    ).select_related("team", "site", "media")
    events = CleanupEvent.objects.filter(
        challenge=challenge, status=CleanupEvent.Status.VERIFIED, group_photo__isnull=False
    ).select_related("team", "group_photo")
    if team is not None:
        rows, events = rows.filter(team=team), events.filter(team=team)
    items = [evidence_data(row) for row in rows if row.event_id not in held]
    for event in events:
        if event.id in held:
            continue
        items.append(
            {
                "id": f"event-{event.id}",
                "kind": "group",
                "kind_label": "Group photo",
                "team_id": str(event.team_id),
                "team_name": event.team.name,
                "media": media_data(event.group_photo),
                "link": "",
                "caption": event.title,
                "captured_at": iso(event.starts_at),
            }
        )
    items.sort(key=lambda item: item.get("captured_at") or "", reverse=True)
    return {"transformations": transformations, "items": items}


def scoring_setup(challenge: Challenge) -> dict:
    categories = []
    queryset = ScoreCategory.objects.filter(challenge=challenge).prefetch_related(
        "rules", "thresholds__badge"
    )
    for category in queryset:
        categories.append(
            {
                "id": str(category.id),
                "key": category.key,
                "name": category.name,
                "description": category.description,
                "weight": money(category.weight),
                "kind": category.kind,
                "scaling": category.scaling,
                "rubric": category.rubric or [],
                "display_order": category.display_order,
                "is_active": category.is_active,
                "rules": [
                    {
                        "id": str(rule.id),
                        "label": rule.label,
                        "metric": rule.metric,
                        "metric_label": METRICS.get(rule.metric, rule.metric),
                        "points": float(rule.points),
                        "points_cap": money(rule.points_cap) if rule.points_cap is not None else None,
                        "is_active": rule.is_active,
                    }
                    for rule in category.rules.all()
                ],
                "thresholds": [
                    {
                        "id": str(threshold.id),
                        "metric": threshold.metric,
                        "metric_label": METRICS.get(threshold.metric, threshold.metric),
                        "value": money(threshold.value),
                        "bonus_points": money(threshold.bonus_points),
                        "badge_id": str(threshold.badge_id) if threshold.badge_id else None,
                        "badge_name": threshold.badge.name if threshold.badge_id else "",
                    }
                    for threshold in category.thresholds.all()
                ],
            }
        )
    return {
        "categories": categories,
        "total_weight": money(sum(item["weight"] for item in categories if item["is_active"])),
        "badges": [
            {
                "id": str(badge.id),
                "key": badge.key,
                "name": badge.name,
                "description": badge.description,
                "icon": badge.icon,
                "awarded_by": badge.awarded_by,
                "metric": badge.metric,
                "value": money(badge.value),
            }
            for badge in challenge.badges.all()
        ],
        "metrics": [{"key": key, "label": label} for key, label in METRICS.items()],
        "results_final": challenge.results_final,
    }


def team_page(challenge: Challenge, team: Participant, user) -> dict:
    board = Scoreboard(challenge)
    row = board.row_for(team.id) or {}
    who = viewer(challenge, user)
    private = who["organiser"] or str(team.id) in who["team_ids"]
    profile = getattr(team, "cleanup_team", None)
    held = photo_hold_event_ids(challenge)
    pairs = site_pairs(challenge)

    events = (
        CleanupEvent.objects.filter(challenge=challenge, team=team)
        .select_related("team", "site", "group_photo")
        .annotate(checkins_total=Count("checkins"))
    )
    if not private:
        events = events.filter(status=CleanupEvent.Status.VERIFIED)

    earned = {
        award.badge_id: award.created_at
        for award in BadgeAward.objects.filter(team=team, badge__challenge=challenge)
    }
    volunteers = Volunteer.objects.filter(team=team, erased_at__isnull=True)
    metrics = row.get("metrics", {})
    data = {
        "challenge": challenge_data(challenge),
        "team": {
            "id": str(team.id),
            "name": team.name,
            "logo_url": team.logo_url,
            "team_type": profile.team_type if profile else "",
            "team_type_label": profile.get_team_type_display() if profile else "",
            "school_name": profile.school_name if profile else "",
            "community_partner": profile.community_partner if profile else "",
            "motto": profile.motto if profile else "",
        },
        "counts": {
            "members": volunteers.count(),
            "minors": volunteers.filter(is_minor=True).count() if private else None,
            "verified_participants": int(metrics.get("verified_participant", 0)),
            "events": int(metrics.get("verified_event", 0)),
            "hours": metrics.get("volunteer_hours", 0),
            "recycled_kg": metrics.get("recycled_kg", 0),
            "sites": int(metrics.get("site_cleaned", 0)),
        },
        "materials": [
            {
                "key": item["key"],
                "label": item.get("label") or item["key"],
                "kg": metrics.get(f"material:{item['key']}", 0),
            }
            for item in challenge.materials or []
        ],
        "score": {
            "total": row.get("total", 0),
            "rank": row.get("rank"),
            "teams": len(board.rows),
            "categories": [
                {
                    "key": category.key,
                    "name": category.name,
                    "weight": money(category.weight),
                    "kind": category.kind,
                    **row.get("categories", {}).get(
                        category.key, {"raw": 0, "score": 0, "lines": [], "judges": 0}
                    ),
                }
                for category in board.categories
            ],
        },
        "badges": [
            {
                "id": str(badge.id),
                "key": badge.key,
                "name": badge.name,
                "description": badge.description,
                "icon": badge.icon,
                "awarded_by": badge.awarded_by,
                "earned": badge.id in earned,
                "earned_at": iso(earned.get(badge.id)),
            }
            for badge in challenge.badges.all()
        ],
        "events": [
            event_data(event, private=private, hold=event.id in held) for event in events
        ],
        "sites": sites_data(challenge, pairs, team),
        "gallery": gallery(challenge, team=team, include_held=private, pairs=pairs),
        "viewer": {**who, "can_manage": private},
    }
    if private:
        evidence = Evidence.objects.filter(challenge=challenge, team=team).select_related(
            "team", "site", "media"
        )
        recycling = RecyclingEntry.objects.filter(challenge=challenge, team=team).select_related(
            "team", "proof"
        )
        data["evidence"] = [evidence_data(item, review=True) for item in evidence]
        data["recycling"] = [recycling_data(item) for item in recycling]
    return data


def leaderboard(challenge: Challenge) -> dict:
    board = Scoreboard(challenge)
    return {
        "challenge": challenge_data(challenge),
        "categories": [
            {
                "key": category.key,
                "name": category.name,
                "weight": money(category.weight),
                "kind": category.kind,
            }
            for category in board.categories
        ],
        "total_weight": money(sum(category.weight for category in board.categories)),
        "overall": [team_summary(row) for row in board.rows],
        "by_category": {
            category.key: board.category_table(category.key) for category in board.categories
        },
        "awards": provisional_awards(challenge, board),
        "totals": board.totals(),
    }


def review_queue(challenge: Challenge) -> dict:
    held = photo_hold_event_ids(challenge)
    events = (
        CleanupEvent.objects.filter(challenge=challenge, status=CleanupEvent.Status.SUBMITTED)
        .select_related("team", "site", "group_photo")
        .order_by("starts_at")
    )
    evidence = (
        Evidence.objects.filter(challenge=challenge, status=ReviewStatus.PENDING)
        .select_related("team", "site", "media")
        .order_by("created_at")
    )
    recycling = (
        RecyclingEntry.objects.filter(challenge=challenge, status=ReviewStatus.PENDING)
        .select_related("team", "proof")
        .order_by("created_at")
    )
    return {
        "events": [event_data(event, private=True, hold=event.id in held) for event in events],
        "evidence": [evidence_data(item, review=True) for item in evidence],
        "recycling": [recycling_data(item) for item in recycling],
    }


def judging(challenge: Challenge, judge) -> dict:
    from .models import JudgeScore
    from .services import manages_team

    categories = ScoreCategory.objects.filter(
        challenge=challenge, kind=ScoreCategory.Kind.JUDGED, is_active=True
    )
    teams = Participant.objects.filter(
        competition=challenge.competition_id, kind=Participant.Kind.TEAM, is_active=True
    )
    from .models import Badge, BadgeVote

    mine = {
        (score.team_id, score.category_id): score
        for score in JudgeScore.objects.filter(challenge=challenge, judge=judge)
    }
    judge_badges = list(Badge.objects.filter(challenge=challenge, awarded_by=Badge.AwardedBy.JUDGES))
    votes = {
        (vote.team_id, vote.badge_id): vote.awarded
        for vote in BadgeVote.objects.filter(badge__challenge=challenge, judge=judge)
    }
    transformations: dict = {}
    for pair in gallery(challenge)["transformations"]:
        transformations.setdefault(pair["team_id"], []).append(pair)
    showcase: dict = {}
    for row in Evidence.objects.filter(
        challenge=challenge,
        status=ReviewStatus.APPROVED,
        kind__in=(Evidence.Kind.PRESENTATION, Evidence.Kind.CREATIVE, Evidence.Kind.OTHER),
    ).select_related("team", "site", "media"):
        showcase.setdefault(row.team_id, []).append(evidence_data(row))
    return {
        "challenge": challenge_data(challenge),
        "categories": [
            {
                "id": str(category.id),
                "key": category.key,
                "name": category.name,
                "description": category.description,
                "weight": money(category.weight),
                "rubric": category.rubric or [],
            }
            for category in categories
        ],
        "teams": [
            {
                "id": str(team.id),
                "name": team.name,
                "logo_url": team.logo_url,
                "conflict": manages_team(team, judge),
                "evidence": showcase.get(team.id, []),
                "transformations": transformations.get(str(team.id), []),
                "badges": {
                    str(badge.id): votes[(team.id, badge.id)]
                    for badge in judge_badges
                    if (team.id, badge.id) in votes
                },
                "scores": {
                    str(category.id): {
                        "scores": mine[(team.id, category.id)].scores,
                        "total": money(mine[(team.id, category.id)].total),
                        "comment": mine[(team.id, category.id)].comment,
                    }
                    for category in categories
                    if (team.id, category.id) in mine
                },
            }
            for team in teams
        ],
        "badges": [
            {
                "id": str(badge.id),
                "key": badge.key,
                "name": badge.name,
                "description": badge.description,
                "icon": badge.icon,
            }
            for badge in judge_badges
        ],
        "judges": Judge.objects.filter(challenge=challenge).count(),
    }


def impact_report(challenge: Challenge) -> dict:
    """Everything a sponsor, the municipality or the press would ask for."""

    board = Scoreboard(challenge)
    pairs = site_pairs(challenge)
    held = photo_hold_event_ids(challenge)
    teams = [team_summary(row) for row in board.rows]
    partners = []
    for team in board.teams:
        profile = getattr(team, "cleanup_team", None)
        if profile is None:
            continue
        partners.append(
            {
                "team_id": str(team.id),
                "team_name": team.name,
                "team_type": profile.get_team_type_display(),
                "school_name": profile.school_name,
                "community_partner": profile.community_partner,
            }
        )
    projects = [
        evidence_data(row)
        for row in Evidence.objects.filter(
            challenge=challenge,
            status=ReviewStatus.APPROVED,
            kind__in=(Evidence.Kind.LASTING, Evidence.Kind.COMMITMENT),
        ).select_related("team", "site", "media")
        if row.event_id not in held
    ]
    schools = sorted(
        {
            item["school_name"] or item["team_name"]
            for item in partners
            if item["school_name"] or item["team_type"] == "School"
        }
    )
    return {
        "challenge": challenge_data(challenge),
        "generated_at": iso(timezone.now()),
        "totals": board.totals(),
        "teams": teams,
        "partners": partners,
        "schools": schools,
        "community_partners": sorted(
            {item["community_partner"] for item in partners if item["community_partner"]}
        ),
        "sites": sites_data(challenge, pairs),
        "projects": projects,
        "gallery": gallery(challenge, pairs=pairs),
        "awards": provisional_awards(challenge, board),
        "sponsors": sponsors_data(challenge),
        "categories": [
            {"key": category.key, "name": category.name, "weight": money(category.weight)}
            for category in board.categories
        ],
    }


def certificates(challenge: Challenge, team: Participant) -> dict:
    """One certificate per person who checked in at a verified clean-up."""

    rows: dict = {}
    checkins = CheckIn.objects.filter(
        event__challenge=challenge,
        event__team=team,
        event__status=CleanupEvent.Status.VERIFIED,
        volunteer__erased_at__isnull=True,
    ).select_related("volunteer")
    for checkin in checkins:
        entry = rows.setdefault(
            checkin.volunteer_id,
            {"id": str(checkin.volunteer_id), "name": checkin.volunteer.name, "events": 0, "hours": 0.0},
        )
        entry["events"] += 1
        entry["hours"] = money(entry["hours"] + float(checkin.hours))
    competition = challenge.competition
    return {
        "competition": competition.name,
        "area": challenge.area,
        "team": team.name,
        "ends_on": iso(competition.ends_on),
        "people": sorted(rows.values(), key=lambda item: item["name"].lower()),
    }
