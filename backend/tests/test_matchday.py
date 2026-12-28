from __future__ import annotations

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.competitions.models import Competition, Membership, Participant, RosterMember
from apps.core.permissions import Role
from apps.fixtures.models import (
    Fixture,
    FixtureLineup,
    FixtureReferee,
    FixtureSide,
    LineupEntry,
    PlayerAppearance,
)

User = get_user_model()


@pytest.fixture
def league(api):
    created = api.post(
        "/api/v1/competitions",
        {"name": "Match day league", "preset": "soccer", "format": "league"},
        format="json",
    )
    assert created.status_code == 201, created.data
    competition = Competition.objects.get(pk=created.data["id"])
    teams = []
    for name in ("Home XI", "Away XI"):
        team = Participant.objects.create(competition=competition, name=name, kind="team")
        for index in range(14):
            RosterMember.objects.create(participant=team, name=f"{name} {index + 1}", number=index + 1)
        teams.append(team)
    fixture = Fixture.objects.create(competition=competition, label="Round 1", duration_minutes=90)
    sides = [
        FixtureSide.objects.create(fixture=fixture, participant=team, position=index)
        for index, team in enumerate(teams)
    ]
    return competition, fixture, sides


def _url(fixture, tail=""):
    return f"/api/v1/competitions/{fixture.competition_id}/fixtures/{fixture.id}/{tail}"


def _accept_referee(fixture, user):
    FixtureReferee.objects.update_or_create(
        fixture=fixture,
        user=user,
        defaults={
            "role": FixtureReferee.Role.REFEREE,
            "status": FixtureReferee.Status.ACCEPTED,
        },
    )


def _squad(side):
    return list(RosterMember.objects.filter(participant=side.participant).order_by("number"))


def _sheet(side, formation="4-4-2"):
    squad = _squad(side)
    return {
        "formation": formation,
        "captain": str(squad[0].id),
        "starters": [
            {"player": str(member.id), "slot": index, "number": member.number}
            for index, member in enumerate(squad[:11])
        ],
        "bench": [{"player": str(member.id), "number": member.number} for member in squad[11:]],
    }


def test_team_sheet_uses_the_preset_formations_and_limits(api, league):
    _, fixture, sides = league
    day = api.get(_url(fixture, "team-sheets")).data
    assert day["enabled"] is True
    assert day["config"]["starters"] == 11
    assert day["config"]["min_personnel"] == 14
    assert day["config"]["max_substitutions"] == 5
    four_four_two = next(item for item in day["formations"] if item["key"] == "4-4-2")
    assert [slot["label"] for slot in four_four_two["slots"]] == ["GK"] + ["DEF"] * 4 + ["MID"] * 4 + ["FWD"] * 2

    saved = api.put(_url(fixture, f"team-sheets/{sides[0].id}"), _sheet(sides[0]), format="json")
    assert saved.status_code == 200, saved.data
    home = saved.data["sides"][0]
    assert home["lineup"]["formation"] == "4-4-2"
    assert len(home["lineup"]["starters"]) == 11
    assert len(home["lineup"]["bench"]) == 3
    assert home["lineup"]["starters"][0]["position"] == "GK"
    assert home["lineup"]["captain_id"] == str(_squad(sides[0])[0].id)

    bad = _sheet(sides[0], formation="4-4-3")
    assert api.put(_url(fixture, f"team-sheets/{sides[0].id}"), bad, format="json").status_code == 400

    too_many = _sheet(sides[0])
    moved = too_many["bench"].pop()
    too_many["starters"].append({**moved, "slot": 11})
    assert api.put(_url(fixture, f"team-sheets/{sides[0].id}"), too_many, format="json").status_code == 400

    too_few = _sheet(sides[0])
    too_few["starters"] = too_few["starters"][:10]
    short = api.put(_url(fixture, f"team-sheets/{sides[0].id}"), too_few, format="json")
    assert short.status_code == 400
    assert "at least 11" in str(short.data)

    stranger = _sheet(sides[0])
    stranger["bench"].append({"player": str(_squad(sides[1])[0].id), "number": 99})
    assert api.put(_url(fixture, f"team-sheets/{sides[0].id}"), stranger, format="json").status_code == 400

    unnumbered = _sheet(sides[0])
    unnumbered["starters"][0].pop("number")
    missing = api.put(_url(fixture, f"team-sheets/{sides[0].id}"), unnumbered, format="json")
    assert missing.status_code == 400
    assert "shirt number" in str(missing.data).lower()


