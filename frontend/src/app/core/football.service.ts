import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../environments/environment';
import type {
  FixtureList,
  FollowList,
  FootballHome,
  FootballSearch,
  FootballStatus,
  FootballUpdates,
  LeagueCard,
  LeagueDetail,
  MatchDetail,
  ScorerList,
  StandingList,
  TeamCard,
  TeamDetail,
} from './football.models';

@Injectable({ providedIn: 'root' })
export class FootballService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/football`;

  status(): Observable<FootballStatus> {
    return this.http.get<FootballStatus>(`${this.base}/status`);
  }

  home(): Observable<FootballHome> {
    return this.http.get<FootballHome>(`${this.base}/home`);
  }

  search(query: string, region = ''): Observable<FootballSearch> {
    let params = new HttpParams();
    if (query.trim()) params = params.set('q', query.trim());
    if (region) params = params.set('region', region);
    return this.http.get<FootballSearch>(`${this.base}/search`, { params });
  }

  league(id: string): Observable<LeagueDetail> {
    return this.http.get<LeagueDetail>(`${this.base}/leagues/${id}`);
  }

  fixtures(id: string, view = 'all'): Observable<FixtureList> {
    return this.http.get<FixtureList>(`${this.base}/leagues/${id}/fixtures`, {
      params: new HttpParams().set('view', view),
    });
  }

  standings(id: string): Observable<StandingList> {
    return this.http.get<StandingList>(`${this.base}/leagues/${id}/standings`);
  }

  scorers(id: string): Observable<ScorerList> {
    return this.http.get<ScorerList>(`${this.base}/leagues/${id}/scorers`);
  }

  team(id: string): Observable<TeamDetail> {
    return this.http.get<TeamDetail>(`${this.base}/teams/${id}`);
  }

  match(id: string): Observable<MatchDetail> {
    return this.http.get<MatchDetail>(`${this.base}/matches/${id}`);
  }

  updates(): Observable<FootballUpdates> {
    return this.http.get<FootballUpdates>(`${this.base}/updates`);
  }

  follows(): Observable<FollowList> {
    return this.http.get<FollowList>(`${this.base}/follows`);
  }

  followLeague(id: string): Observable<LeagueCard> {
    return this.http.post<LeagueCard>(`${this.base}/leagues/${id}/follow`, {});
  }

  unfollowLeague(id: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/leagues/${id}/follow`);
  }

  followTeam(id: string): Observable<TeamCard> {
    return this.http.post<TeamCard>(`${this.base}/teams/${id}/follow`, {});
  }

  unfollowTeam(id: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/teams/${id}/follow`);
  }
}
