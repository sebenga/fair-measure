export interface KidsLevel {
  key: string;
  label: string;
  min_points: number;
}

export interface KidsChild {
  id: string;
  participant_id: string;
  user_id?: string | null;
  avatar_url?: string;
  has_profile?: boolean;
  name: string;
  age?: number | null;
  grade?: string;
  weekly_goal?: Record<string, unknown>;
  streak_days?: number;
  lifetime_points?: string | number;
  level_key?: string;
  has_pin?: boolean;
  pin_kind?: string;
  device_lock?: boolean;
  language?: string;
  created_at?: string;
}

export interface KidsMeasure {
  id: string;
  meta_id: string;
  name: string;
  code: string;
  points: string | number;
  description: string;
  measure_category: string;
  frequency: 'once' | 'daily' | 'weekly' | 'each' | string;
  archived: boolean;
  max_per_day?: number;
  cooldown_minutes?: number;
  effort_tier?: string;
  definition?: string;
  evidence?: 'none' | 'note' | 'parent_witnessed' | string;
  child_label?: string;
  icon?: string;
  exclusive_group?: string;
  child_ids?: string[] | null;
  preset_version?: number | null;
  parent_edited?: boolean;
  track?: 'home' | 'school';
  school_spoke?: string;
  phase?: string;
  max_per_week?: number | null;
  max_per_month?: number | null;
  assessment_window?: boolean;
  holiday_only?: boolean;
  no_cost_alternative?: string;
}

export interface KidsTask {
  category_id: string;
  code: string;
  name: string;
  points: string;
  description: string;
  measure_category: string;
  frequency: string;
  done: boolean;
  tick_status: string | null;
  tick_id: string | null;
  child_label?: string;
  icon?: string;
  definition?: string;
  evidence?: string;
  done_count?: number;
  max_per_day?: number;
  cooldown_until?: string | null;
  blocked?: boolean;
  note?: string;
  review_reason?: string;
  track?: 'home' | 'school';
  school_spoke?: string;
  no_cost_alternative?: string;
  approved_by?: string;
  witness_label?: string;
  excused?: boolean;
}

export interface KidsTick {
  id: string;
  child_id: string;
  child_name: string;
  category_id: string;
  category_name: string;
  points: string | number;
  note: string;
  status: string;
  created_at: string;
  reviewed_at?: string | null;
  review_reason?: string;
  frequency?: string;
  ordinal_today?: number;
  reviewed_by_name?: string;
  approved_by?: string;
  witness_label?: string;
  currency?: string;
  track?: string;
}

export interface KidsReward {
  id: string;
  name: string;
  description: string;
  cost: string | number;
  kind: string;
  active: boolean;
  display_order: number;
  max_per_week?: number | null;
  saving_goal?: boolean;
}

export interface KidsRedemption {
  id: string;
  child_id: string;
  child_name: string;
  reward_id: string;
  reward_name: string;
  cost: string | number;
  status: string;
  note: string;
  points_spent: string | number;
  created_at: string;
  reviewed_at?: string | null;
}

export interface KidsCelebrate {
  awarded: string;
  level: KidsLevel;
  level_up: boolean;
  streak_days: number;
  badges: Array<{ key: string; name: string; icon: string }>;
  count?: number;
  measure?: string;
  measures?: string[];
  witness_label?: string;
}

/** One slice of a child's growth wheel, measured against their own weekly target. */
export interface KidsWheelSlice {
  key: string;
  label: string;
  points: string;
  target?: string;
  percent: number;
  expected_points?: string;
  sessions?: number;
}

export interface KidsLevelProgress {
  /** 1-based position of the current level. */
  number: number;
  next: KidsLevel | null;
  points_to_next: string;
  progress: number;
}

export interface KidsDashboard {
  child_id: string;
  participant_id: string;
  user_id?: string | null;
  avatar_url?: string;
  has_profile?: boolean;
  name: string;
  age?: number | null;
  grade?: string;
  balance: string;
  lifetime_points: string;
  level: KidsLevel;
  level_progress: KidsLevelProgress;
  /** Rewards this child has asked for and a parent has not answered yet. */
  pending_reward_ids: string[];
  streak_days: number;
  growth_wheel: KidsWheelSlice[];
  weekly_goal: {
    label: string;
    target_points: string;
    earned_points: string;
    progress: number;
    week_start: string;
    week_end: string;
    auto?: boolean;
    expected_income?: string;
    suggested?: string;
    warning?: string;
  };
  badges: Array<{ key: string; name: string; icon: string; earned_at: string }>;
  has_pin: boolean;
  band?: string;
  available?: string;
  expected_income?: string;
  streak_freeze_used?: boolean;
  pin_kind?: string;
  device_lock?: boolean;
  language?: string;
  celebrate?: KidsCelebrate | null;
  school_track?: boolean;
  school_wheel?: KidsWheelSlice[];
  school_phase?: SchoolPhase | null;
  school_streak_days?: number;
  school_in_term?: boolean;
  assessment_window?: boolean;
}

export interface KidsFamily {
  competition_id: string;
  name: string;
  settings: Record<string, unknown>;
  children: KidsDashboard[];
  pending_approvals: number;
  pending_redemptions: number;
  levels: KidsLevel[];
  band?: string;
  board_income?: string;
  term_prompt?: number | null;
  school_prompt?: SchoolTerm | null;
}

export interface KidsExamBand {
  id: string;
  label: string;
  min_percent: string | number;
  max_percent: string | number;
  points: string | number;
  display_order: number;
}

