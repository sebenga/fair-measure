/** Small display helpers for the football screens. */

const LIVE = new Set(['1H', '2H', 'ET', 'BT', 'P', 'LIVE', 'INT']);

export function isLiveStatus(status: string): boolean {
  return LIVE.has(status) || status === 'HT' || status === 'SUSP';
}

export function isFinishedStatus(status: string): boolean {
  return status === 'FT' || status === 'AET' || status === 'PEN' || status === 'AWD' || status === 'WO';
}

/** Clock line for a match: 67', HT, FT, or the provider's longer label. */
export function statusLine(status: string, elapsed: number | null, label = ''): string {
  if (status === 'HT') return 'Half time';
  if ((status === '1H' || status === '2H' || status === 'ET' || status === 'LIVE') && elapsed != null) {
    return `${elapsed}'`;
  }
  if (status === 'FT') return 'Full time';
  if (status === 'NS' || status === 'TBD') return 'Upcoming';
  if (label) return label;
  return status;
}

export function initialsFrom(name: string): string {
  const skip = new Set(['fc', 'afc', 'sc', 'cf', 'ac']);
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const meaningful = parts.filter((part) => !skip.has(part.toLowerCase()));
  const chosen = meaningful.length ? meaningful : parts;
  if (!chosen.length) return '?';
  if (chosen.length === 1) return chosen[0].slice(0, 2).toUpperCase();
  return (chosen[0][0] + chosen[chosen.length - 1][0]).toUpperCase();
}

export function scoreText(score: number | null): string {
  return score == null ? '–' : String(score);
}

export const REGION_FILTERS: ReadonlyArray<{ id: string; label: string }> = [
  { id: '', label: 'All' },
  { id: 'south_africa', label: 'South Africa' },
  { id: 'africa', label: 'Africa' },
  { id: 'europe', label: 'Europe' },
  { id: 'world', label: 'World' },
];
