"""Scores, badges and trophies, worked out from verified records.

Nothing here trusts a number a team typed in. Participants count once an
organiser has verified the event they checked in at; kilograms count once the
weigh-in or buy-back slip is approved; a site counts once an approved before
photo and an approved after photo sit at the same spot.
"""

from __future__ import annotations

from collections import defaultdict
from decimal import ROUND_HALF_UP, Decimal
from math import asin, cos, radians, sin, sqrt

from django.db.models import Count, Sum

from apps.competitions.models import Participant, TeamAdmin

from .models import (
    Award,
    Badge,
    BadgeAward,
    BadgeVote,
    Challenge,
    CheckIn,
    CleanupEvent,
    CleanupSite,
    Evidence,
    JudgeScore,
    RecyclingEntry,
    ReviewStatus,
    ScoreCategory,
    TeamProfile,
    Volunteer,
)

ZERO = Decimal("0")
CENT = Decimal("0.01")

# Evidence kinds that feed a metric of the same name once approved.
EVIDENCE_METRICS = (
    Evidence.Kind.SOCIAL_POST,
    Evidence.Kind.HOUSEHOLD,
    Evidence.Kind.SCHOOL,
    Evidence.Kind.LASTING,
    Evidence.Kind.COMMITMENT,
)


def money(value) -> float:
    return float(Decimal(str(value or 0)).quantize(CENT, rounding=ROUND_HALF_UP))


def metres_between(lat1, lon1, lat2, lon2) -> float:
    """Great-circle distance between two GPS points, in metres."""

    lat1, lon1, lat2, lon2 = (radians(float(value)) for value in (lat1, lon1, lat2, lon2))
    half = sin((lat2 - lat1) / 2) ** 2 + cos(lat1) * cos(lat2) * sin((lon2 - lon1) / 2) ** 2
    return 2 * 6_371_000 * asin(sqrt(half))


def site_pairs(challenge: Challenge) -> dict:
    """For every site: the approved before and after photos that prove it was cleaned.

    A pair needs both photos approved, the after photo taken later than the
    before photo, and the two GPS points within `site_match_metres`.
    """

    photos = defaultdict(lambda: {"before": [], "after": []})
    rows = (
        Evidence.objects.filter(
            challenge=challenge,
            status=ReviewStatus.APPROVED,
            kind__in=(Evidence.Kind.BEFORE, Evidence.Kind.AFTER),
            site__isnull=False,
        )
        .select_related("media")
        .order_by("captured_at", "created_at")
    )
    for row in rows:
        photos[row.site_id][row.kind].append(row)

    pairs: dict = {}
    limit = challenge.site_match_metres or 0
    for site_id, group in photos.items():
        match = None
        for before in group["before"]:
            for after in reversed(group["after"]):
                if None in (before.latitude, before.longitude, after.latitude, after.longitude):
                    continue
                if not before.captured_at or not after.captured_at:
                    continue
                if after.captured_at <= before.captured_at:
                    continue
                distance = metres_between(
                    before.latitude, before.longitude, after.latitude, after.longitude
                )
                if distance <= limit:
                    match = {"before": before, "after": after, "distance_m": round(distance, 1)}
                    break
            if match:
                break
        pairs[site_id] = match
    return pairs


