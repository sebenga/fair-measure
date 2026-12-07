"""Server-rendered public league pages.

A shared table or fixture list has to paint before the app bundle arrives.
These documents carry their own styles and no scripts, and they are safe for
an edge cache because they only exist for leagues a logged-out visitor can see.
"""

from __future__ import annotations

from decimal import Decimal
from html import escape

from django.http import HttpRequest, HttpResponse
from django.utils import timezone

from apps.competitions.models import Competition
from apps.competitions.views import released_competitions
from apps.fixtures.models import Fixture

# Browsers may reuse a page for a minute. The edge may keep it for five, and
# serve the previous copy while it fetches a fresh one.
PUBLIC_PAGE_CACHE = "public, max-age=60, s-maxage=300, stale-while-revalidate=600"

_SPORT_LABELS = {
    "soccer": "Football",
    "soccer_5": "5-a-side",
    "rugby_union": "Rugby union",
    "rugby_sevens": "Rugby sevens",
}
_FIXTURE_CAP = 200


def public_competition_page(
    request: HttpRequest, competition_id, section: str | None = None
) -> HttpResponse:
    if request.method != "GET":
        return HttpResponse(status=405)
    shown = "fixtures" if section == "fixtures" else "table"
    competition = (
        Competition.objects.alive()
        .filter(released_competitions(), pk=competition_id)
        .first()
    )
    if competition is None:
        response = HttpResponse("Not found", status=404, content_type="text/plain; charset=utf-8")
        response["Cache-Control"] = "no-store"
        return response
    html = _render(competition, shown)
    response = HttpResponse(html, content_type="text/html; charset=utf-8")
    response["Cache-Control"] = PUBLIC_PAGE_CACHE
    response["X-Content-Type-Options"] = "nosniff"
    return response


