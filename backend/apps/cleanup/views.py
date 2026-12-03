"""Clean & Proud API.

Reads follow the competition's own visibility: a public challenge can be read
by anyone, a private one by its members. Writes are checked per action against
three roles: organisers (competition admins), judges appointed to the
challenge, and the managers of a team.
"""

from __future__ import annotations

import io

from django.conf import settings
from django.db import transaction
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils.text import slugify
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.exceptions import NotAuthenticated, PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

from apps.competitions.models import Participant
from apps.competitions.serializers import CompetitionWriteSerializer
from apps.competitions.views import visible_competitions

from . import payloads, services
from .defaults import DEFAULT_TEMPLATE, PRESET_KEY
from .models import (
    Award,
    Badge,
    Challenge,
    CheckIn,
    CleanupEvent,
    Evidence,
    Judge,
    RecyclingEntry,
    ReviewStatus,
    ScoreAudit,
    ScoreCategory,
    ScoringRule,
    TeamProfile,
    Threshold,
    Volunteer,
)
from .scoring import Scoreboard, sync_badges
from .serializers import (
    AwardSerializer,
    BadgeSerializer,
    BulkCheckInSerializer,
    CategorySerializer,
    ChallengeCreateSerializer,
    ChallengeUpdateSerializer,
    CheckInSerializer,
    EventSerializer,
    EvidenceSerializer,
    JudgeAddSerializer,
    JudgeBadgeSerializer,
    JudgeScoreSerializer,
    RecyclingSerializer,
    ReviewSerializer,
    RuleSerializer,
    TeamSerializer,
    ThresholdSerializer,
    VolunteerSerializer,
)

TAG = ["Clean & Proud"]


@extend_schema(tags=TAG)
class ChallengeView(APIView):
    """Base: resolves the challenge behind a competition the caller can see."""

    permission_classes = [AllowAny]

    def challenge(self, request, competition_id) -> Challenge:
        competition = get_object_or_404(visible_competitions(request.user), pk=competition_id)
        return services.challenge_for(competition)

    def signed_in(self, request):
        if not request.user or not request.user.is_authenticated:
            raise NotAuthenticated()
        return request.user

    def organiser(self, request, competition_id, *, open_results: bool = True) -> Challenge:
        challenge = self.challenge(request, competition_id)
        self.signed_in(request)
        services.require_organiser(challenge, request.user)
        if open_results:
            services.require_open(challenge)
        return challenge

    def team(self, challenge: Challenge, team_id) -> Participant:
        return get_object_or_404(
            Participant.objects.select_related("cleanup_team"),
            pk=team_id,
            competition=challenge.competition_id,
            kind=Participant.Kind.TEAM,
        )

    def managed_team(self, request, competition_id, team_id) -> tuple[Challenge, Participant]:
        challenge = self.challenge(request, competition_id)
        self.signed_in(request)
        team = self.team(challenge, team_id)
        services.require_team_manager(challenge, team, request.user)
        return challenge, team

    def event(self, challenge: Challenge, event_id) -> CleanupEvent:
        return get_object_or_404(
            CleanupEvent.objects.select_related("team", "site", "group_photo", "challenge"),
            pk=event_id,
            challenge=challenge,
        )

    def managed_event(self, request, competition_id, event_id) -> tuple[Challenge, CleanupEvent]:
        challenge = self.challenge(request, competition_id)
        self.signed_in(request)
        event = self.event(challenge, event_id)
        services.require_team_manager(challenge, event.team, request.user)
        return challenge, event


def valid(serializer_class, request, **kwargs) -> dict:
    serializer = serializer_class(data=request.data, **kwargs)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


# -- template and creation --------------------------------------------------


@extend_schema(tags=TAG, summary="The default Clean & Proud template")
class TemplateView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        template = services.default_template()
        config = template.config or DEFAULT_TEMPLATE
        start, end = services.default_season()
        return Response(
            {
                "key": template.key,
                "name": template.name,
                "description": template.description,
                "season_weeks": config.get("season_weeks"),
                "season_weeks_min": config.get("season_weeks_min"),
                "season_weeks_max": config.get("season_weeks_max"),
                "default_starts_on": start.isoformat(),
                "default_ends_on": end.isoformat(),
                "hashtag": config.get("hashtag", ""),
                "team_advice": config.get("team_advice", ""),
                "team_size_min": config.get("team_size_min", 5),
                "team_size_max": config.get("team_size_max", 15),
                "minimum_targets": config.get("minimum_targets", {}),
                "phases": config.get("phases", []),
                "categories": [
                    {
                        "key": item["key"],
                        "name": item["name"],
                        "weight": item["weight"],
                        "kind": item.get("kind", "measured"),
                        "description": item.get("description", ""),
                    }
                    for item in config.get("categories", [])
                ],
                "badges": [item["name"] for item in config.get("badges", [])],
                "awards": [item["name"] for item in config.get("awards", [])],
            }
        )


