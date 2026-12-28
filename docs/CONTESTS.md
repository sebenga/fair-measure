# Custom contests: stages, entries, judging and blends

A custom competition can describe most contest formats without code: points boards, votes,
judging panels, creative submissions, and any mix of them run over several rounds. Everything
lives in Setup → Scoring on a custom (or recipe) board. Entrants, judges and voters use the
**Contest** tab on the competition page.

Boards with no stages, no blend and no entry type behave exactly as before. The regular table
stays the raw points table. The weighted view is a separate endpoint.

## Building blocks

**Scoring stages** (`ScoringStage`) run in order. Each one scores every eligible entrant out of
100 using one mode:

| Mode | Stage score out of 100 |
| --- | --- |
| `criteria` | Each criterion's total ÷ the top total on that criterion, averaged by `criteria_weights`. Criteria nobody has scored are skipped. Vote-fed criteria are left out unless the stage lists its `categories`. |
| `vote` | Votes in this stage's closed ballots ÷ the leader's votes. Zero votes give 0. |
| `panel` | Each judge's card ÷ the card's maximum (per-criterion `min`/`max`/`weight`), then combined by `rollup`: `mean`, `sum` (shown as the mean percentage) or `trimmed` (drops the highest and lowest card with three or more judges). An entrant's best entry counts. |
| `matches` | Table points from the linked fixture phase ÷ the leader's points. |

A stage is `upcoming`, `open` or `closed`. Closing records who advances: with
`advances_count > 0`, the top N go through (everyone tied on the cut-off goes through too), and
only they are eligible in later stages. Ballots and judging targets follow that list.

**Final score** = Σ(stage weight × stage score) ÷ Σ(stage weights). Weights are relative; the
Setup editor shows each stage's share of 100%. Entrants who did not reach a stage score 0 there.
Ties share a position.

**Blend without stages.** A single-stage board with criteria and voting can set
`settings_json.blend_weights = {"criteria": 70, "votes": 30}`. That behaves like two implicit
stages: all criteria, then all ballots, each normalised as above. Leave it unset to keep raw
points.

**Entries** (`Entry`) are submissions. `settings_json.entry_type` chooses `image`, `video`,
`audio`, `text`, `link` or `none` (default, no submissions). Media goes through the existing
`/media/request-upload` pipeline with its type and size limits; audio is new (MP3, M4A/AAC,
WAV, WebM, Ogg). Each entry gets a stable number, which gives its blind label (Entry A, B … Z,
AA …).

Moderation (`entry_moderation`, on by default) keeps new entries `pending` until an admin approves
them. Admin submissions are approved straight away. An approved entry an entrant edits goes
back to `pending`. Rejected and disqualified entries do not count toward the per-entrant limit
(`entries_per_entrant`, 1–20). Entrants can edit or withdraw until `entry_deadline` passes or
the first stage closes. Entries that judges or voters have used can only be disqualified.

**Judging panels.** A `panel` stage has a scorecard (up to 20 criteria), appointed judges (who
must be members) and options:

- `blind`: judges see Entry A, B … instead of names until the stage closes. Blind judges also see
  the gallery without names.
- `hide_judges`: non-admins do not see who the judges are until the stage closes.

Judges score privately; only admins see every card and each judge's progress. A panel stage's
results are withheld from everyone (shown as —) until it closes. Admins can preview them.
Overrides replace one entrant's stage score (or clear an earlier override) and are logged with
the admin, the previous score and a required note.

**Voting in stages.** A ballot opened with `scoring_stage` belongs to that vote stage. The stage's
`voting` settings (`votes_per_member`, `visibility`, `open_to`) override the board's for its
ballots, and ballots lock per round, so a vote-only board can run several rounds. On boards with
an entry type, voters pick entries; each vote also counts for the entry's entrant. Saving a vote
stage switches `points_by_voting` on for the board. Private boards always keep voting to members.

## Recipes

Recipes are custom-kind presets that seed settings and stages. Everything they create is
editable afterwards.

