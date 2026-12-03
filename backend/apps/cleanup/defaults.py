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
    "young_participant": "Young people who took part",
    "elder_participant": "Elders who took part",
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
    {"key": "registration", "label": "Week 1 · Registration", "hint": "Teams sign up and photograph their sites before cleaning."},
    {"key": "cleanups", "label": "Weeks 2–5 · Clean-ups", "hint": "Teams clean, check people in and weigh what they recycle."},
    {"key": "evidence", "label": "Week 6 · After photos", "hint": "Teams add after photos and their 2–3 minute presentations."},
    {"key": "judging", "label": "Judging", "hint": "Judges score the stories, compare the transformations, and the prizes are handed over."},
]

DEFAULT_TEMPLATE: dict = {
    "name": "Clean & Proud Challenge",
    "description": (
        "A community clean-up competition that cleans neighbourhoods, protects the "
        "environment, and builds school and community co-operation, pride and awareness."
    ),
    "season_weeks": 6,
    "season_weeks_min": 4,
    "season_weeks_max": 6,
    "hashtag": "#CleanAndProud",
    "site_match_metres": 150,
    "team_size_min": 5,
    "team_size_max": 15,
    "materials": MATERIALS,
    "phases": PHASES,
    "team_advice": (
        "A team is 5 to 15 people, from a school, a community group, a church, a sports "
        "club or a business. Every team includes a school and a community partner."
    ),
    # The floor a ward sets out to reach. The stretch lists rise above it.
    "minimum_targets": {"teams": 10, "participants": 150},
    "stretch_targets": {
        "teams": [10, 20, 30],
        "participants": [150, 300, 500, 1000],
        "recycled_kg": [100, 500, 1000, 2500],
        "sites": [5, 10, 25, 50],
        "hours": [250, 1000, 2500, 5000],
    },
    # Ward milestones. A team of 15 cannot earn "50 volunteers" on its own.
    "milestones": [
        {
            "key": "volunteers-50",
            "name": "50 Volunteers",
            "icon": "people-outline",
            "metric": "participants",
            "value": 50,
            "description": "Fifty people have been checked in and verified across the ward.",
        },
    ],
    "categories": [
        {
            "key": "area",
            "name": "Area cleaned",
            "weight": 20,
            "kind": "measured",
            "description": (
                "Matching before and after photos from the same GPS spot. "
                "The leading team takes the full 20."
            ),
            "rules": [
                {"key": "site", "label": "Each site with matching before and after photos", "metric": "site_cleaned", "points": 10},
            ],
            "thresholds": [],
        },
        {
            "key": "recyclables",
            "name": "Recyclables collected",
            "weight": 20,
            "kind": "measured",
            "scaling": "direct",
            "description": (
                "1 point per kilogram, stopping at 16, plus 0.25 per sorted kilogram, "
                "stopping at 4. A buy-back slip or weigh-in photo is still required."
            ),
            "rules": [
                {"key": "kg", "label": "Each kilogram recycled", "metric": "recycled_kg", "points": 1, "points_cap": 16},
                {"key": "sorted", "label": "Bonus for each kilogram sorted by material", "metric": "sorted_kg", "points": 0.25, "points_cap": 4},
            ],
            "thresholds": [],
        },
        {
            "key": "participation",
            "name": "Participation",
            "weight": 15,
            "kind": "measured",
            "description": (
                "People, hours, young people and elders. The leading team takes the full 15."
            ),
            "rules": [
                {"key": "participant", "label": "Each verified participant", "metric": "verified_participant", "points": 1},
                {"key": "hours", "label": "Each volunteer hour", "metric": "volunteer_hours", "points": 0.25},
                {"key": "young", "label": "Each young person", "metric": "young_participant", "points": 0.5},
                {"key": "elder", "label": "Each elder", "metric": "elder_participant", "points": 0.5},
            ],
            "thresholds": [],
        },
        {
            "key": "cooperation",
            "name": "School and community co-operation",
            "weight": 10,
            "kind": "measured",
            "description": (
                "Joint events, learners and residents together, and ward or councillor support."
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
            "weight": 15,
            "kind": "measured",
            "description": "A bin station, garden, mural, drop-off or monthly clean-up.",
            "rules": [
                {"key": "project", "label": "Each lasting project", "metric": "lasting_project", "points": 10},
                {"key": "monthly", "label": "A monthly clean-up commitment", "metric": "monthly_commitment", "points": 5},
            ],
            "thresholds": [],
        },
        {
            "key": "presentation",
            "name": "Presentation and storytelling",
            "weight": 10,
            "kind": "judged",
            "description": "Judges mark a 2–3 minute video or slideshow against a guide.",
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
            "weight": 10,
            "kind": "judged",
            "description": "Judges mark art from waste, a song or drama, or a new idea.",
            "rubric": [
                {"key": "originality", "label": "An original idea", "max": 4},
                {"key": "waste", "label": "Art, song or drama made from the waste", "max": 3},
                {"key": "message", "label": "Gets the message across to the community", "max": 3},
            ],
            "rules": [],
            "thresholds": [],
        },
    ],
    # A badge earns itself from its metric, unless the judges award it.
    "badges": [
        {"key": "first-cleanup", "name": "First Clean-Up", "icon": "sparkles-outline", "metric": "verified_event", "value": 1, "description": "The team's first verified clean-up."},
        {"key": "recycled-100", "name": "100 kg Recycled", "icon": "refresh-circle-outline", "metric": "recycled_kg", "value": 100, "description": "100 kg sent for recycling, with proof."},
        {"key": "recycled-500", "name": "500 kg Recycled", "icon": "refresh-circle-outline", "metric": "recycled_kg", "value": 500, "description": "500 kg sent for recycling, with proof."},
        {"key": "partnership", "name": "School + Community Partnership", "icon": "school-outline", "metric": "partnership", "value": 1, "description": "A school and a community partner cleaned together."},
        {"key": "area-transformed", "name": "Area Transformed", "icon": "leaf-outline", "awarded_by": "judges", "description": "Judges compared the before and after photos and the site has clearly changed."},
        {"key": "lasting-legacy", "name": "Lasting Legacy", "icon": "flower-outline", "metric": "lasting_project", "value": 1, "description": "A project that keeps the area clean after the challenge."},
    ],
    "awards": [
        {"key": "overall", "name": "Overall winner", "basis": "total", "description": "The highest total score."},
        {"key": "best-transformation", "name": "Best Transformation", "basis": "category", "category": "area", "description": "The highest score for area cleaned."},
        {"key": "most-recycled", "name": "Most Recycled", "basis": "metric", "metric": "recycled_kg", "description": "The most kilograms recycled, with proof."},
        {"key": "most-creative", "name": "Most Creative", "basis": "category", "category": "creativity", "description": "The highest creativity score from the judges."},
        {"key": "best-partnership", "name": "Best School-Community Partnership", "basis": "category", "category": "cooperation", "description": "The highest co-operation score."},
    ],
}
