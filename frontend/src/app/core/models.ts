/** Mirrors the DRF serializers. Regenerate from /api/schema/ if they change. */

export type Role = 'owner' | 'admin' | 'scorer' | 'member' | 'viewer';

export type CompetitionFormat =
  | 'league'
  | 'knockout'
  | 'league_knockout'
  | 'group_knockout'
  | 'ladder'
  | 'freeform';

export type CompetitionStatus = 'draft' | 'active' | 'completed' | 'archived';

export type FixtureStatus =
  | 'scheduled'
  | 'live'
  | 'completed'
  | 'confirmed'
  | 'disputed'
  | 'postponed'
  | 'cancelled'
  | 'forfeit';

/** Full-time results: completed, match-card confirmed, or forfeit. */
export function isFinishedFixture(status: FixtureStatus | string): boolean {
  return status === 'completed' || status === 'confirmed' || status === 'forfeit';
}

/** Scores belong on the board once a match is live or finished. */
export function showsFixtureScore(status: FixtureStatus | string): boolean {
  return status === 'live' || isFinishedFixture(status);
}

export type Outcome = 'pending' | 'win' | 'draw' | 'loss';

export type ReactionKind = 'like' | 'love' | 'laugh' | 'wow' | 'clap';

export interface AppNotification {
  id: string;
  competition: string | null;
  kind: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
}

