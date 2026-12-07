export interface WorkplaceChallenge {
  id: string;
  competition_id: string;
  name: string;
  organisation: string;
  departments: string[];
  season: string;
  checkpoint: string;
  starts_on: string | null;
  ends_on: string | null;
  mode: string;
  prizes: unknown[];
  hours_weekly_cap: number;
  shoutout_giver_weekly_limit: number;
  leaderboard_mode: 'all' | 'top10' | 'hidden';
  workday_start: string | null;
  workday_end: string | null;
  office_qr_token: string;
}

export interface WorkplaceCriterion {
  id: string;
  key: string;
  name: string;
  description: string;
  icon: string;
  scoring_type: string;
  points: number | string;
  unit: string;
  period_limit: number | string | null;
  period: string;
  evidence: string;
  logged_by: string[];
  deduction: boolean;
  is_active: boolean;
  is_archived: boolean;
  bands: Array<{ min: number; max: number; points: number }>;
  category?: string;
  category_key?: string;
  category_name?: string;
}

export interface WorkplaceCategory {
  id: string;
  key: string;
  name: string;
  description: string;
  icon: string;
  display_order: number;
  is_active: boolean;
  criteria: WorkplaceCriterion[];
}

export interface WorkplaceMilestone {
  id: string;
  key: string;
  name: string;
  points: number;
  reward: string;
  icon: string;
  for_team: boolean;
  is_active: boolean;
}

export interface WorkplaceHome {
  challenge: WorkplaceChallenge;
  categories: WorkplaceCategory[];
  milestones: WorkplaceMilestone[];
  badges: Array<{ id: string; key: string; name: string; icon: string; description: string }>;
}

export interface WorkplaceDashboard {
  participant: { id: string; name: string };
  total: number;
  categories: Array<{ key: string; name: string; icon: string; points: number }>;
  next_milestone: { key: string; name: string; points: number; reward: string } | null;
  progress_pct: number;
  milestones_earned: Array<{
    key: string;
    name: string;
    points: number;
    reward: string;
    celebrated: boolean;
  }>;
  badges: Array<{ key: string; name: string; icon: string; description: string }>;
  recent: Array<{
    id: string;
    criterion: string;
    category: string;
    points: number;
    status: string;
    created_at: string;
    note: string;
  }>;
}

export interface WorkplaceEntry {
  id: string;
  participant: string;
  participant_name: string;
  criterion: string;
  criterion_name: string;
  category_name: string;
  quantity: number | string;
  points: number | string;
  status: string;
  note: string;
  evidence_url: string;
  created_at: string;
}

export interface WorkplaceLeaderboard {
  mode: string;
  rows: Array<{ participant_id: string; name: string; points: number }>;
}

export interface WorkplaceReport {
  people: Array<{ participant_id: string; name: string; points: number }>;
  categories: Array<{ key: string; name: string; points: number }>;
  milestones: Array<{ name: string; points: number; count: number }>;
  attendance: Record<string, number>;
}

export interface WorkplaceClockState {
  workday_start: string | null;
  workday_end: string | null;
  office_qr_token: string;
  participant_id: string | null;
  events: Array<{ id: string; kind: string; at: string; source: string }>;
}
