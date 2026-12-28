"""Staged, weighted results for custom competitions.

A custom competition may define ordered `ScoringStage` rows. Each stage ranks
entrants one way (criteria, a public vote, a judging panel or match results)
and produces a score out of 100 for every eligible entrant. The final table is
the weighted average of those stage scores.

Normalisation, so that no single component drowns out another:

* Criteria — each criterion's total as a percentage of the highest total any
  entrant has on that criterion, then a weighted average across criteria
  (``criteria_weights``, default 1 each). A criterion nobody has scored on yet
  is left out until someone does.
* Vote — an entrant's votes as a percentage of the leading vote count.
* Panel — each judge's card as a percentage of the card's range
  (``(mark - min) / (max - min)``, weighted per criterion), then rolled up
  across judges by mean, sum, or mean after dropping the highest and lowest.
  With several entries, an entrant's best entry counts.
* Matches — league points as a percentage of the leader's points.

Final = Σ(stage weight × stage score) / Σ(stage weights). A component with no
data (no votes yet, nobody scored) is 0 for everyone, never a division by zero.
Entrants level on the final score share a position.

Boards with no scoring stages keep their existing table. Setting
``settings_json.blend_weights = {"criteria": 70, "votes": 30}`` on a
criteria + voting board builds the same weighted view from two implicit stages.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal

from django.db.models import Sum

from .models import (
    Competition,
    Entry,
    JudgeScore,
    Participant,
    ScoringCategory,
    ScoringStage,
    StageResultOverride,
    Vote,
    VotingRound,
)

ZERO = Decimal("0")
HUNDRED = Decimal("100")
TWO_PLACES = Decimal("0.01")

FORMULA = (
    "Each stage scores every entrant out of 100. Criteria: each criterion's total "
    "÷ the top total on that criterion. Votes: votes ÷ the leading vote count. "
    "Judges: each card's marks ÷ the card's maximum, combined across judges. "
    "Final score = Σ(stage weight × stage score) ÷ Σ(stage weights)."
)


def _q(value: Decimal) -> Decimal:
    return value.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def _dec(value, default: Decimal = ZERO) -> Decimal:
    try:
        return Decimal(str(value))
    except Exception:
        return default


@dataclass
class StageView:
    """A stage as the engine sees it: a saved row or an implicit blend component."""

    key: str
    name: str
    mode: str
    weight: Decimal
    status: str
    row: ScoringStage | None = None
    category_ids: set[str] | None = None
    round_ids: set[str] | None = None


@dataclass
class StageResult:
    percent: dict[str, Decimal] = field(default_factory=dict)
    raw: dict[str, Decimal] = field(default_factory=dict)
    detail: dict[str, dict] = field(default_factory=dict)
    withheld: bool = False
    complete: bool = True


# --- Configuration ------------------------------------------------------------


def blend_weights(competition: Competition) -> dict[str, Decimal] | None:
    raw = (competition.settings_json or {}).get("blend_weights")
    if not isinstance(raw, dict):
        return None
    criteria = _dec(raw.get("criteria"))
    votes = _dec(raw.get("votes"))
    if criteria < 0 or votes < 0 or criteria + votes <= 0:
        return None
    return {"criteria": criteria, "votes": votes}


def vote_category_ids(competition: Competition) -> set[str]:
    """Measures fed by ballots; criteria components leave them out to avoid double counting."""

    return {
        str(pk)
        for pk in VotingRound.objects.filter(competition=competition).values_list(
            "category_id", flat=True
        )
    }


def stage_views(competition: Competition) -> list[StageView]:
    rows = list(
        ScoringStage.objects.filter(competition=competition).prefetch_related("categories")
    )
    if rows:
        return [
            StageView(
                key=str(row.id),
                name=row.name,
                mode=row.mode,
                weight=_dec(row.weight),
                status=row.status,
                row=row,
                category_ids={str(c.id) for c in row.categories.all()} or None,
            )
            for row in rows
        ]
    weights = blend_weights(competition)
    if not weights:
        return []
    return [
        StageView(
            key="criteria", name="Criteria", mode=ScoringStage.Mode.CRITERIA,
            weight=weights["criteria"], status=ScoringStage.Status.OPEN,
        ),
        StageView(
            key="votes", name="Public vote", mode=ScoringStage.Mode.VOTE,
            weight=weights["votes"], status=ScoringStage.Status.OPEN,
        ),
    ]


def is_staged(competition: Competition) -> bool:
    return bool(stage_views(competition))


# --- Eligibility --------------------------------------------------------------


def eligible_participant_ids(stage: ScoringStage) -> set[str]:
    """Entrants who may take part in this stage.

    Everyone active, unless an earlier closed stage sends only its top
    `advances_count` through; the nearest such stage decides.
    """

    active = {
        str(pk)
        for pk in Participant.objects.filter(
            competition_id=stage.competition_id, is_active=True
        ).values_list("id", flat=True)
    }
    earlier = (
        ScoringStage.objects.filter(
            competition_id=stage.competition_id,
            display_order__lt=stage.display_order,
            advances_count__gt=0,
            status=ScoringStage.Status.CLOSED,
        )
        .order_by("-display_order")
        .first()
    )
    if earlier is None or not earlier.advanced_participant_ids:
        return active
    return active & {str(pk) for pk in earlier.advanced_participant_ids}


def advancing_ids(stage: ScoringStage, percent: dict[str, Decimal]) -> list[str]:
    """Top `advances_count` by stage score; entrants tied on the cut-off all go through."""

    if stage.advances_count <= 0 or not percent:
        return sorted(percent)
    ordered = sorted(percent.items(), key=lambda item: (-item[1], item[0]))
    if len(ordered) <= stage.advances_count:
        return [pid for pid, _ in ordered]
    cutoff = ordered[stage.advances_count - 1][1]
    return [pid for pid, score in ordered if score >= cutoff]


# --- Components ---------------------------------------------------------------


def _criteria(competition: Competition, view: StageView, eligible: set[str]) -> StageResult:
    from apps.fixtures.counted import counted_statuses
    from apps.fixtures.models import ScoreEvent

    excluded = vote_category_ids(competition)
    categories = ScoringCategory.objects.filter(competition=competition, affects_score=True)
    if view.category_ids:
        categories = categories.filter(id__in=view.category_ids)
    else:
        categories = categories.exclude(id__in=excluded)
    categories = list(categories)
    weights_cfg = (view.row.criteria_weights if view.row else {}) or {}
    events = ScoreEvent.objects.filter(
        fixture__competition=competition,
        fixture__status__in=counted_statuses(competition),
        scoring_category__in=categories,
        review_status=ScoreEvent.ReviewStatus.APPROVED,
    ).select_related("scoring_category", "side")
    totals: dict[str, dict[str, Decimal]] = defaultdict(lambda: defaultdict(lambda: ZERO))
    for event in events:
        pid = str(event.side.participant_id)
        if pid in eligible:
            totals[str(event.scoring_category_id)][pid] += event.points

    result = StageResult()
    weight_sum = ZERO
    weighted: dict[str, Decimal] = defaultdict(lambda: ZERO)
    for category in categories:
        weight = max(_dec(weights_cfg.get(category.code), Decimal("1")), ZERO)
        per = totals.get(str(category.id), {})
        top = max((value for value in per.values() if value > 0), default=ZERO)
        if weight == 0 or top == 0:
            # Nobody has scored on it yet, so it has no maximum to measure against.
            continue
        weight_sum += weight
        for pid in eligible:
            value = per.get(pid, ZERO)
            share = max(value, ZERO) / top * HUNDRED
            weighted[pid] += share * weight
            result.raw[pid] = result.raw.get(pid, ZERO) + value
            result.detail.setdefault(pid, {"criteria": []})["criteria"].append(
                {"code": category.code, "name": category.name, "total": str(value),
                 "percent": str(_q(share)), "weight": str(weight)}
            )
    for pid in eligible:
        result.percent[pid] = _q(weighted[pid] / weight_sum) if weight_sum > 0 else ZERO
    return result


def _votes(
    competition: Competition, view: StageView, eligible: set[str], *, include_open: bool
) -> StageResult:
    rounds = VotingRound.objects.filter(competition=competition)
    if view.row is not None:
        rounds = rounds.filter(scoring_stage=view.row)
    if not include_open:
        rounds = rounds.filter(status=VotingRound.Status.CLOSED)
    counts = {
        str(row["participant_id"]): _dec(row["votes"])
        for row in Vote.objects.filter(round__in=rounds)
        .values("participant_id")
        .annotate(votes=Sum("quantity"))
    }
    result = StageResult()
    top = max((counts.get(pid, ZERO) for pid in eligible), default=ZERO)
    for pid in eligible:
        votes = counts.get(pid, ZERO)
        result.raw[pid] = votes
        result.percent[pid] = _q(votes / top * HUNDRED) if top > 0 else ZERO
        result.detail[pid] = {"votes": int(votes), "leader_votes": int(top)}
    open_rounds = VotingRound.objects.filter(
        competition=competition, status=VotingRound.Status.OPEN
    )
    if view.row is not None:
        open_rounds = open_rounds.filter(scoring_stage=view.row)
    result.complete = not open_rounds.exists()
    return result


def card_percent(scorecard: list[dict], marks: dict) -> Decimal:
    """One judge's card as a percentage of its range, weighted per criterion."""

    weight_sum = ZERO
    total = ZERO
    for item in scorecard:
        low = _dec(item.get("min"), ZERO)
        high = _dec(item.get("max"), Decimal("10"))
        weight = max(_dec(item.get("weight"), Decimal("1")), ZERO)
        if high <= low or weight == 0:
            continue
        mark = _dec(marks.get(item.get("key")), low)
        mark = min(max(mark, low), high)
        total += (mark - low) / (high - low) * weight
        weight_sum += weight
    return total / weight_sum * HUNDRED if weight_sum > 0 else ZERO