export interface Paginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface CursorPaginated<T> {
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface User {
  id: string;
  email: string;
  display_name: string;
  avatar_url: string;
  cover_url?: string;
  bio: string;
  given_name: string;
  family_name: string;
  date_of_birth: string | null;
  id_number: string;
  phone: string;
  city: string;
  country: string;
  headline: string;
  website: string;
  experience: string;
  education: string;
  skills: string;
  languages: string;
  email_verified: boolean;
  date_joined: string;
}

export interface UserSummary {
  id: string;
  display_name: string;
  avatar_url: string;
  headline?: string;
  city?: string;
  bio?: string;
  /** Throwaway demo guest — never treat as a real person. */
  is_demo?: boolean;
}

export interface ProfileSummary {
  id: string;
  display_name: string;
  email: string;
  avatar_url: string;
  bio: string;
  headline: string;
  /** Throwaway demo guest — never treat as a real person. */
  is_demo?: boolean;
}

export interface Membership {
  id: string;
  user: UserSummary;
  member_email: string;
  role: Role;
  created_at: string;
}

export interface AuthResponse {
  access: string;
  refresh: string;
  user: User;
}

export interface ScoringCategory {
  id: string;
  name: string;
  code: string;
  description: string;
  points: string;
  /**
   * Optional rule: max points from one award of this criterion.
   * Null/blank means unlimited (original scoring).
   */
  max_points_per_award?: string | number | null;
  affects_score: boolean;
  display_order: number;
  icon: string;
  /** KPI board group key, e.g. attendance / delivery. */
  measure_group?: string;
  /** Deduction measures store negative per-unit points. */
  is_deduction?: boolean;
}

export interface MeasureGroupOption {
  key: string;
  label: string;
}

/** Default KPI measure groups (Attendance → Conduct). */
export const KPI_MEASURE_GROUPS: MeasureGroupOption[] = [
  { key: 'attendance', label: 'Attendance and time' },
  { key: 'delivery', label: 'Delivery and output' },
  { key: 'teamwork', label: 'Social and teamwork' },
  { key: 'communication', label: 'Interactivity and communication' },
  { key: 'client', label: 'Client focus' },
  { key: 'growth', label: 'Growth and initiative' },
  { key: 'conduct', label: 'Conduct and values' },
];

/** Fair Measure Kids measure groups (chores → character). */
export const KIDS_MEASURE_GROUPS: MeasureGroupOption[] = [
  { key: 'chores', label: 'Chores' },
  { key: 'education', label: 'Education' },
  { key: 'sport', label: 'Extra-mural activities' },
  { key: 'character', label: 'Character' },
];

/** Sentinel value for "add a new group" in measure-group selects. */
export const NEW_MEASURE_GROUP_VALUE = '__new__';

export function isKpiBoard(competition: { settings_json?: Record<string, unknown> } | null | undefined): boolean {
  const preset = competition?.settings_json?.['preset'];
  return preset === 'kpi' || preset === 'workplace_kpi';
}

export function presetUsesMeasureGroups(preset: string | null | undefined): boolean {
  return (
    preset === 'kpi' ||
    preset === 'workplace_kpi' ||
    preset === 'clean_and_proud' ||
    preset === 'kids'
  );
}

/** Default group catalogue for a preset (empty when the preset has none). */
export function seedMeasureGroupsForPreset(
  preset: string | null | undefined,
): MeasureGroupOption[] {
  if (preset === 'clean_and_proud') return [...CLEANUP_MEASURE_GROUPS];
  if (preset === 'kids') return [...KIDS_MEASURE_GROUPS];
  if (preset === 'kpi' || preset === 'workplace_kpi') return [...KPI_MEASURE_GROUPS];
  return [];
}

export function parseMeasureGroups(raw: unknown): MeasureGroupOption[] {
  if (!Array.isArray(raw)) return [];
  const out: MeasureGroupOption[] = [];
  const seen = new Set<string>();
  for (const row of raw) {
    if (!row || typeof row !== 'object') continue;
    const key = String((row as { key?: unknown }).key ?? '')
      .trim()
      .slice(0, 40);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const label =
      String((row as { label?: unknown }).label ?? '')
        .trim()
        .slice(0, 80) || titleizeMeasureGroup(key);
    out.push({ key, label });
  }
  return out;
}

/**
 * Whether measure groups apply on this board.
 * Explicit settings_json.measure_groups_enabled wins; otherwise preset default.
 */
export function usesMeasureGroups(
  competition: { settings_json?: Record<string, unknown> } | null | undefined,
): boolean {
  const settings = competition?.settings_json ?? {};
  const flag = settings['measure_groups_enabled'];
  if (typeof flag === 'boolean') return flag;
  return presetUsesMeasureGroups(String(settings['preset'] ?? ''));
}

/** Stored or seeded group list for a competition. */
export function competitionMeasureGroups(
  competition: { settings_json?: Record<string, unknown> } | null | undefined,
): MeasureGroupOption[] {
  const settings = competition?.settings_json ?? {};
  const stored = parseMeasureGroups(settings['measure_groups']);
  if (stored.length) return stored;
  return seedMeasureGroupsForPreset(String(settings['preset'] ?? ''));
}

export const CLEANUP_MEASURE_GROUPS: MeasureGroupOption[] = [
  { key: 'area', label: 'Area cleaned' },
  { key: 'recyclables', label: 'Recyclables collected' },
  { key: 'participation', label: 'Participation' },
  { key: 'cooperation', label: 'School and community co-operation' },
  { key: 'lasting', label: 'Lasting impact' },
  { key: 'presentation', label: 'Presentation and storytelling' },
  { key: 'creativity', label: 'Creativity' },
];

/** Turn free text into a stable measure-group key (max 40 chars). */
export function slugifyMeasureGroup(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function titleizeMeasureGroup(key: string): string {
  const cleaned = key.replace(/[-_]+/g, ' ').trim();
  if (!cleaned) return 'Other';
  return cleaned.replace(/\b\w/g, (char) => char.toUpperCase());
}

export function kpiGroupLabel(key: string | undefined | null): string {
  if (!key) return 'Other';
  return (
    KPI_MEASURE_GROUPS.find((row) => row.key === key)?.label ||
    CLEANUP_MEASURE_GROUPS.find((row) => row.key === key)?.label ||
    KIDS_MEASURE_GROUPS.find((row) => row.key === key)?.label ||
    titleizeMeasureGroup(key)
  );
}

export interface Rule {
  id: string;
  name: string;
  description: string;
  display_order: number;
}

export interface PointsPolicy {
  id: string;
  win_points: string;
  draw_points: string;
  loss_points: string;
  bonus_win_margin: number | null;
  bonus_win_points: string;
  bonus_loss_margin: number | null;
  bonus_loss_points: string;
  forfeit_points: string;
  tiebreakers: string[];
  allow_draws: boolean;
}

/** Extra table points on a VS competition, stored in settings_json.table_bonus. */
export interface TableBonus {
  enabled: boolean;
  scoring_threshold?: number | null;
  scoring_points?: number;
  scoring_code?: string;
  scoring_codes?: string[];
  win_margin?: number | null;
  win_points?: number;
  loss_margin?: number | null;
  loss_points?: number;
}

export interface Stage {
  id: string;
  name: string;
  kind: 'league' | 'group' | 'knockout';
  display_order: number;
  starts_on: string | null;
  ends_on: string | null;
  advances_count: number;
  /** Every match in this stage is played. */
  finished?: boolean;
  /** Top of a finished league season's table. */
  champion?: string | null;
}

export type ParticipantKind = 'individual' | 'team';

export type Availability = 'available' | 'injured' | 'suspended';

/** Whether a player can be picked, with why not and when they are due back. */
export interface AvailabilityInfo {
  availability?: Availability;
  availability_note?: string;
  available_from?: string | null;
  /** On the team, but cannot be named on a sheet until they accept the pick invite. */
  awaiting_acceptance?: boolean;
}

export interface RosterMember extends AvailabilityInfo {
  id: string;
  name: string;
  number: number | null;
  position: string;
  handicap?: string | null;
  user: string | null;
  user_display_name?: string;
  is_active: boolean;
  awaiting_acceptance?: boolean;
}

/** An invitation to join a competition; nothing changes until the person accepts. */
export type PilotSuggestionKind = 'functionality' | 'scaleup';

export type PilotSuggestionStatus = 'new' | 'reviewed' | 'planned' | 'done';

export interface PilotSuggestion {
  id: string;
  kind: PilotSuggestionKind;
  title: string;
  body: string;
  status: PilotSuggestionStatus;
  user: UserSummary;
  created_at: string;
}

export type InviteRole = 'scorer' | 'player' | 'viewer';

/** A shareable invite. Recipients need a Fair Measure profile before joining. */
export interface InviteLink {
  id: string;
  role: InviteRole;
  email: string;
  phone: string;
  expires_in_days: number;
  expires_at: string;
  token: string;
  url: string;
  status: 'open' | 'expired' | 'used';
  emailed?: boolean;
}

export interface InvitePreview {
  status: 'open' | 'expired' | 'used' | 'joined';
  role: InviteRole;
  competition_id: string;
  competition_name: string;
  invited_by_name: string;
  expires_at: string;
  guest: boolean;
}

export interface InviteJoinResult extends AuthResponse {
  guest: boolean;
  role: InviteRole;
  competition_id: string;
  competition_name: string;
}

export interface CompetitionInvite {
  id: string;
  competition: string;
  competition_name: string;
  competition_sport: string;
  competition_is_private: boolean;
  user: UserSummary;
  role: Role;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled';
  invited_by_name: string;
  created_at: string;
  responded_at: string | null;
}

export interface TeamPick {
  id: string;
  participant: string;
  team_name: string;
  competition: string;
  competition_name: string;
  user: string;
  user_display_name: string;
  user_email: string;
  status: 'pending' | 'accepted' | 'declined';
  created_at: string;
  responded_at: string | null;
}

export interface DraftBoard {
  squad_size: number;
  on_the_clock: { id: string; name: string } | null;
  teams: Array<{ id: string; name: string; accepted: number; pending: number; total: number }>;
  picks?: Array<{
    user: string;
    user_display_name: string;
    participant: string;
    team_name: string;
  }>;
  complete: boolean;
  pick?: TeamPick;
  undrafted?: boolean;
}

export interface TeamAdminRef {
  id: string;
  display_name: string;
}

export interface Participant {
  id: string;
  kind: ParticipantKind;
  name: string;
  short_name: string;
  description: string;
  logo_url: string;
  managed_by: string | null;
  /** Profiles who may manage this team's sheets before kickoff. */
  admins?: TeamAdminRef[];
  seed: number | null;
  is_active: boolean;
  metadata: Record<string, unknown>;
  stage_ids?: string[];
  roster: RosterMember[];
  pending_count?: number;
  pending_user_ids?: string[];
}

export interface ParticipantRef {
  id: string;
  name: string;
  short_name: string;
  logo_url: string;
}

/** Compact live fixture for competition list / Discover cards. */
export interface LiveMatchSummary {
  id: string;
  label: string;
  sides: Array<{
    name: string;
    short_name: string;
    score: string;
    position: number;
  }>;
}

export interface Competition {
  id: string;
  name: string;
  slug: string;
  description: string;
  sport: string;
  logo_url: string;
  banner_url: string;
  format: CompetitionFormat;
  status: CompetitionStatus;
  is_private: boolean;
  /** When set, visitors see this public competition on the marketing landing page. */
  show_on_landing?: boolean;
  /** Sport competitions only: scouts can follow it and it can name its own squad. */
  open_to_scouts?: boolean;
  starts_on: string | null;
  ends_on: string | null;
  owner: UserSummary;
  participant_count: number;
  my_role: Role | null;
  scoring_basis?: 'results' | 'criteria';
  /** One-hour try-demo or generated demo league — deletes itself when the timer ends. */
  is_demo?: boolean;
  demo_expires_at?: string | null;
  /** Games in play right now (list / Discover). */
  live_count?: number;
  live_matches?: LiveMatchSummary[];
  settings_json?: Record<string, unknown>;
  /** Set while the competition is hidden. Scores and fixtures are kept. */
  deleted_at?: string | null;
  created_at: string;
}

export interface CompetitionSponsor {
  id: string;
  name: string;
  logo_url: string;
  href: string;
  /** Off keeps the sponsor on the competition without showing it to visitors. */
  visible: boolean;
  display_order: number;
  /** Optional contact who can use the Partners group inbox. */
  contact?: UserSummary | null;
  contact_user_id?: string | null;
}

/** One message in the Partners group inbox (owner, admins and partner contacts). */
export interface PartnershipMessage {
  id: string;
  author: UserSummary;
  body: string;
  created_at: string;
}

/** What an organiser is shown before WhatsApp or SMS can be turned on. */
export interface MessagePolicy {
  whatsapp: boolean;
  sms: boolean;
  daily_limit: number | null;
  platform_daily_cap: number;
  effective_daily_cap: number;
  sent_today: number;
  whatsapp_utility_cents: number;
  whatsapp_marketing_cents: number;
  digest: 'weekly';
  digest_recipient: 'organiser';
}

export interface CompetitionDetail extends Competition {
  /** Members, rostered players and team managers may post, comment and react. */
  can_post?: boolean;
  /**
   * Age bands of children on a Kids board (`early` / `middle` / `teen`).
   * Used to pick a Kids house ad on a public board. Empty when not Kids or no ages.
   */
  kids_ad_bands?: string[];
  /** Visitors see visible sponsors. Owners and admins also see hidden ones. */
  sponsors?: CompetitionSponsor[];
  /** Signed-in callers who may open the Partners group inbox. */
  can_partner_chat?: boolean;
  /** Staged-contest summary; absent on older payloads. */
  contest?: { staged: boolean; stage_count: number; entry_type: EntryType };
  /** Whether the sport is one scouting covers, so it may be opened to scouts. */
  scouting_eligible?: boolean;
  /** Paid WhatsApp and SMS stay off until the organiser opts in. */
  whatsapp_updates?: boolean;
  sms_updates?: boolean;
  paid_message_daily_limit?: number | null;
  message_policy?: MessagePolicy;
  timezone: string;
  match_weekdays: number[];
  settings_json: Record<string, unknown>;
  scoring_categories: ScoringCategory[];
  rules: Rule[];
  points_policy: PointsPolicy;
  stages: Stage[];
  participants: Participant[];
  updated_at: string;
  /** Every remaining fixture is finished, so a new season or knockout can be scheduled. */
  season_finished?: boolean;
}

export interface FixtureSide {
  id: string;
  participant: ParticipantRef;
  position: number;
  is_home: boolean;
  score: string;
  /** Goals on the board before play (handicap start), where the preset uses one. */
  head_start?: string | null;
  outcome: Outcome;
  forfeited: boolean;
  can_edit_team_sheet?: boolean;
}

export interface FixtureAward {
  key: string;
  label: string;
  kind: 'player' | 'horse';
  description: string;
  winner: {
    player_id: string | null;
    player_name: string;
    team: string;
    horse_id: string | null;
    name: string;
  } | null;
}

export interface FixtureAwards {
  awards: FixtureAward[];
  can_award: boolean;
}

export interface MatchRaters {
  minimum: number;
  raters: Array<{ id: string; user_id: string; name: string; email: string; rated: number }>;
  enough: boolean;
  can_manage: boolean;
  is_rater: boolean;
  can_rate: boolean;
  can_record_stats: boolean;
  status: string;
  teams: Array<{
    side_id: string;
    team: string;
    players: Array<{
      player_id: string;
      user_id: string | null;
      name: string;
      number: number | null;
      role: string;
      position: string;
      captain: boolean;
      sent_off?: boolean;
      rating_locked?: boolean;
      average: string | null;
      count: number;
      mine: string | null;
      stats: Array<{
        code: string;
        label: string;
        count: string;
        kind?: string;
        recorded?: boolean;
        editable?: boolean;
      }>;
    }>;
  }>;
  candidates: Array<{ id: string; name: string; email: string }>;
}

export interface FormationSlot {
  index: number;
  row: number;
  column: number;
  columns: number;
  label: string;
  /** Rugby number layouts pin a jersey to the pitch place. */
  number?: number;
}

export interface MatchPlayer {
  player_id: string;
  user_id: string | null;
  name: string;
  number: number | null;
}

export interface LineupPlayer extends MatchPlayer {
  slot: number | null;
  position: string;
  on_field: boolean;
  subbed_off: boolean;
  sent_off?: boolean;
  /** Rugby: temporarily off for a yellow / upgraded yellow. */
  sin_binned?: boolean;
  sin_bin?: {
    kind: 'yellow' | 'upgraded_yellow';
    minutes: number;
    from_minute: number;
    until_minute: number;
  } | null;
  /** Cards shown to the player in this match. */
  cards?: { yellow: number; upgraded_yellow?: number; red: number };
  minutes?: number | null;
  rating?: string | null;
  stats?: Array<{ code: string; label: string; count: string }>;
}

export interface TeamSheetSide {
  side_id: string;
  participant_id: string;
  name: string;
  can_edit: boolean;
  can_request_substitution?: boolean;
  unlimited_bench?: boolean;
  linked_team_sheet?: boolean;
  squad: Array<MatchPlayer & AvailabilityInfo & { position: string }>;
  lineup: {
    formation: string;
    slots: FormationSlot[];
    captain_id: string | null;
    starters: LineupPlayer[];
    bench: LineupPlayer[];
    updated_at: string;
  } | null;
  on_field: string[];
  available_subs: string[];
  substitutions_used: number;
  substitutions_left: number | null;
}

export interface ProfileSheetEntry {
  player: string;
  number: number;
  slot?: number | null;
}

export interface ProfileSheetBody {
  formation: string;
  captain: string | null;
  starters: ProfileSheetEntry[];
  bench: ProfileSheetEntry[];
}

export interface ProfileSheetFixture {
  fixture_id: string;
  side_id: string;
  label: string;
  round_number: number | null;
  opponent: string;
  scheduled_at: string | null;
  status: FixtureStatus;
  has_lineup: boolean;
  linked: boolean;
  can_link: boolean;
}

export interface ProfileTeamSheet {
  enabled: boolean;
  config?: {
    starters: number | null;
    starters_required: number;
    min_personnel: number;
    number_layout: string;
    starter_numbers: number[];
    bench_numbers: number[];
  };
  formations?: Array<{ key: string; slots: FormationSlot[] }>;
  sheet?: (ProfileSheetBody & { updated_at: string }) | null;
  fixtures?: ProfileSheetFixture[];
  /** Fixtures where a substitution can be requested, live ones first. */
  substitution_fixtures?: ProfileSheetFixture[];
  warnings?: string[];
}

export interface SubstitutionRequest {
  id: string;
  side_id: string;
  team: string;
  player_off: MatchPlayer;
  player_on: MatchPlayer;
  minute: number | null;
  status: 'pending' | 'approved' | 'declined' | 'cancelled';
  created_at: string;
}

export interface SubstitutionRecord {
  id: string;
  side_id: string;
  team: string;
  player_off: MatchPlayer;
  player_on: MatchPlayer;
  minute: number | null;
  reason: string;
  note: string;
  created_at: string;
}

export interface MatchDay {
  enabled: boolean;
  config?: {
    starters: number | null;
    min_personnel?: number;
    bench_max: number | null;
    max_substitutions: number | null;
    rolling_substitutions: boolean;
    keeper: string;
    lines: string[];
    formations: string[];
    number_layout?: string;
    starter_numbers?: number[];
    bench_numbers?: number[];
  };
  formations?: Array<{ key: string; slots: FormationSlot[] }>;
  status?: string;
  /** Rugby uses timed sin bins; association football does not. */
  discipline_style?: 'rugby' | 'association' | string;
  sides?: TeamSheetSide[];
  substitutions?: SubstitutionRecord[];
  substitution_requests?: SubstitutionRequest[];
  can_substitute?: boolean;
  reasons?: Array<{ key: string; label: string }>;
}

export interface MatchReportEvent {
  minute: number | null;
  team: string;
  player: string;
  label: string;
  quantity: string;
  points: string;
  kind?: string;
}

export interface MatchReportData {
  fixture: {
    id: string;
    label: string;
    competition: string;
    status: string;
    scheduled_at: string | null;
    started_at: string | null;
    completed_at: string | null;
    location: string;
    duration_minutes: number | null;
  };
  sides: Array<{
    side_id: string;
    name: string;
    score: string;
    outcome: string;
    forfeited: boolean;
    lineup: TeamSheetSide['lineup'];
  }>;
  goals: MatchReportEvent[];
  cards: MatchReportEvent[];
  other_events: MatchReportEvent[];
  substitutions: SubstitutionRecord[];
  awards: Array<{ label: string; winner: { name: string; team: string } }>;
  referees: string[];
  report: {
    summary: string;
    attendance: number | null;
    conditions: string;
    incidents: string;
    injuries: string;
    written_by: string;
    submitted_at: string | null;
  } | null;
  finished: boolean;
  can_edit: boolean;
}

export interface PlayerStatsTable {
  columns: Array<{ key: string; label: string }>;
  rows: Array<{
    player_id: string;
    user_id: string | null;
    name: string;
    team: string;
    values: Record<string, string>;
  }>;
}

export interface ScoreEvent {
  id: string;
  side: string;
  participant_id: string;
  scoring_category: string;
  scoring_category_name: string;
  quantity: string;
  points: string;
  minute: number | null;
  period: string;
  unit_index?: number | null;
  player: string | null;
  player_user_id: string | null;
  player_name: string;
  note: string;
  occurred_at: string | null;
  created_at: string;
}

export interface Fixture {
  id: string;
  competition: string;
  stage: string | null;
  round_number: number | null;
  label: string;
  scheduled_at: string | null;
  duration_minutes: number | null;
  overtime_minutes: number | null;
  location: string;
  status: FixtureStatus;
  /** Where a timed game is; empty before kick-off and for games without the match clock. */
  phase?: MatchPhase;
  sides: FixtureSide[];
  highlights?: FixtureHighlight[];
  ratings?: MatchRating[];
  started_at: string | null;
  completed_at: string | null;
}

export interface FixtureHighlight {
  id: string;
  side: string;
  minute: number | null;
  /** goal-like scores are "score"; cards are their colour. */
  kind: 'score' | 'own_goal' | 'yellow' | 'red' | 'green' | string;
  label: string;
  player_name: string;
  created_at: string;
}

export interface MatchRating {
  id: string;
  player: string;
  player_name: string;
  player_user_id: string | null;
  rating: string;
}

export type MatchPhase =
  | ''
  | 'first_half'
  | 'half_time'
  | 'second_half'
  | 'extra_time'
  | 'extra_first'
  | 'extra_half_time'
  | 'extra_second'
  | 'penalties'
  | 'full_time';

export interface ShootoutKick {
  side: string;
  player: string;
  name: string;
  scored: boolean;
}

export interface ShootoutKicker {
  player_id: string;
  name: string;
  number: number | null;
  kicks: number;
}

export interface ShootoutState {
  kicks: ShootoutKick[];
  score: Record<string, number>;
  taken: Record<string, number>;
  next_side: string | null;
  winner: string | null;
  /** Players who finished the game on the pitch, per side. */
  eligible: Record<string, ShootoutKicker[]>;
}

export interface FixtureDetail extends Fixture {
  knockout?: boolean;
  shootout?: ShootoutState | null;
  notes: string;
  events: ScoreEvent[];
  ratings: MatchRating[];
  referees: Array<{ id: string; display_name: string; email: string }>;
  raters_count?: number;
  kickoff_problems: string[];
  created_at: string;
}

export interface ScrabbleTile {
  letter: string;
  blank: boolean;
  letter_mult: number;
  new: boolean;
  id?: string;
}

export interface ScrabbleWord {
  text: string;
  tiles: ScrabbleTile[];
  word_mult: number;
  breakdown?: string;
  total?: number;
}

export interface ScrabbleMove {
  id: string;
  side: string;
  player: string;
  turn_no: number;
  type: 'play' | 'pass' | 'exchange' | 'challenge_lost';
  words: ScrabbleWord[];
  total: number;
  bingo: boolean;
  breakdown: string[];
  created_at: string;
}

export interface ScrabbleBoard {
  tile_set: { key: string; label: string; blanks: number; values: Record<string, number> };
  can_score: boolean;
  moves: ScrabbleMove[];
  endgame: { racks: Array<{ side: string; letters: string; value: number }>; went_out: string | null } | null;
}

export interface ScrabbleWordsEndgameRack {
  participant: string;
  name: string;
  letters: string;
  value: number;
  unplayed: number;
  tiles_out: number;
}

export interface ScrabbleWordsEndgame {
  racks: ScrabbleWordsEndgameRack[];
  went_out: string | null;
  stalemate: boolean;
  pre_scores: Record<string, string>;
  applied_at: string;
  applied_by?: string;
}

export interface PlayerLeagueProfile {
  profile: {
    id: string;
    display_name: string;
    avatar_url: string;
    bio: string;
    headline: string;
    city: string;
    country: string;
    experience: string;
    education: string;
    skills: string;
    languages: string;
  };
  team: { id: string; name: string } | null;
  totals: Array<{ category: string; code?: string; count: string; points: string; affects_score?: boolean }>;
  timeline: Array<{
    id: string;
    fixture_id: string;
    fixture_label: string;
    minute: number | null;
    period: string;
    category: string;
    quantity: string;
    points: string;
    team: string;
    occurred_at: string | null;
    created_at: string;
  }>;
  ratings: Array<{
    fixture_id: string;
    fixture_label: string;
    rating: string;
    scheduled_at: string | null;
  }>;
}

export interface StandingRow {
  position: number;
  participant: ParticipantRef;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  score_for: string;
  score_against: string;
  score_difference: string;
  points: string;
  bonus_points: string;
  form: Array<'W' | 'D' | 'L'>;
  /** Series tables: second and third places, and results with a status. */
  detail?: { seconds?: number; thirds?: number; statuses?: number };
  computed_at: string;
}

export interface StandingsResponse {
  competition_id: string;
  stage_id: string | null;
  scoring_basis?: 'results' | 'criteria';
  breakdown?: Record<string, CriterionBreakdown[]>;
  rows: StandingRow[];
}

export interface CriterionBreakdown {
  id: string;
  name: string;
  description: string;
  /** KPI measure group key, e.g. attendance / delivery. */
  measure_group?: string;
  points_each: string;
  total: string;
  entries: Array<{
    id: string;
    fixture_id: string;
    quantity: string;
    awarded: string;
    note: string;
    created_at: string;
    occurred_at?: string | null;
    review_status?: string;
    evidence_url?: string;
    evidence_media_url?: string;
  }>;
}

export interface KpiGroupShare {
  key: string;
  label: string;
  points: number;
  pct: number;
}

export interface KpiTimelineEntry {
  id: string;
  fixtureId: string;
  criterionId: string;
  criterion: string;
  group: string;
  groupLabel: string;
  quantity: string;
  pointsEach: string;
  awarded: string;
  note: string;
  at: string;
  evidenceUrl?: string;
}

export interface ScoreAssistEntry {
  id: string;
  fixture_id: string;
  participant_id: string;
  participant_name: string;
  criterion: string;
  description: string;
  quantity: string;
  awarded: string;
  note: string;
  created_at: string;
  review_status?: 'approved' | 'pending' | 'rejected';
  evidence_url?: string;
  evidence_media_id?: string | null;
  evidence_media_url?: string;
}

export interface MediaAsset {
  id: string;
  kind: 'image' | 'video' | 'audio';
  status: 'pending' | 'processing' | 'ready' | 'failed';
  caption: string;
  url: string;
  playback_url: string;
  thumbnail_url: string;
  duration_seconds: number | null;
  width: number | null;
  height: number | null;
  content_type: string;
  size_bytes: number | null;
  created_at: string;
  ready_at: string | null;
}

export interface UploadTarget {
  media_asset: MediaAsset;
  upload_url: string;
  method: string;
  headers?: Record<string, string>;
  storage_key?: string;
  expires_in?: number;
}

export interface PostMedia {
  id: string;
  media_asset: MediaAsset;
  display_order: number;
}

export type PostKind = 'profile' | 'competition' | 'live';

export interface Post {
  id: string;
  kind?: PostKind;
  competition: string;
  competition_name?: string;
  competition_logo_url?: string;
  competition_sport?: string;
  author: UserSummary;
  body: string;
  fixture: string | null;
  fixture_label?: string | null;
  scoreline?: string | null;
  participant: string | null;
  is_pinned: boolean;
  is_announcement: boolean;
  media: PostMedia[];
  comment_count: number;
  reaction_count: number;
  my_reaction: ReactionKind | null;
  created_at: string;
  updated_at: string;
}

export interface Comment {
  id: string;
  author: UserSummary;
  parent: string | null;
  body: string;
  media: PostMedia[];
  reply_count: number;
  reaction_count: number;
  my_reaction: ReactionKind | null;
  created_at: string;
  updated_at: string;
}

export interface ReactionResult {
  my_reaction: ReactionKind | null;
  reaction_count: number;
}

export type PresetKind = 'sport' | 'work' | 'home' | 'community' | 'custom';

export type TableMode = 'points' | 'head_to_head';

export interface Preset {
  key: string;
  label: string;
  icon?: string;
  description?: string;
  sport: string;
  kind?: PresetKind;
  /** Create-page section, for example ball or olympic. Empty for Custom, KPIs and cleaning. */
  group?: string;
  group_label?: string;
  format: CompetitionFormat;
  formats_allowed?: string[];
  contest_type?: 'head_to_head' | 'accumulation';
  accumulation_ranking?: 'highest_first' | 'lowest_first' | null;
  participant_type?: 'team' | 'individual' | 'pair' | 'combination';
  table_mode?: TableMode;
  scoring_locked?: boolean;
  locked?: boolean;
  scoring_categories: Array<{
    name: string;
    code: string;
    points: string;
    affects_score: boolean;
    description?: string;
    measure_group?: string;
    max_points_per_award?: string | number | null;
  }>;
  /** KPI boards: Attendance, Delivery, … for grouping measures. */
  measure_groups?: MeasureGroupOption[];
  rules: Array<{ name: string; description: string }>;
  result_type?: string | null;
  /** Presets that let the owner pick how many periods a match has. */
  unit_count_options?: { unit: string; options: number[]; default?: number };
  team_sheet?: TeamSheet;
  /** Separate category of the same sport, for example women. */
  category?: string;
  /** Setup groups variants of one sport under a single card. */
  family?: string;
  variant?: string;
  family_label?: string;
  variant_label?: string;
  /** Extra tokens the create-page search matches, e.g. soccer + football. */
  search_aliases?: string[];
  /** How many competitions already use this preset. Create sorts popular first. */
  competitions?: number;
  league_points?: Record<string, number>;
  table_bonus?: TableBonus;
  tile_set?: string;
  /** Scrabble word challenge: csw or twl. */
  scrabble_dictionary?: string;
  dictionaries?: Array<{ key: string; label: string }>;
  /** Custom-kind starting point: contest settings and suggested scoring stages. */
  recipe?: PresetRecipe | null;
}

export interface PresetRecipe {
  settings: Record<string, unknown>;
  stages: Array<{
    name: string;
    mode: ScoringStageMode;
    weight?: number;
    advances_count?: number;
    blind?: boolean;
    scorecard?: ScorecardItem[];
  }>;
}

export interface TeamSheet {
  starters?: number;
  min_on_field?: number;
  min_squad?: number;
  bench_max?: number;
  max_substitutions?: number;
  rolling_substitutions?: boolean;
}

export function teamSheetOf(competition: {
  settings_json?: Record<string, unknown>;
}): TeamSheet | null {
  const raw = competition.settings_json?.['team_sheet'];
  if (!raw || typeof raw !== 'object') return null;
  return raw as TeamSheet;
}

/** Fewest players a team needs for this competition. Picked players must accept; drafted players count at once. */
export function squadSizeOf(competition: {
  settings_json?: Record<string, unknown>;
}): number {
  const sheet = teamSheetOf(competition);
  const minimum = Number(sheet?.min_squad);
  if (minimum > 0) return minimum;
  const starters = Number(sheet?.starters);
  if (starters > 0) return starters;
  // Custom / non-sport boards have no team sheet — do not invent a sport squad size.
  return 0;
}

/** A Fair Measure Kids family board. */
export function isKidsBoard(competition: { settings_json?: Record<string, unknown> }): boolean {
  const settings = competition.settings_json ?? {};
  return settings['preset'] === 'kids' || Boolean(settings['kids']);
}

/** A Clean & Proud Challenge. It has its own screens in place of the match table. */
export function isCleanupChallenge(competition: { settings_json?: Record<string, unknown> }): boolean {
  return competition.settings_json?.['preset'] === 'clean_and_proud';
}

/** Workplace KPI Challenge with ledger, clock-in, approvals and milestones. */
export function isWorkplaceKpi(competition: { settings_json?: Record<string, unknown> }): boolean {
  return competition.settings_json?.['preset'] === 'workplace_kpi';
}

/**
 * Family boards show each child's own diagrams instead of a table, so siblings are
 * not ranked against each other, unless a parent has turned comparison on.
 */
export function kidsHidesRanking(competition: {
  settings_json?: Record<string, unknown>;
}): boolean {
  if (!isKidsBoard(competition)) return false;
  const kids = competition.settings_json?.['kids'];
  return !(kids && typeof kids === 'object' && (kids as Record<string, unknown>)['sibling_compare'] === true);
}

/** Ranked by accumulated score, not head-to-head match results. */
export function isPointsTable(competition: {
  settings_json?: Record<string, unknown>;
  points_policy?: Pick<PointsPolicy, 'win_points' | 'draw_points' | 'loss_points'>;
}): boolean {
  const basis = competition.settings_json?.['scoring_basis'];
  if (basis === 'criteria') return true;
  if (basis === 'results') return false;
  const mode = competition.settings_json?.['table_mode'];
  if (mode === 'points') return true;
  if (mode === 'head_to_head') return false;
  const policy = competition.points_policy;
  if (!policy) return false;
  return (
    Number(policy.win_points) === 0 &&
    Number(policy.draw_points) === 0 &&
    Number(policy.loss_points) === 0
  );
}

/** Knockout/cup tabs are for fixture leagues — not KPI / points boards. */
export function showsCup(competition: {
  format?: string;
  settings_json?: Record<string, unknown>;
  points_policy?: Pick<PointsPolicy, 'win_points' | 'draw_points' | 'loss_points'>;
} | null | undefined): boolean {
  if (!competition) return false;
  if (
    isKpiBoard(competition) ||
    isCleanupChallenge(competition) ||
    isPointsTable(competition) ||
    kidsHidesRanking(competition)
  ) {
    return false;
  }
  const format = competition.format;
  return format === 'league' || format === 'league_knockout' || format === 'group_knockout';
}

/** Custom points boards that score every entrant on one criterion in a round. */
export function scoresAllOnCriterion(competition: {
  settings_json?: Record<string, unknown>;
}): boolean {
  return competition.settings_json?.['score_all_on_criterion'] === true;
}

/** Custom points boards where people vote to accumulate criterion points. */
export function pointsByVoting(competition: {
  settings_json?: Record<string, unknown>;
}): boolean {
  return competition.settings_json?.['points_by_voting'] === true;
}

/** Partnership / public-programme framing for a competition. */
export type CompetitionProgramme =
  | ''
  | 'corporate'
  | 'government'
  | 'national_provincial';

export function competitionProgramme(competition: {
  settings_json?: Record<string, unknown>;
}): CompetitionProgramme {
  const raw = competition.settings_json?.['programme'];
  if (raw === 'corporate' || raw === 'government' || raw === 'national_provincial') return raw;
  return '';
}

/** A named, recurring points milestone (fires every `interval` points). */
export interface PointsMilestoneDef {
  id: string;
  name: string;
  interval: number;
}

/**
 * Named recurring milestones for custom criteria boards.
 * Migrates legacy `points_milestone_interval` into one “Milestone” entry.
 */
export function pointsMilestones(competition: {
  settings_json?: Record<string, unknown>;
}): PointsMilestoneDef[] {
  const settings = competition.settings_json ?? {};
  const raw = settings['points_milestones'];
  if (Array.isArray(raw) && raw.length) {
    const out: PointsMilestoneDef[] = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const row = item as Record<string, unknown>;
      const name = String(row['name'] ?? '').trim();
      const interval = Math.floor(Number(row['interval']));
      if (!name || !Number.isFinite(interval) || interval < 1) continue;
      const id = String(row['id'] ?? '').trim() || `ms-${out.length + 1}`;
      out.push({ id, name, interval: Math.min(100_000, interval) });
    }
    if (out.length) return out;
  }
  const legacy = settings['points_milestone_interval'];
  const value = typeof legacy === 'number' ? legacy : Number(legacy);
  if (!Number.isFinite(value) || value < 1) return [];
  return [{ id: 'legacy', name: 'Milestone', interval: Math.min(100_000, Math.floor(value)) }];
}

/** @deprecated Prefer pointsMilestones — smallest interval, or null when off. */
export function pointsMilestoneInterval(competition: {
  settings_json?: Record<string, unknown>;
}): number | null {
  const items = pointsMilestones(competition);
  if (!items.length) return null;
  return Math.min(...items.map((item) => item.interval));
}

/** One named milestone with every mark reached so far from a points total. */
export interface ReachedMilestone {
  id: string;
  name: string;
  interval: number;
  count: number;
  latest: number;
  marks: number[];
}

/** Which recurring milestones a points total has already crossed. */
export function reachedMilestones(
  points: number | string,
  defs: PointsMilestoneDef[],
): ReachedMilestone[] {
  const total = Math.floor(Number(points));
  if (!Number.isFinite(total) || total < 1 || !defs.length) return [];
  const out: ReachedMilestone[] = [];
  for (const def of defs) {
    const interval = def.interval;
    if (interval < 1) continue;
    const count = Math.floor(total / interval);
    if (count < 1) continue;
    const marks = Array.from({ length: count }, (_, index) => (index + 1) * interval);
    out.push({
      id: def.id,
      name: def.name,
      interval,
      count,
      latest: marks[marks.length - 1],
      marks,
    });
  }
  return out;
}

/** One milestone crossing returned after scoring or closing a vote round. */
export interface PointsMilestoneHit {
  participant_id: string;
  participant_name: string;
  milestone_id?: string;
  milestone_name?: string;
  milestone: number;
  points: string;
  interval: number;
}

/**
 * Competition default for vote tallies: `visible` (live) or
 * `secret` (hidden until close). Admins may override per round when opening one.
 */
export function votingVisibility(competition: {
  settings_json?: Record<string, unknown>;
}): 'secret' | 'visible' {
  return competition.settings_json?.['voting_visibility'] === 'visible' ? 'visible' : 'secret';
}

/**
 * Who may cast a ballot. Private competitions always behave as `members`.
 * `public` means any signed-in user who can see the competition.
 */
export function votingOpenTo(competition: {
  is_private?: boolean;
  settings_json?: Record<string, unknown>;
}): 'members' | 'public' {
  if (competition.is_private) return 'members';
  return competition.settings_json?.['voting_open_to'] === 'public' ? 'public' : 'members';
}

/** Per-round vote budget for each member (defaults to 1). */
export function votesPerMember(competition: {
  settings_json?: Record<string, unknown>;
}): number {
  const raw = competition.settings_json?.['votes_per_member'];
  const value = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(value) || value < 1) return 1;
  return Math.min(100, Math.floor(value));
}

