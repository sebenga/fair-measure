"""Password reset request and confirm endpoints."""

from __future__ import annotations

from django.contrib.auth.tokens import default_token_generator
from django.core import mail
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode

import pytest

pytestmark = pytest.mark.django_db


def test_password_reset_emails_a_link_and_confirm_works(anon_api, user, settings):
    settings.PUBLIC_APP_ORIGIN = "https://fair-measure.com"
    mail.outbox.clear()

    request = anon_api.post(
        "/api/v1/auth/password-reset",
        {"email": "OWNER@example.com"},
        format="json",
    )
    assert request.status_code == 200
    assert request.data["ok"] is True
    assert len(mail.outbox) == 1
    body = mail.outbox[0].body
    assert "https://fair-measure.com/reset-password?uid=" in body

    uid = urlsafe_base64_encode(force_bytes(user.pk))
    token = default_token_generator.make_token(user)
    confirm = anon_api.post(
        "/api/v1/auth/password-reset/confirm",
        {"uid": uid, "token": token, "new_password": "brand-new-passphrase"},
        format="json",
    )
    assert confirm.status_code == 204
    user.refresh_from_db()
    assert user.check_password("brand-new-passphrase")

    login = anon_api.post(
        "/api/v1/auth/login",
        {"email": "owner@example.com", "password": "brand-new-passphrase"},
        format="json",
    )
    assert login.status_code == 200


def test_password_reset_unknown_email_still_returns_ok(anon_api):
    mail.outbox.clear()
    response = anon_api.post(
        "/api/v1/auth/password-reset",
        {"email": "nobody@example.com"},
        format="json",
    )
    assert response.status_code == 200
    assert response.data["ok"] is True
    assert mail.outbox == []


def test_password_reset_confirm_rejects_bad_token(anon_api, user):
    uid = urlsafe_base64_encode(force_bytes(user.pk))
    response = anon_api.post(
        "/api/v1/auth/password-reset/confirm",
        {"uid": uid, "token": "not-a-real-token", "new_password": "brand-new-passphrase"},
        format="json",
    )
    assert response.status_code == 400
