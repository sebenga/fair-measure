"""Base Django settings shared by every environment."""

from __future__ import annotations

import os
from datetime import timedelta
from pathlib import Path

import dj_database_url
from corsheaders.defaults import default_headers

BASE_DIR = Path(__file__).resolve().parents[2]
PROJECT_ROOT = BASE_DIR.parent


def env(key: str, default: str = "") -> str:
    return os.environ.get(key, default)


def env_bool(key: str, default: bool = False) -> bool:
    raw = os.environ.get(key)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def env_int(key: str, default: int) -> int:
    try:
        return int(os.environ[key])
    except (KeyError, ValueError):
        return default


def env_list(key: str, default: str = "") -> list[str]:
    raw = os.environ.get(key, default)
    return [item.strip() for item in raw.split(",") if item.strip()]


# --- Core -------------------------------------------------------------------

SECRET_KEY = env("DJANGO_SECRET_KEY", "insecure-dev-key-change-me")
DEBUG = env_bool("DJANGO_DEBUG", False)
ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1")

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # Third party
    "rest_framework",
    "rest_framework_simplejwt",
    "corsheaders",
    "django_filters",
    "drf_spectacular",
    # Local
    "apps.core",
    "apps.accounts",
    "apps.competitions",
    "apps.fixtures",
    "apps.standings",
    "apps.social",
    "apps.media_assets",
    "apps.notifications",
    "apps.search",
    "apps.scouting",
    "apps.horses",
    "apps.results",
    "apps.games",
    "apps.fantasy",
    "apps.marketing",
    "apps.releases",
    "apps.ai_camera",
    "apps.billing",
    "apps.kids",
    "apps.cleanup",
    "apps.leagues",
    "apps.workplace",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.middleware.gzip.GZipMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "apps.core.security.SecurityHeadersMiddleware",
    "apps.core.spa.SpaFallbackMiddleware",
    "apps.kids.witness_auth.WitnessScopeMiddleware",
    "apps.core.jobs.PeriodicJobsMiddleware",
    "apps.releases.middleware.FeatureReleaseMiddleware",
]

# Accounts that can release sports and features, besides Django staff users.
PLATFORM_ADMIN_EMAILS = env_list("PLATFORM_ADMIN_EMAILS")
# Accounts allowed to delete every competition on the platform at once.
LEAGUE_RESET_EMAILS = env_list("LEAGUE_RESET_EMAILS", "sebengamt@gmail.com")
# A sport with no release switch yet stays hidden, so new sports roll out one at a time.
RELEASES_SPORTS_LIVE_BY_DEFAULT = env_bool("RELEASES_SPORTS_LIVE_BY_DEFAULT", False)
RELEASES_CACHE_SECONDS = env_int("RELEASES_CACHE_SECONDS", 15)
# WhatsApp and SMS stay under this many sends per competition per day unless the
# organiser has saved a higher paid_message_daily_limit.
PAID_CHANNEL_DAILY_CAP = env_int("PAID_CHANNEL_DAILY_CAP", 20)
# South African WhatsApp list prices, in cents. Utility is a fixture-style
# notice; marketing is a promotional send.
WHATSAPP_UTILITY_CENTS = env_int("WHATSAPP_UTILITY_CENTS", 12)
WHATSAPP_MARKETING_CENTS = env_int("WHATSAPP_MARKETING_CENTS", 62)

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [BASE_DIR / "templates"],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

# --- Database ---------------------------------------------------------------
# PostgreSQL is the target database. When DATABASE_URL is unset we fall back to
# SQLite so the project can be cloned and migrated without any services running.

DATABASE_URL = env("DATABASE_URL")
if DATABASE_URL:
    DATABASES = {
        "default": dj_database_url.parse(
            DATABASE_URL,
            conn_max_age=600,
            ssl_require=bool(env("RENDER")),
        )
    }
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": BASE_DIR / "db.sqlite3",
        }
    }
SQLITE_LIKE_POSTGRES = "config.db.sqlite_pglike"
if DATABASES["default"]["ENGINE"] == "django.db.backends.sqlite3":
    DATABASES["default"]["ENGINE"] = SQLITE_LIKE_POSTGRES
    # SQLite lets one writer in at a time; with jobs running inline, a request can wait
    # behind a long recompute. Wait for the turn instead of failing after five seconds.
    DATABASES["default"].setdefault("OPTIONS", {})["timeout"] = 30

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
AUTH_USER_MODEL = "accounts.User"

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

# --- Cache (Redis) ----------------------------------------------------------

REDIS_URL = env("REDIS_URL", "redis://localhost:6379/0")

CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.redis.RedisCache",
        "LOCATION": REDIS_URL,
    }
}

