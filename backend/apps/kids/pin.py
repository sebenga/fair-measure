"""Child PIN hashing and short-lived child-mode sessions."""

from __future__ import annotations

from django.contrib.auth.hashers import check_password, make_password
from django.core import signing

CHILD_SESSION_MAX_AGE = 60 * 60 * 4  # 4 hours
_SALT = "fair-measure.kids.child-session.v1"


def hash_pin(pin: str) -> str:
    return make_password(str(pin).strip())


def verify_pin(pin: str, pin_hash: str) -> bool:
    if not pin_hash:
        return False
    return check_password(str(pin).strip(), pin_hash)


def issue_child_token(*, competition_id, child_id) -> str:
    return signing.dumps(
        {"c": str(competition_id), "k": str(child_id)},
        salt=_SALT,
    )


def read_child_token(token: str) -> dict | None:
    try:
        data = signing.loads(token, salt=_SALT, max_age=CHILD_SESSION_MAX_AGE)
    except signing.BadSignature:
        return None
    if not isinstance(data, dict) or "c" not in data or "k" not in data:
        return None
    return data
