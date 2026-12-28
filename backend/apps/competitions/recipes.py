"""Custom-kind starting points: a suggested shape for common creative contests.

Each recipe is an ordinary preset (``kind: "custom"``, scoring editable) with a
``recipe`` block that `apply_preset` copies onto the competition once: contest
settings (entry type, voting) and the scoring stages. Organisers edit all of it
in Setup afterwards.
"""

from __future__ import annotations


def _card(*labels: str, top: int = 10) -> list[dict]:
    return [{"label": label, "min": 0, "max": top, "weight": 1} for label in labels]


def _recipe(
    *,
    key: str,
    label: str,
    icon: str,
    description: str,
    participant_type: str = "individual",
    score_types: list[dict] | None = None,
    settings: dict,
    stages: list[dict],
    aliases: list[str],
) -> dict:
    return {
        "label": label,
        "icon": icon,
        "description": description,
        "sport": "",
        "kind": "custom",
        "family": "custom",
        "family_label": "Custom",
        "variant": key,
        "variant_label": label,
        "format": "freeform",
        "contest_type": "accumulation",
        "participant_type": participant_type,
        "participant_types": [participant_type],
        "formats_allowed": ["league"],
        "score_types": score_types or [],
        "match_structure": [],
        "win_condition": "highest_total",
        "draw_allowed": True,
        "draw_resolution": "replay",
        "league_points": {"win": 0, "draw": 0, "loss": 0},
        "tiebreakers": ["points", "score_for"],
        "accumulation_ranking": "highest_first",
        "locked": False,
        "table_mode": "points",
        "search_aliases": aliases,
        "rules": [],
        "recipe": {"settings": settings, "stages": stages},
    }


PUBLIC_VOTE = {"votes_per_member": 1, "visibility": "visible", "open_to": "public"}