# --- i18n / static ----------------------------------------------------------

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
SPA_DIR = Path(env("SPA_DIR", str(PROJECT_ROOT / "frontend" / "www" / "browser")))
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"},
}

# --- REST framework ---------------------------------------------------------

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ),
    "DEFAULT_PERMISSION_CLASSES": ("rest_framework.permissions.IsAuthenticated",),
    "DEFAULT_FILTER_BACKENDS": (
        "django_filters.rest_framework.DjangoFilterBackend",
        "rest_framework.filters.SearchFilter",
        "rest_framework.filters.OrderingFilter",
    ),
    "DEFAULT_PAGINATION_CLASS": "apps.core.pagination.DefaultPagination",
    "PAGE_SIZE": 25,
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "DEFAULT_THROTTLE_RATES": {
        "anon": "60/min",
        "user": "1000/hour",
        "auth": "5/min",
        "try_demo": "3/hour",
        "client_errors": "30/min",
        "funnel": "60/min",
    },
    "EXCEPTION_HANDLER": "apps.core.exceptions.api_exception_handler",
}

SPECTACULAR_SETTINGS = {
    "TITLE": "Fair Measure API",
    "DESCRIPTION": (
        "Build any competition you can describe: custom scoring categories, custom "
        "rules, dynamic fixtures, a points policy that drives the league table, and "
        "a social feed with photos and video."
    ),
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "COMPONENT_SPLIT_REQUEST": True,
    "SCHEMA_PATH_PREFIX": "/api/v1",
    "SORT_OPERATIONS": False,
    # Several models each have a `status` or `kind` field with different
    # choices; naming them explicitly keeps the generated client readable.
    "ENUM_NAME_OVERRIDES": {
        "CompetitionStatusEnum": "apps.competitions.models.COMPETITION_STATUS_CHOICES",
        "CompetitionFormatEnum": "apps.competitions.models.COMPETITION_FORMAT_CHOICES",
        "StageKindEnum": "apps.competitions.models.STAGE_KIND_CHOICES",
        "FixtureStatusEnum": "apps.fixtures.models.FIXTURE_STATUS_CHOICES",
        "FixtureOutcomeEnum": "apps.fixtures.models.FIXTURE_OUTCOME_CHOICES",
        "MediaStatusEnum": "apps.media_assets.models.MEDIA_STATUS_CHOICES",
        "MediaKindEnum": "apps.media_assets.models.MEDIA_KIND_CHOICES",
        "ReactionKindEnum": "apps.social.models.REACTION_KIND_CHOICES",
        "FantasySlotEnum": "apps.fantasy.models.FANTASY_SLOT_CHOICES",
    },
}

# --- JWT --------------------------------------------------------------------
# The realtime Node service verifies these tokens with the same key and
# algorithm, so keep JWT_SIGNING_KEY in sync across both services.

JWT_SIGNING_KEY = env("JWT_SIGNING_KEY") or SECRET_KEY

SIMPLE_JWT = {
    "ALGORITHM": "HS256",
    "SIGNING_KEY": JWT_SIGNING_KEY,
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=env_int("JWT_ACCESS_LIFETIME_MINUTES", 60)),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=env_int("JWT_REFRESH_LIFETIME_DAYS", 14)),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": False,
    "UPDATE_LAST_LOGIN": True,
    "USER_ID_FIELD": "id",
    "USER_ID_CLAIM": "user_id",
    "AUTH_HEADER_TYPES": ("Bearer",),
}

GOOGLE_OAUTH_CLIENT_ID = env("GOOGLE_OAUTH_CLIENT_ID")
GOOGLE_OAUTH_CLIENT_SECRET = env("GOOGLE_OAUTH_CLIENT_SECRET")

# --- CORS -------------------------------------------------------------------

CORS_ALLOWED_ORIGINS = env_list(
    "CORS_ALLOWED_ORIGINS", "http://localhost:8100,http://localhost:4200"
)
CORS_ALLOW_CREDENTIALS = True
# The Kids child view sends its PIN session in this header; without it a browser on
# another origin (the dev server, a native shell) is refused at the preflight.
CORS_ALLOW_HEADERS = (*default_headers, "x-child-token", "x-child-device", "x-witness-token")
CSRF_TRUSTED_ORIGINS = CORS_ALLOWED_ORIGINS

# --- Object storage ---------------------------------------------------------
# Canonical names used by media uploads: STORAGE_ACCESS_KEY_ID,
# STORAGE_SECRET_ACCESS_KEY, STORAGE_ENDPOINT_URL.
# Older AI-camera / blueprint names (STORAGE_KEY, STORAGE_SECRET,
# STORAGE_ENDPOINT) are accepted as fallbacks so Coolify/Render env that
# was filled under those keys still works.

