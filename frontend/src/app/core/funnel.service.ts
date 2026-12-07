import { Injectable, inject } from '@angular/core';

import { ApiService } from './api.service';

/** Where the organiser opened the builder. Copied onto later funnel steps. */
export const ENTRY_POINT_KEY = 'fm.entryPoint';

@Injectable({ providedIn: 'root' })
export class FunnelService {
  private readonly api = inject(ApiService);

  started(entryPoint: string): void {
    sessionStorage.setItem(ENTRY_POINT_KEY, entryPoint);
    this.send({ name: 'competition_create_started', entry_point: entryPoint });
  }

  share(competitionId: string, channel: 'share' | 'download'): void {
    this.send({ name: 'share_table', competition_id: competitionId, channel });
  }

  offlineSync(fixtureIds: string[]): void {
    if (!fixtureIds.length) return;
    this.send({ name: 'scoring_offline_sync', fixture_ids: fixtureIds });
  }

  private send(body: Record<string, unknown>): void {
    this.api.recordFunnel(body).subscribe({ error: () => undefined });
  }
}
