import type {
  EntryType,
  JudgeRollup,
  ScorecardItem,
  ScoringStageMode,
  ScoringStageStatus,
} from './models';

type SettingsHolder = { settings_json?: Record<string, unknown> | null } | null | undefined;

export const ENTRY_TYPES: Array<{ value: EntryType; label: string }> = [
  { value: 'none', label: 'No submissions' },
  { value: 'image', label: 'Photo' },
  { value: 'video', label: 'Video' },
  { value: 'audio', label: 'Audio' },
  { value: 'text', label: 'Text' },
  { value: 'link', label: 'Link' },
];

export const STAGE_MODES: Array<{ value: ScoringStageMode; label: string; blurb: string }> = [
  { value: 'criteria', label: 'Prescribed criteria', blurb: 'Organisers award points on measures.' },
  { value: 'vote', label: 'Vote', blurb: 'Members or the public cast ballots.' },
  { value: 'panel', label: 'Judging panel', blurb: 'Appointed judges score each entry privately.' },
  { value: 'matches', label: 'Match results', blurb: 'Fixtures decide; the table feeds this stage.' },
];

export const ROLLUPS: Array<{ value: JudgeRollup; label: string }> = [
  { value: 'mean', label: 'Mean of judges' },
  { value: 'sum', label: 'Sum of judges' },
  { value: 'trimmed', label: 'Mean, dropping highest and lowest' },
];

export const BLEND_FORMULA =
  'Each stage scores every entrant out of 100. Criteria: each criterion’s total ÷ the top total on ' +
  'that criterion. Votes: votes ÷ the leading vote count. Judges: each card’s marks ÷ the card’s ' +
  'maximum, combined across judges. Final score = Σ(stage weight × stage score) ÷ Σ(stage weights).';

export function entryType(competition: SettingsHolder): EntryType {
  const raw = String(competition?.settings_json?.['entry_type'] ?? 'none');
  return (ENTRY_TYPES.some((row) => row.value === raw) ? raw : 'none') as EntryType;
}

/** The Contest tab appears when a board takes entries or scores through stages or a blend. */
export function showsContest(
  competition:
    | {
        settings_json?: Record<string, unknown> | null;
        contest?: { staged: boolean; stage_count: number; entry_type: EntryType };
      }
    | null
    | undefined,
): boolean {
  if (!competition) return false;
  const summary = competition.contest;
  if (summary && (summary.staged || summary.stage_count > 0 || summary.entry_type !== 'none')) {
    return true;
  }
  return entryType(competition) !== 'none' || blendWeights(competition) !== null;
}

export function entryTypeLabel(type: EntryType): string {
  return ENTRY_TYPES.find((row) => row.value === type)?.label ?? 'Entry';
}

/** File picker `accept` for media entries; empty for text and link entries. */
export function acceptFor(type: EntryType): string {
  if (type === 'image') return 'image/*';
  if (type === 'video') return 'video/*';
  if (type === 'audio') return 'audio/*';
  return '';
}

export function modeLabel(mode: ScoringStageMode): string {
  return STAGE_MODES.find((row) => row.value === mode)?.label ?? mode;
}

export function statusLabel(status: ScoringStageStatus): string {
  return status === 'open' ? 'Open' : status === 'closed' ? 'Closed' : 'Upcoming';
}

/** Each weight as a share of 100%, the way the final table scales them. */
export function stageShares(weights: Array<number | string>): number[] {
  const values = weights.map((weight) => Math.max(0, Number(weight) || 0));
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return values.map(() => 0);
  return values.map((value) => Math.round((value / total) * 10000) / 100);
}

/** Settings blend for a single-stage criteria + voting board. */
export function blendWeights(competition: SettingsHolder): { criteria: number; votes: number } | null {
  const raw = competition?.settings_json?.['blend_weights'];
  if (!raw || typeof raw !== 'object') return null;
  const criteria = Number((raw as Record<string, unknown>)['criteria']) || 0;
  const votes = Number((raw as Record<string, unknown>)['votes']) || 0;
  if (criteria < 0 || votes < 0 || criteria + votes <= 0) return null;
  return { criteria, votes };
}

/** First problem with a scorecard, or null when it can be saved. */
export function scorecardProblem(items: ScorecardItem[]): string | null {
  if (!items.length) return 'Add at least one criterion.';
  const labels = new Set<string>();
  for (const item of items) {
    const label = item.label.trim();
    if (!label) return 'Every criterion needs a label.';
    if (labels.has(label.toLowerCase())) return `“${label}” is listed twice.`;
    labels.add(label.toLowerCase());
    if (!(Number(item.max) > Number(item.min))) return `${label}: max must be above min.`;
    const weight = Number(item.weight);
    if (!(weight >= 0 && weight <= 100)) return `${label}: weight must be 0 to 100.`;
  }
  return null;
}

/** One judge's card as a percentage of its range — mirrors the server's card_percent. */
export function cardPercent(items: ScorecardItem[], marks: Record<string, number>): number {
  let total = 0;
  let weights = 0;
  for (const item of items) {
    const low = Number(item.min);
    const high = Number(item.max);
    const weight = Math.max(0, Number(item.weight ?? 1));
    if (!(high > low) || weight === 0) continue;
    const raw = Number(marks[item.key ?? ''] ?? low);
    const mark = Math.min(Math.max(Number.isFinite(raw) ? raw : low, low), high);
    total += ((mark - low) / (high - low)) * weight;
    weights += weight;
  }
  return weights > 0 ? Math.round((total / weights) * 10000) / 100 : 0;
}

export function markProblem(items: ScorecardItem[], marks: Record<string, number | null>): string | null {
  for (const item of items) {
    const value = marks[item.key ?? ''];
    if (value === null || value === undefined || Number.isNaN(Number(value))) {
      return `Give a mark for ${item.label}.`;
    }
    if (Number(value) < Number(item.min) || Number(value) > Number(item.max)) {
      return `${item.label} must be ${item.min} to ${item.max}.`;
    }
  }
  return null;
}
