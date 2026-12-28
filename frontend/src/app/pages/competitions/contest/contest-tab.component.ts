import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import {
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonModal,
  IonSegment,
  IonSegmentButton,
  IonLabel,
  IonSpinner,
  IonTitle,
  IonToolbar,
  IonButtons,
  ToastController,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { closeOutline, cloudUploadOutline, linkOutline, ribbonOutline } from 'ionicons/icons';
import { Observable, forkJoin, of, switchMap } from 'rxjs';
import { catchError } from 'rxjs/operators';

import { ApiService } from '../../../core/api.service';
import {
  acceptFor,
  cardPercent,
  entryType,
  entryTypeLabel,
  markProblem,
} from '../../../core/contest';
import { extractErrorMessage } from '../../../core/error-message';
import type {
  CompetitionDetail,
  ContestEntry,
  EntryRules,
  EntryStatus,
  MediaAsset,
  ScorecardTarget,
  ScoringStage,
  StageOverride,
  StageScorecards,
} from '../../../core/models';
import { UploadService } from '../../../core/upload.service';
import { ContestResultsComponent } from './contest-results.component';

type Section = 'entries' | 'judging' | 'results';

interface EntryDraft {
  id: string | null;
  participant: string;
  title: string;
  description: string;
  text_body: string;
  link_url: string;
  file: File | null;
}

const STATUS_LABEL: Record<EntryStatus, string> = {
  pending: 'Waiting for approval',
  approved: 'Approved',
  rejected: 'Rejected',
  disqualified: 'Disqualified',
};

/** Contest tab: entries gallery, judges' scorecards and the weighted results. */
@Component({
  selector: 'fm-competition-contest',
  standalone: true,
  imports: [
    FormsModule,
    IonButton,
    IonButtons,
    IonContent,
    IonHeader,
    IonIcon,
    IonLabel,
    IonModal,
    IonSegment,
    IonSegmentButton,
    IonSpinner,
    IonTitle,
    IonToolbar,
    ContestResultsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="wrap">
      <ion-segment [value]="section()" (ionChange)="pickSection($any($event.detail.value))">
        @if (takesEntries()) {
          <ion-segment-button value="entries"><ion-label>Entries</ion-label></ion-segment-button>
        }
        @if (judgingStages().length) {
          <ion-segment-button value="judging"><ion-label>Judging</ion-label></ion-segment-button>
        }
        <ion-segment-button value="results"><ion-label>Results</ion-label></ion-segment-button>
      </ion-segment>

      @if (loading()) {
        <div class="centered"><ion-spinner name="crescent" /></div>
      } @else if (loadError()) {
        <div class="fm-empty">
          <h3>Could not load the contest</h3>
          <p>{{ loadError() }}</p>
          <ion-button fill="clear" (click)="load()">Try again</ion-button>
        </div>
      } @else {
        @switch (section()) {
          @case ('entries') {
            @if (rules(); as r) {
              <section class="panel">
                <p class="hint">
                  {{ typeLabel() }} entries · up to {{ r.entries_per_entrant }} per entrant
                  @if (r.entry_deadline) {
                    · closes {{ formatDate(r.entry_deadline) }}
                  }
                  @if (r.moderation) {
                    · organisers approve each entry
                  }
                </p>
                @if (r.locked_reason) {
                  <p class="locked">{{ r.locked_reason }}</p>
                }
                @if (r.can_submit && !draft()) {
                  <ion-button size="small" (click)="startDraft()">
                    <ion-icon slot="start" name="cloud-upload-outline" aria-hidden="true" />
                    Submit an entry
                  </ion-button>
                } @else if (!r.can_submit && !r.my_participants.length && !canManage() && !r.locked_reason) {
                  <p class="hint">Entrants in this competition can submit here.</p>
                }
              </section>
            }

            @if (draft(); as d) {
              <form class="panel form" (ngSubmit)="saveDraft()">
                <h3>{{ d.id ? 'Edit entry' : 'New entry' }}</h3>
                @if (participantChoices().length > 1 && !d.id) {
                  <label>
                    <span>Entrant</span>
                    <select name="participant" [(ngModel)]="d.participant" required>
                      <option value="" disabled>Pick an entrant</option>
                      @for (p of participantChoices(); track p.id) {
                        <option [value]="p.id">{{ p.name }}</option>
                      }
                    </select>
                  </label>
                }
                <label>
                  <span>Title</span>
                  <input name="title" [(ngModel)]="d.title" maxlength="160" required />
                </label>
                <label>
                  <span>Description <small>(optional)</small></span>
                  <textarea name="description" [(ngModel)]="d.description" rows="2" maxlength="2000"></textarea>
                </label>
                @switch (kind()) {
                  @case ('text') {
                    <label>
                      <span>Entry text</span>
                      <textarea name="text_body" [(ngModel)]="d.text_body" rows="8" maxlength="10000" required></textarea>
                    </label>
                  }
                  @case ('link') {
                    <label>
                      <span>Link</span>
                      <input name="link_url" type="url" inputmode="url" [(ngModel)]="d.link_url" placeholder="https://" required />
                    </label>
                  }
                  @default {
                    <label>
                      <span>{{ typeLabel() }} file{{ d.id ? ' (leave empty to keep the current one)' : '' }}</span>
                      <input type="file" [accept]="accept()" (change)="pickFile($event)" />
                    </label>
                  }
                }
                @if (formError()) {
                  <p class="error" role="alert">{{ formError() }}</p>
                }
                <div class="row">
                  <ion-button type="submit" [disabled]="saving()">
                    {{ saving() ? 'Saving…' : d.id ? 'Save changes' : 'Submit' }}
                  </ion-button>
                  <ion-button fill="clear" type="button" (click)="draft.set(null)">Cancel</ion-button>
                </div>
              </form>
            }

            @if (canManage()) {
              <div class="filters" role="group" aria-label="Filter entries">
                @for (option of statusFilters; track option.value) {
                  <button
                    type="button"
                    [class.on]="statusFilter() === option.value"
                    (click)="setFilter(option.value)"
                  >
                    {{ option.label }}
                  </button>
                }
              </div>
            }

            @if (!entries().length) {
              <div class="fm-empty">
                <ion-icon name="ribbon-outline" aria-hidden="true" />
                <h3>No entries yet</h3>
                <p>Approved entries appear here.</p>
              </div>
            } @else {
              <div class="gallery">
                @for (entry of entries(); track entry.id) {
                  <button type="button" class="tile" (click)="openEntry(entry)">
                    @if (entry.thumbnail_url || (entry.kind === 'image' && entry.media_url)) {
                      <img [src]="entry.thumbnail_url || entry.media_url" [alt]="entry.title" loading="lazy" />
                    } @else {
                      <span class="glyph" aria-hidden="true">{{ glyph(entry.kind) }}</span>
                    }
                    <span class="meta">
                      <strong>{{ entry.title }}</strong>
                      <small>{{ entry.participant_name || entry.label }}</small>
                      @if (entry.status !== 'approved') {
                        <span class="badge" [attr.data-status]="entry.status">{{ statusText(entry.status) }}</span>
                      }
                      @if (entry.vote_count !== null && entry.vote_count > 0) {
                        <small>{{ entry.vote_count }} vote{{ entry.vote_count === 1 ? '' : 's' }}</small>
                      }
                    </span>
                  </button>
                }
              </div>
            }
          }

          @case ('judging') {
            <section class="panel">
              @if (judgingStages().length > 1) {
                <label>
                  <span>Stage</span>
                  <select [ngModel]="judgeStageId()" (ngModelChange)="pickJudgeStage($event)">
                    @for (stage of judgingStages(); track stage.id) {
                      <option [value]="stage.id">{{ stage.name }}</option>
                    }
                  </select>
                </label>
              }
              @if (cardsLoading()) {
                <div class="centered"><ion-spinner name="crescent" /></div>
              } @else if (cards(); as sheet) {
                <p class="hint">
                  {{ sheet.status === 'open' ? 'Judging is open.' : sheet.status === 'closed' ? 'Judging has closed.' : 'Judging has not opened yet.' }}
                  {{ sheet.progress.submitted }} of {{ sheet.progress.expected }} scorecards in.
                  @if (sheet.blind && sheet.is_judge && !canManage()) {
                    Blind judging: names stay hidden until the stage closes.
                  }
                </p>
                @if (sheet.is_judge) {
                  @for (target of sheet.targets; track target.target_id) {
                    <article class="card">
                      <header>
                        <strong>{{ target.label }}</strong>
                        @if (target.title) {
                          <span>{{ target.title }}</span>
                        }
                        @if (target.my_card) {
                          <span class="badge" data-status="approved">Scored {{ cardScore(sheet, target) }}%</span>
                        }
                      </header>
                      @if (target.media_url || target.text_body || target.link_url) {
                        <div class="media small">
                          @switch (target.kind) {
                            @case ('image') { <img [src]="target.media_url" [alt]="target.label" loading="lazy" /> }
                            @case ('video') { <video [src]="target.media_url" controls preload="metadata"></video> }
                            @case ('audio') { <audio [src]="target.media_url" controls preload="none"></audio> }
                            @case ('text') { <p class="body">{{ target.text_body }}</p> }
                            @case ('link') { <a [href]="target.link_url" target="_blank" rel="noopener">{{ target.link_url }}</a> }
                          }
                        </div>
                      }
                      <div class="marks">
                        @for (item of sheet.scorecard; track item.key) {
                          <label>
                            <span>{{ item.label }} <small>{{ item.min }}–{{ item.max }}</small></span>
                            <input
                              type="number"
                              inputmode="decimal"
                              [min]="item.min"
                              [max]="item.max"
                              [disabled]="sheet.status !== 'open'"
                              [ngModel]="mark(target.target_id, item.key!)"
                              (ngModelChange)="setMark(target.target_id, item.key!, $event)"
                            />
                          </label>
                        }
                      </div>
                      <label>
                        <span>Comment <small>(optional, admins only see it)</small></span>
                        <textarea
                          rows="2"
                          maxlength="1000"
                          [disabled]="sheet.status !== 'open'"
                          [ngModel]="comment(target.target_id)"
                          (ngModelChange)="setComment(target.target_id, $event)"
                        ></textarea>
                      </label>
                      @if (cardErrors()[target.target_id]; as problem) {
                        <p class="error" role="alert">{{ problem }}</p>
                      }
                      @if (sheet.status === 'open') {
                        <ion-button size="small" [disabled]="savingCard() === target.target_id" (click)="saveCard(sheet, target)">
                          {{ target.my_card ? 'Update scorecard' : 'Save scorecard' }}
                        </ion-button>
                      }
                    </article>
                  }
                }
                @if (canManage()) {
                  <h3 class="sub">Judging progress</h3>
                  <ul class="plain">
                    @for (judge of judgeRows(); track judge.id) {
                      <li>{{ judge.name }}: {{ judge.done }} of {{ sheet.progress.targets }}</li>
                    }
                  </ul>
                  @if (sheet.cards?.length) {
                    <details>
                      <summary>Every scorecard ({{ sheet.cards!.length }})</summary>
                      <ul class="plain">
                        @for (card of sheet.cards; track card.judge_id + card.target_id) {
                          <li>
                            {{ card.judge_name }} → {{ card.participant_name }}: {{ card.percent }}%
                            @if (card.comment) {
                              <em>“{{ card.comment }}”</em>
                            }
                          </li>
                        }
                      </ul>
                    </details>
                  }
                  <h3 class="sub">Override a stage score</h3>
                  <p class="hint">
                    Replaces the entrant's score for this stage. Leave the score empty to clear a
                    previous override. Every override is logged with your note.
                  </p>
                  <form class="form inline" (ngSubmit)="saveOverride()">
                    <label>
                      <span>Entrant</span>
                      <select name="o_participant" [(ngModel)]="overrideParticipant" required>
                        <option value="" disabled>Pick</option>
                        @for (p of competition().participants; track p.id) {
                          <option [value]="p.id">{{ p.name }}</option>
                        }
                      </select>
                    </label>
                    <label>
                      <span>Score (0–100)</span>
                      <input name="o_percent" type="number" min="0" max="100" inputmode="decimal" [(ngModel)]="overridePercent" />
                    </label>
                    <label class="grow">
                      <span>Reason</span>
                      <input name="o_note" [(ngModel)]="overrideNote" maxlength="280" required />
                    </label>
                    <ion-button type="submit" size="small" [disabled]="savingOverride()">Save override</ion-button>
                  </form>
                  @if (overrideError()) {
                    <p class="error" role="alert">{{ overrideError() }}</p>
                  }
                  @if (overrides().length) {
                    <ul class="plain audit">
                      @for (row of overrides(); track row.id) {
                        <li>
                          {{ formatDate(row.created_at) }} · {{ row.created_by }} set
                          {{ row.participant_name }} to {{ row.percent ?? 'computed' }}
                          (was {{ row.previous_percent ?? '—' }}): {{ row.note }}
                        </li>
                      }
                    </ul>
                  }
                }
              }
            </section>
          }

          @case ('results') {
            <section class="panel">
              @if (canManage()) {
                <label class="toggle">
                  <input type="checkbox" [ngModel]="preview()" (ngModelChange)="preview.set($event)" />
                  <span>Preview including open stages</span>
                </label>
              }
              <fm-contest-results [competitionId]="competition().id" [preview]="preview()" [refresh]="refresh()" />
            </section>
          }
        }
      }
    </div>

    <ion-modal [isOpen]="!!openEntryRow()" (didDismiss)="openEntryRow.set(null)">
      <ng-template>
        @if (openEntryRow(); as entry) {
          <ion-header>
            <ion-toolbar>
              <ion-title>{{ entry.title }}</ion-title>
              <ion-buttons slot="end">
                <ion-button (click)="openEntryRow.set(null)" aria-label="Close">
                  <ion-icon slot="icon-only" name="close-outline" />
                </ion-button>
              </ion-buttons>
            </ion-toolbar>
          </ion-header>
          <ion-content class="ion-padding">
            <p class="hint">
              {{ entry.participant_name || entry.label }} · {{ statusText(entry.status) }}
              @if (entry.moderation_note) {
                · {{ entry.moderation_note }}
              }
            </p>
            <div class="media">
              @switch (entry.kind) {
                @case ('image') { <img [src]="entry.media_url" [alt]="entry.title" /> }
                @case ('video') {
                  @if (entry.media_status === 'ready' || !entry.media_status) {
                    <video [src]="entry.media_url" controls playsinline preload="metadata"></video>
                  } @else {
                    <p class="hint">The video is still processing.</p>
                  }
                }
                @case ('audio') { <audio [src]="entry.media_url" controls preload="metadata"></audio> }
                @case ('text') { <p class="body">{{ entry.text_body }}</p> }
                @case ('link') {
                  <a [href]="entry.link_url" target="_blank" rel="noopener">
                    <ion-icon name="link-outline" aria-hidden="true" /> {{ entry.link_url }}
                  </a>
                }
              }
            </div>
            @if (entry.description) {
              <p>{{ entry.description }}</p>
            }
            <div class="row wrap-row">
              @if (entry.is_mine && rules()?.can_submit && entry.status !== 'disqualified') {
                <ion-button size="small" fill="outline" (click)="editEntry(entry)">Edit</ion-button>
                <ion-button size="small" fill="clear" color="danger" (click)="withdraw(entry)">Withdraw</ion-button>
              }
              @if (canManage()) {
                @for (option of moderationActions; track option.value) {
                  @if (entry.status !== option.value) {
                    <ion-button size="small" [fill]="option.value === 'approved' ? 'solid' : 'outline'" [color]="option.color" (click)="moderate(entry, option.value)">
                      {{ option.label }}
                    </ion-button>
                  }
                }
              }
            </div>
          </ion-content>
        }
      </ng-template>
    </ion-modal>
  `,
  styles: [
    `
      .wrap {
        padding: 8px 12px 32px;
        max-width: 960px;
        margin: 0 auto;
      }
      ion-segment {
        margin-bottom: 12px;
      }
      .centered {
        display: grid;
        place-items: center;
        padding: 40px 0;
      }
      .panel {
        margin-bottom: 14px;
      }
      .hint {
        margin: 6px 0 10px;
        font-size: 0.88rem;
        color: var(--ion-color-medium-shade, #6b7280);
      }
      .locked {
        margin: 6px 0;
        font-weight: 600;
      }
      .error {
        margin: 6px 0;
        color: var(--ion-color-danger);
        font-size: 0.88rem;
      }
      .form {
        display: grid;
        gap: 10px;
        padding: 12px;
        border: 1px solid var(--ion-color-step-150, #e4e6ea);
        border-radius: 12px;
      }
      .form h3,
      .sub {
        margin: 12px 0 4px;
        font-size: 1rem;
      }
      .form.inline {
        grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
        align-items: end;
      }
      label {
        display: grid;
        gap: 4px;
        font-size: 0.85rem;
        font-weight: 600;
      }
      label small {
        font-weight: 400;
        color: var(--ion-color-medium-shade, #6b7280);
      }
      input,
      select,
      textarea {
        width: 100%;
        box-sizing: border-box;
        padding: 9px 10px;
        border: 1px solid var(--ion-color-step-200, #d6d9de);
        border-radius: 8px;
        background: var(--ion-background-color, #fff);
        color: inherit;
        font: inherit;
        font-weight: 400;
      }
      input[type='checkbox'] {
        width: auto;
      }
      .toggle {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-bottom: 10px;
        font-weight: 500;
      }
      .row {
        display: flex;
        gap: 8px;
        align-items: center;
      }
      .wrap-row {
        flex-wrap: wrap;
      }
      .filters {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin: 4px 0 12px;
      }
      .filters button {
        padding: 6px 12px;
        border: 1px solid var(--ion-color-step-200, #d6d9de);
        border-radius: 999px;
        background: transparent;
        color: inherit;
        font: inherit;
        font-size: 0.82rem;
        cursor: pointer;
      }
      .filters button.on {
        border-color: var(--ion-color-primary);
        background: color-mix(in srgb, var(--ion-color-primary) 12%, transparent);
        color: var(--ion-color-primary);
        font-weight: 700;
      }
      .gallery {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
        gap: 10px;
      }
      .tile {
        display: grid;
        grid-template-rows: 130px auto;
        overflow: hidden;
        padding: 0;
        border: 1px solid var(--ion-color-step-150, #e4e6ea);
        border-radius: 12px;
        background: var(--ion-background-color, #fff);
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;
      }
      .tile img {
        width: 100%;
        height: 130px;
        object-fit: cover;
      }
      .glyph {
        display: grid;
        place-items: center;
        height: 130px;
        background: var(--ion-color-step-50, #f4f5f8);
        font-size: 2rem;
      }
      .meta {
        display: grid;
        gap: 2px;
        padding: 8px 10px 10px;
        font-size: 0.85rem;
      }
      .meta small {
        color: var(--ion-color-medium-shade, #6b7280);
      }
      .badge {
        justify-self: start;
        padding: 2px 8px;
        border-radius: 999px;
        background: var(--ion-color-step-100, #eef0f3);
        font-size: 0.72rem;
        font-weight: 700;
      }
      .badge[data-status='approved'] {
        background: color-mix(in srgb, var(--ion-color-success) 16%, transparent);
      }
      .badge[data-status='pending'] {
        background: color-mix(in srgb, var(--ion-color-warning) 20%, transparent);
      }
      .badge[data-status='rejected'],
      .badge[data-status='disqualified'] {
        background: color-mix(in srgb, var(--ion-color-danger) 16%, transparent);
      }
      .card {
        display: grid;
        gap: 10px;
        margin-bottom: 12px;
        padding: 12px;
        border: 1px solid var(--ion-color-step-150, #e4e6ea);
        border-radius: 12px;
      }
      .card header {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
      }
      .marks {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
        gap: 8px;
      }
      .media img,
      .media video {
        display: block;
        width: 100%;
        max-height: 70vh;
        object-fit: contain;
        border-radius: 10px;
        background: #000;
      }
      .media.small img,
      .media.small video {
        max-height: 260px;
      }
      .media audio {
        width: 100%;
      }
      .body {
        white-space: pre-wrap;
        line-height: 1.5;
      }
      .plain {
        margin: 4px 0 10px;
        padding-left: 18px;
        font-size: 0.88rem;
      }
      .audit li {
        margin-bottom: 4px;
      }
    `,
  ],
})
export class CompetitionContestComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly uploads = inject(UploadService);
  private readonly toasts = inject(ToastController);
  private readonly destroyRef = inject(DestroyRef);

  readonly competition = input.required<CompetitionDetail>();
  readonly canManage = input(false);

  readonly section = signal<Section>('entries');
  readonly loading = signal(true);
  readonly loadError = signal('');
  readonly rules = signal<EntryRules | null>(null);
  readonly entries = signal<ContestEntry[]>([]);
  readonly stages = signal<ScoringStage[]>([]);
  readonly statusFilter = signal<EntryStatus | ''>('');
  readonly draft = signal<EntryDraft | null>(null);
  readonly saving = signal(false);
  readonly formError = signal('');
  readonly openEntryRow = signal<ContestEntry | null>(null);
  readonly preview = signal(false);
  readonly refresh = signal(0);

  readonly judgeStageId = signal('');
  readonly cards = signal<StageScorecards | null>(null);
  readonly cardsLoading = signal(false);
  readonly marks = signal<Record<string, Record<string, number | null>>>({});
  readonly comments = signal<Record<string, string>>({});
  readonly cardErrors = signal<Record<string, string>>({});
  readonly savingCard = signal('');
  readonly overrides = signal<StageOverride[]>([]);
  readonly savingOverride = signal(false);
  readonly overrideError = signal('');
  overrideParticipant = '';
  overridePercent: number | null = null;
  overrideNote = '';

  readonly statusFilters: Array<{ value: EntryStatus | ''; label: string }> = [
    { value: '', label: 'All' },
    { value: 'pending', label: 'Waiting' },
    { value: 'approved', label: 'Approved' },
    { value: 'rejected', label: 'Rejected' },
    { value: 'disqualified', label: 'Disqualified' },
  ];
  readonly moderationActions: Array<{ value: EntryStatus; label: string; color: string }> = [
    { value: 'approved', label: 'Approve', color: 'success' },
    { value: 'rejected', label: 'Reject', color: 'medium' },
    { value: 'disqualified', label: 'Disqualify', color: 'danger' },
  ];

  readonly kind = computed(() => entryType(this.competition()));
  readonly takesEntries = computed(() => this.kind() !== 'none');
  readonly typeLabel = computed(() => entryTypeLabel(this.kind()));
  readonly accept = computed(() => acceptFor(this.kind()));
  readonly judgingStages = computed(() =>
    this.stages().filter((stage) => stage.mode === 'panel' && (stage.is_judge || this.canManage())),
  );
  readonly participantChoices = computed(() => {
    const mine = this.rules()?.my_participants ?? [];
    if (!this.canManage()) return mine;
    return (this.competition().participants ?? []).map((p) => ({ id: p.id, name: p.name }));
  });
  readonly judgeRows = computed(() => {
    const sheet = this.cards();
    const stage = this.stages().find((row) => row.id === this.judgeStageId());
    if (!sheet || !stage) return [];
    return stage.judges.map((judge) => ({
      id: judge.user_id,
      name: judge.display_name,
      done: sheet.progress.per_judge[judge.user_id] ?? 0,
    }));
  });

  constructor() {
    addIcons({ closeOutline, cloudUploadOutline, linkOutline, ribbonOutline });
  }

  ngOnInit(): void {
    if (!this.takesEntries()) this.section.set('results');
    this.load();
  }

  load(): void {
    const id = this.competition().id;
    this.loading.set(true);
    this.loadError.set('');
    forkJoin({
      stages: this.api.listScoringStages(id),
      rules: this.takesEntries() ? this.api.entryRules(id) : of(null),
      entries: this.takesEntries()
        ? this.api.listEntries(id, this.statusFilter() || undefined)
        : of([] as ContestEntry[]),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ stages, rules, entries }) => {
          this.stages.set(stages);
          this.rules.set(rules);
          this.entries.set(entries);
          this.loading.set(false);
          const judging = this.judgingStages();
          if (judging.length && !judging.some((stage) => stage.id === this.judgeStageId())) {
            const mine = judging.find((stage) => stage.is_judge && stage.status === 'open');
            this.judgeStageId.set((mine ?? judging[0]).id);
          }
          if (this.section() === 'judging') this.loadCards();
        },
        error: (error: unknown) => {
          this.loadError.set(extractErrorMessage(error, 'Could not load the contest.'));
          this.loading.set(false);
        },
      });
  }

  pickSection(value: Section): void {
    this.section.set(value);
    if (value === 'judging') this.loadCards();
  }

  setFilter(value: EntryStatus | ''): void {
    this.statusFilter.set(value);
    this.api
      .listEntries(this.competition().id, value || undefined)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (rows) => this.entries.set(rows) });
  }

  // --- Entries ---------------------------------------------------------------

  startDraft(): void {
    const choices = this.participantChoices();
    this.formError.set('');
    this.draft.set({
      id: null,
      participant: choices.length === 1 ? choices[0].id : '',
      title: '',
      description: '',
      text_body: '',
      link_url: '',
      file: null,
    });
  }

  editEntry(entry: ContestEntry): void {
    this.openEntryRow.set(null);
    this.formError.set('');
    this.section.set('entries');
    this.draft.set({
      id: entry.id,
      participant: entry.participant ?? '',
      title: entry.title,
      description: entry.description,
      text_body: entry.text_body,
      link_url: entry.link_url,
      file: null,
    });
  }

  pickFile(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0] ?? null;
    const draft = this.draft();
    if (draft) draft.file = file;
  }

  saveDraft(): void {
    const draft = this.draft();
    if (!draft) return;
    const kind = this.kind();
    if (!draft.title.trim()) return this.formError.set('Give the entry a title.');
    if (!draft.id && this.participantChoices().length > 1 && !draft.participant) {
      return this.formError.set('Pick which entrant this entry is for.');
    }
    const media = kind === 'image' || kind === 'video' || kind === 'audio';
    if (media && !draft.id && !draft.file) return this.formError.set(`Choose the ${kind} file.`);
    if (draft.file && !draft.file.type.startsWith(`${kind}/`)) {
      return this.formError.set(`This competition takes ${this.typeLabel().toLowerCase()} entries.`);
    }
    this.saving.set(true);
    this.formError.set('');
    const id = this.competition().id;
    const upload$: Observable<MediaAsset | null> = draft.file
      ? this.uploads.upload({ file: draft.file, competitionId: id })
      : of(null);
    upload$
      .pipe(
        switchMap((asset) => {
          const body: Record<string, unknown> = {
            title: draft.title.trim(),
            description: draft.description.trim(),
          };
          if (asset) body['media'] = asset.id;
          if (kind === 'text') body['text_body'] = draft.text_body;
          if (kind === 'link') body['link_url'] = draft.link_url.trim();
          if (!draft.id && draft.participant) body['participant'] = draft.participant;
          return draft.id
            ? this.api.updateEntry(id, draft.id, body)
            : this.api.createEntry(id, body);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (entry) => {
          this.saving.set(false);
          this.draft.set(null);
          this.entries.update((rows) => [entry, ...rows.filter((row) => row.id !== entry.id)]);
          void this.toast(
            entry.status === 'pending' ? 'Entry sent. An organiser will approve it.' : 'Entry saved.',
          );
          this.reloadRules();
        },
        error: (error: unknown) => {
          this.saving.set(false);
          this.formError.set(extractErrorMessage(error, 'Could not save the entry.'));
        },
      });
  }

  openEntry(entry: ContestEntry): void {
    this.openEntryRow.set(entry);
  }

  withdraw(entry: ContestEntry): void {
    this.api
      .deleteEntry(this.competition().id, entry.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.openEntryRow.set(null);
          this.entries.update((rows) => rows.filter((row) => row.id !== entry.id));
          void this.toast('Entry withdrawn.');
          this.reloadRules();
        },
        error: (error: unknown) => void this.toast(extractErrorMessage(error, 'Could not withdraw.')),
      });
  }

  moderate(entry: ContestEntry, status: EntryStatus): void {
    this.api
      .moderateEntry(this.competition().id, entry.id, status)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          this.openEntryRow.set(null);
          const filter = this.statusFilter();
          this.entries.update((rows) =>
            filter && updated.status !== filter
              ? rows.filter((row) => row.id !== updated.id)
              : rows.map((row) => (row.id === updated.id ? updated : row)),
          );
          void this.toast(`${updated.title}: ${STATUS_LABEL[updated.status].toLowerCase()}.`);
        },
        error: (error: unknown) => void this.toast(extractErrorMessage(error, 'Could not update the entry.')),
      });
  }

  private reloadRules(): void {
    this.api
      .entryRules(this.competition().id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (rules) => this.rules.set(rules) });
  }

  // --- Judging ---------------------------------------------------------------

  pickJudgeStage(id: string): void {
    this.judgeStageId.set(id);
    this.loadCards();
  }

  loadCards(showSpinner = true): void {
    const stageId = this.judgeStageId();
    if (!stageId) return;
    const id = this.competition().id;
    if (showSpinner) this.cardsLoading.set(true);
    forkJoin({
      sheet: this.api.getScorecards(id, stageId),
      overrides: this.canManage()
        ? this.api.listStageOverrides(id, stageId).pipe(catchError(() => of([] as StageOverride[])))
        : of([] as StageOverride[]),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ sheet, overrides }) => {
          this.cards.set(sheet);
          this.overrides.set(overrides);
          const typedMarks = showSpinner ? {} : this.marks();
          const typedComments = showSpinner ? {} : this.comments();
          const marks: Record<string, Record<string, number | null>> = {};
          const comments: Record<string, string> = {};
          for (const target of sheet.targets) {
            marks[target.target_id] =
              typedMarks[target.target_id] ?? { ...(target.my_card?.marks ?? {}) };
            comments[target.target_id] =
              typedComments[target.target_id] ?? target.my_card?.comment ?? '';
          }
          this.marks.set(marks);
          this.comments.set(comments);
          this.cardErrors.set({});
          this.cardsLoading.set(false);
        },
        error: (error: unknown) => {
          this.cardsLoading.set(false);
          void this.toast(extractErrorMessage(error, 'Could not load scorecards.'));
        },
      });
  }

  mark(targetId: string, key: string): number | null {
    return this.marks()[targetId]?.[key] ?? null;
  }

  setMark(targetId: string, key: string, value: number | string | null): void {
    const parsed = value === '' || value === null ? null : Number(value);
    this.marks.update((all) => ({ ...all, [targetId]: { ...(all[targetId] ?? {}), [key]: parsed } }));
  }

  comment(targetId: string): string {
    return this.comments()[targetId] ?? '';
  }

  setComment(targetId: string, value: string): void {
    this.comments.update((all) => ({ ...all, [targetId]: value }));
  }

  cardScore(sheet: StageScorecards, target: ScorecardTarget): string {
    return cardPercent(sheet.scorecard, target.my_card?.marks ?? {}).toFixed(1);
  }

  saveCard(sheet: StageScorecards, target: ScorecardTarget): void {
    const marks = this.marks()[target.target_id] ?? {};
    const problem = markProblem(sheet.scorecard, marks);
    this.cardErrors.update((all) => ({ ...all, [target.target_id]: problem ?? '' }));
    if (problem) return;
    this.savingCard.set(target.target_id);
    this.api
      .submitScorecard(this.competition().id, sheet.stage_id, target.target_id, {
        marks: marks as Record<string, number>,
        comment: this.comment(target.target_id),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.savingCard.set('');
          this.loadCards(false);
          void this.toast('Scorecard saved.');
        },
        error: (error: unknown) => {
          this.savingCard.set('');
          this.cardErrors.update((all) => ({
            ...all,
            [target.target_id]: extractErrorMessage(error, 'Could not save the scorecard.'),
          }));
        },
      });
  }

  saveOverride(): void {
    const stageId = this.judgeStageId();
    if (!this.overrideParticipant) return this.overrideError.set('Pick an entrant.');
    if (!this.overrideNote.trim()) return this.overrideError.set('Say why the score is being overridden.');
    const percent =
      this.overridePercent === null || (this.overridePercent as unknown) === ''
        ? null
        : Number(this.overridePercent);
    this.savingOverride.set(true);
    this.overrideError.set('');
    this.api
      .overrideStageScore(this.competition().id, stageId, {
        participant: this.overrideParticipant,
        percent,
        note: this.overrideNote.trim(),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.savingOverride.set(false);
          this.overrides.set(rows);
          this.overrideNote = '';
          this.overridePercent = null;
          this.refresh.update((value) => value + 1);
          void this.toast('Override saved and logged.');
        },
        error: (error: unknown) => {
          this.savingOverride.set(false);
          this.overrideError.set(extractErrorMessage(error, 'Could not save the override.'));
        },
      });
  }

  // --- Display ---------------------------------------------------------------

  statusText(status: EntryStatus): string {
    return STATUS_LABEL[status] ?? status;
  }

  glyph(kind: string): string {
    return kind === 'audio' ? '♪' : kind === 'video' ? '▶' : kind === 'link' ? '↗' : '¶';
  }

  formatDate(value: string): string {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? value
      : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  }

  private async toast(message: string): Promise<void> {
    const toast = await this.toasts.create({ message, duration: 2200, position: 'bottom' });
    await toast.present();
  }
}