def test_owner_assigns_and_removes_team_admins(api, league, other_user):
    from apps.competitions.models import TeamAdmin

    competition, _, sides = league
    Membership.objects.create(competition=competition, user=other_user, role=Role.MEMBER)
    team = sides[0].participant
    url = f"/api/v1/competitions/{competition.id}/participants/{team.id}"

    assigned = api.patch(url, {"admin_ids": [str(other_user.id)]}, format="json")
    assert assigned.status_code == 200, assigned.data
    assert [row["id"] for row in assigned.data["admins"]] == [str(other_user.id)]
    assert TeamAdmin.objects.filter(participant=team, user=other_user).exists()

    stranger = APIClient()
    stranger.force_authenticate(other_user)
    denied = stranger.patch(url, {"admin_ids": []}, format="json")
    assert denied.status_code == 403

    cleared = api.patch(url, {"admin_ids": []}, format="json")
    assert cleared.status_code == 200, cleared.data
    assert cleared.data["admins"] == []
    assert not TeamAdmin.objects.filter(participant=team).exists()


def test_team_admins_pick_before_kickoff_and_lock_out_after(api, league, other_user, user):
    from apps.competitions.models import TeamAdmin

    competition, fixture, sides = league
    second = User.objects.create_user(
        email="second-admin@example.com", password="pass-pass-pass"
    )
    Membership.objects.create(competition=competition, user=other_user, role=Role.MEMBER)
    Membership.objects.create(competition=competition, user=second, role=Role.MEMBER)
    admin_a = APIClient()
    admin_a.force_authenticate(other_user)
    admin_b = APIClient()
    admin_b.force_authenticate(second)

    assert admin_a.put(
        _url(fixture, f"team-sheets/{sides[0].id}"), _sheet(sides[0]), format="json"
    ).status_code == 403

    TeamAdmin.objects.create(participant=sides[0].participant, user=other_user)
    TeamAdmin.objects.create(participant=sides[0].participant, user=second)

    assert admin_a.put(
        _url(fixture, f"team-sheets/{sides[0].id}"), _sheet(sides[0]), format="json"
    ).status_code == 200
    assert admin_b.put(
        _url(fixture, f"team-sheets/{sides[0].id}"), _sheet(sides[0]), format="json"
    ).status_code == 200
    assert admin_a.put(
        _url(fixture, f"team-sheets/{sides[1].id}"), _sheet(sides[1]), format="json"
    ).status_code == 403

    fixture.status = Fixture.Status.LIVE
    fixture.save()
    locked = admin_a.put(
        _url(fixture, f"team-sheets/{sides[0].id}"), _sheet(sides[0]), format="json"
    )
    assert locked.status_code == 403
    assert "after kickoff" in str(locked.data).lower()
    # Competition owner still can.
    assert api.put(
        _url(fixture, f"team-sheets/{sides[0].id}"), _sheet(sides[0]), format="json"
    ).status_code == 200

    # An accepted referee can substitute but cannot create or edit a team sheet.
    ref = User.objects.create_user(email="sheet-ref@example.com", password="pass-pass-pass")
    Membership.objects.create(competition=competition, user=ref, role=Role.MEMBER)
    _accept_referee(fixture, ref)
    referee = APIClient()
    referee.force_authenticate(ref)
    assert referee.put(
        _url(fixture, f"team-sheets/{sides[0].id}"), _sheet(sides[0]), format="json"
    ).status_code == 403
    assert referee.put(_profile_url(sides[0]), _sheet(sides[0]), format="json").status_code == 403
    day = referee.get(_url(fixture, "team-sheets")).data
    assert day["sides"][0]["can_edit"] is False
    assert day["can_substitute"] is True
    squad = _squad(sides[0])
    made = referee.post(
        _url(fixture, "substitutions"),
        {
            "side": str(sides[0].id),
            "player_off": str(squad[1].id),
            "player_on": str(squad[11].id),
            "minute": 10,
        },
        format="json",
    )
    assert made.status_code == 201, made.data

    fixture.status = Fixture.Status.SCHEDULED
    fixture.save()
    assert referee.put(
        _url(fixture, f"team-sheets/{sides[1].id}"), _sheet(sides[1]), format="json"
    ).status_code == 403


