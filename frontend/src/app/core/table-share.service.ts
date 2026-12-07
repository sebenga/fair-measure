import { Injectable, inject, signal } from '@angular/core';
import { ToastController } from '@ionic/angular/standalone';
import { firstValueFrom } from 'rxjs';

import { ApiService } from './api.service';
import { FunnelService } from './funnel.service';
import { extractErrorMessage } from './error-message';
import type { CompetitionDetail, StandingRow } from './models';
import { isPointsTable } from './models';
import { presentTableCard, publicTableUrl, renderTableCard, type TableCardRow } from './table-card';

@Injectable({ providedIn: 'root' })
export class TableShareService {
  private readonly api = inject(ApiService);
  private readonly funnel = inject(FunnelService);
  private readonly toasts = inject(ToastController);
  readonly busy = signal(false);

  async share(competition: CompetitionDetail): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    const url = publicTableUrl(competition.id);
    try {
      const standings = await firstValueFrom(this.api.getStandings(competition.id, { stage: 'all' }));
      const rows = [...standings.rows]
        .sort((a, b) => a.position - b.position)
        .slice(0, 8)
        .map(toCardRow);
      const [qr, logo] = await Promise.all([
        competition.is_private ? Promise.resolve(null) : this.image(this.api.shareCode(competition.id, url)),
        this.imageFrom(competition.logo_url),
      ]);
      const blob = await renderTableCard({
        name: competition.name,
        sport: competition.sport || 'Competition',
        round: roundLabel(competition, standings.rows),
        rows,
        url,
        logo,
        qr,
      });
      const outcome = await presentTableCard(blob, competition.name, url);
      if (outcome === 'shared' || outcome === 'saved') {
        this.funnel.share(competition.id, outcome === 'shared' ? 'share' : 'download');
      }
      if (outcome === 'saved') {
        await this.toast(`Table image saved. Link copied: ${url}`);
      }
    } catch (err: unknown) {
      await this.toast(extractErrorMessage(err, 'Could not share that table.'));
    } finally {
      this.busy.set(false);
    }
  }

  private async image(request: ReturnType<ApiService['shareCode']>): Promise<ImageBitmap | null> {
    try {
      const blob = await firstValueFrom(request);
      return await createImageBitmap(blob);
    } catch {
      return null;
    }
  }

  private async imageFrom(src: string | null | undefined): Promise<ImageBitmap | null> {
    if (!src) return null;
    try {
      const response = await fetch(src);
      if (!response.ok) return null;
      return await createImageBitmap(await response.blob());
    } catch {
      return null;
    }
  }

  private async toast(message: string): Promise<void> {
    const toast = await this.toasts.create({ message, duration: 4200, position: 'bottom' });
    await toast.present();
  }
}

function toCardRow(row: StandingRow): TableCardRow {
  return {
    position: row.position,
    name: row.participant.name,
    played: row.played,
    points: whole(row.points),
  };
}

function whole(raw: string): string {
  const value = Number(raw);
  if (!Number.isFinite(value)) return raw;
  return Number.isInteger(value) ? String(value) : String(value);
}

function roundLabel(competition: CompetitionDetail, rows: StandingRow[]): string {
  if (isPointsTable(competition)) return 'Points so far';
  const played = rows.reduce((max, row) => Math.max(max, row.played || 0), 0);
  if (played < 1) return 'Not started';
  return `After round ${played}`;
}