/**
 * Optional ceiling on points from one criterion award.
 *
 * Prefers the criterion's own rule. When unset, falls back to a legacy
 * competition-wide setting. `null` means unlimited (original scoring).
 */
export function maxPointsPerAward(
  competition: { settings_json?: Record<string, unknown> },
  category?: { max_points_per_award?: string | number | null } | null,
): number | null {
  const fromCategory = category?.max_points_per_award;
  if (fromCategory !== undefined && fromCategory !== null && fromCategory !== '') {
    const value = typeof fromCategory === 'number' ? fromCategory : Number(fromCategory);
    if (Number.isFinite(value) && value > 0) return value;
  }
  const raw = competition.settings_json?.['max_points_per_award'];
  if (raw === undefined || raw === null || raw === '') return null;
  const value = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(value) || value <= 0) return null;
  return value;
}

/** Voting boards where the table total is vote count (1 point per vote). */
export function accumulatesAsVoteCount(competition: {
  settings_json?: Record<string, unknown>;
}): boolean {
  return (
    pointsByVoting(competition) &&
    competition.settings_json?.['accumulate_as_vote_count'] === true
  );
}

export interface VotingRoundTally {
  participant_id: string;
  participant_name: string;
  votes: number;
  /** Entry-targeted ballots: how this entrant's votes split across entries. */
  entries?: Array<{ entry_id: string; title: string; label: string; votes: number }>;
}

