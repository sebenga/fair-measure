import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../environments/environment';
import type {
  CleanupAuditRow,
  CleanupAward,
  CleanupCertificates,
  CleanupChallenge,
  CleanupChallengeInput,
  CleanupCheckInInput,
  CleanupEvent,
  CleanupEventInput,
  CleanupEvidence,
  CleanupEvidenceInput,
  CleanupGallery,
  CleanupHome,
  CleanupJudge,
  CleanupJudgeScore,
  CleanupJudging,
  CleanupLeaderboard,
  CleanupPublicCheckIn,
  CleanupRecycling,
  CleanupRecyclingInput,
  CleanupReport,
  CleanupReviewQueue,
  CleanupScoringSetup,
  CleanupTeamInput,
  CleanupTeamPage,
  CleanupTemplate,
} from './cleanup.models';

type Review = { decision: 'approve' | 'reject'; note?: string };

/** The Clean & Proud Challenge API. */
@Injectable({ providedIn: 'root' })
export class CleanupService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/cleanup`;

  private at(competitionId: string): string {
    return `${this.base}/competitions/${competitionId}`;
  }

  // -- template and creation -------------------------------------------------

  template(): Observable<CleanupTemplate> {
    return this.http.get<CleanupTemplate>(`${this.base}/template`);
  }

  create(body: CleanupChallengeInput): Observable<CleanupHome> {
    return this.http.post<CleanupHome>(`${this.base}/challenges`, body);
  }

  // -- reading ---------------------------------------------------------------

  home(id: string): Observable<CleanupHome> {
    return this.http.get<CleanupHome>(`${this.at(id)}/home`);
  }

  leaderboard(id: string): Observable<CleanupLeaderboard> {
    return this.http.get<CleanupLeaderboard>(`${this.at(id)}/leaderboard`);
  }

  gallery(id: string): Observable<CleanupGallery> {
    return this.http.get<CleanupGallery>(`${this.at(id)}/gallery`);
  }

  report(id: string): Observable<CleanupReport> {
    return this.http.get<CleanupReport>(`${this.at(id)}/report`);
  }

  reportPdf(id: string): Observable<Blob> {
    return this.http.get(`${this.at(id)}/report.pdf`, { responseType: 'blob' });
  }

  // -- settings and scoring --------------------------------------------------

  updateChallenge(id: string, body: Partial<CleanupChallenge>): Observable<CleanupChallenge> {
    return this.http.patch<CleanupChallenge>(`${this.at(id)}/challenge`, body);
  }

  scoring(id: string): Observable<CleanupScoringSetup> {
    return this.http.get<CleanupScoringSetup>(`${this.at(id)}/scoring`);
  }

  addCategory(id: string, body: object): Observable<CleanupScoringSetup> {
    return this.http.post<CleanupScoringSetup>(`${this.at(id)}/categories`, body);
  }

  updateCategory(id: string, categoryId: string, body: object): Observable<CleanupScoringSetup> {
    return this.http.patch<CleanupScoringSetup>(`${this.at(id)}/categories/${categoryId}`, body);
  }

  removeCategory(id: string, categoryId: string): Observable<CleanupScoringSetup> {
    return this.http.delete<CleanupScoringSetup>(`${this.at(id)}/categories/${categoryId}`);
  }

  addRule(id: string, categoryId: string, body: object): Observable<CleanupScoringSetup> {
    return this.http.post<CleanupScoringSetup>(`${this.at(id)}/categories/${categoryId}/rules`, body);
  }

  updateRule(id: string, ruleId: string, body: object): Observable<CleanupScoringSetup> {
    return this.http.patch<CleanupScoringSetup>(`${this.at(id)}/rules/${ruleId}`, body);
  }

  removeRule(id: string, ruleId: string): Observable<CleanupScoringSetup> {
    return this.http.delete<CleanupScoringSetup>(`${this.at(id)}/rules/${ruleId}`);
  }

  addThreshold(id: string, categoryId: string, body: object): Observable<CleanupScoringSetup> {
    return this.http.post<CleanupScoringSetup>(
      `${this.at(id)}/categories/${categoryId}/thresholds`,
      body,
    );
  }

  updateThreshold(id: string, thresholdId: string, body: object): Observable<CleanupScoringSetup> {
    return this.http.patch<CleanupScoringSetup>(`${this.at(id)}/thresholds/${thresholdId}`, body);
  }

  removeThreshold(id: string, thresholdId: string): Observable<CleanupScoringSetup> {
    return this.http.delete<CleanupScoringSetup>(`${this.at(id)}/thresholds/${thresholdId}`);
  }

  addAward(id: string, body: object): Observable<CleanupAward[]> {
    return this.http.post<CleanupAward[]>(`${this.at(id)}/awards`, body);
  }

  removeAward(id: string, awardId: string): Observable<CleanupAward[]> {
    return this.http.delete<CleanupAward[]>(`${this.at(id)}/awards/${awardId}`);
  }

  // -- teams -----------------------------------------------------------------

  registerTeam(id: string, body: CleanupTeamInput): Observable<CleanupTeamPage> {
    return this.http.post<CleanupTeamPage>(`${this.at(id)}/teams`, body);
  }

  team(id: string, teamId: string): Observable<CleanupTeamPage> {
    return this.http.get<CleanupTeamPage>(`${this.at(id)}/teams/${teamId}`);
  }

  updateTeam(id: string, teamId: string, body: Partial<CleanupTeamInput>): Observable<CleanupTeamPage> {
    return this.http.patch<CleanupTeamPage>(`${this.at(id)}/teams/${teamId}`, body);
  }

  eraseVolunteer(id: string, volunteerId: string): Observable<void> {
    return this.http.delete<void>(`${this.at(id)}/volunteers/${volunteerId}`);
  }

  certificates(id: string, teamId: string): Observable<CleanupCertificates> {
    return this.http.get<CleanupCertificates>(`${this.at(id)}/teams/${teamId}/certificates`);
  }

  certificatesPdf(id: string, teamId: string): Observable<Blob> {
    return this.http.get(`${this.at(id)}/teams/${teamId}/certificates.pdf`, {
      responseType: 'blob',
    });
  }

  // -- clean-ups and check-in ------------------------------------------------

  createEvent(id: string, teamId: string, body: CleanupEventInput): Observable<CleanupEvent> {
    return this.http.post<CleanupEvent>(`${this.at(id)}/teams/${teamId}/events`, body);
  }

  updateEvent(id: string, eventId: string, body: Partial<CleanupEventInput>): Observable<CleanupEvent> {
    return this.http.patch<CleanupEvent>(`${this.at(id)}/events/${eventId}`, body);
  }

  removeEvent(id: string, eventId: string): Observable<void> {
    return this.http.delete<void>(`${this.at(id)}/events/${eventId}`);
  }

  checkIn(
    id: string,
    eventId: string,
    people: CleanupCheckInInput[],
  ): Observable<{ added: number; event: CleanupEvent }> {
    return this.http.post<{ added: number; event: CleanupEvent }>(
      `${this.at(id)}/events/${eventId}/checkins`,
      { people },
    );
  }

  removeCheckIn(id: string, checkInId: string): Observable<void> {
    return this.http.delete<void>(`${this.at(id)}/checkins/${checkInId}`);
  }

  submitEvent(id: string, eventId: string): Observable<CleanupEvent> {
    return this.http.post<CleanupEvent>(`${this.at(id)}/events/${eventId}/submit`, {});
  }

  reviewEvent(id: string, eventId: string, body: Review): Observable<CleanupEvent> {
    return this.http.post<CleanupEvent>(`${this.at(id)}/events/${eventId}/review`, body);
  }

  /** The printable QR code for a clean-up. It only holds the check-in link. */
  qrUrl(code: string): string {
    return `${this.base}/checkin/${code}/qr.svg`;
  }

  publicCheckIn(code: string): Observable<CleanupPublicCheckIn> {
    return this.http.get<CleanupPublicCheckIn>(`${this.base}/checkin/${code}`);
  }

  selfCheckIn(
    code: string,
    body: CleanupCheckInInput,
  ): Observable<{ checked_in: boolean; already: boolean; team: string }> {
    return this.http.post<{ checked_in: boolean; already: boolean; team: string }>(
      `${this.base}/checkin/${code}`,
      body,
    );
  }

  // -- evidence and recycling ------------------------------------------------

  addEvidence(id: string, teamId: string, body: CleanupEvidenceInput): Observable<CleanupEvidence> {
    return this.http.post<CleanupEvidence>(`${this.at(id)}/teams/${teamId}/evidence`, body);
  }

  removeEvidence(id: string, evidenceId: string): Observable<void> {
    return this.http.delete<void>(`${this.at(id)}/evidence/${evidenceId}`);
  }

  reviewEvidence(id: string, evidenceId: string, body: Review): Observable<CleanupEvidence> {
    return this.http.post<CleanupEvidence>(`${this.at(id)}/evidence/${evidenceId}/review`, body);
  }

  addRecycling(id: string, teamId: string, body: CleanupRecyclingInput): Observable<CleanupRecycling> {
    return this.http.post<CleanupRecycling>(`${this.at(id)}/teams/${teamId}/recycling`, body);
  }

  removeRecycling(id: string, entryId: string): Observable<void> {
    return this.http.delete<void>(`${this.at(id)}/recycling/${entryId}`);
  }

  reviewRecycling(id: string, entryId: string, body: Review): Observable<CleanupRecycling> {
    return this.http.post<CleanupRecycling>(`${this.at(id)}/recycling/${entryId}/review`, body);
  }

  reviewQueue(id: string): Observable<CleanupReviewQueue> {
    return this.http.get<CleanupReviewQueue>(`${this.at(id)}/review-queue`);
  }

  // -- judges, audit and results ---------------------------------------------

  judges(id: string): Observable<CleanupJudge[]> {
    return this.http.get<CleanupJudge[]>(`${this.at(id)}/judges`);
  }

  addJudge(id: string, email: string): Observable<CleanupJudge[]> {
    return this.http.post<CleanupJudge[]>(`${this.at(id)}/judges`, { email });
  }

  removeJudge(id: string, judgeId: string): Observable<void> {
    return this.http.delete<void>(`${this.at(id)}/judges/${judgeId}`);
  }

  judging(id: string): Observable<CleanupJudging> {
    return this.http.get<CleanupJudging>(`${this.at(id)}/judging`);
  }

  awardBadge(
    id: string,
    body: { team_id: string; badge_id: string; awarded: boolean },
  ): Observable<CleanupJudging> {
    return this.http.post<CleanupJudging>(`${this.at(id)}/judging/badges`, body);
  }

  saveScore(
    id: string,
    body: { team_id: string; category_id: string; scores: Record<string, number>; comment: string },
  ): Observable<CleanupJudgeScore> {
    return this.http.post<CleanupJudgeScore>(`${this.at(id)}/judging/scores`, body);
  }

  audit(id: string): Observable<CleanupAuditRow[]> {
    return this.http.get<CleanupAuditRow[]>(`${this.at(id)}/audit`);
  }

  finalise(id: string): Observable<CleanupLeaderboard> {
    return this.http.post<CleanupLeaderboard>(`${this.at(id)}/results/finalise`, {});
  }

  reopen(id: string): Observable<CleanupLeaderboard> {
    return this.http.post<CleanupLeaderboard>(`${this.at(id)}/results/reopen`, {});
  }
}
