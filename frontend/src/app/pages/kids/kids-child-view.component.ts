import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Directive,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonIcon, IonSpinner, ToastController } from '@ionic/angular/standalone';
import { catchError, firstValueFrom, of } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { extractErrorMessage, isServerRestarting } from '../../core/error-message';
import {
  KIDS_LANGUAGES,
  type KidsLanguage,
  type KidsString,
  kidsLanguage,
  kidsText,
} from '../../core/kids-i18n';
import { dropQueuedTick, kidsRef, queueTick, queuedTicks } from '../../core/kids-session';
import type { KidsCelebrate, KidsDashboard, KidsReward, KidsTask, KidsTick, SchoolReport } from '../../core/kids.models';
import { SchoolApiService } from '../../core/school-api.service';
import {
  kidsCategoryLook,
  kidsChildLabel,
  kidsPoints,
  kidsRewardIcon,
  kidsWeeksLine,
  registerKidsIcons,
} from '../../core/kids-ui';
import { KidsChildCardComponent } from './kids-child-card.component';
import { SchoolReportComponent } from './school-report.component';

export type KidsChildTab = 'dashboard' | 'tasks' | 'shop';

/** Lifts a dialog into the top layer so ion-content cannot clip it. */
@Directive({ selector: 'dialog[fmTopLayer]', standalone: true })
class TopLayerDirective implements AfterViewInit {
  private readonly host = inject<ElementRef<HTMLDialogElement>>(ElementRef);
  ngAfterViewInit(): void {
    const dialog = this.host.nativeElement;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }
}

const IDLE_MS = 3 * 60 * 1000;

/**
 * What a child sees after a parent unlocks child mode: their own dashboard, today's
 * tasks to tick, and the rewards shop. Nothing here shows another child.
 */
