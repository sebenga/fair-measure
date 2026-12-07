"""Match status groups shared by sync, the API and the demo seed.

Short codes follow API-Football (`fixture.status.short`).
"""

from __future__ import annotations

UPCOMING = frozenset({"NS", "TBD"})
IN_PLAY = frozenset({"1H", "HT", "2H", "ET", "BT", "P", "LIVE", "INT", "SUSP"})
FINISHED = frozenset({"FT", "AET", "PEN", "AWD", "WO"})
CANCELLED = frozenset({"PST", "CANC", "ABD"})

# A match can still change while it is in one of these, so the live command
# keeps watching it.
ACTIVE = UPCOMING | IN_PLAY