def test_substitutions_follow_the_bench_and_the_limit(api, league, user):
    _, fixture, sides = league
    api.put(_url(fixture, f"team-sheets/{sides[0].id}"), _sheet(sides[0]), format="json")
    squad = _squad(sides[0])

    def sub(off, on, minute=60):
        return api.post(
            _url(fixture, "substitutions"),
            {"side": str(sides[0].id), "player_off": str(off.id), "player_on": str(on.id), "minute": minute},
            format="json",
        )

    assert sub(squad[1], squad[11]).status_code == 400  # not kicked off yet
    _accept_referee(fixture, user)
    fixture.status = Fixture.Status.LIVE
    fixture.save()

    first = sub(squad[1], squad[11], minute=55)
    assert first.status_code == 201, first.data
    home = first.data["sides"][0]
    assert str(squad[11].id) in home["on_field"]
    assert str(squad[1].id) not in home["on_field"]
    assert home["substitutions_left"] == 4

    assert sub(squad[1], squad[12]).status_code == 400  # already off
    assert sub(squad[2], squad[1]).status_code == 400  # cannot come back on
    assert sub(squad[2], squad[11]).status_code == 400  # already on
    assert sub(squad[2], _squad(sides[1])[12]).status_code == 400  # other team

    assert sub(squad[2], squad[12], minute=70).status_code == 201
    assert sub(squad[3], squad[13], minute=80).status_code == 201
    assert sub(squad[4], squad[1]).status_code == 400  # bench is empty

    minutes = dict(PlayerAppearance.objects.filter(fixture=fixture).values_list("player_id", "minutes"))
    assert minutes[squad[0].id] == 90
    assert minutes[squad[1].id] == 55
    assert minutes[squad[11].id] == 35
    assert minutes[squad[13].id] == 10


def test_substitution_limit_and_delete_order(api, league, user):
    _, fixture, sides = league
    sheet = _sheet(sides[0])
    squad = _squad(sides[0])
    extra = [
        RosterMember.objects.create(participant=sides[0].participant, name=f"Extra {i}", number=20 + i)
        for i in range(4)
    ]
    sheet["bench"] += [{"player": str(member.id), "number": member.number} for member in extra]
    assert api.put(_url(fixture, f"team-sheets/{sides[0].id}"), sheet, format="json").status_code == 200
    _accept_referee(fixture, user)
    fixture.status = Fixture.Status.LIVE
    fixture.save()

    bench = squad[11:] + extra
    ids = []
    for index in range(5):
        made = api.post(
            _url(fixture, "substitutions"),
            {"side": str(sides[0].id), "player_off": str(squad[index + 1].id), "player_on": str(bench[index].id)},
            format="json",
        )
        assert made.status_code == 201, made.data
        ids.append(made.data["substitutions"][-1]["id"])
    sixth = api.post(
        _url(fixture, "substitutions"),
        {"side": str(sides[0].id), "player_off": str(squad[7].id), "player_on": str(bench[5].id)},
        format="json",
    )
    assert sixth.status_code == 400
    assert "all 5" in str(sixth.data)

    removed = api.delete(_url(fixture, f"substitutions/{ids[0]}"))
    assert removed.status_code == 200
    assert removed.data["sides"][0]["substitutions_left"] == 1


def test_cannot_delete_a_substitution_a_later_one_depends_on(api, league, user):
    _, fixture, sides = league
    api.put(_url(fixture, f"team-sheets/{sides[0].id}"), _sheet(sides[0]), format="json")
    squad = _squad(sides[0])
    _accept_referee(fixture, user)
    fixture.status = Fixture.Status.LIVE
    fixture.save()
    first = api.post(
        _url(fixture, "substitutions"),
        {"side": str(sides[0].id), "player_off": str(squad[1].id), "player_on": str(squad[11].id)},
        format="json",
    ).data["substitutions"][-1]["id"]
    api.post(
        _url(fixture, "substitutions"),
        {"side": str(sides[0].id), "player_off": str(squad[11].id), "player_on": str(squad[12].id)},
        format="json",
    )
    assert api.delete(_url(fixture, f"substitutions/{first}")).status_code == 400


