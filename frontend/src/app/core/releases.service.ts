import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Observable, firstValueFrom, tap } from 'rxjs';

import { environment } from '../../environments/environment';
import { AuthService } from './auth.service';

export type FeatureKey =
  | 'games'
  | 'football'
  | 'scouting'
  | 'fantasy'
  | 'discover'
  | 'pilot'
  | 'partnerships'
  | 'horses'
  | 'kids'
  | 'cleanup'
  | 'workplace'
  | 'classic_wizard';

export interface ReleaseState {
  features: Partial<Record<FeatureKey, boolean>>;
  platform_admin: boolean;
  /** Only the platform owner account may delete every competition. */
  clear_leagues?: boolean;
  /** Owner wipe account: deleting a competition removes it permanently. */
  purge_on_delete?: boolean;
}

export interface ClearedCounts {
  competitions: number;
  fixtures: number;
  participants: number;
  games_events: number;
}

export interface ReleaseFeature {
  key: FeatureKey;
  label: string;
  description: string;
  live: boolean;
}

export interface ReleaseSport {
  key: string;
  label: string;
  icon: string;
  kind: string;
  group: string;
  group_label: string;
  family_label: string;
  live: boolean;
  competitions: number;
}

export interface ReleaseCatalogue {
  features: ReleaseFeature[];
  sports: ReleaseSport[];
}

export interface PlatformCompetition {
  id: string;
  name: string;
  sport: string;
  preset: string;
  preset_label: string;
  sport_live: boolean;
  status: string;
  is_private: boolean;
  platform_hidden: boolean;
  owner: string;
  participants: number;
  created_at: string;
}

export type AnalyticsRange = '7d' | '30d' | '90d';

export interface AnalyticsMetric {
  lifetime: number;
  range: number;
}

export interface AnalyticsPoint {
  date: string;
  count: number;
}

export interface PlatformAccountRow {
  id: string;
  email: string;
  display_name: string;
  given_name: string;
  family_name: string;
  phone: string;
  city: string;
  country: string;
  is_active: boolean;
  is_staff: boolean;
  is_demo?: boolean;
  email_verified: boolean;
  date_joined: string | null;
  last_login: string | null;
  memberships: number;
}

export interface PlatformAccountDetail extends PlatformAccountRow {
  headline: string;
  bio: string;
  social_providers: string[];
  competitions: Array<{
    id: string;
    name: string;
    role: string;
    joined_at: string | null;
    is_private: boolean;
    sport: string;
  }>;
}

export interface PlatformAccountList {
  count: number;
  page: number;
  page_size: number;
  results: PlatformAccountRow[];
}

export interface PlatformAccountQuery {
  category?: 'real' | 'testing';
  q?: string;
  active?: '1' | '0' | '';
  staff?: '1' | '0' | '';
  verified?: '1' | '0' | '';
  page?: number;
  page_size?: number;
}

export interface PlatformAnalytics {
  range: AnalyticsRange;
  from: string;
  to: string;
  totals: {
    users: AnalyticsMetric;
    competitions_created: AnalyticsMetric;
    competitions_active: AnalyticsMetric;
    demos_started: AnalyticsMetric;
    sign_ins: AnalyticsMetric;
  };
  series: {
    registrations: AnalyticsPoint[];
    competitions: AnalyticsPoint[];
    demos: AnalyticsPoint[];
    sign_ins: AnalyticsPoint[];
  };
  tables: {
    competitions_by_sport: { sport: string; count: number }[];
    competitions_by_status: { status: string; count: number }[];
    demos_by_kind: { kind: string; count: number }[];
    recent_registrations: {
      display_name: string;
      email_masked: string;
      joined_at: string;
    }[];
  };
  traffic: { connected: boolean; provider: string | null };
}

/** Until the server answers, features are assumed open except the horse register. */
const OPTIMISTIC: Record<FeatureKey, boolean> = {
  games: true,
  football: true,
  scouting: true,
  fantasy: true,
  discover: true,
  pilot: false,
  partnerships: true,
  horses: false,
  kids: true,
  cleanup: true,
  workplace: true,
  classic_wizard: false,
};

