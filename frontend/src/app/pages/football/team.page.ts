import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  IonBackButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';

import { AuthService } from '../../core/auth.service';
import { extractErrorMessage } from '../../core/error-message';
import type { TeamDetail } from '../../core/football.models';
import { FootballService } from '../../core/football.service';
import { BackHrefPipe } from '../../shared/back-href.pipe';
import { CrestComponent } from './crest.component';
import { MatchRowComponent } from './match-row.component';

@Component({
  selector: 'fm-football-team',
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
        <ion-title>{{ page()?.team?.name || 'Team' }}</ion-title>
        <ion-buttons slot="end">
          @if (page(); as team) {
            <button type="button" class="follow" [class.on]="team.team.following" (click)="toggle()">
              {{ team.team.following ? 'Following' : 'Follow' }}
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
      } @else if (page(); as data) {
        <div class="fm-card">
          <div class="hero-head">
            <fm-crest [name]="data.team.name" [letters]="data.team.initials" [logo]="data.team.logo_url" />
            <span class="grow">
              <strong>{{ data.team.name }}</strong>
              <div class="meta">{{ data.team.country }}</div>
              @if (data.team.venue) {
                <div class="meta">{{ data.team.venue }}</div>
              }
            </span>
          </div>
          @if (data.form.length) {
            <div class="form" aria-label="Recent form">
              @for (mark of data.form; track $index) {
                <span class="mark" [class.W]="mark === 'W'" [class.D]="mark === 'D'" [class.L]="mark === 'L'">{{ mark }}</span>
              }
            </div>
          }
          @if (data.position) {
            <p>
              {{ data.position.rank }}{{ ordinal(data.position.rank) }} in
              <a [routerLink]="['/tabs/football/leagues', data.position.league_id]">{{ data.position.league_name }}</a>
              · {{ data.position.points }} pts
            </p>
          }
          @if (data.last_updated) {
            <p class="meta">Last updated {{ data.last_updated | date: 'd MMM, HH:mm' }}</p>
          }
        </div>

        <h3 class="fm-section-title">Next match</h3>
        @if (data.next_match) {
          <div class="fm-card"><fm-match-row [match]="data.next_match" /></div>
        } @else {
          <p class="empty">No upcoming match saved.</p>
        }

        <h3 class="fm-section-title">Recent results</h3>
        @for (match of data.results; track match.id) {
          <div class="fm-card"><fm-match-row [match]="match" /></div>
        } @empty {
          <p class="empty">No results saved yet.</p>
        }

        <h3 class="fm-section-title">Squad</h3>
        @if (!data.squad.length) {
          <p class="empty">Squad list is not available yet.</p>
        } @else {
          <ul class="squad">
            @for (player of data.squad; track player.name) {
              <li>
                <span>{{ player.name }}</span>
                <span class="meta">{{ player.position }} {{ player.number != null ? '· ' + player.number : '' }}</span>
              </li>
            }
          </ul>
        }
        <p class="credit">{{ data.attribution }}</p>
      }
    </ion-content>
  `,
})
export class FootballTeamPage {
  private readonly football = inject(FootballService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly auth = inject(AuthService);

  readonly loading = signal(true);
  readonly error = signal('');
  readonly page = signal<TeamDetail | null>(null);
  readonly busy = signal(false);

  constructor() {
    const id = this.route.snapshot.paramMap.get('id') || '';
    this.football
      .team(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.page.set(page);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.error.set(extractErrorMessage(err, 'Could not load this team.'));
        },
      });
  }

  ordinal(rank: number): string {
    const mod = rank % 10;
    if (mod === 1 && rank !== 11) return 'st';
    if (mod === 2 && rank !== 12) return 'nd';
    if (mod === 3 && rank !== 13) return 'rd';
    return 'th';
  }

  toggle(): void {
    const page = this.page();
    if (!page) return;
    if (!this.auth.isAuthenticated()) {
      void this.router.navigate(['/login'], { queryParams: { next: this.router.url } });
      return;
    }
    if (this.busy()) return;
    this.busy.set(true);
    const done = () => {
      this.page.set({ ...page, team: { ...page.team, following: !page.team.following } });
      this.busy.set(false);
    };
    const failed = () => this.busy.set(false);
    if (page.team.following) {
      this.football.unfollowTeam(page.team.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: done,
        error: failed,
      });
      return;
    }
    this.football.followTeam(page.team.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: done,
      error: failed,
    });
  }
}
