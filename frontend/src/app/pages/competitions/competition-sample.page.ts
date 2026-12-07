import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  IonButton,
  IonContent,
  IonHeader,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';

import { ApiService } from '../../core/api.service';
import { extractErrorMessage } from '../../core/error-message';

/** A new tab lands here, then opens the shared finished league. */
@Component({
  selector: 'fm-competition-sample',
  standalone: true,
  imports: [RouterLink, IonHeader, IonToolbar, IonTitle, IonContent, IonSpinner, IonButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>A finished league</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="opening">
        @if (error()) {
          <h1>Could not open the sample</h1>
          <p>{{ error() }}</p>
          <ion-button routerLink="/tabs/competitions" routerDirection="back">Back to My leagues</ion-button>
        } @else {
          <ion-spinner name="crescent" />
          <p>Opening a finished league…</p>
        }
      </div>
    </ion-content>
  `,
  styles: [
    `
      .opening {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 12px;
        padding: 64px 24px;
        text-align: center;
      }

      h1 {
        margin: 0;
        font-size: 1.2rem;
      }

      p {
        margin: 0;
        color: var(--ion-color-medium);
      }
    `,
  ],
})
export class CompetitionSamplePage {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  readonly error = signal('');

  constructor() {
    this.api.sampleLeague().subscribe({
      next: (sample) => {
        void this.router.navigate(['/tabs/competitions', sample.competition_id, 'table'], {
          replaceUrl: true,
        });
      },
      error: (err: unknown) => {
        this.error.set(extractErrorMessage(err, 'Could not open that league.'));
      },
    });
  }
}