def _render(competition: Competition, section: str) -> str:
    name = escape(competition.name)
    sport = _sport_label(competition)
    status = _status_label(competition.status)
    meta = " · ".join(part for part in (sport, status) if part)
    description = _blurb(competition)
    base = f"/competitions/{competition.id}"
    table_href = f"{base}/table"
    fixtures_href = f"{base}/fixtures"
    app_href = f"/tabs/competitions/{competition.id}/{section}"
    title = f"{name} · {('Fixtures' if section == 'fixtures' else 'Table')} · Fair Measure"
    body = _fixtures(competition) if section == "fixtures" else _table(competition)
    table_current = ' aria-current="page"' if section == "table" else ""
    fixtures_current = ' aria-current="page"' if section == "fixtures" else ""
    summary = escape(description or f"{competition.name} on Fair Measure.")
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{summary}">
<link rel="canonical" href="{table_href if section == 'table' else fixtures_href}">
<style>
:root {{ color-scheme: light; }}
* {{ box-sizing: border-box; }}
body {{
  margin: 0;
  font: 16px/1.4 system-ui, sans-serif;
  color: #10231c;
  background: #f7f6f2;
}}
header, main, footer {{ padding: 16px 12px; }}
header {{ background: #12382c; color: #f7f6f2; }}
a {{ color: inherit; }}
.brand {{ font-weight: 750; text-decoration: none; }}
h1 {{ margin: 8px 0 0; font-size: 1.55rem; line-height: 1.2; font-weight: 720; }}
.meta, .blurb {{ margin: 6px 0 0; }}
.meta {{ opacity: 0.85; }}
nav {{
  display: flex;
  gap: 8px;
  padding: 12px 12px 0;
}}
nav a {{
  flex: 1;
  text-align: center;
  text-decoration: none;
  font-weight: 700;
  padding: 10px 12px;
  border-radius: 999px;
  background: #fff;
  border: 1px solid #e4e0d6;
}}
nav a[aria-current="page"] {{ background: #12382c; color: #f7f6f2; border-color: #12382c; }}
.wrap {{ background: #fff; border-radius: 16px; border: 1px solid #e4e0d6; }}
table {{ width: 100%; border-collapse: collapse; }}
th, td {{
  padding: 8px 3px;
  text-align: right;
  white-space: nowrap;
  font-size: 0.78rem;
  font-variant-numeric: tabular-nums;
}}
th:first-child, td:first-child, th.team, td.team {{ text-align: left; }}
td.team, th.team {{ white-space: normal; }}
th {{ font-size: 0.75rem; letter-spacing: 0.04em; color: #5c675f; }}
tbody tr:nth-child(even) {{ background: #f7f6f2; }}
.pos {{ width: 2.5rem; color: #5c675f; }}
.round {{ margin: 18px 0 8px; font-size: 0.8rem; letter-spacing: 0.04em; text-transform: uppercase; color: #5c675f; }}
.match {{
  padding: 12px;
  background: #fff;
  border: 1px solid #e4e0d6;
  border-radius: 14px;
  margin-top: 8px;
}}
.sides {{
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  gap: 8px;
  align-items: center;
}}
.match .away {{ text-align: right; }}
.score {{ font-weight: 750; font-variant-numeric: tabular-nums; }}
.when {{ margin: 6px 0 0; text-align: center; color: #5c675f; font-size: 0.8rem; }}
.empty {{ margin: 0; color: #5c675f; }}
footer {{ color: #5c675f; }}
footer a {{ font-weight: 700; }}
</style>
</head>
<body>
<header>
  <a class="brand" href="/">Fair Measure</a>
  <h1>{name}</h1>
  {f'<p class="meta">{escape(meta)}</p>' if meta else ''}
  {f'<p class="blurb">{escape(description)}</p>' if description else ''}
</header>
<nav>
  <a href="{table_href}"{table_current}>Table</a>
  <a href="{fixtures_href}"{fixtures_current}>Fixtures</a>
</nav>
<main>
{body}
</main>
<footer>
  <a href="{escape(app_href)}">Open in the app</a>
</footer>
</body>
</html>
"""


def _table(competition: Competition) -> str:
    from apps.fixtures.counted import current_stage
    from apps.standings.models import StandingRow
    from apps.standings.services import refresh_standings

    stage = current_stage(competition)
    rows = list(
        StandingRow.objects.filter(competition=competition, stage=stage)
        .select_related("participant")
        .order_by("position")
    )
    if not rows:
        refresh_standings(competition, stage)
        rows = list(
            StandingRow.objects.filter(competition=competition, stage=stage)
            .select_related("participant")
            .order_by("position")
        )
    if not rows:
        return '<p class="empty">No table yet.</p>'
    body = []
    for row in rows[:_FIXTURE_CAP]:
        team = escape(row.participant.name)
        body.append(
            "<tr>"
            f'<td class="pos">{row.position}</td>'
            f'<td class="team">{team}</td>'
            f"<td>{row.played}</td>"
            f"<td>{row.wins}</td>"
            f"<td>{row.draws}</td>"
            f"<td>{row.losses}</td>"
            f"<td>{_num(row.score_difference)}</td>"
            f"<td>{_num(row.points)}</td>"
            "</tr>"
        )
    return (
        '<div class="wrap"><table>'
        "<thead><tr><th class=\"pos\">#</th><th class=\"team\">Team</th>"
        "<th>P</th><th>W</th><th>D</th><th>L</th><th>GD</th><th>Pts</th></tr></thead>"
        f"<tbody>{''.join(body)}</tbody></table></div>"
    )


def _fixtures(competition: Competition) -> str:
    fixtures = list(
        Fixture.objects.filter(competition=competition)
        .exclude(status=Fixture.Status.CANCELLED)
        .prefetch_related("sides__participant")
        .order_by("round_number", "scheduled_at", "created_at")[:_FIXTURE_CAP]
    )
    if not fixtures:
        return '<p class="empty">No fixtures yet.</p>'
    chunks = []
    current_round = object()
    for fixture in fixtures:
        if fixture.round_number != current_round:
            current_round = fixture.round_number
            label = f"Round {fixture.round_number}" if fixture.round_number else "Fixtures"
            chunks.append(f'<h2 class="round">{escape(label)}</h2>')
        sides = list(fixture.sides.all())
        home = sides[0] if sides else None
        away = sides[1] if len(sides) > 1 else None
        home_name = escape(home.participant.name) if home else "TBC"
        away_name = escape(away.participant.name) if away else "TBC"
        when = _when(fixture)
        if fixture.status in {Fixture.Status.SCHEDULED, Fixture.Status.POSTPONED}:
            score = escape(_status_label(fixture.status) or "To play")
        else:
            home_score = _num(home.score) if home else "0"
            away_score = _num(away.score) if away else "0"
            score = f"{home_score}\u2013{away_score}"
        when_html = f'<p class="when">{escape(when)}</p>' if when else ""
        chunks.append(
            '<article class="match"><div class="sides">'
            f"<span>{home_name}</span>"
            f'<span class="score">{score}</span>'
            f'<span class="away">{away_name}</span>'
            f"</div>{when_html}</article>"
        )
    return "".join(chunks)


def _sport_label(competition: Competition) -> str:
    raw = (competition.sport or "").strip()
    if not raw:
        settings = competition.settings_json if isinstance(competition.settings_json, dict) else {}
        raw = str(settings.get("preset") or "").strip()
    if not raw:
        return ""
    return _SPORT_LABELS.get(raw, raw.replace("_", " ").capitalize())


def _status_label(status: str) -> str:
    return {
        "draft": "Draft",
        "active": "In progress",
        "completed": "Finished",
        "archived": "Archived",
        "scheduled": "To play",
        "live": "Live",
        "confirmed": "Played",
        "disputed": "Disputed",
        "postponed": "Postponed",
        "forfeit": "Forfeit",
    }.get(status, "")


def _blurb(competition: Competition) -> str:
    text = " ".join((competition.description or "").split())
    if len(text) <= 180:
        return text
    return text[:177].rstrip() + "…"


def _when(fixture: Fixture) -> str:
    if fixture.scheduled_at is None:
        return ""
    local = timezone.localtime(fixture.scheduled_at)
    return f"{local.day} {local.strftime('%b')}, {local.strftime('%H:%M')}"


def _num(value) -> str:
    try:
        number = Decimal(str(value))
    except Exception:
        return "0"
    whole = number.to_integral()
    if number == whole:
        return str(int(whole))
    return format(number.normalize(), "f")
