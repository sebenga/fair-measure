"""Marketing side-effects: notify staff when pilot feedback arrives."""

from __future__ import annotations

import logging

from django.conf import settings
from django.core.mail import EmailMultiAlternatives

from .models import PilotSuggestion

logger = logging.getLogger(__name__)

DEFAULT_PILOT_FEEDBACK_EMAIL = "sebengamt@gmail.com"


def pilot_feedback_inbox() -> str:
    return (getattr(settings, "PILOT_FEEDBACK_EMAIL", "") or DEFAULT_PILOT_FEEDBACK_EMAIL).strip()


def send_pilot_suggestion_email(suggestion: PilotSuggestion) -> None:
    """Email every new pilot suggestion to the pilot inbox."""

    to = pilot_feedback_inbox()
    if not to:
        return

    person = suggestion.user
    who = person.get_full_name() or person.display_name or person.email or "A member"
    kind = suggestion.get_kind_display()
    subject = f"[Fair Measure Pilot] {kind}: {suggestion.title}"
    text = (
        f"{who} ({person.email}) submitted a pilot {kind.lower()} idea.\n\n"
        f"Title: {suggestion.title}\n\n"
        f"{suggestion.body}\n\n"
        f"Suggestion id: {suggestion.id}\n"
        f"Status: {suggestion.status}\n"
    )
    html = (
        f"<p><strong>{who}</strong> ({person.email}) submitted a pilot "
        f"<strong>{kind.lower()}</strong> idea.</p>"
        f"<p><strong>Title:</strong> {suggestion.title}</p>"
        f"<p>{suggestion.body.replace(chr(10), '<br />')}</p>"
        f"<p style='color:#555;font-size:13px'>Suggestion id: {suggestion.id}</p>"
    )

    message = EmailMultiAlternatives(
        subject=subject,
        body=text,
        from_email=getattr(settings, "DEFAULT_FROM_EMAIL", "noreply@fairmeasure.app"),
        to=[to],
        reply_to=[person.email] if person.email else None,
    )
    message.attach_alternative(html, "text/html")
    try:
        message.send(fail_silently=False)
    except Exception:
        logger.exception("Could not email pilot suggestion %s to %s", suggestion.id, to)