export interface VotingAllocation {
  participant_id: string;
  participant_name: string;
  entry_id?: string;
  entry_title?: string;
  votes: number;
}

export interface VotingRound {
  id: string;
  competition_id: string;
  /** Set when this ballot belongs to a vote stage. */
  scoring_stage_id?: string | null;
  scoring_stage_name?: string | null;
  /** What voters pick: submissions or entrants. */
  targets?: 'entries' | 'entrants';
  /** Stage ballots: only these entrants went through. Null means everyone. */
  eligible_participant_ids?: string[] | null;
  category_id: string;
  category_name: string;
  category_points: string;
  title: string;
  status: 'open' | 'closed' | string;
  visibility: 'secret' | 'visible' | string;
  note: string;
  created_at: string;
  closed_at: string | null;
  votes_per_member?: number;
  vote_count: number;
  my_votes?: VotingAllocation[];
  votes_used?: number;
  votes_remaining?: number;
  /** Vote-only board: one competition-wide ballot. */
  vote_only?: boolean;
  /** True once this voter may no longer cast (round or competition lock). */
  ballot_locked?: boolean;
  /** Vote-only: voter already used their competition ballot. */
  competition_ballot_cast?: boolean;
  my_vote: { participant_id: string; participant_name: string } | null;
  tallies: VotingRoundTally[] | null;
  tallies_hidden: boolean;
  /** Present when closing a round crossed one or more points milestones. */
  milestones?: PointsMilestoneHit[];
}

