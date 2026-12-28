"""End-to-end checks over the HTTP API, including access control."""

from __future__ import annotations

from datetime import date

import pytest

from apps.competitions.models import Competition, Membership
from apps.core.permissions import Role
from apps.fixtures.models import Fixture

pytestmark = pytest.mark.django_db


def test_register_returns_tokens_and_user(anon_api):
    response = anon_api.post(
        "/api/v1/auth/register",
        {"email": "New@Example.com", "password": "a-strong-passphrase", "display_name": "New"},
        format="json",
    )

    assert response.status_code == 201
    assert response.data["access"]
    assert response.data["refresh"]
    assert response.data["user"]["email"] == "new@example.com"
    from django.contrib.auth import get_user_model

    stored = get_user_model().objects.get(email="new@example.com")
    assert stored.check_password("a-strong-passphrase")


def test_register_rejects_a_duplicate_email(anon_api, user):
    response = anon_api.post(
        "/api/v1/auth/register",
        {"email": "OWNER@example.com", "password": "a-strong-passphrase"},
        format="json",
    )
    assert response.status_code == 400


def test_login_then_read_me(anon_api, user):
    login = anon_api.post(
        "/api/v1/auth/login",
        {"email": "  OWNER@example.com  ", "password": "s3cret-password"},
        format="json",
    )
    assert login.status_code == 200

    anon_api.credentials(HTTP_AUTHORIZATION=f"Bearer {login.data['access']}")
    me = anon_api.get("/api/v1/auth/me")

    assert me.status_code == 200
    assert me.data["email"] == "owner@example.com"
    assert me.data["given_name"] == ""
    assert me.data["family_name"] == ""
    assert me.data["date_of_birth"] is None
    assert me.data["id_number"] == ""


def test_personal_details_can_be_saved_and_the_id_number_is_compulsory(api):
    empty = api.patch("/api/v1/auth/me", {}, format="json")
    assert empty.status_code == 200
    assert empty.data["date_of_birth"] is None

    saved = api.patch(
        "/api/v1/auth/me",
        {
            "given_name": "Alex",
            "family_name": "Nkosi",
            "date_of_birth": "1994-03-12",
            "id_number": "9403125800084",
            "phone": "",
            "city": "Johannesburg",
            "headline": "Midfielder",
            "experience": "Club captain, 2020–2024",
            "education": "",
            "skills": "Passing",
            "website": "",
        },
        format="json",
    )
    assert saved.status_code == 200
    assert saved.data["given_name"] == "Alex"
    assert saved.data["family_name"] == "Nkosi"
    assert saved.data["date_of_birth"] == "1994-03-12"
    assert saved.data["id_number"] == "9403125800084"
    assert saved.data["phone"] == ""
    assert saved.data["education"] == ""

    cleared = api.patch(
        "/api/v1/auth/me",
        {"given_name": "", "family_name": "", "date_of_birth": ""},
        format="json",
    )
    assert cleared.status_code == 200
    assert cleared.data["given_name"] == ""
    assert cleared.data["date_of_birth"] is None
    assert cleared.data["id_number"] == "9403125800084"

    # The ID number is compulsory: it cannot be blanked once given.
    no_id = api.patch("/api/v1/auth/me", {"id_number": ""}, format="json")
    assert no_id.status_code == 400

    future = api.patch("/api/v1/auth/me", {"date_of_birth": "2999-01-01"}, format="json")
    assert future.status_code == 400


def test_creating_a_competition_with_a_preset_seeds_scoring(api):
    response = api.post(
        "/api/v1/competitions",
        {"name": "Sunday Soccer", "preset": "soccer"},
        format="json",
    )
    assert response.status_code == 201

    detail = api.get(f"/api/v1/competitions/{response.data['id']}")
    codes = {item["code"] for item in detail.data["scoring_categories"]}
    stats = {"assist", "shot", "shot-on-target", "tackle", "interception", "save"}

    assert {"goal", "own-goal", "yellow-card", "red-card"} | stats <= codes
    assert not any(
        item["affects_score"] for item in detail.data["scoring_categories"] if item["code"] in stats
    )
    by_code = {item["code"]: item for item in detail.data["scoring_categories"]}
    assert by_code["goal"]["points"] == "1.00"
    assert detail.data["points_policy"]["win_points"] == "3.00"
    assert detail.data["points_policy"]["draw_points"] == "1.00"
    assert detail.data["points_policy"]["loss_points"] == "0.00"
    assert detail.data["points_policy"]["bonus_loss_points"] == "0.00"
    assert detail.data["settings_json"]["scoring_locked"] is True
    assert detail.data["my_role"] == Role.OWNER


def test_locked_preset_scoring_cannot_be_changed(api):
    created = api.post(
        "/api/v1/competitions",
        {"name": "Sunday League", "preset": "soccer"},
        format="json",
    )
    assert created.status_code == 201
    competition_id = created.data["id"]

    detail = api.get(f"/api/v1/competitions/{competition_id}")
    policy = detail.data["points_policy"]
    assert policy["win_points"] == "3.00"
    assert policy["draw_points"] == "1.00"
    assert policy["loss_points"] == "0.00"
    goal = next(item for item in detail.data["scoring_categories"] if item["code"] == "goal")

    edited = api.patch(
        f"/api/v1/competitions/{competition_id}/scoring-categories/{goal['id']}",
        {"points": "9"},
        format="json",
    )
    assert edited.status_code == 403

    added = api.post(
        f"/api/v1/competitions/{competition_id}/scoring-categories",
        {"name": "Bonus", "code": "bonus", "points": "1"},
        format="json",
    )
    assert added.status_code == 403

    removed = api.delete(
        f"/api/v1/competitions/{competition_id}/scoring-categories/{goal['id']}"
    )
    assert removed.status_code == 403

    policy_edit = api.patch(
        f"/api/v1/competitions/{competition_id}/points-policy",
        {"win_points": "10"},
        format="json",
    )
    assert policy_edit.status_code == 403

    unlocked = api.patch(
        f"/api/v1/competitions/{competition_id}",
        {"settings_json": {"scoring_locked": False, "preset": "custom"}},
        format="json",
    )
    assert unlocked.status_code == 200
    assert unlocked.data["settings_json"]["scoring_locked"] is True

    still_locked = api.patch(
        f"/api/v1/competitions/{competition_id}/points-policy",
        {"win_points": "10"},
        format="json",
    )
    assert still_locked.status_code == 403

    overridden = api.post(
        "/api/v1/competitions",
        {
            "name": "Rewritten soccer",
            "preset": "soccer",
            "scoring_categories": [{"name": "Goal", "points": "5"}],
        },
        format="json",
    )
    assert overridden.status_code == 403

    reapplied = api.post(
        f"/api/v1/competitions/{competition_id}/apply-preset",
        {"preset": "soccer", "replace_existing": True},
        format="json",
    )
    assert reapplied.status_code == 403


def test_golf_stroke_play_accumulates_without_results(api):
    created = api.post(
        "/api/v1/competitions",
        {"name": "Monthly medal", "preset": "golf_stroke"},
        format="json",
    )
    assert created.status_code == 201
    detail = api.get(f"/api/v1/competitions/{created.data['id']}")
    assert detail.data["settings_json"]["table_mode"] == "points"
    assert detail.data["settings_json"]["scoring_basis"] == "criteria"
    assert detail.data["points_policy"]["win_points"] == "0.00"
    stroke = next(item for item in detail.data["scoring_categories"] if item["code"] == "stroke")
    assert stroke["points"] == "1.00"
    assert detail.data["settings_json"]["accumulation_ranking"] == "lowest_first"
    assert "lowest total" in stroke["description"]


def test_create_accepts_custom_scoring_with_descriptions(api):
    response = api.post(
        "/api/v1/competitions",
        {
            "name": "Flat rota",
            "preset": "custom",
            "scoring_categories": [
                {
                    "name": "Bathroom",
                    "description": "Sink, toilet, floor.",
                    "points": "2",
                    "affects_score": True,
                },
                {
                    "name": "Skipped",
                    "description": "Did not do the listed job.",
                    "points": "-1",
                },
            ],
        },
        format="json",
    )
    assert response.status_code == 201

    detail = api.get(f"/api/v1/competitions/{response.data['id']}")
    rows = detail.data["scoring_categories"]
    names = [item["name"] for item in rows]
    codes = {item["code"] for item in rows}

    assert names == ["Bathroom", "Skipped"]
    assert rows[0]["description"] == "Sink, toilet, floor."
    assert rows[1]["points"] == "-1.00"
    assert "task-done" not in codes


def test_owner_can_delete_a_competition(api):
    created = api.post("/api/v1/competitions", {"name": "Temp league"}, format="json")
    competition_id = created.data["id"]

    deleted = api.delete(f"/api/v1/competitions/{competition_id}")
    assert deleted.status_code == 204
    assert api.get(f"/api/v1/competitions/{competition_id}").status_code == 404

    from apps.competitions.models import Competition

    row = Competition.objects.get(pk=competition_id)
    assert row.deleted_at is not None
    listed = api.get("/api/v1/competitions", {"mine": True})
    assert competition_id not in {item["id"] for item in listed.data["results"]}
    hidden = api.get("/api/v1/competitions", {"deleted": True})
    assert competition_id in {item["id"] for item in hidden.data["results"]}

    restored = api.post(f"/api/v1/competitions/{competition_id}/restore")
    assert restored.status_code == 200
    assert api.get(f"/api/v1/competitions/{competition_id}").status_code == 200
    row.refresh_from_db()
    assert row.deleted_at is None

    # Soft-delete again, then permanently purge from the Deleted list.
    assert api.delete(f"/api/v1/competitions/{competition_id}").status_code == 204
    purged = api.post(f"/api/v1/competitions/{competition_id}/purge")
    assert purged.status_code == 204
    assert not Competition.objects.filter(pk=competition_id).exists()


def test_user_can_delete_own_account(api):
    me = api.get("/api/v1/auth/me")
    assert me.status_code == 200
    user_id = me.data["id"]

    refused = api.post("/api/v1/auth/me/delete", {"confirm": "no"}, format="json")
    assert refused.status_code == 400

    closed = api.post("/api/v1/auth/me/delete", {"confirm": "DELETE"}, format="json")
    assert closed.status_code == 200
    assert closed.data["deleted"] is True

    from django.contrib.auth import get_user_model

    user = get_user_model().objects.get(pk=user_id)
    assert user.is_active is False
    assert user.email.startswith("deleted+")
    assert user.display_name == "Deleted account"
    assert not user.has_usable_password()
    me_after = api.get("/api/v1/auth/me")
    # Token may still resolve briefly; the profile itself is anonymised.
    if me_after.status_code == 200:
        assert me_after.data["display_name"] == "Deleted account"
        assert str(me_after.data["email"]).startswith("deleted+")


def test_owner_can_delete_a_league_that_already_has_points(api):
    from apps.competitions.models import Participant

    created = api.post(
        "/api/v1/competitions",
        {
            "name": "Points to remove",
            "preset": "custom",
            "scoring_categories": [
                {"name": "Task", "description": "A finished task.", "points": "1"}
            ],
        },
        format="json",
    )
    assert created.status_code == 201
    competition_id = created.data["id"]
    detail = api.get(f"/api/v1/competitions/{competition_id}")
    category_id = detail.data["scoring_categories"][0]["id"]
    participant = Participant.objects.create(competition_id=competition_id, name="Ada")
    awarded = api.post(
        f"/api/v1/competitions/{competition_id}/score-assist",
        {
            "kind": "criterion",
            "participant": str(participant.id),
            "scoring_category": category_id,
            "quantity": "1",
            "note": "Finished the task.",
        },
        format="json",
    )
    assert awarded.status_code == 201

    deleted = api.delete(f"/api/v1/competitions/{competition_id}")
    assert deleted.status_code == 204
    assert api.get(f"/api/v1/competitions/{competition_id}").status_code == 404

    from apps.fixtures.models import ScoreEvent

    assert ScoreEvent.objects.filter(scoring_category_id=category_id).exists()


