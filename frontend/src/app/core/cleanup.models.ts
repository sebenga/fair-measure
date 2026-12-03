/** Shapes sent by the Clean & Proud API (backend/apps/cleanup/payloads.py). */

export type CleanupPhase = 'registration' | 'cleanups' | 'evidence' | 'judging' | 'complete';
export type ReviewStatus = 'pending' | 'approved' | 'rejected';
export type EventStatus = 'draft' | 'submitted' | 'verified' | 'rejected';
export type VolunteerGroup = 'learner' | 'resident' | 'educator' | 'business' | 'other';
export type TeamType = 'school' | 'community' | 'church' | 'sports_club' | 'business' | 'other';
export type EvidenceKind =
  | 'before'
  | 'after'
  | 'social_post'
  | 'household_signup'
  | 'school_signup'
  | 'lasting_project'
  | 'monthly_commitment'
  | 'presentation'
  | 'creative'
  | 'other';

export interface CleanupMedia {
  id: string;
  kind: 'image' | 'video';
  url: string;
  thumbnail_url: string;
  status: string;
}

export interface CleanupPhaseStep {
  key: string;
  label: string;
  hint: string;
  state: 'done' | 'current' | 'next';
}

export interface CleanupPrize {
  title: string;
  description: string;
  sponsor: string;
}

export interface CleanupMaterial {
  key: string;
  label: string;
}

export interface CleanupChallenge {
  competition_id: string;
  name: string;
  description: string;
  banner_url: string;
  logo_url: string;
  starts_on: string | null;
  ends_on: string | null;
  is_private: boolean;
  area: string;
  hashtag: string;
  phase: CleanupPhase;
  phase_label: string;
  phases: CleanupPhaseStep[];
  prizes: CleanupPrize[];
  materials: CleanupMaterial[];
  stretch_targets: Record<string, number[]>;
  minimum_targets: Record<string, number>;
  team_size_min: number;
  team_size_max: number;
  site_match_metres: number;
  highlight_video_url: string;
  results_final: boolean;
}

export interface CleanupViewer {
  authenticated: boolean;
  organiser: boolean;
  judge: boolean;
  team_ids: string[];
  can_manage?: boolean;
}

export interface CleanupCounter {
  key: 'participants' | 'recycled_kg' | 'sites' | 'hours';
  label: string;
  unit: string;
  value: number;
  minimum: number | null;
  target: number | null;
}

export interface CleanupMaterialTotal extends CleanupMaterial {
  kg: number;
}

export interface CleanupTotals {
  participants: number;
  recycled_kg: number;
  sites: number;
  hours: number;
  events: number;
  teams: number;
  materials: CleanupMaterialTotal[];
}

export interface CleanupSite {
  id: string;
  name: string;
  latitude: number | null;
  longitude: number | null;
  team_id: string;
  team_name: string;
  cleaned: boolean;
}

export interface CleanupTeamSummary {
  team_id: string;
  name: string;
  logo_url: string;
  team_type: string;
  total: number;
  rank: number;
  participants: number;
  recycled_kg: number;
  sites: number;
  hours: number;
  scores: Record<string, number>;
}

export interface CleanupSponsor {
  id: string;
  name: string;
  logo_url: string;
  href: string;
}

export interface CleanupHome {
  challenge: CleanupChallenge;
  counters: CleanupCounter[];
  totals: CleanupTotals;
  sites: CleanupSite[];
  top_teams: CleanupTeamSummary[];
  viewer: CleanupViewer;
  sponsors: CleanupSponsor[];
  badges_earned: number;
  milestones: CleanupMilestone[];
  measures: CleanupMeasure[];
  pending_reviews?: number;
}

export interface CleanupMeasure {
  id: string;
  key: string;
  name: string;
  points: number;
  how: string;
  kind: string;
}

export interface CleanupMilestone {
  key: string;
  name: string;
  description: string;
  icon: string;
  value: number;
  current: number;
  reached: boolean;
}

export interface CleanupShot {
  url: string;
  captured_at: string | null;
}

export interface CleanupTransformation {
  site_id: string;
  site_name: string;
  team_id: string;
  team_name: string;
  latitude: number | null;
  longitude: number | null;
  distance_m: number;
  before: CleanupShot;
  after: CleanupShot;
}

export interface CleanupGalleryItem {
  id: string;
  kind: string;
  kind_label: string;
  team_id: string;
  team_name: string;
  media: CleanupMedia | null;
  link: string;
  caption: string;
  captured_at: string | null;
}

export interface CleanupGallery {
  transformations: CleanupTransformation[];
  items: CleanupGalleryItem[];
}

