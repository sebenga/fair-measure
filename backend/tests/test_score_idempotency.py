import uuid

import pytest

from apps.competitions.models import Participant, RosterMember
from apps.fixtures.models import Fixture, FixtureSide, ScoreEvent

pytestmark = pytest.mark.django_db


def test_score_event_posts_are_idempotent_by_client_uuid(api):
    created = api.post(
        "/api/v1/competitions",
        {
            "name": "Field day",
            "preset": "custom",
            "scoring_basis": "results",
            "format": "league",
            "scoring_categories": [{"name": "Goal", "points": "1"}],
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    competition_id = created.data["id"]
    detail = api.get(f"/api/v1/competitions/{competition_id}").data
    goal_id = next(item["id"] for item in detail["scoring_categories"] if item["code"] == "goal")
    home = Participant.objects.create(competition_id=competition_id, name="North", kind="team")
    away = Participant.objects.create(competition_id=competition_id, name="South", kind="team")
    fixture = Fixture.objects.create(
        competition_id=competition_id, status=Fixture.Status.LIVE, label="Kickabout"
    )
    side = FixtureSide.objects.create(fixture=fixture, participant=home, position=0)
    FixtureSide.objects.create(fixture=fixture, participant=away, position=1)
    scorer = RosterMember.objects.create(participant=home, name="Aya Nkosi", number=9)

    ids = [str(uuid.uuid4()) for _ in range(3)]
    event_ids = []
    for client_uuid in ids:
        response = api.post(
            f"/api/v1/fixtures/{fixture.id}/events",
            {
                "side": str(side.id),
                "scoring_category": goal_id,
                "quantity": "1",
                "player": str(scorer.id),
                "client_uuid": client_uuid,
            },
            format="json",
        )
        assert response.status_code == 201, response.data
        event_ids.append(response.data["id"])

    again = api.post(
        f"/api/v1/fixtures/{fixture.id}/events",
        {
            "side": str(side.id),
            "scoring_category": goal_id,
            "quantity": "1",
            "player": str(scorer.id),
            "client_uuid": ids[0],
        },
        format="json",
    )
    assert again.status_code == 200, again.data
    assert again.data["id"] == event_ids[0]
    assert ScoreEvent.objects.filter(fixture=fixture).count() == 3
    assert ScoreEvent.objects.filter(client_uuid=ids[0]).count() == 1