// --- Staged custom contests ---------------------------------------------------

export type ScoringStageMode = 'criteria' | 'vote' | 'panel' | 'matches';
export type ScoringStageStatus = 'upcoming' | 'open' | 'closed';
export type JudgeRollup = 'mean' | 'sum' | 'trimmed';
export type EntryType = 'none' | 'image' | 'video' | 'audio' | 'text' | 'link';
export type EntryStatus = 'pending' | 'approved' | 'rejected' | 'disqualified';

export interface ScorecardItem {
  key?: string;
  label: string;
  min: number;
  max: number;
  weight: number;
  comment?: boolean;
}

export interface StageVoting {
  votes_per_member?: number;
  visibility?: 'secret' | 'visible';
  open_to?: 'members' | 'public';
}

export interface JudgingProgress {
  targets: number;
  judges: number;
  expected: number;
  submitted: number;
  complete: boolean;
  per_judge: Record<string, number>;
}

export interface ScoringStage {
  id: string;
  name: string;
  display_order: number;
  mode: ScoringStageMode;
  status: ScoringStageStatus;
  weight: string;
  advances_count: number;
  categories: string[];
  criteria_weights: Record<string, number>;
  voting: StageVoting;
  scorecard: ScorecardItem[];
  rollup: JudgeRollup;
  blind: boolean;
  hide_judges: boolean;
  fixture_stage: string | null;
  advanced_participant_ids: string[];
  opened_at: string | null;
  closed_at: string | null;
  judges: Array<{ user_id: string; display_name: string }>;
  is_judge: boolean;
  progress: JudgingProgress | null;
  voting_round_count: number;
}