def test_post_match_report_is_written_by_officials_after_the_result(api, league, other_user):
    competition, fixture, sides = league
    for side in sides:
        api.put(_url(fixture, f"team-sheets/{side.id}"), _sheet(side), format="json")
    report = {"summary": "A tight game settled late.", "attendance": 420, "conditions": "Dry, firm pitch"}
    assert api.put(_url(fixture, "report"), report, format="json").status_code == 400

    Membership.objects.create(competition=competition, user=other_user, role=Role.MEMBER)
    _accept_referee(fixture, other_user)
    referee = APIClient()
    referee.force_authenticate(other_user)
    started = referee.post(_url(fixture, "phase"), {"action": "kick_off"}, format="json")
    assert started.status_code == 200, started.data
    squad = _squad(sides[0])
    assert (
        referee.post(
            _url(fixture, "substitutions"),
            {
                "side": str(sides[0].id),
                "player_off": str(squad[9].id),
                "player_on": str(squad[12].id),
                "minute": 75,
            },
            format="json",
        ).status_code
        == 201
    )
    goal = competition.scoring_categories.get(code="goal")
    assert (
        referee.post(
            f"/api/v1/fixtures/{fixture.id}/events",
            {
                "side": str(sides[0].id),
                "scoring_category": str(goal.id),
                "minute": 88,
                "player": str(squad[12].id),
            },
            format="json",
        ).status_code
        == 201
    )
    assert referee.post(_url(fixture, "phase"), {"action": "end_half"}, format="json").status_code == 200
    assert (
        referee.post(_url(fixture, "phase"), {"action": "start_second_half"}, format="json").status_code
        == 200
    )
    finished = referee.post(_url(fixture, "phase"), {"action": "end_game"}, format="json")
    assert finished.status_code == 200, finished.data
    assert referee.post(_url(fixture, "confirm"), {}, format="json").status_code == 200

    member = APIClient()
    member.force_authenticate(User.objects.create_user(email="fan@example.com", password="x-password-1"))
    assert member.put(_url(fixture, "report"), report, format="json").status_code == 403
    assert api.put(_url(fixture, "report"), {"summary": ""}, format="json").status_code == 400

    written = referee.put(_url(fixture, "report"), report, format="json")
    assert written.status_code == 200, written.data
    data = written.data
    assert data["report"]["attendance"] == 420
    assert data["sides"][0]["score"] == "1"
    assert data["goals"][0]["player"] == squad[12].name
    assert data["substitutions"][0]["minute"] == 75
    assert len(data["sides"][1]["lineup"]["starters"]) == 11
    assert data["can_edit"] is True

    minutes = dict(PlayerAppearance.objects.filter(fixture=fixture).values_list("player_id", "minutes"))
    assert minutes[squad[9].id] == 75
    assert minutes[squad[12].id] == 15
    assert squad[13].id not in minutes


def test_lineup_includes_minutes_and_updated_ratings(api, league):
    from decimal import Decimal

    from apps.fixtures.models import PlayerMatchRating, ScoreEvent

    competition, fixture, sides = league
    saved = api.put(_url(fixture, f"team-sheets/{sides[0].id}"), _sheet(sides[0]), format="json")
    assert saved.status_code == 200, saved.data
    player = _squad(sides[0])[0]
    blank = next(row for row in saved.data["sides"][0]["lineup"]["starters"] if row["player_id"] == str(player.id))
    assert blank["minutes"] is None
    assert blank["rating"] is None

    PlayerAppearance.objects.create(fixture=fixture, player=player, minutes=67)
    PlayerMatchRating.objects.create(fixture=fixture, player=player, rating=Decimal("7.2"))
    assist = competition.scoring_categories.get(code="assist")
    ScoreEvent.objects.create(
        fixture=fixture,
        side=sides[0],
        scoring_category=assist,
        player=player,
        player_name=player.name,
        quantity=Decimal("2"),
    )
    day = api.get(_url(fixture, "team-sheets")).data
    starter = next(row for row in day["sides"][0]["lineup"]["starters"] if row["player_id"] == str(player.id))
    assert starter["minutes"] == 67
    assert starter["rating"] == "7.2"
    assert any(row["code"] == "assist" and row["count"] == "2" for row in starter["stats"])