export interface CleanupEvidence extends CleanupGalleryItem {
  kind: EvidenceKind;
  site_id: string | null;
  site_name: string;
  event_id: string | null;
  category_id: string | null;
  quantity: number;
  latitude: number | null;
  longitude: number | null;
  received_at: string;
  status: ReviewStatus;
  review_note?: string;
  reviewed_at?: string | null;
}

export interface CleanupRecycling {
  id: string;
  team_id: string;
  team_name: string;
  event_id: string | null;
  material: string;
  kg: number;
  is_sorted: boolean;
  proof: CleanupMedia | null;
  proof_kind: 'buyback_slip' | 'weigh_in';
  captured_at: string | null;
  received_at: string;
  status: ReviewStatus;
  review_note: string;
}

export interface CleanupCheckIn {
  id: string;
  volunteer_id: string;
  name: string;
  group: VolunteerGroup;
  is_minor: boolean;
  guardian_consent: boolean | null;
  guardian_name: string;
  method: 'name' | 'qr';
  hours: number;
}

export interface CleanupEvent {
  id: string;
  team_id: string;
  team_name: string;
  title: string;
  starts_at: string;
  duration_minutes: number;
  site_id: string | null;
  site_name: string;
  is_joint: boolean;
  partner_name: string;
  ward_support: boolean;
  status: EventStatus;
  checkins_count: number;
  group_photo: CleanupMedia | null;
  /** Sent to the team's managers and the organisers only. */
  notes?: string;
  ward_support_note?: string;
  checkin_code?: string;
  checkin_open?: boolean;
  review_note?: string;
  photo_hold?: boolean;
  checkins?: CleanupCheckIn[];
}

export interface CleanupScoreLine {
  label: string;
  count: number;
  points: number;
  bonus: boolean;
  capped?: boolean;
}

export interface CleanupScoreCategory {
  key: string;
  name: string;
  weight: number;
  kind: 'measured' | 'judged';
  raw: number;
  score: number;
  lines: CleanupScoreLine[];
  judges: number;
}

export interface CleanupBadge {
  id: string;
  key: string;
  name: string;
  description: string;
  icon: string;
  awarded_by?: 'metric' | 'judges';
  earned: boolean;
  earned_at: string | null;
}

export interface CleanupTeamPage {
  challenge: CleanupChallenge;
  team: {
    id: string;
    name: string;
    logo_url: string;
    team_type: TeamType | '';
    team_type_label: string;
    school_name: string;
    community_partner: string;
    motto: string;
  };
  counts: {
    members: number;
    minors: number | null;
    verified_participants: number;
    events: number;
    hours: number;
    recycled_kg: number;
    sites: number;
  };
  materials: CleanupMaterialTotal[];
  score: { total: number; rank: number | null; teams: number; categories: CleanupScoreCategory[] };
  badges: CleanupBadge[];
  events: CleanupEvent[];
  sites: CleanupSite[];
  gallery: CleanupGallery;
  viewer: CleanupViewer;
  evidence?: CleanupEvidence[];
  recycling?: CleanupRecycling[];
}

export interface CleanupCategoryRow {
  team_id: string;
  name: string;
  logo_url: string;
  score: number;
  raw: number;
  rank: number;
}

export interface CleanupAward {
  id: string;
  key: string;
  name: string;
  description: string;
  basis: 'total' | 'category' | 'metric';
  winner_id: string | null;
  winner_name: string | null;
  value: number | null;
  tied: boolean;
  final: boolean;
}

export interface CleanupCategoryHead {
  key: string;
  name: string;
  weight: number;
  kind?: 'measured' | 'judged';
}

export interface CleanupLeaderboard {
  challenge: CleanupChallenge;
  categories: CleanupCategoryHead[];
  total_weight: number;
  overall: CleanupTeamSummary[];
  by_category: Record<string, CleanupCategoryRow[]>;
  awards: CleanupAward[];
  totals: CleanupTotals;
}

export interface CleanupRubricLine {
  key: string;
  label: string;
  max: number;
}

export interface CleanupRule {
  id: string;
  label: string;
  metric: string;
  metric_label: string;
  points: number;
  points_cap: number | null;
  is_active: boolean;
}

export interface CleanupThreshold {
  id: string;
  metric: string;
  metric_label: string;
  value: number;
  bonus_points: number;
  badge_id: string | null;
  badge_name: string;
}

export interface CleanupSetupCategory {
  id: string;
  key: string;
  name: string;
  description: string;
  weight: number;
  kind: 'measured' | 'judged';
  scaling: 'relative' | 'direct';
  rubric: CleanupRubricLine[];
  display_order: number;
  is_active: boolean;
  rules: CleanupRule[];
  thresholds: CleanupThreshold[];
}

