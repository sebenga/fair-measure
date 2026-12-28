import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { IonButton, IonIcon, IonSpinner, ToastController } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { addOutline, arrowDownOutline, arrowUpOutline, trashOutline } from 'ionicons/icons';
import { Observable, forkJoin } from 'rxjs';

import { ApiService } from '../../../core/api.service';
import {
  BLEND_FORMULA,
  ENTRY_TYPES,
  ROLLUPS,
  STAGE_MODES,
  blendWeights,
  entryType,
  modeLabel,
  scorecardProblem,
  stageShares,
  statusLabel,
} from '../../../core/contest';
import { extractErrorMessage } from '../../../core/error-message';
import type {
  CompetitionDetail,
  EntryType,
  Membership,
  ScorecardItem,
  ScoringCategory,
  ScoringStage,
  ScoringStageMode,
} from '../../../core/models';
import { ContestResultsComponent } from './contest-results.component';

interface StageDraft {
  name: string;
  mode: ScoringStageMode;
  weight: number;
  advances_count: number;
  categories: string[];
  votes_per_member: number | null;
  visibility: 'secret' | 'visible';
  open_to: 'members' | 'public';
  scorecard: ScorecardItem[];
  rollup: ScoringStage['rollup'];
  blind: boolean;
  hide_judges: boolean;
}

export interface SettingsPatch {
  patch: Record<string, unknown>;
  message: string;
}

function draftFor(stage: ScoringStage): StageDraft {
  return {
    name: stage.name,
    mode: stage.mode,
    weight: Number(stage.weight),
    advances_count: stage.advances_count,
    categories: [...stage.categories],
    votes_per_member: stage.voting?.votes_per_member ?? null,
    visibility: stage.voting?.visibility ?? 'secret',
    open_to: stage.voting?.open_to ?? 'members',
    scorecard: stage.scorecard.map((item) => ({ ...item })),
    rollup: stage.rollup,
    blind: stage.blind,
    hide_judges: stage.hide_judges,
  };
}

