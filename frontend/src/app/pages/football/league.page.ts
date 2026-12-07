import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import {
  IonBackButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonSegment,
  IonSegmentButton,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';

import { AuthService } from '../../core/auth.service';
import { extractErrorMessage } from '../../core/error-message';
import type { FixtureCard, LeagueDetail, ScorerCard, StandingCard } from '../../core/football.models';
import { FootballService } from '../../core/football.service';
import { BackHrefPipe } from '../../shared/back-href.pipe';
import { CrestComponent } from './crest.component';
import { isFinishedStatus, isLiveStatus } from './football-format';
import { MatchRowComponent } from './match-row.component';

@Component({
  selector: 'fm-football-league',
  standalone: true,
  imports: [
    DatePipe,
    BackHrefPipe,
    RouterLink,
    IonHeader,
    IonToolbar,
    IonButtons,
    IonBackButton,
    IonTitle,
    IonContent,
    IonSegment,
    IonSegmentButton,
    CrestComponent,
    MatchRowComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './football.scss',
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button [defaultHref]="'/tabs/football' | backHref" />
        </ion-buttons>
        <ion-title>{{ detail()?.league?.name || 'League' }}</ion-title>
        <ion-buttons slot="end">
          @if (detail(); as page) {
            <button type="button" class="follow" [class.on]="page.league.following" (click)="toggle()">
              {{ page.league.following ? 'Following' : 'Follow' }}
            </button>
          }
        </ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      @if (loading()) {
        <p class="empty">Loading…</p>
      } @else if (error()) {
        <p class="empty">{{ error() }}</p>
      } @else if (detail(); as page) {
        <div class="fm-card hero-head">
          <fm-crest [name]="page.league.name" [letters]="page.league.initials" [logo]="page.league.logo_url" />
          <span class="grow">
            <strong>{{ page.league.name }}</strong>
            <div class="meta">{{ page.league.country }}</div>
            @if (page.last_updated) {
              <div class="meta">Last updated {{ page.last_updated | date: 'd MMM, HH:mm' }}</div>
            }
          </span>
        </div>
        @if (page.notice) {
          <p class="notice">{{ page.notice }}</p>
        }
        <div class="segment-wrap">
          <ion-segment scrollable [value]="tab()" (ionChange)="setTab($event)">
            <ion-segment-button value="fixtures">Fixtures</ion-segment-button>
            <ion-segment-button value="results">Results</ion-segment-button>
            <ion-segment-button value="live">Live</ion-segment-button>
            <ion-segment-button value="table">Standings</ion-segment-button>
            <ion-segment-button value="scorers">Top scorers</ion-segment-button>
          </ion-segment>
        </div>

        @switch (tab()) {
          @case ('table') {
            @if (!standings().length) {
              <p class="empty">No table saved yet.</p>
            } @else {
              <div class="fm-card table-wrap">
                <table class="table">
                  <thead>
                    <tr>
                      <th class="club">#</th>
                      <th class="club">Team</th>
                      <th>P</th>
                      <th>GD</th>
                      <th>Pts</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (row of standings(); track row.team.id) {
                      <tr>
                        <td>{{ row.rank }}</td>
                        <td class="club">
                          <a [routerLink]="['/tabs/football/teams', row.team.id]">{{ row.team.name }}</a>
                        </td>
                        <td>{{ row.played }}</td>
                        <td>{{ row.goal_diff }}</td>
                        <td>{{ row.points }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          }
          @case ('scorers') {
            @if (!scorers().length) {
              <p class="empty">No scorers saved yet.</p>
            } @else {
              <div class="fm-card">
                @for (row of scorers(); track row.player_name + row.rank) {
                  <p>
                    <strong>{{ row.rank }}. {{ row.player_name }}</strong>
                    — {{ row.goals }} goals
                    @if (row.team) {
                      <a [routerLink]="['/tabs/football/teams', row.team.id]">{{ row.team.name }}</a>
                    }
                  </p>
                }
              </div>
            }
          }
          @default {
            @for (match of visibleFixtures(); track match.id) {
              <div class="fm-card">
                <fm-match-row [match]="match" />
              </div>
            } @empty {
              <p class="empty">Nothing in this list yet.</p>
            }
          }
        }
        <p class="credit">{{ page.attribution }}</p>
      }
    </ion-content>
  `,
})
export class FootballLeaguePage {
  private readonly football = inject(FootballService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly auth = inject(AuthService);

  readonly loading = signal(true);
  readonly error = signal('');
  readonly detail = signal<LeagueDetail | null>(null);
  readonly fixtures = signal<FixtureCard[]>([]);
  readonly standings = signal<StandingCard[]>([]);
  readonly scorers = signal<ScorerCard[]>([]);
  readonly tab = signal('fixtures');
  readonly busy = signal(false);

  constructor() {
    const id = this.route.snapshot.paramMap.get('id') || '';
    forkJoin({
      detail: this.football.league(id),
      fixtures: this.football.fixtures(id, 'all'),
      standings: this.football.standings(id),
      scorers: this.football.scorers(id),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (payload) => {
          this.detail.set(payload.detail);
          this.fixtures.set(payload.fixtures.results);
          this.standings.set(payload.standings.results);
          this.scorers.set(payload.scorers.results);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.error.set(extractErrorMessage(err, 'Could not load this league.'));
        },
      });
  }

  visibleFixtures(): FixtureCard[] {
    const rows = this.fixtures();
    if (this.tab() === 'live') return rows.filter((row) => isLiveStatus(row.status));
    if (this.tab() === 'results') return rows.filter((row) => isFinishedStatus(row.status));
    if (this.tab() === 'fixtures') {
      return rows.filter((row) => !isFinishedStatus(row.status) && !isLiveStatus(row.status));
    }
    return rows;
  }

  setTab(event: Event): void {
    const value = (event as CustomEvent).detail?.value;
    if (typeof value === 'string' && value) this.tab.set(value);
  }

  toggle(): void {
    const page = this.detail();
    if (!page) return;
    if (!this.auth.isAuthenticated()) {
      void this.router.navigate(['/login'], { queryParams: { next: this.router.url } });
      return;
    }
    if (this.busy()) return;
    this.busy.set(true);
    const done = () => {
      this.detail.set({
        ...page,
        league: { ...page.league, following: !page.league.following },
      });
      this.busy.set(false);
    };
    const failed = () => this.busy.set(false);
    if (page.league.following) {
      this.football.unfollowLeague(page.league.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: done,
        error: failed,
      });
      return;
    }
    this.football.followLeague(page.league.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: done,
      error: failed,
    });
  }
}