@extend_schema(tags=TAG, summary="Start a Clean & Proud Challenge from the template")
class ChallengeCreateView(APIView):
    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def post(self, request):
        data = valid(ChallengeCreateSerializer, request)
        start, end = services.default_season(data.get("starts_on"))
        # The normal competition serializer runs, so privacy, billing and date
        # rules are exactly the ones every other competition follows.
        writer = CompetitionWriteSerializer(
            data={
                "name": data["name"],
                "description": data.get("description") or DEFAULT_TEMPLATE["description"],
                "preset": PRESET_KEY,
                "status": "active",
                "is_private": data.get("is_private", False),
                "starts_on": start,
                "ends_on": data.get("ends_on") or end,
            },
            context={"request": request},
        )
        writer.is_valid(raise_exception=True)
        competition = writer.save()
        challenge = services.challenge_for(competition)
        challenge.area = data.get("area", "").strip()
        if data.get("hashtag"):
            challenge.hashtag = data["hashtag"].strip()
        challenge.save(update_fields=["area", "hashtag", "updated_at"])
        return Response(payloads.home(challenge, request.user), status=status.HTTP_201_CREATED)


# -- reading ----------------------------------------------------------------


class HomeView(ChallengeView):
    @extend_schema(summary="Challenge home: live counters, stretch targets and the site map")
    def get(self, request, competition_id):
        return Response(payloads.home(self.challenge(request, competition_id), request.user))


class LeaderboardView(ChallengeView):
    @extend_schema(summary="Leaderboard: overall and per category")
    def get(self, request, competition_id):
        return Response(payloads.leaderboard(self.challenge(request, competition_id)))


class GalleryView(ChallengeView):
    @extend_schema(summary="Before and after gallery")
    def get(self, request, competition_id):
        return Response(payloads.gallery(self.challenge(request, competition_id)))


class ReportView(ChallengeView):
    @extend_schema(summary="Results and impact report")
    def get(self, request, competition_id):
        return Response(payloads.impact_report(self.challenge(request, competition_id)))


class ReportPdfView(ChallengeView):
    @extend_schema(summary="Results and impact report as a PDF", responses={(200, "application/pdf"): bytes})
    def get(self, request, competition_id):
        from .pdf import render_report

        challenge = self.challenge(request, competition_id)
        response = HttpResponse(
            render_report(payloads.impact_report(challenge)), content_type="application/pdf"
        )
        name = slugify(challenge.competition.name) or "clean-and-proud"
        response["Content-Disposition"] = f'attachment; filename="{name}-impact-report.pdf"'
        return response


# -- challenge settings and scoring set-up ----------------------------------


class ChallengeDetailView(ChallengeView):
    @extend_schema(summary="Update area, phase, prizes, materials and targets")
    def patch(self, request, competition_id):
        challenge = self.organiser(request, competition_id, open_results=False)
        data = valid(ChallengeUpdateSerializer, request, partial=True)
        minimum = data.get("team_size_min", challenge.team_size_min)
        maximum = data.get("team_size_max", challenge.team_size_max)
        if minimum > maximum:
            raise ValidationError(
                {"team_size_max": "The largest team must be at least as big as the smallest."}
            )
        if "phase" in data and data["phase"] != challenge.phase:
            if challenge.results_final:
                raise ValidationError({"phase": "Reopen the results before changing the phase."})
            if data["phase"] == Challenge.Phase.COMPLETE:
                raise ValidationError({"phase": "Make the results final to complete the challenge."})
            services.audit(
                challenge,
                request.user,
                "phase.changed",
                f"Phase moved to {Challenge.Phase(data['phase']).label}",
                before={"phase": challenge.phase},
                after={"phase": data["phase"]},
            )
        for field, value in data.items():
            setattr(challenge, field, value)
        challenge.save()
        return Response(payloads.challenge_data(challenge))


class ScoringView(ChallengeView):
    @extend_schema(summary="Categories, rules, thresholds, rubrics and badges")
    def get(self, request, competition_id):
        return Response(payloads.scoring_setup(self.challenge(request, competition_id)))


CATEGORY_FIELDS = ["name", "description", "weight", "kind", "scaling", "rubric", "display_order", "is_active"]


class CategoryListView(ChallengeView):
    @extend_schema(summary="Add a scoring category")
    def post(self, request, competition_id):
        challenge = self.organiser(request, competition_id)
        data = valid(CategorySerializer, request)
        category = ScoreCategory.objects.create(
            challenge=challenge,
            key=services.unique_key(challenge.categories, data["name"]),
            display_order=data.pop("display_order", challenge.categories.count()),
            **data,
        )
        services.audit(
            challenge,
            request.user,
            "category.created",
            f"Category added: {category.name} ({category.weight})",
            category=category,
            after=services.snapshot(category, CATEGORY_FIELDS),
        )
        return Response(payloads.scoring_setup(challenge), status=status.HTTP_201_CREATED)


