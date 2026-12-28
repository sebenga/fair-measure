import { HttpClient, HttpParams } from '@angular/common/http';
import { childHeaders, kidsDeviceId } from './kids-session';
import { Injectable, inject } from '@angular/core';
import { EMPTY, Observable, expand, map, reduce } from 'rxjs';

import { environment } from '../../environments/environment';
import type {
  AppNotification,
  Comment,
  Competition,
  CompetitionInvite,
  InviteJoinResult,
  InviteLink,
  InvitePreview,
  InviteRole,
  CompetitionDetail,
  CompetitionSponsor,
  PartnershipMessage,
  CursorPaginated,
  Fixture,
  FixtureAwards,
  FixtureDetail,
  GenerateFixturesRequest,
  MatchDay,
  ProfileSheetBody,
  ProfileTeamSheet,
  MatchRaters,
  MatchReportData,
  NextSeasonRequest,
  NextSeasonResponse,
  PlayerStatsTable,
  MediaAsset,
  Membership,
  Paginated,
  ContestEntry,
  ContestResults,
  EntryRules,
  EntryStatus,
  JudgeCard,
  ScoringStage,
  StageOverride,
  StageScorecards,
  Participant,
  ProfileSummary,
  PointsPolicy,
  RosterMember,
  TeamPick,
  Post,
  Preset,
  ReactionKind,
  ReactionResult,
  Rule,
  PlayerLeagueProfile,
  DraftBoard,
  FantasyOverview,
  FantasyPlayer,
  FantasyStandingRow,
  ScoreEvent,
  ScoreAssistEntry,
  ScoringCategory,
  ScrabbleBoard,
  ScrabbleWordsEndgame,
  StandingsResponse,
  UploadTarget,
  MarketingEnquiry,
  MarketingPlacement,
  PilotSuggestion,
  PilotSuggestionKind,
  AiEventSuggestion,
  BillingConfig,
  VisibilityCheckout,
  VisibilityCheckoutKind,
  User,
  VotingRound,
  PointsMilestoneHit,
} from './models';

type Query = Record<string, string | number | boolean | undefined | null>;