def rollup(values: list[Decimal], method: str) -> Decimal:
    """Combine judges' percentages. Sum is reported as the mean so stages stay out of 100."""

    if not values:
        return ZERO
    ordered = sorted(values)
    if method == ScoringStage.Rollup.TRIMMED and len(ordered) >= 3:
        ordered = ordered[1:-1]
    return sum(ordered, ZERO) / len(ordered)


def _panel(stage: ScoringStage, eligible: set[str]) -> StageResult:
    scorecard = list(stage.scorecard or [])
    cards = JudgeScore.objects.filter(stage=stage, participant_id__in=eligible)
    per_target: dict[tuple[str, str], list[Decimal]] = defaultdict(list)
    raw_target: dict[tuple[str, str], Decimal] = defaultdict(lambda: ZERO)
    for card in cards:
        target = (str(card.participant_id), str(card.entry_id or ""))
        per_target[target].append(card_percent(scorecard, card.marks or {}))
        raw_target[target] += sum((_dec(v) for v in (card.marks or {}).values()), ZERO)

    best: dict[str, tuple[Decimal, str, int]] = {}
    for (pid, entry_id), values in per_target.items():
        score = rollup(values, stage.rollup)
        if pid not in best or score > best[pid][0]:
            best[pid] = (score, entry_id, len(values))
    result = StageResult()
    for pid in eligible:
        score, entry_id, judged = best.get(pid, (ZERO, "", 0))
        result.percent[pid] = _q(score)
        raw = raw_target.get((pid, entry_id), ZERO)
        if stage.rollup != ScoringStage.Rollup.SUM and judged:
            raw = raw / judged
        result.raw[pid] = _q(raw)
        result.detail[pid] = {"judged_by": judged, "entry_id": entry_id or None}
    result.complete = judging_progress(stage)["complete"]
    return result


