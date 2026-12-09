import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import {
  IonBackButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonRefresher,
  IonRefresherContent,
  IonTitle,
  IonToolbar,
  type RefresherCustomEvent,
} from '@ionic/angular/standalone';
import { Subscription, interval, switchMap } from 'rxjs';

import { extractErrorMessage } from '../../core/error-message';
import type { FootballUpdates } from '../../core/football.models';
import { FootballService } from '../../core/football.service';
import { BackHrefPipe } from '../../shared/back-href.pipe';
import { MatchRowComponent } from './match-row.component';

@Component({
  selector: 'fm-football-updates',
  standalone: true,
  imports: [
    BackHrefPipe,
    RouterLink,
    IonHeader,
    IonToolbar,
    IonButtons,
    IonBackButton,
    IonTitle,
    IonContent,
    IonRefresher,
    IonRefresherContent,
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
        <ion-title>My updates</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="reload($event)">
        <ion-refresher-content />
      </ion-refresher>
      @if (loading()) {
        <p class="empty">Loading your follows…</p>
      } @else if (error()) {
        <p class="empty">{{ error() }}</p>
      } @else if (feed(); as data) {
        @if (!data.live.length && !data.upcoming.length && !data.results.length && !data.notifications.length) {
          <div class="coming">
            <h2>Nothing on the board yet</h2>
            <p>Featured leagues and clubs you follow show live scores, upcoming fixtures and results here as soon as they sync.</p>
            <p><a routerLink="/tabs/football">Browse leagues</a></p>
          </div>
        }
        @if (data.notifications.length) {
          <h3 class="fm-section-title">Alerts</h3>
          @for (note of data.notifications; track note.id) {
            <a class="league-row" [routerLink]="note.path || '/tabs/football/updates'">
              <span class="grow">
                <strong>{{ note.title }}</strong>
                <small>{{ note.body }}</small>
              </span>
            </a>
          }
        }
        <h3 class="fm-section-title">Live</h3>
        @for (match of data.live; track match.id) {
          <div class="fm-card"><fm-match-row [match]="match" /></div>
        } @empty {
          <p class="empty">No match is live right now.</p>
        }
        <h3 class="fm-section-title">Upcoming</h3>
        @for (match of data.upcoming; track match.id) {
          <div class="fm-card"><fm-match-row [match]="match" /></div>
        } @empty {
          <p class="empty">No upcoming fixtures yet.</p>
        }
        <h3 class="fm-section-title">Results</h3>
        @for (match of data.results; track match.id) {
          <div class="fm-card"><fm-match-row [match]="match" /></div>
        } @empty {
          <p class="empty">No results yet.</p>
        }
        <p class="credit">{{ data.attribution }}</p>
      }
    </ion-content>
  `,
})
export class FootballUpdatesPage {
  private readonly football = inject(FootballService);
  private readonly destroyRef = inject(DestroyRef);
  private livePoll: Subscription | null = null;
  readonly loading = signal(true);
  readonly error = signal('');
  readonly feed = signal<FootballUpdates | null>(null);

  constructor() {
    this.load();
    this.destroyRef.onDestroy(() => this.livePoll?.unsubscribe());
  }

  reload(event: RefresherCustomEvent): void {
    this.load(() => event.target.complete());
  }

  private load(done?: () => void): void {
    this.football
      .updates()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (feed) => {
          this.feed.set(feed);
          this.loading.set(false);
          this.syncLivePolling(feed);
          done?.();
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.error.set(extractErrorMessage(err, 'Could not load your updates.'));
          done?.();
        },
      });
  }

  private syncLivePolling(feed: FootballUpdates): void {
    const hasLive = feed.live.length > 0;
    if (!hasLive) {
      this.livePoll?.unsubscribe();
      this.livePoll = null;
      return;
    }
    if (this.livePoll) return;
    const seconds = Math.max(Number(feed.live_poll_seconds) || 60, 15);
    this.livePoll = interval(seconds * 1000)
      .pipe(
        switchMap(() => this.football.updates()),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (next) => {
          this.feed.set(next);
          if (!next.live.length) {
            this.livePoll?.unsubscribe();
            this.livePoll = null;
          }
        },
      });
  }
}
