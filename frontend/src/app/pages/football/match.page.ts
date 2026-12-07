import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { interval } from 'rxjs';
import {
  IonBackButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';

import { extractErrorMessage } from '../../core/error-message';
import type { MatchDetail } from '../../core/football.models';
import { FootballService } from '../../core/football.service';
import { BackHrefPipe } from '../../shared/back-href.pipe';
import { CrestComponent } from './crest.component';
import { isLiveStatus, scoreText, statusLine } from './football-format';

@Component({
  selector: 'fm-football-match',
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
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './football.scss',
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button [defaultHref]="'/tabs/football' | backHref" />
        </ion-buttons>
        <ion-title>Match</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      @if (loading()) {
        <p class="empty">Loading…</p>
      } @else if (error()) {
        <p class="empty">{{ error() }}</p>
      } @else if (page(); as data) {
        <div class="board">
          @if (isLiveStatus(data.match.status)) {
            <p class="live-pill"><span class="dot"></span> Live</p>
          }
          <p class="kick">
            <a [routerLink]="['/tabs/football/leagues', data.match.league_id]">{{ data.match.league_name }}</a>
            · {{ data.match.kickoff | date: 'EEE d MMM, HH:mm' }}
          </p>
          <div class="match">
            <a class="side" [routerLink]="['/tabs/football/teams', data.match.home.id]">
              <fm-crest [name]="data.match.home.name" [letters]="data.match.home.initials" [logo]="data.match.home.logo_url" />
              <span>{{ data.match.home.name }}</span>
            </a>
            <span class="score">
              <strong class="big">{{ scoreText(data.match.home.score) }} – {{ scoreText(data.match.away.score) }}</strong>
            </span>
            <a class="side away" [routerLink]="['/tabs/football/teams', data.match.away.id]">
              <fm-crest [name]="data.match.away.name" [letters]="data.match.away.initials" [logo]="data.match.away.logo_url" />
              <span>{{ data.match.away.name }}</span>
            </a>
          </div>
          <p>{{ statusLine(data.match.status, data.match.elapsed, data.match.status_label) }}</p>
          @if (data.match.venue) {
            <p class="meta">{{ data.match.venue }}</p>
          }
          @if (data.last_updated) {
            <p class="meta">Last updated {{ data.last_updated | date: 'd MMM, HH:mm' }}</p>
          }
        </div>
        @if (data.notice) {
          <p class="notice">{{ data.notice }}</p>
        }

        <h3 class="fm-section-title">Goals and cards</h3>
        @if (!data.events.length) {
          <p class="empty">No goal or card events saved for this match.</p>
        } @else {
          <ul class="events">
            @for (event of data.events; track $index) {
              @if (event.kind === 'goal' || event.kind === 'card') {
                <li class="event">
                  <span class="minute">{{ event.minute }}{{ event.extra ? '+' + event.extra : '' }}'</span>
                  <span>
                    <strong>{{ event.player_name || event.detail }}</strong>
                    <div class="meta">{{ event.kind === 'goal' ? 'Goal' : event.detail }}{{ event.assist_name ? ' · ' + event.assist_name : '' }}</div>
                  </span>
                </li>
              }
            }
          </ul>
        }

        <h3 class="fm-section-title">Line-ups</h3>
        @if (!data.lineups.length) {
          <p class="empty">Line-ups are not available yet.</p>
        } @else {
          <div class="lineups">
            @for (lineup of data.lineups; track lineup.team.id) {
              <div class="fm-card">
                <strong>{{ lineup.team.name }}</strong>
                <div class="meta">{{ lineup.formation }} {{ lineup.coach ? '· ' + lineup.coach : '' }}</div>
                <ul class="xi">
                  @for (player of lineup.starters; track player.name) {
                    <li><span class="num">{{ player.number }}</span> {{ player.name }}</li>
                  }
                </ul>
              </div>
            }
          </div>
        }
        <p class="credit">{{ data.attribution }}</p>
      }
    </ion-content>
  `,
})
export class FootballMatchPage {
  private readonly football = inject(FootballService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly page = signal<MatchDetail | null>(null);
  private polling = false;
  readonly isLiveStatus = isLiveStatus;
  readonly scoreText = scoreText;
  readonly statusLine = statusLine;

  constructor() {
    this.load();
  }

  private load(): void {
    const id = this.route.snapshot.paramMap.get('id') || '';
    this.football
      .match(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.page.set(page);
          this.loading.set(false);
          if (!this.polling && isLiveStatus(page.match.status)) {
            this.polling = true;
            const seconds = Math.max(page.live_poll_seconds || 60, 15);
            interval(seconds * 1000)
              .pipe(takeUntilDestroyed(this.destroyRef))
              .subscribe(() => this.load());
          }
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.error.set(extractErrorMessage(err, 'Could not load this match.'));
        },
      });
  }
}