def _matches(stage: ScoringStage, eligible: set[str]) -> StageResult:
    from apps.standings.services import compute_standings

    rows = compute_standings(stage.competition, stage.fixture_stage)
    points = {str(row.participant_id): _dec(row.points) for row in rows}
    top = max((points.get(pid, ZERO) for pid in eligible), default=ZERO)
    result = StageResult()
    for pid in eligible:
        value = points.get(pid, ZERO)
        result.raw[pid] = value
        result.percent[pid] = _q(max(value, ZERO) / top * HUNDRED) if top > 0 else ZERO
    return result


def stage_result(
    competition: Competition, view: StageView, *, include_open: bool = False
) -> StageResult:
    eligible = (
        eligible_participant_ids(view.row)
        if view.row is not None
        else {
            str(pk)
            for pk in Participant.objects.filter(
                competition=competition, is_active=True
            ).values_list("id", flat=True)
        }
    )
    if view.row is not None and view.row.status == ScoringStage.Status.UPCOMING and not include_open:
        return StageResult(percent=dict.fromkeys(eligible, ZERO), withheld=True, complete=False)
    if view.mode == ScoringStage.Mode.VOTE:
        result = _votes(competition, view, eligible, include_open=include_open)
    elif view.mode == ScoringStage.Mode.PANEL and view.row is not None:
        if view.row.status != ScoringStage.Status.CLOSED and not include_open:
            # Panel marks stay private until judging closes.
            return StageResult(percent=dict.fromkeys(eligible, ZERO), withheld=True, complete=False)
        result = _panel(view.row, eligible)
    elif view.mode == ScoringStage.Mode.MATCHES and view.row is not None:
        result = _matches(view.row, eligible)
    else:
        result = _criteria(competition, view, eligible)
    if view.row is not None:
        _apply_overrides(view.row, result)
    return result


def _apply_overrides(stage: ScoringStage, result: StageResult) -> None:
    latest: dict[str, StageResultOverride] = {}
    for row in StageResultOverride.objects.filter(stage=stage).order_by("created_at"):
        latest[str(row.participant_id)] = row
    for pid, row in latest.items():
        if pid not in result.percent or row.percent is None:
            continue
        result.percent[pid] = _q(_dec(row.percent))
        result.detail.setdefault(pid, {})["override"] = {
            "percent": str(row.percent), "note": row.note,
        }


