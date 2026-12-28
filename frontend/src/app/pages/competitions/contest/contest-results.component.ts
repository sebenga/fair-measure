import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  booleanAttribute,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { IonButton, IonSpinner } from '@ionic/angular/standalone';

import { ApiService } from '../../../core/api.service';
import { modeLabel } from '../../../core/contest';
import { extractErrorMessage } from '../../../core/error-message';
import type { ContestResults, ContestStageSplit } from '../../../core/models';

/** Weighted final table: each entrant's score and how every stage contributed. */
@Component({
  selector: 'fm-contest-results',
  standalone: true,
  imports: [IonButton, IonSpinner],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (loading() && !results()) {
      <div class="centered"><ion-spinner name="crescent" /></div>
    } @else if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
      <ion-button fill="clear" size="small" (click)="load()">Try again</ion-button>
    } @else if (results(); as data) {
      @if (!data.staged) {
        <p class="hint">
          This board has no scoring stages or weighted blend, so the regular table is the result.
        </p>
      } @else {
        @if (data.preview) {
          <p class="preview-note">
            Preview: includes stages still open. Entrants see withheld stages only once they close.
          </p>
        }
        <div class="stages" role="list">
          @for (stage of data.stages; track stage.key) {
            <div class="stage-chip" role="listitem" [class.withheld]="stage.withheld">
              <strong>{{ stage.name }}</strong>
              <span>{{ modeName(stage.mode) }} · {{ share(stage.share) }}</span>
              <small>
                @if (stage.status === 'upcoming') {
                  Not started
                } @else if (stage.withheld) {
                  Results after judging closes
                } @else if (stage.status === 'closed') {
                  Final
                } @else if (stage.status === 'open') {
                  Open
                } @else {
                  Upcoming
                }
              </small>
            </div>
          }
        </div>
        @if (!data.rows.length) {
          <p class="hint">No entrants yet.</p>
        } @else {
          <div class="table-wrap">
            <table class="results">
              <thead>
                <tr>
                  <th scope="col" class="pos">#</th>
                  <th scope="col">Entrant</th>
                  @for (stage of data.stages; track stage.key) {
                    <th scope="col" class="num">{{ stage.name }}</th>
                  }
                  <th scope="col" class="num">Score</th>
                </tr>
              </thead>
              <tbody>
                @for (row of data.rows; track row.participant_id) {
                  <tr>
                    <td class="pos">{{ row.position }}</td>
                    <th scope="row">{{ row.participant_name }}</th>
                    @for (split of row.stages; track split.stage) {
                      <td class="num" [attr.title]="splitTitle(split)">
                        @if (split.percent === null) {
                          <span class="muted">—</span>
                        } @else if (!split.eligible) {
                          <span class="muted">Out</span>
                        } @else {
                          <span class="pct">{{ fixed(split.percent) }}</span>
                          <small class="adds">+{{ fixed(split.contribution) }}</small>
                        }
                      </td>
                    }
                    <td class="num total">{{ fixed(row.score) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <p class="legend">
            Each stage cell shows the stage score out of 100 and, below it, what it adds to the
            final score.
          </p>
        }
        <details class="formula">
          <summary>How the final score is worked out</summary>
          <p>{{ data.formula }}</p>
        </details>
      }
    }
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .centered {
        display: grid;
        place-items: center;
        padding: 32px 0;
      }
      .hint,
      .legend {
        margin: 8px 0;
        font-size: 0.85rem;
        color: var(--ion-color-medium-shade, #6b7280);
      }
      .error {
        margin: 8px 0 0;
        color: var(--ion-color-danger);
      }
      .preview-note {
        margin: 0 0 10px;
        padding: 8px 10px;
        border-radius: 8px;
        background: color-mix(in srgb, var(--ion-color-warning) 16%, transparent);
        font-size: 0.85rem;
      }
      .stages {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-bottom: 12px;
      }
      .stage-chip {
        display: grid;
        gap: 2px;
        min-width: 120px;
        padding: 8px 10px;
        border: 1px solid var(--ion-color-step-150, #e4e6ea);
        border-radius: 10px;
        font-size: 0.82rem;
      }
      .stage-chip span,
      .stage-chip small {
        color: var(--ion-color-medium-shade, #6b7280);
      }
      .stage-chip.withheld {
        border-style: dashed;
      }
      .table-wrap {
        overflow-x: auto;
        -webkit-overflow-scrolling: touch;
      }
      table.results {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.88rem;
      }
      .results th,
      .results td {
        padding: 8px 6px;
        border-bottom: 1px solid var(--ion-color-step-100, #eef0f3);
        text-align: left;
        vertical-align: top;
        white-space: nowrap;
      }
      .results thead th {
        font-size: 0.75rem;
        font-weight: 700;
        color: var(--ion-color-medium-shade, #6b7280);
      }
      .results tbody th {
        font-weight: 600;
        white-space: normal;
        min-width: 110px;
      }
      .results .num {
        text-align: right;
      }
      .results .pos {
        width: 28px;
        color: var(--ion-color-medium-shade, #6b7280);
      }
      .results .pct {
        display: block;
      }
      .results .adds {
        color: var(--ion-color-medium-shade, #6b7280);
      }
      .results .total {
        font-weight: 800;
      }
      .muted {
        color: var(--ion-color-medium, #9ca3af);
      }
      .formula {
        margin-top: 10px;
        font-size: 0.85rem;
      }
      .formula summary {
        cursor: pointer;
        font-weight: 600;
      }
      .formula p {
        margin: 6px 0 0;
        color: var(--ion-color-medium-shade, #6b7280);
      }
    `,
  ],
})
export class ContestResultsComponent {
  private readonly api = inject(ApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly competitionId = input.required<string>();
  readonly preview = input(false, { transform: booleanAttribute });
  /** Bump to reload after a stage opens, closes or is overridden. */
  readonly refresh = input(0);

  readonly results = signal<ContestResults | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');

  constructor() {
    effect(() => {
      this.competitionId();
      this.preview();
      this.refresh();
      untracked(() => this.load());
    });
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');
    this.api
      .getContestResults(this.competitionId(), this.preview())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.results.set(data);
          this.loading.set(false);
        },
        error: (error: unknown) => {
          this.error.set(extractErrorMessage(error, 'Could not load the results.'));
          this.loading.set(false);
        },
      });
  }

  modeName = modeLabel;

  fixed(value: string | null): string {
    const number = Number(value);
    return Number.isFinite(number) ? number.toFixed(1) : '—';
  }

  share(value: string): string {
    return `${Number(value).toFixed(Number(value) % 1 ? 1 : 0)}%`;
  }

  splitTitle(split: ContestStageSplit): string {
    if (split.percent === null) return 'Withheld until this stage closes';
    if (!split.eligible) return 'Did not advance to this stage';
    return `Raw ${split.raw ?? '0'} → ${this.fixed(split.percent)} of 100`;
  }
}