@Component({
  selector: 'fm-kids-child-view',
  standalone: true,
  imports: [DatePipe, FormsModule, IonIcon, IonSpinner, KidsChildCardComponent, NgTemplateOutlet, SchoolReportComponent, TopLayerDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:online)': 'flushQueue()',
    '(document:pointerdown)': 'wake()',
    '(document:keydown)': 'wake()',
  },
  template: `
    @if (failed(); as message) {
      <div class="fm-empty">
        <ion-icon name="alert-circle-outline" aria-hidden="true" />
        <h3>Could not open this view</h3>
        <p>{{ message }}</p>
        <button type="button" class="redeem" (click)="load()">Try again</button>
      </div>
    } @else if (!dashboard()) {
      <div class="centered"><ion-spinner name="crescent" /></div>
    } @else {
      @let dash = dashboard()!;
      @switch (tab()) {
        @case ('dashboard') {
          <fm-kids-child-card [child]="dash" [own]="true" [language]="language()" />

          @if (dash.school_track) {
            <div class="school-report">
              @if (schoolReport(); as report) {
                <fm-school-report [report]="report" />
              } @else {
                <button type="button" class="redeem" [disabled]="busy()" (click)="openSchoolReport()">
                  {{ t('schoolReport') }}
                </button>
              }
            </div>
          }

          @if (history().length) {
          <section class="fm-card block">
            <h3>{{ t('history') }}</h3>
            @for (row of history(); track row.id) {
              <div class="log">
                <span class="text">
                  <strong>{{ label(row.category_name) }}</strong>
                  <small>
                    {{ row.created_at | date: 'd MMM, HH:mm' }}
                    @if (row.status === 'approved' && row.approved_by === 'witness') {
                      · {{ row.witness_label }} {{ t('tickedThis') }}
                    } @else if (row.status === 'approved' && row.reviewed_by_name) {
                      · {{ t('approvedBy') }} {{ row.reviewed_by_name }}
                    }
                  </small>
                  @if (row.note && row.note !== row.category_name) {
                    <small class="reason">“{{ row.note }}”</small>
                  }
                  @if (isNo(row.status)) {
                    <small class="reason">{{ noLine(row.review_reason) }}</small>
                  }
                </span>
                <em [class.ok]="row.status === 'approved'" [class.no]="isNo(row.status)">
                  {{ statusLabel(row.status) }}
                </em>
              </div>
            }
          </section>
          }

          <label class="lang">
            <ion-icon name="language-outline" aria-hidden="true" />
            <span>{{ t('language') }}</span>
            <select [ngModel]="language()" (ngModelChange)="setLanguage($event)">
              @for (option of languages; track option.key) {
                <option [value]="option.key">{{ option.label }}</option>
              }
            </select>
          </label>
        }

        @case ('tasks') {
          <header class="head">
            <h2>{{ t('today') }}</h2>
            <span class="chip">{{ todayLabel() }}</span>
          </header>
          @if (tasks().length) {
            <ng-container [ngTemplateOutlet]="taskList" [ngTemplateOutletContext]="{ $implicit: homeTasks() }" />
            @if (schoolTasks().length) {
              <header class="head">
                <h2>{{ t('school') }}</h2>
              </header>
              <ng-container [ngTemplateOutlet]="taskList" [ngTemplateOutletContext]="{ $implicit: schoolTasks() }" />
            }
            <ng-template #taskList let-list>
            <ul class="tasks" [class.pictures]="preReader()">
              @for (task of list; track task.category_id) {
                <li
                  class="task"
                  [class.pending]="task.tick_status === 'pending'"
                  [class.counted]="task.tick_status === 'approved'"
                  [class.rejected]="isNo(task.tick_status)"
                >
                  <button type="button" class="row" (click)="open(task)">
                    <span class="icon" [style.--tint]="look(task).color">
                      <ion-icon [name]="task.icon || look(task).icon" aria-hidden="true" />
                    </span>
                    <span class="text">
                      <strong>{{ label(task.name, task.child_label) }}</strong>
                      <small>+{{ points(task.points) }} {{ t('points') }}</small>
                      @if (task.frequency === 'each' || (task.max_per_day ?? 1) > 1) {
                        <small>
                          {{ task.done_count ?? 0 }} {{ t('of') }} {{ task.max_per_day ?? 1 }}
                          {{ t('doneToday') }}
                        </small>
                      }
                      @if (isQueued(task)) {
                        <em><ion-icon name="time-outline" aria-hidden="true" />{{ t('queued') }}</em>
                      } @else if (task.tick_status) {
                        <em
                          [class.ok]="task.tick_status === 'approved'"
                          [class.no]="isNo(task.tick_status)"
                        >
                          <ion-icon [name]="statusIcon(task.tick_status)" aria-hidden="true" />
                          {{ task.tick_status === 'approved' && task.approved_by === 'witness' ? task.witness_label + ' ' + t('tickedThis') : statusLabel(task.tick_status) }}
                        </em>
                      } @else if (task.excused) {
                        <em class="watch">
                          <ion-icon name="shield-checkmark-outline" aria-hidden="true" />{{ t('excused') }}
                        </em>
                      } @else if (task.evidence === 'witness') {
                        <em class="watch">
                          <ion-icon name="school-outline" aria-hidden="true" />{{ t('witnessTicks') }}
                        </em>
                      } @else if (task.evidence === 'parent_witnessed') {
                        <em class="watch">
                          <ion-icon name="eye-outline" aria-hidden="true" />{{ t('grownUp') }}
                        </em>
                      }
                      @if (isNo(task.tick_status)) {
                        <small class="reason">{{ noLine(task.review_reason) }}</small>
                      }
                    </span>
                    <ion-icon
                      class="tick"
                      [name]="task.done ? statusIcon(task.tick_status) : 'ellipse-outline'"
                      aria-hidden="true"
                      (click)="quickTick(task, $event)"
                    />
                  </button>
                </li>
              }
            </ul>
            </ng-template>
          } @else {
            <div class="fm-empty">
              <ion-icon name="list-outline" aria-hidden="true" />
              <h3>{{ t('noTasks') }}</h3>
            </div>
          }
        }

        @case ('shop') {
          <header class="head">
            <h2>{{ t('shop') }}</h2>
            <span class="chip pts">
              <ion-icon name="star-outline" aria-hidden="true" />
              {{ points(dash.available ?? dash.balance) }} {{ t('points') }}
            </span>
          </header>
          @if (rewards().length) {
            <ul class="list fm-card">
              @for (reward of rewards(); track reward.id) {
                <li class="row static">
                  <span class="icon" style="--tint: var(--ion-color-primary)">
                    <ion-icon [name]="rewardIcon(reward.kind)" aria-hidden="true" />
                  </span>
                  <span class="text">
                    <strong>{{ label(reward.name) }}</strong>
                    <small>
                      {{ points(reward.cost) }} {{ t('points') }}
                      @if (weeks(reward)) {
                        · {{ weeks(reward) }}
                      }
                    </small>
                    @if (reward.saving_goal) {
                      <span class="save" role="progressbar" [attr.aria-valuenow]="saved(reward)"
                        aria-valuemin="0" aria-valuemax="100" [attr.aria-label]="t('saving')">
                        <span [style.width.%]="saved(reward)"></span>
                      </span>
                      <small>{{ t('saving') }} · {{ saved(reward) }}%</small>
                    }
                  </span>
                  @if (requested(reward.id)) {
                    <em>
                      <ion-icon name="hourglass-outline" aria-hidden="true" />
                      {{ t('requested') }}
                    </em>
                  } @else if (shortBy(reward) > 0) {
                    <span class="to-go">{{ points(shortBy(reward)) }} {{ t('toGo') }}</span>
                  } @else {
                    <button type="button" class="redeem" [disabled]="busy()" (click)="redeem(reward)">
                      {{ t('redeem') }}
                    </button>
                  }
                </li>
              }
            </ul>
          } @else {
            <div class="fm-empty">
              <ion-icon name="gift-outline" aria-hidden="true" />
              <h3>{{ t('noRewards') }}</h3>
            </div>
          }
        }
      }

      @if (opened(); as task) {
        <dialog fmTopLayer class="overlay" (click)="close()" (cancel)="$event.preventDefault(); close()">
          <section class="sheet" role="dialog" aria-modal="true" [attr.aria-label]="task.name"
            (click)="$event.stopPropagation()">
            <span class="icon big" [style.--tint]="look(task).color">
              <ion-icon [name]="task.icon || look(task).icon" aria-hidden="true" />
            </span>
            <h2>{{ label(task.name, task.child_label) }}</h2>
            <p class="definition">{{ task.definition || task.description }}</p>
            @if (task.no_cost_alternative) {
              <p class="muted">{{ t('or') }}: {{ task.no_cost_alternative }}</p>
            }
            @if (task.tick_status === 'approved' && task.approved_by === 'witness') {
              <em class="ok">{{ task.witness_label }} {{ t('tickedThis') }}</em>
            }
            @if (task.note && task.tick_status && task.note !== task.name) {
              <p class="muted">“{{ task.note }}”</p>
            }
            @if (isNo(task.tick_status)) {
              <p class="reason">{{ noLine(task.review_reason) }}</p>
            }
            @if (task.evidence === 'parent_witnessed') {
              <p class="muted">{{ t('grownUp') }}</p>
            } @else if (task.evidence === 'witness') {
              @if (task.tick_status !== 'approved') {
                <p class="muted">{{ task.excused ? t('excused') : t('witnessTicks') }}</p>
              }
            } @else if (canTick(task)) {
              <button type="button" class="go" [disabled]="busy()" (click)="askComment(task)">
                <ion-icon name="checkmark-circle" aria-hidden="true" />
                {{ t('done') }} · +{{ points(task.points) }}
              </button>
            } @else {
              <button type="button" class="go" disabled>
                {{ task.cooldown_until && !task.done ? t('later') : statusLabel(task.tick_status) }}
              </button>
            }
            <button type="button" class="plain" (click)="close()">{{ t('close') }}</button>
          </section>
        </dialog>
      }

      @if (commenting(); as task) {
        <dialog fmTopLayer class="overlay" (click)="close()" (cancel)="$event.preventDefault(); close()">
          <section class="sheet" role="dialog" aria-modal="true" [attr.aria-label]="t('comment')"
            (click)="$event.stopPropagation()">
            <h2>{{ t('comment') }}</h2>
            <p class="muted">
              {{ label(task.name, task.child_label) }} · +{{ points(task.points) }} {{ t('points') }}
              @if (task.evidence !== 'note') {
                · {{ t('optional') }}
              }
            </p>
            <textarea
              class="note-input"
              rows="3"
              [(ngModel)]="note"
              maxlength="140"
              [placeholder]="t('commentHint')"
              [attr.aria-label]="t('comment')"
            ></textarea>
            <small class="muted count">{{ note.length }}/140</small>
            <button
              type="button"
              class="go"
              [disabled]="busy() || (task.evidence === 'note' && !note.trim())"
              (click)="tick(task)"
            >
              <ion-icon name="checkmark-circle" aria-hidden="true" />
              {{ t('done') }} · +{{ points(task.points) }}
            </button>
            <button type="button" class="plain" (click)="close()">{{ t('close') }}</button>
          </section>
        </dialog>
      }

      @if (celebration(); as moment) {
        <dialog fmTopLayer class="overlay" (cancel)="$event.preventDefault(); dismissCelebration()">
          <section class="sheet party" role="dialog" aria-modal="true" [attr.aria-label]="t('yay')">
            <ion-icon class="party-icon" name="trophy-outline" aria-hidden="true" />
            <h2>{{ moment.level_up ? t('levelUp') : t('yay') }}</h2>
            <strong class="party-points">+{{ points(moment.awarded) }} {{ t('points') }}</strong>
            @if (moment.level_up) {
              <p>{{ moment.level.label }}</p>
            } @else if ((moment.measures?.length ?? 0) > 1) {
              <p>{{ labels(moment.measures!) }}</p>
            } @else if (moment.measure) {
              <p>{{ label(moment.measure) }}</p>
            }
            @if (moment.witness_label) {
              <em class="ok">{{ moment.witness_label }} {{ t('tickedThis') }}</em>
            }
            @for (badge of moment.badges; track badge.key) {
              <em class="ok"><ion-icon [name]="badge.icon || 'medal-outline'" />{{ badge.name }}</em>
            }
            <button type="button" class="go" (click)="dismissCelebration()">{{ t('thanks') }}</button>
          </section>
        </dialog>
      }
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
        min-height: 40vh;
      }
      .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin: 18px 16px 0;
      }
      .head h2,
      .sheet h2 {
        margin: 0;
        font-size: 1.35rem;
        font-weight: 800;
        letter-spacing: -0.02em;
        color: var(--fm-ink);
      }
      .chip {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 5px 12px;
        border-radius: 999px;
        background: var(--fm-chip-bg);
        color: var(--fm-ink);
        font-size: 0.8rem;
        font-weight: 600;
        white-space: nowrap;
      }
      .chip.pts {
        background: var(--fm-chip-selected);
        font-weight: 800;
        font-variant-numeric: tabular-nums;
      }
      .chip.pts ion-icon {
        color: var(--fm-accent);
      }
      .list {
        list-style: none;
        padding: 4px 0;
      }
      .list li + li {
        border-top: 1px solid var(--fm-line);
      }
      .tasks {
        list-style: none;
        margin: 12px 16px 0;
        padding: 0;
        display: grid;
        gap: 10px;
      }
      .task {
        border-radius: var(--fm-radius);
        background: var(--fm-surface);
        box-shadow: var(--fm-shadow);
        border-left: 5px solid transparent;
        overflow: hidden;
      }
      .task.pending {
        border-left-color: var(--ion-color-warning);
      }
      .task.counted {
        border-left-color: var(--ion-color-success);
      }
      .task.rejected {
        border-left-color: var(--ion-color-medium);
      }
      .tasks.pictures {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .pictures .row {
        flex-direction: column;
        text-align: center;
        padding: 16px 10px;
      }
      .pictures .icon {
        width: 72px;
        height: 72px;
        font-size: 2.4rem;
        border-radius: 20px;
      }
      .pictures .text {
        justify-items: center;
      }
      .pictures .tick {
        display: none;
      }
      .row {
        display: flex;
        align-items: center;
        gap: 12px;
        width: 100%;
        min-height: 72px;
        padding: 12px 16px;
        border: 0;
        background: none;
        font: inherit;
        text-align: left;
        color: var(--fm-ink);
      }
      button.row {
        cursor: pointer;
      }
      .icon {
        flex: 0 0 auto;
        display: grid;
        place-items: center;
        width: 48px;
        height: 48px;
        border-radius: 14px;
        font-size: 1.5rem;
        color: var(--tint);
        background: color-mix(in srgb, var(--tint) 15%, transparent);
      }
      .icon.big {
        width: 72px;
        height: 72px;
        font-size: 2.4rem;
        border-radius: 20px;
      }
      .text {
        flex: 1 1 auto;
        min-width: 0;
        display: grid;
        gap: 2px;
      }
      .text strong {
        font-size: 1.02rem;
        overflow-wrap: anywhere;
      }
      .text small {
        color: var(--ion-color-medium);
        font-size: 0.82rem;
        font-weight: 600;
      }
      .reason,
      .text small.reason {
        color: var(--ion-color-medium-shade);
        font-style: italic;
      }
      em {
        justify-self: start;
        flex: 0 0 auto;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        margin-top: 2px;
        padding: 3px 9px;
        border-radius: 999px;
        font-style: normal;
        font-size: 0.76rem;
        font-weight: 700;
        color: #92400e;
        background: #fef3c7;
      }
      em.ok {
        color: #166534;
        background: #dcfce7;
      }
      em.no {
        color: #4b5563;
        background: #e5e7eb;
      }
      em.watch {
        color: var(--fm-accent);
        background: var(--fm-chip-selected);
      }
      .tick {
        flex: 0 0 auto;
        font-size: 2rem;
        color: var(--ion-color-medium-tint);
      }
      .pending .tick {
        color: var(--ion-color-warning);
      }
      .counted .tick {
        color: var(--ion-color-success);
      }
      .rejected .tick {
        color: var(--ion-color-medium);
      }
      .to-go {
        flex: 0 0 auto;
        color: var(--ion-color-medium);
        font-size: 0.8rem;
        font-weight: 600;
        white-space: nowrap;
      }
      .save {
        display: block;
        height: 8px;
        margin-top: 4px;
        border-radius: 999px;
        background: var(--fm-chip-bg);
        overflow: hidden;
      }
      .save span {
        display: block;
        height: 100%;
        background: var(--ion-color-primary);
      }
      .redeem {
        flex: 0 0 auto;
        min-height: 64px;
        min-width: 64px;
        padding: 0 16px;
        border-radius: 18px;
        border: 1.5px solid var(--ion-color-primary);
        background: none;
        color: var(--fm-accent);
        font: inherit;
        font-size: 0.92rem;
        font-weight: 700;
        cursor: pointer;
      }
      .redeem:disabled,
      .go:disabled {
        opacity: 0.5;
      }
      .school-report {
        margin: 12px 16px;
      }
      .block h3 {
        margin: 0 0 8px;
        font-size: 0.72rem;
        font-weight: 800;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: var(--fm-accent);
      }
      .log {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 8px 0;
      }
      .log + .log {
        border-top: 1px solid var(--fm-line);
      }
      .muted {
        margin: 0;
        color: var(--ion-color-medium);
        font-size: 0.9rem;
      }
      .lang {
        display: flex;
        align-items: center;
        gap: 10px;
        margin: 12px 16px 0;
        min-height: 64px;
        font-weight: 700;
        color: var(--fm-ink);
      }
      .lang select {
        flex: 1;
        min-height: 64px;
        padding: 0 12px;
        border-radius: 14px;
        border: 1px solid var(--fm-line);
        background: var(--fm-surface);
        color: var(--fm-ink);
        font: inherit;
      }
      .overlay {
        position: fixed;
        inset: 0;
        z-index: 1000;
        display: grid;
        place-items: center;
        width: 100%;
        height: 100%;
        max-width: none;
        max-height: none;
        margin: 0;
        border: 0;
        padding: 16px;
        box-sizing: border-box;
        background: rgb(15 23 42 / 45%);
      }
      .overlay::backdrop {
        background: transparent;
      }
      .sheet {
        width: min(100%, 420px);
        max-height: 90vh;
        overflow: auto;
        display: grid;
        justify-items: center;
        gap: 12px;
        padding: 22px 20px;
        border-radius: 24px;
        background: var(--fm-surface);
        text-align: center;
        color: var(--fm-ink);
      }
      .sheet p {
        margin: 0;
      }
      .definition {
        font-size: 1.05rem;
        line-height: 1.45;
      }
      .count {
        justify-self: end;
        font-size: 0.75rem;
      }
      .note-input {
        width: 100%;
        box-sizing: border-box;
        min-height: 96px;
        resize: none;
        padding: 12px 14px;
        border-radius: 14px;
        border: 1px solid var(--fm-line);
        background: var(--fm-chip-bg);
        color: var(--fm-ink);
        font: inherit;
      }
      .go,
      .plain {
        width: 100%;
        min-height: 64px;
        border: 0;
        border-radius: 18px;
        font: inherit;
        font-weight: 800;
        font-size: 1.05rem;
        cursor: pointer;
      }
      .go {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        background: var(--fm-gradient);
        color: var(--fm-on-fill, #fff);
      }
      .plain {
        background: var(--fm-chip-bg);
        color: var(--fm-ink);
      }
      .party-icon {
        font-size: 4rem;
        color: var(--ion-color-warning);
        animation: pop 0.6s ease-out;
      }
      .party-points {
        font-size: 2.2rem;
        font-weight: 900;
        color: var(--fm-accent);
      }
      @keyframes pop {
        from {
          transform: scale(0.4);
          opacity: 0;
        }
      }
    `,
  ],
})
export class KidsChildViewComponent {
  private readonly api = inject(ApiService);
  private readonly toasts = inject(ToastController);
  private readonly school = inject(SchoolApiService);

