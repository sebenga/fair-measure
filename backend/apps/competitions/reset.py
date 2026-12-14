"""Deleting every competition on the platform in one go."""

from __future__ import annotations

import logging

from django.db import transaction

from .demo import _delete_orphan_demo_users
from .models import Competition, Participant

logger = logging.getLogger(__name__)


def purge_competition(competition: Competition, *, by=None) -> dict:
    """Hard-delete one competition and everything that belongs to it.

    Score events PROTECT scoring categories, and Games events PROTECT their
    competition, so those go first. Demo guest accounts that nothing else uses
    are removed afterwards.
    """

    from apps.fixtures.models import ScoreEvent
    from apps.games.models import GamesEvent

    from apps.competitions.demo import demo_user_ids_for

    demo_users = demo_user_ids_for(competition)
    counts = {
        "competition_id": str(competition.id),
        "name": competition.name,
        "fixtures": competition.fixtures.count(),
        "participants": competition.participants.count(),
    }
    with transaction.atomic():
        ScoreEvent.objects.filter(scoring_category__competition=competition).delete()
        GamesEvent.objects.filter(competition=competition).delete()
        competition.delete()
        _delete_orphan_demo_users(demo_users)
    logger.warning(
        "Competition purged by %s: %s",
        getattr(by, "email", None) or "system",
        counts,
    )
    return counts


def clear_all_competitions(by=None) -> dict:
    """Delete every competition and everything that belongs to it.

    Score events protect their scoring categories and Games events protect their
    competitions, so both go first. Games themselves stay, without their events.
    Accounts made up for demos go too, once nothing else uses them.
    """

    from apps.fixtures.models import Fixture, ScoreEvent
    from apps.games.models import GamesEvent

    from apps.competitions.demo import DEMO_EMAIL_DOMAIN
    from django.db.models import Q

    demo_users: list = []
    for competition in Competition.objects.all().only("id", "settings_json"):
        demo_users.extend(
            ((competition.settings_json or {}).get("demo_league") or {}).get("user_ids") or []
        )
    # Catch demo accounts that somehow lost their settings pointer.
    from django.contrib.auth import get_user_model

    User = get_user_model()
    demo_users.extend(
        str(pk)
        for pk in User.objects.filter(
            Q(is_demo=True) | Q(email__iendswith=f"@{DEMO_EMAIL_DOMAIN}")
        ).values_list("id", flat=True)
    )

    counts = {
        "competitions": Competition.objects.count(),
        "fixtures": Fixture.objects.count(),
        "participants": Participant.objects.count(),
        "games_events": GamesEvent.objects.count(),
    }
    with transaction.atomic():
        ScoreEvent.objects.all().delete()
        GamesEvent.objects.all().delete()
        Competition.objects.all().delete()
        _delete_orphan_demo_users(list(dict.fromkeys(demo_users)))
    logger.warning(
        "All competitions cleared by %s: %s",
        getattr(by, "email", None) or "system",
        counts,
    )
    return counts
