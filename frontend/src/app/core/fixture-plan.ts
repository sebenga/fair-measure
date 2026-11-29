/**
 * Preferences chosen on Create → Fixtures, carried into Setup so the schedule
 * form can be prefilled after teams are added.
 */

export type CreateFixturePlanMode = 'later' | 'generate' | 'randomise';

export interface CreateFixturePlan {
  mode: CreateFixturePlanMode;
  kickoff: string;
  kickoff_latest: string;
  minutes_between_fixtures: number;
  double_round: boolean;
}

const KEY = 'fm.createFixturePlan';

export function saveCreateFixturePlan(plan: CreateFixturePlan): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(plan));
  } catch {
    /* private mode / quota */
  }
}

/** Read and clear the plan once Setup has consumed it. */
export function takeCreateFixturePlan(): CreateFixturePlan | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CreateFixturePlan;
    if (!parsed || (parsed.mode !== 'later' && parsed.mode !== 'generate' && parsed.mode !== 'randomise')) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