class CategoryDetailView(ChallengeView):
    def _category(self, challenge, category_id) -> ScoreCategory:
        return get_object_or_404(ScoreCategory, pk=category_id, challenge=challenge)

    @extend_schema(summary="Change a category's weight, rubric or other details")
    def patch(self, request, competition_id, category_id):
        challenge = self.organiser(request, competition_id)
        category = self._category(challenge, category_id)
        data = valid(CategorySerializer, request, partial=True)
        before = services.snapshot(category, CATEGORY_FIELDS)
        for field, value in data.items():
            setattr(category, field, value)
        category.save()
        after = services.snapshot(category, CATEGORY_FIELDS)
        if before != after:
            services.audit(
                challenge,
                request.user,
                "category.updated",
                f"Category changed: {category.name}",
                category=category,
                before=before,
                after=after,
            )
            sync_badges(challenge)
        return Response(payloads.scoring_setup(challenge))

    @extend_schema(summary="Remove a category")
    def delete(self, request, competition_id, category_id):
        challenge = self.organiser(request, competition_id)
        category = self._category(challenge, category_id)
        if category.judge_scores.exists():
            raise ValidationError(
                {"detail": "Judges have scored this category. Switch it off instead of deleting it."}
            )
        services.audit(
            challenge,
            request.user,
            "category.deleted",
            f"Category removed: {category.name}",
            before=services.snapshot(category, CATEGORY_FIELDS),
        )
        category.delete()
        sync_badges(challenge)
        return Response(payloads.scoring_setup(challenge))


RULE_FIELDS = ["label", "metric", "points", "points_cap", "is_active"]


class RuleListView(ChallengeView):
    @extend_schema(summary="Add a scoring rule to a category")
    def post(self, request, competition_id, category_id):
        challenge = self.organiser(request, competition_id)
        category = get_object_or_404(ScoreCategory, pk=category_id, challenge=challenge)
        data = valid(RuleSerializer, request)
        rule = ScoringRule.objects.create(
            category=category, display_order=category.rules.count(), **data
        )
        services.audit(
            challenge,
            request.user,
            "rule.created",
            f"Rule added to {category.name}: {rule.label}",
            category=category,
            after=services.snapshot(rule, RULE_FIELDS),
        )
        return Response(payloads.scoring_setup(challenge), status=status.HTTP_201_CREATED)


class RuleDetailView(ChallengeView):
    def _rule(self, challenge, rule_id) -> ScoringRule:
        return get_object_or_404(
            ScoringRule.objects.select_related("category"), pk=rule_id, category__challenge=challenge
        )

    @extend_schema(summary="Change a scoring rule")
    def patch(self, request, competition_id, rule_id):
        challenge = self.organiser(request, competition_id)
        rule = self._rule(challenge, rule_id)
        data = valid(RuleSerializer, request, partial=True)
        before = services.snapshot(rule, RULE_FIELDS)
        for field, value in data.items():
            setattr(rule, field, value)
        rule.save()
        after = services.snapshot(rule, RULE_FIELDS)
        if before != after:
            services.audit(
                challenge,
                request.user,
                "rule.updated",
                f"Rule changed in {rule.category.name}: {rule.label}",
                category=rule.category,
                before=before,
                after=after,
            )
        return Response(payloads.scoring_setup(challenge))

    @extend_schema(summary="Remove a scoring rule")
    def delete(self, request, competition_id, rule_id):
        challenge = self.organiser(request, competition_id)
        rule = self._rule(challenge, rule_id)
        services.audit(
            challenge,
            request.user,
            "rule.deleted",
            f"Rule removed from {rule.category.name}: {rule.label}",
            category=rule.category,
            before=services.snapshot(rule, RULE_FIELDS),
        )
        rule.delete()
        return Response(payloads.scoring_setup(challenge))


THRESHOLD_FIELDS = ["metric", "value", "bonus_points"]


def _threshold_badge(challenge: Challenge, data: dict):
    """The badge a threshold unlocks: an existing one, a new one by name, or none."""

    badge_id = data.pop("badge_id", None)
    badge_name = (data.pop("badge_name", "") or "").strip()
    if badge_id:
        badge = Badge.objects.filter(pk=badge_id, challenge=challenge).first()
        if badge is None:
            raise ValidationError({"badge_id": "Choose one of this challenge's badges."})
        return badge
    if badge_name:
        return Badge.objects.create(
            challenge=challenge,
            key=services.unique_key(challenge.badges, badge_name),
            name=badge_name,
            icon="ribbon-outline",
            display_order=challenge.badges.count(),
        )
    return None


class ThresholdListView(ChallengeView):
    @extend_schema(summary="Add a threshold bonus to a category")
    def post(self, request, competition_id, category_id):
        challenge = self.organiser(request, competition_id)
        category = get_object_or_404(ScoreCategory, pk=category_id, challenge=challenge)
        data = dict(valid(ThresholdSerializer, request))
        badge = _threshold_badge(challenge, data)
        threshold = Threshold.objects.create(category=category, badge=badge, **data)
        services.audit(
            challenge,
            request.user,
            "threshold.created",
            f"Threshold added to {category.name}: {threshold.value.normalize():f}",
            category=category,
            after=services.snapshot(threshold, THRESHOLD_FIELDS),
        )
        sync_badges(challenge)
        return Response(payloads.scoring_setup(challenge), status=status.HTTP_201_CREATED)