def test_a_team_is_named_then_a_player_accepts_the_pick(api, user, other_user):
    from rest_framework.test import APIClient

    from apps.accounts.models import User

    second = User.objects.create_user(
        email="second@example.com", password="s3cret-password", display_name="Second"
    )
    created = api.post("/api/v1/competitions", {"name": "Sunday league"}, format="json")
    assert created.status_code == 201
    competition_id = created.data["id"]
    participants_url = f"/api/v1/competitions/{competition_id}/participants"

    named = api.post(
        participants_url,
        {"name": "Short", "kind": "team"},
        format="json",
    )
    assert named.status_code == 201
    assert named.data["roster"] == []

    player = api.post(participants_url, {"name": "Solo", "kind": "individual"}, format="json")
    assert player.status_code == 400

    team = api.post(participants_url, {"name": "Northside", "kind": "team"}, format="json")
    assert team.status_code == 201
    picks_url = f"{participants_url}/{team.data['id']}/picks"

    offered = api.post(picks_url, {"user": str(other_user.id)}, format="json")
    assert offered.status_code == 201
    assert offered.data["status"] == "pending"
    assert offered.data["competition"] == competition_id
    assert team_roster(api, competition_id, team.data["id"]) == []

    member = APIClient()
    member.force_authenticate(user=other_user)
    inbox = member.get("/api/v1/me/team-picks")
    assert [row["id"] for row in inbox.data] == [offered.data["id"]]
    accepted = member.post(
        f"/api/v1/competitions/{competition_id}/picks/{offered.data['id']}/accept"
    )
    assert accepted.status_code == 200
    assert accepted.data["status"] == "accepted"
    assert "Member" in team_roster(api, competition_id, team.data["id"])
    assert member.get("/api/v1/me/team-picks").data == []

    waiting = api.post(picks_url, {"user": str(second.id)}, format="json")
    assert waiting.status_code == 201
    assert waiting.data["status"] == "pending"
    assert "Second" not in team_roster(api, competition_id, team.data["id"])

    rival = api.post(participants_url, {"name": "Owners", "kind": "team"}, format="json")
    assert rival.status_code == 201
    taken = api.post(
        f"{participants_url}/{rival.data['id']}/picks",
        {"user": str(other_user.id)},
        format="json",
    )
    assert taken.status_code == 400

    reserved = api.post(
        f"{participants_url}/{rival.data['id']}/picks",
        {"user": str(second.id)},
        format="json",
    )
    assert reserved.status_code == 400

    second_client = APIClient()
    second_client.force_authenticate(user=second)
    second_accept = second_client.post(
        f"/api/v1/competitions/{competition_id}/picks/{waiting.data['id']}/accept"
    )
    assert second_accept.status_code == 200
    assert "Second" in team_roster(api, competition_id, team.data["id"])

    admin = User.objects.create_user(
        email="coach@example.com", password="s3cret-password", display_name="Coach"
    )
    Membership.objects.create(competition_id=competition_id, user=admin, role=Role.ADMIN)
    placed_by_owner = api.post(picks_url, {"user": str(admin.id)}, format="json")
    assert placed_by_owner.status_code == 400

    coach = APIClient()
    coach.force_authenticate(user=admin)
    self_pick = coach.post(
        f"{participants_url}/{rival.data['id']}/picks",
        {"user": str(admin.id)},
        format="json",
    )
    assert self_pick.status_code == 201
    assert self_pick.data["status"] == "accepted"
    assert "Coach" in team_roster(api, competition_id, rival.data["id"])

    mine = member.get(f"/api/v1/competitions/{competition_id}/picks")
    assert mine.status_code == 200
    assert mine.data == []
    assert member.get("/api/v1/me/team-picks").data == []


def team_roster(api, competition_id, participant_id) -> list[str]:
    detail = api.get(f"/api/v1/competitions/{competition_id}/participants/{participant_id}")
    assert detail.status_code == 200
    # Players still waiting to accept are listed on the roster but have not joined.
    return [member["name"] for member in detail.data["roster"] if not member["awaiting_acceptance"]]


def open_team_entry(api, competition_id, settings):
    opened = api.patch(
        f"/api/v1/competitions/{competition_id}",
        {"settings_json": {**settings, "team_entry_open": True}},
        format="json",
    )
    assert opened.status_code == 200, opened.data
    return opened


def test_teams_are_picked_or_drafted_with_fourteen_players(api, other_user):
    from apps.accounts.models import User

    created = api.post("/api/v1/competitions", {"name": "Squad league"}, format="json")
    assert created.status_code == 201
    competition_id = created.data["id"]
    settings = {"participant_type": "team", "team_entry": "pick"}
    chosen = api.patch(
        f"/api/v1/competitions/{competition_id}",
        {"settings_json": settings},
        format="json",
    )
    assert chosen.status_code == 200

    players = [other_user]
    for index in range(13):
        players.append(
            User.objects.create_user(
                email=f"squad{index}@example.com",
                password="s3cret-password",
                display_name=f"Squad {index}",
            )
        )
    participants_url = f"/api/v1/competitions/{competition_id}/participants"
    short = api.post(
        participants_url,
        {"name": "Short", "kind": "team", "member_ids": [str(player.id) for player in players[:13]]},
        format="json",
    )
    assert short.status_code == 400

    too_soon = api.patch(
        f"/api/v1/competitions/{competition_id}",
        {"settings_json": {**settings, "team_entry_open": True}},
        format="json",
    )
    assert too_soon.status_code == 400

    full = api.post(participants_url, {"name": "Full", "kind": "team"}, format="json")
    assert full.status_code == 201
    assert full.data["roster"] == []
    assert full.data["pending_count"] == 0
    reserve = api.post(participants_url, {"name": "Reserve", "kind": "team"}, format="json")
    assert reserve.status_code == 201

    early_pick = api.post(
        f"{participants_url}/{full.data['id']}/picks",
        {"user": str(other_user.id)},
        format="json",
    )
    assert early_pick.status_code == 400

    opened = api.patch(
        f"/api/v1/competitions/{competition_id}",
        {"settings_json": {**settings, "team_entry_open": True}},
        format="json",
    )
    assert opened.status_code == 200

    late_team = api.post(participants_url, {"name": "Late", "kind": "team"}, format="json")
    assert late_team.status_code == 201, late_team.data
    assert late_team.data["roster"] == []
    # Still cannot attach a full squad on the create call itself.
    with_members = api.post(
        participants_url,
        {
            "name": "Instant squad",
            "kind": "team",
            "member_ids": [str(player.id) for player in players[:2]],
        },
        format="json",
    )
    assert with_members.status_code == 400

    for player in players:
        picked = api.post(
            f"{participants_url}/{full.data['id']}/picks",
            {"user": str(player.id)},
            format="json",
        )
        assert picked.status_code == 201
    after_picks = api.get(f"{participants_url}/{full.data['id']}")
    assert all(row["awaiting_acceptance"] for row in after_picks.data["roster"])
    assert after_picks.data["pending_count"] == 14

    from rest_framework.test import APIClient

    member = APIClient()
    member.force_authenticate(user=other_user)
    inbox = member.get("/api/v1/me/team-picks").data
    assert len(inbox) == 1
    joined = member.post(
        f"/api/v1/competitions/{competition_id}/picks/{inbox[0]['id']}/accept"
    )
    assert joined.status_code == 200
    assert joined.data["status"] == "accepted"
    after = api.get(f"{participants_url}/{full.data['id']}")
    assert len([row for row in after.data["roster"] if not row["awaiting_acceptance"]]) == 1
    assert after.data["pending_count"] == 13

    extra = User.objects.create_user(
        email="later@example.com", password="s3cret-password", display_name="Later"
    )
    grown = api.post(
        f"{participants_url}/{full.data['id']}/picks",
        {"user": str(extra.id)},
        format="json",
    )
    assert grown.status_code == 201
    assert grown.data["status"] == "pending"
    grown_team = api.get(f"{participants_url}/{full.data['id']}")
    assert grown_team.data["pending_count"] == 14

    switched = api.patch(
        f"/api/v1/competitions/{competition_id}",
        {"settings_json": {**settings, "team_entry": "draft"}},
        format="json",
    )
    assert switched.status_code == 400
    assert "one method" in str(switched.data).lower() or "draft" in str(switched.data).lower()


def test_manual_player_joins_without_accepting(api):
    """Owner can create a no-phone player who auto-joins the team."""
    from apps.accounts.models import IdentityDocument, User
    from apps.competitions.invites import is_guest_account

    created = api.post("/api/v1/competitions", {"name": "Paper league"}, format="json")
    assert created.status_code == 201
    competition_id = created.data["id"]
    settings = {"participant_type": "team", "team_entry": "pick"}
    chosen = api.patch(
        f"/api/v1/competitions/{competition_id}",
        {"settings_json": settings},
        format="json",
    )
    assert chosen.status_code == 200
    participants_url = f"/api/v1/competitions/{competition_id}/participants"
    team = api.post(participants_url, {"name": "Amaheineken", "kind": "team"}, format="json")
    other = api.post(participants_url, {"name": "Reserve FC", "kind": "team"}, format="json")
    assert team.status_code == 201
    assert other.status_code == 201
    open_team_entry(api, competition_id, settings)

    response = api.post(
        f"{participants_url}/{team.data['id']}/manual-players",
        {
            "display_name": "Sipho Dlamini",
            "given_name": "Sipho",
            "family_name": "Dlamini",
            "date_of_birth": "2008-03-14",
            "id_number": "0803145009087",
        },
        format="multipart",
    )
    assert response.status_code == 201, response.data
    assert response.data["status"] == "accepted"
    assert response.data["created_user"]["display_name"] == "Sipho Dlamini"
    assert response.data["created_user"]["is_guest"] is True

    guest = User.objects.get(pk=response.data["created_user"]["id"])
    assert is_guest_account(guest)
    assert guest.date_of_birth.isoformat() == "2008-03-14"
    assert guest.id_number == "0803145009087"

    detail = api.get(f"{participants_url}/{team.data['id']}")
    assert detail.status_code == 200
    assert detail.data["pending_count"] in (0, None) or detail.data.get("pending_count") == 0
    names = [member["name"] for member in detail.data["roster"]]
    assert "Sipho Dlamini" in names
    pending = [member for member in detail.data["roster"] if member.get("awaiting_acceptance")]
    assert pending == []
    assert IdentityDocument.objects.filter(user=guest).count() == 0

    login_ready = api.post(
        f"{participants_url}/{other.data['id']}/manual-players",
        {
            "display_name": "Thandi Nkosi",
            "email": "thandi.nkosi@example.com",
            "password": "s3cret-password",
        },
        format="multipart",
    )
    assert login_ready.status_code == 201, login_ready.data
    assert login_ready.data["status"] == "accepted"
    assert login_ready.data["created_user"]["is_guest"] is False
    assert login_ready.data["created_user"]["can_login"] is True
    signed_in = api.post(
        "/api/v1/auth/login",
        {"email": "thandi.nkosi@example.com", "password": "s3cret-password"},
        format="json",
    )
    assert signed_in.status_code == 200, signed_in.data
    assert signed_in.data.get("access")


