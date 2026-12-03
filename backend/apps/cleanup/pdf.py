"""PDF exports: the impact report and participant certificates.

Both are drawn from the same payloads the screens use, so a printed report
never disagrees with what the organisers saw.
"""

from __future__ import annotations

import io
from datetime import date
from xml.sax.saxutils import escape

from reportlab.graphics.shapes import Circle, Drawing, Rect, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

INK = colors.HexColor("#1c2b22")
MUTED = colors.HexColor("#5f6f65")
GREEN = colors.HexColor("#2f6b3f")
LEAF = colors.HexColor("#e7f2e4")
EARTH = colors.HexColor("#8a5a2b")
SAND = colors.HexColor("#f6efe3")

_base = getSampleStyleSheet()
STYLES = {
    "title": ParagraphStyle("title", parent=_base["Title"], fontSize=20, leading=24, textColor=INK, alignment=0),
    "subtitle": ParagraphStyle("subtitle", parent=_base["Normal"], fontSize=10.5, leading=14, textColor=MUTED),
    "heading": ParagraphStyle("heading", parent=_base["Heading3"], fontSize=12, textColor=GREEN, spaceBefore=12, spaceAfter=5),
    "body": ParagraphStyle("body", parent=_base["Normal"], fontSize=9.5, leading=13, textColor=INK),
    "cell": ParagraphStyle("cell", parent=_base["Normal"], fontSize=8.5, leading=11, textColor=INK),
    "head": ParagraphStyle("head", parent=_base["Normal"], fontSize=8.5, leading=11, textColor=colors.white),
    "note": ParagraphStyle("note", parent=_base["Normal"], fontSize=8, leading=10, textColor=MUTED),
    "big": ParagraphStyle("big", parent=_base["Normal"], fontSize=18, leading=22, textColor=GREEN, alignment=1),
    "small": ParagraphStyle("small", parent=_base["Normal"], fontSize=8, leading=10, textColor=MUTED, alignment=1),
}
WIDTH = A4[0] - 30 * mm


def _p(text, style: str = "body") -> Paragraph:
    return Paragraph(escape(str(text if text not in (None, "") else "-")), STYLES[style])


def _number(value) -> str:
    number = float(value or 0)
    return f"{number:,.0f}" if number == int(number) else f"{number:,.1f}"


def _table(head: list[str], rows: list[list], widths: list[float]) -> Table:
    data = [[_p(cell, "head") for cell in head]]
    data += [[_p(cell, "cell") for cell in row] for row in rows]
    table = Table(data, colWidths=widths, repeatRows=1)
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), GREEN),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, LEAF]),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LINEBELOW", (0, 0), (-1, -1), 0.25, colors.HexColor("#cfdccc")),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    return table


def _headline(totals: dict) -> Table:
    cells = [
        (_number(totals["participants"]), "people took part"),
        (f"{_number(totals['recycled_kg'])} kg", "recycled"),
        (_number(totals["sites"]), "sites cleaned"),
        (_number(totals["hours"]), "volunteer hours"),
    ]
    table = Table(
        [[_p(value, "big") for value, _ in cells], [_p(label, "small") for _, label in cells]],
        colWidths=[WIDTH / 4] * 4,
    )
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), SAND),
                ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#e2d5bd")),
                ("TOPPADDING", (0, 0), (-1, 0), 10),
                ("BOTTOMPADDING", (0, 1), (-1, 1), 10),
            ]
        )
    )
    return table


