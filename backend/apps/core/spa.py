"""Serve the Angular app from the same origin as the API."""

from __future__ import annotations

import mimetypes
import re
import secrets
from pathlib import Path

from django.conf import settings
from django.http import FileResponse, HttpRequest, HttpResponse, JsonResponse

_MACHINE_PREFIXES = (
    "/api/",
    "/admin/",
    "/internal/",
    "/socket.io",
    "/static/",
    "/media/",
)
_MACHINE_EXACT = {"/api", "/healthz", "/ngsw.json"}
_ASSET_SUFFIXES = (
    ".js",
    ".css",
    ".map",
    ".json",
    ".webmanifest",
    ".svg",
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
    ".ico",
    ".woff",
    ".woff2",
    ".txt",
)


def is_machine_path(path: str) -> bool:
    if path in _MACHINE_EXACT:
        return True
    return path.startswith(_MACHINE_PREFIXES)


def is_asset_path(path: str) -> bool:
    lowered = path.lower()
    return lowered.endswith(_ASSET_SUFFIXES) or lowered.startswith("/assets/") or lowered.startswith("/svg/")


def json_not_found() -> JsonResponse:
    return JsonResponse({"error": "not_found"}, status=404)


def serve_spa_asset(path: str) -> FileResponse | None:
    """Serve a built file from SPA_DIR (manifest, JS, CSS) without falling back to index.html."""

    relative = path.lstrip("/")
    if not relative or relative == "index.html" or ".." in relative:
        return None
    root = Path(settings.SPA_DIR).resolve()
    candidate = (root / relative).resolve()
    try:
        candidate.relative_to(root)
    except ValueError:
        return None
    if not candidate.is_file():
        return None
    content_type, _ = mimetypes.guess_type(str(candidate))
    if candidate.suffix == ".webmanifest":
        content_type = "application/manifest+json"
    response = FileResponse(candidate.open("rb"), content_type=content_type or "application/octet-stream")
    cache = _asset_cache_control(candidate.name)
    if cache:
        response["Cache-Control"] = cache
    return response


def _asset_cache_control(filename: str) -> str | None:
    """Hashed build files can sit at the edge for a year. They change name on deploy."""

    if re.search(r"-[A-Za-z0-9_]{8,}\.(?:js|css|woff2?)$", filename):
        return "public, max-age=31536000, immutable"
    if filename.endswith((".js", ".css", ".woff", ".woff2", ".svg", ".png", ".webp", ".jpg", ".jpeg")):
        return "public, max-age=86400"
    return None


def not_found(request: HttpRequest, exception=None) -> HttpResponse:
    """URL-resolver 404s: JSON for APIs, a plain 404 for pages (SPA middleware may replace it)."""

    if is_machine_path(request.path) or is_asset_path(request.path):
        return json_not_found()
    return HttpResponse("Not found", status=404, content_type="text/plain")


def _index_path() -> Path:
    return Path(settings.SPA_DIR) / "index.html"


CANONICAL_SITE_URL = "https://fair-measure.com"


def _canonical_website(value: str | None) -> str:
    """The company record may still hold the retired Render address; never publish that."""

    url = (value or "").strip()
    if not url or ".onrender.com" in url:
        return CANONICAL_SITE_URL
    return url


def _organization_json_ld() -> dict:
    """Build Organization schema from the singleton company legal record."""

    from .models import CompanyLegalDetails

    solo = CompanyLegalDetails.get_solo()
    address = solo.physical_address if isinstance(solo.physical_address, dict) else {}
    payload: dict = {
        "@context": "https://schema.org",
        "@type": "Organization",
        "name": solo.legal_name or solo.product or "Fair Measure",
        "url": _canonical_website(solo.website),
    }
    if solo.trading_name:
        payload["alternateName"] = solo.trading_name
    if solo.email:
        payload["email"] = solo.email
    if solo.phone:
        payload["telephone"] = solo.phone
    if solo.registration_number:
        payload["identifier"] = solo.registration_number
    if solo.vat_number:
        payload["vatID"] = solo.vat_number
    if any(address.get(key) for key in ("street", "city", "province", "postal_code")):
        payload["address"] = {
            "@type": "PostalAddress",
            "streetAddress": ", ".join(
                part
                for part in (
                    str(address.get("street") or "").strip(),
                    str(address.get("suburb") or "").strip(),
                )
                if part
            ),
            "addressLocality": str(address.get("city") or "").strip(),
            "addressRegion": str(address.get("province") or "").strip(),
            "postalCode": str(address.get("postal_code") or "").strip(),
            "addressCountry": "ZA",
        }
    return payload


def _inject_organization_ld(html: str, nonce: str) -> str:
    import json

    try:
        payload = _organization_json_ld()
    except Exception:  # pragma: no cover - never block serving the SPA
        return html
    tag = (
        f'<script type="application/ld+json" nonce="{nonce}">'
        f"{json.dumps(payload, ensure_ascii=True)}"
        f"</script>"
    )
    if "</head>" in html:
        return html.replace("</head>", f"{tag}</head>", 1)
    return html + tag


def _index_response(index: Path) -> HttpResponse:
    html = index.read_text(encoding="utf-8")
    nonce = secrets.token_urlsafe(16)
    html = html.replace("{{CSP_NONCE}}", nonce)
    html = _inject_organization_ld(html, nonce)
    response = HttpResponse(html, content_type="text/html")
    response["Content-Security-Policy"] = getattr(
        settings, "CONTENT_SECURITY_POLICY", "default-src 'self'"
    ).format(nonce=nonce)
    # index.html names the hashed bundles; a cached copy keeps loading the old app after a deploy.
    response["Cache-Control"] = "no-cache"
    return response


def spa_index(request: HttpRequest) -> HttpResponse:
    index = _index_path()
    if not index.is_file():
        return HttpResponse("Fair Measure API is up. The web app is still building.", status=503)
    return _index_response(index)


class SpaFallbackMiddleware:
    """Client routes get index.html. APIs, sockets and missing assets stay 404."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> HttpResponse:
        response = self.get_response(request)
        if response.status_code != 404:
            return response
        if is_machine_path(request.path) or is_asset_path(request.path):
            if request.method == "GET":
                served = serve_spa_asset(request.path)
                if served is not None:
                    return served
            if response.get("Content-Type", "").startswith("text/html"):
                return json_not_found()
            return response
        if request.method != "GET":
            return response
        index = _index_path()
        if not index.is_file():
            return response
        return _index_response(index)
