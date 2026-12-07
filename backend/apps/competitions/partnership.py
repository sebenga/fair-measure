"""Competition inbox: sponsors and profiles message the owner and admins."""

from __future__ import annotations

from typing import Any

from apps.core.permissions import Role, has_at_least, role_in


def is_sponsor_contact(competition: Any, user: Any) -> bool:
    if not user or not user.is_authenticated or competition is None:
        return False
    from apps.competitions.models import CompetitionSponsor

    return CompetitionSponsor.objects.filter(
        competition=competition, contact_user=user
    ).exists()


def has_messaged(competition: Any, user: Any) -> bool:
    if not user or not user.is_authenticated or competition is None:
        return False
    from apps.competitions.models import PartnershipMessage

    return PartnershipMessage.objects.filter(competition=competition, author=user).exists()


def can_open_inbox(competition: Any, user: Any) -> bool:
    """Any signed-in profile who can see the competition may open its inbox."""

    if not user or not user.is_authenticated or competition is None:
        return False
    if not competition.is_private:
        return True
    if has_at_least(competition, user, Role.VIEWER):
        return True
    return role_in(competition, user) is not None


def can_read_partners(competition: Any, user: Any) -> bool:
    """Owner, admin, sponsor contact, or anyone already in the thread."""

    if has_at_least(competition, user, Role.ADMIN):
        return True
    if is_sponsor_contact(competition, user):
        return True
    return has_messaged(competition, user)


def can_start_partners(competition: Any, user: Any) -> bool:
    """Signed-in people who can see the competition may open the inbox."""

    if can_read_partners(competition, user):
        return True
    return can_open_inbox(competition, user)


def can_post_partners(competition: Any, user: Any) -> bool:
    return can_open_inbox(competition, user)