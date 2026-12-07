"""The organiser funnel is one row per step and one query for the five-step path."""

import uuid
from datetime import timedelta

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from apps.competitions.models import Participant, RosterMember
from apps.core.funnel import FIVE_STEPS, five_step_funnel
from apps.core.models import FunnelEvent
from apps.fixtures.models import Fixture

pytestmark = pytest.mark.django_db


def _saturday() -> str:
    today = timezone.localdate()
    return (today + timedelta(days=(5 - today.weekday()) % 7)).isoformat()


def test_signup_to_first_score_is_one_query(api, user, other_user):
    started = api.post(
        "/api/v1/funnel",
        {"name": "competition_create_started", "entry_point": "my_leagues"},
        format="json",
    )
    assert started.status_code == 201, started.data
    assert started.data["competition_id"] is None
    assert started.data["elapsed_ms"] is None

    created = api.post(
        "/api/v1/competitions",
        {
            "name": "Funnel league",
            "preset": "soccer",
            "status": "draft",
            "starts_on": _saturday(),
            "match_weekdays": [5],
            "entry_point": "my_leagues",
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    competition_id = created.data["id"]

    added = api.post(
        f"/api/v1/competitions/{competition_id}/participants/bulk",
        {"names": ["North Side", "South Side"]},
        format="json",
    )
    assert added.status_code == 201, added.data
    extra = api.post(
        f"/api/v1/competitions/{competition_id}/participants",
        {"name": "Bench", "kind": "team"},
        format="json",
    )
    assert extra.status_code == 201, extra.data

    generated = api.post(
        f"/api/v1/competitions/{competition_id}/fixtures/generate",
        {"method": "round_robin", "kickoff": "15:00:00"},
        format="json",
    )
    assert generated.status_code == 201, generated.data

    detail = api.get(f"/api/v1/competitions/{competition_id}").data
    goal_id = next(item["id"] for item in detail["scoring_categories"] if item["code"] == "goal")
    fixture = Fixture.objects.filter(competition_id=competition_id).first()
    fixture.status = Fixture.Status.LIVE
    fixture.save(update_fields=["status", "updated_at"])
    side = fixture.sides.order_by("position").first()
    scorer = RosterMember.objects.create(participant=side.participant, name="Aya Nkosi", number=9)
    scored = api.post(
        f"/api/v1/fixtures/{fixture.id}/events",
        {
            "side": str(side.id),
            "scoring_category": goal_id,
            "quantity": "1",
            "player": str(scorer.id),
            "client_uuid": str(uuid.uuid4()),
        },
        format="json",
    )
    assert scored.status_code == 201, scored.data
    again = api.post(
        f"/api/v1/fixtures/{fixture.id}/events",
        {
            "side": str(side.id),
            "scoring_category": goal_id,
            "quantity": "1",
            "player": str(scorer.id),
            "client_uuid": str(uuid.uuid4()),
        },
        format="json",
    )
    assert again.status_code == 201, again.data

    with CaptureQueriesContext(connection) as queries:
        funnel = five_step_funnel(competition_id)
    assert len(queries) == 1
    assert [row["name"] for row in funnel] == list(FIVE_STEPS)
    assert [row["competitions"] for row in funnel] == [1, 1, 1, 1, 1]

    rows = list(
        FunnelEvent.objects.filter(competition_id=competition_id, name__in=FIVE_STEPS).order_by(
            "occurred_at"
        )
    )
    assert [row.name for row in rows] == list(FIVE_STEPS)
    assert rows[0].elapsed_ms is None
    assert all(row.elapsed_ms is not None and row.elapsed_ms >= 0 for row in rows[1:])
    assert {row.sport for row in rows} == {"soccer"}
    assert {row.entry_point for row in rows} == {"my_leagues"}
    assert all(row.occurred_at for row in rows)
    assert FunnelEvent.objects.filter(competition_id=competition_id, name="entrants_added").count() == 1
    assert FunnelEvent.objects.filter(
        competition_id=competition_id, name="first_score_entered"
    ).count() == 1
    assert FunnelEvent.objects.filter(
        competition_id=competition_id, name="competition_opened"
    ).count() == 1

    refused = api.post("/api/v1/funnel", {"name": "competition_draft_created"}, format="json")
    assert refused.status_code == 400

    shared = api.post(
        "/api/v1/funnel",
        {"name": "share_table", "competition_id": competition_id, "channel": "download"},
        format="json",
    )
    assert shared.status_code == 201, shared.data
    assert shared.data["channel"] == "download"
    assert shared.data["elapsed_ms"] is not None

    invitee = APIClient()
    invitee.force_authenticate(user=other_user)
    invite = api.post(
        f"/api/v1/competitions/{competition_id}/members",
        {"user_id": str(other_user.id), "role": "member"},
        format="json",
    )
    assert invite.status_code == 201, invite.data
    accepted = invitee.post(f"/api/v1/invites/{invite.data['id']}/accept", {}, format="json")
    assert accepted.status_code == 200, accepted.data
    assert FunnelEvent.objects.filter(competition_id=competition_id, name="invite_sent").count() == 1
    assert FunnelEvent.objects.filter(
        competition_id=competition_id, name="invite_accepted"
    ).count() == 1

    home = Participant.objects.get(competition_id=competition_id, name="North Side")
    assert home.id == side.participant_id
    synced = api.post(
        "/api/v1/funnel",
        {"name": "scoring_offline_sync", "fixture_ids": [str(fixture.id)]},
        format="json",
    )
    assert synced.status_code == 201, synced.data
    assert synced.data["recorded"][0]["name"] == "scoring_offline_sync"
    assert user.funnel_events.filter(name="competition_create_started").exists()