export interface ContestEntry {
  id: string;
  number: number;
  /** Stable anonymous label, e.g. Entry B. */
  label: string;
  /** Null when the viewer judges a blind stage. */
  participant: string | null;
  participant_name: string | null;
  kind: Exclude<EntryType, 'none'>;
  title: string;
  description: string;
  media: string | null;
  media_url: string;
  thumbnail_url: string;
  media_status: MediaAsset['status'] | null;
  text_body: string;
  link_url: string;
  status: EntryStatus;
  moderation_note: string;
  moderated_at: string | null;
  is_mine: boolean;
  /** Admins only. */
  vote_count: number | null;
  created_at: string;
  updated_at: string;
}

export interface EntryRules {
  entry_type: EntryType;
  entries_per_entrant: number;
  entry_deadline: string | null;
  moderation: boolean;
  locked_reason: string | null;
  can_submit: boolean;
  my_participants: Array<{ id: string; name: string }>;
  blind: boolean;
}

export interface ScorecardTarget {
  target_id: string;
  entry_id: string | null;
  label: string;
  title: string;
  description: string;
  kind: string;
  media_url: string;
  thumbnail_url: string;
  text_body: string;
  link_url: string;
  participant_id: string | null;
  participant_name: string | null;
  my_card: JudgeCard | null;
}

