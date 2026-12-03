import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { IonIcon, IonSpinner, ToastController } from '@ionic/angular/standalone';
import { firstValueFrom } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { extractErrorMessage } from '../../core/error-message';
import type { KidsDashboard, KidsReward, KidsTask } from '../../core/kids.models';
import {
  kidsCategoryLook,
  kidsPoints,
  kidsRewardIcon,
  registerKidsIcons,
} from '../../core/kids-ui';
import { KidsChildCardComponent } from './kids-child-card.component';

export type KidsChildTab = 'dashboard' | 'tasks' | 'shop';

/**
 * What a child sees after a parent unlocks child mode: their own dashboard, today's
 * tasks to tick, and the rewards shop. Nothing here shows another child.
 */
@Component({
  selector: 'fm-kids-child-view',
  standalone: true,
  imports: [DatePipe, IonIcon, IonSpinner, KidsChildCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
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
          <fm-kids-child-card [child]="dash" [own]="true" />
        }

        @case ('tasks') {
          <header class="head">
            <h2>Today's tasks</h2>
            <span class="chip">{{ today | date: 'EEEE, d MMM' }}</span>
          </header>
          @if (tasks().length) {
            <ul class="list fm-card">
              @for (task of tasks(); track task.category_id) {
                <li>
                  <button
                    type="button"
                    class="row"
                    [class.done]="task.done"
                    [disabled]="task.done || busy()"
                    (click)="tick(task)"
                  >
                    <span class="icon" [style.--tint]="look(task).color">
                      <ion-icon [name]="look(task).icon" aria-hidden="true" />
                    </span>
                    <span class="text">
                      <strong>{{ task.name }}</strong>
                      <small>+{{ points(task.points) }} pts</small>
                      @if (task.done) {
                        <em [class.ok]="task.tick_status === 'approved'">
                          <ion-icon
                            [name]="task.tick_status === 'approved' ? 'checkmark-circle' : 'hourglass-outline'"
                            aria-hidden="true"
                          />
                          {{ task.tick_status === 'approved' ? 'Approved' : 'Waiting for approval' }}
                        </em>
                      }
                    </span>
                    <ion-icon
                      class="tick"
                      [name]="task.done ? 'checkmark-circle' : 'ellipse-outline'"
                      [attr.aria-label]="task.done ? 'Ticked' : 'Tap when done'"
                    />
                  </button>
                </li>
              }
            </ul>
            <p class="note fm-card">
              <ion-icon name="shield-checkmark-outline" aria-hidden="true" />
              <span>
                <strong>Tick a task when it is done.</strong>
                A parent approves it, then the points land on your dashboard.
              </span>
            </p>
          } @else {
            <div class="fm-empty">
              <ion-icon name="list-outline" aria-hidden="true" />
              <h3>No tasks yet</h3>
              <p>A parent can add measures on the family board.</p>
            </div>
          }
        }

        @case ('shop') {
          <header class="head">
            <h2>Rewards shop</h2>
            <span class="chip pts">
              <ion-icon name="star-outline" aria-hidden="true" />
              {{ points(dash.balance) }} pts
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
                    <strong>{{ reward.name }}</strong>
                    <small>{{ points(reward.cost) }} pts</small>
                  </span>
                  @if (requested(reward.id)) {
                    <em>
                      <ion-icon name="hourglass-outline" aria-hidden="true" />
                      Requested
                    </em>
                  } @else if (shortBy(reward) > 0) {
                    <span class="to-go">{{ points(shortBy(reward)) }} pts to go</span>
                  } @else {
                    <button type="button" class="redeem" [disabled]="busy()" (click)="redeem(reward)">
                      Redeem
                    </button>
                  }
                </li>
              }
            </ul>
            <p class="note fm-card">
              <ion-icon name="trophy-outline" aria-hidden="true" />
              <span>
                <strong>You have {{ points(dash.balance) }} points.</strong>
                Keep earning to unlock more rewards.
              </span>
            </p>
          } @else {
            <div class="fm-empty">
              <ion-icon name="gift-outline" aria-hidden="true" />
              <h3>No rewards yet</h3>
              <p>A parent can add rewards on the family board.</p>
            </div>
          }
        }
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

      .head h2 {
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

      .row {
        display: flex;
        align-items: center;
        gap: 12px;
        width: 100%;
        padding: 12px 16px;
        border: 0;
        background: none;
        font: inherit;
        text-align: left;
        color: var(--fm-ink);
      }

      button.row:not(:disabled) {
        cursor: pointer;
      }

      button.row:disabled {
        opacity: 1;
      }

      .icon {
        flex: 0 0 auto;
        display: grid;
        place-items: center;
        width: 42px;
        height: 42px;
        border-radius: 12px;
        font-size: 1.3rem;
        color: var(--tint);
        background: color-mix(in srgb, var(--tint) 15%, transparent);
      }

      .text {
        flex: 1 1 auto;
        min-width: 0;
        display: grid;
        gap: 2px;
      }

      .text strong {
        font-size: 0.98rem;
        overflow-wrap: anywhere;
      }

      .text small {
        color: var(--ion-color-medium);
        font-size: 0.82rem;
        font-weight: 600;
      }

      em {
        justify-self: start;
        flex: 0 0 auto;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        margin-top: 2px;
        padding: 2px 8px;
        border-radius: 999px;
        font-style: normal;
        font-size: 0.72rem;
        font-weight: 700;
        color: var(--ion-color-warning-shade);
        background: color-mix(in srgb, var(--ion-color-warning) 16%, transparent);
      }

      em.ok {
        color: var(--ion-color-success-shade);
        background: color-mix(in srgb, var(--ion-color-success) 14%, transparent);
      }

      .tick {
        flex: 0 0 auto;
        font-size: 1.9rem;
        color: var(--ion-color-medium-tint);
      }

      .done .tick {
        color: var(--ion-color-success);
      }

      .to-go {
        flex: 0 0 auto;
        color: var(--ion-color-medium);
        font-size: 0.78rem;
        font-weight: 600;
        white-space: nowrap;
      }

      .redeem {
        flex: 0 0 auto;
        padding: 7px 16px;
        border-radius: 999px;
        border: 1.5px solid var(--ion-color-primary);
        background: none;
        color: var(--fm-accent);
        font: inherit;
        font-size: 0.86rem;
        font-weight: 700;
        cursor: pointer;
      }

      .redeem:disabled {
        opacity: 0.5;
      }

      .note {
        display: flex;
        align-items: flex-start;
        gap: 10px;
        background: var(--fm-chip-selected);
        box-shadow: none;
        color: var(--fm-ink);
        font-size: 0.86rem;
        line-height: 1.4;
      }

      .note ion-icon {
        flex: 0 0 auto;
        font-size: 1.5rem;
        color: var(--fm-accent);
      }

      .note strong {
        display: block;
      }
    `,
  ],
})
export class KidsChildViewComponent {
  private readonly api = inject(ApiService);
  private readonly toasts = inject(ToastController);

  readonly competitionId = input.required<string>();
  readonly childId = input.required<string>();
  /** Set when a child unlocked with their PIN; a guardian looking in passes none. */
  readonly childToken = input<string | null>(null);
  readonly tab = input<KidsChildTab>('dashboard');

  readonly dashboard = signal<KidsDashboard | null>(null);
  readonly tasks = signal<KidsTask[]>([]);
  readonly rewards = signal<KidsReward[]>([]);
  readonly busy = signal(false);
  /** Set when nothing could be loaded at all, so the screen is not left on a spinner. */
  readonly failed = signal<string | null>(null);
  readonly today = new Date();

  private readonly pendingRewards = computed(
    () => new Set(this.dashboard()?.pending_reward_ids ?? []),
  );

  constructor() {
    registerKidsIcons();
    // Reload when the child changes, and refresh on every tab switch so points a
    // parent has just approved show up without leaving the screen.
    effect(() => {
      this.childId();
      this.tab();
      untracked(() => void this.load());
    });
  }

  look(task: KidsTask) {
    return kidsCategoryLook(task.measure_category);
  }

  rewardIcon(kind: string): string {
    return kidsRewardIcon(kind);
  }

  points(value: string | number): string {
    return kidsPoints(value);
  }

  requested(rewardId: string): boolean {
    return this.pendingRewards().has(rewardId);
  }

  /** Points still needed before this reward can be asked for. */
  shortBy(reward: KidsReward): number {
    return Math.max(Number(reward.cost) - Number(this.dashboard()?.balance ?? 0), 0);
  }

  async load(): Promise<void> {
    const competitionId = this.competitionId();
    const childId = this.childId();
    const token = this.childToken();
    try {
      const [dashboard, today, rewards] = await Promise.all([
        firstValueFrom(this.api.kidsDashboard(competitionId, childId)),
        firstValueFrom(
          this.api.kidsToday(competitionId, {
            childId: token ? undefined : childId,
            childToken: token ?? undefined,
          }),
        ),
        firstValueFrom(this.api.kidsRewards(competitionId)),
      ]);
      // A slow answer for a child the screen has already left must not overwrite it.
      if (childId !== this.childId()) return;
      this.failed.set(null);
      this.dashboard.set(dashboard);
      this.tasks.set(today.tasks);
      this.rewards.set(rewards);
    } catch (err) {
      const message = extractErrorMessage(err, 'Could not load this child.');
      // With something already on screen a toast is enough; otherwise say so in place.
      if (this.dashboard()) void this.notify(message, 'danger');
      else this.failed.set(message);
    }
  }

  async tick(task: KidsTask): Promise<void> {
    if (task.done || this.busy()) return;
    const token = this.childToken();
    this.busy.set(true);
    try {
      await firstValueFrom(
        this.api.kidsTick(this.competitionId(), {
          category_id: task.category_id,
          child_token: token ?? undefined,
          child_id: token ? undefined : this.childId(),
        }),
      );
      void this.notify('Nice work! Sent to a parent for approval.');
      await this.load();
    } catch (err) {
      void this.notify(extractErrorMessage(err, 'Could not tick that task.'), 'danger');
    } finally {
      this.busy.set(false);
    }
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
      void this.notify(`${reward.name} requested. Waiting for a parent.`);
      await this.load();
    } catch (err) {
      void this.notify(extractErrorMessage(err, 'Could not request that reward.'), 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  private async notify(message: string, color: 'success' | 'danger' = 'success'): Promise<void> {
    const toast = await this.toasts.create({ message, duration: 2600, color });
    await toast.present();
  }
}