def _site_map(sites: list[dict]) -> Drawing | None:
    """A simple plot of the sites by GPS position, numbered to match the table."""

    pinned = [site for site in sites if site["latitude"] is not None and site["longitude"] is not None]
    if not pinned:
        return None
    height = 62 * mm
    drawing = Drawing(WIDTH, height)
    drawing.add(Rect(0, 0, WIDTH, height, fillColor=LEAF, strokeColor=colors.HexColor("#cfdccc")))
    lats = [site["latitude"] for site in pinned]
    lngs = [site["longitude"] for site in pinned]
    span_lat = (max(lats) - min(lats)) or 0.01
    span_lng = (max(lngs) - min(lngs)) or 0.01
    pad = 9 * mm
    for site in pinned:
        x = pad + (site["longitude"] - min(lngs)) / span_lng * (WIDTH - 2 * pad)
        y = pad + (site["latitude"] - min(lats)) / span_lat * (height - 2 * pad)
        drawing.add(
            Circle(x, y, 3.2 * mm, fillColor=GREEN if site["cleaned"] else EARTH, strokeColor=colors.white)
        )
        drawing.add(
            String(x, y - 1.2 * mm, str(sites.index(site) + 1), fontSize=7, fillColor=colors.white, textAnchor="middle")
        )
    return drawing


def render_report(report: dict) -> bytes:
    challenge = report["challenge"]
    totals = report["totals"]
    story: list = [
        _p("Clean & Proud Challenge: results and impact report", "subtitle"),
        Paragraph(escape(challenge["name"]), STYLES["title"]),
    ]
    where = " | ".join(
        part
        for part in (
            challenge["area"],
            " to ".join(day for day in (challenge["starts_on"], challenge["ends_on"]) if day),
            "Final results" if challenge["results_final"] else f"Provisional: {challenge['phase_label']}",
        )
        if part
    )
    story += [_p(where, "subtitle"), Spacer(1, 8), _headline(totals)]
    story.append(
        _p(
            f"{totals['teams']} teams ran {totals['events']} verified clean-ups. Every figure "
            "comes from records an organiser checked: group photos, weigh-ins and GPS-pinned "
            "before and after photos.",
            "note",
        )
    )

    story.append(_p("Recycled by material", "heading"))
    story.append(
        _table(
            ["Material", "Kilograms"],
            [[item["label"], _number(item["kg"])] for item in totals["materials"]]
            + [["Total", _number(totals["recycled_kg"])]],
            [WIDTH * 0.7, WIDTH * 0.3],
        )
    )

    if report["teams"]:
        story.append(_p("Teams", "heading"))
        story.append(
            _table(
                ["#", "Team", "Score", "People", "Kg", "Sites", "Hours"],
                [
                    [
                        team["rank"],
                        team["name"],
                        _number(team["total"]),
                        _number(team["participants"]),
                        _number(team["recycled_kg"]),
                        _number(team["sites"]),
                        _number(team["hours"]),
                    ]
                    for team in report["teams"]
                ],
                [WIDTH * w for w in (0.07, 0.38, 0.11, 0.11, 0.11, 0.11, 0.11)],
            )
        )

    winners = [award for award in report["awards"] if award["winner_name"]]
    if winners:
        story.append(_p("Trophies", "heading"))
        story.append(
            _table(
                ["Trophy", "Winner", "For"],
                [[award["name"], award["winner_name"], award["description"]] for award in winners],
                [WIDTH * 0.3, WIDTH * 0.3, WIDTH * 0.4],
            )
        )

    if report["sites"]:
        story.append(_p("Sites", "heading"))
        drawing = _site_map(report["sites"])
        if drawing is not None:
            story += [drawing, _p("Green pins have matching before and after photos.", "note"), Spacer(1, 4)]
        story.append(
            _table(
                ["#", "Site", "Team", "Before and after"],
                [
                    [index, site["name"], site["team_name"], "Matched" if site["cleaned"] else "Not yet"]
                    for index, site in enumerate(report["sites"], start=1)
                ],
                [WIDTH * w for w in (0.07, 0.43, 0.3, 0.2)],
            )
        )

    if report["partners"]:
        story.append(_p("Schools and partners", "heading"))
        story.append(
            _table(
                ["Team", "Type", "School", "Community partner"],
                [
                    [item["team_name"], item["team_type"], item["school_name"], item["community_partner"]]
                    for item in report["partners"]
                ],
                [WIDTH * w for w in (0.3, 0.18, 0.26, 0.26)],
            )
        )

    if report["projects"]:
        story.append(_p("Lasting projects", "heading"))
        story.append(
            _table(
                ["Project", "Team"],
                [[item["caption"], item["team_name"]] for item in report["projects"]],
                [WIDTH * 0.7, WIDTH * 0.3],
            )
        )

    extras = []
    if challenge["highlight_video_url"]:
        extras.append(f"Highlight video: {challenge['highlight_video_url']}")
    if report["sponsors"]:
        extras.append("With thanks to: " + ", ".join(item["name"] for item in report["sponsors"]))
    if extras:
        story.append(_p("Thanks", "heading"))
        story += [_p(line) for line in extras]
    story += [Spacer(1, 10), _p(f"Generated by Fair Measure on {report['generated_at'][:10]}.", "note")]

    buffer = io.BytesIO()
    SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=15 * mm,
        rightMargin=15 * mm,
        topMargin=15 * mm,
        bottomMargin=15 * mm,
        title=f"{challenge['name']}: impact report",
    ).build(story)
    return buffer.getvalue()


