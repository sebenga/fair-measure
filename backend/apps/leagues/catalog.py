"""Featured leagues and the rules for matching them to a provider response.

Provider ids are not stored here. `seed_football_leagues` asks the provider
which id belongs to each name, and refuses to pick when two results tie.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from .providers.base import LeaguePayload


@dataclass(frozen=True)
class CatalogEntry:
    key: str
    name: str
    search: str
    country: str
    country_code: str
    region: str
    kind: str
    priority: int
    alt_names: tuple[str, ...] = ()
    optional: bool = False

    @property
    def names(self) -> tuple[str, ...]:
        return (self.name, self.search, *self.alt_names)


# South African football first, then the rest of Africa, then the global game.
FEATURED: tuple[CatalogEntry, ...] = (
    CatalogEntry(
        "psl",
        "Betway Premiership",
        "Betway Premiership",
        "South Africa",
        "ZA",
        "south_africa",
        "league",
        1,
        ("Premier Soccer League", "DStv Premiership", "PSL"),
    ),
    CatalogEntry(
        "motsepe",
        "Motsepe Foundation Championship",
        "Motsepe Foundation Championship",
        "South Africa",
        "ZA",
        "south_africa",
        "league",
        2,
        ("National First Division", "First Division"),
    ),
    CatalogEntry(
        "nedbank",
        "Nedbank Cup",
        "Nedbank Cup",
        "South Africa",
        "ZA",
        "south_africa",
        "cup",
        3,
    ),
    CatalogEntry(
        "carling",
        "Carling Knockout",
        "Carling Knockout",
        "South Africa",
        "ZA",
        "south_africa",
        "cup",
        4,
        ("Carling Black Label Cup", "Telkom Knockout"),
    ),
    CatalogEntry(
        "mtn8",
        "MTN8",
        "MTN8",
        "South Africa",
        "ZA",
        "south_africa",
        "cup",
        5,
        ("MTN 8",),
    ),
    CatalogEntry(
        "diski",
        "DStv Diski Challenge",
        "Diski Challenge",
        "South Africa",
        "ZA",
        "south_africa",
        "league",
        6,
        ("DStv Diski Challenge", "Diski"),
        optional=True,
    ),
    CatalogEntry(
        "caf-cl",
        "CAF Champions League",
        "CAF Champions League",
        "World",
        "",
        "africa",
        "cup",
        20,
    ),
    CatalogEntry(
        "caf-cc",
        "CAF Confederation Cup",
        "CAF Confederation Cup",
        "World",
        "",
        "africa",
        "cup",
        21,
    ),
    CatalogEntry(
        "afcon",
        "Africa Cup of Nations",
        "Africa Cup of Nations",
        "World",
        "",
        "africa",
        "cup",
        22,
        ("AFCON",),
    ),
    CatalogEntry(
        "egypt",
        "Egyptian Premier League",
        "Premier League",
        "Egypt",
        "EG",
        "africa",
        "league",
        30,
    ),
    CatalogEntry(
        "morocco",
        "Botola Pro",
        "Botola Pro",
        "Morocco",
        "MA",
        "africa",
        "league",
        31,
        ("Botola",),
    ),
    CatalogEntry(
        "nigeria",
        "NPFL",
        "NPFL",
        "Nigeria",
        "NG",
        "africa",
        "league",
        32,
        ("Nigeria Professional Football League", "Nigeria Premier League"),
    ),
    CatalogEntry(
        "ghana",
        "Ghana Premier League",
        "Premier League",
        "Ghana",
        "GH",
        "africa",
        "league",
        33,
    ),
    CatalogEntry(
        "tanzania",
        "Ligi Kuu Bara",
        "Ligi Kuu Bara",
        "Tanzania",
        "TZ",
        "africa",
        "league",
        34,
        ("Ligi kuu",),
    ),
    CatalogEntry(
        "zambia",
        "Zambia Super League",
        "Super League",
        "Zambia",
        "ZM",
        "africa",
        "league",
        35,
    ),
    CatalogEntry(
        "epl",
        "Premier League",
        "Premier League",
        "England",
        "GB",
        "europe",
        "league",
        50,
    ),
    CatalogEntry(
        "laliga",
        "La Liga",
        "La Liga",
        "Spain",
        "ES",
        "europe",
        "league",
        51,
    ),
    CatalogEntry(
        "seriea",
        "Serie A",
        "Serie A",
        "Italy",
        "IT",
        "europe",
        "league",
        52,
    ),
    CatalogEntry(
        "bundesliga",
        "Bundesliga",
        "Bundesliga",
        "Germany",
        "DE",
        "europe",
        "league",
        53,
    ),
    CatalogEntry(
        "ligue1",
        "Ligue 1",
        "Ligue 1",
        "France",
        "FR",
        "europe",
        "league",
        54,
    ),
    CatalogEntry(
        "ucl",
        "UEFA Champions League",
        "UEFA Champions League",
        "World",
        "",
        "world",
        "cup",
        60,
    ),
    CatalogEntry(
        "worldcup",
        "FIFA World Cup",
        "World Cup",
        "World",
        "",
        "world",
        "cup",
        61,
        ("FIFA World Cup",),
    ),
)


def entry_by_key(key: str) -> CatalogEntry:
    for entry in FEATURED:
        if entry.key == key:
            return entry
    raise KeyError(key)


def provider_country(country: str) -> str:
    """API-Football spells multi-word countries with a hyphen."""

    if not country or country.strip().lower() == "world":
        return ""
    return country.strip().replace(" ", "-")


_WORD = re.compile(r"[^a-z0-9]+")


def norm(value: str) -> str:
    return _WORD.sub(" ", (value or "").lower()).strip()


def pick_league(candidates: list[LeaguePayload], entry: CatalogEntry) -> LeaguePayload | None:
    """Choose one provider league, or none when the result is ambiguous.

    An exact name always beats a partial one. Two exact matches are left
    unresolved so a later run, or an admin, can set the id on purpose.
    """

    wanted = {norm(name) for name in entry.names if norm(name)}
    search = norm(entry.search)
    country = norm(entry.country)
    scored: list[tuple[int, LeaguePayload]] = []
    for candidate in candidates:
        candidate_country = norm(candidate.country)
        if country and country != "world" and candidate_country:
            if country not in candidate_country and candidate_country not in country:
                continue
        name = norm(candidate.name)
        if name in wanted or name == search:
            score = 100
        elif search and (search in name or name in search) and len(search) > 4:
            score = 50
        else:
            contained = [item for item in wanted if len(item) > 4 and (item in name or name in item)]
            if not contained:
                continue
            score = 40
        if candidate.kind == entry.kind:
            score += 5
        if any(season.current for season in candidate.seasons):
            score += 1
        scored.append((score, candidate))
    if not scored:
        return None
    scored.sort(key=lambda item: (-item[0], item[1].provider_id))
    best_score = scored[0][0]
    best = [candidate for score, candidate in scored if score == best_score]
    # Same score and more than one club competition: do not guess.
    if len({item.provider_id for item in best}) > 1 and best_score < 100:
        return None
    if len({item.provider_id for item in best}) > 1 and best_score >= 100:
        # Two rows with the exact same name. Still do not guess.
        return None
    return best[0]


SOUTH_AFRICA_COUNTRIES = {"south africa", "south-africa"}
AFRICA_COUNTRIES = {
    "algeria",
    "angola",
    "benin",
    "botswana",
    "burkina faso",
    "burundi",
    "cameroon",
    "cape verde",
    "chad",
    "comoros",
    "congo",
    "congo dr",
    "dr congo",
    "ivory coast",
    "cote divoire",
    "djibouti",
    "egypt",
    "eritrea",
    "eswatini",
    "ethiopia",
    "gabon",
    "gambia",
    "ghana",
    "guinea",
    "kenya",
    "lesotho",
    "liberia",
    "libya",
    "madagascar",
    "malawi",
    "mali",
    "mauritania",
    "mauritius",
    "morocco",
    "mozambique",
    "namibia",
    "niger",
    "nigeria",
    "rwanda",
    "senegal",
    "seychelles",
    "sierra leone",
    "somalia",
    "south africa",
    "south sudan",
    "sudan",
    "tanzania",
    "togo",
    "tunisia",
    "uganda",
    "zambia",
    "zimbabwe",
}
EUROPE_COUNTRIES = {
    "albania",
    "austria",
    "belgium",
    "bosnia",
    "bulgaria",
    "croatia",
    "czech republic",
    "czechia",
    "denmark",
    "england",
    "finland",
    "france",
    "germany",
    "greece",
    "hungary",
    "iceland",
    "ireland",
    "italy",
    "netherlands",
    "norway",
    "poland",
    "portugal",
    "romania",
    "scotland",
    "serbia",
    "slovakia",
    "spain",
    "sweden",
    "switzerland",
    "turkey",
    "ukraine",
    "wales",
}


def region_for_country(country: str) -> str:
    name = norm(country)
    if not name or name == "world":
        return "world"
    if name in SOUTH_AFRICA_COUNTRIES:
        return "south_africa"
    if name in AFRICA_COUNTRIES:
        return "africa"
    if name in EUROPE_COUNTRIES:
        return "europe"
    return "world"


def initials(name: str) -> str:
    skip = {"fc", "afc", "sc", "cf", "ac"}
    parts = [part for part in re.split(r"\s+", (name or "").strip()) if part]
    meaningful = [part for part in parts if part.lower() not in skip]
    chosen = meaningful or parts
    if not chosen:
        return "?"
    if len(chosen) == 1:
        return chosen[0][:2].upper()
    return (chosen[0][0] + chosen[-1][0]).upper()