  readonly competitionId = input.required<string>();
  readonly childId = input.required<string>();
  /** Set when a child unlocked with their PIN; a guardian looking in passes none. */
  readonly childToken = input<string | null>(null);
  readonly tab = input<KidsChildTab>('dashboard');
  readonly idle = output<void>();
  readonly languageChange = output<KidsLanguage>();
  readonly expired = output<void>();

  readonly dashboard = signal<KidsDashboard | null>(null);
  readonly tasks = signal<KidsTask[]>([]);
  readonly rewards = signal<KidsReward[]>([]);
  readonly history = signal<KidsTick[]>([]);
  readonly busy = signal(false);
  /** Set when nothing could be loaded at all, so the screen is not left on a spinner. */
  readonly failed = signal<string | null>(null);
  readonly opened = signal<KidsTask | null>(null);
  readonly commenting = signal<KidsTask | null>(null);
  readonly celebration = signal<KidsCelebrate | null>(null);
  readonly language = signal<KidsLanguage>('en');
  readonly queued = signal<Set<string>>(new Set());
  readonly languages = KIDS_LANGUAGES;
  readonly today = new Date();
  note = '';

  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly pendingRewards = computed(
    () => new Set(this.dashboard()?.pending_reward_ids ?? []),
  );
  readonly schoolReport = signal<SchoolReport | null>(null);
  readonly homeTasks = computed(() => this.tasks().filter((task) => task.track !== 'school'));
  readonly schoolTasks = computed(() => this.tasks().filter((task) => task.track === 'school'));
  readonly preReader = computed(() => {
    const age = this.dashboard()?.age;
    return age != null && age <= 6;
  });