class ThresholdDetailView(ChallengeView):
    def _threshold(self, challenge, threshold_id) -> Threshold:
        return get_object_or_404(
            Threshold.objects.select_related("category"),
            pk=threshold_id,
            category__challenge=challenge,
        )

    @extend_schema(summary="Change a threshold")
    def patch(self, request, competition_id, threshold_id):
        challenge = self.organiser(request, competition_id)
        threshold = self._threshold(challenge, threshold_id)
        data = dict(valid(ThresholdSerializer, request, partial=True))
        before = services.snapshot(threshold, THRESHOLD_FIELDS)
        if "badge_id" in data or data.get("badge_name"):
            threshold.badge = _threshold_badge(challenge, data)
        data.pop("badge_id", None)
        data.pop("badge_name", None)
        for field, value in data.items():
            setattr(threshold, field, value)
        threshold.save()
        after = services.snapshot(threshold, THRESHOLD_FIELDS)
        if before != after:
            services.audit(
                challenge,
                request.user,
                "threshold.updated",
                f"Threshold changed in {threshold.category.name}",
                category=threshold.category,
                before=before,
                after=after,
            )
        sync_badges(challenge)
        return Response(payloads.scoring_setup(challenge))

    @extend_schema(summary="Remove a threshold")
    def delete(self, request, competition_id, threshold_id):
        challenge = self.organiser(request, competition_id)
        threshold = self._threshold(challenge, threshold_id)
        services.audit(
            challenge,
            request.user,
            "threshold.deleted",
            f"Threshold removed from {threshold.category.name}",
            category=threshold.category,
            before=services.snapshot(threshold, THRESHOLD_FIELDS),
        )
        threshold.delete()
        sync_badges(challenge)
        return Response(payloads.scoring_setup(challenge))


class BadgeListView(ChallengeView):
    @extend_schema(summary="Add a milestone badge")
    def post(self, request, competition_id):
        challenge = self.organiser(request, competition_id)
        data = valid(BadgeSerializer, request)
        Badge.objects.create(
            challenge=challenge,
            key=services.unique_key(challenge.badges, data["name"]),
            display_order=challenge.badges.count(),
            **data,
        )
        sync_badges(challenge)
        return Response(payloads.scoring_setup(challenge), status=status.HTTP_201_CREATED)


class BadgeDetailView(ChallengeView):
    @extend_schema(summary="Change a badge")
    def patch(self, request, competition_id, badge_id):
        challenge = self.organiser(request, competition_id)
        badge = get_object_or_404(Badge, pk=badge_id, challenge=challenge)
        for field, value in valid(BadgeSerializer, request, partial=True).items():
            setattr(badge, field, value)
        badge.save()
        sync_badges(challenge)
        return Response(payloads.scoring_setup(challenge))

    @extend_schema(summary="Remove a badge")
    def delete(self, request, competition_id, badge_id):
        challenge = self.organiser(request, competition_id)
        get_object_or_404(Badge, pk=badge_id, challenge=challenge).delete()
        return Response(payloads.scoring_setup(challenge))


class AwardListView(ChallengeView):
    @extend_schema(summary="Add a trophy")
    def post(self, request, competition_id):
        challenge = self.organiser(request, competition_id)
        data = dict(valid(AwardSerializer, request))
        category = None
        if data.get("category_id"):
            category = get_object_or_404(ScoreCategory, pk=data["category_id"], challenge=challenge)
        data.pop("category_id", None)
        if data["basis"] == Award.Basis.CATEGORY and category is None:
            raise ValidationError({"category_id": "Choose the category this trophy is for."})
        if data["basis"] == Award.Basis.METRIC and not data.get("metric"):
            raise ValidationError({"metric": "Choose what this trophy counts."})
        Award.objects.create(
            challenge=challenge,
            key=services.unique_key(challenge.awards, data["name"]),
            category=category,
            display_order=challenge.awards.count(),
            **data,
        )
        return Response(payloads.leaderboard(challenge)["awards"], status=status.HTTP_201_CREATED)


class AwardDetailView(ChallengeView):
    @extend_schema(summary="Remove a trophy")
    def delete(self, request, competition_id, award_id):
        challenge = self.organiser(request, competition_id)
        get_object_or_404(Award, pk=award_id, challenge=challenge).delete()
        return Response(payloads.leaderboard(challenge)["awards"])


# -- teams and volunteers ---------------------------------------------------


def volunteer_data(row: Volunteer) -> dict:
    return {
        "id": str(row.id),
        "name": row.name,
        "group": row.group,
        "is_minor": row.is_minor,
        "age_band": row.age_band,
        "is_new_recruit": row.is_new_recruit,
        "checkins": getattr(row, "checkins_total", 0),
    }


