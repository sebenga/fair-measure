"""Staged custom competitions: stages, entries, judging panels, blends and recipes."""

from __future__ import annotations

from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from apps.competitions import contest
from apps.competitions.models import (
    Competition,
    Entry,
    Membership,
    Participant,
    ScoringStage,
    StageResultOverride,
    Vote,
)
from apps.core.permissions import Role
from apps.media_assets.models import MediaAsset

pytestmark = pytest.mark.django_db
User = get_user_model()


def _client(user=None) -> APIClient:
    client = APIClient()
    if user is not None:
        client.force_authenticate(user)
    return client


def _person(email: str, competition: Competition | None = None, role: str = Role.MEMBER):
    person = User.objects.create_user(email=email, password="x", display_name=email.split("@")[0])
    if competition is not None:
        Membership.objects.create(competition=competition, user=person, role=role)
    return person


def _custom(api, *, private=False, settings=None, categories=None):
    created = api.post(
        "/api/v1/competitions",
        {
            "name": "Contest",
            "preset": "custom",
            "format": "freeform",
            "scoring_basis": "criteria",
            "is_private": private,
            "scoring_categories": categories
            or [{"name": "Points", "code": "points", "points": 1, "affects_score": True}],
            "settings_json": settings or {},
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    return Competition.objects.get(pk=created.data["id"])


def _base(competition_id) -> str:
    return f"/api/v1/competitions/{competition_id}"


def _rows(response) -> list[dict]:
    data = response.data
    return data.get("results", data) if isinstance(data, dict) else data


def _image(owner) -> MediaAsset:
    return MediaAsset.objects.create(
        owner=owner,
        kind=MediaAsset.Kind.IMAGE,
        status=MediaAsset.Status.READY,
        storage_provider="local",
        storage_key="images/test.jpg",
    )


# --- Pure engine --------------------------------------------------------------


def test_card_percent_uses_each_criterion_range_and_weight():
    card = [
        {"key": "a", "min": 0, "max": 10, "weight": 1},
        {"key": "b", "min": 1, "max": 5, "weight": 3},
    ]
    assert contest.card_percent(card, {"a": 10, "b": 1}) == Decimal("25")
    assert contest.card_percent(card, {"a": 5, "b": 5}) == Decimal("87.5")
    # Out-of-range marks are clamped; an empty card never divides by zero.
    assert contest.card_percent(card, {"a": 99, "b": 99}) == Decimal("100")
    assert contest.card_percent([], {"a": 1}) == Decimal("0")


def test_rollup_mean_sum_and_trimmed():
    marks = [Decimal("10"), Decimal("50"), Decimal("60"), Decimal("100")]
    assert contest.rollup(marks, "mean") == Decimal("55")
    assert contest.rollup(marks, "sum") == Decimal("55")
    assert contest.rollup(marks, "trimmed") == Decimal("55")
    assert contest.rollup([Decimal("0"), Decimal("80"), Decimal("90")], "trimmed") == Decimal("80")
    # Fewer than three judges: nothing to drop.
    assert contest.rollup([Decimal("20"), Decimal("40")], "trimmed") == Decimal("30")
    assert contest.rollup([], "mean") == Decimal("0")


def test_advancing_keeps_everyone_tied_on_the_cut_off():
    stage = ScoringStage(advances_count=2)
    scores = {"a": Decimal("90"), "b": Decimal("70"), "c": Decimal("70"), "d": Decimal("10")}
    assert sorted(contest.advancing_ids(stage, scores)) == ["a", "b", "c"]


def test_blind_labels_are_stable_letters():
    assert contest.blind_label(Entry(number=1)) == "Entry A"
    assert contest.blind_label(Entry(number=26)) == "Entry Z"
    assert contest.blind_label(Entry(number=27)) == "Entry AA"


# --- Single stage stays unchanged ---------------------------------------------


def test_board_without_stages_is_not_staged_and_keeps_its_table(api, user):
    from apps.fixtures.services import award_criterion

    competition = _custom(api)
    alpha = Participant.objects.create(competition=competition, name="Alpha")
    category = competition.scoring_categories.get(code="points")
    award_criterion(competition=competition, participant=alpha, category=category, quantity=3,
                    note="", user=user)
    results = api.get(f"{_base(competition.id)}/contest-results")
    assert results.status_code == 200
    assert results.data["staged"] is False
    assert results.data["stages"] == []
    standings = api.get(f"{_base(competition.id)}/standings").data
    assert standings["scoring_basis"] == "criteria"
    assert standings["rows"][0]["points"] == "3.00"


def test_blend_weights_normalise_criteria_and_votes(api, user):
    from apps.fixtures.services import award_criterion

    competition = _custom(
        api,
        settings={
            "points_by_voting": True,
            "votes_per_member": 1,
            "blend_weights": {"criteria": 70, "votes": 30},
        },
        categories=[
            {"name": "Quality", "code": "quality", "points": 1, "affects_score": True},
            {"name": "Votes", "code": "votes", "points": 1, "affects_score": True},
        ],
    )
    alpha = Participant.objects.create(competition=competition, name="Alpha")
    beta = Participant.objects.create(competition=competition, name="Beta")
    quality = competition.scoring_categories.get(code="quality")
    votes = competition.scoring_categories.get(code="votes")
    award_criterion(competition=competition, participant=alpha, category=quality,
                    quantity=10, note="", user=user)
    award_criterion(competition=competition, participant=beta, category=quality,
                    quantity=5, note="", user=user)

    # No ballots yet: votes count 0 for everyone, never a division by zero.
    before = api.get(f"{_base(competition.id)}/contest-results").data
    assert before["staged"] and before["implicit"]
    scores = {row["participant_name"]: row["score"] for row in before["rows"]}
    assert scores == {"Alpha": "70.00", "Beta": "35.00"}

    opened = api.post(
        f"{_base(competition.id)}/voting-rounds",
        {"scoring_category": str(votes.id)},
        format="json",
    ).data
    for index in range(4):
        voter = _person(f"v{index}@example.com", competition)
        _client(voter).put(
            f"{_base(competition.id)}/voting-rounds/{opened['id']}/vote",
            {"participant": str(beta.id if index < 3 else alpha.id)},
            format="json",
        )
    # Open ballots only show in the admin preview.
    hidden = api.get(f"{_base(competition.id)}/contest-results").data
    assert {row["participant_name"]: row["score"] for row in hidden["rows"]}["Beta"] == "35.00"
    preview = api.get(f"{_base(competition.id)}/contest-results?preview=1").data
    by_name = {row["participant_name"]: row for row in preview["rows"]}
    # Alpha: 70% × 100 + 30% × (1/3 × 100) = 80; Beta: 70% × 50 + 30% × 100 = 65.
    assert by_name["Alpha"]["score"] == "80.00"
    assert by_name["Beta"]["score"] == "65.00"
    assert by_name["Alpha"]["stages"][1]["detail"] == {"votes": 1, "leader_votes": 3}
    # Ballot measures are not counted twice inside the criteria component.
    api.post(f"{_base(competition.id)}/voting-rounds/{opened['id']}/close")
    after = api.get(f"{_base(competition.id)}/contest-results").data
    assert {row["participant_name"]: row["score"] for row in after["rows"]} == {
        "Alpha": "80.00",
        "Beta": "65.00",
    }


def test_ties_share_a_position(api):
    competition = _custom(api, settings={"blend_weights": {"criteria": 1, "votes": 1}})
    Participant.objects.create(competition=competition, name="Alpha")
    Participant.objects.create(competition=competition, name="Beta")
    rows = api.get(f"{_base(competition.id)}/contest-results").data["rows"]
    assert [row["position"] for row in rows] == [1, 1]


# --- Scenario (a): public photo contest -----------------------------------------


@pytest.fixture
def photo_contest(api, user):
    competition = _custom(
        api,
        settings={"entry_type": "image", "entries_per_entrant": 1, "entry_moderation": True},
    )
    base = _base(competition.id)
    panel = api.post(
        f"{base}/scoring-stages",
        {
            "name": "Judges' round",
            "mode": "panel",
            "weight": 70,
            "blind": True,
            "hide_judges": True,
            "advances_count": 2,
            "scorecard": [
                {"label": "Composition", "min": 0, "max": 10},
                {"label": "Creativity", "min": 0, "max": 10, "weight": 2},
            ],
        },
        format="json",
    )
    assert panel.status_code == 201, panel.data
    vote = api.post(
        f"{base}/scoring-stages",
        {"name": "Public vote", "mode": "vote", "weight": 30,
         "voting": {"open_to": "public", "visibility": "visible", "votes_per_member": 1}},
        format="json",
    )
    assert vote.status_code == 201, vote.data
    entrants = {}
    for name in ("Ann", "Ben", "Cam"):
        person = _person(f"{name.lower()}@example.com", competition)
        participant = Participant.objects.create(
            competition=competition, name=name, managed_by=person
        )
        entrants[name] = (person, participant)
    judges = [_person(f"judge{i}@example.com", competition) for i in range(3)]
    for judge in judges:
        added = api.post(
            f"{base}/scoring-stages/{panel.data['id']}/judges", {"user": str(judge.id)}, format="json"
        )
        assert added.status_code == 201, added.data
    return {
        "competition": competition,
        "base": base,
        "panel": panel.data["id"],
        "vote": vote.data["id"],
        "entrants": entrants,
        "judges": judges,
    }


def _submit(base, person, title="My photo"):
    media = _image(person)
    return _client(person).post(
        f"{base}/entries",
        {"title": title, "description": "Shot at dawn", "media": str(media.id)},
        format="json",
    )


def test_public_photo_contest_end_to_end(api, user, photo_contest):
    data = photo_contest
    base = data["base"]
    competition = data["competition"]

    entry_ids = {}
    for name, (person, _participant) in data["entrants"].items():
        submitted = _submit(base, person, f"{name} photo")
        assert submitted.status_code == 201, submitted.data
        assert submitted.data["status"] == "pending"
        assert submitted.data["label"].startswith("Entry ")
        entry_ids[name] = submitted.data["id"]

    # Pending entries are private to their entrant and the admins.
    stranger = _person("stranger@example.com")
    assert _rows(_client(stranger).get(f"{base}/entries")) == []
    assert _rows(_client().get(f"{base}/entries")) == []
    ann = data["entrants"]["Ann"][0]
    mine = _rows(_client(ann).get(f"{base}/entries"))
    assert [row["id"] for row in mine] == [entry_ids["Ann"]]

    for entry_id in entry_ids.values():
        moderated = api.post(f"{base}/entries/{entry_id}/moderate", {"status": "approved"}, format="json")
        assert moderated.status_code == 200, moderated.data
        assert moderated.data["status"] == "approved"

    opened = api.post(f"{base}/scoring-stages/{data['panel']}/open")
    assert opened.status_code == 200, opened.data

    # Blind: judges see Entry A/B/C and no entrant names anywhere.
    judge = data["judges"][0]
    cards = _client(judge).get(f"{base}/scoring-stages/{data['panel']}/scorecards")
    assert cards.status_code == 200, cards.data
    assert cards.data["blind"] is True
    assert {row["participant_name"] for row in cards.data["targets"]} == {None}
    assert {row["participant_id"] for row in cards.data["targets"]} == {None}
    assert sorted(row["label"] for row in cards.data["targets"]) == ["Entry A", "Entry B", "Entry C"]
    gallery = _rows(_client(judge).get(f"{base}/entries"))
    assert len(gallery) == 3
    assert {row["participant_name"] for row in gallery} == {None}
    assert {row["participant"] for row in gallery} == {None}
    assert "cards" not in cards.data

    marks = {"Ann": (9, 9), "Ben": (6, 6), "Cam": (3, 3)}
    target_for = {row["title"]: row["target_id"] for row in cards.data["targets"]}
    for judge in data["judges"]:
        for name, (composition, creativity) in marks.items():
            scored = _client(judge).put(
                f"{base}/scoring-stages/{data['panel']}/scorecards/{target_for[f'{name} photo']}",
                {"marks": {"composition": composition, "creativity": creativity},
                 "comments": {"creativity": "Lovely light"}},
                format="json",
            )
            assert scored.status_code == 200, scored.data

    # Entrants see nothing from the panel before judging closes.
    public_view = _client(ann).get(f"{base}/contest-results").data
    assert public_view["stages"][0]["withheld"] is True
    assert {row["stages"][0]["percent"] for row in public_view["rows"]} == {None}
    assert _client(ann).get(f"{base}/scoring-stages/{data['panel']}/scorecards").status_code == 403
    assert _client(ann).get(f"{base}/contest-results?preview=1").status_code == 403
    # hide_judges: entrants do not learn who is judging.
    assert _client(ann).get(f"{base}/scoring-stages/{data['panel']}").data["judges"] == []

    # Admins see progress and every card, and can preview.
    admin_cards = api.get(f"{base}/scoring-stages/{data['panel']}/scorecards").data
    assert admin_cards["progress"]["complete"] is True
    assert len(admin_cards["cards"]) == 9
    preview = api.get(f"{base}/contest-results?preview=1").data
    assert preview["rows"][0]["participant_name"] == "Ann"

    # Override with an audit note.
    cam_participant = data["entrants"]["Cam"][1]
    refused = api.post(
        f"{base}/scoring-stages/{data['panel']}/overrides",
        {"participant": str(cam_participant.id), "percent": 65},
        format="json",
    )
    assert refused.status_code == 400
    overridden = api.post(
        f"{base}/scoring-stages/{data['panel']}/overrides",
        {"participant": str(cam_participant.id), "percent": 65, "note": "Scoring error on card"},
        format="json",
    )
    assert overridden.status_code == 201, overridden.data
    assert overridden.data[0]["previous_percent"] == "30.00"
    assert StageResultOverride.objects.filter(participant=cam_participant).count() == 1
    assert _client(ann).post(
        f"{base}/scoring-stages/{data['panel']}/overrides",
        {"participant": str(cam_participant.id), "percent": 100, "note": "x"},
        format="json",
    ).status_code == 403

    closed = api.post(f"{base}/scoring-stages/{data['panel']}/close")
    assert closed.status_code == 200, closed.data
    ben_participant = data["entrants"]["Ben"][1]
    ann_participant = data["entrants"]["Ann"][1]
    assert set(closed.data["advanced_participant_ids"]) == {
        str(ann_participant.id), str(cam_participant.id)
    }
    # Entries are final once the first stage closes.
    locked = _client(ann).patch(f"{base}/entries/{entry_ids['Ann']}", {"title": "New"}, format="json")
    assert locked.status_code == 403

    # Round 2: the public votes on entries; only finalists can receive votes.
    assert api.post(f"{base}/scoring-stages/{data['vote']}/open").status_code == 200
    ballot = api.post(f"{base}/voting-rounds", {"scoring_stage": data["vote"], "title": "Final vote"},
                      format="json")
    assert ballot.status_code == 201, ballot.data
    assert ballot.data["targets"] == "entries"
    round_id = ballot.data["id"]
    blocked = _client(stranger).put(
        f"{base}/voting-rounds/{round_id}/vote", {"entry": entry_ids["Ben"]}, format="json"
    )
    assert blocked.status_code == 400
    for index in range(3):
        fan = _person(f"fan{index}@example.com")
        cast = _client(fan).put(
            f"{base}/voting-rounds/{round_id}/vote",
            {"entry": entry_ids["Cam" if index < 2 else "Ann"]},
            format="json",
        )
        assert cast.status_code == 200, cast.data
    assert Vote.objects.filter(entry__isnull=False).count() == 3
    assert api.post(f"{base}/scoring-stages/{data['vote']}/close").status_code == 400
    assert api.post(f"{base}/voting-rounds/{round_id}/close").status_code == 200
    assert api.post(f"{base}/scoring-stages/{data['vote']}/close").status_code == 200

    final = _client(stranger).get(f"{base}/contest-results").data
    by_name = {row["participant_name"]: row for row in final["rows"]}
    # Ann: 70% × 90 + 30% × 50 = 78. Cam (overridden to 65): 70% × 65 + 30% × 100 = 75.5.
    assert by_name["Ann"]["score"] == "78.00"
    assert by_name["Cam"]["score"] == "75.50"
    assert by_name["Ben"]["stages"][1]["eligible"] is False
    assert by_name["Ben"]["score"] == "42.00"
    assert [row["participant_name"] for row in final["rows"]] == ["Ann", "Cam", "Ben"]
    assert final["stages"][0]["share"] == "70.00"
    # After results, entrants may see who judged.
    judges_now = _client(ann).get(f"{base}/scoring-stages/{data['panel']}").data["judges"]
    assert len(judges_now) == 3
    assert ben_participant.id


def test_judging_permissions(api, photo_contest):
    data = photo_contest
    base = data["base"]
    person, _participant = data["entrants"]["Ann"]
    entry = _submit(base, person).data
    api.post(f"{base}/entries/{entry['id']}/moderate", {"status": "approved"}, format="json")
    judge = data["judges"][0]
    url = f"{base}/scoring-stages/{data['panel']}/scorecards/{entry['id']}"
    body = {"marks": {"composition": 5, "creativity": 5}}
    # Not open yet.
    assert _client(judge).put(url, body, format="json").status_code == 400
    api.post(f"{base}/scoring-stages/{data['panel']}/open")
    # Not a judge: entrants, plain members and even admins who are not judges.
    assert _client(person).put(url, body, format="json").status_code == 403
    assert api.put(url, body, format="json").status_code == 403
    # Out of range and missing marks are refused.
    assert _client(judge).put(url, {"marks": {"composition": 11, "creativity": 5}},
                              format="json").status_code == 400
    assert _client(judge).put(url, {"marks": {"composition": 5}}, format="json").status_code == 400
    assert _client(judge).put(url, body, format="json").status_code == 200
    # Stage management is for admins only.
    assert _client(judge).post(f"{base}/scoring-stages/{data['panel']}/close").status_code == 403
    assert _client(judge).post(f"{base}/scoring-stages", {"name": "X"}, format="json").status_code == 403
    assert _client(judge).patch(
        f"{base}/scoring-stages/{data['panel']}", {"weight": 1}, format="json"
    ).status_code == 403
    assert _client(person).post(
        f"{base}/scoring-stages/{data['panel']}/judges", {"user": str(person.id)}, format="json"
    ).status_code == 403
    # A judge cannot be removed once they have scored, and outsiders cannot be judges.
    assert api.delete(f"{base}/scoring-stages/{data['panel']}/judges/{judge.id}").status_code == 400
    outsider = _person("nobody@example.com")
    assert api.post(
        f"{base}/scoring-stages/{data['panel']}/judges", {"user": str(outsider.id)}, format="json"
    ).status_code == 400
    # Scorecard criteria are fixed after scoring starts.
    assert api.patch(
        f"{base}/scoring-stages/{data['panel']}",
        {"scorecard": [{"label": "Other", "min": 0, "max": 5}]},
        format="json",
    ).status_code == 400


def test_panel_stage_needs_scorecard_and_judges_before_opening(api):
    competition = _custom(api, settings={"entry_type": "none"})
    base = _base(competition.id)
    stage = api.post(f"{base}/scoring-stages", {"name": "Panel", "mode": "panel"}, format="json").data
    refused = api.post(f"{base}/scoring-stages/{stage['id']}/open")
    assert refused.status_code == 400
    assert "scorecard" in refused.data["error"]["detail"]
    bad = api.patch(
        f"{base}/scoring-stages/{stage['id']}",
        {"scorecard": [{"label": "Taste", "min": 5, "max": 5}]},
        format="json",
    )
    assert bad.status_code == 400


def test_entry_rules_and_moderation_permissions(api, photo_contest):
    data = photo_contest
    base = data["base"]
    person, participant = data["entrants"]["Ann"]
    first = _submit(base, person)
    assert first.status_code == 201
    # One entry per entrant by default.
    assert _submit(base, person).status_code == 400
    # Someone with no entrant cannot submit, and nobody can submit for another entrant.
    loner = _person("loner@example.com", data["competition"])
    assert _submit(base, loner).status_code == 403
    ben = data["entrants"]["Ben"][0]
    media = _image(ben)
    stolen = _client(ben).post(
        f"{base}/entries",
        {"title": "Not mine", "media": str(media.id), "participant": str(participant.id)},
        format="json",
    )
    assert stolen.status_code == 403
    # Media must be the right kind and the submitter's own upload.
    video = MediaAsset.objects.create(owner=ben, kind=MediaAsset.Kind.VIDEO, status="ready")
    assert _client(ben).post(f"{base}/entries", {"title": "Clip", "media": str(video.id)},
                             format="json").status_code == 400
    ann_media = _image(person)
    assert _client(ben).post(f"{base}/entries", {"title": "Copy", "media": str(ann_media.id)},
                             format="json").status_code == 400
    # Only admins moderate.
    assert _client(person).post(
        f"{base}/entries/{first.data['id']}/moderate", {"status": "approved"}, format="json"
    ).status_code == 403
    rejected = api.post(
        f"{base}/entries/{first.data['id']}/moderate",
        {"status": "rejected", "note": "Watermarked"},
        format="json",
    )
    assert rejected.data["status"] == "rejected"
    own = _client(person).get(f"{base}/entries/{first.data['id']}").data
    assert own["status"] == "rejected" and own["moderation_note"] == "Watermarked"
    # A rejected entry frees the slot; editing an approved one sends it back for review.
    second = _submit(base, person, "Second try")
    assert second.status_code == 201
    api.post(f"{base}/entries/{second.data['id']}/moderate", {"status": "approved"}, format="json")
    edited = _client(person).patch(f"{base}/entries/{second.data['id']}", {"title": "Better"},
                                   format="json")
    assert edited.status_code == 200
    assert edited.data["status"] == "pending"
    # Another entrant cannot edit or withdraw it.
    assert _client(ben).patch(f"{base}/entries/{second.data['id']}", {"title": "Hijack"},
                              format="json").status_code in (403, 404)


def test_entry_deadline_locks_edits(api, photo_contest):
    data = photo_contest
    competition = data["competition"]
    person, _participant = data["entrants"]["Ann"]
    entry = _submit(data["base"], person).data
    settings = dict(competition.settings_json)
    settings["entry_deadline"] = (timezone.now() - timezone.timedelta(minutes=1)).isoformat()
    competition.settings_json = settings
    competition.save(update_fields=["settings_json"])
    assert _client(person).patch(
        f"{data['base']}/entries/{entry['id']}", {"title": "Late"}, format="json"
    ).status_code == 403
    assert _submit(data["base"], data["entrants"]["Ben"][0]).status_code == 403
    # Admins can still fix entries after the deadline.
    assert api.patch(f"{data['base']}/entries/{entry['id']}", {"title": "Fixed"},
                     format="json").status_code == 200


def test_boards_without_an_entry_type_take_no_submissions(api, user):
    competition = _custom(api)
    person = _person("p@example.com", competition)
    Participant.objects.create(competition=competition, name="P", managed_by=person)
    media = _image(person)
    response = _client(person).post(
        f"{_base(competition.id)}/entries", {"title": "x", "media": str(media.id)}, format="json"
    )
    assert response.status_code == 400


# --- Scenario (b): private vote-only contest with three rounds ------------------


def test_private_vote_contest_three_rounds(api, user):
    competition = _custom(
        api,
        private=True,
        settings={"points_by_voting": True, "accumulate_as_vote_count": True, "votes_per_member": 1,
                  "voting_open_to": "public"},
    )
    assert competition.is_private
    assert competition.settings_json["voting_open_to"] == "members"
    base = _base(competition.id)
    alpha = Participant.objects.create(competition=competition, name="Alpha")
    beta = Participant.objects.create(competition=competition, name="Beta")
    gamma = Participant.objects.create(competition=competition, name="Gamma")
    stages = []
    for index, (visibility, advances) in enumerate([("visible", 2), ("secret", 0), ("visible", 0)]):
        created = api.post(
            f"{base}/scoring-stages",
            {"name": f"Round {index + 1}", "mode": "vote", "weight": 100, "advances_count": advances,
             "voting": {"visibility": visibility, "open_to": "public"}},
            format="json",
        )
        assert created.status_code == 201, created.data
        # Private boards keep every ballot to members.
        assert created.data["voting"]["open_to"] == "members"
        stages.append(created.data["id"])

    members = [_person(f"m{i}@example.com", competition) for i in range(3)]
    outsider = _person("outsider@example.com")

    # Round 1 (tallies visible).
    api.post(f"{base}/scoring-stages/{stages[0]}/open")
    round1 = api.post(f"{base}/voting-rounds", {"scoring_stage": stages[0]}, format="json").data
    assert round1["visibility"] == "visible"
    picks = [alpha, alpha, beta]
    for member, pick in zip(members, picks):
        cast = _client(member).put(f"{base}/voting-rounds/{round1['id']}/vote",
                                   {"participant": str(pick.id)}, format="json")
        assert cast.status_code == 200, cast.data
        assert cast.data["round"]["tallies_hidden"] is False
    # Outsiders can neither see nor vote in a private contest.
    assert _client(outsider).put(f"{base}/voting-rounds/{round1['id']}/vote",
                                 {"participant": str(alpha.id)}, format="json").status_code == 404
    assert _client(outsider).get(f"{base}/voting-rounds").status_code == 404
    assert _client(outsider).get(f"{base}/entries").status_code == 404
    assert _client(outsider).get(f"{base}/contest-results").status_code == 404
    assert _client().get(f"{base}/contest-results").status_code in (401, 404)
    api.post(f"{base}/voting-rounds/{round1['id']}/close")
    closed = api.post(f"{base}/scoring-stages/{stages[0]}/close").data
    assert set(closed["advanced_participant_ids"]) == {str(alpha.id), str(beta.id)}

    # Round 2 (secret): the same members vote again — ballots lock per round here.
    api.post(f"{base}/scoring-stages/{stages[1]}/open")
    round2 = api.post(f"{base}/voting-rounds", {"scoring_stage": stages[1]}, format="json").data
    assert round2["visibility"] == "secret"
    assert round2["eligible_participant_ids"] == sorted([str(alpha.id), str(beta.id)])
    knocked_out = _client(members[0]).put(f"{base}/voting-rounds/{round2['id']}/vote",
                                          {"participant": str(gamma.id)}, format="json")
    assert knocked_out.status_code == 400
    cast = _client(members[0]).put(f"{base}/voting-rounds/{round2['id']}/vote",
                                   {"participant": str(beta.id)}, format="json")
    assert cast.status_code == 200, cast.data
    assert cast.data["round"]["tallies_hidden"] is True
    again = _client(members[0]).put(f"{base}/voting-rounds/{round2['id']}/vote",
                                    {"participant": str(alpha.id)}, format="json")
    assert again.status_code == 400
    api.post(f"{base}/voting-rounds/{round2['id']}/close")
    api.post(f"{base}/scoring-stages/{stages[1]}/close")

    # Round 3.
    api.post(f"{base}/scoring-stages/{stages[2]}/open")
    round3 = api.post(f"{base}/voting-rounds", {"scoring_stage": stages[2]}, format="json").data
    for member in members:
        assert _client(member).put(f"{base}/voting-rounds/{round3['id']}/vote",
                                   {"participant": str(beta.id)}, format="json").status_code == 200
    api.post(f"{base}/voting-rounds/{round3['id']}/close")
    api.post(f"{base}/scoring-stages/{stages[2]}/close")

    results = _client(members[1]).get(f"{base}/contest-results").data
    by_name = {row["participant_name"]: row for row in results["rows"]}
    # Equal weights: Alpha 100, 0, 0 → 33.33; Beta 50, 100, 100 → 83.33.
    assert by_name["Beta"]["score"] == "83.33"
    assert by_name["Alpha"]["score"] == "33.33"
    assert results["rows"][0]["participant_name"] == "Beta"
    assert competition.show_on_landing is False


def test_vote_only_board_without_stages_still_locks_once_per_competition(api):
    competition = _custom(
        api, settings={"points_by_voting": True, "accumulate_as_vote_count": True, "votes_per_member": 1}
    )
    base = _base(competition.id)
    alpha = Participant.objects.create(competition=competition, name="Alpha")
    category = competition.scoring_categories.first()
    voter = _person("v@example.com", competition)
    first = api.post(f"{base}/voting-rounds", {"scoring_category": str(category.id)}, format="json").data
    second = api.post(f"{base}/voting-rounds", {"scoring_category": str(category.id)}, format="json").data
    assert _client(voter).put(f"{base}/voting-rounds/{first['id']}/vote",
                              {"participant": str(alpha.id)}, format="json").status_code == 200
    assert _client(voter).put(f"{base}/voting-rounds/{second['id']}/vote",
                              {"participant": str(alpha.id)}, format="json").status_code == 400


# --- Scenario (c): single-stage points board -----------------------------------


def test_single_criteria_stage_points_board(api, user):
    from apps.fixtures.services import award_criterion

    competition = _custom(api)
    base = _base(competition.id)
    stage = api.post(f"{base}/scoring-stages", {"name": "Season", "mode": "criteria"}, format="json")
    assert stage.status_code == 201, stage.data
    assert stage.data["weight"] == "100.00"
    api.post(f"{base}/scoring-stages/{stage.data['id']}/open")
    alpha = Participant.objects.create(competition=competition, name="Alpha")
    beta = Participant.objects.create(competition=competition, name="Beta")
    category = competition.scoring_categories.get(code="points")
    award_criterion(competition=competition, participant=alpha, category=category, quantity=8,
                    note="", user=user)
    award_criterion(competition=competition, participant=beta, category=category, quantity=2,
                    note="", user=user)
    rows = api.get(f"{base}/contest-results").data["rows"]
    assert [(row["participant_name"], row["score"]) for row in rows] == [
        ("Alpha", "100.00"), ("Beta", "25.00"),
    ]
    # The regular points table is untouched.
    table = api.get(f"{base}/standings?refresh=1").data["rows"]
    assert {row["participant"]["name"]: row["points"] for row in table} == {
        "Alpha": "8.00", "Beta": "2.00",
    }


def test_locked_presets_cannot_add_scoring_stages(api):
    created = api.post("/api/v1/competitions", {"name": "League", "preset": "soccer"}, format="json")
    response = api.post(
        f"/api/v1/competitions/{created.data['id']}/scoring-stages", {"name": "Vote"}, format="json"
    )
    assert response.status_code == 403


# --- Recipes ------------------------------------------------------------------


def test_recipes_are_custom_presets(anon_api):
    rows = anon_api.get("/api/v1/competitions/presets").data
    recipes = {row["key"]: row for row in rows if row["key"].startswith("recipe_")}
    assert set(recipes) == {
        "recipe_best_photo",
        "recipe_pitch_contest",
        "recipe_bake_off",
        "recipe_hackathon",
        "recipe_house_points",
        "recipe_creator_vote_race",
    }
    assert {row["kind"] for row in recipes.values()} == {"custom"}
    assert {row["scoring_locked"] for row in recipes.values()} == {False}
    assert recipes["recipe_best_photo"]["recipe"]["settings"]["entry_type"] == "image"


def test_creating_from_a_recipe_seeds_editable_stages(api):
    created = api.post(
        "/api/v1/competitions", {"name": "Lens Awards", "preset": "recipe_best_photo"}, format="json"
    )
    assert created.status_code == 201, created.data
    competition = Competition.objects.get(pk=created.data["id"])
    assert competition.settings_json["entry_type"] == "image"
    assert competition.settings_json["points_by_voting"] is True
    stages = list(competition.scoring_stages.order_by("display_order"))
    assert [(s.mode, int(s.weight)) for s in stages] == [("panel", 70), ("vote", 30)]
    assert stages[0].blind and stages[0].advances_count == 10
    assert [item["key"] for item in stages[0].scorecard] == ["composition", "creativity", "technique"]
    edited = api.patch(
        f"/api/v1/competitions/{competition.id}/scoring-stages/{stages[0].id}",
        {"weight": 60}, format="json",
    )
    assert edited.status_code == 200, edited.data


def test_private_recipe_keeps_votes_to_members(api):
    created = api.post(
        "/api/v1/competitions",
        {"name": "Office creators", "preset": "recipe_creator_vote_race", "is_private": True},
        format="json",
    )
    competition = Competition.objects.get(pk=created.data["id"])
    assert competition.is_private
    assert {s.voting["open_to"] for s in competition.scoring_stages.all()} == {"members"}
    assert competition.settings_json["voting_open_to"] == "members"


def test_house_points_recipe_is_a_plain_points_board(api):
    created = api.post(
        "/api/v1/competitions", {"name": "Houses", "preset": "recipe_house_points"}, format="json"
    )
    competition = Competition.objects.get(pk=created.data["id"])
    assert competition.scoring_stages.count() == 0
    detention = competition.scoring_categories.get(code="detention")
    assert detention.points < 0


# --- Settings validation and uploads -------------------------------------------


def test_contest_settings_are_validated(api):
    competition = _custom(api)
    url = f"/api/v1/competitions/{competition.id}"
    settings = dict(competition.settings_json)
    for bad in (
        {"entry_type": "smell"},
        {"entries_per_entrant": 0},
        {"blend_weights": {"criteria": -1, "votes": 5}},
        {"blend_weights": {"criteria": 0, "votes": 0}},
        {"entry_deadline": "next tuesday"},
    ):
        response = api.patch(url, {"settings_json": {**settings, **bad}}, format="json")
        assert response.status_code == 400, bad


def test_audio_upload_is_type_checked(api, settings):
    settings.LOCAL_MEDIA_UPLOADS = True
    ok = api.post(
        "/api/v1/media/request-upload",
        {"kind": "audio", "content_type": "audio/mpeg", "filename": "song.mp3", "size_bytes": 1000},
        format="json",
    )
    assert ok.status_code == 201, ok.data
    assert ok.data["media_asset"]["kind"] == "audio"
    bad = api.post(
        "/api/v1/media/request-upload",
        {"kind": "audio", "content_type": "video/mp4", "filename": "x.mp4", "size_bytes": 1000},
        format="json",
    )
    assert bad.status_code == 400
    huge = api.post(
        "/api/v1/media/request-upload",
        {"kind": "audio", "content_type": "audio/mpeg", "filename": "x.mp3",
         "size_bytes": settings.MAX_UPLOAD_BYTES + 1},
        format="json",
    )
    assert huge.status_code == 400


# --- Permission matrix: every new endpoint ------------------------------------


def _contest_endpoints(data, entry_id, judge_id):
    base, panel, ann = data["base"], data["panel"], data["entrants"]["Ann"][1]
    return [
        ("get", f"{base}/scoring-stages", None, "read"),
        ("get", f"{base}/scoring-stages/{panel}", None, "read"),
        ("post", f"{base}/scoring-stages", {"name": "X", "mode": "criteria"}, "admin"),
        ("patch", f"{base}/scoring-stages/{panel}", {"name": "Renamed"}, "admin"),
        ("delete", f"{base}/scoring-stages/{data['vote']}", None, "admin"),
        ("post", f"{base}/scoring-stages/{panel}/open", None, "admin"),
        ("post", f"{base}/scoring-stages/{panel}/close", None, "admin"),
        ("post", f"{base}/scoring-stages/{panel}/judges", {"user": judge_id}, "admin"),
        ("delete", f"{base}/scoring-stages/{panel}/judges/{judge_id}", None, "admin"),
        ("get", f"{base}/scoring-stages/{panel}/scorecards", None, "judge"),
        ("put", f"{base}/scoring-stages/{panel}/scorecards/{entry_id}",
         {"marks": {"composition": 5, "creativity": 5}}, "judge"),
        ("get", f"{base}/scoring-stages/{panel}/overrides", None, "admin"),
        ("post", f"{base}/scoring-stages/{panel}/overrides",
         {"participant": str(ann.id), "percent": 50, "note": "x"}, "admin"),
        ("get", f"{base}/contest-results", None, "read"),
        ("get", f"{base}/contest-results?preview=1", None, "admin"),
        ("get", f"{base}/entries", None, "read"),
        ("get", f"{base}/entries/rules", None, "read"),
        ("post", f"{base}/entries", {"title": "Mine"}, "entrant"),
        ("patch", f"{base}/entries/{entry_id}", {"title": "Changed"}, "owner"),
        ("delete", f"{base}/entries/{entry_id}", None, "owner"),
        ("post", f"{base}/entries/{entry_id}/moderate", {"status": "approved"}, "admin"),
    ]


def _call(client, method, url, body):
    return getattr(client, method)(url, body, format="json") if body is not None else getattr(
        client, method
    )(url)


def test_every_contest_endpoint_refuses_people_without_the_right_role(api, photo_contest):
    data = photo_contest
    ann = data["entrants"]["Ann"][0]
    entry = _submit(data["base"], ann)
    assert entry.status_code == 201, entry.data
    # Approved, so it is visible and the owner check (not visibility) is what refuses others.
    api.post(f"{data['base']}/entries/{entry.data['id']}/moderate", {"status": "approved"},
             format="json")
    judge_id = str(data["judges"][0].id)
    member = _person("plain@example.com", data["competition"])
    outsider = _person("nobody@example.com")
    endpoints = _contest_endpoints(data, entry.data["id"], judge_id)
    assert len(endpoints) == 21

    for method, url, body, needs in endpoints:
        anon = _call(_client(), method, url, body)
        if needs == "read":
            assert anon.status_code == 200, (method, url, anon.status_code)
        else:
            assert anon.status_code in (401, 403), (method, url, anon.status_code)
        for person in (member, outsider):
            response = _call(_client(person), method, url, body)
            if needs == "read":
                assert response.status_code == 200, (method, url, response.status_code)
            else:
                assert response.status_code == 403, (method, url, person.email, response.status_code)


def test_private_contest_hides_every_endpoint_from_outsiders(api, user):
    competition = _custom(api, private=True, settings={"entry_type": "image"})
    base = _base(competition.id)
    panel = api.post(
        f"{base}/scoring-stages",
        {"name": "Panel", "mode": "panel", "scorecard": [{"label": "Overall"}]},
        format="json",
    ).data["id"]
    vote = api.post(f"{base}/scoring-stages", {"name": "Vote", "mode": "vote"}, format="json").data["id"]
    entrant = _person("ann@example.com", competition)
    ann = Participant.objects.create(competition=competition, name="Ann", managed_by=entrant)
    entry = _submit(base, entrant)
    assert entry.status_code == 201, entry.data
    data = {"base": base, "panel": panel, "vote": vote, "entrants": {"Ann": (entrant, ann)}}
    outsider = _person("nobody@example.com")
    for method, url, body, _needs in _contest_endpoints(data, entry.data["id"], str(entrant.id)):
        response = _call(_client(outsider), method, url, body)
        assert response.status_code == 404, (method, url, response.status_code)
        anon = _call(_client(), method, url, body)
        assert anon.status_code in (401, 404), (method, url, anon.status_code)
    # Ballots too.
    assert _client(outsider).get(f"{base}/voting-rounds").status_code == 404


def test_detail_reports_the_contest_and_vote_stages_switch_voting_on(api):
    competition = _custom(api, settings={"entry_type": "video"})
    base = _base(competition.id)
    detail = api.get(base).data
    assert detail["contest"] == {"staged": False, "stage_count": 0, "entry_type": "video"}
    assert not (detail["settings_json"] or {}).get("points_by_voting")

    created = api.post(f"{base}/scoring-stages", {"name": "Vote", "mode": "vote"}, format="json")
    assert created.status_code == 201, created.data
    detail = api.get(base).data
    assert detail["contest"]["staged"] is True
    assert detail["contest"]["stage_count"] == 1
    assert detail["settings_json"]["points_by_voting"] is True
    # Other settings survive.
    assert detail["settings_json"]["entry_type"] == "video"