STORAGE_PROVIDER = env("STORAGE_PROVIDER", "r2")  # r2 | s3
STORAGE_BUCKET = env("STORAGE_BUCKET", "fair-measure-media")
STORAGE_REGION = env("STORAGE_REGION", "auto")
STORAGE_ACCESS_KEY_ID = env("STORAGE_ACCESS_KEY_ID") or env("STORAGE_KEY")
STORAGE_SECRET_ACCESS_KEY = env("STORAGE_SECRET_ACCESS_KEY") or env("STORAGE_SECRET")
STORAGE_ENDPOINT_URL = env("STORAGE_ENDPOINT_URL") or env("STORAGE_ENDPOINT")
STORAGE_PUBLIC_BASE_URL = env("STORAGE_PUBLIC_BASE_URL")
STORAGE_UPLOAD_URL_TTL_SECONDS = env_int("STORAGE_UPLOAD_URL_TTL_SECONDS", 900)
MAX_UPLOAD_BYTES = env_int("MAX_UPLOAD_BYTES", 512 * 1024 * 1024)

# Stand-in for R2/S3: the browser PUTs bytes to this API and Django serves them
# from MEDIA_ROOT. Fine for local/dev, and for a single Coolify host with a
# persistent volume. Prefer Cloudflare R2 / S3 when you scale out.
LOCAL_MEDIA_UPLOADS = env_bool("LOCAL_MEDIA_UPLOADS", False)
MEDIA_URL = "/media/"
MEDIA_ROOT = Path(env("MEDIA_ROOT", str(BASE_DIR / "mediafiles")))
PUBLIC_API_ORIGIN = env("PUBLIC_API_ORIGIN", "http://localhost:8000")
# Where the app is served; QR codes on player profiles open the rate screen here.
PUBLIC_APP_ORIGIN = env("PUBLIC_APP_ORIGIN", "http://localhost:8100")
# Shared staff inbox: Contact Us, partnership enquiries, and Pilot tab suggestions.
MARKETING_INBOX_EMAIL = env("MARKETING_INBOX_EMAIL", "sebengamt@gmail.com")
# Kept for older deploys; sending prefers MARKETING_INBOX_EMAIL, then this, then the default.
PILOT_FEEDBACK_EMAIL = env("PILOT_FEEDBACK_EMAIL", MARKETING_INBOX_EMAIL or "sebengamt@gmail.com")

# --- Billing (Paystack visibility upgrades) ---------------------------------
# Empty secret keeps toggles free (local/dev). Set test keys to require payment.
PAYSTACK_SECRET_KEY = env("PAYSTACK_SECRET_KEY")
PAYSTACK_PUBLIC_KEY = env("PAYSTACK_PUBLIC_KEY")
PAYSTACK_WEBHOOK_SECRET = env("PAYSTACK_WEBHOOK_SECRET")
# When true and no Paystack secret is set, checkouts use an in-app test popup.
BILLING_STUB = env_bool("BILLING_STUB", False)
BILLING_PRIVATE_CENTS = env_int("BILLING_PRIVATE_CENTS", 9900)  # R99.00
BILLING_LANDING_CENTS = env_int("BILLING_LANDING_CENTS", 14900)  # R149.00

# Passport and ID scans. Kept outside MEDIA_ROOT so no URL ever serves them; the
# owner downloads through an authenticated endpoint. Point this at encrypted,
# backed-up storage in production.
PRIVATE_MEDIA_ROOT = Path(env("PRIVATE_MEDIA_ROOT", str(BASE_DIR / "private_media")))
MAX_DOCUMENT_BYTES = env_int("MAX_DOCUMENT_BYTES", 10 * 1024 * 1024)

# --- Video ------------------------------------------------------------------

VIDEO_PROVIDER = env("VIDEO_PROVIDER", "cloudflare_stream")  # cloudflare_stream | mux
CLOUDFLARE_ACCOUNT_ID = env("CLOUDFLARE_ACCOUNT_ID")
CLOUDFLARE_STREAM_API_TOKEN = env("CLOUDFLARE_STREAM_API_TOKEN")
CLOUDFLARE_STREAM_WEBHOOK_SECRET = env("CLOUDFLARE_STREAM_WEBHOOK_SECRET")
MUX_TOKEN_ID = env("MUX_TOKEN_ID")
MUX_TOKEN_SECRET = env("MUX_TOKEN_SECRET")
MUX_WEBHOOK_SECRET = env("MUX_WEBHOOK_SECRET")

# --- Push notifications -----------------------------------------------------

FIREBASE_CREDENTIALS_FILE = env("FIREBASE_CREDENTIALS_FILE")
FIREBASE_CREDENTIALS_JSON = env("FIREBASE_CREDENTIALS_JSON")
FIREBASE_PROJECT_ID = env("FIREBASE_PROJECT_ID")