def collect_metrics(challenge: Challenge) -> dict:
    """{team id: {metric: Decimal}} from verified and approved records only."""

    metrics: dict = defaultdict(lambda: defaultdict(lambda: ZERO))

    people: dict = defaultdict(set)
    recruits: dict = defaultdict(set)
    young: dict = defaultdict(set)
    elders: dict = defaultdict(set)
    groups_at_event: dict = defaultdict(set)
    event_team: dict = {}
    checkins = CheckIn.objects.filter(
        event__challenge=challenge, event__status=CleanupEvent.Status.VERIFIED
    ).values_list(
        "event__team_id",
        "event_id",
        "volunteer_id",
        "volunteer__is_new_recruit",
        "volunteer__group",
        "volunteer__age_band",
        "hours",
    )
    for team_id, event_id, volunteer_id, is_recruit, group, age_band, hours in checkins:
        people[team_id].add(volunteer_id)
        if is_recruit:
            recruits[team_id].add(volunteer_id)
        if age_band == Volunteer.AgeBand.YOUNG:
            young[team_id].add(volunteer_id)
        elif age_band == Volunteer.AgeBand.ELDER:
            elders[team_id].add(volunteer_id)
        groups_at_event[event_id].add(group)
        event_team[event_id] = team_id
        metrics[team_id]["volunteer_hours"] += Decimal(hours or 0)
    for team_id, volunteers in people.items():
        metrics[team_id]["verified_participant"] = Decimal(len(volunteers))
    for team_id, volunteers in recruits.items():
        metrics[team_id]["new_recruit"] = Decimal(len(volunteers))
    for team_id, volunteers in young.items():
        metrics[team_id]["young_participant"] = Decimal(len(volunteers))
    for team_id, volunteers in elders.items():
        metrics[team_id]["elder_participant"] = Decimal(len(volunteers))
    for event_id, groups in groups_at_event.items():
        if Volunteer.Group.LEARNER in groups and Volunteer.Group.RESIDENT in groups:
            metrics[event_team[event_id]]["mixed_turnout"] += 1

    events = CleanupEvent.objects.filter(
        challenge=challenge, status=CleanupEvent.Status.VERIFIED
    ).values_list("team_id", "is_joint", "ward_support")
    for team_id, is_joint, ward_support in events:
        metrics[team_id]["verified_event"] += 1
        if is_joint:
            metrics[team_id]["joint_event"] += 1
        if ward_support:
            metrics[team_id]["ward_support"] += 1

    profiles = TeamProfile.objects.filter(
        participant__competition=challenge.competition_id
    ).values_list("participant_id", "school_name", "community_partner", "team_type")
    for team_id, school, partner, team_type in profiles:
        has_school = bool(school.strip()) or team_type == TeamProfile.TeamType.SCHOOL
        has_partner = bool(partner.strip())
        # A partnership on paper is not enough: the two must have cleaned together.
        if has_school and has_partner and metrics[team_id]["joint_event"] > 0:
            metrics[team_id]["partnership"] = Decimal(1)

    recycled = (
        RecyclingEntry.objects.filter(challenge=challenge, status=ReviewStatus.APPROVED)
        .values("team_id", "material", "is_sorted")
        .annotate(total=Sum("kg"))
    )
    for row in recycled:
        team = metrics[row["team_id"]]
        team["recycled_kg"] += row["total"]
        team[f"material:{row['material']}"] += row["total"]
        if row["is_sorted"]:
            team["sorted_kg"] += row["total"]

    evidence = (
        Evidence.objects.filter(
            challenge=challenge, status=ReviewStatus.APPROVED, kind__in=EVIDENCE_METRICS
        )
        .values("team_id", "kind")
        .annotate(total=Sum("quantity"), rows=Count("id"))
    )
    for row in evidence:
        kind = row["kind"]
        if kind == Evidence.Kind.SOCIAL_POST:
            value = Decimal(row["rows"])
        elif kind == Evidence.Kind.COMMITMENT:
            value = Decimal(1)
        else:
            value = row["total"] or ZERO
        metrics[row["team_id"]][kind] = value

    filed = (
        Evidence.objects.filter(
            challenge=challenge,
            status=ReviewStatus.APPROVED,
            kind=Evidence.Kind.OTHER,
            category__isnull=False,
        )
        .values("team_id", "category_id")
        .annotate(total=Sum("quantity"))
    )
    for row in filed:
        metrics[row["team_id"]][f"category_evidence:{row['category_id']}"] = row["total"] or ZERO

    pairs = site_pairs(challenge)
    for site_id, team_id in CleanupSite.objects.filter(challenge=challenge).values_list(
        "id", "team_id"
    ):
        if pairs.get(site_id):
            metrics[team_id]["site_cleaned"] += 1

    return metrics


def metric_value(team_metrics: dict, metric: str, category_id=None) -> Decimal:
    if metric == "category_evidence":
        return team_metrics.get(f"category_evidence:{category_id}", ZERO)
    return team_metrics.get(metric, ZERO)