class TeamListView(ChallengeView):
    @extend_schema(summary="Teams with their verified totals")
    def get(self, request, competition_id):
        challenge = self.challenge(request, competition_id)
        board = Scoreboard(challenge)
        return Response([payloads.team_summary(row) for row in board.rows])

    @extend_schema(summary="Register a team")
    def post(self, request, competition_id):
        challenge = self.challenge(request, competition_id)
        user = self.signed_in(request)
        team = services.register_team(challenge, user, **valid(TeamSerializer, request))
        return Response(
            payloads.team_page(challenge, self.team(challenge, team.id), user),
            status=status.HTTP_201_CREATED,
        )


class TeamDetailView(ChallengeView):
    @extend_schema(summary="Team page: members, events, gallery, badges and score breakdown")
    def get(self, request, competition_id, team_id):
        challenge = self.challenge(request, competition_id)
        return Response(payloads.team_page(challenge, self.team(challenge, team_id), request.user))

    @extend_schema(summary="Update a team")
    def patch(self, request, competition_id, team_id):
        challenge, team = self.managed_team(request, competition_id, team_id)
        data = valid(TeamSerializer, request, partial=True)
        if "name" in data and data["name"].strip() != team.name:
            name = data["name"].strip()
            taken = Participant.objects.filter(
                competition=team.competition_id, name__iexact=name
            ).exclude(pk=team.pk)
            if taken.exists():
                raise ValidationError({"name": "A team with this name is already registered."})
            team.name, team.short_name = name, name[:40]
        if "logo_url" in data:
            team.logo_url = data["logo_url"]
        team.save()
        profile, _ = TeamProfile.objects.get_or_create(participant=team)
        for field in ("team_type", "school_name", "community_partner", "motto"):
            if field in data:
                setattr(profile, field, data[field])
        profile.save()
        sync_badges(challenge)
        return Response(payloads.team_page(challenge, self.team(challenge, team.id), request.user))


class VolunteerListView(ChallengeView):
    @extend_schema(summary="A team's members. Names are only sent to managers and organisers.")
    def get(self, request, competition_id, team_id):
        from django.db.models import Count

        _, team = self.managed_team(request, competition_id, team_id)
        rows = Volunteer.objects.filter(team=team, erased_at__isnull=True).annotate(
            checkins_total=Count("checkins")
        )
        return Response([volunteer_data(row) for row in rows])

    @extend_schema(summary="Add a member to a team")
    def post(self, request, competition_id, team_id):
        challenge, team = self.managed_team(request, competition_id, team_id)
        services.require_open(challenge)
        volunteer = services.add_volunteer(challenge, team, **valid(VolunteerSerializer, request))
        return Response(volunteer_data(volunteer), status=status.HTTP_201_CREATED)


class VolunteerDetailView(ChallengeView):
    def _volunteer(self, request, competition_id, volunteer_id) -> Volunteer:
        challenge = self.challenge(request, competition_id)
        self.signed_in(request)
        volunteer = get_object_or_404(
            Volunteer.objects.select_related("team"),
            pk=volunteer_id,
            team__competition=challenge.competition_id,
            erased_at__isnull=True,
        )
        services.require_team_manager(challenge, volunteer.team, request.user)
        return volunteer

    @extend_schema(summary="Correct a member's details")
    def patch(self, request, competition_id, volunteer_id):
        volunteer = self._volunteer(request, competition_id, volunteer_id)
        for field, value in valid(VolunteerSerializer, request, partial=True).items():
            setattr(volunteer, field, " ".join(value.split()) if field == "name" else value)
        volunteer.save()
        return Response(volunteer_data(volunteer))

    @extend_schema(summary="Remove a member's personal details on request")
    def delete(self, request, competition_id, volunteer_id):
        services.erase_volunteer(self._volunteer(request, competition_id, volunteer_id))
        return Response(status=status.HTTP_204_NO_CONTENT)


# -- events and check-ins ---------------------------------------------------


def _apply_event(challenge: Challenge, event: CleanupEvent, data: dict, user) -> None:
    if "group_photo_id" in data:
        photo_id = data.pop("group_photo_id")
        event.group_photo = (
            services.media_for(user, photo_id, images_only=True) if photo_id else None
        )
    site_fields = {key: data.pop(key, None) for key in ("site_id", "site_name", "latitude", "longitude")}
    if site_fields["site_id"] or site_fields["site_name"]:
        event.site = services.site_for(
            challenge,
            event.team,
            site_id=site_fields["site_id"],
            name=site_fields["site_name"] or "",
            latitude=site_fields["latitude"],
            longitude=site_fields["longitude"],
        )
    for field, value in data.items():
        setattr(event, field, value)


class EventListView(ChallengeView):
    @extend_schema(summary="Start logging a clean-up")
    def post(self, request, competition_id, team_id):
        challenge, team = self.managed_team(request, competition_id, team_id)
        services.require_phase(challenge, "cleanup")
        data = dict(valid(EventSerializer, request))
        event = CleanupEvent(challenge=challenge, team=team, created_by=request.user)
        _apply_event(challenge, event, data, request.user)
        event.save()
        return Response(payloads.event_data(event, private=True), status=status.HTTP_201_CREATED)