# --- Football leagues (API-Football) ----------------------------------------
# The key never leaves the server. 90 stays under the free plan's 100/day so
# live polling still has room. Logos are off unless you opt in: crests are
# trade marks. See docs/LEAGUES.md.

API_FOOTBALL_KEY = env("API_FOOTBALL_KEY")
API_FOOTBALL_BASE_URL = env("API_FOOTBALL_BASE_URL", "https://v3.football.api-sports.io")
API_DAILY_BUDGET = env_int("API_DAILY_BUDGET", 90)
# Free plan is 10 requests per minute. Commands wait for the next minute;
# a page view skips the call and serves the cache. Counted in the database
# so the live task and the other commands share one window.
API_PER_MINUTE_LIMIT = env_int("API_PER_MINUTE_LIMIT", 10)
LIVE_POLL_SECONDS = env_int("LIVE_POLL_SECONDS", 300)
LEAGUES_SHOW_LOGOS = env_bool("LEAGUES_SHOW_LOGOS", False)
LEAGUES_CACHE_TTL_SECONDS = env_int("LEAGUES_CACHE_TTL_SECONDS", 6 * 60 * 60)
LEAGUES_LIVE_RESERVE = env_int("LEAGUES_LIVE_RESERVE", 15)

# --- Search -----------------------------------------------------------------

SEARCH_ENABLED = env_bool("SEARCH_ENABLED", False)

# Scrabble word challenge: confirm missing words via Free Dictionary API.
SCRABBLE_ONLINE_DICTIONARY = env_bool("SCRABBLE_ONLINE_DICTIONARY", True)
MEILISEARCH_URL = env("MEILISEARCH_URL", "http://localhost:7700")
MEILISEARCH_API_KEY = env("MEILISEARCH_API_KEY")

# --- Realtime / worker bridge ----------------------------------------------
# Django never talks to Socket.io or BullMQ directly. It pushes onto Redis and
# the Node service picks the work up. See apps/core/bus.py.

REALTIME_EVENT_CHANNEL = env("REALTIME_EVENT_CHANNEL", "fm:events")
JOB_INBOX_KEY = env("JOB_INBOX_KEY", "fm:jobs:inbox")
INTERNAL_API_TOKEN = env("INTERNAL_API_TOKEN")
# Without the Node service: run queued jobs in this process, and keep recent
# events so the app can poll GET /api/v1/realtime/events instead of a socket.
JOBS_INLINE = env_bool("JOBS_INLINE", False)
JOBS_INLINE_SYNC = env_bool("JOBS_INLINE_SYNC", False)
REALTIME_POLLING = env_bool("REALTIME_POLLING", False)
REALTIME_RECENT_KEY = env("REALTIME_RECENT_KEY", "fm:events:recent")
HEALTH_KEY = env("HEALTH_KEY")

# --- AI camera / object storage --------------------------------------------
# Videos never land on Render disks. Inference runs on an external GPU host.

AI_CAMERA_ENABLED = env_bool("AI_CAMERA_ENABLED", False)
AI_VISION_PROVIDER = env("AI_VISION_PROVIDER", "stub")
AI_VISION_ENDPOINT = env("AI_VISION_ENDPOINT")
AI_API_KEY = env("AI_API_KEY")
RAW_VIDEO_RETENTION_DAYS = env_int("RAW_VIDEO_RETENTION_DAYS", 30)
# Keep the short aliases in sync for any AI-camera code that still reads them.
STORAGE_ENDPOINT = STORAGE_ENDPOINT_URL
STORAGE_KEY = STORAGE_ACCESS_KEY_ID
STORAGE_SECRET = STORAGE_SECRET_ACCESS_KEY

# Angular ships hashed JS. Styles stay 'unsafe-inline' because Ionic sets
# element styles. {{CSP_NONCE}} is replaced when we serve index.html.
CONTENT_SECURITY_POLICY = (
    "default-src 'self'; "
    "script-src 'self' 'nonce-{nonce}' https://accounts.google.com; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob: https:; "
    "font-src 'self' data:; "
    "connect-src 'self' https: wss: ws:; "
    "media-src 'self' blob: https:; "
    "frame-src https://accounts.google.com; "
    "object-src 'none'; "
    "base-uri 'self'; "
    "frame-ancestors 'none'; "
    "form-action 'self'"
)

# --- Logging ----------------------------------------------------------------

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "verbose": {"format": "[{levelname}] {asctime} {name}: {message}", "style": "{"},
        "json": {"()": "apps.core.jsonlog.JsonFormatter"},
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": env("LOG_FORMAT", "json"),
        },
    },
    "root": {"handlers": ["console"], "level": env("LOG_LEVEL", "INFO")},
    "loggers": {
        "django.db.backends": {"level": "WARNING", "propagate": True},
    },
}
