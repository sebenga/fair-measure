import { CanMatchFn, UrlMatchResult, UrlSegment } from '@angular/router';

const COMPETITION_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Path pieces that open a tab on the competition page. `table` is the public name for standings. */
const COMPETITION_SECTIONS = new Set([
  'fixtures',
  'table',
  'standings',
  'cup',
  'feed',
  'fantasy',
  'partners',
  'inbox',
  'approvals',
  'contest',
]);

export type CompetitionTab =
  | 'feed'
  | 'fixtures'
  | 'cup'
  | 'standings'
  | 'fantasy'
  | 'partners'
  | 'approvals'
  | 'contest';

/** Keep reserved paths like "new" from being treated as a competition id. */
export const competitionIdCanMatch: CanMatchFn = (_route, segments) => {
  const id = segments.at(-1)?.path;
  return !!id && COMPETITION_ID.test(id);
};

/**
 * `/competitions/:id` and `/competitions/:id/fixtures|table|cup|feed|fantasy`.
 * Consumes the whole remainder so a tab change stays on this one route.
 */
export function competitionPageMatcher(segments: UrlSegment[]): UrlMatchResult | null {
  if (segments.length < 2 || segments.length > 3 || segments[0].path !== 'competitions') {
    return null;
  }
  if (!COMPETITION_ID.test(segments[1].path)) return null;
  if (segments.length === 3 && !COMPETITION_SECTIONS.has(segments[2].path)) return null;

  const posParams: Record<string, UrlSegment> = { id: segments[1] };
  if (segments.length === 3) posParams['section'] = segments[2];
  return { consumed: segments, posParams };
}

/** Absolute commands for a competition tab. Standings live at `/table`. */
export function competitionTabCommands(id: string, tab: CompetitionTab): string[] {
  if (tab === 'feed') return ['/tabs/competitions', id];
  const section =
    tab === 'standings' ? 'table' : tab === 'partners' ? 'partners' : tab;
  return ['/tabs/competitions', id, section];
}

/** Map a path section (including aliases like inbox) onto a competition tab. */
export function competitionTabFromSection(section: string | null): CompetitionTab | null {
  switch (section) {
    case 'feed':
    case 'fixtures':
    case 'cup':
    case 'fantasy':
    case 'partners':
    case 'approvals':
    case 'contest':
      return section;
    case 'inbox':
      return 'partners';
    case 'table':
    case 'standings':
      return 'standings';
    default:
      return null;
  }
}
