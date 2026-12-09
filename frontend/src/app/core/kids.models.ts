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
}

export interface KidsReward {
  id: string;
  name: string;
  description: string;
  cost: string | number;
  kind: string;
  active: boolean;
  display_order: number;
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
}

/** One slice of a child's growth wheel: a share of their own total, never a ranking. */
export interface KidsWheelSlice {
  key: string;
  label: string;
  points: string;
  percent: number;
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
  };
  badges: Array<{ key: string; name: string; icon: string; earned_at: string }>;
  has_pin: boolean;
}

export interface KidsFamily {
  competition_id: string;
  name: string;
  settings: Record<string, unknown>;
  children: KidsDashboard[];
  pending_approvals: number;
  pending_redemptions: number;
  levels: KidsLevel[];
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
    streak_days: number;
    level: KidsLevel;
    weekly_goal: KidsDashboard['weekly_goal'];
    suggestions: string[];
  }>;
}