# --- Judging status -------------------------------------------------------------


def judging_targets(stage: ScoringStage) -> list[tuple[Participant, Entry | None]]:
    """What judges score: approved entries when the board takes submissions, else entrants."""

    eligible = eligible_participant_ids(stage)
    if entry_type(stage.competition) != "none":
        entries = (
            Entry.objects.filter(
                competition_id=stage.competition_id,
                status=Entry.Status.APPROVED,
                participant_id__in=eligible,
            )
            .select_related("participant", "media")
            .order_by("number")
        )
        return [(entry.participant, entry) for entry in entries]
    participants = Participant.objects.filter(id__in=eligible).order_by("name")
    return [(participant, None) for participant in participants]


def judging_progress(stage: ScoringStage) -> dict:
    targets = judging_targets(stage)
    judges = list(stage.judges.values_list("user_id", flat=True))
    expected = len(targets) * len(judges)
    done = JudgeScore.objects.filter(stage=stage, judge_id__in=judges).count() if judges else 0
    per_judge = {
        str(user_id): JudgeScore.objects.filter(stage=stage, judge_id=user_id).count()
        for user_id in judges
    }
    return {
        "targets": len(targets),
        "judges": len(judges),
        "expected": expected,
        "submitted": done,
        "complete": expected > 0 and done >= expected,
        "per_judge": per_judge,
    }


# --- Final table --------------------------------------------------------------


def entry_type(competition: Competition) -> str:
    raw = (competition.settings_json or {}).get("entry_type") or "none"
    return raw if raw in {"image", "video", "audio", "text", "link"} else "none"


def contest_results(competition: Competition, *, include_open: bool = False) -> dict:
    views = stage_views(competition)
    participants = list(
        Participant.objects.filter(competition=competition, is_active=True).order_by("name")
    )
    weight_total = sum((view.weight for view in views), ZERO)
    stages_out = []
    results: list[tuple[StageView, StageResult]] = []
    for view in views:
        result = stage_result(competition, view, include_open=include_open)
        results.append((view, result))
        stages_out.append(
            {
                "key": view.key,
                "id": str(view.row.id) if view.row else None,
                "name": view.name,
                "mode": view.mode,
                "status": view.status,
                "weight": str(view.weight),
                "share": str(_q(view.weight / weight_total * HUNDRED)) if weight_total > 0 else "0.00",
                "withheld": result.withheld,
                "complete": result.complete,
            }
        )

    rows = []
    for participant in participants:
        pid = str(participant.id)
        total = ZERO
        parts = []
        for view, result in results:
            percent = result.percent.get(pid)
            eligible = percent is not None
            percent = percent or ZERO
            contribution = (view.weight * percent / weight_total) if weight_total > 0 else ZERO
            total += contribution
            parts.append(
                {
                    "stage": view.key,
                    "eligible": eligible,
                    "percent": None if result.withheld else str(percent),
                    "contribution": None if result.withheld else str(_q(contribution)),
                    "raw": None if result.withheld else str(result.raw.get(pid, ZERO)),
                    "detail": {} if result.withheld else result.detail.get(pid, {}),
                }
            )
        rows.append(
            {
                "participant_id": pid,
                "participant_name": participant.name,
                "logo_url": participant.logo_url,
                "score": str(_q(total)),
                "stages": parts,
            }
        )

    rows.sort(key=lambda row: (-_dec(row["score"]), row["participant_name"].lower()))
    previous = None
    position = 0
    for index, row in enumerate(rows, start=1):
        if row["score"] != previous:
            position = index
            previous = row["score"]
        row["position"] = position
    return {
        "competition_id": str(competition.id),
        "staged": bool(views),
        "implicit": bool(views) and views[0].row is None,
        "preview": include_open,
        "formula": FORMULA,
        "stages": stages_out,
        "rows": rows,
    }


def close_stage(stage: ScoringStage) -> list[str]:
    """Snapshot who advances; called when an admin closes the stage."""

    view = StageView(
        key=str(stage.id), name=stage.name, mode=stage.mode, weight=_dec(stage.weight),
        status=ScoringStage.Status.CLOSED, row=stage,
        category_ids={str(c.id) for c in stage.categories.all()} or None,
    )
    result = stage_result(stage.competition, view, include_open=True)
    return advancing_ids(stage, result.percent)


def blind_label(entry: Entry) -> str:
    """Entry A, B … Z, AA … — stable because entry numbers never change."""

    number = max(int(entry.number), 1)
    letters = ""
    while number > 0:
        number, remainder = divmod(number - 1, 26)
        letters = chr(65 + remainder) + letters
    return f"Entry {letters}"
