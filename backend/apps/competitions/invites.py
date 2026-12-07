"""Competition invitations: nobody joins a competition until they accept."""

from __future__ import annotations

import uuid
from datetime import timedelta
from urllib.parse import urlparse

from django.conf import settings
from django.core import signing
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from apps.core.bus import Queues, enqueue_job
from apps.core.permissions import Role

from .models import Competition, CompetitionInvite, CompetitionInviteLink, Membership

# A name-only joiner has no login yet. The address is not a mailbox.
GUEST_EMAIL_DOMAIN = "join.fair-measure.invalid"
INVITE_LINK_SALT = "fair-measure.competition-invite-link"
DEFAULT_INVITE_DAYS = 7

# The link API speaks scorer / player / viewer. Player is a member of the league.
PUBLIC_ROLES = {
    "scorer": Role.SCORER,
    "player": Role.MEMBER,
    "viewer": Role.VIEWER,
}
PUBLIC_FROM_STORED = {stored: public for public, stored in PUBLIC_ROLES.items()}

ROLE_WORDS = {
    Role.ADMIN: "an admin",
    Role.SCORER: "a scorer",
    Role.MEMBER: "a member",
}


def role_words(role: str) -> str:
    return ROLE_WORDS.get(role, "a member")


def send_invite(competition: Competition, user, role: str, by) -> CompetitionInvite:
    """Invite `user`; they are told at once and decide whether to join."""

    if Membership.objects.filter(competition=competition, user=user).exists():
        raise ValidationError("That person is already a member.")
    if CompetitionInvite.objects.filter(
        competition=competition, user=user, status=CompetitionInvite.Status.PENDING
    ).exists():
        raise ValidationError("That person already has an invite waiting for their answer.")
    invite = CompetitionInvite.objects.create(
        competition=competition,
        user=user,
        role=role or Role.MEMBER,
        invited_by=by if getattr(by, "is_authenticated", False) else None,
    )
    enqueue_job(Queues.NOTIFICATIONS, "competition-invite", {"invite_id": str(invite.id)})
    from apps.core.funnel import record_invite_sent

    record_invite_sent(competition, actor=by)
    return invite


def pending_invites_for(user):
    return (
        CompetitionInvite.objects.filter(user=user, status=CompetitionInvite.Status.PENDING)
        .select_related("competition", "competition__owner", "invited_by", "user")
        .order_by("-created_at")
    )


def own_pending_invite(user, invite_id) -> CompetitionInvite:
    invite = (
        CompetitionInvite.objects.select_related("competition", "invited_by")
        .filter(pk=invite_id, user=user)
        .first()
    )
    if invite is None:
        raise PermissionDenied("That invite is not yours.")
    if invite.status != CompetitionInvite.Status.PENDING:
        raise ValidationError({"status": "This invite has already been answered or withdrawn."})
    return invite


@transaction.atomic
def accept_invite(invite: CompetitionInvite) -> Membership:
    membership, created = Membership.objects.get_or_create(
        competition=invite.competition,
        user=invite.user,
        defaults={"role": invite.role, "invited_by": invite.invited_by},
    )
    if not created and membership.role == Role.MEMBER and invite.role != Role.MEMBER:
        membership.role = invite.role
        membership.save(update_fields=["role", "updated_at"])
    _answer(invite, CompetitionInvite.Status.ACCEPTED)
    from apps.core.funnel import record_invite_accepted

    record_invite_accepted(invite.competition, actor=invite.user)
    return membership


def decline_invite(invite: CompetitionInvite) -> None:
    _answer(invite, CompetitionInvite.Status.DECLINED)


def cancel_invite(invite: CompetitionInvite) -> None:
    if invite.status != CompetitionInvite.Status.PENDING:
        raise ValidationError({"status": "Only a waiting invite can be withdrawn."})
    invite.status = CompetitionInvite.Status.CANCELLED
    invite.responded_at = timezone.now()
    invite.save(update_fields=["status", "responded_at", "updated_at"])


def public_role(role: str) -> str:
    return PUBLIC_FROM_STORED.get(role, role)


def is_guest_account(user) -> bool:
    email = (getattr(user, "email", "") or "").lower()
    return email.endswith(f"@{GUEST_EMAIL_DOMAIN}")


def create_invite_link(
    competition: Competition,
    *,
    role: str,
    by,
    email: str = "",
    phone: str = "",
    expires_in_days: int | None = None,
) -> CompetitionInviteLink:
    stored = PUBLIC_ROLES.get(role)
    if stored is None:
        raise ValidationError({"role": "Choose scorer, player or viewer."})
    days = DEFAULT_INVITE_DAYS if expires_in_days is None else expires_in_days
    if days < 1 or days > 30:
        raise ValidationError({"expires_in_days": "Choose between 1 and 30 days."})
    link = CompetitionInviteLink.objects.create(
        competition=competition,
        role=stored,
        email=(email or "").strip().lower(),
        phone=(phone or "").strip()[:40],
        expires_at=timezone.now() + timedelta(days=days),
        created_by=by if getattr(by, "is_authenticated", False) else None,
    )
    from apps.core.funnel import record_invite_sent

    record_invite_sent(competition, actor=by)
    return link


def sign_invite_link(link: CompetitionInviteLink) -> str:
    return signing.dumps(str(link.id), salt=INVITE_LINK_SALT)


