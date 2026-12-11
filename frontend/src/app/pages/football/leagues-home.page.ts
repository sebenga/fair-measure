import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { interval } from 'rxjs';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonRefresher,
  IonRefresherContent,
  IonSkeletonText,
  IonTitle,
  IonToolbar,
  type RefresherCustomEvent,
} from '@ionic/angular/standalone';

import { AuthService } from '../../core/auth.service';
import { extractErrorMessage } from '../../core/error-message';
import type { FootballHome, LeagueCard } from '../../core/football.models';
import { FootballService } from '../../core/football.service';
import { CrestComponent } from './crest.component';
import { MatchRowComponent } from './match-row.component';

@Component({
  selector: 'fm-leagues-home',
  standalone: true,
  imports: [
    DatePipe,
    NgTemplateOutlet,
    RouterLink,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
    IonRefresher,
    IonRefresherContent,
    IonSkeletonText,
    CrestComponent,
    MatchRowComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './football.scss',
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Leagues</ion-title>
        <ion-buttons slot="end">
          <ion-button routerLink="/tabs/football/search" aria-label="Search leagues">
            <ion-icon slot="icon-only" name="search-outline" />
          </ion-button>
          @if (auth.isAuthenticated()) {
            <ion-button routerLink="/tabs/football/updates">Updates</ion-button>
          }
        </ion-buttons>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="reload($event)">
        <ion-refresher-content />
      </ion-refresher>

      <div class="page-body">
        @if (loading()) {
          <div class="fm-card">
            <ion-skeleton-text animated style="width: 46%; height: 22px" />
            <ion-skeleton-text animated style="width: 80%" />
            <ion-skeleton-text animated style="width: 66%" />
          </div>
        } @else if (error()) {
          <div class="fm-card">
            <p>{{ error() }}</p>
            <ion-button size="small" (click)="load()">Try again</ion-button>
          </div>
        } @else if (home()?.coming_soon) {
          <div class="coming">
            <ion-icon name="football-outline" aria-hidden="true" />
            <h2>Leagues are coming soon</h2>
            <p>
              The Betway Premiership, live scores and tables will show up here once the
              football feed is connected. Nothing is broken — there just isn't a feed yet.
            </p>
          </div>
        } @else if (home(); as data) {
          @if (data.psl; as psl) {
            <section class="hero">
              <a class="hero-head" [routerLink]="['/tabs/football/leagues', psl.league.id]">
                <fm-crest
                  tone="on-hero"
                  [name]="psl.league.name"
                  [letters]="psl.league.initials"
                  [logo]="psl.league.logo_url"
                />
                <span class="grow">
                  <p class="eyebrow">South Africa</p>
                  <h2>{{ psl.league.name }}</h2>
                </span>
              </a>
              @for (match of psl.live; track match.id) {
                <p class="live-pill"><span class="dot"></span> Live</p>
                <fm-match-row [match]="match" tone="on-hero" />
              }
              @if (!psl.live.length) {
                @for (match of psl.next_fixtures.slice(0, 1); track match.id) {
                  <p class="meta">Next</p>
                  <fm-match-row [match]="match" tone="on-hero" />
                } @empty {
                  @for (match of (psl.recent_results || []).slice(0, 1); track match.id) {
                    <p class="meta">Latest result</p>
                    <fm-match-row [match]="match" tone="on-hero" />
                  }
                }
              }
              @if (psl.table.length) {
                <div class="table-wrap">
                  @if (psl.table_season && psl.league.current_season && psl.table_season !== psl.league.current_season) {
                    <p class="meta">Table · {{ psl.table_season }} season</p>
                  }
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
                      @for (row of psl.table.slice(0, 4); track row.team.id) {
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
              @if (psl.last_updated) {
                <p class="meta">Last updated {{ psl.last_updated | date: 'd MMM, HH:mm' }}</p>
              }
            </section>
          }

          <h3 class="fm-section-title">South Africa</h3>
          @for (league of data.south_africa; track league.id) {
            <ng-container [ngTemplateOutlet]="leagueRow" [ngTemplateOutletContext]="{ $implicit: league }" />
          } @empty {
            <p class="empty">Other South African competitions will appear here.</p>
          }

          <h3 class="fm-section-title">Africa</h3>
          @for (league of data.africa; track league.id) {
            <ng-container [ngTemplateOutlet]="leagueRow" [ngTemplateOutletContext]="{ $implicit: league }" />
          } @empty {
            <p class="empty">Featured African leagues will appear here.</p>
          }

          <h3 class="fm-section-title">World</h3>
          @for (league of data.global; track league.id) {
            <ng-container [ngTemplateOutlet]="leagueRow" [ngTemplateOutletContext]="{ $implicit: league }" />
          } @empty {
            <p class="empty">Featured world leagues will appear here.</p>
          }

          <h3 class="fm-section-title">Following</h3>
          @if (!auth.isAuthenticated()) {
            <p class="empty">Sign in to follow a league or a club and get kick-off, goal and full-time updates.</p>
          } @else if (!data.following.leagues.length && !data.following.teams.length) {
            <p class="empty">You are not following anyone yet. Open a league or a club and tap Follow.</p>
          } @else {
            @for (league of data.following.leagues; track league.id) {
              <ng-container [ngTemplateOutlet]="leagueRow" [ngTemplateOutletContext]="{ $implicit: league }" />
            }
            @for (team of data.following.teams; track team.id) {
              <a class="team-row" [routerLink]="['/tabs/football/teams', team.id]">
                <fm-crest [name]="team.name" [letters]="team.initials" [logo]="team.logo_url" />
                <span class="grow"><strong>{{ team.name }}</strong><small>{{ team.country }}</small></span>
              </a>
            }
            <p class="empty"><a routerLink="/tabs/football/updates">My updates</a></p>
          }

          <p class="credit">{{ data.attribution }}</p>
        }
      </div>

      <ng-template #leagueRow let-league>
        <a class="league-row" [routerLink]="['/tabs/football/leagues', league.id]">
          <fm-crest [name]="league.name" [letters]="league.initials" [logo]="league.logo_url" />
          <span class="grow">
            <strong>{{ league.name }}</strong>
            <small>{{ league.country }}</small>
          </span>
          <ion-icon name="chevron-forward-outline" aria-hidden="true" />
        </a>
      </ng-template>
    </ion-content>
  `,
})
export class LeaguesHomePage {
  private readonly football = inject(FootballService);
  private readonly destroyRef = inject(DestroyRef);
  readonly auth = inject(AuthService);

  readonly loading = signal(true);
  readonly error = signal('');
  readonly home = signal<FootballHome | null>(null);
  private polling = false;

  constructor() {
    this.load();
  }

  reload(event: RefresherCustomEvent): void {
    this.load(() => event.target.complete());
  }

  load(done?: () => void): void {
    this.football
      .home()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (home) => {
          this.home.set(home);
          this.loading.set(false);
          this.error.set('');
          this.watchLive(home);
          done?.();
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.error.set(extractErrorMessage(err, 'Could not load leagues.'));
          done?.();
        },
      });
  }

  private watchLive(home: FootballHome): void {
    if (this.polling || !home.psl?.live.length) return;
    this.polling = true;
    const seconds = Math.max(home.live_poll_seconds || 60, 15);
    interval(seconds * 1000)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.load());
  }
}