def render_certificates(data: dict) -> bytes:
    """One landscape A4 page per person."""

    buffer = io.BytesIO()
    width, height = landscape(A4)
    page = canvas.Canvas(buffer, pagesize=(width, height))
    page.setTitle(f"{data['competition']}: certificates for {data['team']}")
    issued = data.get("ends_on") or date.today().isoformat()
    people = data["people"] or [{"name": "", "events": 0, "hours": 0}]
    for person in people:
        page.setFillColor(SAND)
        page.rect(0, 0, width, height, stroke=0, fill=1)
        page.setStrokeColor(GREEN)
        page.setLineWidth(3)
        page.rect(12 * mm, 12 * mm, width - 24 * mm, height - 24 * mm)
        page.setStrokeColor(EARTH)
        page.setLineWidth(0.8)
        page.rect(15 * mm, 15 * mm, width - 30 * mm, height - 30 * mm)

        centre = width / 2
        page.setFillColor(GREEN)
        page.setFont("Helvetica-Bold", 15)
        page.drawCentredString(centre, height - 42 * mm, "CLEAN & PROUD CHALLENGE")
        page.setFillColor(INK)
        page.setFont("Helvetica-Bold", 30)
        page.drawCentredString(centre, height - 62 * mm, "Certificate of Participation")
        page.setFillColor(MUTED)
        page.setFont("Helvetica", 13)
        page.drawCentredString(centre, height - 80 * mm, "This certificate is proudly presented to")
        page.setFillColor(INK)
        page.setFont("Helvetica-Bold", 28)
        page.drawCentredString(centre, height - 100 * mm, person["name"] or "________________________")
        page.setStrokeColor(EARTH)
        page.line(centre - 70 * mm, height - 104 * mm, centre + 70 * mm, height - 104 * mm)

        page.setFillColor(INK)
        page.setFont("Helvetica", 13)
        page.drawCentredString(
            centre, height - 118 * mm, f"for helping to clean {data['area'] or 'our community'} with {data['team']}"
        )
        page.drawCentredString(centre, height - 127 * mm, f"in {data['competition']}")
        if person["events"]:
            plural = "s" if person["events"] != 1 else ""
            page.setFillColor(GREEN)
            page.setFont("Helvetica-Bold", 12)
            page.drawCentredString(
                centre,
                height - 141 * mm,
                f"{person['events']} clean-up{plural}  |  {_number(person['hours'])} volunteer hours",
            )
        page.setFillColor(MUTED)
        page.setFont("Helvetica", 10)
        page.drawString(30 * mm, 30 * mm, f"Date: {issued}")
        page.line(width - 100 * mm, 34 * mm, width - 30 * mm, 34 * mm)
        page.drawString(width - 100 * mm, 28 * mm, "Organiser")
        page.showPage()
    page.save()
    return buffer.getvalue()