def test_kickoff_needs_both_team_sheets_of_eleven_and_officials(api, league, other_user):
    competition, fixture, sides = league
    detail = f"/api/v1/competitions/{competition.id}/fixtures/{fixture.id}"
    problems = api.get(detail).data["kickoff_problems"]
    # Owner can stand in as referee; team sheets still block kickoff.
    assert "Pick the match officials before kickoff." not in problems
    assert "Submit Home XI's team sheet before kickoff." in problems
    assert "Submit Away XI's team sheet before kickoff." in problems
    assert api.post(_url(fixture, "phase"), {"action": "kick_off"}, format="json").status_code == 400

    Membership.objects.create(competition=competition, user=other_user, role=Role.MEMBER)
    FixtureReferee.objects.create(
        fixture=fixture,
        user=other_user,
        role=FixtureReferee.Role.REFEREE,
        status=FixtureReferee.Status.INVITED,
    )
    member_api = APIClient()
    member_api.force_authenticate(user=other_user)
    pending = member_api.get(detail).data["kickoff_problems"]
    assert "The appointed referee must accept before kickoff." in pending
    assert api.post(_url(fixture, "phase"), {"action": "kick_off"}, format="json").status_code == 400

    _accept_referee(fixture, other_user)
    officials_only = api.get(detail).data["kickoff_problems"]
    assert "Pick the match officials before kickoff." not in officials_only
    assert "The appointed referee must accept before kickoff." not in officials_only
    assert api.post(_url(fixture, "phase"), {"action": "kick_off"}, format="json").status_code == 400

    api.put(_url(fixture, f"team-sheets/{sides[0].id}"), _sheet(sides[0]), format="json")
    assert api.get(detail).data["kickoff_problems"] == [
        "Submit Away XI's team sheet before kickoff."
    ]

    lineup = FixtureLineup.objects.create(fixture=fixture, side=sides[1])
    for index, member in enumerate(_squad(sides[1])[:10]):
        LineupEntry.objects.create(
            lineup=lineup, player=member, role=LineupEntry.Role.STARTER, order=index
        )
    short = fixture.kickoff_problems()
    assert "Away XI's team sheet needs at least 14 named players." in short
    lineup.delete()

    lineup = FixtureLineup.objects.create(fixture=fixture, side=sides[1])
    for index, member in enumerate(_squad(sides[1])[:14]):
        LineupEntry.objects.create(
            lineup=lineup,
            player=member,
            role=LineupEntry.Role.STARTER if index < 11 else LineupEntry.Role.BENCH,
            order=index,
            number=member.number,
        )
    # Drop numbers to assert shirt-number gate.
    LineupEntry.objects.filter(lineup=lineup).update(number=None)
    unnumbered = fixture.kickoff_problems()
    assert "Give every player on Away XI's team sheet a shirt number." in unnumbered
    lineup.delete()

    api.put(_url(fixture, f"team-sheets/{sides[1].id}"), _sheet(sides[1]), format="json")
    referee = APIClient()
    referee.force_authenticate(other_user)
    started = referee.post(_url(fixture, "phase"), {"action": "kick_off"}, format="json")
    assert started.status_code == 200, started.data
    assert started.data["status"] == "live"