def test_drafted_players_join_without_accepting(api):
    from apps.accounts.models import User

    created = api.post("/api/v1/competitions", {"name": "Draft league"}, format="json")
    assert created.status_code == 201
    competition_id = created.data["id"]
    settings = {"participant_type": "team", "team_entry": "draft"}
    chosen = api.patch(
        f"/api/v1/competitions/{competition_id}",
        {"settings_json": settings},
        format="json",
    )
    assert chosen.status_code == 200

    switched = api.patch(
        f"/api/v1/competitions/{competition_id}",
        {"settings_json": {**settings, "team_entry": "pick"}},
        format="json",
    )
    assert switched.status_code == 400

    participants_url = f"/api/v1/competitions/{competition_id}/participants"
    alpha = api.post(participants_url, {"name": "Alpha", "kind": "team"}, format="json")
    bravo = api.post(participants_url, {"name": "Bravo", "kind": "team"}, format="json")
    assert alpha.status_code == 201
    assert bravo.status_code == 201

    too_soon = api.post(
        f"/api/v1/competitions/{competition_id}/draft",
        {"user": str(User.objects.create_user(
            email="early@example.com", password="s3cret-password", display_name="Early"
        ).id)},
        format="json",
    )
    assert too_soon.status_code == 400
    open_team_entry(api, competition_id, settings)

    order = []
    for index in range(4):
        drafted_player = User.objects.create_user(
            email=f"draft{index}@example.com",
            password="s3cret-password",
            display_name=f"Draft {index}",
        )
        response = api.post(
            f"/api/v1/competitions/{competition_id}/draft",
            {"user": str(drafted_player.id)},
            format="json",
        )
        assert response.status_code == 201
        assert response.data["pick"]["status"] == "accepted"
        order.append(response.data["pick"]["team_name"])
        team = api.get(f"{participants_url}/{response.data['pick']['participant']}")
        names = [member["name"] for member in team.data["roster"]]
        assert drafted_player.display_name in names
    assert order == ["Alpha", "Bravo", "Bravo", "Alpha"]

    blocked = api.post(
        f"/api/v1/competitions/{competition_id}/fixtures/generate",
        {
            "method": "round_robin",
            "starts_on": "2026-11-01",
            "kickoff": "15:00",
            "minutes_between_fixtures": 0,
            "double_round": False,
            "replace_existing": False,
        },
        format="json",
    )
    assert blocked.status_code == 400


def test_drafting_the_same_player_again_takes_them_off(api):
    from apps.accounts.models import User

    created = api.post("/api/v1/competitions", {"name": "Undo draft"}, format="json")
    assert created.status_code == 201
    competition_id = created.data["id"]
    settings = {
        "participant_type": "team",
        "team_entry": "draft",
        "team_sheet": {"min_squad": 2},
    }
    chosen = api.patch(
        f"/api/v1/competitions/{competition_id}",
        {"settings_json": settings},
        format="json",
    )
    assert chosen.status_code == 200

    participants_url = f"/api/v1/competitions/{competition_id}/participants"
    alpha = api.post(participants_url, {"name": "Alpha", "kind": "team"}, format="json")
    bravo = api.post(participants_url, {"name": "Bravo", "kind": "team"}, format="json")
    assert alpha.status_code == 201
    assert bravo.status_code == 201
    open_team_entry(api, competition_id, settings)

    player = User.objects.create_user(
        email="rethink@example.com", password="s3cret-password", display_name="Rethink"
    )
    drafted = api.post(
        f"/api/v1/competitions/{competition_id}/draft",
        {"user": str(player.id)},
        format="json",
    )
    assert drafted.status_code == 201
    assert drafted.data["pick"]["team_name"] == "Alpha"
    assert any(row["user"] == str(player.id) for row in drafted.data["picks"])

    undone = api.post(
        f"/api/v1/competitions/{competition_id}/draft",
        {"user": str(player.id)},
        format="json",
    )
    assert undone.status_code == 200
    assert undone.data["undrafted"] is True
    assert undone.data["on_the_clock"]["name"] == "Alpha"
    assert str(player.id) not in {row["user"] for row in undone.data["picks"]}
    assert player.display_name not in team_roster(api, competition_id, alpha.data["id"])

    redrafted = api.post(
        f"/api/v1/competitions/{competition_id}/draft",
        {"user": str(player.id)},
        format="json",
    )
    assert redrafted.status_code == 201
    assert redrafted.data["pick"]["status"] == "accepted"
    assert redrafted.data["pick"]["team_name"] == "Alpha"
    assert player.display_name in team_roster(api, competition_id, alpha.data["id"])


def test_a_drafted_team_can_add_players_as_it_grows(api):
    from apps.accounts.models import User

    created = api.post("/api/v1/competitions", {"name": "Growing draft"}, format="json")
    assert created.status_code == 201
    competition_id = created.data["id"]
    settings = {
        "participant_type": "team",
        "team_entry": "draft",
        "team_sheet": {"min_squad": 2},
    }
    chosen = api.patch(
        f"/api/v1/competitions/{competition_id}",
        {"settings_json": settings},
        format="json",
    )
    assert chosen.status_code == 200

    participants_url = f"/api/v1/competitions/{competition_id}/participants"
    alpha = api.post(participants_url, {"name": "Alpha", "kind": "team"}, format="json")
    bravo = api.post(participants_url, {"name": "Bravo", "kind": "team"}, format="json")
    assert alpha.status_code == 201
    assert bravo.status_code == 201
    open_team_entry(api, competition_id, settings)

    for index in range(4):
        player = User.objects.create_user(
            email=f"grow{index}@example.com",
            password="s3cret-password",
            display_name=f"Grow {index}",
        )
        drafted = api.post(
            f"/api/v1/competitions/{competition_id}/draft",
            {"user": str(player.id)},
            format="json",
        )
        assert drafted.status_code == 201

    overflow = User.objects.create_user(
        email="overflow@example.com", password="s3cret-password", display_name="Overflow"
    )
    kept_drafting = api.post(
        f"/api/v1/competitions/{competition_id}/draft",
        {"user": str(overflow.id)},
        format="json",
    )
    assert kept_drafting.status_code == 201
    assert kept_drafting.data["complete"] is True
    assert kept_drafting.data["on_the_clock"]["name"] in {"Alpha", "Bravo"}

    extra = User.objects.create_user(
        email="newcomer@example.com", password="s3cret-password", display_name="Newcomer"
    )
    grown = api.post(
        f"{participants_url}/{alpha.data['id']}/picks",
        {"user": str(extra.id)},
        format="json",
    )
    assert grown.status_code == 201
    assert grown.data["status"] == "accepted"
    assert "Newcomer" in team_roster(api, competition_id, alpha.data["id"])
    assert str(grown.data["participant"]) == str(alpha.data["id"])


def test_non_owner_cannot_delete_a_competition(competition, other_user):
    from rest_framework.test import APIClient

    Membership.objects.create(competition=competition, user=other_user, role=Role.ADMIN)
    client = APIClient()
    client.force_authenticate(user=other_user)

    response = client.delete(f"/api/v1/competitions/{competition.id}")
    assert response.status_code == 403
    assert Competition.objects.filter(pk=competition.id).exists()


def test_presets_include_kind_and_category_descriptions(anon_api):
    response = anon_api.get("/api/v1/competitions/presets")
    assert response.status_code == 200

    by_key = {item["key"]: item for item in response.data}
    assert "competitions" in by_key["soccer"]
    assert by_key["soccer"]["competitions"] >= 0
    counts = [item["competitions"] for item in response.data]
    assert counts == sorted(counts, reverse=True)
    assert by_key["kpi"]["lock_when_started"] is False
    assert by_key["kpi"]["scoring_locked"] is False
    assert by_key["workplace_kpi"]["scoring_locked"] is False
    cleanup = by_key["clean_and_proud"]
    assert [group["key"] for group in cleanup["measure_groups"]] == [
        "area",
        "recyclables",
        "participation",
        "cooperation",
        "lasting",
        "presentation",
        "creativity",
    ]
    assert cleanup["score_types"]
    assert {item["measure_group"] for item in cleanup["score_types"]} == {
        group["key"] for group in cleanup["measure_groups"]
    }
    kpi_keys = {item["key"] for item in by_key["kpi"]["score_types"]}
    assert {"early-arrival", "task-s", "shoutout", "policy-breach"} <= kpi_keys
    assert {item["key"] for item in by_key["workplace_kpi"]["score_types"]} == kpi_keys
    assert by_key["scrabble"]["locked"] is True
    assert by_key["darts_501"]["locked"] is True
    assert by_key["custom"]["kind"] == "custom"
    assert by_key["custom"]["scoring_categories"] == []
    assert by_key["custom"]["table_mode"] == "points"
    assert by_key["soccer"]["table_mode"] == "head_to_head"
    assert by_key["soccer"]["scoring_locked"] is True
    assert by_key["custom"]["scoring_locked"] is False
    assert "rugby" not in by_key
    assert "golf" not in by_key
    assert by_key["golf_stroke"]["table_mode"] == "points"
    assert by_key["golf_stroke"]["contest_type"] == "accumulation"
    assert by_key["golf_stroke"]["locked"] is True
    assert by_key["soccer"]["draw_resolution"] == "penalties"
    assert "rugby_union" in by_key
    assert "golf_stableford" in by_key
    assert by_key["padel"]["match_structure"] == by_key["tennis"]["match_structure"]
    assert by_key["soccer"]["group"] == "ball"
    assert by_key["soccer"]["group_label"] == "Ball sports"
    assert by_key["futsal"]["group"] == "ball"
    assert by_key["futsal"]["family"] == "football"
    assert by_key["futsal"]["variant"] == "futsal"
    assert by_key["futsal"]["team_sheet"]["starters"] == 5
    assert by_key["futsal"]["team_sheet"]["min_squad"] == 5
    assert by_key["soccer"]["family"] == "football"
    assert by_key["soccer"]["variant"] == "association"
    assert by_key["soccer_women"]["category"] == "women"
    assert by_key["rugby_union"]["family"] == "rugby_union"
    assert by_key["rugby_union"]["variant"] == "fifteens"
    assert by_key["rugby_union"]["league_points"]["win"] == 4
    assert by_key["rugby_league"]["league_points"]["win"] == 2
    assert by_key["rugby_sevens"]["family"] == "rugby_union"
    assert by_key["beach_soccer"]["league_points"]["penalty_win"] == 1
    assert by_key["walking_football"]["locked"] is False
    assert by_key["arena_soccer"]["locked"] is False
    assert by_key["freestyle_football"]["locked"] is False
    assert by_key["freestyle_football"]["participant_type"] == "individual"
    assert by_key["swimming"]["group"] == "olympic"
    assert by_key["ice_hockey"]["group"] == "winter"
    assert by_key["tennis"]["group"] == "racket"
    assert by_key["chess"]["group"] == "board"
    assert by_key["golf_stroke"]["group"] == "golf"
    assert by_key["darts_501"]["group"] == "target"
    assert by_key["custom"]["group"] == ""
    assert by_key["kpi"]["group"] == ""
    assert by_key["clean_and_proud"]["group"] == ""
    assert "cleaning" not in by_key


def test_every_sport_preset_has_a_create_page_group():
    from apps.competitions.preset_groups import GROUP_ORDER, group_for
    from apps.competitions.presets import PRESETS

    known = {key for key, _label in GROUP_ORDER}
    for key, preset in PRESETS.items():
        if preset.get("kind", "sport") == "sport":
            assert group_for(key) in known, key
        else:
            assert group_for(key) == "", key


def test_custom_preset_uses_points_accumulation_table(api):
    response = api.post(
        "/api/v1/competitions",
        {
            "name": "Office board",
            "preset": "custom",
            "scoring_categories": [
                {
                    "name": "Task done",
                    "description": "A listed job was finished.",
                    "points": "1",
                }
            ],
        },
        format="json",
    )
    assert response.status_code == 201

    detail = api.get(f"/api/v1/competitions/{response.data['id']}")
    assert detail.data["settings_json"]["table_mode"] == "points"
    assert detail.data["settings_json"]["scoring_basis"] == "criteria"
    assert detail.data["points_policy"]["win_points"] == "0.00"
    assert detail.data["scoring_categories"][0]["name"] == "Task done"


def test_custom_competition_requires_scoring_criteria(api):
    response = api.post(
        "/api/v1/competitions",
        {"name": "Office board", "preset": "custom"},
        format="json",
    )
    assert response.status_code == 400
    assert "scoring criterion" in str(response.data).lower()


def test_custom_has_no_fixture_schedule(api):
    response = api.post(
        "/api/v1/competitions",
        {
            "name": "Office derby",
            "preset": "custom",
            "format": "league",
            "match_weekdays": [0, 2],
            "scoring_categories": [
                {"name": "Goal", "description": "A goal in a match.", "points": "1"}
            ],
        },
        format="json",
    )
    assert response.status_code == 201
    detail = api.get(f"/api/v1/competitions/{response.data['id']}")
    assert detail.data["settings_json"]["scoring_basis"] == "criteria"
    assert detail.data["settings_json"]["table_mode"] == "points"
    assert detail.data["format"] == "freeform"
    assert detail.data["match_weekdays"] == []


