/** Shared English grammar helpers for feed/table copy across sports. */

export function pointsWord(count: number | string | null | undefined): string {
  return Math.abs(Number(count)) === 1 ? 'point' : 'points';
}

export function ptsWord(count: number | string | null | undefined): string {
  return Math.abs(Number(count)) === 1 ? 'pt' : 'pts';
}

function signedMagnitude(count: number | string | null | undefined): {
  n: number;
  text: string;
} | null {
  const n = Number(count);
  if (!Number.isFinite(n)) return null;
  const sign = n < 0 ? '−' : '';
  return { n, text: `${sign}${Math.abs(n)}` };
}

/** "12 points" / "1 point" / "−1 point" — never "1 points". */
export function formatPoints(count: number | string | null | undefined): string {
  const parsed = signedMagnitude(count);
  if (!parsed) return `${count ?? 0} points`;
  return `${parsed.text} ${pointsWord(parsed.n)}`;
}

/** Compact "12 pts" / "1 pt" / "−1 pt" for banners and chips. */
export function formatPts(count: number | string | null | undefined): string {
  const parsed = signedMagnitude(count);
  if (!parsed) return `${count ?? 0} pts`;
  return `${parsed.text} ${ptsWord(parsed.n)}`;
}

/** Singular verb for a named person or team leading a table. */
export function leadsTheTable(name: string, points: number | string | null | undefined): string {
  return `${name} leads the table on ${formatPoints(points)}`;
}