class EventDetailView(ChallengeView):
    @extend_schema(summary="One clean-up. Check-in names are only sent to managers and organisers.")
    def get(self, request, competition_id, event_id):
        challenge = self.challenge(request, competition_id)
        event = self.event(challenge, event_id)
        private = services.can_manage_team(challenge, event.team, request.user)
        if not private and event.status != CleanupEvent.Status.VERIFIED:
            raise PermissionDenied("This clean-up has not been verified yet.")
        hold = event.id in services.photo_hold_event_ids(challenge)
        return Response(payloads.event_data(event, private=private, hold=hold))

    @extend_schema(summary="Update a clean-up before it is sent for review")
    def patch(self, request, competition_id, event_id):
        challenge, event = self.managed_event(request, competition_id, event_id)
        services.require_open(challenge)
        services.editable_event(event)
        data = dict(valid(EventSerializer, request, partial=True))
        _apply_event(challenge, event, data, request.user)
        event.save()
        hold = event.id in services.photo_hold_event_ids(challenge)
        return Response(payloads.event_data(event, private=True, hold=hold))

    @extend_schema(summary="Delete a clean-up that has not been sent for review")
    def delete(self, request, competition_id, event_id):
        _, event = self.managed_event(request, competition_id, event_id)
        services.editable_event(event)
        event.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class EventCheckInView(ChallengeView):
    @extend_schema(summary="Check people in by name")
    def post(self, request, competition_id, event_id):
        challenge, event = self.managed_event(request, competition_id, event_id)
        people = valid(BulkCheckInSerializer, request)["people"]
        added = 0
        with transaction.atomic():
            for index, person in enumerate(people):
                person = dict(person)
                person.pop("method", None)
                try:
                    _, created = services.check_in(
                        event, method=CheckIn.Method.NAME, actor=request.user, **person
                    )
                except ValidationError as error:
                    # Say which person the problem is with; nobody is half checked in.
                    raise ValidationError({"people": {str(index): error.detail}}) from None
                added += int(created)
        hold = event.id in services.photo_hold_event_ids(challenge)
        return Response(
            {"added": added, "event": payloads.event_data(event, private=True, hold=hold)},
            status=status.HTTP_201_CREATED,
        )


class CheckInDetailView(ChallengeView):
    @extend_schema(summary="Remove a check-in made by mistake")
    def delete(self, request, competition_id, checkin_id):
        challenge = self.challenge(request, competition_id)
        self.signed_in(request)
        checkin = get_object_or_404(
            CheckIn.objects.select_related("event__team", "event__challenge"),
            pk=checkin_id,
            event__challenge=challenge,
        )
        services.require_team_manager(challenge, checkin.event.team, request.user)
        services.editable_event(checkin.event)
        checkin.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class EventSubmitView(ChallengeView):
    @extend_schema(summary="Send a clean-up to the organisers for verification")
    def post(self, request, competition_id, event_id):
        _, event = self.managed_event(request, competition_id, event_id)
        services.submit_event(event, request.user)
        return Response(payloads.event_data(event, private=True))


class EventReviewView(ChallengeView):
    @extend_schema(summary="Verify or reject a clean-up")
    def post(self, request, competition_id, event_id):
        challenge = self.organiser(request, competition_id)
        data = valid(ReviewSerializer, request)
        event = services.review_event(
            self.event(challenge, event_id), request.user, data["decision"], data["note"]
        )
        return Response(payloads.event_data(event, private=True))


def _event_by_code(code: str) -> CleanupEvent:
    return get_object_or_404(
        CleanupEvent.objects.select_related("team", "site", "challenge__competition"),
        checkin_code=code,
    )


