"""The default Clean & Proud Challenge template.

This is data, not code: a competition copies it into its own rows when it is
created, and organisers can then change every weight, rule, threshold, badge
and category, or add their own. Nothing below is read again after the copy.
"""

from __future__ import annotations

PRESET_KEY = "clean_and_proud"
TEMPLATE_KEY = "clean-and-proud"

# What a scoring rule or threshold can count. Each one is filled from verified
# records only: a head count nobody checked earns nothing.
METRICS: dict[str, str] = {
    "verified_participant": "Verified participants",
    "new_recruit": "New recruits who checked in",
    "household_signup": "Households signed up",
    "school_signup": "Schools signed up",
    "social_post": "Social media posts with the hashtag",
    "site_cleaned": "Sites with matching before and after photos",
    "recycled_kg": "Kilograms recycled",
    "sorted_kg": "Kilograms recycled that were sorted by material",
    "verified_event": "Verified clean-up events",
    "joint_event": "Joint school and community events",
    "mixed_turnout": "Events with learners and residents together",
    "ward_support": "Events with councillor or ward support",
    "partnership": "School and community partnership",
    "lasting_project": "Lasting projects",
    "monthly_commitment": "Monthly clean-up commitment",
    "volunteer_hours": "Volunteer hours",
    "category_evidence": "Approved evidence filed under this category",
}

MATERIALS = [
    {"key": "plastic", "label": "Plastic"},
    {"key": "glass", "label": "Glass"},
    {"key": "paper", "label": "Paper and cardboard"},
    {"key": "cans", "label": "Cans"},
    {"key": "ewaste", "label": "E-waste"},
]

PHASES = [
    {"key": "registration", "label": "Registration", "hint": "Teams sign up and photograph their sites before cleaning."},
    {"key": "cleanups", "label": "Clean-ups", "hint": "Teams clean, check people in and weigh what they recycle."},
    {"key": "evidence", "label": "After photos", "hint": "Teams add after photos and their presentations."},
    {"key": "judging", "label": "Judging", "hint": "Judges score and the prizes are handed over."},
]

