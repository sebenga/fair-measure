import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../environments/environment';
import { childHeaders } from './kids-session';
import type {
  SchoolActivity,
  SchoolReport,
  SchoolTrack,
  SupportFlag,
  WitnessActivity,
  WitnessBoard,
  WitnessChild,
  WitnessInvite,
  WitnessInvitePreview,
  WitnessMeasure,
} from './kids.models';

const WITNESS_KEY = 'fm.kids.witness';

export function witnessToken(): string {
  return localStorage.getItem(WITNESS_KEY) ?? '';
}

export function saveWitnessToken(token: string): void {
  if (token) localStorage.setItem(WITNESS_KEY, token);
  else localStorage.removeItem(WITNESS_KEY);
}

@Injectable({ providedIn: 'root' })
export class SchoolApiService {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiBaseUrl;

  private kid(board: string, child: string): string {
    return `${this.base}/kids/competitions/${board}/children/${child}`;
  }

  private get<T>(url: string, params: Record<string, string> = {}, headers: Record<string, string> = {}) {
    return firstValueFrom(this.http.get<T>(url, { params, headers }));
  }

  private post<T>(url: string, body: unknown, headers: Record<string, string> = {}) {
    return firstValueFrom(this.http.post<T>(url, body, { headers }));
  }

  track(board: string, child: string) {
    return this.get<SchoolTrack>(`${this.kid(board, child)}/school-track`);
  }

  start(board: string, child: string) {
    return this.post<SchoolTrack>(`${this.kid(board, child)}/school-track`, {});
  }

  updateTrack(board: string, child: string, body: Record<string, unknown>) {
    return firstValueFrom(this.http.patch<SchoolTrack>(`${this.kid(board, child)}/school-track`, body));
  }

  invite(board: string, child: string, body: { role: string; label: string; subject: string }) {
    return this.post<WitnessInvite>(`${this.kid(board, child)}/witness-invites`, body);
  }

  revoke(board: string, child: string, id: string) {
    return firstValueFrom(this.http.delete(`${this.kid(board, child)}/witness-invites/${id}`));
  }

  activity(board: string, child: string) {
    return this.get<WitnessActivity>(`${this.kid(board, child)}/witness-activity`);
  }

  resolveFlag(board: string, child: string, id: string) {
    return this.post<SupportFlag>(`${this.kid(board, child)}/support-flags/${id}/resolve`, {});
  }

  report(board: string, child: string, term = '', shared = false, childToken?: string | null) {
    const params: Record<string, string> = { child_id: child };
    if (term) params['term'] = term;
    if (shared) params['shared'] = '1';
    return this.get<SchoolReport>(
      `${this.base}/kids/competitions/${board}/school-report`,
      params,
      childHeaders(childToken),
    );
  }

  // --- Witness ---------------------------------------------------------------

  private get w(): Record<string, string> {
    const token = witnessToken();
    return token ? { 'X-Witness-Token': token } : {};
  }

  private witness(child: string): string {
    return `${this.base}/witness/children/${child}`;
  }

  preview(code: string) {
    return this.get<WitnessInvitePreview>(`${this.base}/witness/invites/${encodeURIComponent(code)}`);
  }

  accept(code: string, name: string, email: string) {
    return this.post<WitnessChild & { witness_token: string; measures: WitnessMeasure[] }>(
      `${this.base}/witness/invites/${encodeURIComponent(code)}/accept`,
      { name, email },
      this.w,
    );
  }

  children() {
    return this.get<WitnessChild[]>(`${this.base}/witness/me/children`, {}, this.w);
  }

  board(child: string) {
    return this.get<WitnessBoard>(`${this.witness(child)}/measures`, {}, this.w);
  }

  tick(child: string, measureId: string, note: string) {
    return this.post<{ awarded: string; witness_label: string; measure: string }>(
      `${this.witness(child)}/ticks`,
      { measure_id: measureId, note },
      this.w,
    );
  }

  excuse(child: string, measureId: string, reason: string) {
    return this.post(`${this.witness(child)}/excuse`, { measure_id: measureId, reason }, this.w);
  }

  flag(child: string, kind: string, note: string) {
    return this.post(`${this.witness(child)}/flags`, { kind, note }, this.w);
  }

  settings(child: string, body: Record<string, unknown>) {
    return this.post<{ assessment_window: boolean; extra_mural: SchoolActivity[] }>(
      `${this.witness(child)}/settings`,
      body,
      this.w,
    );
  }

  witnessReport(child: string, term = '') {
    return this.get<SchoolReport>(`${this.witness(child)}/report`, term ? { term } : {}, this.w);
  }
}