RECIPES: dict[str, dict] = {
    "recipe_best_photo": _recipe(
        key="recipe_best_photo",
        label="Best photo",
        icon="camera-outline",
        description=(
            "Entrants upload a photo. A blind judging panel scores composition, "
            "creativity and technique; the top 10 go to a public vote. "
            "Final table: judges 70%, public 30%."
        ),
        settings={"entry_type": "image", "entries_per_entrant": 1, "entry_moderation": True},
        stages=[
            {
                "name": "Judges' round", "mode": "panel", "weight": 70, "advances_count": 10,
                "blind": True, "rollup": "mean",
                "scorecard": _card("Composition", "Creativity", "Technique"),
            },
            {"name": "Public vote", "mode": "vote", "weight": 30, "voting": PUBLIC_VOTE},
        ],
        aliases=["photo", "photography", "best photo", "picture contest"],
    ),
    "recipe_pitch_contest": _recipe(
        key="recipe_pitch_contest",
        label="Pitch contest",
        icon="mic-outline",
        description=(
            "Teams submit a pitch video. Judges score problem, solution, market and "
            "delivery, then the audience picks a favourite. Judges 80%, audience 20%."
        ),
        participant_type="team",
        settings={"entry_type": "video", "entries_per_entrant": 1, "entry_moderation": True},
        stages=[
            {
                "name": "Pitch panel", "mode": "panel", "weight": 80, "rollup": "trimmed",
                "scorecard": _card("Problem", "Solution", "Market", "Delivery"),
            },
            {"name": "Audience favourite", "mode": "vote", "weight": 20,
             "voting": {"votes_per_member": 1, "visibility": "secret", "open_to": "members"}},
        ],
        aliases=["pitch", "startup", "dragons den", "shark tank"],
    ),
    "recipe_bake_off": _recipe(
        key="recipe_bake_off",
        label="Bake-off",
        icon="cafe-outline",
        description=(
            "Bakers post a photo of their bake. A blind panel tastes and scores taste, "
            "appearance and creativity. The panel decides 100%."
        ),
        settings={"entry_type": "image", "entries_per_entrant": 1, "entry_moderation": False},
        stages=[
            {
                "name": "Judging", "mode": "panel", "weight": 100, "blind": True,
                "rollup": "mean", "scorecard": _card("Taste", "Appearance", "Creativity"),
            },
        ],
        aliases=["bake off", "baking", "cooking", "cake"],
    ),
    "recipe_hackathon": _recipe(
        key="recipe_hackathon",
        label="Hackathon",
        icon="code-slash-outline",
        description=(
            "Teams submit a project link. Judges score innovation, technical depth, "
            "impact and the demo; participants vote for a people's choice. "
            "Judges 75%, people's choice 25%."
        ),
        participant_type="team",
        settings={"entry_type": "link", "entries_per_entrant": 1, "entry_moderation": True},
        stages=[
            {
                "name": "Demo judging", "mode": "panel", "weight": 75, "rollup": "mean",
                "scorecard": _card("Innovation", "Technical depth", "Impact", "Demo"),
            },
            {"name": "People's choice", "mode": "vote", "weight": 25,
             "voting": {"votes_per_member": 3, "visibility": "secret", "open_to": "members"}},
        ],
        aliases=["hackathon", "hack day", "code jam", "game jam"],
    ),
    "recipe_house_points": _recipe(
        key="recipe_house_points",
        label="School house points",
        icon="school-outline",
        description=(
            "Houses earn points for merits, sport, academics and service, and lose "
            "them for detentions. One points board, highest total wins."
        ),
        participant_type="team",
        score_types=[
            {"key": "merit", "label": "Merit", "value": 1, "affects_score": True},
            {"key": "sport-win", "label": "Sport win", "value": 5, "affects_score": True},
            {"key": "academic-award", "label": "Academic award", "value": 3, "affects_score": True},
            {"key": "service", "label": "Community service", "value": 2, "affects_score": True},
            {"key": "detention", "label": "Detention", "value": 1, "affects_score": True,
             "is_deduction": True},
        ],
        settings={"entry_type": "none", "score_all_on_criterion": True},
        stages=[],
        aliases=["house points", "school", "houses", "merits"],
    ),
    "recipe_creator_vote_race": _recipe(
        key="recipe_creator_vote_race",
        label="Creator vote race",
        icon="flame-outline",
        description=(
            "Creators post a video and the public votes over three rounds. The top 8 "
            "reach round 2, the top 3 reach the final. Rounds count 20%, 30% and 50%."
        ),
        settings={
            "entry_type": "video",
            "entries_per_entrant": 1,
            "entry_moderation": True,
            "points_by_voting": True,
            "voting_visibility": "visible",
            "voting_open_to": "public",
            "votes_per_member": 1,
        },
        stages=[
            {"name": "Round 1", "mode": "vote", "weight": 20, "advances_count": 8,
             "voting": PUBLIC_VOTE},
            {"name": "Round 2", "mode": "vote", "weight": 30, "advances_count": 3,
             "voting": PUBLIC_VOTE},
            {"name": "Final", "mode": "vote", "weight": 50, "voting": PUBLIC_VOTE},
        ],
        aliases=["creator", "influencer", "video vote", "talent"],
    ),
}


def apply_recipe(competition, recipe: dict) -> None:
    """Seed contest settings and stages the first time a recipe is applied."""

    from .models import ScoringStage

    settings = dict(competition.settings_json or {})
    for key, value in (recipe.get("settings") or {}).items():
        settings.setdefault(key, value)
    if any(stage.get("mode") == "vote" for stage in recipe.get("stages") or []):
        settings.setdefault("points_by_voting", True)
        settings.setdefault("votes_per_member", 1)
        settings.setdefault("voting_visibility", "secret")
    if competition.is_private:
        settings["voting_open_to"] = "members"
    competition.settings_json = settings
    competition.save(update_fields=["settings_json", "updated_at"])

    if competition.scoring_stages.exists():
        return
    for index, stage in enumerate(recipe.get("stages") or []):
        voting = dict(stage.get("voting") or {})
        if competition.is_private and voting.get("open_to") == "public":
            voting["open_to"] = "members"
        scorecard = [
            {**item, "key": item.get("key") or item["label"].lower().replace(" ", "-")[:40],
             "comment": True}
            for item in stage.get("scorecard") or []
        ]
        ScoringStage.objects.create(
            competition=competition,
            name=stage["name"],
            display_order=index,
            mode=stage["mode"],
            weight=stage.get("weight", 100),
            advances_count=stage.get("advances_count", 0),
            voting=voting,
            scorecard=scorecard,
            rollup=stage.get("rollup", ScoringStage.Rollup.MEAN),
            blind=bool(stage.get("blind")),
            hide_judges=bool(stage.get("hide_judges")),
        )