def test_every_team_competition_provides_team_sheets(api):
    from apps.fixtures.matchday import team_sheet_config

    team = api.post(
        "/api/v1/competitions",
        {"name": "Water polo cup", "preset": "water_polo", "format": "league"},
        format="json",
    )
    assert team.status_code == 201, team.data
    competition = Competition.objects.get(pk=team.data["id"])
    assert competition.settings_json.get("participant_type") == "team"
    assert team_sheet_config(competition) is not None
    assert competition.settings_json.get("team_sheet")

    home = Participant.objects.create(competition=competition, name="Harbour", kind="team")
    away = Participant.objects.create(competition=competition, name="Quays", kind="team")
    fixture = Fixture.objects.create(competition=competition, label="Final", duration_minutes=32)
    FixtureSide.objects.create(fixture=fixture, participant=home, position=0)
    FixtureSide.objects.create(fixture=fixture, participant=away, position=1)
    day = api.get(f"/api/v1/competitions/{competition.id}/fixtures/{fixture.id}/team-sheets")
    assert day.status_code == 200, day.data
    assert day.data["enabled"] is True

    quiz = api.post(
        "/api/v1/competitions",
        {"name": "Pub teams", "preset": "quiz", "format": "league"},
        format="json",
    )
    assert quiz.status_code == 201, quiz.data
    quiz_comp = Competition.objects.get(pk=quiz.data["id"])
    assert quiz_comp.settings_json.get("participant_type") == "team"
    assert team_sheet_config(quiz_comp) is not None

    individual = api.post(
        "/api/v1/competitions",
        {"name": "Stroke play", "preset": "golf_stroke", "format": "league"},
        format="json",
    )
    assert individual.status_code == 201, individual.data
    assert team_sheet_config(Competition.objects.get(pk=individual.data["id"])) is None


def _profile_url(side, tail=""):
    team = side.participant
    return f"/api/v1/competitions/{team.competition_id}/participants/{team.id}/team-sheet{tail}"


def test_profile_team_sheet_has_unlimited_substitutes_and_links_to_a_fixture(api, league):
    _, fixture, sides = league
    side = sides[0]
    for index in range(15, 31):
        RosterMember.objects.create(participant=side.participant, name=f"Extra {index}", number=index)
    body = _sheet(side)
    assert len(body["bench"]) == 19

    empty = api.get(_profile_url(side))
    assert empty.status_code == 200, empty.data
    assert empty.data["sheet"] is None
    assert [row["fixture_id"] for row in empty.data["fixtures"]] == [str(fixture.id)]

    link = _profile_url(side, f"/fixtures/{fixture.id}")
    assert api.post(link).status_code == 400

    saved = api.put(_profile_url(side), body, format="json")
    assert saved.status_code == 200, saved.data
    assert len(saved.data["sheet"]["bench"]) == 19

    linked = api.post(link)
    assert linked.status_code == 200, linked.data
    assert linked.data["fixtures"][0]["linked"] is True
    home = api.get(_url(fixture, "team-sheets")).data["sides"][0]
    assert home["unlimited_bench"] is True
    assert len(home["lineup"]["bench"]) == 19
    assert api.put(_url(fixture, f"team-sheets/{side.id}"), body, format="json").status_code == 200

    edited = {**body, "bench": body["bench"][:15]}
    resaved = api.put(_profile_url(side), edited, format="json")
    assert resaved.status_code == 200, resaved.data
    assert resaved.data["warnings"] == []
    lineup = FixtureLineup.objects.get(side=side)
    assert lineup.entries.filter(role=LineupEntry.Role.BENCH).count() == 15

    partial = api.put(_profile_url(side), {**body, "starters": body["starters"][:3]}, format="json")
    assert partial.status_code == 200, partial.data
    assert len(partial.data["warnings"]) == 1

    unlinked = api.delete(link)
    assert unlinked.status_code == 200, unlinked.data
    assert unlinked.data["fixtures"][0]["linked"] is False
    assert FixtureLineup.objects.filter(side=side).exists()


def test_profile_team_sheet_is_for_team_managers_only(api, league, other_user):
    from apps.competitions.models import TeamAdmin

    competition, fixture, sides = league
    Membership.objects.create(competition=competition, user=other_user, role=Role.MEMBER)
    member = APIClient()
    member.force_authenticate(other_user)
    assert member.get(_profile_url(sides[0])).status_code == 403
    assert member.put(_profile_url(sides[0]), _sheet(sides[0]), format="json").status_code == 403

    TeamAdmin.objects.create(participant=sides[0].participant, user=other_user)
    assert member.put(_profile_url(sides[0]), _sheet(sides[0]), format="json").status_code == 200
    link = _profile_url(sides[0], f"/fixtures/{fixture.id}")
    assert member.post(link).status_code == 200
    fixture.status = Fixture.Status.LIVE
    fixture.save(update_fields=["status"])
    assert member.post(link).status_code == 400


