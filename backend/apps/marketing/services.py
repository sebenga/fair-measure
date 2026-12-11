"""Marketing side-effects: notify staff when pilot feedback or enquiries arrive."""

from __future__ import annotations

import logging

from django.conf import settings
from django.core.mail import EmailMultiAlternatives

from .models import Enquiry, PilotSuggestion

logger = logging.getLogger(__name__)

DEFAULT_INBOX_EMAIL = "sebengamt@gmail.com"


def staff_inbox() -> str:
    """Contact Us, partnership enquiries, and pilot suggestions all go here."""

    for key in ("MARKETING_INBOX_EMAIL", "PILOT_FEEDBACK_EMAIL"):
        value = (getattr(settings, key, "") or "").strip()
        if value:
            return value
    return DEFAULT_INBOX_EMAIL


def pilot_feedback_inbox() -> str:
    return staff_inbox()


def marketing_inbox() -> str:
    return staff_inbox()


def send_enquiry_email(enquiry: Enquiry) -> None:
    """Email every partnership enquiry and Contact Us message to the staff inbox."""

    to = staff_inbox()
    if not to:
        return

    is_contact = enquiry.kind == Enquiry.Kind.CONTACT
    label = "Contact Us" if is_contact else f"Partnership ({enquiry.get_audience_display() or 'General'})"
    topic = enquiry.organisation or ("Contact us" if is_contact else "Enquiry")
    subject = f"[Fair Measure {label}] {topic} — {enquiry.contact_name}"
    text = (
        f"New {label.lower()} from {enquiry.contact_name} <{enquiry.email}>.\n\n"
        f"Kind: {enquiry.get_kind_display()}\n"
        f"Audience: {enquiry.get_audience_display() or '—'}\n"
        f"{'Subject' if is_contact else 'Organisation'}: {topic}\n"
        f"Phone: {enquiry.phone or '—'}\n\n"
        f"{enquiry.message}\n\n"
        f"Enquiry id: {enquiry.id}\n"
    )
    html = (
        f"<p><strong>New {label}</strong> from "
        f"<strong>{enquiry.contact_name}</strong> "
        f"(<a href='mailto:{enquiry.email}'>{enquiry.email}</a>)</p>"
        f"<p><strong>Kind:</strong> {enquiry.get_kind_display()}<br />"
        f"<strong>Audience:</strong> {enquiry.get_audience_display() or '—'}<br />"
        f"<strong>{'Subject' if is_contact else 'Organisation'}:</strong> {topic}<br />"
        f"<strong>Phone:</strong> {enquiry.phone or '—'}</p>"
        f"<p>{enquiry.message.replace(chr(10), '<br />')}</p>"
        f"<p style='color:#555;font-size:13px'>Enquiry id: {enquiry.id}</p>"
    )

    message = EmailMultiAlternatives(
        subject=subject,
        body=text,
        from_email=getattr(settings, "DEFAULT_FROM_EMAIL", "noreply@fairmeasure.app"),
        to=[to],
        reply_to=[enquiry.email] if enquiry.email else None,
    )
    message.attach_alternative(html, "text/html")
    try:
        message.send(fail_silently=False)
    except Exception:
        logger.exception("Could not email enquiry %s to %s", enquiry.id, to)


def send_pilot_suggestion_email(suggestion: PilotSuggestion) -> None:
    """Email every new pilot suggestion to the same staff inbox as Contact Us."""

    to = staff_inbox()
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