| Key | Shape |
| --- | --- |
| `recipe_best_photo` | Photo entries; blind panel 70% (top 10 advance), public vote 30%. |
| `recipe_pitch_contest` | Team video entries; panel 80% (trimmed mean), members' secret vote 20%. |
| `recipe_bake_off` | Photo entries without moderation; blind panel 100%. |
| `recipe_hackathon` | Team link entries; panel 75%, vote 25% with 3 votes each. |
| `recipe_house_points` | A plain points board with merits, wins, awards, service and detentions. |
| `recipe_creator_vote_race` | Video entries; three public vote rounds 20/30/50% (top 8, then top 3). |

## Privacy and payments

Private boards return 404 to non-members on every endpoint below, including ballots and
entries. When payments are configured (Paystack, or `BILLING_STUB=true`), new boards are created
public and Setup opens the private checkout (`?pay=private`); the start page and the full create
form both do this. With payments off, Private applies straight away.

## API

All routes are under `/api/v1/competitions/{id}`. Reads follow the competition's visibility.
Writes need an admin unless noted.

| Method and path | Who | Notes |
| --- | --- | --- |
| `GET scoring-stages` | anyone who can see the board | `judges` is empty for non-admins while `hide_judges` applies; `progress` is for admins and judges. |
| `POST scoring-stages` | admin | At most 12. Refused (403) on presets that lock scoring. |
| `PATCH scoring-stages/{stage}` | admin | `mode` only while upcoming; scorecard keys are fixed once judges have scored. |
| `DELETE scoring-stages/{stage}` | admin | Refused once the stage has ballots or marks. |
| `POST scoring-stages/{stage}/open` | admin | A panel needs a scorecard and a judge. |
| `POST scoring-stages/{stage}/close` | admin | Refused while its ballots are open. Records `advanced_participant_ids`. |
| `GET, POST scoring-stages/{stage}/judges` | read / admin | POST `{user}`. |
| `DELETE scoring-stages/{stage}/judges/{user}` | admin | Refused once that judge has scored. |
| `GET scoring-stages/{stage}/scorecards` | stage judges, admins | Targets (entries, or entrants with no entry type), my cards, progress; admins also get `cards`. |
| `PUT scoring-stages/{stage}/scorecards/{target}` | stage judges | `{marks: {key: n}, comments?, comment?}` while the stage is open; marks must be in range. |
| `GET, POST scoring-stages/{stage}/overrides` | admin | POST `{participant, percent (0–100 or null), note}`. |
| `GET contest-results[?preview=1]` | anyone who can see the board; preview admin only | Rows with `score`, `position` and per-stage `stages[]` splits (`percent`, `contribution`, `raw`, `detail`; null while withheld), plus `formula`. |
| `GET entries[?status=]` | read | Others see approved entries and their own; admins see all and can filter. |
| `GET entries/rules` | read | Entry type, limits, deadline, `locked_reason`, `can_submit`, my entrants, blind. |
| `POST entries` | entrants (and admins) | `{title, description?, participant?, media | text_body | link_url}`. |
| `PATCH, DELETE entries/{entry}` | owner or admin | Until the deadline or the first stage closes. |
| `POST entries/{entry}/moderate` | admin | `{status: pending|approved|rejected|disqualified, note?}`. |
| `POST voting-rounds` | admin | Optional `scoring_stage` (an open vote stage); `scoring_category` becomes optional. |
| `PUT voting-rounds/{round}/vote` | voters | Also accepts `{entry}` or `allocations: [{entry, votes}]`. |

The competition detail payload includes `contest: {staged, stage_count, entry_type}`, which the
app uses to show the Contest tab.

### Settings keys

| Key | Values |
| --- | --- |
| `entry_type` | `none` (default), `image`, `video`, `audio`, `text`, `link` |
| `entries_per_entrant` | 1–20, default 1 |
| `entry_deadline` | ISO date-time or null |
| `entry_moderation` | boolean, default true |
| `blend_weights` | `{criteria, votes}` (0–1000 each, not both 0) or null |

Remember that `settings_json` is replaced as a whole on PATCH; send the full object.
