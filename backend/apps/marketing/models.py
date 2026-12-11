"""Commercial placements and partnership enquiries for the public landing page."""

from __future__ import annotations

from django.conf import settings
from django.db import models
from django.utils.translation import gettext_lazy as _

from apps.core.models import BaseModel


class Placement(BaseModel):
    class Audience(models.TextChoices):
        CORPORATE = "corporate", _("Corporate")
        GOVERNMENT = "government", _("Government")
        GENERAL = "general", _("General")

    class Slot(models.TextChoices):
        FEATURE = "feature", _("Feature card")
        BANNER = "banner", _("Commercial banner")
        LOGO = "logo", _("Sponsor logo")

    audience = models.CharField(max_length=20, choices=Audience.choices)
    slot = models.CharField(max_length=16, choices=Slot.choices, default=Slot.FEATURE)
    name = models.CharField(max_length=160)
    tagline = models.CharField(max_length=200, blank=True)
    body = models.TextField(blank=True)
    cta_label = models.CharField(max_length=80, blank=True)
    cta_url = models.URLField(blank=True)
    logo_url = models.URLField(blank=True)
    # Wide photo for the rotating sponsor showcase; the logo stays a small mark.
    # A full URL, or a path to an image shipped with the app (assets/...).
    image_url = models.CharField(blank=True, max_length=500)
    active = models.BooleanField(default=True)
    display_order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["display_order", "name"]
        indexes = [
            models.Index(fields=["active", "audience", "slot"]),
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.audience}/{self.slot})"


class Enquiry(BaseModel):
    class Kind(models.TextChoices):
        PARTNERSHIP = "partnership", _("Partnership")
        CONTACT = "contact", _("Contact us")

    class Audience(models.TextChoices):
        CORPORATE = "corporate", _("Corporate")
        GOVERNMENT = "government", _("Government")
        GENERAL = "general", _("General")

    kind = models.CharField(
        max_length=20, choices=Kind.choices, default=Kind.PARTNERSHIP, db_index=True
    )
    audience = models.CharField(max_length=20, choices=Audience.choices, blank=True)
    organisation = models.CharField(
        max_length=200,
        blank=True,
        help_text=_("Organisation for partnerships, or subject line for Contact Us."),
    )
    contact_name = models.CharField(max_length=160)
    email = models.EmailField()
    phone = models.CharField(max_length=32, blank=True)
    message = models.TextField()

    class Meta:
        ordering = ["-created_at"]
        verbose_name_plural = "enquiries"

    def __str__(self) -> str:
        label = self.organisation or self.contact_name
        return f"{label} · {self.kind}/{self.audience or 'general'}"


class PilotSuggestion(BaseModel):
    """Pilot feedback: product improvements and scale-up ideas from members."""

    class Kind(models.TextChoices):
        FUNCTIONALITY = "functionality", _("Functionality")
        SCALEUP = "scaleup", _("Scale-up")

    class Status(models.TextChoices):
        NEW = "new", _("New")
        REVIEWED = "reviewed", _("Reviewed")
        PLANNED = "planned", _("Planned")
        DONE = "done", _("Done")

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="pilot_suggestions",
    )
    kind = models.CharField(max_length=20, choices=Kind.choices)
    title = models.CharField(max_length=160)
    body = models.TextField()
    status = models.CharField(
        max_length=16, choices=Status.choices, default=Status.NEW, db_index=True
    )

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"{self.title} ({self.kind})"
