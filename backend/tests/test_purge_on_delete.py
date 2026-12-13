"""Platform wipe accounts hard-delete competitions; everyone else soft-deletes."""

from __future__ import annotations

import pytest
from django.contrib.auth import get_user_model

from apps.competitions.models import Competition, Participant

pytestmark = pytest.mark.django_db

User = get_user_model()
OWNER = "sebengamt@gmail.com"


def test_wipe_account_hard_deletes_competition(api, user, settings):
    settings.LEAGUE_RESET_EMAILS = [OWNER]
    user.email = OWNER
    user.save(update_fields=["email"])

    created = api.post(
        "/api/v1/competitions",
        {
            "name": "Wipe me",
            "preset": "custom",
            "scoring_categories": [{"name": "Task", "points": "1"}],
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    competition_id = created.data["id"]
    Participant.objects.create(competition_id=competition_id, name="Ada")

    state = api.get("/api/v1/platform/releases")
    assert state.data["purge_on_delete"] is True
    assert state.data["clear_leagues"] is True

    deleted = api.delete(f"/api/v1/competitions/{competition_id}")
    assert deleted.status_code == 204
    assert not Competition.objects.filter(pk=competition_id).exists()
    assert Competition.objects.filter(pk=competition_id, deleted_at__isnull=False).count() == 0


def test_normal_owner_still_soft_deletes(api, settings):
    settings.LEAGUE_RESET_EMAILS = [OWNER]

    created = api.post("/api/v1/competitions", {"name": "Hide me"}, format="json")
    competition_id = created.data["id"]

    state = api.get("/api/v1/platform/releases")
    assert state.data["purge_on_delete"] is False

    deleted = api.delete(f"/api/v1/competitions/{competition_id}")
    assert deleted.status_code == 204
    row = Competition.objects.get(pk=competition_id)
    assert row.deleted_at is not None
