"""Root URL configuration."""

from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path, re_path
from django.views.static import serve as serve_media
from drf_spectacular.views import (
    SpectacularAPIView,
    SpectacularRedocView,
    SpectacularSwaggerView,
)

from apps.competitions.public_page import public_competition_page
from apps.core.spa import spa_index
from apps.core.funnel_views import FunnelEventView
from apps.core.views import client_error, health_check, realtime_events, version

api_v1 = [
    path("auth/", include("apps.accounts.urls")),
    path("", include("apps.competitions.urls")),
    path("", include("apps.fixtures.urls")),
    path("", include("apps.standings.urls")),
    path("", include("apps.social.urls")),
    path("", include("apps.media_assets.urls")),
    path("", include("apps.notifications.urls")),
    path("", include("apps.search.urls")),
    path("", include("apps.scouting.urls")),
    path("", include("apps.horses.urls")),
    path("", include("apps.results.urls")),
    path("", include("apps.games.urls")),
    path("", include("apps.fantasy.urls")),
    path("", include("apps.marketing.urls")),
    path("", include("apps.releases.urls")),
    path("", include("apps.core.legal_urls")),
    path("", include("apps.ai_camera.urls")),
    path("", include("apps.billing.urls")),
    path("", include("apps.kids.urls")),
    path("", include("apps.cleanup.urls")),
    path("", include("apps.leagues.urls")),
    path("", include("apps.workplace.urls")),
]

urlpatterns = [
    path("admin/", admin.site.urls),
    path("healthz", health_check, name="health"),
    path("api/v1/version", version, name="version"),
    path("api/v1/realtime/events", realtime_events, name="realtime-events"),
    path("api/v1/client-errors", client_error, name="client-errors"),
    path("api/v1/funnel", FunnelEventView.as_view(), name="funnel"),
    path("api/v1/", include(api_v1)),
    # Called by the BullMQ workers only; protected by INTERNAL_API_TOKEN and
    # excluded from the public schema.
    path("internal/", include("apps.core.urls")),
    # OpenAPI schema + Swagger UI
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path(
        "api/docs/",
        SpectacularSwaggerView.as_view(url_name="schema"),
        name="swagger-ui",
    ),
    path("api/redoc/", SpectacularRedocView.as_view(url_name="schema"), name="redoc"),
    # Public table and fixtures paint from this HTML. The app stays on /tabs/.
    re_path(
        r"^competitions/(?P<competition_id>[0-9a-fA-F-]{36})(?:/(?P<section>table|standings|fixtures))?/?$",
        public_competition_page,
        name="public-competition",
    ),
    path("", spa_index, name="spa"),
]

if settings.DEBUG:
    urlpatterns += static(settings.STATIC_URL, document_root=settings.STATIC_ROOT)

# django.conf.urls.static.static() is a no-op when DEBUG is False, so local
# media on Coolify must register the serve view explicitly.
if getattr(settings, "LOCAL_MEDIA_UPLOADS", False):
    urlpatterns += [
        re_path(
            r"^media/(?P<path>.*)$",
            serve_media,
            {"document_root": settings.MEDIA_ROOT},
        ),
    ]
elif settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)

handler404 = "apps.core.spa.not_found"
