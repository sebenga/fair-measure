"""The three-question start saves a draft with a sport's points, and no extra choices."""

from datetime import date, timedelta

import pytest

from apps.competitions.models import Participant
from apps.releases.services import feature_is_live

pytestmark = pytest.mark.django_db


def test_the_classic_wizard_stays_off_unless_someone_turns_it_on():
    assert feature_is_live("classic_wizard") is False


def test_a_football_draft_keeps_the_standard_points(api):
    today = date.today()
    starts = today + timedelta(days=(5 - today.weekday()) % 7)
    response = api.post(
        "/api/v1/competitions",
        {
            "name": "Football",
            "preset": "soccer",
            "status": "draft",
            "starts_on": starts.isoformat(),
            "match_weekdays": [5],
            "is_private": False,
            "show_on_landing": False,
            "open_to_scouts": False,
        },
        format="json",
    )
    assert response.status_code == 201, response.data
    assert response.data["status"] == "draft"
    assert response.data["starts_on"] == starts.isoformat()
    assert response.data["show_on_landing"] is False
    detail = api.get(f"/api/v1/competitions/{response.data['id']}")
    assert detail.status_code == 200
    assert detail.data["points_policy"]["win_points"] == "3.00"
    assert detail.data["points_policy"]["draw_points"] == "1.00"


def test_opening_with_no_entrants_is_refused(api):
    created = api.post(
        "/api/v1/competitions",
        {"name": "Empty league", "preset": "soccer", "status": "draft"},
        format="json",
    )
    assert created.status_code == 201, created.data
    opened = api.patch(
        f"/api/v1/competitions/{created.data['id']}",
        {"status": "active"},
        format="json",
    )
    assert opened.status_code == 400
    detail = opened.data["error"]["detail"]["status"]
    message = detail[0] if isinstance(detail, list) else detail
    assert "entrant" in message.lower()


def test_opening_with_an_entrant_is_allowed(api):
    created = api.post(
        "/api/v1/competitions",
        {"name": "Ready league", "preset": "soccer", "status": "draft"},
        format="json",
    )
    assert created.status_code == 201, created.data
    Participant.objects.create(
        competition_id=created.data["id"],
        name="North Side",
        kind="team",
    )
    opened = api.patch(
        f"/api/v1/competitions/{created.data['id']}",
        {"status": "active"},
        format="json",
    )
    assert opened.status_code == 200, opened.data
    assert opened.data["status"] == "active"
