# Football leagues

Fair Measure shows the Betway Premiership (PSL) and other featured competitions
inside the app. People read our database. API-Football is called only by Django,
with the key in `API_FOOTBALL_KEY`. The key is never sent to the browser.

Club crests and league logos are trade marks. They stay hidden unless
`LEAGUES_SHOW_LOGOS=true`. Otherwise each club is an initials avatar.

## Environment

Add these to the Coolify service environment (see `.env.example`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `API_FOOTBALL_KEY` | empty | API-Football key. Empty shows a coming-soon state when nothing is cached. |
| `API_DAILY_BUDGET` | `90` | Hard stop for provider requests per day. The free plan allows 100. |
| `API_PER_MINUTE_LIMIT` | `10` | Requests per minute, shared by the site and the scheduled commands. The free plan allows 10. |
| `LIVE_POLL_SECONDS` | `300` | Gap between live polls while a match is on. |
| `LEAGUES_SHOW_LOGOS` | `false` | Show provider logo URLs. Leave false. |

Optional: `LEAGUES_CACHE_TTL_SECONDS` (default 6 hours) and `LEAGUES_LIVE_RESERVE`
(default 15). The reserve is requests the daily jobs will not spend, so the live
poller still has a budget on match day.

## First run

```bash
python manage.py migrate
python manage.py seed_football_leagues
```

`seed_football_leagues` creates the featured list (PSL, the other South African
cups, CAF, a handful of African leagues, and the big European and world
competitions). It does **not** guess when two results tie. With a key, it calls
`/leagues` and stores an id only when one result is the clear match. South
African competitions prefer API-Football's own names: Premier Soccer League
(288), 1st Division (289), Cup (507, the Nedbank Cup), League Cup (508, the
Carling Knockout), 8 Cup (509, the MTN8) and Diski Challenge (734). An id
already held by another league is skipped and left blank, and the command logs
it instead of stopping. If two results tie, the league stays unresolved and you
can set **provider id** in Django admin (Football leagues). Entering an id that
another league already has shows an error on the form. Re-running the command
will not overwrite an id or a name you edited.

For a local screen with no key:

```bash
python manage.py seed_football_demo
```

That snapshot is fictional scores under provider `demo`. Clear those provider
ids in admin before resolving real ones.

## Coolify scheduled tasks

In Coolify, open the app → **Scheduled Tasks**. The container working directory
is `/app` (the image already contains `manage.py`).

| When | Command |
| --- | --- |
| Weekly, Sunday 02:10 UTC | `python manage.py sync_football_catalog` |
| 06:10, 12:10 and 18:10 UTC | `python manage.py sync_football_fixtures` |
| Every minute | `python manage.py sync_football_live` |

What they do:

- **Catalog (weekly).** Resolves any featured league that still has no provider
  id, then refreshes the club list for each featured league.
- **Fixtures (a few times a day).** One request per date (yesterday through two
  days ahead) updates every league we already store, instead of one request per
  league. Standings and top scorers refresh when the table is missing, older
  than 12 hours, or a match in that league finished in the last two days. If
  the plan refuses standings, top scorers, or the club list for a league and
  season, that endpoint is skipped for 24 hours. A paid plan does not return
  that error, so those refreshes keep running.
- **Live (every minute).** If no featured or followed match is in the kickoff
  window, it makes **no** request. Otherwise it sends one `/fixtures?ids=` call
  (and, when budget remains on a match day, `/fixtures?live=all` for leagues we
  store), then waits `LIVE_POLL_SECONDS` before the next one. Kick-off, upcoming,
  goal and full-time notices are written as soon as sync sees them, using the
  existing in-app notifications (and
  push, when Firebase is already configured) for people who follow either club.

Opening a league that is not featured fetches it once and caches it for
`LEAGUES_CACHE_TTL_SECONDS`. A later visit reads the database.

## Request budget

Every provider call increments `Api usage day` **before** the HTTP request, in a
transaction, so two overlapping tasks cannot walk past the cap. At the cap the
call is not sent. The screen keeps the last saved rows and shows when they were
updated. Admin lists the count for each day (`API usage days`).

The same call also takes a slot in the current minute (`API rate windows`),
shared by every process. `API_PER_MINUTE_LIMIT` defaults to 10, which is the
free plan's per-minute cap. A management command waits until the next minute
when the window is full. A page that would need a fresh call does not wait: it
skips the request and shows the saved rows. The skipped call is not counted
against the daily budget.

If API-Football sends `x-ratelimit-remaining`, `X-RateLimit-Remaining`, or
`x-ratelimit-requests-remaining`, or an `errors` payload of `rateLimit`, the
rest of that minute is treated as spent so the next call waits or skips instead
of being rejected.

A provider error or HTTP 429 does the same for the screen: cached rows stay, and
the live command waits out its interval instead of retrying every minute.

Rough free-plan day, with the defaults:

- Fixture sync three times: about 4 date calls each, plus standings only for
  leagues that need them, stopping 15 requests short of the cap.
- Live: one call every 5 minutes, and only while a tracked match is on. Two
  hours is about 24 calls, which fits in the reserve plus whatever the fixture
  job did not use.
- Catalog is weekly, so it should not land in the middle of a matchday. If the
  budget is already low it stops early and finishes next week.

## Privacy

Follows are personal information. `/api/v1/football/follows` and
`/api/v1/football/updates` return only the signed-in user's rows. There is no
parameter to read someone else's.

## What this does not do

No video, photos or streams. No scraping. No provider calls from the app. If the
key is missing and no matches have been saved, the tab says the leagues are
coming soon instead of showing an error.