  constructor() {
    registerKidsIcons();
    // Reload when the child changes, and refresh on every tab switch so points a
    // parent has just approved show up without leaving the screen.
    effect(() => {
      this.childId();
      this.tab();
      untracked(() => {
        this.schoolReport.set(null);
        void this.load();
      });
    });
    this.wake();
    const poll = setInterval(() => {
      if (!this.busy() && !this.opened() && !this.commenting() && document.visibilityState === 'visible') void this.load();
    }, 30000);
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.idleTimer);
      clearInterval(poll);
    });
  }

  wake(): void {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.idle.emit(), IDLE_MS);
  }

  t(key: KidsString): string {
    return kidsText(this.language(), key);
  }

  label(name: string, short?: string | null): string {
    const known = short || this.tasks().find((task) => task.name === name)?.child_label;
    return kidsChildLabel(name, known);
  }

  look(task: KidsTask) {
    return kidsCategoryLook(task.track === 'school' && task.school_spoke ? task.school_spoke : task.measure_category);
  }

  rewardIcon(kind: string): string {
    return kidsRewardIcon(kind);
  }

  points(value: string | number): string {
    return kidsPoints(value);
  }

  isNo(status: string | null | undefined): boolean {
    return status === 'rejected' || status === 'retracted';
  }

  statusLabel(status: string | null | undefined): string {
    if (status === 'approved') return this.t('counted');
    if (this.isNo(status)) return this.t('notThisTime');
    if (status === 'pending') return this.t('pending');
    return this.t('counted');
  }

  statusIcon(status: string | null | undefined): string {
    if (status === 'pending') return 'hourglass-outline';
    if (this.isNo(status)) return 'close-circle-outline';
    return 'checkmark-circle';
  }

  noLine(reason: string | null | undefined): string {
    return reason ? `${this.t('notThisTime')} — ${this.t('because')} ${reason}` : this.t('notThisTime');
  }

  isQueued(task: KidsTask): boolean {
    return this.queued().has(task.category_id);
  }

  canTick(task: KidsTask): boolean {
    return (
      !task.done &&
      !task.cooldown_until &&
      task.evidence !== 'parent_witnessed' &&
      task.evidence !== 'witness' &&
      !this.isQueued(task)
    );
  }

  async openSchoolReport(): Promise<void> {
    const childId = this.childId();
    this.busy.set(true);
    try {
      // Always the shared copy: a parent looking in must not expose support flags here.
      const report = await this.school.report(this.competitionId(), childId, '', true, this.childToken());
      if (childId === this.childId()) this.schoolReport.set({ ...report, flags: undefined });
    } catch (err) {
      void this.notify(extractErrorMessage(err), 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  open(task: KidsTask): void {
    this.note = '';
    this.opened.set(task);
  }

  quickTick(task: KidsTask, event: Event): void {
    if (!this.canTick(task)) return;
    event.stopPropagation();
    this.askComment(task);
  }

  askComment(task: KidsTask): void {
    this.note = '';
    this.opened.set(null);
    this.commenting.set(task);
    setTimeout(() => document.querySelector<HTMLTextAreaElement>('fm-kids-child-view textarea.note-input')?.focus(), 50);
  }

  close(): void {
    this.opened.set(null);
    this.commenting.set(null);
  }

  requested(rewardId: string): boolean {
    return this.pendingRewards().has(rewardId);
  }

  /** Points still needed before this reward can be asked for. */
  shortBy(reward: KidsReward): number {
    const dash = this.dashboard();
    const available = Number(dash?.available ?? dash?.balance ?? 0);
    return Math.max(Number(reward.cost) - available, 0);
  }

  weeks(reward: KidsReward): string {
    return this.language() === 'en' ? kidsWeeksLine(reward.cost, this.dashboard()?.expected_income) : '';
  }

  saved(reward: KidsReward): number {
    const cost = Number(reward.cost) || 1;
    return Math.min(100, Math.round((Number(this.dashboard()?.balance ?? 0) / cost) * 100));
  }

  async load(): Promise<void> {
    const competitionId = this.competitionId();
    const childId = this.childId();
    const token = this.childToken();
    await this.flushQueue(false);
    try {
      const [dashboard, today, rewards, history] = await Promise.all([
        firstValueFrom(this.api.kidsDashboard(competitionId, childId, token)),
        firstValueFrom(
          this.api.kidsToday(competitionId, {
            childId: token ? undefined : childId,
            childToken: token ?? undefined,
          }),
        ),
        firstValueFrom(this.api.kidsRewards(competitionId, true, token)),
        firstValueFrom(
          this.api.kidsHistory(competitionId, childId, token).pipe(catchError(() => of([] as KidsTick[]))),
        ),
      ]);
      // A slow answer for a child the screen has already left must not overwrite it.
      if (childId !== this.childId()) return;
      this.failed.set(null);
      if (!this.dashboard()) {
        this.language.set(kidsLanguage(dashboard.language));
        this.languageChange.emit(this.language());
      }
      this.dashboard.set(dashboard);
      this.tasks.set(today.tasks);
      this.rewards.set(rewards);
      this.history.set(history.slice(0, 15));
      if (dashboard.celebrate && !this.celebration()) this.celebration.set(dashboard.celebrate);
    } catch (err) {
      if (token && err instanceof HttpErrorResponse && err.status === 401) {
        this.expired.emit();
      }
      const message = extractErrorMessage(err, 'Could not load this child.');
      // With something already on screen a toast is enough; otherwise say so in place.
      if (this.dashboard()) {
        if (!this.offline(err)) void this.notify(message, 'danger');
      } else this.failed.set(message);
    }
  }

  todayLabel(): string {
    return this.today.toLocaleDateString(`${this.language()}-ZA`, {
      weekday: 'long',
      day: 'numeric',
      month: 'short',
    });
  }

  labels(names: string[]): string {
    return names.map((name) => this.label(name)).join(' · ');
  }

  async tick(task: KidsTask): Promise<void> {
    if (!this.canTick(task) || this.busy()) return;
    const token = this.childToken();
    const ref = kidsRef();
    const note = this.note.trim();
    this.busy.set(true);
    try {
      await firstValueFrom(
        this.api.kidsTick(this.competitionId(), {
          category_id: task.category_id,
          note,
          client_ref: ref,
          child_token: token ?? undefined,
          child_id: token ? undefined : this.childId(),
        }),
      );
      this.close();
      void this.notify(this.t('sent'));
      await this.load();
    } catch (err) {
      if (this.offline(err)) {
        queueTick({
          boardId: this.competitionId(),
          childId: this.childId(),
          category_id: task.category_id,
          note,
          client_ref: ref,
          token,
        });
        this.syncQueued();
        this.close();
        void this.notify(this.t('queued'));
      } else {
        this.close();
        void this.notify(extractErrorMessage(err, 'Could not tick that task.'), 'danger');
        void this.load();
      }
    } finally {
      this.busy.set(false);
    }
  }

  async flushQueue(reload = true): Promise<void> {
    const boardId = this.competitionId();
    const childId = this.childId();
    const rows = queuedTicks(boardId, childId);
    let sent = false;
    for (const row of rows) {
      const token = this.childToken() ?? row.token;
      try {
        await firstValueFrom(
          this.api.kidsTick(boardId, {
            category_id: row.category_id,
            note: row.note,
            client_ref: row.client_ref,
            child_token: token ?? undefined,
            child_id: token ? undefined : childId,
          }),
        );
        dropQueuedTick(row.client_ref);
        sent = true;
      } catch (err) {
        if (this.offline(err)) break;
        if (err instanceof HttpErrorResponse && err.status === 401) break;
        dropQueuedTick(row.client_ref);
      }
    }
    this.syncQueued();
    if (sent && reload) await this.load();
  }

  async redeem(reward: KidsReward): Promise<void> {
    if (this.busy()) return;
    const token = this.childToken();
    this.busy.set(true);
    try {
      await firstValueFrom(
        this.api.kidsRedeem(this.competitionId(), {
          reward_id: reward.id,
          child_token: token ?? undefined,
          child_id: token ? undefined : this.childId(),
        }),
      );
      void this.notify(`${this.label(reward.name)} · ${this.t('pending')}`);
      await this.load();
    } catch (err) {
      void this.notify(extractErrorMessage(err, 'Could not request that reward.'), 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  async dismissCelebration(): Promise<void> {
    this.celebration.set(null);
    try {
      await firstValueFrom(
        this.api.kidsSession(
          this.competitionId(),
          this.childId(),
          { celebration_seen: true },
          this.childToken(),
        ),
      );
    } catch {
      // Shown again next time if this did not reach the server.
    }
  }

  async setLanguage(value: string): Promise<void> {
    const language = kidsLanguage(value);
    this.language.set(language);
    this.languageChange.emit(language);
    try {
      await firstValueFrom(
        this.api.kidsSession(this.competitionId(), this.childId(), { language }, this.childToken()),
      );
    } catch {
      // The choice still applies for this visit.
    }
  }

  private syncQueued(): void {
    this.queued.set(
      new Set(queuedTicks(this.competitionId(), this.childId()).map((row) => row.category_id)),
    );
  }

  private offline(err: unknown): boolean {
    return (err instanceof HttpErrorResponse && err.status === 0) || isServerRestarting(err);
  }

  private async notify(message: string, color: 'success' | 'danger' = 'success'): Promise<void> {
    const toast = await this.toasts.create({ message, duration: 2600, color });
    await toast.present();
  }
}