export interface JudgeCard {
  marks: Record<string, number>;
  comments: Record<string, string>;
  comment: string;
  updated_at: string;
}

export interface StageScorecards {
  stage_id: string;
  status: ScoringStageStatus;
  blind: boolean;
  scorecard: ScorecardItem[];
  rollup: JudgeRollup;
  is_judge: boolean;
  targets: ScorecardTarget[];
  progress: JudgingProgress;
  /** Admins only: every judge's card. */
  cards?: Array<JudgeCard & {
    judge_id: string;
    judge_name: string;
    target_id: string;
    participant_name: string;
    percent: string;
  }>;
}

export interface StageOverride {
  id: string;
  participant_id: string;
  participant_name: string;
  percent: string | null;
  previous_percent: string | null;
  note: string;
  created_by: string;
  created_at: string;
}

export interface ContestStageSummary {
  key: string;
  id: string | null;
  name: string;
  mode: ScoringStageMode;
  status: ScoringStageStatus;
  weight: string;
  /** Weight scaled to 100% across stages. */
  share: string;
  withheld: boolean;
  complete: boolean;
}

export interface ContestStageSplit {
  stage: string;
  eligible: boolean;
  percent: string | null;
  contribution: string | null;
  raw: string | null;
  detail: Record<string, unknown>;
}

export interface ContestResultRow {
  position: number;
  participant_id: string;
  participant_name: string;
  logo_url: string;
  score: string;
  stages: ContestStageSplit[];
}

export interface ContestResults {
  competition_id: string;
  staged: boolean;
  /** Built from blend_weights on a board without saved stages. */
  implicit: boolean;
  preview: boolean;
  formula: string;
  stages: ContestStageSummary[];
  rows: ContestResultRow[];
}