function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Setup → Scoring: submissions, weighted blend and the stage builder for custom boards. */
@Component({
  selector: 'fm-contest-setup',
  standalone: true,
  imports: [FormsModule, IonButton, IonIcon, IonSpinner, ContestResultsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h3 class="fm-section-title">Submissions</h3>
    <p class="hint">
      Let entrants submit a photo, video, audio clip, text or link. Judges and voters then score
      the entries. Leave on “No submissions” to score entrants directly.
    </p>
    <div class="box form">
      <label>
        <span>Entry type</span>
        <select [(ngModel)]="entryTypeDraft" name="entryType">
          @for (option of entryTypes; track option.value) {
            <option [value]="option.value">{{ option.label }}</option>
          }
        </select>
      </label>
      @if (entryTypeDraft !== 'none') {
        <div class="grid">
          <label>
            <span>Entries per entrant</span>
            <input type="number" min="1" max="20" inputmode="numeric" [(ngModel)]="perEntrantDraft" name="perEntrant" />
          </label>
          <label>
            <span>Entry deadline <small>(optional)</small></span>
            <input type="datetime-local" [(ngModel)]="deadlineDraft" name="deadline" />
          </label>
        </div>
        <label class="check">
          <input type="checkbox" [(ngModel)]="moderationDraft" name="moderation" />
          <span>Approve each entry before it appears in the gallery</span>
        </label>
        <p class="hint">
          Entrants can edit their entries until the deadline or until the first stage closes.
        </p>
      }
      <div>
        <ion-button size="small" [disabled]="busy()" (click)="saveEntries()">Save submissions</ion-button>
      </div>
    </div>

    <h3 class="fm-section-title">Stages</h3>
    <p class="hint">
      Run the contest in rounds. Each stage scores entrants out of 100 using criteria, a vote, a
      judging panel or match results; its weight sets how much it counts in the final score.
      A stage can send only its top entrants on to the next. With no stages, the table works as
      before.
    </p>

    @if (loading()) {
      <div class="centered"><ion-spinner name="crescent" /></div>
    } @else {
      @if (!stages().length && votingOn()) {
        <div class="box form">
          <label class="check">
            <input type="checkbox" [(ngModel)]="blendOn" name="blendOn" />
            <span>Blend criteria and votes by weight (normalised)</span>
          </label>
          @if (blendOn) {
            <div class="grid">
              <label>
                <span>Criteria weight</span>
                <input type="number" min="0" max="1000" inputmode="decimal" [(ngModel)]="blendCriteria" name="blendCriteria" />
              </label>
              <label>
                <span>Votes weight</span>
                <input type="number" min="0" max="1000" inputmode="decimal" [(ngModel)]="blendVotes" name="blendVotes" />
              </label>
            </div>
            <p class="hint">
              Final = {{ blendShare(0) }}% criteria + {{ blendShare(1) }}% votes, each scaled so the
              leader scores 100. Zero votes count as 0.
            </p>
          } @else {
            <p class="hint">Off: criteria points and vote points add up as raw points.</p>
          }
          <div>
            <ion-button size="small" [disabled]="busy()" (click)="saveBlend()">Save blend</ion-button>
          </div>
        </div>
      }

      @for (stage of stages(); track stage.id; let i = $index; let first = $first; let last = $last) {
        @if (drafts()[stage.id]; as d) {
          <article class="box stage" [attr.data-status]="stage.status">
            <header>
              <span class="order">{{ i + 1 }}</span>
              <strong>{{ stage.name }}</strong>
              <span class="pill">{{ modeName(stage.mode) }}</span>
              <span class="pill" [attr.data-status]="stage.status">{{ statusName(stage.status) }}</span>
              <span class="share">{{ shares()[i] }}% of final</span>
              <span class="spacer"></span>
              <ion-button fill="clear" size="small" [disabled]="first || working()" (click)="move(i, -1)" aria-label="Move up">
                <ion-icon slot="icon-only" name="arrow-up-outline" />
              </ion-button>
              <ion-button fill="clear" size="small" [disabled]="last || working()" (click)="move(i, 1)" aria-label="Move down">
                <ion-icon slot="icon-only" name="arrow-down-outline" />
              </ion-button>
            </header>

            <div class="grid">
              <label>
                <span>Name</span>
                <input [(ngModel)]="d.name" [name]="'name' + stage.id" maxlength="80" />
              </label>
              <label>
                <span>Scored by</span>
                <select [(ngModel)]="d.mode" [name]="'mode' + stage.id" [disabled]="stage.status !== 'upcoming'">
                  @for (mode of modes; track mode.value) {
                    <option [value]="mode.value">{{ mode.label }}</option>
                  }
                </select>
              </label>
              <label>
                <span>Weight</span>
                <input type="number" min="0" max="1000" inputmode="decimal" [(ngModel)]="d.weight" [name]="'weight' + stage.id" />
              </label>
              <label>
                <span>Top entrants who advance <small>(0 = all)</small></span>
                <input type="number" min="0" max="1000" inputmode="numeric" [(ngModel)]="d.advances_count" [name]="'adv' + stage.id" />
              </label>
            </div>

            @switch (d.mode) {
              @case ('criteria') {
                <fieldset>
                  <legend>Criteria that count <small>(none ticked = every criterion)</small></legend>
                  @for (category of categories(); track category.id) {
                    <label class="check">
                      <input type="checkbox" [checked]="d.categories.includes(category.id)" (change)="toggleCategory(d, category.id)" />
                      <span>{{ category.name }}</span>
                    </label>
                  } @empty {
                    <p class="hint">Add measures above first.</p>
                  }
                </fieldset>
              }
              @case ('vote') {
                <div class="grid">
                  <label>
                    <span>Votes per person</span>
                    <input type="number" min="1" max="100" inputmode="numeric" [(ngModel)]="d.votes_per_member" [name]="'vpm' + stage.id" placeholder="Board default" />
                  </label>
                  <label>
                    <span>Tallies</span>
                    <select [(ngModel)]="d.visibility" [name]="'vis' + stage.id">
                      <option value="secret">Hidden until the ballot closes</option>
                      <option value="visible">Shown live</option>
                    </select>
                  </label>
                  <label>
                    <span>Who votes</span>
                    <select [(ngModel)]="d.open_to" [name]="'open' + stage.id" [disabled]="competition().is_private">
                      <option value="members">Members only</option>
                      <option value="public">Anyone signed in</option>
                    </select>
                  </label>
                </div>
                <p class="hint">
                  Open ballots for this stage from Add points → Voting. {{ stage.voting_round_count }}
                  ballot{{ stage.voting_round_count === 1 ? '' : 's' }} so far.
                  @if (competition().is_private) {
                    Private competitions keep voting to members.
                  }
                </p>
              }
              @case ('panel') {
                <fieldset>
                  <legend>Scorecard</legend>
                  @for (item of d.scorecard; track $index; let j = $index) {
                    <div class="card-row">
                      <label class="grow">
                        <span>Criterion</span>
                        <input [(ngModel)]="item.label" [name]="'cl' + stage.id + j" maxlength="80" [disabled]="lockedCard(stage)" />
                      </label>
                      <label>
                        <span>Min</span>
                        <input type="number" [(ngModel)]="item.min" [name]="'cmin' + stage.id + j" inputmode="decimal" />
                      </label>
                      <label>
                        <span>Max</span>
                        <input type="number" [(ngModel)]="item.max" [name]="'cmax' + stage.id + j" inputmode="decimal" />
                      </label>
                      <label>
                        <span>Weight</span>
                        <input type="number" min="0" max="100" [(ngModel)]="item.weight" [name]="'cw' + stage.id + j" inputmode="decimal" />
                      </label>
                      <ion-button fill="clear" color="danger" size="small" [disabled]="lockedCard(stage)" (click)="removeCardItem(d, j)" aria-label="Remove criterion">
                        <ion-icon slot="icon-only" name="trash-outline" />
                      </ion-button>
                    </div>
                  }
                  @if (!lockedCard(stage)) {
                    <ion-button fill="clear" size="small" (click)="addCardItem(d)">
                      <ion-icon slot="start" name="add-outline" />
                      Add criterion
                    </ion-button>
                  } @else {
                    <p class="hint">Judges have started scoring, so criteria are fixed. Ranges and weights can still change.</p>
                  }
                </fieldset>
                <div class="grid">
                  <label>
                    <span>Combine judges by</span>
                    <select [(ngModel)]="d.rollup" [name]="'roll' + stage.id">
                      @for (option of rollups; track option.value) {
                        <option [value]="option.value">{{ option.label }}</option>
                      }
                    </select>
                  </label>
                </div>
                <label class="check">
                  <input type="checkbox" [(ngModel)]="d.blind" [name]="'blind' + stage.id" />
                  <span>Blind judging: judges see Entry A, B… instead of names</span>
                </label>
                <label class="check">
                  <input type="checkbox" [(ngModel)]="d.hide_judges" [name]="'hide' + stage.id" />
                  <span>Keep judges' names private until the stage closes</span>
                </label>
                <fieldset>
                  <legend>Judges</legend>
                  <ul class="plain">
                    @for (judge of stage.judges; track judge.user_id) {
                      <li>
                        {{ judge.display_name }}
                        @if (stage.progress?.per_judge?.[judge.user_id] !== undefined) {
                          <small>· {{ stage.progress!.per_judge[judge.user_id] }} of {{ stage.progress!.targets }} scored</small>
                        }
                        <button type="button" class="link danger" (click)="removeJudge(stage, judge.user_id)">Remove</button>
                      </li>
                    } @empty {
                      <li class="hint">No judges yet.</li>
                    }
                  </ul>
                  <div class="card-row">
                    <label class="grow">
                      <span>Appoint a member</span>
                      <select [(ngModel)]="judgePick[stage.id]" [name]="'judge' + stage.id">
                        <option value="">Pick a member</option>
                        @for (member of judgeChoices(stage); track member.user.id) {
                          <option [value]="member.user.id">{{ member.user.display_name || member.member_email }}</option>
                        }
                      </select>
                    </label>
                    <ion-button size="small" fill="outline" [disabled]="!judgePick[stage.id] || working()" (click)="addJudge(stage)">Add judge</ion-button>
                  </div>
                  <p class="hint">Judges must be members. Invite them from Entrants first.</p>
                </fieldset>
              }
              @case ('matches') {
                <p class="hint">Uses the fixtures' table: points ÷ the leader's points.</p>
              }
            }

            @if (errors()[stage.id]) {
              <p class="error" role="alert">{{ errors()[stage.id] }}</p>
            }
            <div class="actions">
              <ion-button size="small" [disabled]="working()" (click)="saveStage(stage)">Save stage</ion-button>
              @if (stage.status === 'upcoming') {
                <ion-button size="small" fill="outline" color="success" [disabled]="working()" (click)="openStage(stage)">Open</ion-button>
              } @else if (stage.status === 'open') {
                <ion-button size="small" fill="outline" color="warning" [disabled]="working()" (click)="closeStage(stage)">Close and advance</ion-button>
              } @else {
                <ion-button size="small" fill="clear" [disabled]="working()" (click)="openStage(stage)">Reopen</ion-button>
                @if (stage.advanced_participant_ids.length && stage.advances_count) {
                  <small class="hint">{{ stage.advanced_participant_ids.length }} advanced</small>
                }
              }
              <span class="spacer"></span>
              <ion-button size="small" fill="clear" color="danger" [disabled]="working()" (click)="deleteStage(stage)">Delete</ion-button>
            </div>
          </article>
        }
      }

      <div class="box add">
        <label class="grow">
          <span>Add a stage</span>
          <select [(ngModel)]="newMode" name="newMode">
            @for (mode of modes; track mode.value) {
              <option [value]="mode.value">{{ mode.label }} — {{ mode.blurb }}</option>
            }
          </select>
        </label>
        <ion-button size="small" [disabled]="working() || stages().length >= 12" (click)="addStage()">
          <ion-icon slot="start" name="add-outline" />
          Add stage
        </ion-button>
      </div>

      @if (stages().length || blend()) {
        <details class="formula">
          <summary>How the final score is worked out</summary>
          <p>{{ formula }}</p>
        </details>
        <label class="check preview-toggle">
          <input type="checkbox" [ngModel]="showPreview()" (ngModelChange)="showPreview.set($event)" />
          <span>Preview results (includes open stages)</span>
        </label>
        @if (showPreview()) {
          <fm-contest-results [competitionId]="competition().id" preview [refresh]="revision()" />
        }
      }
    }
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .hint {
        margin: 4px 0 10px;
        font-size: 0.86rem;
        color: var(--ion-color-medium-shade, #6b7280);
      }
      .centered {
        display: grid;
        place-items: center;
        padding: 24px 0;
      }
      .box {
        margin: 0 16px 14px;
        padding: 12px;
        border: 1px solid var(--ion-color-step-150, #e4e6ea);
        border-radius: 12px;
        background: var(--ion-item-background, var(--ion-background-color, #fff));
      }
      .form,
      .stage {
        display: grid;
        gap: 10px;
      }
      .grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
        gap: 10px;
      }
      label {
        display: grid;
        gap: 4px;
        font-size: 0.84rem;
        font-weight: 600;
      }
      label small,
      legend small {
        font-weight: 400;
        color: var(--ion-color-medium-shade, #6b7280);
      }
      input,
      select {
        width: 100%;
        min-width: 0;
        box-sizing: border-box;
        padding: 8px 10px;
        border: 1px solid var(--ion-color-step-200, #d6d9de);
        border-radius: 8px;
        background: var(--ion-background-color, #fff);
        color: inherit;
        font: inherit;
        font-weight: 400;
      }
      input[type='checkbox'] {
        width: auto;
        margin: 0;
      }
      .check {
        display: flex;
        align-items: center;
        gap: 8px;
        font-weight: 500;
      }
      fieldset {
        margin: 0;
        padding: 8px 10px;
        border: 1px dashed var(--ion-color-step-200, #d6d9de);
        border-radius: 10px;
        display: grid;
        gap: 8px;
      }
      legend {
        padding: 0 4px;
        font-size: 0.84rem;
        font-weight: 700;
      }
      .stage header {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
      }
      .order {
        display: inline-grid;
        place-items: center;
        width: 24px;
        height: 24px;
        border-radius: 50%;
        background: var(--ion-color-primary);
        color: var(--ion-color-primary-contrast, #fff);
        font-size: 0.78rem;
        font-weight: 800;
      }
      .pill {
        padding: 2px 8px;
        border-radius: 999px;
        background: var(--ion-color-step-100, #eef0f3);
        font-size: 0.74rem;
        font-weight: 700;
      }
      .pill[data-status='open'] {
        background: color-mix(in srgb, var(--ion-color-success) 18%, transparent);
      }
      .pill[data-status='closed'] {
        background: color-mix(in srgb, var(--ion-color-medium) 22%, transparent);
      }
      .share {
        font-size: 0.8rem;
        color: var(--ion-color-medium-shade, #6b7280);
      }
      .spacer {
        flex: 1;
      }
      .card-row {
        display: grid;
        grid-template-columns: minmax(120px, 2fr) repeat(3, minmax(60px, 1fr)) auto;
        gap: 8px;
        align-items: end;
      }
      .card-row:has(> label.grow:only-of-type) {
        grid-template-columns: 1fr auto;
      }
      @media (max-width: 520px) {
        .card-row {
          grid-template-columns: repeat(3, minmax(0, 1fr)) auto;
        }
        .card-row > label.grow {
          grid-column: 1 / -1;
        }
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
      }
      .add {
        display: flex;
        flex-wrap: wrap;
        align-items: end;
        gap: 10px;
      }
      .add .grow {
        flex: 1 1 220px;
      }
      .plain {
        margin: 0;
        padding-left: 18px;
        font-size: 0.88rem;
      }
      .plain li {
        margin-bottom: 4px;
      }
      .link {
        margin-left: 8px;
        padding: 0;
        border: 0;
        background: none;
        color: var(--ion-color-primary);
        font: inherit;
        font-size: 0.82rem;
        cursor: pointer;
      }
      .link.danger {
        color: var(--ion-color-danger);
      }
      .error {
        margin: 0;
        color: var(--ion-color-danger);
        font-size: 0.86rem;
      }
      .formula,
      .preview-toggle {
        margin: 0 16px 10px;
        font-size: 0.86rem;
      }
      .formula summary {
        cursor: pointer;
        font-weight: 600;
      }
      .formula p {
        margin: 6px 0 0;
        color: var(--ion-color-medium-shade, #6b7280);
      }
      fm-contest-results {
        margin: 0 16px 16px;
      }
    `,
  ],
})
export class ContestSetupComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toasts = inject(ToastController);
  private readonly destroyRef = inject(DestroyRef);

  readonly competition = input.required<CompetitionDetail>();
  readonly categories = input<ScoringCategory[]>([]);
  readonly busy = input(false);
  /** Settings edits go through Setup's own save so the page stays in sync. */
  readonly patchSettings = output<SettingsPatch>();
  /** Saving a vote stage switches voting on server-side; Setup should re-read settings. */
  readonly settingsStale = output<void>();

  readonly entryTypes = ENTRY_TYPES;
  readonly modes = STAGE_MODES;
  readonly rollups = ROLLUPS;
  readonly formula = BLEND_FORMULA;
  readonly modeName = modeLabel;
  readonly statusName = statusLabel;

  readonly loading = signal(true);
  readonly working = signal(false);
  readonly stages = signal<ScoringStage[]>([]);
  readonly drafts = signal<Record<string, StageDraft>>({});
  readonly errors = signal<Record<string, string>>({});
  readonly members = signal<Membership[]>([]);
  readonly showPreview = signal(false);
  readonly revision = signal(0);

  entryTypeDraft: EntryType = 'none';
  perEntrantDraft = 1;
  deadlineDraft = '';
  moderationDraft = true;
  blendOn = false;
  blendCriteria = 70;
  blendVotes = 30;
  newMode: ScoringStageMode = 'panel';
  judgePick: Record<string, string> = {};

  readonly blend = computed(() => blendWeights(this.competition()));
  readonly votingOn = computed(
    () => this.competition().settings_json?.['points_by_voting'] === true,
  );
  readonly shares = computed(() =>
    stageShares(this.stages().map((stage) => this.drafts()[stage.id]?.weight ?? stage.weight)),
  );

  constructor() {
    addIcons({ addOutline, arrowDownOutline, arrowUpOutline, trashOutline });
  }

  ngOnInit(): void {
    const settings = this.competition().settings_json ?? {};
    this.entryTypeDraft = entryType(this.competition());
    this.perEntrantDraft = Number(settings['entries_per_entrant'] ?? 1) || 1;
    this.deadlineDraft = toLocalInput(settings['entry_deadline'] as string | null);
    this.moderationDraft = settings['entry_moderation'] !== false;
    const blend = this.blend();
    this.blendOn = !!blend;
    if (blend) {
      this.blendCriteria = blend.criteria;
      this.blendVotes = blend.votes;
    }
    this.load();
  }

  load(): void {
    const id = this.competition().id;
    forkJoin({
      stages: this.api.listScoringStages(id),
      members: this.api.listMembers(id),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ stages, members }) => {
          this.setStages(stages);
          this.members.set(members.results);
          this.loading.set(false);
        },
        error: (error: unknown) => {
          this.loading.set(false);
          void this.toast(extractErrorMessage(error, 'Could not load stages.'));
        },
      });
  }

  private setStages(stages: ScoringStage[]): void {
    const sorted = [...stages].sort((a, b) => a.display_order - b.display_order);
    this.stages.set(sorted);
    const drafts: Record<string, StageDraft> = {};
    for (const stage of sorted) drafts[stage.id] = draftFor(stage);
    this.drafts.set(drafts);
    this.revision.update((value) => value + 1);
  }

  private replaceStage(stage: ScoringStage): void {
    this.stages.update((rows) => rows.map((row) => (row.id === stage.id ? stage : row)));
    this.drafts.update((all) => ({ ...all, [stage.id]: draftFor(stage) }));
    this.errors.update((all) => ({ ...all, [stage.id]: '' }));
    this.revision.update((value) => value + 1);
  }

  // --- Settings ----------------------------------------------------------------

  saveEntries(): void {
    const perEntrant = Math.round(Number(this.perEntrantDraft));
    if (this.entryTypeDraft !== 'none' && !(perEntrant >= 1 && perEntrant <= 20)) {
      void this.toast('Entries per entrant must be 1 to 20.');
      return;
    }
    const deadline = this.deadlineDraft ? new Date(this.deadlineDraft) : null;
    this.patchSettings.emit({
      patch: {
        entry_type: this.entryTypeDraft,
        entries_per_entrant: this.entryTypeDraft === 'none' ? 1 : perEntrant,
        entry_deadline: deadline && !Number.isNaN(deadline.getTime()) ? deadline.toISOString() : null,
        entry_moderation: this.moderationDraft,
      },
      message:
        this.entryTypeDraft === 'none'
          ? 'Submissions are off.'
          : `${ENTRY_TYPES.find((row) => row.value === this.entryTypeDraft)?.label} entries are on.`,
    });
  }

  blendShare(index: 0 | 1): number {
    return stageShares([this.blendCriteria, this.blendVotes])[index];
  }

  saveBlend(): void {
    if (this.blendOn && Number(this.blendCriteria) + Number(this.blendVotes) <= 0) {
      void this.toast('At least one weight must be above 0.');
      return;
    }
    this.patchSettings.emit({
      patch: {
        blend_weights: this.blendOn
          ? { criteria: Number(this.blendCriteria) || 0, votes: Number(this.blendVotes) || 0 }
          : null,
      },
      message: this.blendOn
        ? `Final score blends ${this.blendShare(0)}% criteria and ${this.blendShare(1)}% votes.`
        : 'Criteria and vote points add up as raw points.',
    });
  }

  // --- Stages --------------------------------------------------------------------

  addStage(): void {
    const mode = this.newMode;
    const count = this.stages().length;
    const body: Partial<ScoringStage> = {
      name: `${modeLabel(mode)} ${count + 1}`.replace('Prescribed criteria', 'Criteria'),
      mode,
      weight: '100',
    };
    if (mode === 'panel') {
      body.scorecard = [{ label: 'Overall', min: 0, max: 10, weight: 1 }];
      body.blind = true;
    }
    if (mode === 'vote' && this.competition().is_private) body.voting = { open_to: 'members' };
    this.run(this.api.createScoringStage(this.competition().id, body), (stage) => {
      this.stages.update((rows) => [...rows, stage]);
      this.drafts.update((all) => ({ ...all, [stage.id]: draftFor(stage) }));
      if (stage.mode === 'vote') this.settingsStale.emit();
      this.revision.update((value) => value + 1);
      void this.toast(`${stage.name} added.`);
    });
  }

  saveStage(stage: ScoringStage): void {
    const draft = this.drafts()[stage.id];
    if (!draft) return;
    if (!draft.name.trim()) return this.setError(stage.id, 'Give the stage a name.');
    const weight = Number(draft.weight);
    if (!(weight >= 0 && weight <= 1000)) return this.setError(stage.id, 'Weight must be 0 to 1000.');
    if (draft.mode === 'panel') {
      const problem = scorecardProblem(draft.scorecard);
      if (problem) return this.setError(stage.id, problem);
    }
    const body: Partial<ScoringStage> = {
      name: draft.name.trim(),
      weight: String(weight),
      advances_count: Math.max(0, Math.round(Number(draft.advances_count) || 0)),
    };
    if (stage.status === 'upcoming') body.mode = draft.mode;
    if (draft.mode === 'criteria') body.categories = draft.categories;
    if (draft.mode === 'vote') {
      body.voting = {
        visibility: draft.visibility,
        open_to: this.competition().is_private ? 'members' : draft.open_to,
        ...(draft.votes_per_member ? { votes_per_member: Number(draft.votes_per_member) } : {}),
      };
    }
    if (draft.mode === 'panel') {
      body.scorecard = draft.scorecard.map((item) => ({
        ...item,
        min: Number(item.min),
        max: Number(item.max),
        weight: Number(item.weight),
      }));
      body.rollup = draft.rollup;
      body.blind = draft.blind;
      body.hide_judges = draft.hide_judges;
    }
    this.run(
      this.api.updateScoringStage(this.competition().id, stage.id, body),
      (saved) => {
        this.replaceStage(saved);
        if (saved.mode === 'vote') this.settingsStale.emit();
        void this.toast(`${saved.name} saved.`);
      },
      stage.id,
    );
  }

  openStage(stage: ScoringStage): void {
    this.run(
      this.api.openScoringStage(this.competition().id, stage.id),
      (saved) => {
        this.replaceStage(saved);
        void this.toast(`${saved.name} is open.`);
      },
      stage.id,
    );
  }

  closeStage(stage: ScoringStage): void {
    this.run(
      this.api.closeScoringStage(this.competition().id, stage.id),
      (saved) => {
        this.replaceStage(saved);
        const advanced = saved.advances_count ? ` ${saved.advanced_participant_ids.length} advance.` : '';
        void this.toast(`${saved.name} closed.${advanced}`);
      },
      stage.id,
    );
  }

  deleteStage(stage: ScoringStage): void {
    this.run(
      this.api.deleteScoringStage(this.competition().id, stage.id),
      () => {
        this.stages.update((rows) => rows.filter((row) => row.id !== stage.id));
        this.revision.update((value) => value + 1);
        void this.toast(`${stage.name} deleted.`);
      },
      stage.id,
    );
  }

  move(index: number, step: -1 | 1): void {
    const rows = [...this.stages()];
    const target = index + step;
    if (target < 0 || target >= rows.length) return;
    [rows[index], rows[target]] = [rows[target], rows[index]];
    const id = this.competition().id;
    this.working.set(true);
    forkJoin(
      rows.map((row, order) => this.api.updateScoringStage(id, row.id, { display_order: order })),
    )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (saved) => {
          this.working.set(false);
          this.setStages(saved);
        },
        error: (error: unknown) => {
          this.working.set(false);
          void this.toast(extractErrorMessage(error, 'Could not reorder stages.'));
        },
      });
  }

  // --- Panel helpers -------------------------------------------------------------

  lockedCard(stage: ScoringStage): boolean {
    return (stage.progress?.submitted ?? 0) > 0;
  }

  addCardItem(draft: StageDraft): void {
    draft.scorecard = [...draft.scorecard, { label: '', min: 0, max: 10, weight: 1 }];
  }

  removeCardItem(draft: StageDraft, index: number): void {
    draft.scorecard = draft.scorecard.filter((_, i) => i !== index);
  }

  toggleCategory(draft: StageDraft, id: string): void {
    draft.categories = draft.categories.includes(id)
      ? draft.categories.filter((value) => value !== id)
      : [...draft.categories, id];
  }

  judgeChoices(stage: ScoringStage): Membership[] {
    const taken = new Set(stage.judges.map((judge) => judge.user_id));
    return this.members().filter((member) => !taken.has(member.user.id));
  }

  addJudge(stage: ScoringStage): void {
    const userId = this.judgePick[stage.id];
    if (!userId) return;
    this.run(
      this.api.addStageJudge(this.competition().id, stage.id, userId),
      (saved) => {
        this.judgePick[stage.id] = '';
        this.stages.update((rows) => rows.map((row) => (row.id === saved.id ? saved : row)));
        void this.toast('Judge appointed.');
      },
      stage.id,
    );
  }

  removeJudge(stage: ScoringStage, userId: string): void {
    this.run(
      this.api.removeStageJudge(this.competition().id, stage.id, userId),
      (saved) => this.stages.update((rows) => rows.map((row) => (row.id === saved.id ? saved : row))),
      stage.id,
    );
  }

  // --- Plumbing --------------------------------------------------------------------

  private run<T>(
    request: Observable<T>,
    done: (value: T) => void,
    stageId?: string,
  ): void {
    this.working.set(true);
    if (stageId) this.setError(stageId, '');
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (value) => {
        this.working.set(false);
        done(value);
      },
      error: (error: unknown) => {
        this.working.set(false);
        const message = extractErrorMessage(error, 'That did not save.');
        if (stageId) this.setError(stageId, message);
        else void this.toast(message);
      },
    });
  }

  private setError(stageId: string, message: string): void {
    this.errors.update((all) => ({ ...all, [stageId]: message }));
  }

  private async toast(message: string): Promise<void> {
    const toast = await this.toasts.create({ message, duration: 2400, position: 'bottom' });
    await toast.present();
  }
}