def test_team_admin_requests_a_substitution_and_the_referee_decides(api, league, other_user):
    from apps.competitions.models import TeamAdmin

    competition, fixture, sides = league
    assert api.put(
        _url(fixture, f"team-sheets/{sides[0].id}"), _sheet(sides[0]), format="json"
    ).status_code == 200
    assert api.put(
        _url(fixture, f"team-sheets/{sides[1].id}"), _sheet(sides[1]), format="json"
    ).status_code == 200
    Membership.objects.create(competition=competition, user=other_user, role=Role.MEMBER)
    TeamAdmin.objects.create(participant=sides[0].participant, user=other_user)
    admin = APIClient()
    admin.force_authenticate(other_user)
    ref = User.objects.create_user(email="request-ref@example.com", password="pass-pass-pass")
    Membership.objects.create(competition=competition, user=ref, role=Role.MEMBER)
    _accept_referee(fixture, ref)
    referee = APIClient()
    referee.force_authenticate(ref)

    squad = _squad(sides[0])
    body = {
        "side": str(sides[0].id),
        "player_off": str(squad[1].id),
        "player_on": str(squad[11].id),
        "minute": 20,
    }
    url = _url(fixture, "substitution-requests")
    early = admin.post(url, body, format="json")
    assert early.status_code == 201, early.data
    early_id = early.data["substitution_requests"][0]["id"]
    early_url = _url(fixture, f"substitution-requests/{early_id}")
    assert referee.post(early_url, {"action": "approve"}, format="json").status_code == 400
    assert admin.post(early_url, {"action": "cancel"}, format="json").status_code == 200

    fixture.status = Fixture.Status.LIVE
    fixture.save()
    away = _squad(sides[1])
    other = {
        "side": str(sides[1].id),
        "player_off": str(away[1].id),
        "player_on": str(away[11].id),
    }
    assert admin.post(url, other, format="json").status_code == 403
    assert admin.post(_url(fixture, "substitutions"), body, format="json").status_code == 403

    made = admin.post(url, body, format="json")
    assert made.status_code == 201, made.data
    assert made.data["sides"][0]["can_request_substitution"] is True
    assert made.data["sides"][1]["can_request_substitution"] is False
    assert made.data["substitutions"] == []
    assert admin.post(url, body, format="json").status_code == 400
    live = admin.get(_profile_url(sides[0])).data["substitution_fixtures"]
    assert [row["fixture_id"] for row in live] == [str(fixture.id)]

    request_id = made.data["substitution_requests"][0]["id"]
    decide = _url(fixture, f"substitution-requests/{request_id}")
    assert admin.post(decide, {"action": "approve"}, format="json").status_code == 403
    assert len(referee.get(_url(fixture, "team-sheets")).data["substitution_requests"]) == 1

    approved = referee.post(decide, {"action": "approve", "minute": 22}, format="json")
    assert approved.status_code == 200, approved.data
    assert approved.data["substitution_requests"] == []
    sub = approved.data["substitutions"][0]
    assert sub["player_on"]["player_id"] == str(squad[11].id)
    assert sub["minute"] == 22
    assert referee.post(decide, {"action": "approve"}, format="json").status_code == 400

    again = {**body, "player_off": str(squad[2].id), "player_on": str(squad[12].id)}
    second = admin.post(url, again, format="json").data["substitution_requests"][0]["id"]
    declined = referee.post(
        _url(fixture, f"substitution-requests/{second}"), {"action": "decline"}, format="json"
    )
    assert declined.status_code == 200
    assert len(declined.data["substitutions"]) == 1

    third = admin.post(url, again, format="json").data["substitution_requests"][0]["id"]
    cancelled = admin.post(
        _url(fixture, f"substitution-requests/{third}"), {"action": "cancel"}, format="json"
    )
    assert cancelled.status_code == 200
    assert cancelled.data["substitution_requests"] == []

    owned = api.post(url, again, format="json")
    assert owned.status_code == 201, owned.data
    fixture.status = Fixture.Status.COMPLETED
    fixture.save()
    assert admin.post(url, again, format="json").status_code == 400
