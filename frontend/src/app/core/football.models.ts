/** Shapes returned by /api/v1/football. The provider is never called from here. */

export interface FootballStatus {
  configured: boolean;
  coming_soon: boolean;
  show_logos: boolean;
  attribution: string;
  live_poll_seconds: number;
}

export interface LeagueCard {
  id: string;
  name: string;
  country: string;
  country_code: string;
  region: string;
  kind: string;
  featured: boolean;
  logo_url: string | null;
  initials: string;
  current_season: number | null;
  following: boolean;
  last_updated: string | null;
}

export interface TeamCard {
  id: string;
  name: string;
  code: string;
  country: string;
  logo_url: string | null;
  initials: string;
  venue: string;
  following: boolean;
  last_updated: string | null;
}

export interface FixtureSide extends TeamCard {
  score: number | null;
}

export interface FixtureCard {
  id: string;
  league_id: string;
  league_name: string;
  season: number;
  kickoff: string | null;
  status: string;
  status_label: string;
  elapsed: number | null;
  venue: string;
  round: string;
  home: FixtureSide;
  away: FixtureSide;
  last_updated: string | null;
}

export interface StandingCard {
  rank: number;
  team: TeamCard;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goals_for: number;
  goals_against: number;
  goal_diff: number;
  points: number;
  form: string;
  group: string;
}

export interface ScorerCard {
  rank: number;
  player_name: string;
  team: TeamCard | null;
  goals: number;
  assists: number | null;
  appearances: number | null;
  position: string;
}

export interface PslBlock {
  league: LeagueCard;
  live: FixtureCard[];
  next_fixtures: FixtureCard[];
  recent_results?: FixtureCard[];
  table: StandingCard[];
  /** Season year the table rows belong to (may lag provider current on free plans). */
  table_season?: number | null;
  last_updated: string | null;
}

export interface FootballHome extends FootballStatus {
  psl: PslBlock | null;
  south_africa: LeagueCard[];
  africa: LeagueCard[];
  global: LeagueCard[];
  following: { leagues: LeagueCard[]; teams: TeamCard[] };
}

export interface FootballSearch extends FootballStatus {
  query: string;
  region: string;
  leagues: LeagueCard[];
  teams: TeamCard[];
}

export interface LeagueDetail extends FootballStatus {
  league: LeagueCard;
  stale: boolean;
  notice: string;
  last_updated: string | null;
}

export interface FixtureList {
  results: FixtureCard[];
  last_updated: string | null;
  attribution: string;
}

export interface StandingList {
  results: StandingCard[];
  last_updated: string | null;
  attribution: string;
}

export interface ScorerList {
  results: ScorerCard[];
  last_updated: string | null;
  attribution: string;
}

export interface MatchEvent {
  minute: number | null;
  extra: number | null;
  kind: string;
  detail: string;
  team_id: string | null;
  player_name: string;
  assist_name: string;
}

export interface LineupPlayer {
  name: string;
  number: number | null;
  position: string;
}

export interface MatchLineup {
  team: TeamCard;
  formation: string;
  coach: string;
  starters: LineupPlayer[];
  substitutes: LineupPlayer[];
}

export interface MatchDetail extends FootballStatus {
  match: FixtureCard;
  events: MatchEvent[];
  lineups: MatchLineup[];
  notice: string;
  last_updated: string | null;
}

export interface TeamPosition {
  league_id: string;
  league_name: string;
  rank: number;
  points: number;
  played: number;
}

export interface SquadPlayer {
  name: string;
  number: number | null;
  position: string;
  age: number | null;
}

export interface TeamDetail extends FootballStatus {
  team: TeamCard;
  next_match: FixtureCard | null;
  results: FixtureCard[];
  form: string[];
  position: TeamPosition | null;
  squad: SquadPlayer[];
  last_updated: string | null;
}

export interface FootballNote {
  id: string;
  kind: string;
  title: string;
  body: string;
  created_at: string | null;
  read_at: string | null;
  match_id: string | null;
  path: string | null;
}

export interface FootballUpdates extends FootballStatus {
  live: FixtureCard[];
  upcoming: FixtureCard[];
  results: FixtureCard[];
  notifications: FootballNote[];
}

export interface FollowList {
  leagues: LeagueCard[];
  teams: TeamCard[];
}
