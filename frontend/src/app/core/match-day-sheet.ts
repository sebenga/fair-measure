import type { Fixture, FixtureSide } from './models';

/** Permitted users can open a team's sheet on the local day of its match. */
export function canOpenMatchDaySheet(
  fixture: Pick<Fixture, 'scheduled_at' | 'status'>,
  side: Pick<FixtureSide, 'can_edit_team_sheet'>,
  now: number = Date.now(),
): boolean {
  if (!side.can_edit_team_sheet || !fixture.scheduled_at) return false;
  if (fixture.status !== 'scheduled') return false;
  const scheduled = new Date(fixture.scheduled_at);
  const today = new Date(now);
  return (
    scheduled.getFullYear() === today.getFullYear() &&
    scheduled.getMonth() === today.getMonth() &&
    scheduled.getDate() === today.getDate()
  );
}
