"""Local development settings."""

from .base import *  # noqa: F403
from .base import REST_FRAMEWORK, STORAGE_ACCESS_KEY_ID, env_bool

DEBUG = env_bool("DJANGO_DEBUG", True)
ALLOWED_HOSTS = ["*"]

# Let the API be browsed from a browser session during development.
REST_FRAMEWORK = {
    **REST_FRAMEWORK,
    "DEFAULT_RENDERER_CLASSES": (
        "rest_framework.renderers.JSONRenderer",
        "rest_framework.renderers.BrowsableAPIRenderer",
    ),
    # Local Angular reloads spam /auth/refresh; production rates stay in base.py.
    "DEFAULT_THROTTLE_RATES": {
        **REST_FRAMEWORK.get("DEFAULT_THROTTLE_RATES", {}),
        "auth": "120/min",
        "anon": "300/min",
        "user": "6000/hour",
    },
}

CORS_ALLOW_ALL_ORIGINS = True

# Without object-storage credentials, keep photo and video uploads on local disk.
LOCAL_MEDIA_UPLOADS = env_bool("LOCAL_MEDIA_UPLOADS", not STORAGE_ACCESS_KEY_ID)

EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"

# Payments stay off locally unless configured, so Private and landing toggles work
# directly. BILLING_STUB=1 shows a test payment popup; PAYSTACK_SECRET_KEY uses
# real Paystack test mode.
BILLING_STUB = env_bool("BILLING_STUB", False)

# Local AI camera panel uses the stub vision provider (no GPU / no video).
AI_CAMERA_ENABLED = env_bool("AI_CAMERA_ENABLED", True)
AI_VISION_PROVIDER = env("AI_VISION_PROVIDER", "stub")

STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
}
