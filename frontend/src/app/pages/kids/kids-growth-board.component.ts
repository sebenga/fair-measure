import { ChangeDetectionStrategy, Component, OnInit, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonButton, IonIcon, IonSpinner } from '@ionic/angular/standalone';

import { ApiService } from '../../core/api.service';
import { extractErrorMessage } from '../../core/error-message';
import type { KidsDashboard } from '../../core/kids.models';
import { registerKidsIcons } from '../../core/kids-ui';
import { KidsChildCardComponent } from './kids-child-card.component';

/**
 * Stands in for the league table on a family board. Each child gets their own
 * diagrams, in name order, with no positions and no shared scale, so the page
 * shows growth rather than who is ahead.
 */
@Component({
  selector: 'fm-kids-growth-board',
  standalone: true,
  imports: [IonButton, IonIcon, IonSpinner, KidsChildCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (loading()) {
      <div class="centered"><ion-spinner name="crescent" /></div>
    } @else if (error(); as message) {
      <div class="fm-empty">
        <ion-icon name="alert-circle-outline" aria-hidden="true" />
        <h3>Could not load the family board</h3>
        <p>{{ message }}</p>
        <ion-button fill="clear" (click)="load()">Try again</ion-button>
      </div>
    } @else if (children().length) {
      <p class="lead">
        <ion-icon name="leaf-outline" aria-hidden="true" />
        Every child grows at their own pace. Each wheel shows one child's own balance, not a
        ranking.
      </p>
      <div class="board">
        @for (child of children(); track child.child_id) {
          <fm-kids-child-card [child]="child" />
        }
      </div>
      <div class="open">
        <ion-button expand="block" (click)="openFamily()">
          <ion-icon slot="start" name="happy-outline" aria-hidden="true" />
          Open family board
        </ion-button>
      </div>
    } @else {
      <div class="fm-empty">
        <ion-icon name="happy-outline" aria-hidden="true" />
        <h3>No children yet</h3>
        <p>Add the first child on the family board to start their growth wheel.</p>
        <ion-button (click)="openFamily()">Open family board</ion-button>
      </div>
    }
  `,
  styles: [
    `
      :host {
        display: block;
        padding-bottom: 24px;
      }

      .centered {
        display: grid;
        place-items: center;
        min-height: 30vh;
      }

      .lead {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        margin-top: 14px;
        padding: 0 20px;
        color: var(--ion-color-medium);
        font-size: 0.88rem;
        line-height: 1.4;
      }

      .lead ion-icon {
        flex: 0 0 auto;
        margin-top: 2px;
        font-size: 1.1rem;
        color: var(--fm-accent);
      }

      /* One child after another, never side by side: two totals in a row read as a
         scoreboard, which is what a family board is meant to avoid. */
      .board {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        row-gap: 16px;
      }

      .lead,
      .board,
      .open {
        max-width: 640px;
        margin-inline: auto;
      }

      .open {
        margin-top: 20px;
        padding: 0 16px;
      }
    `,
  ],
})
export class KidsGrowthBoardComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  readonly competitionId = input.required<string>();

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly children = signal<KidsDashboard[]>([]);

  constructor() {
    registerKidsIcons();
  }

  ngOnInit(): void {
    this.load();
  }

  load(showSpinner = true): void {
    if (showSpinner) this.loading.set(true);
    this.error.set(null);
    this.api.kidsFamily(this.competitionId()).subscribe({
      next: (family) => {
        this.children.set(family.children);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(extractErrorMessage(err));
        this.loading.set(false);
      },
    });
  }

  openFamily(): void {
    void this.router.navigate(['/tabs/competitions', this.competitionId(), 'kids']);
  }
}
