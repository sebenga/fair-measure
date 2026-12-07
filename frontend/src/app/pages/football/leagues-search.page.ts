import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import {
  IonBackButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonSearchbar,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';

import { extractErrorMessage } from '../../core/error-message';
import type { FootballSearch } from '../../core/football.models';
import { FootballService } from '../../core/football.service';
import { BackHrefPipe } from '../../shared/back-href.pipe';
import { CrestComponent } from './crest.component';
import { REGION_FILTERS } from './football-format';

@Component({
  selector: 'fm-leagues-search',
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
    IonSearchbar,
    IonIcon,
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
        <ion-title>Search</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <ion-searchbar
        placeholder="League, country or team"
        [debounce]="300"
        (ionInput)="onInput($event)"
      />
      <div class="filters" role="group" aria-label="Region">
        @for (region of regions; track region.id) {
          <button type="button" class="chip" [class.on]="activeRegion() === region.id" (click)="pickRegion(region.id)">
            {{ region.label }}
          </button>
        }
      </div>

      @if (loading()) {
        <p class="empty">Searching…</p>
      } @else if (error()) {
        <p class="empty">{{ error() }}</p>
      } @else if (result()?.coming_soon && !result()?.leagues?.length && !result()?.teams?.length) {
        <div class="coming">
          <ion-icon name="football-outline" aria-hidden="true" />
          <h2>Leagues are coming soon</h2>
          <p>Search will cover the Betway Premiership and world football once the feed is connected.</p>
        </div>
      } @else if (result(); as data) {
        <h3 class="fm-section-title">Leagues</h3>
        @for (league of data.leagues; track league.id) {
          <a class="league-row" [routerLink]="['/tabs/football/leagues', league.id]">
            <fm-crest [name]="league.name" [letters]="league.initials" [logo]="league.logo_url" />
            <span class="grow"><strong>{{ league.name }}</strong><small>{{ league.country }}</small></span>
          </a>
        } @empty {
          <p class="empty">No leagues match.</p>
        }
        <h3 class="fm-section-title">Teams</h3>
        @for (team of data.teams; track team.id) {
          <a class="team-row" [routerLink]="['/tabs/football/teams', team.id]">
            <fm-crest [name]="team.name" [letters]="team.initials" [logo]="team.logo_url" />
            <span class="grow"><strong>{{ team.name }}</strong><small>{{ team.country }}</small></span>
          </a>
        } @empty {
          <p class="empty">No teams match.</p>
        }
        <p class="credit">{{ data.attribution }}</p>
      }
    </ion-content>
  `,
})
export class LeaguesSearchPage {
  private readonly football = inject(FootballService);
  private readonly destroyRef = inject(DestroyRef);
  readonly regions = REGION_FILTERS;
  readonly query = signal('');
  readonly activeRegion = signal('');
  readonly result = signal<FootballSearch | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  private ticket = 0;

  constructor() {
    this.run();
  }

  onInput(event: Event): void {
    const value = (event as CustomEvent).detail?.value ?? '';
    this.query.set(String(value));
    this.run();
  }

  pickRegion(id: string): void {
    this.activeRegion.set(id);
    this.run();
  }

  private run(): void {
    const ticket = ++this.ticket;
    this.loading.set(true);
    this.football
      .search(this.query(), this.activeRegion())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          if (ticket !== this.ticket) return;
          this.result.set(result);
          this.loading.set(false);
          this.error.set('');
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.error.set(extractErrorMessage(err, 'Search failed.'));
        },
      });
  }
}
