"""Keep witness tokens inside the witness API."""

from __future__ import annotations

from django.http import JsonResponse

TOKEN_PREFIX = "fmw_"
WITNESS_API = "/api/v1/witness/"


def witness_token(request) -> str:
    header = (request.headers.get("X-Witness-Token") or "").strip()
    if header:
        return header
    scheme, _, value = (request.headers.get("Authorization") or "").strip().partition(" ")
    value = value.strip()
    if scheme.lower() == "witness" or value.startswith(TOKEN_PREFIX):
        return value or TOKEN_PREFIX
    return ""


class WitnessScopeMiddleware:
    """A witness token is refused everywhere except the witness endpoints."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        path = request.path
        if path.startswith("/api/") and not path.startswith(WITNESS_API) and witness_token(request):
            return JsonResponse(
                {"error": {"code": "permission_denied",
                           "message": "Witness access only covers the school witness pages.",
                           "detail": None}},
                status=403,
            )
        return self.get_response(request)
