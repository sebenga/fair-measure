import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  inject,
  input,
  signal,
} from '@angular/core';
import {
  IonButton,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonNote,
  IonSpinner,
  ToastController,
} from '@ionic/angular/standalone';

import { ApiService } from '../../../core/api.service';
import { extractErrorMessage } from '../../../core/error-message';
import { formatPoints } from '../../../core/grammar';
import type { CompetitionDetail, ScoreAssistEntry } from '../../../core/models';

@Component({
  selector: 'fm-competition-approvals',
  standalone: true,
  imports: [IonSpinner, IonIcon, IonButton, IonList, IonItem, IonLabel, IonNote],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="wrap">
      <h3 class="fm-section-title">Approvals</h3>
      <p class="hint">
        KPI entries waiting for an organiser. Pending rows do not count on the table until
        approved. Inbox stays for messages.
      </p>

      @if (loading()) {
        <div class="centered"><ion-spinner name="crescent" /></div>
      } @else if (error()) {
        <div class="fm-empty">
          <ion-icon name="alert-circle-outline" aria-hidden="true" />
          <h3>Could not load approvals</h3>
          <p>{{ error() }}</p>
          <ion-button fill="clear" (click)="load()">Try again</ion-button>
        </div>
      } @else if (entries().length === 0) {
        <div class="fm-empty">
          <ion-icon name="checkmark-circle-outline" aria-hidden="true" />
          <h3>Nothing waiting</h3>
          <p>New staff entries show up here when manager approval is required.</p>
        </div>
      } @else {
        <ion-list inset="true">
          @for (entry of entries(); track entry.id) {
            <ion-item>
              <ion-label>
                <h2>{{ entry.participant_name }} · {{ entry.criterion }}</h2>
                <p>
                  {{ formatPointsLabel(entry.awarded) }} from {{ entry.quantity }}
                  @if (entry.note) {
                    · {{ entry.note }}
                  }
                </p>
                @if (entry.evidence_url || entry.evidence_media_url) {
                  <p>
                    <a
                      [href]="entry.evidence_media_url || entry.evidence_url"
                      target="_blank"
                      rel="noopener"
                      >View evidence</a
                    >
                  </p>
                }
              </ion-label>
              <div slot="end" class="actions">
                <ion-button
                  size="small"
                  [disabled]="busyId() === entry.id"
                  (click)="review(entry, true)"
                >
                  Approve
                </ion-button>
                <ion-button
                  size="small"
                  fill="outline"
                  color="danger"
                  [disabled]="busyId() === entry.id"
                  (click)="review(entry, false)"
                >
                  Reject
                </ion-button>
              </div>
            </ion-item>
          }
        </ion-list>
      }
    </div>
  `,
  styles: [
    `
      .wrap {
        padding: 8px 0 24px;
      }
      .hint {
        margin: 0 16px 12px;
        font-size: 0.9rem;
        color: var(--ion-color-medium-shade, #6b7280);
      }
      .centered {
        display: grid;
        place-items: center;
        padding: 48px 0;
      }
      .actions {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
    `,
  ],
})
export class CompetitionApprovalsComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toasts = inject(ToastController);

  readonly competition = input.required<CompetitionDetail>();

  readonly entries = signal<ScoreAssistEntry[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly busyId = signal<string | null>(null);

  ngOnInit(): void {
    this.load();
  }

  formatPointsLabel(count: string | number | null | undefined): string {
    return formatPoints(count);
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.listScoreApprovals(this.competition().id).subscribe({
      next: (rows) => {
        this.entries.set(rows);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.error.set(extractErrorMessage(err, 'Could not load approvals.'));
      },
    });
  }

  review(entry: ScoreAssistEntry, approve: boolean): void {
    this.busyId.set(entry.id);
    this.api.reviewScoreAssist(this.competition().id, entry.id, { approve }).subscribe({
      next: async () => {
        this.busyId.set(null);
        this.entries.update((rows) => rows.filter((row) => row.id !== entry.id));
        const toast = await this.toasts.create({
          message: approve ? 'Entry approved.' : 'Entry rejected.',
          duration: 1800,
          position: 'bottom',
          color: approve ? 'success' : undefined,
        });
        await toast.present();
      },
      error: async (err: unknown) => {
        this.busyId.set(null);
        const toast = await this.toasts.create({
          message: extractErrorMessage(err, 'Could not review that entry.'),
          duration: 2200,
          position: 'bottom',
          color: 'danger',
        });
        await toast.present();
      },
    });
  }
}