export interface KidsWeeklyReport {
  week_start: string;
  week_end: string;
  children: Array<{
    child_id: string;
    name: string;
    total_points: string;
    by_category: Record<string, string>;
    growth_wheel: KidsWheelSlice[];
    school_wheel?: KidsWheelSlice[];
    streak_days: number;
    level: KidsLevel;
    weekly_goal: KidsDashboard['weekly_goal'];
    suggestions: string[];
  }>;
}

export interface KidsCatalogueMeasure {
  key: string;
  label: string;
  value: number;
  category: string;
  frequency: string;
  definition: string;
  child_label: string;
  icon: string;
  effort_tier: string;
  evidence: string;
}

export interface KidsRewardIdea {
  name: string;
  cost: number;
  kind: string;
  max_per_week: number;
}

export interface KidsCatalogue {
  preset_version: number;
  band: string;
  effort_tiers: Array<{ key: string; label: string; min: number; max: number; effort: string }>;
  bands: Array<{
    key: string;
    label: string;
    min_age: number;
    max_age: number;
    measures: KidsCatalogueMeasure[];
    weekly_income: number;
  }>;
  templates: Array<{ key: string; label: string; measures: KidsCatalogueMeasure[] }>;
  optional_measures: KidsCatalogueMeasure[];
  reward_ideas: KidsRewardIdea[];
}

export interface KidsTermReport {
  term: number;
  label: string;
  term_start: string;
  term_end: string;
  children: Array<{
    child_id: string;
    name: string;
    marks: Array<{ subject: string; percent: string; taken_on: string; awarded: string }>;
    growth_wheel: KidsWheelSlice[];
    total_points: string;
    level: KidsLevel;
  }>;
}

export interface SchoolPhase {
  key: string;
  label: string;
  min_grade: number;
  max_grade: number;
}

export interface SchoolTerm {
  key: string;
  label: string;
  year: number;
  number: number;
  starts_on: string;
  ends_on: string;
}

export interface SchoolActivity {
  key: string;
  label: string;
  points: number;
  frequency: string;
  max_per_week: number | null;
  max_per_month: number | null;
  evidence: string;
  no_cost_alternative: string;
  chosen: boolean;
}

export interface SchoolTrack {
  school_track: boolean;
  phase: SchoolPhase;
  balance: {
    expected_points: number;
    balanced: boolean;
    effort_ok: boolean;
    spokes: Array<{
      key: string;
      label: string;
      expected_points: number;
      share: number;
      effort_share: number;
      balanced: boolean;
      effort_ok: boolean;
    }>;
  };
  extra_mural: SchoolActivity[];
  extra_mural_cap: number;
  term: SchoolTerm;
  in_term: boolean;
  terms: SchoolTerm[];
  assessment_window: boolean;
}

export interface SchoolWitness {
  id: string;
  role: string;
  role_label: string;
  label: string;
  name: string;
  email: string;
  subject: string;
  status: 'invited' | 'active' | 'revoked' | 'expired';
  expires_at: string;
  accepted_at: string | null;
}

export interface SupportFlag {
  id: string;
  kind: string;
  label: string;
  note: string;
  witness_label: string;
  created_at: string;
  resolved_at: string | null;
}

export interface WitnessActivity {
  witnesses: SchoolWitness[];
  activity: Array<{
    kind: 'tick' | 'excuse';
    id: string;
    witness_label: string;
    measure: string;
    note: string;
    status?: string;
    points?: string;
    review_reason?: string;
    can_retract?: boolean;
    day?: string;
    created_at: string;
  }>;
  flags: SupportFlag[];
}

export interface WitnessInvite {
  invite_id: string;
  code: string;
  url: string;
  expires_at: string;
}

export interface SchoolReport {
  child_id?: string;
  name?: string;
  child_first_name?: string;
  grade?: string;
  term: SchoolTerm;
  phase: SchoolPhase;
  spokes: KidsWheelSlice[];
  attendance: { days_present: number; days_expected: number; days_excused?: number; rate: number };
  extra_mural: Array<{ activity: string; sessions: number; points: string; witness?: string }>;
  marks: Array<{
    subject: string;
    mark: string;
    band: string;
    points: string;
    delta_vs_last_term: number | null;
  }>;
  witness_notes: Array<{ witness_label: string; note: string; created_at: string }>;
  highlights?: string[];
  growth_area: { spoke: string; label?: string; suggestion: string } | null;
  total_points?: string;
  flags?: SupportFlag[];
}

export interface WitnessChild {
  child_id: string;
  child_first_name: string;
  grade: string;
  phase: SchoolPhase;
  witness_label: string;
  role: string;
  expires_at: string;
}

export interface WitnessMeasure {
  id: string;
  name: string;
  definition: string;
  points: string;
  spoke: string;
  spoke_label: string;
  frequency: string;
  evidence: string;
  no_cost_alternative: string;
  assessment_window: boolean;
  active: boolean;
  done: boolean;
  excused: boolean;
}

export interface WitnessBoard extends WitnessChild {
  measures: WitnessMeasure[];
  notes: Array<{ measure: string; note: string; status: string; created_at: string }>;
  notices: Array<{ kind: string; message: string; created_at: string }>;
  extra_mural: SchoolActivity[];
  in_term: boolean;
  assessment_window: boolean;
  flag_kinds: Array<{ key: string; label: string }>;
  terms: SchoolTerm[];
}

export interface WitnessInvitePreview {
  child_first_name: string;
  role: string;
  role_label: string;
  label: string;
  expires_at: string;
  disclosure: string;
  policy_version: string;
}