class Scoreboard:
    """One pass over a challenge: metrics, category scores, totals, ranks, badges."""

    def __init__(self, challenge: Challenge):
        self.challenge = challenge
        self.teams = list(
            Participant.objects.filter(
                competition=challenge.competition_id,
                kind=Participant.Kind.TEAM,
                is_active=True,
            ).select_related("cleanup_team")
        )
        self.categories = list(
            ScoreCategory.objects.filter(challenge=challenge, is_active=True).prefetch_related(
                "rules", "thresholds"
            )
        )
        self.metrics = collect_metrics(challenge)
        self._judge_rows = self._load_judge_scores()
        self.rows = self._score()

    def _load_judge_scores(self) -> dict:
        rows: dict = defaultdict(list)
        for score in JudgeScore.objects.filter(challenge=self.challenge):
            rows[(score.team_id, score.category_id)].append(score)
        return rows

    def _raw(self, category: ScoreCategory, team_id) -> tuple[Decimal, list[dict]]:
        team_metrics = self.metrics.get(team_id, {})
        total = ZERO
        lines: list[dict] = []
        for rule in category.rules.all():
            if not rule.is_active:
                continue
            count = metric_value(team_metrics, rule.metric, category.id)
            points = count * rule.points
            capped = rule.points_cap is not None and points > rule.points_cap
            if capped:
                points = rule.points_cap
            total += points
            lines.append(
                {
                    "label": rule.label,
                    "count": money(count),
                    "points": money(points),
                    "bonus": False,
                    "capped": capped,
                }
            )
        for threshold in category.thresholds.all():
            reached = metric_value(team_metrics, threshold.metric, category.id) >= threshold.value
            if reached and threshold.bonus_points:
                total += threshold.bonus_points
                lines.append(
                    {
                        "label": f"Bonus for reaching {threshold.value.normalize():f}",
                        "count": 1,
                        "points": money(threshold.bonus_points),
                        "bonus": True,
                    }
                )
        return total, lines

    def _judged(self, category: ScoreCategory, team_id) -> tuple[Decimal, list[dict], int]:
        scores = self._judge_rows.get((team_id, category.id), [])
        maximum = sum(Decimal(str(item.get("max") or 0)) for item in category.rubric or [])
        if not scores or maximum <= 0:
            return ZERO, [], 0
        share = sum(score.total for score in scores) / (maximum * len(scores))
        lines = [
            {
                "label": f"Average of {len(scores)} judge{'s' if len(scores) != 1 else ''}",
                "count": money(share * 100),
                "points": money(share * category.weight),
                "bonus": False,
            }
        ]
        return share, lines, len(scores)

    def _score(self) -> list[dict]:
        raw: dict = {}
        detail: dict = {}
        for category in self.categories:
            for team in self.teams:
                if category.kind == ScoreCategory.Kind.JUDGED:
                    share, lines, judges = self._judged(category, team.id)
                    raw[(category.id, team.id)] = share
                    detail[(category.id, team.id)] = {"lines": lines, "judges": judges}
                else:
                    points, lines = self._raw(category, team.id)
                    raw[(category.id, team.id)] = points
                    detail[(category.id, team.id)] = {"lines": lines, "judges": 0}

        best = {
            category.id: max((raw[(category.id, team.id)] for team in self.teams), default=ZERO)
            for category in self.categories
        }

        rows = []
        for team in self.teams:
            categories = {}
            total = ZERO
            for category in self.categories:
                value = raw[(category.id, team.id)]
                if category.kind == ScoreCategory.Kind.JUDGED:
                    score = value * category.weight
                elif category.scaling == ScoreCategory.Scaling.DIRECT:
                    score = value
                else:
                    top = best[category.id]
                    score = category.weight * value / top if top > 0 else ZERO
                total += score
                categories[category.key] = {
                    "raw": money(value if category.kind != ScoreCategory.Kind.JUDGED else value * 100),
                    "score": money(score),
                    **detail[(category.id, team.id)],
                }
            profile = getattr(team, "cleanup_team", None)
            team_metrics = self.metrics.get(team.id, {})
            rows.append(
                {
                    "team_id": str(team.id),
                    "name": team.name,
                    "logo_url": team.logo_url,
                    "team_type": profile.team_type if profile else "",
                    "total": money(total),
                    "rank": 0,
                    "categories": categories,
                    "metrics": {
                        key: money(value)
                        for key, value in team_metrics.items()
                        if not key.startswith("category_evidence:")
                    },
                }
            )
        rows.sort(key=lambda row: (-row["total"], row["name"].lower()))
        previous = None
        for index, row in enumerate(rows, start=1):
            row["rank"] = rows[index - 2]["rank"] if previous == row["total"] else index
            previous = row["total"]
        return rows

    # -- views of the board ------------------------------------------------

    def row_for(self, team_id) -> dict | None:
        key = str(team_id)
        return next((row for row in self.rows if row["team_id"] == key), None)

    def category_table(self, category_key: str) -> list[dict]:
        rows = [
            {
                "team_id": row["team_id"],
                "name": row["name"],
                "logo_url": row["logo_url"],
                "score": row["categories"][category_key]["score"],
                "raw": row["categories"][category_key]["raw"],
            }
            for row in self.rows
            if category_key in row["categories"]
        ]
        rows.sort(key=lambda row: (-row["score"], row["name"].lower()))
        previous = None
        for index, row in enumerate(rows, start=1):
            row["rank"] = rows[index - 2]["rank"] if previous == row["score"] else index
            previous = row["score"]
        return rows

    def totals(self) -> dict:
        def summed(metric: str) -> Decimal:
            return sum((team.get(metric, ZERO) for team in self.metrics.values()), ZERO)

        materials = []
        for item in self.challenge.materials or []:
            materials.append(
                {
                    "key": item["key"],
                    "label": item.get("label") or item["key"],
                    "kg": money(summed(f"material:{item['key']}")),
                }
            )
        return {
            "participants": int(summed("verified_participant")),
            "recycled_kg": money(summed("recycled_kg")),
            "sites": int(summed("site_cleaned")),
            "hours": money(summed("volunteer_hours")),
            "events": int(summed("verified_event")),
            "teams": len(self.teams),
            "materials": materials,
        }

    def earned_badges(self) -> dict:
        """{team id: [Badge]} for every badge a team currently qualifies for."""

        badges = list(Badge.objects.filter(challenge=self.challenge))
        blocked = {team.id: {team.managed_by_id} for team in self.teams}
        for team_id, user_id in TeamAdmin.objects.filter(participant_id__in=blocked).values_list(
            "participant_id", "user_id"
        ):
            blocked[team_id].add(user_id)
        tallies: dict = defaultdict(lambda: [0, 0])
        for vote in BadgeVote.objects.filter(badge__challenge=self.challenge):
            if vote.judge_id in blocked.get(vote.team_id, ()):
                continue
            tallies[(vote.badge_id, vote.team_id)][0 if vote.awarded else 1] += 1
        unlocks: dict = defaultdict(list)
        for category in self.categories:
            for threshold in category.thresholds.all():
                if threshold.badge_id:
                    unlocks[threshold.badge_id].append((threshold, category.id))
        earned: dict = defaultdict(list)
        for team in self.teams:
            team_metrics = self.metrics.get(team.id, {})
            for badge in badges:
                if badge.awarded_by == Badge.AwardedBy.JUDGES:
                    yes, no = tallies.get((badge.id, team.id), (0, 0))
                    if yes > no:
                        earned[team.id].append(badge)
                    continue
                own = bool(badge.metric) and metric_value(team_metrics, badge.metric) >= badge.value > 0
                unlocked = any(
                    metric_value(team_metrics, threshold.metric, category_id) >= threshold.value
                    for threshold, category_id in unlocks.get(badge.id, [])
                )
                if own or unlocked:
                    earned[team.id].append(badge)
        return earned