DEFAULT_TEMPLATE: dict = {
    "name": "Clean & Proud Challenge",
    "description": (
        "A community clean-up competition that cleans neighbourhoods, protects the "
        "environment, and builds school and community co-operation, pride and awareness."
    ),
    "season_weeks": 5,
    "season_weeks_min": 4,
    "season_weeks_max": 6,
    "hashtag": "#CleanAndProud",
    "site_match_metres": 150,
    "materials": MATERIALS,
    "phases": PHASES,
    "team_advice": (
        "Teams can be any size. Every team is encouraged to include a school and a "
        "community partner."
    ),
    # Each list rises; the home screen shows the next one above the live total.
    "stretch_targets": {
        "participants": [100, 250, 500, 1000, 2500, 5000],
        "recycled_kg": [100, 500, 1000, 2500, 5000, 10000],
        "sites": [5, 10, 25, 50, 100],
        "hours": [250, 1000, 2500, 5000, 10000],
    },
    "categories": [
        {
            "key": "participation",
            "name": "Participation and awareness",
            "weight": 25,
            "kind": "measured",
            "description": (
                "The biggest incentive. Every verified participant scores, with no cap, "
                "and each turnout threshold adds a bonus and a badge."
            ),
            "rules": [
                {"key": "participant", "label": "Each verified participant", "metric": "verified_participant", "points": 1},
                {"key": "recruit", "label": "Each new recruit who checks in", "metric": "new_recruit", "points": 0.5},
                {"key": "household", "label": "Each household signed up", "metric": "household_signup", "points": 0.5},
                {"key": "school", "label": "Each school signed up", "metric": "school_signup", "points": 10},
                {"key": "social", "label": "Each social media post with the hashtag", "metric": "social_post", "points": 0.25},
            ],
            "thresholds": [
                {"metric": "verified_participant", "value": 25, "bonus": 5, "badge": "volunteers-25"},
                {"metric": "verified_participant", "value": 50, "bonus": 10, "badge": "volunteers-50"},
                {"metric": "verified_participant", "value": 100, "bonus": 20, "badge": "volunteers-100"},
                {"metric": "verified_participant", "value": 250, "bonus": 40, "badge": "volunteers-250"},
                {"metric": "verified_participant", "value": 500, "bonus": 75, "badge": "volunteers-500"},
                {"metric": "verified_participant", "value": 1000, "bonus": 150, "badge": "volunteers-1000"},
            ],
        },
        {
            "key": "area",
            "name": "Area cleaned",
            "weight": 15,
            "kind": "measured",
            "description": (
                "Before and after photos taken from the same spot, with GPS and date, "
                "pinned on the map."
            ),
            "rules": [
                {"key": "site", "label": "Each site with matching before and after photos", "metric": "site_cleaned", "points": 10},
            ],
            "thresholds": [],
        },
        {
            "key": "recyclables",
            "name": "Recyclables",
            "weight": 15,
            "kind": "measured",
            "description": (
                "Kilograms by material, each backed by a buy-back slip or a weigh-in photo."
            ),
            "rules": [
                {"key": "kg", "label": "Each kilogram recycled", "metric": "recycled_kg", "points": 1},
                {"key": "sorted", "label": "Bonus for each kilogram sorted by material", "metric": "sorted_kg", "points": 0.25},
            ],
            "thresholds": [
                {"metric": "recycled_kg", "value": 100, "bonus": 10, "badge": "recycled-100"},
                {"metric": "recycled_kg", "value": 500, "bonus": 30, "badge": "recycled-500"},
            ],
        },
        {
            "key": "cooperation",
            "name": "School and community co-operation",
            "weight": 10,
            "kind": "measured",
            "description": (
                "Joint events, learners and residents working together, and support "
                "from the councillor or ward committee."
            ),
            "rules": [
                {"key": "joint", "label": "Each joint school and community event", "metric": "joint_event", "points": 3},
                {"key": "mixed", "label": "Each event with learners and residents together", "metric": "mixed_turnout", "points": 2},
                {"key": "ward", "label": "Each event with councillor or ward support", "metric": "ward_support", "points": 2},
                {"key": "partnership", "label": "A school and a community partner on one team", "metric": "partnership", "points": 5},
            ],
            "thresholds": [],
        },
        {
            "key": "lasting",
            "name": "Lasting impact",
            "weight": 10,
            "kind": "measured",
            "description": (
                "Bin stations, gardens, murals, recycling drop-off points and a "
                "commitment to clean every month."
            ),
            "rules": [
                {"key": "project", "label": "Each lasting project", "metric": "lasting_project", "points": 5},
                {"key": "monthly", "label": "A monthly clean-up commitment", "metric": "monthly_commitment", "points": 5},
            ],
            "thresholds": [],
        },
        {
            "key": "presentation",
            "name": "Presentation and storytelling",
            "weight": 10,
            "kind": "judged",
            "description": "A 2 to 3 minute video or slideshow showing the before and after.",
            "rubric": [
                {"key": "story", "label": "Tells the before and after story clearly", "max": 4},
                {"key": "evidence", "label": "Shows real evidence: photos, numbers, voices", "max": 3},
                {"key": "delivery", "label": "Well delivered and within 2 to 3 minutes", "max": 3},
            ],
            "rules": [],
            "thresholds": [],
        },
        {
            "key": "creativity",
            "name": "Creativity",
            "weight": 15,
            "kind": "judged",
            "description": "Art from waste, songs, drama and new ideas.",
            "rubric": [
                {"key": "originality", "label": "An original idea", "max": 5},
                {"key": "waste", "label": "Creative use of waste: art, song or drama", "max": 5},
                {"key": "message", "label": "Gets the message across to the community", "max": 5},
            ],
            "rules": [],
            "thresholds": [],
        },
    ],
    # Badges tied to a threshold above are earned through it. The rest carry
    # their own metric and value.
    "badges": [
        {"key": "first-cleanup", "name": "First Clean-Up", "icon": "sparkles-outline", "metric": "verified_event", "value": 1, "description": "The team's first verified clean-up."},
        {"key": "volunteers-25", "name": "Street Team", "icon": "people-outline", "description": "25 verified volunteers."},
        {"key": "volunteers-50", "name": "50 Volunteers", "icon": "people-outline", "description": "50 verified volunteers."},
        {"key": "volunteers-100", "name": "100 Volunteers", "icon": "people-circle-outline", "description": "100 verified volunteers."},
        {"key": "volunteers-250", "name": "Neighbourhood Force", "icon": "people-circle-outline", "description": "250 verified volunteers."},
        {"key": "volunteers-500", "name": "500 Volunteers: Community Movement", "icon": "megaphone-outline", "description": "500 verified volunteers. A whole community has turned out."},
        {"key": "volunteers-1000", "name": "1000 Volunteers", "icon": "earth-outline", "description": "1000 verified volunteers."},
        {"key": "recycled-100", "name": "100 kg Recycled", "icon": "refresh-circle-outline", "description": "100 kg sent for recycling, with proof."},
        {"key": "recycled-500", "name": "500 kg Recycled", "icon": "refresh-circle-outline", "description": "500 kg sent for recycling, with proof."},
        {"key": "partnership", "name": "School + Community Partnership", "icon": "school-outline", "metric": "partnership", "value": 1, "description": "A school and a community partner cleaned together."},
        {"key": "area-transformed", "name": "Area Transformed", "icon": "leaf-outline", "metric": "site_cleaned", "value": 1, "description": "A site with matching before and after photos."},
        {"key": "lasting-legacy", "name": "Lasting Legacy", "icon": "flower-outline", "metric": "lasting_project", "value": 1, "description": "A project that keeps the area clean after the challenge."},
    ],
    "awards": [
        {"key": "overall", "name": "Overall winner", "basis": "total", "description": "The highest total score."},
        {"key": "best-transformation", "name": "Best Transformation", "basis": "category", "category": "area", "description": "The highest score for area cleaned."},
        {"key": "most-recycled", "name": "Most Recycled", "basis": "metric", "metric": "recycled_kg", "description": "The most kilograms recycled, with proof."},
        {"key": "most-people", "name": "Most People", "basis": "metric", "metric": "verified_participant", "description": "The largest verified turnout."},
        {"key": "most-creative", "name": "Most Creative", "basis": "category", "category": "creativity", "description": "The highest creativity score from the judges."},
        {"key": "best-partnership", "name": "Best School-Community Partnership", "basis": "category", "category": "cooperation", "description": "The highest co-operation score."},
    ],
}
