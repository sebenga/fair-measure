import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../environments/environment';
import type {
  WorkplaceChallenge,
  WorkplaceClockState,
  WorkplaceCriterion,
  WorkplaceDashboard,
  WorkplaceEntry,
  WorkplaceHome,
  WorkplaceLeaderboard,
  WorkplaceMilestone,
  WorkplaceReport,
} from './workplace.models';

@Injectable({ providedIn: 'root' })
export class WorkplaceService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/workplace`;

  private at(competitionId: string): string {
    return `${this.base}/competitions/${competitionId}`;
  }

  home(id: string): Observable<WorkplaceHome> {
    return this.http.get<WorkplaceHome>(`${this.at(id)}/home`);
  }

  dashboard(id: string, participantId?: string): Observable<WorkplaceDashboard> {
    const params = participantId ? `?participant_id=${participantId}` : '';
    return this.http.get<WorkplaceDashboard>(`${this.at(id)}/dashboard${params}`);
  }

  updateChallenge(id: string, body: Partial<WorkplaceChallenge>): Observable<WorkplaceChallenge> {
    return this.http.patch<WorkplaceChallenge>(`${this.at(id)}/challenge`, body);
  }

  log(
    id: string,
    body: {
      criterion_id: string;
      participant_id?: string;
      quantity?: number;
      note?: string;
      evidence_url?: string;
      rating_value?: number;
      band_score?: number;
    },
  ): Observable<WorkplaceEntry> {
    return this.http.post<WorkplaceEntry>(`${this.at(id)}/log`, body);
  }

  approvals(id: string): Observable<WorkplaceEntry[]> {
    return this.http.get<WorkplaceEntry[]>(`${this.at(id)}/approvals`);
  }

  review(id: string, entryId: string, approve: boolean, note = ''): Observable<WorkplaceEntry> {
    return this.http.post<WorkplaceEntry>(`${this.at(id)}/entries/${entryId}/review`, {
      approve,
      note,
    });
  }

  clock(id: string, kind: 'in' | 'out', source: 'app' | 'qr' = 'app', qr_token = ''): Observable<unknown> {
    return this.http.post(`${this.at(id)}/clock`, { kind, source, qr_token });
  }

  clockState(id: string): Observable<WorkplaceClockState> {
    return this.http.get<WorkplaceClockState>(`${this.at(id)}/clock`);
  }

  leaderboard(id: string): Observable<WorkplaceLeaderboard> {
    return this.http.get<WorkplaceLeaderboard>(`${this.at(id)}/leaderboard`);
  }

  report(id: string): Observable<WorkplaceReport> {
    return this.http.get<WorkplaceReport>(`${this.at(id)}/report`);
  }

  updateCriterion(
    id: string,
    criterionId: string,
    body: Partial<WorkplaceCriterion>,
  ): Observable<WorkplaceCriterion> {
    return this.http.patch<WorkplaceCriterion>(`${this.at(id)}/criteria/${criterionId}`, body);
  }

  addCriterion(
    id: string,
    categoryId: string,
    body: Record<string, unknown>,
  ): Observable<WorkplaceCriterion> {
    return this.http.post<WorkplaceCriterion>(
      `${this.at(id)}/categories/${categoryId}/criteria`,
      body,
    );
  }

  saveMilestones(id: string, milestones: Partial<WorkplaceMilestone>[]): Observable<WorkplaceMilestone[]> {
    return this.http.put<WorkplaceMilestone[]>(`${this.at(id)}/milestones`, milestones);
  }

  bootstrap(id: string): Observable<WorkplaceChallenge> {
    return this.http.post<WorkplaceChallenge>(`${this.at(id)}/bootstrap`, {});
  }
}
