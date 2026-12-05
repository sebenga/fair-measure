# Scouting-ready athlete profile — evaluation

Fair Measure already ships a full talent scouting module. This work **extends**
`PlayerProfile` and the existing scout UI rather than introducing a parallel
athlete system.

## What exists

| Layer | Location | Notes |
|-------|----------|--------|
| Account identity | `User` (`/api/v1/auth/me`) | Email, phone, ID number, exact DOB, city/country — private |
| Talent surface | `PlayerProfile` (`/api/v1/scouting/profile`) | What scouts may see; synced name/DOB/photo/bio from account |
| Sports | `PlayerSport` + `catalog.SPORTS` | Primary/secondary positions per sport |
| Physical | `Measurement` | Height, weight, dominant side; coach/official verification |
| Highlights | `HighlightVideo` | Links only |
| Privacy | `visibility` + `effective_visibility` | private / scouts / public; minors need guardian consent |
| Readiness | `scout_readiness` | Incomplete profiles stay private |
| Verified FM results | `PlayerStatLine` from fixtures | Exposed on player view Stats tab |
| Discovery | `POST /scouting/search` | Sport, position, age group, province, level, tests, stats, ratings |
| Roles | `ScoutingRole` | player, guardian, scout, scout_admin, coach |

Account owns private PII. Talent owns the scout-facing card. Contact stays
in-platform via `ContactRequest` — phone and email are never on scout payloads.

## How profile and scouting relate

```
User ──1:1──► PlayerProfile ──► sports / measurements / videos / consents
  │                  │
  └─ fixtures ──► PlayerStatLine (verified competition performance)
```

`/tabs/profile` is the organiser dashboard with an embedded scouting summary.
Deep edit lives at `/tabs/scouting/profile`. Scouts browse via Talent search and
`/tabs/scouting/players/:id`.

## Gaps this change closes

1. **Headline** — lived on `User` only; not shown on scout cards or talent edit.
2. **Structured region** — province only; add country (default South Africa),
   district/municipality, city/town on the scout-facing profile.
3. **Playing level on sport** — search used competition settings; athletes could
   not declare school/club/provincial/national on their sport row.
4. **Achievements** — missing; add a simple list on the profile.
5. **Scout verification hook** — roles had no future KYC status field.
6. **UX** — athlete-card header, clearer “open to scouting” copy (still driven by
   `visibility`, not a second boolean), richer search cards, completeness bar.

## POPIA

- Exact DOB, phone, email, ID and street address stay off scout serializers.
- Public age group only (and exact age for authenticated scouts).
- Under-18s require guardian consent before discoverability.
- Opt-in = non-private visibility + readiness gate (`effective_visibility`).

## Out of scope

Coolify/deploy, Google auth changes, full SA municipality catalog, live scout
KYC workflow (status field only).

## Mobile screenshots

| Screen | File |
|--------|------|
| Athlete profile card (view) | [`screenshots/scouting-ready/01-profile-view-mobile.png`](screenshots/scouting-ready/01-profile-view-mobile.png) |
| Edit form (headline + SA region) | [`screenshots/scouting-ready/02-profile-edit-mobile.png`](screenshots/scouting-ready/02-profile-edit-mobile.png) |
| Scout talent search cards | [`screenshots/scouting-ready/03-scout-search-mobile.png`](screenshots/scouting-ready/03-scout-search-mobile.png) |