def test_score_assist_accumulates_criteria_with_a_note(api, user):
    from decimal import Decimal

    from apps.competitions.models import Participant

    created = api.post(
        "/api/v1/competitions",
        {
            "name": "Office board",
            "preset": "custom",
            "scoring_basis": "criteria",
            "scoring_categories": [
                {
                    "name": "Sales closed",
                    "description": "Deals closed in the period.",
                    "points": "2",
                }
            ],
        },
        format="json",
    )
    assert created.status_code == 201
    competition_id = created.data["id"]
    detail = api.get(f"/api/v1/competitions/{competition_id}")
    category_id = detail.data["scoring_categories"][0]["id"]
    participant = Participant.objects.create(
        competition_id=competition_id, name="Ada"
    )

    awarded = api.post(
        f"/api/v1/competitions/{competition_id}/score-assist",
        {
            "kind": "criterion",
            "participant": str(participant.id),
            "scoring_category": category_id,
            "quantity": "3",
            "note": "Three enterprise deals.",
        },
        format="json",
    )
    assert awarded.status_code == 201
    assert Decimal(awarded.data["awarded"]) == Decimal("6")

    table = api.get(f"/api/v1/competitions/{competition_id}/standings")
    assert table.data["scoring_basis"] == "criteria"
    row = next(item for item in table.data["rows"] if item["participant"]["name"] == "Ada")
    assert Decimal(row["points"]) == Decimal("6")
    breakdown = table.data["breakdown"][str(participant.id)]
    assert breakdown[0]["name"] == "Sales closed"
    assert breakdown[0]["description"] == "Deals closed in the period."
    assert breakdown[0]["entries"][0]["note"] == "Three enterprise deals."


def test_points_reach_the_table_when_a_custom_league_has_no_win_rule(api):
    from decimal import Decimal

    from apps.competitions.models import Participant

    created = api.post(
        "/api/v1/competitions",
        {
            "name": "Older board",
            "preset": "custom",
            "scoring_basis": "criteria",
            "scoring_categories": [{"name": "Early arrival", "points": "2"}],
        },
        format="json",
    )
    competition = Competition.objects.get(pk=created.data["id"])
    competition.settings_json = {
        key: value
        for key, value in competition.settings_json.items()
        if key not in {"win_condition", "match_structure", "contest_type"}
    }
    competition.save(update_fields=["settings_json"])
    category = competition.scoring_categories.get()
    participant = Participant.objects.create(competition=competition, name="Ada")

    awarded = api.post(
        f"/api/v1/competitions/{competition.id}/score-assist",
        {
            "kind": "criterion",
            "participant": str(participant.id),
            "scoring_category": str(category.id),
            "quantity": "4",
            "note": "In before nine.",
        },
        format="json",
    )
    assert awarded.status_code == 201

    table = api.get(f"/api/v1/competitions/{competition.id}/standings")
    row = next(item for item in table.data["rows"] if item["participant"]["name"] == "Ada")
    assert Decimal(row["points"]) == Decimal("8")