export interface CleanupScoringSetup {
  categories: CleanupSetupCategory[];
  total_weight: number;
  badges: {
    id: string;
    key: string;
    name: string;
    description: string;
    icon: string;
    metric: string;
    value: number;
  }[];
  metrics: { key: string; label: string }[];
  results_final: boolean;
}

export interface CleanupReviewQueue {
  events: CleanupEvent[];
  evidence: CleanupEvidence[];
  recycling: CleanupRecycling[];
}

export interface CleanupJudgeScore {
  scores: Record<string, number>;
  total: number;
  comment: string;
}

export interface CleanupJudging {
  challenge: CleanupChallenge;
  categories: {
    id: string;
    key: string;
    name: string;
    description: string;
    weight: number;
    rubric: CleanupRubricLine[];
  }[];
  teams: {
    id: string;
    name: string;
    logo_url: string;
    conflict: boolean;
    evidence: CleanupEvidence[];
    transformations: CleanupTransformation[];
    badges: Record<string, boolean>;
    scores: Record<string, CleanupJudgeScore>;
  }[];
  badges: { id: string; key: string; name: string; description: string; icon: string }[];
  judges: number;
}

export interface CleanupJudge {
  id: string;
  user_id: string;
  name: string;
  email: string;
  scores: number;
}

export interface CleanupAuditRow {
  id: string;
  at: string;
  actor: string;
  action: string;
  summary: string;
  team: string;
  category: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

export interface CleanupReport {
  challenge: CleanupChallenge;
  generated_at: string;
  totals: CleanupTotals;
  teams: CleanupTeamSummary[];
  partners: {
    team_id: string;
    team_name: string;
    team_type: string;
    school_name: string;
    community_partner: string;
  }[];
  schools: string[];
  community_partners: string[];
  sites: CleanupSite[];
  projects: CleanupEvidence[];
  gallery: CleanupGallery;
  awards: CleanupAward[];
  sponsors: CleanupSponsor[];
  categories: CleanupCategoryHead[];
}

export interface CleanupCertificates {
  competition: string;
  area: string;
  team: string;
  ends_on: string | null;
  people: { id: string; name: string; events: number; hours: number }[];
}

export interface CleanupTemplate {
  key: string;
  name: string;
  description: string;
  season_weeks: number;
  season_weeks_min: number;
  season_weeks_max: number;
  default_starts_on: string;
  default_ends_on: string;
  hashtag: string;
  team_advice: string;
  phases: { key: string; label: string; hint: string }[];
  categories: { key: string; name: string; weight: number; kind: string; description: string }[];
  badges: string[];
  awards: string[];
}

export interface CleanupPublicCheckIn {
  competition: string;
  team: string;
  title: string;
  site_name: string;
  starts_at: string;
  open: boolean;
  groups: { key: VolunteerGroup; label: string }[];
}

/** One person at check-in. A child needs a guardian's answer about photos. */
export interface CleanupCheckInInput {
  name: string;
  group?: VolunteerGroup;
  is_minor?: boolean;
  guardian_consent?: boolean | null;
  guardian_name?: string;
  hours?: number | null;
}

export interface CleanupEventInput {
  title: string;
  starts_at: string;
  duration_minutes?: number;
  notes?: string;
  site_id?: string | null;
  site_name?: string;
  latitude?: number | null;
  longitude?: number | null;
  is_joint?: boolean;
  partner_name?: string;
  ward_support?: boolean;
  ward_support_note?: string;
  group_photo_id?: string | null;
  checkin_open?: boolean;
}

export interface CleanupEvidenceInput {
  kind: EvidenceKind;
  media_id?: string | null;
  link?: string;
  caption?: string;
  quantity?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  captured_at?: string | null;
  site_id?: string | null;
  site_name?: string;
  event_id?: string | null;
  category_id?: string | null;
}

export interface CleanupRecyclingInput {
  material: string;
  kg: number;
  is_sorted?: boolean;
  proof_id: string;
  proof_kind?: 'buyback_slip' | 'weigh_in';
  captured_at?: string | null;
  event_id?: string | null;
}

export interface CleanupTeamInput {
  name: string;
  team_type?: TeamType;
  school_name?: string;
  community_partner?: string;
  motto?: string;
  logo_url?: string;
}

export interface CleanupChallengeInput {
  name: string;
  area?: string;
  description?: string;
  starts_on?: string | null;
  ends_on?: string | null;
  is_private?: boolean;
  hashtag?: string;
}