def invite_link_from_token(token: str) -> CompetitionInviteLink:
    try:
        raw = signing.loads(token, salt=INVITE_LINK_SALT)
    except signing.BadSignature as exc:
        raise NotFound("This invite link is not valid.") from exc
    link = (
        CompetitionInviteLink.objects.select_related("competition", "created_by", "used_by")
        .filter(pk=raw)
        .first()
    )
    if link is None or link.competition.deleted_at:
        raise NotFound("This invite link is not valid.")
    return link


def link_status(link: CompetitionInviteLink, *, viewer=None) -> str:
    """open, expired, used, or joined when the person who used it comes back."""

    if link.used_at:
        if viewer is not None and getattr(viewer, "is_authenticated", False) and link.used_by_id == viewer.id:
            return "joined"
        return "used"
    if link.expires_at <= timezone.now():
        return "expired"
    return "open"


def invite_absolute_url(request, token: str) -> str:
    origin = (request.headers.get("Origin") or "").rstrip("/")
    if not origin:
        allowed = list(getattr(settings, "CORS_ALLOWED_ORIGINS", []) or [])
        origin = allowed[0].rstrip("/") if allowed else "http://localhost:8100"
    return f"{origin}/invite/{token}"


def assert_invite_target(url: str) -> str:
    """The QR may only encode this site's invite page."""

    parsed = urlparse(url.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValidationError({"url": "That is not an invite link."})
    if not parsed.path.startswith("/invite/"):
        raise ValidationError({"url": "That is not an invite link."})
    origin = f"{parsed.scheme}://{parsed.netloc}"
    if not getattr(settings, "CORS_ALLOW_ALL_ORIGINS", False):
        allowed = {item.rstrip("/") for item in getattr(settings, "CORS_ALLOWED_ORIGINS", [])}
        if origin not in allowed:
            raise ValidationError({"url": "That is not an invite link."})
    return url.strip()


def _split_name(name: str) -> tuple[str, str]:
    parts = name.strip().split(None, 1)
    given = parts[0][:80] if parts else ""
    family = parts[1][:80] if len(parts) > 1 else ""
    return given, family


def create_guest(name: str):
    from django.contrib.auth import get_user_model

    User = get_user_model()
    given, family = _split_name(name)
    email = f"{uuid.uuid4()}@{GUEST_EMAIL_DOMAIN}"
    user = User.objects.create_user(email, password=None, display_name=name.strip()[:120])
    user.given_name = given
    user.family_name = family
    user.save(update_fields=["given_name", "family_name", "updated_at"])
    return user


def _apply_role(competition: Competition, user, role: str, invited_by) -> Membership:
    membership, created = Membership.objects.get_or_create(
        competition=competition,
        user=user,
        defaults={"role": role, "invited_by": invited_by},
    )
    if created:
        return membership
    # A stronger invite upgrades a viewer or player. Never demote an admin or owner.
    current = Role.RANK.get(membership.role, 0)
    incoming = Role.RANK.get(role, 0)
    if incoming > current and membership.role not in {Role.OWNER, Role.ADMIN}:
        membership.role = role
        membership.save(update_fields=["role", "updated_at"])
    return membership


class InviteClosed(Exception):
    def __init__(self, status: str):
        self.status = status
        super().__init__(status)


@transaction.atomic
def join_invite_link(token: str, name: str, user=None):
    """Join by name. Creates a guest account only when nobody is signed in."""

    link = CompetitionInviteLink.objects.select_for_update().get(
        pk=invite_link_from_token(token).pk
    )
    link.competition  # touched so a deleted league was already rejected
    status = link_status(link)
    if status != "open":
        raise InviteClosed(status)

    authenticated = user is not None and getattr(user, "is_authenticated", False)
    cleaned = (name or "").strip()
    if authenticated and not is_guest_account(user):
        member = user
        guest = False
    else:
        if len(cleaned) < 1 or len(cleaned) > 120:
            raise ValidationError({"name": "Enter the name people should see."})
        member = create_guest(cleaned)
        guest = True
    _apply_role(link.competition, member, link.role, link.created_by)
    link.used_at = timezone.now()
    link.used_by = member
    link.save(update_fields=["used_at", "used_by", "updated_at"])
    from apps.core.funnel import record_invite_accepted

    record_invite_accepted(link.competition, actor=member)
    return link, member, guest


def request_fresh_link(token: str, name: str = "") -> None:
    from apps.notifications.services import notify_users

    link = invite_link_from_token(token)
    who = (name or "").strip() or "Someone"
    recipients = []
    if link.created_by_id:
        recipients.append(link.created_by)
    owner = link.competition.owner
    if owner and all(owner.id != person.id for person in recipients):
        recipients.append(owner)
    if not recipients:
        return
    role = public_role(link.role)
    notify_users(
        recipients,
        kind="invite-link-requested",
        title=f"{who} needs a new invite to {link.competition.name}",
        body=f"Their {role} link has expired or was already used. Send a new one from Invite.",
        competition=link.competition,
        category="invites",
        data={
            "competition_id": str(link.competition_id),
            "path": f"/tabs/competitions/{link.competition_id}",
        },
    )


def _answer(invite: CompetitionInvite, status: str) -> None:
    invite.status = status
    invite.responded_at = timezone.now()
    invite.save(update_fields=["status", "responded_at", "updated_at"])
    if invite.invited_by_id:
        enqueue_job(
            Queues.NOTIFICATIONS, "competition-invite-answered", {"invite_id": str(invite.id)}
        )