function toParams(query: Query = {}): HttpParams {
  let params = new HttpParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') {
      params = params.set(key, String(value));
    }
  }
  return params;
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiBaseUrl;

  // --- Competitions ---------------------------------------------------------

  listCompetitions(query: Query = {}): Observable<Paginated<Competition>> {
    return this.http.get<Paginated<Competition>>(`${this.base}/competitions`, {
      params: toParams(query),
    });
  }

  getCompetition(id: string): Observable<CompetitionDetail> {
    return this.http.get<CompetitionDetail>(`${this.base}/competitions/${id}`);
  }

  createCompetition(body: Record<string, unknown>): Observable<CompetitionDetail> {
    return this.http.post<CompetitionDetail>(`${this.base}/competitions`, body);
  }

  recordFunnel(body: Record<string, unknown>): Observable<unknown> {
    return this.http.post(`${this.base}/funnel`, body);
  }

  updateCompetition(id: string, body: Record<string, unknown>): Observable<CompetitionDetail> {
    return this.http.patch<CompetitionDetail>(`${this.base}/competitions/${id}`, body);
  }

  deleteCompetition(id: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/competitions/${id}`);
  }

  restoreCompetition(id: string): Observable<Competition> {
    return this.http.post<Competition>(`${this.base}/competitions/${id}/restore`, {});
  }

  /** Owner-only hard delete for a competition already in the Deleted list. */
  purgeCompetition(id: string): Observable<void> {
    return this.http.post<void>(`${this.base}/competitions/${id}/purge`, {});
  }

  /** POPIA-friendly account close: anonymise profile and soft-delete owned leagues. */
  deleteAccount(): Observable<{ deleted: boolean }> {
    return this.http.post<{ deleted: boolean }>(`${this.base}/auth/me/delete`, { confirm: 'DELETE' });
  }

  listPresets(): Observable<Preset[]> {
    return this.http.get<Preset[]>(`${this.base}/competitions/presets`);
  }

  applyPreset(id: string, preset: string, replaceExisting = false) {
    return this.http.post<CompetitionDetail>(`${this.base}/competitions/${id}/apply-preset`, {
      preset,
      replace_existing: replaceExisting,
    });
  }

  joinCompetition(id: string) {
    return this.http.post(`${this.base}/competitions/${id}/join`, {});
  }

  leaveCompetition(id: string) {
    return this.http.post(`${this.base}/competitions/${id}/leave`, {});
  }

  /** Follow a public competition as a viewer for Discover / feed updates. */
  followCompetition(id: string) {
    return this.http.post(`${this.base}/competitions/${id}/follow`, {});
  }

  unfollowCompetition(id: string) {
    return this.http.delete(`${this.base}/competitions/${id}/follow`);
  }

  scheduleNextSeason(id: string, body: NextSeasonRequest) {
    return this.http.post<NextSeasonResponse>(`${this.base}/competitions/${id}/next-season`, body);
  }

  // --- Scoring configuration ------------------------------------------------

  listScoringCategories(competitionId: string): Observable<Paginated<ScoringCategory>> {
    return this.http.get<Paginated<ScoringCategory>>(
      `${this.base}/competitions/${competitionId}/scoring-categories`,
    );
  }

  createScoringCategory(competitionId: string, body: Partial<ScoringCategory>) {
    return this.http.post<ScoringCategory>(
      `${this.base}/competitions/${competitionId}/scoring-categories`,
      body,
    );
  }

  updateScoringCategory(
    competitionId: string,
    categoryId: string,
    body: Partial<ScoringCategory>,
  ) {
    return this.http.patch<ScoringCategory>(
      `${this.base}/competitions/${competitionId}/scoring-categories/${categoryId}`,
      body,
    );
  }

  deleteScoringCategory(competitionId: string, categoryId: string) {
    return this.http.delete<void>(
      `${this.base}/competitions/${competitionId}/scoring-categories/${categoryId}`,
    );
  }

  createCompetitionSponsor(
    competitionId: string,
    body: Partial<CompetitionSponsor>,
  ): Observable<CompetitionSponsor> {
    return this.http.post<CompetitionSponsor>(
      `${this.base}/competitions/${competitionId}/sponsors`,
      body,
    );
  }

  updateCompetitionSponsor(
    competitionId: string,
    sponsorId: string,
    body: Partial<CompetitionSponsor>,
  ): Observable<CompetitionSponsor> {
    return this.http.patch<CompetitionSponsor>(
      `${this.base}/competitions/${competitionId}/sponsors/${sponsorId}`,
      body,
    );
  }

  deleteCompetitionSponsor(competitionId: string, sponsorId: string): Observable<void> {
    return this.http.delete<void>(
      `${this.base}/competitions/${competitionId}/sponsors/${sponsorId}`,
    );
  }

  listPartnershipMessages(competitionId: string): Observable<PartnershipMessage[]> {
    return this.http
      .get<Paginated<PartnershipMessage> | PartnershipMessage[]>(
        `${this.base}/competitions/${competitionId}/partnership-messages`,
        { params: { page_size: 200 } },
      )
      .pipe(
        map((page) => (Array.isArray(page) ? page : page.results ?? [])),
      );
  }

  createPartnershipMessage(competitionId: string, body: string): Observable<PartnershipMessage> {
    return this.http.post<PartnershipMessage>(
      `${this.base}/competitions/${competitionId}/partnership-messages`,
      { body },
    );
  }

  createRule(competitionId: string, body: Partial<Rule>) {
    return this.http.post<Rule>(`${this.base}/competitions/${competitionId}/rules`, body);
  }

  deleteRule(competitionId: string, ruleId: string) {
    return this.http.delete<void>(`${this.base}/competitions/${competitionId}/rules/${ruleId}`);
  }

  getPointsPolicy(competitionId: string): Observable<PointsPolicy> {
    return this.http.get<PointsPolicy>(
      `${this.base}/competitions/${competitionId}/points-policy`,
    );
  }

  updatePointsPolicy(competitionId: string, body: Partial<PointsPolicy>) {
    return this.http.patch<PointsPolicy>(
      `${this.base}/competitions/${competitionId}/points-policy`,
      body,
    );
  }

  // --- Participants ---------------------------------------------------------

  listParticipants(competitionId: string): Observable<Paginated<Participant>> {
    return this.http.get<Paginated<Participant>>(
      `${this.base}/competitions/${competitionId}/participants`,
    );
  }

  createChild(competitionId: string, name: string) {
    return this.http.post<{ id: string; name?: string }>(
      `${this.base}/kids/competitions/${competitionId}/children`,
      { name },
    );
  }

  createParticipant(
    competitionId: string,
    body: Partial<Participant> & { member_ids?: string[]; user?: string },
  ) {
    return this.http.post<Participant>(
      `${this.base}/competitions/${competitionId}/participants`,
      body,
    );
  }

  createParticipants(competitionId: string, names: string[]) {
    return this.http.post<{ created: Participant[]; skipped: string[] }>(
      `${this.base}/competitions/${competitionId}/participants/bulk`,
      { names },
    );
  }

  getParticipant(competitionId: string, participantId: string) {
    return this.http.get<Participant>(
      `${this.base}/competitions/${competitionId}/participants/${participantId}`,
    );
  }

  updateParticipant(
    competitionId: string,
    participantId: string,
    body: Partial<Participant> & { admin_ids?: string[] },
  ) {
    return this.http.patch<Participant>(
      `${this.base}/competitions/${competitionId}/participants/${participantId}`,
      body,
    );
  }

  deleteParticipant(competitionId: string, participantId: string) {
    return this.http.delete<void>(
      `${this.base}/competitions/${competitionId}/participants/${participantId}`,
    );
  }

  addRosterMember(competitionId: string, participantId: string, body: Record<string, unknown>) {
    return this.http.post<RosterMember>(
      `${this.base}/competitions/${competitionId}/participants/${participantId}/roster`,
      body,
    );
  }

  updateRosterMember(
    competitionId: string,
    participantId: string,
    memberId: string,
    body: Record<string, unknown>,
  ) {
    return this.http.patch<RosterMember>(
      `${this.base}/competitions/${competitionId}/participants/${participantId}/roster/${memberId}`,
      body,
    );
  }

  fixtureAwards(competitionId: string, fixtureId: string) {
    return this.http.get<FixtureAwards>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/awards`,
    );
  }

  setFixtureAward(competitionId: string, fixtureId: string, body: Record<string, unknown>) {
    return this.http.put<FixtureAwards>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/awards`,
      body,
    );
  }

  teamSheets(competitionId: string, fixtureId: string, minute: number | null = null) {
    const query = minute === null || minute === undefined ? '' : `?minute=${minute}`;
    return this.http.get<MatchDay>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/team-sheets${query}`,
    );
  }

  profileTeamSheet(competitionId: string, participantId: string) {
    return this.http.get<ProfileTeamSheet>(
      `${this.base}/competitions/${competitionId}/participants/${participantId}/team-sheet`,
    );
  }

  saveProfileTeamSheet(competitionId: string, participantId: string, body: ProfileSheetBody) {
    return this.http.put<ProfileTeamSheet>(
      `${this.base}/competitions/${competitionId}/participants/${participantId}/team-sheet`,
      body,
    );
  }

  linkProfileTeamSheet(competitionId: string, participantId: string, fixtureId: string) {
    return this.http.post<ProfileTeamSheet>(
      `${this.base}/competitions/${competitionId}/participants/${participantId}/team-sheet/fixtures/${fixtureId}`,
      {},
    );
  }

  unlinkProfileTeamSheet(competitionId: string, participantId: string, fixtureId: string) {
    return this.http.delete<ProfileTeamSheet>(
      `${this.base}/competitions/${competitionId}/participants/${participantId}/team-sheet/fixtures/${fixtureId}`,
    );
  }

  recordSubstitution(competitionId: string, fixtureId: string, body: Record<string, unknown>) {
    return this.http.post<MatchDay>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/substitutions`,
      body,
    );
  }

  requestSubstitution(competitionId: string, fixtureId: string, body: Record<string, unknown>) {
    return this.http.post<MatchDay>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/substitution-requests`,
      body,
    );
  }

  decideSubstitutionRequest(
    competitionId: string,
    fixtureId: string,
    requestId: string,
    body: { action: 'approve' | 'decline' | 'cancel'; minute?: string | number | null },
  ) {
    return this.http.post<MatchDay>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/substitution-requests/${requestId}`,
      body,
    );
  }

  deleteSubstitution(competitionId: string, fixtureId: string, substitutionId: string) {
    return this.http.delete<MatchDay>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/substitutions/${substitutionId}`,
    );
  }

  matchRaters(competitionId: string, fixtureId: string, query = '') {
    return this.http.get<MatchRaters>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/raters`,
      { params: toParams({ q: query || undefined }) },
    );
  }

  appointRater(competitionId: string, fixtureId: string, userId: string) {
    return this.http.post<MatchRaters>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/raters`,
      { user: userId },
    );
  }

  removeRater(competitionId: string, fixtureId: string, userId: string) {
    return this.http.delete<MatchRaters>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/raters`,
      { params: toParams({ user: userId }) },
    );
  }

  submitRatings(
    competitionId: string,
    fixtureId: string,
    ratings: Array<{ player: string; rating: string }>,
  ) {
    return this.http.put<MatchRaters>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/raters/ratings`,
      { ratings },
    );
  }

  recordPlayerStat(
    competitionId: string,
    fixtureId: string,
    body: { player: string; code?: string; delta?: number; minutes?: number },
  ) {
    return this.http.post<MatchRaters>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/raters/stats`,
      body,
    );
  }

  matchReport(competitionId: string, fixtureId: string) {
    return this.http.get<MatchReportData>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/report`,
    );
  }

  saveMatchReport(competitionId: string, fixtureId: string, body: Record<string, unknown>) {
    return this.http.put<MatchReportData>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/report`,
      body,
    );
  }

  playerStats(competitionId: string) {
    return this.http.get<PlayerStatsTable>(`${this.base}/competitions/${competitionId}/player-stats`);
  }

  removeRosterMember(competitionId: string, participantId: string, memberId: string) {
    return this.http.delete<void>(
      `${this.base}/competitions/${competitionId}/participants/${participantId}/roster/${memberId}`,
    );
  }

  listTeamPicks(competitionId: string, participantId: string): Observable<TeamPick[]> {
    return this.http.get<TeamPick[]>(
      `${this.base}/competitions/${competitionId}/participants/${participantId}/picks`,
    );
  }

  offerTeamPick(competitionId: string, participantId: string, userId: string) {
    return this.http.post<TeamPick>(
      `${this.base}/competitions/${competitionId}/participants/${participantId}/picks`,
      { user: userId },
    );
  }

  /** Invites someone to the team by email; they join once they accept. */
  offerTeamPickByEmail(competitionId: string, participantId: string, email: string) {
    return this.http.post<TeamPick>(
      `${this.base}/competitions/${competitionId}/participants/${participantId}/picks`,
      { email },
    );
  }

  /**
   * Owner / league admin / team admin: create a player with no account and
   * auto-join them (no invite accept). Optional ID or birth-certificate scan.
   */
  createManualTeamPlayer(
    competitionId: string,
    participantId: string,
    body: {
      display_name: string;
      given_name?: string;
      family_name?: string;
      date_of_birth?: string;
      id_number?: string;
      phone?: string;
      email?: string;
      password?: string;
      document?: File | null;
      document_kind?: 'passport' | 'national_id' | 'birth_certificate' | '';
    },
  ) {
    const form = new FormData();
    form.append('display_name', body.display_name);
    if (body.given_name) form.append('given_name', body.given_name);
    if (body.family_name) form.append('family_name', body.family_name);
    if (body.date_of_birth) form.append('date_of_birth', body.date_of_birth);
    if (body.id_number) form.append('id_number', body.id_number);
    if (body.phone) form.append('phone', body.phone);
    if (body.email) form.append('email', body.email);
    if (body.password) form.append('password', body.password);
    if (body.document && body.document_kind) {
      form.append('document', body.document);
      form.append('document_kind', body.document_kind);
    }
    return this.http.post<TeamPick & { created_user?: Record<string, unknown> }>(
      `${this.base}/competitions/${competitionId}/participants/${participantId}/manual-players`,
      form,
    );
  }

  myPendingTeamPicks(): Observable<TeamPick[]> {
    return this.http.get<TeamPick[]>(`${this.base}/me/team-picks`);
  }

  myTeamPicks(competitionId: string): Observable<TeamPick[]> {
    return this.http.get<TeamPick[]>(`${this.base}/competitions/${competitionId}/picks`);
  }

  acceptTeamPick(competitionId: string, pickId: string) {
    return this.http.post<TeamPick>(
      `${this.base}/competitions/${competitionId}/picks/${pickId}/accept`,
      {},
    );
  }

  declineTeamPick(competitionId: string, pickId: string) {
    return this.http.post<TeamPick>(
      `${this.base}/competitions/${competitionId}/picks/${pickId}/decline`,
      {},
    );
  }

  getDraft(competitionId: string): Observable<DraftBoard> {
    return this.http.get<DraftBoard>(`${this.base}/competitions/${competitionId}/draft`);
  }

  draftPlayer(competitionId: string, userId: string) {
    return this.http.post<DraftBoard>(
      `${this.base}/competitions/${competitionId}/draft`,
      { user: userId },
    );
  }

  listMembers(competitionId: string): Observable<Paginated<Membership>> {
    return this.http.get<Paginated<Membership>>(
      `${this.base}/competitions/${competitionId}/members`,
      { params: toParams({ page_size: 100 }) },
    );
  }

  /** Sends an invite; the person becomes a member only once they accept. */
  inviteMember(competitionId: string, body: { email?: string; user_id?: string; role?: string }) {
    return this.http.post<CompetitionInvite>(
      `${this.base}/competitions/${competitionId}/members`,
      body,
    );
  }

  /** A signed link for a scorer, player or viewer. Recipients need a profile first. */
  createInviteLink(
    competitionId: string,
    body: {
      role: InviteRole;
      email?: string;
      phone?: string;
      expires_in_days?: number;
      send_email?: boolean;
    },
  ) {
    return this.http.post<InviteLink>(`${this.base}/competitions/${competitionId}/invites`, body);
  }

  previewInvite(token: string): Observable<InvitePreview> {
    return this.http.get<InvitePreview>(`${this.base}/invites/open/${encodeURIComponent(token)}`);
  }

  joinInvite(token: string): Observable<InviteJoinResult> {
    return this.http.post<InviteJoinResult>(
      `${this.base}/invites/open/${encodeURIComponent(token)}/join`,
      {},
    );
  }

  requestInvite(token: string, name: string) {
    return this.http.post<{ detail: string }>(
      `${this.base}/invites/open/${encodeURIComponent(token)}/request`,
      { name },
    );
  }

  inviteQrUrl(link: string): string {
    return `${this.base}/invites/open/qr.svg?url=${encodeURIComponent(link)}`;
  }

  competitionInvites(competitionId: string): Observable<CompetitionInvite[]> {
    return this.http.get<CompetitionInvite[]>(`${this.base}/competitions/${competitionId}/invites`);
  }

  cancelInvite(competitionId: string, inviteId: string) {
    return this.http.delete<void>(`${this.base}/competitions/${competitionId}/invites/${inviteId}`);
  }

  myInvites(): Observable<CompetitionInvite[]> {
    return this.http.get<CompetitionInvite[]>(`${this.base}/me/invites`);
  }

  answerInvite(inviteId: string, answer: 'accept' | 'decline') {
    return this.http.post<CompetitionInvite>(`${this.base}/invites/${inviteId}/${answer}`, {});
  }

  updateMember(competitionId: string, membershipId: string, body: { role: string }) {
    return this.http.patch<Membership>(
      `${this.base}/competitions/${competitionId}/members/${membershipId}`,
      body,
    );
  }

  assignReferee(competitionId: string, fixtureId: string, userId: string) {
    return this.http.post<FixtureDetail>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/referees`,
      { user: userId },
    );
  }

  removeReferee(competitionId: string, fixtureId: string, userId: string) {
    return this.http.delete<FixtureDetail>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/referees`,
      { params: toParams({ user: userId }) },
    );
  }

  pairWatch(competitionId: string, fixtureId: string) {
    return this.http.post<{ code: string; watch_path: string; token: string; expires_at: string }>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/watch/pair`,
      {},
    );
  }

  listAiSuggestions(fixtureId: string) {
    return this.http.get<AiEventSuggestion[]>(`${this.base}/fixtures/${fixtureId}/ai/suggestions`);
  }

  runAiStubDemo(fixtureId: string) {
    return this.http.post<{
      recording_id: string;
      provider: string;
      suggestions: AiEventSuggestion[];
    }>(`${this.base}/fixtures/${fixtureId}/ai/demo-stub`, {});
  }

  acceptAiSuggestion(suggestionId: string, body: Record<string, unknown> = {}) {
    return this.http.post<{ event_id: string; suggestion_id: string }>(
      `${this.base}/ai/suggestions/${suggestionId}/accept`,
      body,
    );
  }

  rejectAiSuggestion(suggestionId: string) {
    return this.http.post<{ id: string; status: string }>(
      `${this.base}/ai/suggestions/${suggestionId}/reject`,
      {},
    );
  }

  getPlayerProfile(competitionId: string, userId: string): Observable<PlayerLeagueProfile> {
    return this.http.get<PlayerLeagueProfile>(
      `${this.base}/competitions/${competitionId}/players/${userId}`,
    );
  }

  listProfiles(options?: { underAge?: number }): Observable<Paginated<ProfileSummary>> {
    const first = this.http.get<Paginated<ProfileSummary>>(`${this.base}/auth/profiles`, {
      params: toParams({
        page_size: 100,
        ...(options?.underAge != null ? { under_age: options.underAge } : {}),
      }),
    });
    return first.pipe(
      expand((page) =>
        page.next ? this.http.get<Paginated<ProfileSummary>>(page.next) : EMPTY,
      ),
      reduce(
        (all, page) => ({
          count: page.count,
          next: null,
          previous: null,
          results: all.results.concat(page.results),
        }),
        { count: 0, next: null, previous: null, results: [] as ProfileSummary[] },
      ),
    );
  }

  // --- Fixtures -------------------------------------------------------------

  listFixtures(competitionId: string, query: Query = {}): Observable<Paginated<Fixture>> {
    return this.http.get<Paginated<Fixture>>(
      `${this.base}/competitions/${competitionId}/fixtures`,
      { params: toParams(query) },
    );
  }

  /** Every fixture, page after page: a page holds at most 100, and a few seasons hold more. */
  listAllFixtures(competitionId: string, query: Query = {}): Observable<Paginated<Fixture>> {
    return this.listFixtures(competitionId, { ...query, page_size: 100 }).pipe(
      expand((page) => (page.next ? this.http.get<Paginated<Fixture>>(page.next) : EMPTY)),
      reduce(
        (all, page) => ({
          count: page.count,
          next: null,
          previous: null,
          results: all.results.concat(page.results),
        }),
        { count: 0, next: null, previous: null, results: [] as Fixture[] },
      ),
    );
  }

  getFixture(competitionId: string, fixtureId: string): Observable<FixtureDetail> {
    return this.http.get<FixtureDetail>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}`,
    );
  }

  createFixture(competitionId: string, body: Record<string, unknown>) {
    return this.http.post<Fixture>(`${this.base}/competitions/${competitionId}/fixtures`, body);
  }

  updateFixture(competitionId: string, fixtureId: string, body: Record<string, unknown>) {
    return this.http.patch<Fixture>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}`,
      body,
    );
  }

  generateFixtures(competitionId: string, body: GenerateFixturesRequest): Observable<Fixture[]> {
    return this.http.post<Fixture[]>(
      `${this.base}/competitions/${competitionId}/fixtures/generate`,
      body,
    );
  }

  advanceKnockout(competitionId: string) {
    return this.http.post<{
      advanced: boolean;
      detail?: string;
      round_number?: number;
      fixtures?: string[];
    }>(`${this.base}/competitions/${competitionId}/advance`, {});
  }

  /** The shared finished league shown from an empty My leagues list. */
  sampleLeague() {
    return this.http.get<{ competition_id: string; name: string }>(`${this.base}/demos/sample`);
  }

  /** One-tap landing demos: soccer, custom VS, custom points, or Kids — live for one hour. */
  tryDemo(kind: 'soccer' | 'custom' | 'custom_points' | 'kids') {
    return this.http.post<{
      active: boolean;
      kind: 'soccer' | 'custom' | 'custom_points' | 'kids';
      competition_id: string;
      expires_at?: string;
      teams: number;
      fixtures: number;
      played: number;
      guest?: boolean;
      access?: string;
      refresh?: string;
      user?: User;
      competition: CompetitionDetail;
    }>(`${this.base}/demos/try`, { kind });
  }

  /** `finished` builds a league whose season is already over, ready for a new season. */
  generateDemoLeague(competitionId: string, season: 'live' | 'finished' = 'live') {
    return this.http.post<{
      active: boolean;
      deleted?: boolean;
      expires_at?: string;
      teams: number;
      fixtures: number;
      played: number;
      officials?: number;
      picks?: number;
      ratings?: number;
      squad?: number;
      fantasy?: number;
      competition: CompetitionDetail;
    }>(`${this.base}/competitions/${competitionId}/demo-league`, season === 'finished' ? { season } : {});
  }

  /** Stop the one-hour purge so a demo competition can be kept after signup. */
  keepDemo(competitionId: string) {
    return this.http.post<{
      kept: boolean;
      active: boolean;
      competition_id: string;
      expires_at?: string;
      competition: CompetitionDetail;
    }>(`${this.base}/competitions/${competitionId}/keep-demo`, {});
  }

  clearDemoLeague(competitionId: string) {
    return this.http.delete<{
      active: boolean;
      deleted?: boolean;
      cleared?: boolean;
      teams: number;
      fixtures: number;
      competition?: CompetitionDetail;
    }>(`${this.base}/competitions/${competitionId}/demo-league`);
  }

  startCup(competitionId: string, body: { name?: string; stage?: string } = {}) {
    return this.http.post<{
      stage: { id: string; name: string };
      fixtures: Fixture[];
    }>(`${this.base}/competitions/${competitionId}/start-cup`, body);
  }

  setFixtureStatus(competitionId: string, fixtureId: string, status: string) {
    return this.http.post<FixtureDetail>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/set-status`,
      { status },
    );
  }

  /** Kick off, end a half, start the next half, or end the game; the server checks the order. */
  fixturePhase(competitionId: string, fixtureId: string, action: string) {
    return this.http.post<FixtureDetail>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/phase`,
      { action },
    );
  }

  shootoutKick(
    competitionId: string,
    fixtureId: string,
    body: { side: string; player: string; scored: boolean },
  ) {
    return this.http.post<FixtureDetail>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/shootout`,
      body,
    );
  }

  undoShootoutKick(competitionId: string, fixtureId: string) {
    return this.http.delete<FixtureDetail>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/shootout`,
    );
  }

  // --- Score events ---------------------------------------------------------

  getScrabbleBoard(competitionId: string, fixtureId: string): Observable<ScrabbleBoard> {
    return this.http.get<ScrabbleBoard>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/scrabble`,
    );
  }

  previewScrabbleMove(competitionId: string, fixtureId: string, body: Record<string, unknown>) {
    return this.http.post<{ words: Array<{ breakdown: string; total: number }>; bingo: boolean; bingo_bonus: number; total: number }>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/scrabble/preview`,
      body,
    );
  }

  previewScrabbleWords(competitionId: string, body: Record<string, unknown>) {
    return this.http.post<{
      words: Array<{ text?: string; breakdown: string; total: number }>;
      bingo: boolean;
      bingo_bonus: number;
      total: number;
      dictionary?: string;
    }>(`${this.base}/competitions/${competitionId}/scrabble-words/preview`, body);
  }

  submitScrabbleWords(competitionId: string, body: Record<string, unknown>) {
    return this.http.post<{
      id: string;
      awarded: string;
      note: string;
      participant_id: string;
      preview: { total: number; bingo: boolean };
    }>(`${this.base}/competitions/${competitionId}/scrabble-words`, body);
  }

  getScrabbleWordsEndgame(competitionId: string) {
    return this.http.get<{ endgame: ScrabbleWordsEndgame | null }>(
      `${this.base}/competitions/${competitionId}/scrabble-words/end`,
    );
  }

  endScrabbleWordsGame(competitionId: string, body: Record<string, unknown>) {
    return this.http.post<{ endgame: ScrabbleWordsEndgame | null; cleared?: boolean }>(
      `${this.base}/competitions/${competitionId}/scrabble-words/end`,
      body,
    );
  }

  recordScrabbleMove(competitionId: string, fixtureId: string, body: Record<string, unknown>) {
    return this.http.post<ScrabbleBoard>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/scrabble/moves`,
      body,
    );
  }

  updateScrabbleMove(competitionId: string, fixtureId: string, moveId: string, body: Record<string, unknown>) {
    return this.http.patch<ScrabbleBoard>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/scrabble/moves/${moveId}`,
      body,
    );
  }

  deleteScrabbleMove(competitionId: string, fixtureId: string, moveId: string) {
    return this.http.delete<ScrabbleBoard>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/scrabble/moves/${moveId}`,
    );
  }

  applyScrabbleRacks(competitionId: string, fixtureId: string, body: Record<string, unknown>) {
    return this.http.post<ScrabbleBoard>(
      `${this.base}/competitions/${competitionId}/fixtures/${fixtureId}/scrabble/racks`,
      body,
    );
  }

  recordEvent(fixtureId: string, body: Record<string, unknown>): Observable<ScoreEvent> {
    return this.http.post<ScoreEvent>(`${this.base}/fixtures/${fixtureId}/events`, body);
  }

  /** Remove a recorded score. A counted official result also needs the reason, which is logged. */
  deleteEvent(fixtureId: string, eventId: string, reason?: string): Observable<void> {
    const params = reason ? new HttpParams().set('amendment_reason', reason) : undefined;
    return this.http.delete<void>(`${this.base}/fixtures/${fixtureId}/events/${eventId}`, { params });
  }

  listScoreAssist(competitionId: string): Observable<ScoreAssistEntry[]> {
    return this.http.get<ScoreAssistEntry[]>(`${this.base}/competitions/${competitionId}/score-assist`);
  }

  recordScoreAssist(competitionId: string, body: Record<string, unknown>) {
    return this.http.post<{
      id?: string;
      count?: number;
      awarded?: string;
      label?: string;
      note?: string;
      pending?: boolean;
      milestones?: PointsMilestoneHit[];
    }>(`${this.base}/competitions/${competitionId}/score-assist`, body);
  }

  listScoreApprovals(competitionId: string): Observable<ScoreAssistEntry[]> {
    return this.http.get<ScoreAssistEntry[]>(
      `${this.base}/competitions/${competitionId}/score-assist/approvals`,
    );
  }

  reviewScoreAssist(
    competitionId: string,
    eventId: string,
    body: { approve: boolean; note?: string },
  ) {
    return this.http.post<ScoreAssistEntry>(
      `${this.base}/competitions/${competitionId}/score-assist/${eventId}/review`,
      body,
    );
  }

  downloadKpiReport(competitionId: string): Observable<Blob> {
    return this.http.get(`${this.base}/competitions/${competitionId}/kpi-report`, {
      responseType: 'blob',
    });
  }

  closeKpiPeriod(competitionId: string) {
    return this.http.post<{
      archived_label: string;
      starts_on: string;
      ends_on: string;
      history_count: number;
    }>(`${this.base}/competitions/${competitionId}/kpi-period/close`, {});
  }

  listVotingRounds(competitionId: string) {
    return this.http.get<VotingRound[]>(`${this.base}/competitions/${competitionId}/voting-rounds`);
  }

  openVotingRound(competitionId: string, body: Record<string, unknown>) {
    return this.http.post<VotingRound>(
      `${this.base}/competitions/${competitionId}/voting-rounds`,
      body,
    );
  }

  castVote(
    competitionId: string,
    roundId: string,
    body:
      | { participant: string }
      | { entry: string }
      | { allocations: Array<{ participant: string; votes: number } | { entry: string; votes: number }> },
  ) {
    return this.http.put<{
      round: VotingRound;
      vote: { id: string | null; participant_id: string; participant_name: string } | null;
      allocations: { participant_id: string; participant_name: string; votes: number }[];
    }>(`${this.base}/competitions/${competitionId}/voting-rounds/${roundId}/vote`, body);
  }

  closeVotingRound(competitionId: string, roundId: string) {
    return this.http.post<VotingRound>(
      `${this.base}/competitions/${competitionId}/voting-rounds/${roundId}/close`,
      {},
    );
  }

  // --- Staged contests: stages, judging, entries, weighted results -----------

  private stageUrl(competitionId: string, stageId = ''): string {
    const base = `${this.base}/competitions/${competitionId}/scoring-stages`;
    return stageId ? `${base}/${stageId}` : base;
  }

  listScoringStages(competitionId: string): Observable<ScoringStage[]> {
    return this.http
      .get<ScoringStage[] | Paginated<ScoringStage>>(this.stageUrl(competitionId))
      .pipe(map((data) => (Array.isArray(data) ? data : data.results)));
  }

  createScoringStage(competitionId: string, body: Partial<ScoringStage>) {
    return this.http.post<ScoringStage>(this.stageUrl(competitionId), body);
  }

  updateScoringStage(competitionId: string, stageId: string, body: Partial<ScoringStage>) {
    return this.http.patch<ScoringStage>(this.stageUrl(competitionId, stageId), body);
  }

  deleteScoringStage(competitionId: string, stageId: string) {
    return this.http.delete<void>(this.stageUrl(competitionId, stageId));
  }

  openScoringStage(competitionId: string, stageId: string) {
    return this.http.post<ScoringStage>(`${this.stageUrl(competitionId, stageId)}/open`, {});
  }

  closeScoringStage(competitionId: string, stageId: string) {
    return this.http.post<ScoringStage>(`${this.stageUrl(competitionId, stageId)}/close`, {});
  }

  addStageJudge(competitionId: string, stageId: string, userId: string) {
    return this.http.post<ScoringStage>(`${this.stageUrl(competitionId, stageId)}/judges`, {
      user: userId,
    });
  }

  removeStageJudge(competitionId: string, stageId: string, userId: string) {
    return this.http.delete<ScoringStage>(
      `${this.stageUrl(competitionId, stageId)}/judges/${userId}`,
    );
  }

  getScorecards(competitionId: string, stageId: string) {
    return this.http.get<StageScorecards>(`${this.stageUrl(competitionId, stageId)}/scorecards`);
  }

  submitScorecard(
    competitionId: string,
    stageId: string,
    targetId: string,
    body: { marks: Record<string, number>; comments?: Record<string, string>; comment?: string },
  ) {
    return this.http.put<{ target_id: string; my_card: JudgeCard }>(
      `${this.stageUrl(competitionId, stageId)}/scorecards/${targetId}`,
      body,
    );
  }

  listStageOverrides(competitionId: string, stageId: string) {
    return this.http.get<StageOverride[]>(`${this.stageUrl(competitionId, stageId)}/overrides`);
  }

  overrideStageScore(
    competitionId: string,
    stageId: string,
    body: { participant: string; percent: number | null; note: string },
  ) {
    return this.http.post<StageOverride[]>(
      `${this.stageUrl(competitionId, stageId)}/overrides`,
      body,
    );
  }

  getContestResults(competitionId: string, preview = false): Observable<ContestResults> {
    return this.http.get<ContestResults>(
      `${this.base}/competitions/${competitionId}/contest-results`,
      { params: preview ? { preview: '1' } : {} },
    );
  }

  listEntries(competitionId: string, status?: EntryStatus): Observable<ContestEntry[]> {
    return this.http
      .get<ContestEntry[] | Paginated<ContestEntry>>(
        `${this.base}/competitions/${competitionId}/entries`,
        { params: status ? { status, page_size: '200' } : { page_size: '200' } },
      )
      .pipe(map((data) => (Array.isArray(data) ? data : data.results)));
  }

  entryRules(competitionId: string) {
    return this.http.get<EntryRules>(`${this.base}/competitions/${competitionId}/entries/rules`);
  }

  createEntry(competitionId: string, body: Record<string, unknown>) {
    return this.http.post<ContestEntry>(`${this.base}/competitions/${competitionId}/entries`, body);
  }

  updateEntry(competitionId: string, entryId: string, body: Record<string, unknown>) {
    return this.http.patch<ContestEntry>(
      `${this.base}/competitions/${competitionId}/entries/${entryId}`,
      body,
    );
  }

  deleteEntry(competitionId: string, entryId: string) {
    return this.http.delete<void>(`${this.base}/competitions/${competitionId}/entries/${entryId}`);
  }

  moderateEntry(competitionId: string, entryId: string, status: EntryStatus, note = '') {
    return this.http.post<ContestEntry>(
      `${this.base}/competitions/${competitionId}/entries/${entryId}/moderate`,
      { status, note },
    );
  }

  // --- Standings ------------------------------------------------------------

  getStandings(competitionId: string, query: Query = {}): Observable<StandingsResponse> {
    return this.http.get<StandingsResponse>(
      `${this.base}/competitions/${competitionId}/standings`,
      { params: toParams(query) },
    );
  }

  /** PNG QR for the public table page. Private leagues have no public code. */
  shareCode(competitionId: string, url: string) {
    return this.http.get(`${this.base}/competitions/${competitionId}/share-code.png`, {
      params: { url },
      responseType: 'blob',
    });
  }

  // --- Feed -----------------------------------------------------------------

  listDiscoverPosts(query: Query = {}): Observable<CursorPaginated<Post>> {
    return this.http.get<CursorPaginated<Post>>(`${this.base}/discover/posts`, {
      params: toParams(query),
    });
  }

  listPosts(competitionId: string, query: Query = {}): Observable<CursorPaginated<Post>> {
    return this.http.get<CursorPaginated<Post>>(
      `${this.base}/competitions/${competitionId}/posts`,
      { params: toParams(query) },
    );
  }

  /** Follow a cursor-pagination `next` URL verbatim. */
  loadMorePosts(url: string): Observable<CursorPaginated<Post>> {
    return this.http.get<CursorPaginated<Post>>(url);
  }

  createPost(competitionId: string, body: Record<string, unknown>): Observable<Post> {
    return this.http.post<Post>(`${this.base}/competitions/${competitionId}/posts`, body);
  }

  deletePost(competitionId: string, postId: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/competitions/${competitionId}/posts/${postId}`);
  }

  reactToPost(
    competitionId: string,
    postId: string,
    kind: ReactionKind,
  ): Observable<ReactionResult> {
    return this.http.post<ReactionResult>(
      `${this.base}/competitions/${competitionId}/posts/${postId}/react`,
      { kind },
    );
  }

  listComments(postId: string, query: Query = {}): Observable<Paginated<Comment>> {
    return this.http.get<Paginated<Comment>>(`${this.base}/posts/${postId}/comments`, {
      params: toParams(query),
    });
  }

  createComment(
    postId: string,
    body: string,
    parent?: string | null,
    mediaAssetIds: string[] = [],
  ): Observable<Comment> {
    return this.http.post<Comment>(`${this.base}/posts/${postId}/comments`, {
      body,
      ...(parent ? { parent } : {}),
      ...(mediaAssetIds.length ? { media_asset_ids: mediaAssetIds } : {}),
    });
  }

  deleteComment(postId: string, commentId: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/posts/${postId}/comments/${commentId}`);
  }

  reactToComment(postId: string, commentId: string, kind: ReactionKind): Observable<ReactionResult> {
    return this.http.post<ReactionResult>(
      `${this.base}/posts/${postId}/comments/${commentId}/react`,
      { kind },
    );
  }

  // --- Media ----------------------------------------------------------------

  requestUpload(body: Record<string, unknown>): Observable<UploadTarget> {
    return this.http.post<UploadTarget>(`${this.base}/media/request-upload`, body);
  }

  completeUpload(mediaId: string, body: Record<string, unknown> = {}): Observable<MediaAsset> {
    return this.http.post<MediaAsset>(`${this.base}/media/${mediaId}/complete`, body);
  }

  getMediaAsset(mediaId: string): Observable<MediaAsset> {
    return this.http.get<MediaAsset>(`${this.base}/media/${mediaId}`);
  }

  // --- Billing (Paystack visibility) ----------------------------------------

  getBillingConfig() {
    return this.http.get<BillingConfig>(`${this.base}/billing/config`);
  }

  createVisibilityCheckout(competitionId: string, kind: VisibilityCheckoutKind) {
    return this.http.post<VisibilityCheckout>(`${this.base}/billing/checkouts`, {
      competition_id: competitionId,
      kind,
    });
  }

  getVisibilityCheckout(reference: string) {
    return this.http.get<VisibilityCheckout>(`${this.base}/billing/checkouts/${reference}`);
  }

  completeStubCheckout(reference: string) {
    return this.http.post<VisibilityCheckout>(
      `${this.base}/billing/checkouts/${reference}/complete-stub`,
      {},
    );
  }

  // --- Notifications --------------------------------------------------------

  registerDevice(token: string, platform: 'ios' | 'android' | 'web', deviceName = '') {
    return this.http.post(`${this.base}/devices`, {
      token,
      platform,
      device_name: deviceName,
    });
  }

  listNotifications(query: Query = {}) {
    return this.http.get<Paginated<AppNotification>>(`${this.base}/notifications`, {
      params: toParams(query),
    });
  }

  markNotificationRead(id: string) {
    return this.http.post<AppNotification>(`${this.base}/notifications/${id}/read`, {});
  }

  markAllNotificationsRead() {
    return this.http.post<{ marked_read: number }>(
      `${this.base}/notifications/mark-all-read`,
      {},
    );
  }

  // --- Fantasy --------------------------------------------------------------

  getFantasy(competitionId: string) {
    return this.http.get<FantasyOverview>(`${this.base}/competitions/${competitionId}/fantasy`);
  }

  saveFantasy(
    competitionId: string,
    body: {
      name: string;
      picks: Array<{
        player: string;
        slot: string;
        is_starter: boolean;
        is_captain: boolean;
        is_vice: boolean;
        bench_order: number;
      }>;
    },
  ) {
    return this.http.put<FantasyOverview>(`${this.base}/competitions/${competitionId}/fantasy`, body);
  }

  fantasyPlayers(
    competitionId: string,
    query: { q?: string; slot?: string; club?: string } = {},
  ) {
    return this.http.get<{ players: FantasyPlayer[]; count: number }>(
      `${this.base}/competitions/${competitionId}/fantasy/players`,
      { params: toParams(query) },
    );
  }

  fantasyStandings(competitionId: string) {
    return this.http.get<{ rows: FantasyStandingRow[]; count: number }>(
      `${this.base}/competitions/${competitionId}/fantasy/standings`,
    );
  }

  autoPickFantasy(competitionId: string) {
    return this.http.post<{
      picks: Array<{
        player: string;
        slot: string;
        is_starter: boolean;
        is_captain: boolean;
        is_vice: boolean;
        bench_order: number;
      }>;
    }>(`${this.base}/competitions/${competitionId}/fantasy/auto-pick`, {});
  }

  // --- Search ---------------------------------------------------------------

  search(query: string, type?: string, competitionId?: string) {
    return this.http.get<{ query: string; results: Record<string, unknown[]> }>(
      `${this.base}/search`,
      { params: toParams({ q: query, type, competition: competitionId }) },
    );
  }

  listPlacements(query: Query = {}): Observable<MarketingPlacement[]> {
    return this.http.get<MarketingPlacement[]>(`${this.base}/marketing/placements`, {
      params: toParams(query),
    });
  }

  sendEnquiry(body: MarketingEnquiry) {
    return this.http.post<{ ok: boolean }>(`${this.base}/marketing/enquiries`, body);
  }

  listMyPilotSuggestions() {
    return this.http.get<PilotSuggestion[]>(`${this.base}/pilot/suggestions`);
  }

  createPilotSuggestion(body: { kind: PilotSuggestionKind; title: string; body: string }) {
    return this.http.post<PilotSuggestion>(`${this.base}/pilot/suggestions`, body);
  }

  listPilotSuggestionsAdmin() {
    return this.http.get<PilotSuggestion[]>(`${this.base}/pilot/admin/suggestions`);
  }

  // —— Fair Measure Kids ——
  kidsFamily(competitionId: string) {
    return this.http.get<import('./kids.models').KidsFamily>(
      `${this.base}/kids/competitions/${competitionId}/family`,
    );
  }

  kidsBootstrap(competitionId: string, band?: string) {
    return this.http.post<{ ok: boolean; band?: string }>(
      `${this.base}/kids/competitions/${competitionId}/bootstrap`,
      band ? { band } : {},
    );
  }

  kidsChildren(competitionId: string) {
    return this.http.get<import('./kids.models').KidsChild[]>(
      `${this.base}/kids/competitions/${competitionId}/children`,
    );
  }

  kidsCreateChild(
    competitionId: string,
    body: {
      user?: string;
      name?: string;
      age?: number | null;
      grade?: string;
      pin?: string;
      pin_kind?: string;
      weekly_goal?: Record<string, unknown> | number | null;
      school_track?: boolean;
    },
  ) {
    return this.http.post<import('./kids.models').KidsChild>(
      `${this.base}/kids/competitions/${competitionId}/children`,
      body,
    );
  }

  kidsUpdateChild(
    competitionId: string,
    childId: string,
    body: Partial<{
      name: string;
      age: number | null;
      grade: string;
      weekly_goal: Record<string, unknown> | number | null;
      device_lock: boolean;
      language: string;
    }>,
  ) {
    return this.http.patch<import('./kids.models').KidsChild>(
      `${this.base}/kids/competitions/${competitionId}/children/${childId}`,
      body,
    );
  }

  kidsDeleteChild(competitionId: string, childId: string) {
    return this.http.delete(`${this.base}/kids/competitions/${competitionId}/children/${childId}`);
  }

  kidsSetPin(competitionId: string, childId: string, pin: string, pinKind = 'digits') {
    return this.http.post<{ ok: boolean; has_pin: boolean; pin_kind?: string }>(
      `${this.base}/kids/competitions/${competitionId}/children/${childId}/pin`,
      { pin, pin_kind: pinKind },
    );
  }

  kidsUnlock(competitionId: string, childId: string, pin: string, deviceLock?: boolean) {
    return this.http.post<{
      child_token: string;
      expires_in?: number;
      device_lock?: boolean;
      child: import('./kids.models').KidsChild;
      dashboard: import('./kids.models').KidsDashboard;
    }>(`${this.base}/kids/competitions/${competitionId}/children/${childId}/unlock`, {
      pin,
      device_id: kidsDeviceId(),
      ...(deviceLock === undefined ? {} : { device_lock: deviceLock }),
    });
  }

  kidsMeasures(competitionId: string, archived = false) {
    return this.http.get<import('./kids.models').KidsMeasure[]>(
      `${this.base}/kids/competitions/${competitionId}/measures`,
      { params: toParams({ archived: archived ? '1' : undefined }) },
    );
  }

  kidsCreateMeasure(
    competitionId: string,
    body: {
      name: string;
      points: number | string;
      measure_category?: string;
      frequency?: string;
      description?: string;
      max_per_day?: number;
      cooldown_minutes?: number;
      effort_tier?: string;
      definition?: string;
      evidence?: string;
      child_label?: string;
      child_ids?: string[] | null;
      track?: 'home' | 'school';
      school_spoke?: string;
    },
  ) {
    return this.http.post<import('./kids.models').KidsMeasure>(
      `${this.base}/kids/competitions/${competitionId}/measures`,
      body,
    );
  }

  kidsUpdateMeasure(
    competitionId: string,
    measureId: string,
    body: Record<string, unknown>,
  ) {
    return this.http.patch<import('./kids.models').KidsMeasure>(
      `${this.base}/kids/competitions/${competitionId}/measures/${measureId}`,
      body,
    );
  }

  kidsCopyMeasure(competitionId: string, measureId: string, childIds?: string[]) {
    return this.http.post<import('./kids.models').KidsMeasure>(
      `${this.base}/kids/competitions/${competitionId}/measures/${measureId}/copy`,
      childIds ? { child_ids: childIds } : {},
    );
  }

  kidsArchiveMeasure(competitionId: string, measureId: string, archived = true) {
    return this.http.post<import('./kids.models').KidsMeasure>(
      `${this.base}/kids/competitions/${competitionId}/measures/${measureId}/archive`,
      { archived },
    );
  }

  kidsDuplicateMeasures(competitionId: string, fromId: string, toId: string) {
    return this.http.post<{ copied: number }>(
      `${this.base}/kids/competitions/${competitionId}/children/${fromId}/duplicate-measures`,
      { to_child_id: toId },
    );
  }

  kidsCatalogue(competitionId: string) {
    return this.http.get<import('./kids.models').KidsCatalogue>(
      `${this.base}/kids/competitions/${competitionId}/catalogue`,
    );
  }

  kidsAddFromCatalogue(
    competitionId: string,
    body: { template?: string; band?: string; keys?: string[]; child_ids?: string[] | null },
  ) {
    return this.http.post<import('./kids.models').KidsMeasure[]>(
      `${this.base}/kids/competitions/${competitionId}/catalogue`,
      body,
    );
  }

  kidsToday(competitionId: string, opts: { childId?: string; childToken?: string }) {
    return this.http.get<{
      child: import('./kids.models').KidsChild;
      tasks: import('./kids.models').KidsTask[];
      device_lock?: boolean;
    }>(`${this.base}/kids/competitions/${competitionId}/today`, {
      params: toParams({ child_id: opts.childId }),
      headers: childHeaders(opts.childToken),
    });
  }

  kidsTick(
    competitionId: string,
    body: {
      category_id: string;
      note?: string;
      child_token?: string;
      child_id?: string;
      subject?: string;
      client_ref?: string;
      witnessed?: boolean;
    },
  ) {
    return this.http.post<import('./kids.models').KidsTick>(
      `${this.base}/kids/competitions/${competitionId}/ticks`,
      body,
      { headers: childHeaders(body.child_token) },
    );
  }

  kidsHistory(competitionId: string, childId: string, childToken?: string | null) {
    return this.http.get<import('./kids.models').KidsTick[]>(
      `${this.base}/kids/competitions/${competitionId}/children/${childId}/history`,
      { headers: childHeaders(childToken) },
    );
  }

  kidsSession(
    competitionId: string,
    childId: string,
    body: { celebration_seen?: boolean; language?: string; push_token?: string },
    childToken?: string | null,
  ) {
    return this.http.post<{ ok: boolean; language: string }>(
      `${this.base}/kids/competitions/${competitionId}/children/${childId}/session`,
      body,
      { headers: childHeaders(childToken) },
    );
  }

  kidsApprovals(competitionId: string) {
    return this.http.get<{
      ticks: import('./kids.models').KidsTick[];
      redemptions: import('./kids.models').KidsRedemption[];
      recent?: import('./kids.models').KidsTick[];
    }>(`${this.base}/kids/competitions/${competitionId}/approvals`);
  }

  kidsApproveAll(competitionId: string) {
    return this.http.post<{ approved: number; awarded: string; failed: string[] }>(
      `${this.base}/kids/competitions/${competitionId}/approvals/approve-all`,
      {},
    );
  }

  kidsApproveTick(competitionId: string, tickId: string) {
    return this.http.post<{
      tick: import('./kids.models').KidsTick;
      awarded: string;
      celebrate: import('./kids.models').KidsCelebrate;
    }>(`${this.base}/kids/competitions/${competitionId}/ticks/${tickId}/approve`, {});
  }

  kidsRejectTick(competitionId: string, tickId: string, reason = '') {
    return this.http.post<import('./kids.models').KidsTick>(
      `${this.base}/kids/competitions/${competitionId}/ticks/${tickId}/reject`,
      { reason },
    );
  }

  kidsRetractTick(competitionId: string, tickId: string, reason: string) {
    return this.http.post<import('./kids.models').KidsTick>(
      `${this.base}/kids/competitions/${competitionId}/ticks/${tickId}/retract`,
      { reason },
    );
  }

  kidsRewards(competitionId: string, activeOnly = true, childToken?: string | null) {
    return this.http.get<import('./kids.models').KidsReward[]>(
      `${this.base}/kids/competitions/${competitionId}/rewards`,
      { params: toParams({ active: activeOnly ? '1' : '0' }), headers: childHeaders(childToken) },
    );
  }

  kidsCreateReward(
    competitionId: string,
    body: {
      name: string;
      cost: number | string;
      kind?: string;
      description?: string;
      max_per_week?: number | null;
      saving_goal?: boolean;
    },
  ) {
    return this.http.post<import('./kids.models').KidsReward>(
      `${this.base}/kids/competitions/${competitionId}/rewards`,
      body,
    );
  }

  kidsUpdateReward(competitionId: string, rewardId: string, body: Record<string, unknown>) {
    return this.http.patch<import('./kids.models').KidsReward>(
      `${this.base}/kids/competitions/${competitionId}/rewards/${rewardId}`,
      body,
    );
  }

  kidsRedeem(
    competitionId: string,
    body: {
      reward_id: string;
      note?: string;
      child_token?: string;
      child_id?: string;
    },
  ) {
    return this.http.post<import('./kids.models').KidsRedemption>(
      `${this.base}/kids/competitions/${competitionId}/redeem`,
      body,
      { headers: childHeaders(body.child_token) },
    );
  }

  kidsApproveRedemption(competitionId: string, redemptionId: string) {
    return this.http.post<import('./kids.models').KidsRedemption>(
      `${this.base}/kids/competitions/${competitionId}/redemptions/${redemptionId}/approve`,
      {},
    );
  }

  kidsDenyRedemption(competitionId: string, redemptionId: string) {
    return this.http.post<import('./kids.models').KidsRedemption>(
      `${this.base}/kids/competitions/${competitionId}/redemptions/${redemptionId}/deny`,
      {},
    );
  }

  kidsDashboard(competitionId: string, childId: string, childToken?: string | null) {
    return this.http.get<import('./kids.models').KidsDashboard>(
      `${this.base}/kids/competitions/${competitionId}/children/${childId}/dashboard`,
      { headers: childHeaders(childToken) },
    );
  }

  kidsWeeklyReport(competitionId: string, childId?: string) {
    return this.http.get<import('./kids.models').KidsWeeklyReport>(
      `${this.base}/kids/competitions/${competitionId}/weekly-report`,
      { params: toParams({ child_id: childId }) },
    );
  }

  kidsTermReport(competitionId: string, childId?: string) {
    return this.http.get<import('./kids.models').KidsTermReport>(
      `${this.base}/kids/competitions/${competitionId}/term-report`,
      { params: toParams({ child_id: childId }) },
    );
  }

  kidsExamBands(competitionId: string) {
    return this.http.get<import('./kids.models').KidsExamBand[]>(
      `${this.base}/kids/competitions/${competitionId}/exam-bands`,
    );
  }

  kidsExamScore(
    competitionId: string,
    body: { child_id: string; percent: number | string; subject?: string; taken_on?: string },
  ) {
    return this.http.post<{
      band: string;
      band_points: string;
      improvement_bonus: string;
      awarded: string;
      event_id: string | null;
      celebrate: import('./kids.models').KidsCelebrate;
    }>(`${this.base}/kids/competitions/${competitionId}/exam-score`, body);
  }
}