@Injectable({ providedIn: 'root' })
export class ReleasesService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly base = environment.apiBaseUrl;

  private readonly state = signal<ReleaseState | null>(null);
  private pending: Promise<ReleaseState | null> | null = null;

  readonly platformAdmin = computed(() => this.state()?.platform_admin ?? false);
  readonly canClearLeagues = computed(() => this.state()?.clear_leagues ?? false);
  readonly purgeOnDelete = computed(() => this.state()?.purge_on_delete ?? false);

  constructor() {
    effect(() => {
      this.auth.user();
      untracked(() => void this.refresh());
    });
  }

  /** Released to everyone. The platform admin sees exactly what the public sees. */
  isOpen(feature: FeatureKey): boolean {
    return this.state()?.features[feature] ?? OPTIMISTIC[feature];
  }

  refresh(): Promise<ReleaseState | null> {
    this.pending = firstValueFrom(this.http.get<ReleaseState>(`${this.base}/platform/releases`))
      .then((state) => {
        this.state.set(state);
        return state;
      })
      .catch(() => this.state());
    return this.pending;
  }

  ready(): Promise<ReleaseState | null> {
    return this.state() ? Promise.resolve(this.state()) : (this.pending ?? this.refresh());
  }

  catalogue(): Observable<ReleaseCatalogue> {
    return this.http.get<ReleaseCatalogue>(`${this.base}/platform/admin/releases`);
  }

  setLive(kind: 'sport' | 'feature', keys: string[], live: boolean): Observable<ReleaseCatalogue> {
    return this.http
      .post<ReleaseCatalogue>(`${this.base}/platform/admin/releases`, { kind, keys, live })
      .pipe(tap(() => void this.refresh()));
  }

  competitions(search = '', hiddenOnly = false): Observable<{ count: number; results: PlatformCompetition[] }> {
    let params = new HttpParams();
    if (search) params = params.set('search', search);
    if (hiddenOnly) params = params.set('hidden', '1');
    return this.http.get<{ count: number; results: PlatformCompetition[] }>(
      `${this.base}/platform/admin/competitions`,
      { params },
    );
  }

  clearAllCompetitions(confirm: string): Observable<{ cleared: ClearedCounts }> {
    return this.http.post<{ cleared: ClearedCounts }>(`${this.base}/platform/admin/competitions/clear`, {
      confirm,
    });
  }

  setCompetitionHidden(id: string, hidden: boolean): Observable<PlatformCompetition> {
    return this.http.patch<PlatformCompetition>(`${this.base}/platform/admin/competitions/${id}`, {
      platform_hidden: hidden,
    });
  }

  analytics(range: AnalyticsRange = '30d'): Observable<PlatformAnalytics> {
    const params = new HttpParams().set('range', range);
    return this.http.get<PlatformAnalytics>(`${this.base}/platform/admin/analytics`, { params });
  }

  accounts(query: PlatformAccountQuery = {}): Observable<PlatformAccountList> {
    let params = new HttpParams();
    if (query.category) params = params.set('category', query.category);
    if (query.q) params = params.set('q', query.q);
    if (query.active) params = params.set('active', query.active);
    if (query.staff) params = params.set('staff', query.staff);
    if (query.verified) params = params.set('verified', query.verified);
    if (query.page) params = params.set('page', String(query.page));
    if (query.page_size) params = params.set('page_size', String(query.page_size));
    return this.http.get<PlatformAccountList>(`${this.base}/platform/admin/accounts`, { params });
  }

  deleteTestingAccount(id: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/platform/admin/accounts/${id}`);
  }

  account(id: string): Observable<PlatformAccountDetail> {
    return this.http.get<PlatformAccountDetail>(`${this.base}/platform/admin/accounts/${id}`);
  }
}

export function featureGuard(feature: FeatureKey): CanActivateFn {
  return async () => {
    const releases = inject(ReleasesService);
    const router = inject(Router);
    await releases.ready();
    return releases.isOpen(feature) ? true : router.createUrlTree(['/tabs/competitions']);
  };
}

export const platformAdminGuard: CanActivateFn = async () => {
  const releases = inject(ReleasesService);
  const router = inject(Router);
  await releases.ready();
  return releases.platformAdmin() ? true : router.createUrlTree(['/tabs/competitions']);
};