def sync_badges(challenge: Challenge, board: Scoreboard | None = None) -> list[BadgeAward]:
    """Store newly earned badges and drop any whose evidence was later rejected."""

    board = board or Scoreboard(challenge)
    earned = board.earned_badges()
    wanted = {(badge.id, team_id) for team_id, badges in earned.items() for badge in badges}
    current = {
        (award.badge_id, award.team_id): award
        for award in BadgeAward.objects.filter(badge__challenge=challenge)
    }
    for key, award in current.items():
        if key not in wanted:
            award.delete()
    created = []
    for badge_id, team_id in wanted:
        if (badge_id, team_id) not in current:
            created.append(BadgeAward.objects.create(badge_id=badge_id, team_id=team_id))
    return created


def stretch_target(targets: list, current: float) -> float | None:
    """The next target above the live total. Past the last one it keeps doubling."""

    steps = sorted(float(value) for value in targets or [] if float(value) > 0)
    if not steps:
        return None
    for step in steps:
        if current < step:
            return step
    target = steps[-1]
    while target <= current:
        target *= 2
    return target


def provisional_awards(challenge: Challenge, board: Scoreboard) -> list[dict]:
    """Who holds each trophy. Stored winners are used once results are final."""

    names = {row["team_id"]: row["name"] for row in board.rows}
    rows = []
    for award in Award.objects.filter(challenge=challenge).select_related("category", "winner"):
        winner_id, value, tied = None, None, False
        if challenge.results_final:
            winner_id = str(award.winner_id) if award.winner_id else None
            value = money(award.winning_value) if award.winning_value is not None else None
        else:
            if award.basis == Award.Basis.TOTAL:
                ranked = [(row["total"], row["team_id"]) for row in board.rows]
            elif award.basis == Award.Basis.CATEGORY and award.category_id:
                key = award.category.key
                ranked = [
                    (row["categories"].get(key, {}).get("score", 0), row["team_id"])
                    for row in board.rows
                ]
            else:
                ranked = [(row["metrics"].get(award.metric, 0), row["team_id"]) for row in board.rows]
            ranked = sorted((item for item in ranked if item[0] > 0), key=lambda item: -item[0])
            if ranked:
                value, winner_id = ranked[0]
                tied = len(ranked) > 1 and ranked[1][0] == value
        rows.append(
            {
                "id": str(award.id),
                "key": award.key,
                "name": award.name,
                "description": award.description,
                "basis": award.basis,
                "winner_id": winner_id,
                "winner_name": names.get(winner_id) or (award.winner.name if award.winner else None),
                "value": value,
                "tied": tied,
                "final": challenge.results_final,
            }
        )
    return rows