/** Fantasy picks a squad from club rosters. Only team-sport leagues have those. */
export function showsFantasy(competition: {
  settings_json?: Record<string, unknown>;
  scoring_basis?: 'results' | 'criteria';
  points_policy?: Pick<PointsPolicy, 'win_points' | 'draw_points' | 'loss_points'>;
}): boolean {
  const type = String(competition.settings_json?.['participant_type'] ?? 'team');
  if (type !== 'team') return false;
  if (competition.scoring_basis === 'criteria') return false;
  return !isPointsTable(competition);
}

export function tableBonusOf(competition: {
  settings_json?: Record<string, unknown>;
}): TableBonus | null {
  const raw = competition.settings_json?.['table_bonus'];
  if (!raw || typeof raw !== 'object') return null;
  return raw as TableBonus;
}

/** VS table awards extra points from scoring or from the winning/losing margin. */
export function tableBonusEnabled(competition: {
  settings_json?: Record<string, unknown>;
  points_policy?: Pick<PointsPolicy, 'bonus_win_margin' | 'bonus_loss_margin'>;
}): boolean {
  const bonus = tableBonusOf(competition);
  if (bonus && 'enabled' in bonus) return !!bonus.enabled;
  const policy = competition.points_policy;
  return policy?.bonus_win_margin != null || policy?.bonus_loss_margin != null;
}

export function isScoringLocked(competition: {
  status?: string;
  settings_json?: Record<string, unknown>;
}): boolean {
  const settings = competition.settings_json ?? {};
  const preset = settings['preset'];
  // KPI boards keep scoring editable so organisers can add custom measures.
  if (preset === 'kpi' || preset === 'workplace_kpi') return false;
  if (settings['lock_when_started'] === true) {
    return !!competition.status && competition.status !== 'draft';
  }
  return settings['scoring_locked'] === true;
}

export function isPointsPreset(preset: Pick<Preset, 'kind' | 'table_mode' | 'key'> | null): boolean {
  if (!preset) return true; // blank custom path
  if (preset.table_mode === 'points') return true;
  if (preset.table_mode === 'head_to_head') return false;
  const kind = preset.kind ?? (preset.key === 'kpi' ? 'work' : preset.key === 'cleaning' ? 'home' : preset.key === 'custom' ? 'custom' : 'sport');
  return kind === 'work' || kind === 'home' || kind === 'custom';
}

export type FantasySlot = 'GKP' | 'DEF' | 'MID' | 'FWD';

export interface FantasyRules {
  budget: string;
  squad_size: number;
  starters: number;
  max_per_club: number;
  slots: Array<{ key: FantasySlot; label: string; count: number }>;
  formations: string[];
  scoring: Array<{ label: string; points: string }>;
}

export interface FantasyPlayer extends AvailabilityInfo {
  id: string;
  name: string;
  number: number | null;
  position: string;
  slot: FantasySlot;
  slots?: FantasySlot[];
  team_id: string;
  team_name: string;
  team_short: string;
  user_id: string | null;
  /** In millions of rands: the current value, or what was paid for a saved pick. */
  price: string;
  value?: string;
  value_change?: string;
  points: string;
  event_points: string;
  pick_id?: string;
  is_starter?: boolean;
  is_captain?: boolean;
  is_vice?: boolean;
  bench_order?: number;
}

export interface FantasyTeam {
  id: string;
  name: string;
  manager: UserSummary;
  complete: boolean;
  budget_used: string;
  budget_remaining: string;
  squad_value?: string;
  points: string;
  event_points: string;
  formation: string;
  picks: FantasyPlayer[];
  rank?: number;
  managers?: number;
}

export interface FantasyStandingRow {
  rank: number;
  team_id: string;
  name: string;
  manager: UserSummary;
  complete: boolean;
  points: string;
  event_points: string;
}

export interface FantasyOverview {
  rules: FantasyRules;
  player_count: number;
  team: FantasyTeam | null;
  standings: FantasyStandingRow[];
  valid_formations: string[];
}

export interface ApiError {
  error: {
    code: string;
    message: string;
    detail?: unknown;
  };
}

export interface NextSeasonRequest {
  kind: 'season' | 'knockout';
  starts_on: string;
  kickoff?: string;
  weekdays?: number[];
  minutes_between_fixtures?: number;
  double_round?: boolean;
  location?: string;
  advance?: number;
}

export interface NextSeasonResponse {
  stage: Stage;
  fixtures: Fixture[];
  competition: CompetitionDetail;
}

export type MarketingAudience = 'corporate' | 'government' | 'general';
export type MarketingSlot = 'feature' | 'banner' | 'logo';

export interface MarketingPlacement {
  id: string;
  audience: MarketingAudience;
  slot: MarketingSlot;
  name: string;
  tagline: string;
  body: string;
  cta_label: string;
  cta_url: string;
  logo_url: string;
  /** Wide photo for the rotating sponsor showcase. */
  image_url?: string;
  display_order: number;
}

export interface MarketingEnquiry {
  kind?: 'partnership' | 'contact';
  audience?: 'corporate' | 'government' | 'general';
  organisation: string;
  contact_name: string;
  email: string;
  phone?: string;
  message: string;
}

export interface GenerateFixturesRequest {
  method: 'round_robin' | 'knockout' | 'league_knockout';
  participant_ids?: string[];
  stage_id?: string | null;
  /** Required when generating fixtures; omitted when the competition already has a start date. */
  starts_on?: string;
  /** Optional season/window end; required when randomising match days. */
  ends_on?: string;
  weekdays?: number[];
  kickoff?: string;
  /** Random timing: latest kick-off. Earliest is `kickoff`. */
  kickoff_latest?: string;
  /** Spread fixtures randomly inside the date and time window. */
  randomise_times?: boolean;
  minutes_between_fixtures?: number;
  double_round?: boolean;
  location?: string;
  replace_existing?: boolean;
  cup_every_league_rounds?: number;
  cups?: string[];
}

export interface AiEventSuggestion {
  id: string;
  event_type: string;
  timestamp_seconds: string;
  clip_url: string;
  confidence: string;
  status: 'pending' | 'accepted' | 'rejected' | 'edited' | string;
  is_disciplinary: boolean;
  player_guess_id: string | null;
  team_side_id: string | null;
  provider?: string;
  match_event_id?: string | null;
}

export type VisibilityCheckoutKind = 'private' | 'landing';

export interface BillingConfig {
  enabled: boolean;
  public_key: string;
  currency: string;
  private_cents: number;
  landing_cents: number;
  gateway: string;
  stub?: boolean;
}

export interface VisibilityCheckout {
  id: string;
  competition: string;
  kind: VisibilityCheckoutKind;
  amount_cents: number;
  currency: string;
  reference: string;
  status: 'pending' | 'paid' | 'failed' | 'abandoned';
  authorization_url: string;
  paid_at: string | null;
  created_at: string;
  public_key?: string;
  email?: string;
  access_code?: string;
  stub?: boolean;
}
