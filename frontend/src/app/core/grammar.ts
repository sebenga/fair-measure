/** Shared English grammar helpers for feed/table copy across sports. */

export function pointsWord(count: number | string | null | undefined): string {
  return Number(count) === 1 ? 'point' : 'points';
}

/** "12 points" / "1 point" — never "1 points". */
export function formatPoints(count: number | string | null | undefined): string {
  const n = Number(count);
  const value = Number.isFinite(n) ? String(n) : String(count ?? 0);
  return `${value} ${pointsWord(n)}`;
}

/** Singular verb for a named person or team leading a table. */
export function leadsTheTable(name: string, points: number | string | null | undefined): string {
  return `${name} leads the table on ${formatPoints(points)}`;
}