def test_a_custom_vs_competition_uses_the_win_draw_loss_points_it_sets(api):
    from decimal import Decimal

    from apps.competitions.models import Participant
    from apps.fixtures.models import FixtureSide, ScoreEvent

    created = api.post(
        "/api/v1/competitions",
        {
            "name": "Office darts night",
            "preset": "custom",
            "scoring_basis": "results",
            "format": "league",
            "league_points": {"win": 2, "draw": 1, "loss": 0},
            "scoring_categories": [{"name": "Leg", "points": "1"}],
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    competition = Competition.objects.get(pk=created.data["id"])
    assert competition.format == "league"
    assert competition.settings_json["table_mode"] == "head_to_head"
    assert competition.settings_json["scoring_basis"] == "results"
    assert competition.settings_json["participant_type"] == "team"
    detail = api.get(f"/api/v1/competitions/{competition.id}").data
    assert detail["points_policy"]["win_points"] == "2.00"
    assert detail["points_policy"]["draw_points"] == "1.00"
    assert detail["points_policy"]["loss_points"] == "0.00"

    leg = competition.scoring_categories.get(code="leg")
    home = Participant.objects.create(competition=competition, name="Ada")
    away = Participant.objects.create(competition=competition, name="Bo")
    fixture = Fixture.objects.create(competition=competition, status=Fixture.Status.COMPLETED)
    home_side = FixtureSide.objects.create(fixture=fixture, participant=home, position=0)
    away_side = FixtureSide.objects.create(fixture=fixture, participant=away, position=1)
    ScoreEvent.objects.create(fixture=fixture, side=home_side, scoring_category=leg, quantity=3)
    ScoreEvent.objects.create(fixture=fixture, side=away_side, scoring_category=leg, quantity=1)
    fixture.recalculate_scores()

    table = api.get(f"/api/v1/competitions/{competition.id}/standings?refresh=true")
    points = {row["participant"]["name"]: Decimal(row["points"]) for row in table.data["rows"]}
    assert points == {"Ada": Decimal("2"), "Bo": Decimal("0")}

    with_bonus = api.post(
        "/api/v1/competitions",
        {
            "name": "Office rugby night",
            "preset": "custom",
            "scoring_basis": "results",
            "format": "league",
            "league_points": {"win": 4, "draw": 2, "loss": 0},
            "table_bonus": {
                "enabled": True,
                "scoring_threshold": 4,
                "scoring_points": 1,
                "scoring_code": "Try",
                "loss_margin": 7,
                "loss_points": 1,
            },
            "scoring_categories": [{"name": "Try", "points": "5"}],
        },
        format="json",
    )
    assert with_bonus.status_code == 201, with_bonus.data
    bonus_comp = Competition.objects.get(pk=with_bonus.data["id"])
    assert bonus_comp.settings_json["table_bonus"]["enabled"] is True
    assert bonus_comp.settings_json["table_bonus"]["scoring_code"] == "try"
    assert bonus_comp.points_policy.bonus_loss_margin == 7
    assert Decimal(str(bonus_comp.points_policy.bonus_loss_points)) == Decimal("1")

    try_cat = bonus_comp.scoring_categories.get(code="try")
    home = Participant.objects.create(competition=bonus_comp, name="Reds")
    away = Participant.objects.create(competition=bonus_comp, name="Blues")
    fixture = Fixture.objects.create(competition=bonus_comp, status=Fixture.Status.COMPLETED)
    home_side = FixtureSide.objects.create(fixture=fixture, participant=home, position=0)
    away_side = FixtureSide.objects.create(fixture=fixture, participant=away, position=1)
    ScoreEvent.objects.create(fixture=fixture, side=home_side, scoring_category=try_cat, quantity=4)
    ScoreEvent.objects.create(fixture=fixture, side=away_side, scoring_category=try_cat, quantity=3)
    fixture.recalculate_scores()

    bonus_table = api.get(f"/api/v1/competitions/{bonus_comp.id}/standings?refresh=true")
    bonus_points = {
        row["participant"]["name"]: (
            Decimal(row["points"]),
            Decimal(row["bonus_points"]),
        )
        for row in bonus_table.data["rows"]
    }
    # Reds: 4 for the win + 1 scoring bonus (4 tries). Blues: 1 losing bonus (lost by 5).
    assert bonus_points["Reds"] == (Decimal("5"), Decimal("1"))
    assert bonus_points["Blues"] == (Decimal("1"), Decimal("1"))

    switched_off = api.post(
        "/api/v1/competitions",
        {
            "name": "Office rugby, no bonus",
            "preset": "custom",
            "scoring_basis": "results",
            "table_bonus": {"enabled": False, "scoring_threshold": 4, "scoring_points": 1},
            "scoring_categories": [{"name": "Try", "points": "5"}],
        },
        format="json",
    )
    assert switched_off.status_code == 201, switched_off.data
    off = Competition.objects.get(pk=switched_off.data["id"])
    assert off.settings_json["table_bonus"]["enabled"] is False
    assert off.points_policy.bonus_loss_margin is None

    singles = api.post(
        "/api/v1/competitions",
        {
            "name": "Office singles",
            "preset": "custom",
            "scoring_basis": "results",
            "participant_type": "individual",
            "scoring_categories": [{"name": "Point", "points": "1"}],
        },
        format="json",
    )
    assert singles.status_code == 201, singles.data
    singles_id = singles.data["id"]
    assert Competition.objects.get(pk=singles_id).settings_json["participant_type"] == "individual"
    named_only = api.post(
        f"/api/v1/competitions/{singles_id}/participants", {"name": "Cy"}, format="json"
    )
    assert named_only.status_code == 400

    from apps.accounts.models import User

    cy = User.objects.create_user(
        email="cy@example.com", password="s3cret-password", display_name="Cy Player"
    )
    player = api.post(
        f"/api/v1/competitions/{singles_id}/participants", {"user": str(cy.id)}, format="json"
    )
    assert player.status_code == 201, player.data
    assert player.data["kind"] == "individual"
    assert player.data["name"] == cy.get_full_name()
    assert str(player.data["roster"][0]["user"]) == str(cy.id)
    again = api.post(
        f"/api/v1/competitions/{singles_id}/participants", {"user": str(cy.id)}, format="json"
    )
    assert again.status_code == 400

    accumulation = api.post(
        "/api/v1/competitions",
        {
            "name": "Still points",
            "preset": "custom",
            "scoring_basis": "criteria",
            "scoring_categories": [{"name": "Task", "points": "1"}],
        },
        format="json",
    )
    still = Competition.objects.get(pk=accumulation.data["id"])
    assert still.format == "freeform"
    assert still.settings_json["table_mode"] == "points"


def test_custom_league_records_match_events_with_time_and_player(api):
    from apps.competitions.models import Participant, RosterMember
    from apps.fixtures.models import FixtureSide, PlayerMatchRating

    created = api.post(
        "/api/v1/competitions",
        {
            "name": "League night",
            "preset": "custom",
            "scoring_basis": "results",
            "format": "league",
            "scoring_categories": [{"name": "Test1", "points": "1"}],
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    competition_id = created.data["id"]
    detail = api.get(f"/api/v1/competitions/{competition_id}").data
    codes = {item["code"]: item for item in detail["scoring_categories"]}
    assert "test1" in codes
    assert "yellow-card" in codes
    assert "red-card" in codes
    assert detail["settings_json"]["time_limit_minutes"] == 90

    home = Participant.objects.create(
        competition_id=competition_id, name="Lions", kind="team"
    )
    away = Participant.objects.create(
        competition_id=competition_id, name="Sharks", kind="team"
    )
    scorer = RosterMember.objects.create(participant=home, name="Lebo Maseko", number=9)
    booked = RosterMember.objects.create(participant=away, name="Sipho Dlamini", number=11)
    fixture = Fixture.objects.create(
        competition_id=competition_id, status=Fixture.Status.LIVE, label="Round 1"
    )
    home_side = FixtureSide.objects.create(fixture=fixture, participant=home, position=0)
    away_side = FixtureSide.objects.create(fixture=fixture, participant=away, position=1)

    goal = api.post(
        f"/api/v1/fixtures/{fixture.id}/events",
        {
            "side": str(home_side.id),
            "scoring_category": codes["test1"]["id"],
            "quantity": "1",
            "player": str(scorer.id),
            "minute": 12,
        },
        format="json",
    )
    assert goal.status_code == 201, goal.data
    card = api.post(
        f"/api/v1/fixtures/{fixture.id}/events",
        {
            "side": str(away_side.id),
            "scoring_category": codes["yellow-card"]["id"],
            "quantity": "1",
            "player": str(booked.id),
            "minute": 29,
        },
        format="json",
    )
    assert card.status_code == 201, card.data
    PlayerMatchRating.objects.create(fixture=fixture, player=scorer, rating="8.1")

    listed = api.get(f"/api/v1/competitions/{competition_id}/fixtures")
    row = listed.data["results"][0]
    kinds = {item["kind"] for item in row["highlights"]}
    assert kinds == {"score", "yellow"}
    by_minute = {item["minute"]: item for item in row["highlights"]}
    assert by_minute[12]["player_name"] == "Lebo Maseko"
    assert by_minute[29]["player_name"] == "Sipho Dlamini"
    assert row["ratings"][0]["rating"] == "8.1"


def test_custom_knockout_records_match_events_with_time_and_player(api):
    from apps.competitions.models import Participant, RosterMember
    from apps.fixtures.models import FixtureSide, PlayerMatchRating

    created = api.post(
        "/api/v1/competitions",
        {
            "name": "Cup night",
            "preset": "custom",
            "scoring_basis": "results",
            "format": "knockout",
            "scoring_categories": [{"name": "Test1", "points": "1"}],
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    competition_id = created.data["id"]
    detail = api.get(f"/api/v1/competitions/{competition_id}").data
    codes = {item["code"]: item for item in detail["scoring_categories"]}
    assert "test1" in codes
    assert "yellow-card" in codes
    assert "red-card" in codes
    assert detail["settings_json"]["time_limit_minutes"] == 90

    home = Participant.objects.create(
        competition_id=competition_id, name="Lions", kind="team"
    )
    away = Participant.objects.create(
        competition_id=competition_id, name="Sharks", kind="team"
    )
    scorer = RosterMember.objects.create(participant=home, name="Sipho Dlamini", number=9)
    booked = RosterMember.objects.create(participant=away, name="Thabo Nkosi", number=4)
    fixture = Fixture.objects.create(
        competition_id=competition_id, status=Fixture.Status.LIVE, label="Final"
    )
    home_side = FixtureSide.objects.create(fixture=fixture, participant=home, position=0)
    away_side = FixtureSide.objects.create(fixture=fixture, participant=away, position=1)

    goal = api.post(
        f"/api/v1/fixtures/{fixture.id}/events",
        {
            "side": str(home_side.id),
            "scoring_category": codes["test1"]["id"],
            "quantity": "1",
            "player": str(scorer.id),
            "minute": 23,
        },
        format="json",
    )
    assert goal.status_code == 201, goal.data
    assert goal.data["player_name"] == "Sipho Dlamini"
    assert goal.data["minute"] == 23

    card = api.post(
        f"/api/v1/fixtures/{fixture.id}/events",
        {
            "side": str(away_side.id),
            "scoring_category": codes["yellow-card"]["id"],
            "quantity": "1",
            "player": str(booked.id),
            "minute": 41,
        },
        format="json",
    )
    assert card.status_code == 201, card.data

    PlayerMatchRating.objects.create(fixture=fixture, player=scorer, rating="8.4")

    listed = api.get(f"/api/v1/competitions/{competition_id}/fixtures")
    row = listed.data["results"][0]
    kinds = {item["kind"] for item in row["highlights"]}
    assert kinds == {"score", "yellow"}
    by_minute = {item["minute"]: item for item in row["highlights"]}
    assert by_minute[23]["player_name"] == "Sipho Dlamini"
    assert by_minute[23]["label"] == "Test1"
    assert by_minute[41]["player_name"] == "Thabo Nkosi"
    assert row["ratings"][0]["player_name"] == "Sipho Dlamini"
    assert row["ratings"][0]["rating"] == "8.4"


def test_individual_entrants_are_picked_from_profiles(api):
    from apps.accounts.models import User

    ada = User.objects.create_user(
        email="ada.player@example.com", password="s3cret-password", display_name="Ada Player"
    )
    for preset in ("chess", "tennis"):
        created = api.post(
            "/api/v1/competitions", {"name": f"{preset} club", "preset": preset}, format="json"
        )
        assert created.status_code == 201, created.data
        url = f"/api/v1/competitions/{created.data['id']}/participants"
        typed = api.post(url, {"name": "Typed name"}, format="json")
        assert typed.status_code == 400
        picked = api.post(url, {"user": str(ada.id)}, format="json")
        assert picked.status_code == 201, picked.data
        assert picked.data["kind"] == "individual"
        assert picked.data["name"] == ada.get_full_name()


def test_a_fully_custom_competition_needs_no_preset(api):
    created = api.post(
        "/api/v1/competitions",
        {"name": "Office Table Tennis Ladder", "format": "ladder", "sport": "table tennis"},
        format="json",
    )
    competition_id = created.data["id"]

    rally = api.post(
        f"/api/v1/competitions/{competition_id}/scoring-categories",
        {"name": "Rally", "code": "rally", "points": "1"},
        format="json",
    )
    assert rally.status_code == 201

    rule = api.post(
        f"/api/v1/competitions/{competition_id}/rules",
        {"name": "Serving", "description": "Two serves each, alternating."},
        format="json",
    )
    assert rule.status_code == 201

    policy = api.patch(
        f"/api/v1/competitions/{competition_id}/points-policy",
        {"win_points": "2", "draw_points": "0", "allow_draws": False},
        format="json",
    )
    assert policy.status_code == 200
    assert policy.data["win_points"] == "2.00"


def test_private_competitions_are_hidden_from_non_members(api, anon_api, user, other_user):
    from django.contrib.auth import get_user_model
    from rest_framework.test import APIClient
    from rest_framework_simplejwt.tokens import AccessToken

    from apps.competitions.invites import send_invite
    from apps.competitions.models import CompetitionInvite

    User = get_user_model()
    private = Competition.objects.create(name="Invite Only", owner=user, is_private=True)
    Membership.objects.create(competition=private, user=user, role=Role.OWNER)

    assert anon_api.get("/api/v1/competitions").data["count"] == 0
    assert anon_api.get(f"/api/v1/competitions/{private.id}").status_code == 404

    # The owner can still see it.
    assert api.get(f"/api/v1/competitions/{private.id}").status_code == 200

    outsider = APIClient()
    outsider.force_authenticate(user=other_user)
    assert outsider.get(f"/api/v1/competitions/{private.id}").status_code == 404
    assert outsider.post(f"/api/v1/competitions/{private.id}/follow", {}, format="json").status_code == 404

    # Platform staff can open private leagues for support without joining.
    staff = User.objects.create_user(
        email="staff-private@example.com", password="s3cret-password", display_name="Staff"
    )
    staff.is_staff = True
    staff.save(update_fields=["is_staff"])
    staff_api = APIClient()
    staff_api.credentials(HTTP_AUTHORIZATION=f"Bearer {AccessToken.for_user(staff)}")
    assert staff_api.get(f"/api/v1/competitions/{private.id}").status_code == 200
    assert "Invite Only" in {
        row["name"] for row in staff_api.get("/api/v1/competitions").data["results"]
    }

    invite = send_invite(private, other_user, Role.MEMBER, user)
    assert invite.status == CompetitionInvite.Status.PENDING
    # Invitees can open the private competition and accept from notifications.
    assert outsider.get(f"/api/v1/competitions/{private.id}").status_code == 200
    accepted = outsider.post(f"/api/v1/invites/{invite.id}/accept", {}, format="json")
    assert accepted.status_code == 200, accepted.data
    assert Membership.objects.filter(competition=private, user=other_user).exists()


def test_members_cannot_edit_scoring(competition, other_user, rugby_scoring):
    from rest_framework.test import APIClient

    Membership.objects.create(competition=competition, user=other_user, role=Role.MEMBER)
    client = APIClient()
    client.force_authenticate(user=other_user)

    response = client.post(
        f"/api/v1/competitions/{competition.id}/scoring-categories",
        {"name": "Bonus", "code": "bonus", "points": "1"},
        format="json",
    )
    assert response.status_code == 403


def test_appointed_scorers_can_record_but_not_restructure(
    competition, other_user, rugby_scoring, participants
):
    from rest_framework.test import APIClient

    Membership.objects.create(competition=competition, user=other_user, role=Role.SCORER)
    client = APIClient()
    client.force_authenticate(user=other_user)

    fixture = Fixture.objects.create(competition=competition, status=Fixture.Status.LIVE)
    from apps.fixtures.models import FixtureSide

    side = FixtureSide.objects.create(
        fixture=fixture, participant=participants[0], position=0
    )
    FixtureSide.objects.create(fixture=fixture, participant=participants[1], position=1)

    from apps.competitions.models import RosterMember
    from apps.fixtures.models import FixtureReferee

    # Live events need an accepted appointment on this match.
    FixtureReferee.objects.create(
        fixture=fixture, user=other_user, status=FixtureReferee.Status.ACCEPTED
    )
    scorer = RosterMember.objects.create(participant=participants[0], name="Try scorer")
    recorded = client.post(
        f"/api/v1/fixtures/{fixture.id}/events",
        {
            "side": str(side.id),
            "scoring_category": str(rugby_scoring["try"].id),
            "quantity": "1",
            "player": str(scorer.id),
        },
        format="json",
    )
    assert recorded.status_code == 201, recorded.data

    # Creating fixtures is an admin action.
    blocked = client.post(
        f"/api/v1/competitions/{competition.id}/fixtures",
        {"label": "Extra match"},
        format="json",
    )
    assert blocked.status_code == 403


def test_an_admin_can_appoint_another_admin_and_a_referee_scores_one_game(
    api, competition, other_user, rugby_scoring, participants
):
    from rest_framework.test import APIClient

    from apps.accounts.models import User
    from apps.fixtures.models import FixtureSide

    invited = api.post(
        f"/api/v1/competitions/{competition.id}/members",
        {"user_id": str(other_user.id), "role": "admin"},
        format="json",
    )
    assert invited.status_code == 201
    assert invited.data["role"] == "admin"
    assert invited.data["status"] == "pending"
    invitee = APIClient()
    invitee.force_authenticate(user=other_user)
    assert invitee.post(f"/api/v1/invites/{invited.data['id']}/accept").status_code == 200
    appointed = competition.memberships.get(user=other_user)
    assert appointed.role == "admin"

    changed = api.patch(
        f"/api/v1/competitions/{competition.id}/members/{appointed.id}",
        {"role": "member"},
        format="json",
    )
    assert changed.status_code == 200
    assert changed.data["role"] == "member"

    fixture = Fixture.objects.create(competition=competition, status=Fixture.Status.LIVE)
    side = FixtureSide.objects.create(fixture=fixture, participant=participants[0], position=0)
    FixtureSide.objects.create(fixture=fixture, participant=participants[1], position=1)
    referee = User.objects.create_user(
        email="referee@example.com", password="s3cret-password", display_name="Referee"
    )
    assigned = api.post(
        f"/api/v1/competitions/{competition.id}/fixtures/{fixture.id}/referees",
        {"user": str(referee.id)},
        format="json",
    )
    assert assigned.status_code == 201
    assert assigned.data["referees"][0]["email"] == "referee@example.com"
    from apps.fixtures.models import FixtureReferee

    appointment = FixtureReferee.objects.get(fixture=fixture, user=referee)
    official = APIClient()
    official.force_authenticate(user=referee)
    assert official.post(
        f"/api/v1/referees/appointments/{appointment.id}/respond",
        {"accept": True},
        format="json",
    ).status_code == 200

    scorer = APIClient()
    scorer.force_authenticate(user=other_user)
    Membership.objects.filter(competition=competition, user=other_user).update(role=Role.SCORER)
    from apps.fixtures.officials import user_can_live_score

    assert user_can_live_score(fixture, other_user) is False
    assert user_can_live_score(fixture, competition.owner) is True

    from apps.competitions.models import RosterMember

    scorer_player = RosterMember.objects.create(
        participant=participants[0], name="No. 8", number=8
    )
    recorded = official.post(
        f"/api/v1/fixtures/{fixture.id}/events",
        {
            "side": str(side.id),
            "scoring_category": str(rugby_scoring["try"].id),
            "quantity": "1",
            "player": str(scorer_player.id),
        },
        format="json",
    )
    assert recorded.status_code == 201, recorded.data


def test_score_event_updates_the_fixture_score(api, competition, rugby_scoring, participants, user):
    from apps.fixtures.models import FixtureReferee, FixtureSide

    fixture = Fixture.objects.create(competition=competition, status=Fixture.Status.LIVE)
    side = FixtureSide.objects.create(fixture=fixture, participant=participants[0], position=0)
    FixtureSide.objects.create(fixture=fixture, participant=participants[1], position=1)
    FixtureReferee.objects.create(
        fixture=fixture,
        user=user,
        role=FixtureReferee.Role.REFEREE,
        status=FixtureReferee.Status.ACCEPTED,
    )
    from apps.competitions.models import RosterMember

    scorer = RosterMember.objects.create(
        participant=participants[0], name="Try scorer", number=8
    )

    recorded = api.post(
        f"/api/v1/fixtures/{fixture.id}/events",
        {
            "side": str(side.id),
            "scoring_category": str(rugby_scoring["try"].id),
            "quantity": "1",
            "minute": 12,
            "player": str(scorer.id),
        },
        format="json",
    )
    assert recorded.status_code == 201, recorded.data

    detail = api.get(f"/api/v1/competitions/{competition.id}/fixtures/{fixture.id}")
    scores = {item["participant"]["name"]: item["score"] for item in detail.data["sides"]}

    assert scores[participants[0].name] == "5.00"
    assert len(detail.data["events"]) == 1


def test_scoring_names_the_player_and_rates_the_game(
    api, competition, rugby_scoring, other_user
):
    from rest_framework.test import APIClient

    from apps.accounts.models import User
    from apps.competitions.models import Participant, RosterMember
    from apps.fixtures.models import FixtureSide

    mate = User.objects.create_user(
        email="mate@example.com", password="s3cret-password", display_name="Mate"
    )
    mate.bio = "Plays on the wing."
    mate.save(update_fields=["bio"])
    created = api.post(
        f"/api/v1/competitions/{competition.id}/participants",
        {"name": "Wings", "kind": "team"},
        format="json",
    )
    assert created.status_code == 201
    mate_row = RosterMember.objects.create(
        participant_id=created.data["id"], user=mate, name="Mate"
    )
    RosterMember.objects.create(
        participant_id=created.data["id"], user=other_user, name="Member"
    )
    roster_id = str(mate_row.id)
    opponent = Participant.objects.create(competition=competition, name="The Rest")
    fixture = Fixture.objects.create(
        competition=competition, label="Week 1", status=Fixture.Status.LIVE
    )
    side = FixtureSide.objects.create(
        fixture=fixture, participant_id=created.data["id"], position=0
    )
    FixtureSide.objects.create(fixture=fixture, participant=opponent, position=1)

    missing = api.post(
        f"/api/v1/fixtures/{fixture.id}/events",
        {
            "side": str(side.id),
            "scoring_category": str(rugby_scoring["try"].id),
            "quantity": "1",
        },
        format="json",
    )
    assert missing.status_code == 400

    recorded = api.post(
        f"/api/v1/fixtures/{fixture.id}/events",
        {
            "side": str(side.id),
            "scoring_category": str(rugby_scoring["try"].id),
            "quantity": "1",
            "minute": 23,
            "player": roster_id,
        },
        format="json",
    )
    assert recorded.status_code == 201
    assert recorded.data["player_name"] == "Mate"
    assert recorded.data["minute"] == 23

    first = User.objects.create_user(email="rater-one@example.com", password="s3cret-password")
    second = User.objects.create_user(email="rater-two@example.com", password="s3cret-password")
    raters = f"/api/v1/competitions/{competition.id}/fixtures/{fixture.id}/raters"
    assert api.post(raters, {"user": str(first.id)}, format="json").status_code == 201
    assert api.post(raters, {"user": str(second.id)}, format="json").status_code == 201
    for person in (first, second):
        client = APIClient()
        client.force_authenticate(person)
        marked = client.put(
            f"{raters}/ratings",
            {"ratings": [{"player": roster_id, "rating": "7.5"}]},
            format="json",
        )
        assert marked.status_code == 200, marked.data

    detail = api.get(f"/api/v1/competitions/{competition.id}/fixtures/{fixture.id}")
    assert detail.data["ratings"][0]["player_name"] == "Mate"
    assert detail.data["ratings"][0]["rating"] == "7.5"
    assert detail.data["events"][0]["player_name"] == "Mate"

    card = api.get(f"/api/v1/competitions/{competition.id}/players/{mate.id}")
    assert card.status_code == 200
    assert card.data["profile"]["bio"] == "Plays on the wing."
    assert card.data["team"]["name"] == "Wings"
    assert card.data["timeline"][0]["minute"] == 23
    assert card.data["timeline"][0]["category"] == "Try"
    assert card.data["ratings"][0]["rating"] == "7.5"
    assert card.data["totals"][0]["category"] == "Try"


def test_goals_and_cards_belong_to_a_profile_on_the_match_and_the_player(api):
    from apps.accounts.models import User
    from apps.competitions.models import Participant, RosterMember
    from apps.fixtures.models import Fixture, FixtureSide

    created = api.post(
        "/api/v1/competitions",
        {"name": "Profile events", "preset": "soccer"},
        format="json",
    )
    assert created.status_code == 201
    competition_id = created.data["id"]
    categories = {
        item["code"]: item["id"]
        for item in api.get(f"/api/v1/competitions/{competition_id}").data["scoring_categories"]
    }
    player = User.objects.create_user(
        email="striker@example.com", password="s3cret-password", display_name="Striker"
    )
    home = Participant.objects.create(
        competition_id=competition_id, name="Home", kind="team"
    )
    away = Participant.objects.create(
        competition_id=competition_id, name="Away", kind="team"
    )
    roster = RosterMember.objects.create(participant=home, user=player, name="Striker")
    fixture = Fixture.objects.create(
        competition_id=competition_id, label="Match stats", status=Fixture.Status.LIVE
    )
    home_side = FixtureSide.objects.create(fixture=fixture, participant=home, position=0)
    FixtureSide.objects.create(fixture=fixture, participant=away, position=1)

    missing = api.post(
        f"/api/v1/fixtures/{fixture.id}/events",
        {"side": str(home_side.id), "scoring_category": categories["yellow-card"], "quantity": "1"},
        format="json",
    )
    assert missing.status_code == 400

    for code in ("goal", "own-goal", "yellow-card", "red-card"):
        recorded = api.post(
            f"/api/v1/fixtures/{fixture.id}/events",
            {
                "side": str(home_side.id),
                "scoring_category": categories[code],
                "quantity": "1",
                "player": str(roster.id),
            },
            format="json",
        )
        assert recorded.status_code == 201, recorded.data
        assert str(recorded.data["player_user_id"]) == str(player.id)

    detail = api.get(f"/api/v1/competitions/{competition_id}/fixtures/{fixture.id}")
    names = {event["scoring_category_name"] for event in detail.data["events"]}
    assert names == {"Goal", "Own goal", "Yellow card", "Red card"}
    assert all(event["player_name"] == "Striker" for event in detail.data["events"])
    scores = {item["participant"]["name"]: item["score"] for item in detail.data["sides"]}
    assert scores["Home"] == "1.00"
    assert scores["Away"] == "1.00"

    card = api.get(f"/api/v1/competitions/{competition_id}/players/{player.id}")
    totals = {item["code"]: item for item in card.data["totals"]}
    assert set(totals) == {"goal", "own-goal", "yellow-card", "red-card"}
    assert totals["goal"]["count"] == "1.00"
    assert totals["yellow-card"]["affects_score"] is False
    assert card.data["timeline"][0]["category"] in names


def test_an_event_cannot_reference_another_competitions_category(
    api, competition, participants, user
):
    from apps.competitions.models import ScoringCategory
    from apps.fixtures.models import FixtureSide

    other = Competition.objects.create(name="Other", owner=user)
    foreign = ScoringCategory.objects.create(
        competition=other, name="Goal", code="goal", points=1
    )

    fixture = Fixture.objects.create(competition=competition, status=Fixture.Status.LIVE)
    side = FixtureSide.objects.create(fixture=fixture, participant=participants[0], position=0)

    response = api.post(
        f"/api/v1/fixtures/{fixture.id}/events",
        {"side": str(side.id), "scoring_category": str(foreign.id), "quantity": "1"},
        format="json",
    )
    assert response.status_code == 400


def test_a_game_needs_a_time_limit_and_a_referee_before_kickoff(api, other_user):
    from rest_framework.test import APIClient

    from apps.competitions.models import Participant, RosterMember
    from apps.fixtures.models import FixtureSide

    created = api.post(
        "/api/v1/competitions",
        {"name": "Timed league", "preset": "soccer"},
        format="json",
    )
    assert created.status_code == 201
    competition_id = created.data["id"]
    settings = api.get(f"/api/v1/competitions/{competition_id}").data["settings_json"]
    assert settings["time_limit_minutes"] == 90
    assert settings["overtime_minutes"] == 30

    home = Participant.objects.create(competition_id=competition_id, name="Home", kind="team")
    away = Participant.objects.create(competition_id=competition_id, name="Away", kind="team")
    fixture = Fixture.objects.create(competition_id=competition_id, label="Kickoff")
    home_side = FixtureSide.objects.create(fixture=fixture, participant=home, position=0)
    away_side = FixtureSide.objects.create(fixture=fixture, participant=away, position=1)
    assert fixture.duration_minutes == 90
    assert fixture.overtime_minutes == 30

    detail_url = f"/api/v1/competitions/{competition_id}/fixtures/{fixture.id}"
    # Owner/admin may stand in as referee, so only team-sheet blockers remain for them.
    assert api.get(detail_url).data["kickoff_problems"] == [
        "Submit Home's team sheet before kickoff.",
        "Submit Away's team sheet before kickoff.",
    ]
    # Soccer: live/completed come from phase actions, not set-status.
    blocked = api.post(f"{detail_url}/set-status", {"status": "live"}, format="json")
    assert blocked.status_code in {400, 403}

    cleared = api.patch(detail_url, {"duration_minutes": None}, format="json")
    assert cleared.status_code == 400
    no_overtime = api.patch(detail_url, {"overtime_minutes": 0}, format="json")
    assert no_overtime.status_code == 200
    assert no_overtime.data["overtime_minutes"] == 0

    invited = api.post(
        f"/api/v1/competitions/{competition_id}/members",
        {"user_id": str(other_user.id), "role": "scorer"},
        format="json",
    )
    scorer = APIClient()
    scorer.force_authenticate(user=other_user)
    assert scorer.post(f"/api/v1/invites/{invited.data['id']}/accept").status_code == 200
    denied = scorer.patch(detail_url, {"overtime_minutes": 10}, format="json")
    assert denied.status_code == 403

    assigned = api.post(f"{detail_url}/referees", {"user": str(other_user.id)}, format="json")
    assert assigned.status_code in {200, 201}
    from apps.fixtures.models import FixtureReferee

    appointment = FixtureReferee.objects.get(fixture=fixture, user=other_user)
    # Non-admin members still need the appointed referee to accept.
    assert "The appointed referee must accept before kickoff." in scorer.get(detail_url).data[
        "kickoff_problems"
    ]
    assert scorer.post(
        f"/api/v1/referees/appointments/{appointment.id}/respond",
        {"accept": True},
        format="json",
    ).status_code == 200
    assert api.get(detail_url).data["kickoff_problems"] == [
        "Submit Home's team sheet before kickoff.",
        "Submit Away's team sheet before kickoff.",
    ]

    def sheet(team):
        members = [
            RosterMember.objects.create(participant=team, name=f"{team.name} {index}", number=index)
            for index in range(1, 15)
        ]
        return {
            "formation": "4-4-2",
            "captain": str(members[0].id),
            "starters": [
                {"player": str(member.id), "slot": index, "number": member.number}
                for index, member in enumerate(members[:11])
            ],
            "bench": [
                {"player": str(member.id), "number": member.number}
                for member in members[11:]
            ],
        }

    assert api.put(f"{detail_url}/team-sheets/{home_side.id}", sheet(home), format="json").status_code == 200
    still_away = api.get(detail_url).data["kickoff_problems"]
    assert still_away == ["Submit Away's team sheet before kickoff."]
    assert api.put(f"{detail_url}/team-sheets/{away_side.id}", sheet(away), format="json").status_code == 200
    assert api.get(detail_url).data["kickoff_problems"] == []
    started = scorer.post(f"{detail_url}/phase", {"action": "kick_off"}, format="json")
    assert started.status_code == 200
    assert started.data["status"] == "live"

    must_keep = api.patch(
        f"/api/v1/competitions/{competition_id}",
        {"settings_json": {**settings, "time_limit_minutes": 0}},
        format="json",
    )
    assert must_keep.status_code == 400


def test_generating_a_round_robin_schedules_every_pairing(api, competition, participants):
    response = api.post(
        f"/api/v1/competitions/{competition.id}/fixtures/generate",
        {
            "method": "round_robin",
            "starts_on": str(date(2026, 9, 5)),
            "weekdays": [5],  # Saturdays
            "kickoff": "15:00:00",
        },
        format="json",
    )

    assert response.status_code == 201
    # Four participants play three rounds of two matches each.
    assert len(response.data) == 6
    assert {fixture["round_number"] for fixture in response.data} == {1, 2, 3}

    dates = {fixture["scheduled_at"][:10] for fixture in response.data}
    assert dates == {"2026-09-05", "2026-09-12", "2026-09-19"}


def test_league_and_knockout_inserts_a_cup_day_after_league_match_days(api, competition, participants):
    created = api.post(
        "/api/v1/competitions",
        {
            "name": "League plus cup",
            "format": "league_knockout",
            "cup_every_league_rounds": 2,
            "preset": "soccer",
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    assert created.data["format"] == "league_knockout"
    assert created.data["settings_json"]["cup_every_league_rounds"] == 2
    competition_id = created.data["id"]
    for name in ("North", "South", "East", "West"):
        added = api.post(
            f"/api/v1/competitions/{competition_id}/participants",
            {"name": name, "kind": "team"},
            format="json",
        )
        assert added.status_code == 201

    response = api.post(
        f"/api/v1/competitions/{competition_id}/fixtures/generate",
        {
            "method": "league_knockout",
            "starts_on": "2026-09-05",
            "weekdays": [5],
            "kickoff": "15:00:00",
            "cup_every_league_rounds": 2,
        },
        format="json",
    )
    assert response.status_code == 201, response.data
    league = [row for row in response.data if row["label"].startswith("League")]
    cup = [row for row in response.data if row["label"].startswith("Cup")]
    assert len(league) == 6
    assert len(cup) == 2
    by_day: dict[str, set[str]] = {}
    for row in response.data:
        day = row["scheduled_at"][:10]
        kind = "cup" if row["label"].startswith("Cup") else "league"
        by_day.setdefault(day, set()).add(kind)
    assert by_day["2026-09-05"] == {"league"}
    assert by_day["2026-09-12"] == {"league"}
    assert by_day["2026-09-19"] == {"cup"}
    assert by_day["2026-09-26"] == {"league"}
    detail = api.get(f"/api/v1/competitions/{competition_id}")
    assert detail.data["settings_json"]["cup_slot_datetimes"]


def test_a_league_runs_named_cups_one_at_a_time(api):
    from apps.competitions.models import Competition

    created = api.post(
        "/api/v1/competitions",
        {
            "name": "Two cups",
            "format": "league_knockout",
            "cup_every_league_rounds": 1,
            "cups": ["Shield", "Plate"],
            "preset": "soccer",
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    assert created.data["settings_json"]["cups"] == ["Shield", "Plate"]
    competition_id = created.data["id"]
    for name in ("Alpha", "Bravo"):
        added = api.post(
            f"/api/v1/competitions/{competition_id}/participants",
            {"name": name, "kind": "team"},
            format="json",
        )
        assert added.status_code == 201

    duplicate = api.post(
        "/api/v1/competitions",
        {
            "name": "Clashing cups",
            "format": "league_knockout",
            "cups": ["Cup", "cup"],
            "preset": "soccer",
        },
        format="json",
    )
    assert duplicate.status_code == 400

    generated = api.post(
        f"/api/v1/competitions/{competition_id}/fixtures/generate",
        {
            "method": "league_knockout",
            "starts_on": "2026-09-05",
            "weekdays": [5],
            "kickoff": "15:00:00",
            "cup_every_league_rounds": 1,
            "cups": ["Shield", "Plate"],
        },
        format="json",
    )
    assert generated.status_code == 201, generated.data
    shield = [row for row in generated.data if "Shield" in row["label"]]
    plate = [row for row in generated.data if "Plate" in row["label"]]
    assert shield
    assert not plate

    blocked = api.post(
        f"/api/v1/competitions/{competition_id}/start-cup",
        {"name": "Plate"},
        format="json",
    )
    assert blocked.status_code == 400

    competition = Competition.objects.get(pk=competition_id)
    for fixture in competition.fixtures.filter(stage__name="Shield"):
        fixture.status = Fixture.Status.COMPLETED
        fixture.save(update_fields=["status", "updated_at"])
        for side in fixture.sides.all():
            side.outcome = "win" if side.is_home else "loss"
            side.save(update_fields=["outcome", "updated_at"])

    started = api.post(
        f"/api/v1/competitions/{competition_id}/start-cup",
        {"name": "Plate"},
        format="json",
    )
    assert started.status_code == 201, started.data
    assert started.data["stage"]["name"] == "Plate"
    assert started.data["fixtures"]

    renamed = api.patch(
        f"/api/v1/competitions/{competition_id}",
        {"cups": ["Community Shield", "Plate"]},
        format="json",
    )
    assert renamed.status_code == 400

    shield_stage = next(
        stage for stage in api.get(f"/api/v1/competitions/{competition_id}").data["stages"]
        if stage["kind"] == "knockout" and stage["name"] == "Shield"
    )
    plate_stage = next(
        stage for stage in api.get(f"/api/v1/competitions/{competition_id}").data["stages"]
        if stage["kind"] == "knockout" and stage["name"] == "Plate"
    )
    updated = api.patch(
        f"/api/v1/competitions/{competition_id}",
        {
            "cups": [
                {"id": shield_stage["id"], "name": "Community Shield"},
                {"id": plate_stage["id"], "name": "Plate"},
                {"name": "Vase"},
            ]
        },
        format="json",
    )
    assert updated.status_code == 200, updated.data
    detail = api.get(f"/api/v1/competitions/{competition_id}")
    names = [stage["name"] for stage in detail.data["stages"] if stage["kind"] == "knockout"]
    assert names == ["Community Shield", "Plate", "Vase"]
    assert detail.data["settings_json"]["cups"] == ["Community Shield", "Plate", "Vase"]

    dropped = api.patch(
        f"/api/v1/competitions/{competition_id}",
        {"cups": [{"id": shield_stage["id"], "name": "Community Shield"}]},
        format="json",
    )
    assert dropped.status_code == 400


def _finish_all(competition):
    from django.utils import timezone

    now = timezone.now()
    open_statuses = {
        Fixture.Status.SCHEDULED,
        Fixture.Status.LIVE,
        Fixture.Status.POSTPONED,
        Fixture.Status.COMPLETED,
        Fixture.Status.DISPUTED,
    }
    for fixture in competition.fixtures.filter(status__in=open_statuses):
        fixture.status = Fixture.Status.COMPLETED
        fixture.completed_at = fixture.completed_at or now
        fixture.confirmed_at = now
        fixture.save(
            update_fields=["status", "completed_at", "confirmed_at", "updated_at"]
        )
        for side in fixture.sides.all():
            if side.outcome == "pending":
                side.outcome = "win" if side.is_home else "loss"
                side.save(update_fields=["outcome", "updated_at"])


def test_a_finished_season_can_schedule_the_next_one(api, competition, participants):
    generated = api.post(
        f"/api/v1/competitions/{competition.id}/fixtures/generate",
        {"method": "round_robin", "starts_on": "2026-09-05", "weekdays": [5], "kickoff": "15:00:00"},
        format="json",
    )
    assert generated.status_code == 201
    too_soon = api.post(
        f"/api/v1/competitions/{competition.id}/next-season",
        {"kind": "season", "starts_on": "2027-01-09", "weekdays": [5], "kickoff": "15:00:00"},
        format="json",
    )
    assert too_soon.status_code == 400

    _finish_all(competition)
    detail = api.get(f"/api/v1/competitions/{competition.id}")
    assert detail.data["season_finished"] is True

    nxt = api.post(
        f"/api/v1/competitions/{competition.id}/next-season",
        {"kind": "season", "starts_on": "2027-01-09", "weekdays": [5], "kickoff": "15:00:00"},
        format="json",
    )
    assert nxt.status_code == 201, nxt.data
    assert nxt.data["stage"]["name"] == "Season 2"
    assert nxt.data["stage"]["kind"] == "league"
    assert len(nxt.data["fixtures"]) == 6
    competition.refresh_from_db()
    assert competition.status == Competition.Status.ACTIVE
    assert competition.fixtures.filter(stage_id=nxt.data["stage"]["id"]).count() == 6


def test_a_finished_league_can_schedule_a_knockout(api, competition, participants):
    generated = api.post(
        f"/api/v1/competitions/{competition.id}/fixtures/generate",
        {"method": "round_robin", "starts_on": "2026-09-05", "weekdays": [5], "kickoff": "15:00:00"},
        format="json",
    )
    assert generated.status_code == 201
    _finish_all(competition)

    playoff = api.post(
        f"/api/v1/competitions/{competition.id}/next-season",
        {
            "kind": "knockout",
            "starts_on": "2026-12-05",
            "weekdays": [5],
            "kickoff": "15:00:00",
            "advance": 4,
        },
        format="json",
    )
    assert playoff.status_code == 201, playoff.data
    assert playoff.data["stage"]["name"] == "Play-offs"
    assert playoff.data["stage"]["kind"] == "knockout"
    competition.refresh_from_db()
    assert competition.format == Competition.Format.GROUP_KNOCKOUT
    assert competition.status == Competition.Status.ACTIVE
    assert playoff.data["competition"]["season_finished"] is False


def test_completing_the_last_fixture_marks_the_season_finished(
    api, competition, participants
):
    generated = api.post(
        f"/api/v1/competitions/{competition.id}/fixtures/generate",
        {"method": "round_robin", "starts_on": "2026-09-05", "weekdays": [5], "kickoff": "15:00:00"},
        format="json",
    )
    assert generated.status_code == 201
    fixtures = list(competition.fixtures.order_by("round_number", "created_at"))
    for fixture in fixtures[:-1]:
        api.post(
            f"/api/v1/competitions/{competition.id}/fixtures/{fixture.id}/set-status",
            {"status": "completed"},
            format="json",
        )
    competition.refresh_from_db()
    assert competition.status == Competition.Status.ACTIVE

    last = api.post(
        f"/api/v1/competitions/{competition.id}/fixtures/{fixtures[-1].id}/set-status",
        {"status": "completed"},
        format="json",
    )
    assert last.status_code == 200
    competition.refresh_from_db()
    assert competition.status == Competition.Status.COMPLETED
    detail = api.get(f"/api/v1/competitions/{competition.id}")
    assert detail.data["season_finished"] is True


def test_standings_endpoint_returns_an_ordered_table(
    api, competition, rugby_scoring, points_policy, participants
):
    from apps.fixtures.models import FixtureSide, ScoreEvent

    fixture = Fixture.objects.create(competition=competition, status=Fixture.Status.COMPLETED)
    home = FixtureSide.objects.create(fixture=fixture, participant=participants[0], position=0)
    FixtureSide.objects.create(fixture=fixture, participant=participants[1], position=1)
    ScoreEvent.objects.create(
        fixture=fixture, side=home, scoring_category=rugby_scoring["try"], quantity=3
    )
    fixture.recalculate_scores()

    response = api.get(f"/api/v1/competitions/{competition.id}/standings?refresh=true")

    assert response.status_code == 200
    rows = response.data["rows"]
    assert rows[0]["participant"]["name"] == "Tank United"
    assert rows[0]["points"] == "4.00"
    assert rows[0]["position"] == 1


def test_posting_requires_membership(competition, other_user):
    from rest_framework.test import APIClient

    client = APIClient()
    client.force_authenticate(user=other_user)

    response = client.post(
        f"/api/v1/competitions/{competition.id}/posts",
        {"body": "Great match!"},
        format="json",
    )
    assert response.status_code == 403


def test_post_comment_and_reaction_flow(api, competition, user):
    post = api.post(
        f"/api/v1/competitions/{competition.id}/posts",
        {"body": "What a finish."},
        format="json",
    )
    assert post.status_code == 201
    post_id = post.data["id"]

    comment = api.post(
        f"/api/v1/posts/{post_id}/comments", {"body": "Agreed!"}, format="json"
    )
    assert comment.status_code == 201

    liked = api.post(
        f"/api/v1/competitions/{competition.id}/posts/{post_id}/react",
        {"kind": "clap"},
        format="json",
    )
    assert liked.status_code == 201
    assert liked.data["my_reaction"] == "clap"
    assert liked.data["reaction_count"] == 1

    # Sending the same reaction again removes it.
    unliked = api.post(
        f"/api/v1/competitions/{competition.id}/posts/{post_id}/react",
        {"kind": "clap"},
        format="json",
    )
    assert unliked.data["my_reaction"] is None
    assert unliked.data["reaction_count"] == 0

    feed = api.get(f"/api/v1/competitions/{competition.id}/posts")
    assert feed.data["results"][0]["comment_count"] == 1


def test_a_sample_league_can_be_generated_updated_and_removed(api):
    from datetime import datetime, timedelta

    from django.utils import timezone

    from apps.competitions.models import Competition, TeamPick
    from apps.fantasy.models import FantasyTeam
    from apps.fixtures.models import Fixture, PlayerMatchRating, ScoreEvent
    from apps.results.models import CompetitionOfficial
    from apps.scouting.models import LeagueSquad

    created = api.post(
        "/api/v1/competitions",
        {"name": "Try the product", "format": "league", "preset": "soccer"},
        format="json",
    )
    assert created.status_code == 201, created.data
    competition_id = created.data["id"]
    demo_url = f"/api/v1/competitions/{competition_id}/demo-league"

    missing = api.delete(demo_url)
    assert missing.status_code == 400

    generated = api.post(demo_url, {}, format="json")
    assert generated.status_code == 201, generated.data
    assert generated.data["active"] is True
    assert generated.data["teams"] == 16
    assert generated.data["fixtures"] >= 15
    assert generated.data["officials"] >= 2
    assert generated.data["picks"] >= 12
    assert generated.data["ratings"] >= 1
    assert generated.data["stats"] >= 1
    assert generated.data["squad"] >= 5
    assert generated.data["fantasy"] >= 1
    assert generated.data["expires_at"]
    detail = api.get(f"/api/v1/competitions/{competition_id}")
    demo_teams = [row for row in detail.data["participants"] if (row.get("metadata") or {}).get("demo")]
    assert len(demo_teams) == 16
    assert all(row["roster"] for row in demo_teams)
    statuses = sorted(
        member["availability"]
        for row in demo_teams
        for member in row["roster"]
        if member["availability"] != "available"
    )
    assert statuses == ["injured", "suspended"]
    assert all(any(member.get("user") for member in row["roster"]) for row in demo_teams)
    assert detail.data["settings_json"]["demo_league"]["active"] is True
    assert detail.data["settings_json"]["demo_league"]["expires_at"]
    assert CompetitionOfficial.objects.filter(competition_id=competition_id).count() >= 2
    assert TeamPick.objects.filter(
        participant__competition_id=competition_id, status=TeamPick.Status.ACCEPTED
    ).count() >= 12
    info = detail.data["settings_json"]["demo_league"]
    assert detail.data["format"] == "league_knockout"
    live = Fixture.objects.filter(competition_id=competition_id, status=Fixture.Status.LIVE)
    assert {str(f.id) for f in live} == {
        info["live_fixture"],
        info["live_cup_fixture"],
        info["penalty_fixture"],
    }
    match = live.get(id=info["live_fixture"])
    assert match.sides.filter(participant__isnull=False).count() == 2
    cup = Fixture.objects.filter(competition_id=competition_id, stage_id=info["cup_stage"])
    assert sorted(cup.values_list("round_number", flat=True)) == [1] * 8 + [2] * 4 + [3] * 2 + [4]
    assert all(fixture.scheduled_at for fixture in cup)
    assert cup.get(id=info["live_cup_fixture"]).phase == "second_half"
    shootout = cup.get(id=info["penalty_fixture"])
    assert shootout.phase == "penalties" and len(shootout.shootout) == 6
    settled = [f for f in cup.filter(round_number=1) if f.shootout]
    assert len(settled) == 1
    assert settled[0].sides.filter(outcome="win").count() == 1
    waiting = cup.filter(round_number=3).order_by("created_at")[1]
    assert not waiting.sides.exists()
    for fixture_id in (info["live_cup_fixture"], info["penalty_fixture"]):
        played_out = Fixture.objects.get(id=fixture_id)
        played_out.status = Fixture.Status.COMPLETED
        played_out.save(update_fields=["status"])
        home, away = played_out.sides.order_by("position")
        home.outcome, away.outcome = "win", "loss"
        home.save(update_fields=["outcome"])
        away.save(update_fields=["outcome"])
    advanced = api.post(f"/api/v1/competitions/{competition_id}/advance", {}, format="json")
    assert advanced.status_code == 201, advanced.data
    assert advanced.data["fixtures"] == [str(waiting.id)]
    assert waiting.sides.count() == 2
    assert cup.count() == 15
    assert timezone.now() - timedelta(hours=1) < match.started_at <= timezone.now()
    expires = datetime.fromisoformat(generated.data["expires_at"])
    assert timedelta(minutes=59) < expires - timezone.now() <= timedelta(hours=1)
    ready = Fixture.objects.filter(competition_id=competition_id).exclude(status=Fixture.Status.COMPLETED)
    assert ready.exists()
    assert all(fixture.duration_minutes for fixture in ready)
    assert all(fixture.referees.exists() for fixture in ready)
    assert any(not fixture.kickoff_problems() for fixture in ready)
    assert PlayerMatchRating.objects.filter(fixture__competition_id=competition_id).exists()
    assert ScoreEvent.objects.filter(
        fixture__competition_id=competition_id,
        player__isnull=False,
        scoring_category__code="assist",
    ).exists()
    played = Fixture.objects.filter(
        competition_id=competition_id, status=Fixture.Status.COMPLETED
    ).first()
    assert played is not None
    sheets = api.get(f"/api/v1/competitions/{competition_id}/fixtures/{played.id}/team-sheets")
    assert sheets.status_code == 200, sheets.data
    starters = sheets.data["sides"][0]["lineup"]["starters"]
    assert all(row.get("stats") for row in starters)
    ratings = api.get(f"/api/v1/competitions/{competition_id}/fixtures/{played.id}/raters")
    assert ratings.status_code == 200, ratings.data
    for player in ratings.data["teams"][0]["players"]:
        assert any(
            item.get("recorded") and item.get("code") not in {"minutes", "goal", "own-goal"}
            for item in player["stats"]
        )
    squad = LeagueSquad.objects.get(competition_id=competition_id)
    assert squad.status == LeagueSquad.Status.PUBLISHED
    assert squad.picks.exists()
    assert FantasyTeam.objects.filter(competition_id=competition_id).exists()
    assert detail.data["open_to_scouts"] is True

    own = api.post(
        f"/api/v1/competitions/{competition_id}/participants",
        {"name": "My Club", "kind": "team"},
        format="json",
    )
    assert own.status_code == 400

    updated = api.post(demo_url, {}, format="json")
    assert updated.status_code == 201, updated.data
    after_update = api.get(f"/api/v1/competitions/{competition_id}")
    assert len(after_update.data["participants"]) == 16

    occupied = api.post(
        "/api/v1/competitions",
        {"name": "Already started", "format": "league", "preset": "soccer"},
        format="json",
    )
    assert occupied.status_code == 201
    own_first = api.post(
        f"/api/v1/competitions/{occupied.data['id']}/participants",
        {"name": "My Club", "kind": "team"},
        format="json",
    )
    assert own_first.status_code == 201
    blocked = api.post(f"/api/v1/competitions/{occupied.data['id']}/demo-league", {}, format="json")
    assert blocked.status_code == 400

    expired = Competition.objects.get(pk=competition_id)
    settings = dict(expired.settings_json)
    settings["demo_league"]["expires_at"] = (timezone.now() - timedelta(minutes=1)).isoformat()
    expired.settings_json = settings
    expired.save(update_fields=["settings_json"])
    listed = api.get("/api/v1/competitions")
    assert all(row["id"] != competition_id for row in listed.data["results"])
    assert api.get(f"/api/v1/competitions/{competition_id}").status_code == 404

    points = api.post(
        "/api/v1/competitions",
        {
            "name": "Try a points table",
            "preset": "custom",
            "scoring_basis": "criteria",
            "scoring_categories": [
                {"name": "Task", "description": "A finished task.", "points": "1"}
            ],
        },
        format="json",
    )
    assert points.status_code == 201, points.data
    filled = api.post(f"/api/v1/competitions/{points.data['id']}/demo-league", {}, format="json")
    assert filled.status_code == 201, filled.data
    assert filled.data["entrants"] == 16
    table = api.get(f"/api/v1/competitions/{points.data['id']}")
    assert len(table.data["participants"]) == 16
    assert all(row["kind"] == "individual" for row in table.data["participants"])
    removed = api.delete(f"/api/v1/competitions/{points.data['id']}/demo-league")
    assert removed.status_code == 200
    assert removed.data["cleared"] is True
    assert removed.data["active"] is False
    assert removed.data["teams"] == 16
    emptied = api.get(f"/api/v1/competitions/{points.data['id']}")
    assert emptied.status_code == 200
    assert emptied.data["participants"] == []
    assert emptied.data["settings_json"].get("demo_league") in (None, {})
    from apps.fixtures.models import Fixture, ScoreEvent
    from apps.standings.models import StandingRow

    assert not Fixture.objects.filter(competition_id=points.data["id"]).exists()
    assert not ScoreEvent.objects.filter(
        scoring_category__competition_id=points.data["id"]
    ).exists()
    assert not StandingRow.objects.filter(competition_id=points.data["id"]).exists()


def test_an_empty_post_is_rejected(api, competition):
    response = api.post(
        f"/api/v1/competitions/{competition.id}/posts", {"body": "   "}, format="json"
    )
    assert response.status_code == 400


def test_a_post_cannot_attach_someone_elses_media(api, competition, other_user):
    from apps.media_assets.models import MediaAsset

    foreign = MediaAsset.objects.create(owner=other_user, kind=MediaAsset.Kind.IMAGE)

    response = api.post(
        f"/api/v1/competitions/{competition.id}/posts",
        {"body": "Look at this", "media_asset_ids": [str(foreign.id)]},
        format="json",
    )
    assert response.status_code == 400


def test_internal_endpoints_reject_a_missing_token(anon_api, competition, settings):
    settings.INTERNAL_API_TOKEN = "the-shared-secret"

    unauthenticated = anon_api.post(
        "/internal/standings/recompute",
        {"competition_id": str(competition.id)},
        format="json",
    )
    assert unauthenticated.status_code in {401, 403}

    anon_api.credentials(HTTP_AUTHORIZATION="Bearer the-shared-secret")
    authorised = anon_api.post(
        "/internal/standings/recompute",
        {"competition_id": str(competition.id)},
        format="json",
    )
    assert authorised.status_code == 200


def test_swagger_schema_is_served(anon_api):
    response = anon_api.get("/api/schema/?format=json")
    assert response.status_code == 200
    assert response.data["info"]["title"] == "Fair Measure API"