@extend_schema(tags=TAG)
class PublicCheckInView(APIView):
    """Self check-in from the QR code at the site. The code is the permission."""

    permission_classes = [AllowAny]
    throttle_classes = [AnonRateThrottle]

    @extend_schema(summary="What a volunteer sees after scanning the site QR code")
    def get(self, request, code):
        event = _event_by_code(code)
        return Response(
            {
                "competition": event.challenge.competition.name,
                "team": event.team.name,
                "title": event.title,
                "site_name": event.site.name if event.site_id else "",
                "starts_at": event.starts_at.isoformat(),
                "open": event.checkin_open and event.status == CleanupEvent.Status.DRAFT,
                "groups": [
                    {"key": key, "label": str(label)} for key, label in Volunteer.Group.choices
                ],
            }
        )

    @extend_schema(summary="Check yourself in at a clean-up")
    def post(self, request, code):
        event = _event_by_code(code)
        data = dict(valid(CheckInSerializer, request))
        data.pop("method", None)
        data.pop("hours", None)
        data.pop("is_new_recruit", None)
        _, created = services.check_in(
            event, method=CheckIn.Method.QR, actor=request.user, **data
        )
        return Response(
            {"checked_in": True, "already": not created, "team": event.team.name},
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


@extend_schema(tags=TAG)
class CheckInQrView(APIView):
    """The QR code to print for a clean-up. It only holds the check-in link."""

    permission_classes = [AllowAny]

    @extend_schema(summary="QR code (SVG) for a clean-up's check-in page", responses={(200, "image/svg+xml"): bytes})
    def get(self, request, code):
        import segno

        event = _event_by_code(code)
        link = f"{settings.PUBLIC_APP_ORIGIN.rstrip('/')}/checkin/{event.checkin_code}"
        buffer = io.BytesIO()
        segno.make(link, error="m").save(buffer, kind="svg", scale=6, border=2, dark="#1c2b22")
        response = HttpResponse(buffer.getvalue(), content_type="image/svg+xml")
        response["Cache-Control"] = "private, max-age=3600"
        return response


# -- evidence and recycling -------------------------------------------------


class EvidenceListView(ChallengeView):
    @extend_schema(summary="Submit evidence for a team")
    def post(self, request, competition_id, team_id):
        challenge, team = self.managed_team(request, competition_id, team_id)
        evidence = services.submit_evidence(
            challenge, team, request.user, valid(EvidenceSerializer, request)
        )
        return Response(
            payloads.evidence_data(evidence, review=True), status=status.HTTP_201_CREATED
        )


class EvidenceDetailView(ChallengeView):
    @extend_schema(summary="Withdraw evidence that has not been reviewed")
    def delete(self, request, competition_id, evidence_id):
        challenge = self.challenge(request, competition_id)
        self.signed_in(request)
        evidence = get_object_or_404(
            Evidence.objects.select_related("team"), pk=evidence_id, challenge=challenge
        )
        services.require_team_manager(challenge, evidence.team, request.user)
        if evidence.status == ReviewStatus.APPROVED:
            raise ValidationError({"detail": "Approved evidence can only be rejected by an organiser."})
        evidence.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class EvidenceReviewView(ChallengeView):
    @extend_schema(summary="Approve or reject evidence")
    def post(self, request, competition_id, evidence_id):
        challenge = self.organiser(request, competition_id)
        data = valid(ReviewSerializer, request)
        evidence = get_object_or_404(
            Evidence.objects.select_related("team", "site", "media", "challenge"),
            pk=evidence_id,
            challenge=challenge,
        )
        services.review_record(evidence, request.user, data["decision"], data["note"])
        return Response(payloads.evidence_data(evidence, review=True))


class RecyclingListView(ChallengeView):
    @extend_schema(summary="Log recyclables with a buy-back slip or weigh-in photo")
    def post(self, request, competition_id, team_id):
        challenge, team = self.managed_team(request, competition_id, team_id)
        entry = services.submit_recycling(
            challenge, team, request.user, valid(RecyclingSerializer, request)
        )
        return Response(payloads.recycling_data(entry), status=status.HTTP_201_CREATED)


class RecyclingDetailView(ChallengeView):
    @extend_schema(summary="Withdraw a recycling entry that has not been reviewed")
    def delete(self, request, competition_id, entry_id):
        challenge = self.challenge(request, competition_id)
        self.signed_in(request)
        entry = get_object_or_404(
            RecyclingEntry.objects.select_related("team"), pk=entry_id, challenge=challenge
        )
        services.require_team_manager(challenge, entry.team, request.user)
        if entry.status == ReviewStatus.APPROVED:
            raise ValidationError({"detail": "Approved entries can only be rejected by an organiser."})
        entry.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class RecyclingReviewView(ChallengeView):
    @extend_schema(summary="Approve or reject a recycling entry")
    def post(self, request, competition_id, entry_id):
        challenge = self.organiser(request, competition_id)
        data = valid(ReviewSerializer, request)
        entry = get_object_or_404(
            RecyclingEntry.objects.select_related("team", "proof", "challenge"),
            pk=entry_id,
            challenge=challenge,
        )
        services.review_record(entry, request.user, data["decision"], data["note"])
        return Response(payloads.recycling_data(entry))


class ReviewQueueView(ChallengeView):
    @extend_schema(summary="Everything waiting for an organiser to check")
    def get(self, request, competition_id):
        challenge = self.organiser(request, competition_id, open_results=False)
        return Response(payloads.review_queue(challenge))


# -- judges -----------------------------------------------------------------


def judge_data(judge: Judge) -> dict:
    return {
        "id": str(judge.id),
        "user_id": str(judge.user_id),
        "name": judge.user.display_name or judge.user.email,
        "email": judge.user.email,
        "scores": getattr(judge, "scores_total", 0),
    }


class JudgeListView(ChallengeView):
    def _rows(self, challenge) -> list[dict]:
        judges = Judge.objects.filter(challenge=challenge).select_related("user")
        counts: dict = {}
        for judge_id in challenge.judge_scores.values_list("judge_id", flat=True):
            counts[judge_id] = counts.get(judge_id, 0) + 1
        rows = []
        for judge in judges:
            judge.scores_total = counts.get(judge.user_id, 0)
            rows.append(judge_data(judge))
        return rows

    @extend_schema(summary="Judges appointed to this challenge")
    def get(self, request, competition_id):
        challenge = self.organiser(request, competition_id, open_results=False)
        return Response(self._rows(challenge))

    @extend_schema(summary="Appoint a judge by email")
    def post(self, request, competition_id):
        challenge = self.organiser(request, competition_id)
        services.add_judge(challenge, request.user, valid(JudgeAddSerializer, request)["email"])
        return Response(self._rows(challenge), status=status.HTTP_201_CREATED)


class JudgeDetailView(ChallengeView):
    @extend_schema(summary="Remove a judge. Their scores stay in the audit trail.")
    def delete(self, request, competition_id, judge_id):
        challenge = self.organiser(request, competition_id)
        judge = get_object_or_404(Judge.objects.select_related("user"), pk=judge_id, challenge=challenge)
        removed = challenge.judge_scores.filter(judge=judge.user).count()
        challenge.judge_scores.filter(judge=judge.user).delete()
        services.audit(
            challenge,
            request.user,
            "judge.removed",
            f"Judge removed: {judge.user.display_name or judge.user.email} ({removed} scores withdrawn)",
        )
        judge.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class JudgingView(ChallengeView):
    @extend_schema(summary="The judging screen: rubric, teams and your scores")
    def get(self, request, competition_id):
        challenge = self.challenge(request, competition_id)
        user = self.signed_in(request)
        if not services.is_judge(challenge, user):
            raise PermissionDenied("Only judges appointed to this challenge can open this.")
        return Response(payloads.judging(challenge, user))


class JudgeBadgeView(ChallengeView):
    @extend_schema(summary="Award or withhold a badge after comparing the evidence")
    def post(self, request, competition_id):
        challenge = self.challenge(request, competition_id)
        self.signed_in(request)
        data = valid(JudgeBadgeSerializer, request)
        badge = get_object_or_404(Badge, pk=data["badge_id"], challenge=challenge)
        services.cast_badge_vote(
            challenge,
            request.user,
            team=self.team(challenge, data["team_id"]),
            badge=badge,
            awarded=data["awarded"],
        )
        return Response(payloads.judging(challenge, request.user))


class JudgeScoreView(ChallengeView):
    @extend_schema(summary="Save your score for a team in one category")
    def post(self, request, competition_id):
        challenge = self.challenge(request, competition_id)
        user = self.signed_in(request)
        data = valid(JudgeScoreSerializer, request)
        score = services.save_judge_score(
            challenge,
            user,
            team=self.team(challenge, data["team_id"]),
            category=get_object_or_404(ScoreCategory, pk=data["category_id"], challenge=challenge),
            scores=data["scores"],
            comment=data["comment"],
        )
        return Response(
            {"scores": score.scores, "total": float(score.total), "comment": score.comment}
        )


# -- audit and results ------------------------------------------------------


class AuditView(ChallengeView):
    @extend_schema(summary="Audit trail of every change that can move a score")
    def get(self, request, competition_id):
        challenge = self.organiser(request, competition_id, open_results=False)
        rows = ScoreAudit.objects.filter(challenge=challenge).select_related(
            "actor", "team", "category"
        )[:300]
        return Response(
            [
                {
                    "id": str(row.id),
                    "at": row.created_at.isoformat(),
                    "actor": (row.actor.display_name or row.actor.email) if row.actor else "System",
                    "action": row.action,
                    "summary": row.summary,
                    "team": row.team.name if row.team else "",
                    "category": row.category.name if row.category else "",
                    "before": row.before,
                    "after": row.after,
                }
                for row in rows
            ]
        )


class ResultsFinalView(ChallengeView):
    @extend_schema(summary="Make the results final and award the trophies")
    def post(self, request, competition_id):
        challenge = self.organiser(request, competition_id, open_results=False)
        services.finalise_results(challenge, request.user)
        return Response(payloads.leaderboard(challenge))


class ResultsReopenView(ChallengeView):
    @extend_schema(summary="Reopen final results to correct them")
    def post(self, request, competition_id):
        challenge = self.organiser(request, competition_id, open_results=False)
        services.reopen_results(challenge, request.user)
        return Response(payloads.leaderboard(challenge))


class CertificatesView(ChallengeView):
    @extend_schema(summary="Who on a team has earned a certificate")
    def get(self, request, competition_id, team_id):
        challenge, team = self.managed_team(request, competition_id, team_id)
        return Response(payloads.certificates(challenge, team))


class CertificatesPdfView(ChallengeView):
    @extend_schema(summary="Certificates for a team as a PDF", responses={(200, "application/pdf"): bytes})
    def get(self, request, competition_id, team_id):
        from .pdf import render_certificates

        challenge, team = self.managed_team(request, competition_id, team_id)
        response = HttpResponse(
            render_certificates(payloads.certificates(challenge, team)),
            content_type="application/pdf",
        )
        name = slugify(team.name) or "team"
        response["Content-Disposition"] = f'attachment; filename="{name}-certificates.pdf"'
        return response
