import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import {
  AlertController,
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonItem,
  IonLabel,
  IonList,
  IonSegment,
  IonSegmentButton,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTitle,
  IonToolbar,
  ToastController,
} from '@ionic/angular/standalone';
import { catchError, firstValueFrom, of } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { extractErrorMessage } from '../../core/error-message';
import type {
  KidsCelebrate,
  KidsDashboard,
  KidsExamBand,
  KidsFamily,
  KidsMeasure,
  KidsRedemption,
  KidsReward,
  KidsTick,
  KidsWeeklyReport,
} from '../../core/kids.models';
import {
  kidsCategoryLook,
  kidsInitials,
  kidsPoints,
  kidsRewardIcon,
  registerKidsIcons,
  type KidsCategoryLook,
} from '../../core/kids-ui';
import {
  competitionMeasureGroups,
  KIDS_MEASURE_GROUPS,
  NEW_MEASURE_GROUP_VALUE,
  slugifyMeasureGroup,
  usesMeasureGroups,
  type MeasureGroupOption,
  type ProfileSummary,
} from '../../core/models';
import { BackHrefPipe } from '../../shared/back-href.pipe';
import {
  CelebrateOverlayComponent,
  buildCelebrateMoment,
  type CelebrateMoment,
} from '../../shared/celebrate-overlay.component';
import { KidsChildCardComponent } from './kids-child-card.component';
import { KidsChildViewComponent, type KidsChildTab } from './kids-child-view.component';
import { KidsGrowthWheelComponent } from './kids-growth-wheel.component';

type KidsTab = 'family' | 'approvals' | 'measures' | 'rewards' | 'report';

const FREQUENCY_LABELS: Record<string, string> = {
  each: 'Each time',
  daily: 'Daily',
  weekly: 'Weekly',
  once: 'Once',
};

interface MeasureGroup {
  key: string;
  look: KidsCategoryLook;
  measures: KidsMeasure[];
}

/** Which child's own screens are open. A PIN unlock carries a token; a parent looking in has none. */
interface ChildMode {
  id: string;
  name: string;
  token: string | null;
}

@Component({
  selector: 'fm-kids-shell',
  standalone: true,
  imports: [
    BackHrefPipe,
    CelebrateOverlayComponent,
    DatePipe,
    FormsModule,
    IonBackButton,
    IonButton,
    IonButtons,
    IonContent,
    IonHeader,
    IonIcon,
    IonInput,
    IonItem,
    IonLabel,
    IonList,
    IonSegment,
    IonSegmentButton,
    IonSelect,
    IonSelectOption,
    IonSpinner,
    IonTitle,
    IonToolbar,
    KidsChildCardComponent,
    KidsChildViewComponent,
    KidsGrowthWheelComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './kids-shell.page.scss',
  template: `
    <ion-header>
      <ion-toolbar>
        @if (childMode(); as mode) {
          <ion-title>{{ mode.name }}</ion-title>
          <ion-buttons slot="end">
            <ion-button (click)="exitChildMode()">
              <ion-icon slot="start" name="exit-outline" aria-hidden="true" />
              Exit
            </ion-button>
          </ion-buttons>
        } @else {
          <ion-buttons slot="start">
            <ion-back-button [defaultHref]="backHref() | backHref" />
          </ion-buttons>
          <ion-title>{{ family()?.name || 'Family board' }}</ion-title>
        }
      </ion-toolbar>

      @if (family()) {
        <ion-toolbar>
          @if (childMode()) {
            <ion-segment [value]="childTab()">
              <ion-segment-button value="dashboard" layout="icon-start" (click)="childTab.set('dashboard')">
                <ion-icon name="home-outline" aria-hidden="true" />
                <ion-label>Dashboard</ion-label>
              </ion-segment-button>
              <ion-segment-button value="tasks" layout="icon-start" (click)="childTab.set('tasks')">
                <ion-icon name="list-outline" aria-hidden="true" />
                <ion-label>Tasks</ion-label>
              </ion-segment-button>
              <ion-segment-button value="shop" layout="icon-start" (click)="childTab.set('shop')">
                <ion-icon name="bag-handle-outline" aria-hidden="true" />
                <ion-label>Shop</ion-label>
              </ion-segment-button>
            </ion-segment>
          } @else {
            <ion-segment [value]="activeTab()" [scrollable]="true">
              <ion-segment-button value="family" (click)="selectTab('family')">
                <ion-label>Family</ion-label>
              </ion-segment-button>
              @if (guardian()) {
                <ion-segment-button value="approvals" (click)="selectTab('approvals')">
                  <ion-label>
                    Approvals
                    @if (pendingCount() > 0) {
                      <span class="count">{{ pendingCount() }}</span>
                    }
                  </ion-label>
                </ion-segment-button>
              }
              <ion-segment-button value="measures" (click)="selectTab('measures')">
                <ion-label>Measures</ion-label>
              </ion-segment-button>
              <ion-segment-button value="rewards" (click)="selectTab('rewards')">
                <ion-label>Rewards</ion-label>
              </ion-segment-button>
              @if (guardian()) {
                <ion-segment-button value="report" (click)="selectTab('report')">
                  <ion-label>Weekly</ion-label>
                </ion-segment-button>
              }
            </ion-segment>
          }
        </ion-toolbar>
      }
    </ion-header>

    <ion-content fullscreen="true">
      <fm-celebrate-overlay [moment]="celebration()" />

      @if (loading()) {
        <div class="centered"><ion-spinner name="crescent" /></div>
      } @else if (error(); as message) {
        <div class="fm-empty">
          <ion-icon name="alert-circle-outline" aria-hidden="true" />
          <h3>Could not load the family board</h3>
          <p>{{ message }}</p>
          <ion-button fill="clear" (click)="reload()">Try again</ion-button>
        </div>
      } @else if (childMode(); as mode) {
        <fm-kids-child-view
          [competitionId]="competitionId()"
          [childId]="mode.id"
          [childToken]="mode.token"
          [tab]="childTab()"
        />
      } @else if (family(); as fam) {
        @switch (activeTab()) {
          @case ('family') {
            <p class="lead">
              <ion-icon name="leaf-outline" aria-hidden="true" />
              Every child grows at their own pace. Each wheel shows one child's own balance, not
              a ranking.
            </p>

            @if (guardian() && pendingCount() > 0) {
              <button type="button" class="fm-card report-link nudge" (click)="selectTab('approvals')">
                <ion-icon name="hourglass-outline" aria-hidden="true" />
                <span>
                  <strong>{{ pendingCount() }} waiting for you</strong>
                  <em>Approve ticked tasks and reward requests</em>
                </span>
                <ion-icon name="chevron-forward-outline" aria-hidden="true" />
              </button>
            }

            <div class="board">
              @for (child of fam.children; track child.child_id) {
                <article>
                  <fm-kids-child-card [child]="child" />
                  <div class="child-actions">
                    <ion-button (click)="openChild(child)" [disabled]="busy()">
                      <ion-icon slot="start" name="happy-outline" aria-hidden="true" />
                      Open {{ child.name }}'s view
                    </ion-button>
                    @if (guardian()) {
                      <ion-button fill="outline" (click)="promptPin(child)" [disabled]="busy()">
                        <ion-icon slot="start" name="lock-closed-outline" aria-hidden="true" />
                        {{ child.has_pin ? 'Change PIN' : 'Set PIN' }}
                      </ion-button>
                    }
                  </div>
                </article>
              } @empty {
                <div class="fm-empty">
                  <ion-icon name="happy-outline" aria-hidden="true" />
                  <h3>No children yet</h3>
                  <p>Add the first child below to start their growth wheel.</p>
                </div>
              }
            </div>

            @if (guardian()) {
              <h3 class="fm-section-title">Add from a profile</h3>
              <p class="hint">
                Only profiles under 21 are listed. Or create a new kid profile below.
              </p>
              <ion-list inset="true">
                <ion-item>
                  <ion-input
                    label="Find a profile"
                    labelPlacement="stacked"
                    [value]="profileQuery()"
                    (ionInput)="profileQuery.set(stringValue($event))"
                    placeholder="Name or email"
                  />
                </ion-item>
              </ion-list>
              <ion-list inset="true" class="profiles" lines="none">
                @for (profile of visibleProfiles(); track profile.id) {
                  <ion-item>
                    <ion-label>
                      <h2>{{ profile.display_name || profile.email }}</h2>
                      <p>{{ childProfileNote(profile) }}</p>
                    </ion-label>
                    <ion-button
                      slot="end"
                      size="small"
                      [disabled]="profileBlocked(profile.id) || busy()"
                      (click)="addChildFromProfile(profile)"
                    >
                      Add
                    </ion-button>
                  </ion-item>
                } @empty {
                  <ion-item>
                    <ion-label>
                      <p>No matching profiles. Create a new kid profile below.</p>
                    </ion-label>
                  </ion-item>
                }
              </ion-list>

              <h3 class="fm-section-title">Create a kid profile</h3>
              <p class="hint">
                Makes a Fair Measure profile for the child and adds them to this board.
              </p>
              <ion-list inset="true">
                <ion-item>
                  <ion-input
                    label="Name"
                    labelPlacement="stacked"
                    [(ngModel)]="newChildName"
                    name="child-name"
                    maxlength="80"
                  />
                </ion-item>
                <ion-item>
                  <ion-input
                    label="Age"
                    labelPlacement="stacked"
                    type="number"
                    inputmode="numeric"
                    min="1"
                    max="18"
                    [(ngModel)]="newChildAge"
                    name="child-age"
                  />
                </ion-item>
                <ion-item>
                  <ion-input
                    label="Grade"
                    labelPlacement="stacked"
                    type="number"
                    inputmode="numeric"
                    min="1"
                    max="12"
                    [(ngModel)]="newChildGrade"
                    name="child-grade"
                    placeholder="e.g. 4"
                  />
                </ion-item>
                <ion-item>
                  <ion-input
                    label="PIN (optional)"
                    labelPlacement="stacked"
                    type="password"
                    inputmode="numeric"
                    maxlength="12"
                    autocomplete="off"
                    [(ngModel)]="newChildPin"
                    name="child-pin"
                  />
                </ion-item>
                <ion-item>
                  <ion-input
                    label="Weekly goal (points)"
                    labelPlacement="stacked"
                    type="number"
                    inputmode="numeric"
                    min="0"
                    [(ngModel)]="newChildGoal"
                    name="child-goal"
                  />
                </ion-item>
              </ion-list>
              <ion-button
                expand="block"
                class="submit"
                [disabled]="busy() || !newChildName.trim()"
                (click)="addChild()"
              >
                Create profile &amp; add
              </ion-button>
            }
          }

          @case ('approvals') {
            <h3 class="fm-section-title">Tasks to approve</h3>
            @if (pendingTicks().length) {
              <ul class="rows fm-card">
                @for (tick of pendingTicks(); track tick.id) {
                  @let look = tickLook(tick);
                  <li>
                    <span class="icon" [style.--tint]="look.color">
                      <ion-icon [name]="look.icon" aria-hidden="true" />
                    </span>
                    <span class="text">
                      <strong>{{ tick.category_name }}</strong>
                      <small>{{ tick.child_name }} · +{{ points(tick.points) }} pts</small>
                      @if (tick.note && tick.note !== tick.category_name) {
                        <small>{{ tick.note }}</small>
                      }
                    </span>
                    <span class="acts">
                      <ion-button
                        size="small"
                        fill="outline"
                        color="medium"
                        [disabled]="busy()"
                        (click)="rejectTick(tick.id)"
                      >
                        Not yet
                      </ion-button>
                      <ion-button size="small" [disabled]="busy()" (click)="approveTick(tick.id)">
                        Approve
                      </ion-button>
                    </span>
                  </li>
                }
              </ul>
            } @else {
              <p class="quiet fm-card">No ticked tasks are waiting.</p>
            }

            <h3 class="fm-section-title">Reward requests</h3>
            @if (pendingRedemptions().length) {
              <ul class="rows fm-card">
                @for (item of pendingRedemptions(); track item.id) {
                  <li>
                    <span class="icon" style="--tint: var(--ion-color-primary)">
                      <ion-icon name="gift-outline" aria-hidden="true" />
                    </span>
                    <span class="text">
                      <strong>{{ item.reward_name }}</strong>
                      <small>{{ item.child_name }} · {{ points(item.cost) }} pts</small>
                    </span>
                    <span class="acts">
                      <ion-button
                        size="small"
                        fill="outline"
                        color="medium"
                        [disabled]="busy()"
                        (click)="denyRedemption(item.id)"
                      >
                        Not now
                      </ion-button>
                      <ion-button size="small" [disabled]="busy()" (click)="approveRedemption(item.id)">
                        Approve
                      </ion-button>
                    </span>
                  </li>
                }
              </ul>
            } @else {
              <p class="quiet fm-card">No reward requests are waiting.</p>
            }
          }

          @case ('measures') {
            @for (group of measureGroups(); track group.key) {
              @if (groupsEnabled() && group.look.label) {
                <h3 class="fm-section-title">{{ group.look.label }}</h3>
              }
              <ul class="rows fm-card">
                @for (measure of group.measures; track measure.meta_id) {
                  <li>
                    <span class="icon" [style.--tint]="group.look.color">
                      <ion-icon [name]="group.look.icon" aria-hidden="true" />
                    </span>
                    <span class="text">
                      <strong>{{ measure.name }}</strong>
                      <small>
                        {{ signed(measure.points) }} pts · {{ frequencyLabel(measure.frequency) }}
                      </small>
                    </span>
                    @if (guardian()) {
                      <span class="acts">
                        <ion-button
                          size="small"
                          fill="clear"
                          [disabled]="busy()"
                          (click)="copyMeasure(measure.meta_id)"
                        >
                          <ion-icon slot="icon-only" name="copy-outline" aria-label="Copy measure" />
                        </ion-button>
                        <ion-button
                          size="small"
                          fill="clear"
                          color="medium"
                          [disabled]="busy()"
                          (click)="archiveMeasure(measure.meta_id)"
                        >
                          <ion-icon
                            slot="icon-only"
                            name="archive-outline"
                            aria-label="Archive measure"
                          />
                        </ion-button>
                      </span>
                    }
                  </li>
                }
              </ul>
            } @empty {
              <div class="fm-empty">
                <ion-icon name="list-outline" aria-hidden="true" />
                <h3>No measures yet</h3>
                <p>Measures are the tasks children tick to earn points.</p>
              </div>
            }

            @if (guardian()) {
              <h3 class="fm-section-title">Add a measure</h3>
              <ion-list inset="true">
                <ion-item>
                  <ion-input
                    label="Name"
                    labelPlacement="stacked"
                    [(ngModel)]="newMeasureName"
                    name="measure-name"
                    maxlength="80"
                    placeholder="e.g. Feed the dog"
                  />
                </ion-item>
                <ion-item>
                  <ion-input
                    label="Points"
                    labelPlacement="stacked"
                    type="number"
                    inputmode="numeric"
                    [(ngModel)]="newMeasurePoints"
                    name="measure-points"
                  />
                </ion-item>
                @if (groupsEnabled()) {
                  <ion-item>
                    <ion-select
                      label="Group"
                      labelPlacement="stacked"
                      [value]="newMeasureCategory"
                      name="measure-group"
                      (ionChange)="onNewMeasureGroupChange(stringValue($event))"
                    >
                      @for (group of availableGroups(); track group.key) {
                        <ion-select-option [value]="group.key">{{ group.label }}</ion-select-option>
                      }
                      <ion-select-option [value]="newGroupValue">+ Add new group…</ion-select-option>
                    </ion-select>
                  </ion-item>
                }
                <ion-item>
                  <ion-select
                    label="How often"
                    labelPlacement="stacked"
                    [(ngModel)]="newMeasureFrequency"
                    name="measure-frequency"
                  >
                    <ion-select-option value="each">Each time</ion-select-option>
                    <ion-select-option value="daily">Daily</ion-select-option>
                    <ion-select-option value="weekly">Weekly</ion-select-option>
                    <ion-select-option value="once">Once</ion-select-option>
                  </ion-select>
                </ion-item>
              </ion-list>
              <ion-button
                expand="block"
                class="submit"
                [disabled]="busy() || !newMeasureName.trim()"
                (click)="addMeasure()"
              >
                Add measure
              </ion-button>

              <h3 class="fm-section-title">Score an exam</h3>
              <ion-list inset="true">
                <ion-item>
                  <ion-select
                    label="Child"
                    labelPlacement="stacked"
                    [(ngModel)]="examChildId"
                    name="exam-child"
                  >
                    @for (child of fam.children; track child.child_id) {
                      <ion-select-option [value]="child.child_id">{{ child.name }}</ion-select-option>
                    }
                  </ion-select>
                </ion-item>
                <ion-item>
                  <ion-input
                    label="Subject"
                    labelPlacement="stacked"
                    [(ngModel)]="examSubject"
                    name="exam-subject"
                    maxlength="60"
                    placeholder="e.g. Maths"
                  />
                </ion-item>
                <ion-item>
                  <ion-input
                    label="Mark (%)"
                    labelPlacement="stacked"
                    type="number"
                    inputmode="decimal"
                    min="0"
                    max="100"
                    [(ngModel)]="examPercent"
                    name="exam-percent"
                  />
                </ion-item>
              </ion-list>
              @if (examBands().length) {
                <ul class="bands">
                  @for (band of examBands(); track band.id) {
                    <li>{{ band.label }} · {{ points(band.points) }} pts</li>
                  }
                </ul>
              }
              <p class="footnote">
                A mark higher than the child's last one adds an improvement bonus, so effort
                counts whatever the starting point.
              </p>
              <ion-button
                expand="block"
                class="submit"
                [disabled]="busy() || !examChildId || examPercent === null || examPercent === ''"
                (click)="scoreExam()"
              >
                Award exam points
              </ion-button>
            }
          }

          @case ('rewards') {
            <h3 class="fm-section-title">Rewards shop</h3>
            @if (rewards().length) {
              <ul class="rows fm-card">
                @for (reward of rewards(); track reward.id) {
                  <li>
                    <span class="icon" style="--tint: var(--ion-color-primary)">
                      <ion-icon [name]="rewardIcon(reward.kind)" aria-hidden="true" />
                    </span>
                    <span class="text">
                      <strong>{{ reward.name }}</strong>
                      <small>{{ points(reward.cost) }} pts</small>
                    </span>
                  </li>
                }
              </ul>
              <p class="footnote">Children ask for a reward from the Shop in their own view.</p>
            } @else {
              <div class="fm-empty">
                <ion-icon name="gift-outline" aria-hidden="true" />
                <h3>No rewards yet</h3>
                <p>Rewards are what children spend their points on.</p>
              </div>
            }

            @if (guardian()) {
              <h3 class="fm-section-title">Add a reward</h3>
              <ion-list inset="true">
                <ion-item>
                  <ion-input
                    label="Name"
                    labelPlacement="stacked"
                    [(ngModel)]="newRewardName"
                    name="reward-name"
                    maxlength="80"
                    placeholder="e.g. Choose Friday supper"
                  />
                </ion-item>
                <ion-item>
                  <ion-input
                    label="Cost (points)"
                    labelPlacement="stacked"
                    type="number"
                    inputmode="numeric"
                    min="1"
                    [(ngModel)]="newRewardCost"
                    name="reward-cost"
                  />
                </ion-item>
                <ion-item>
                  <ion-select
                    label="Type"
                    labelPlacement="stacked"
                    [(ngModel)]="newRewardKind"
                    name="reward-kind"
                  >
                    <ion-select-option value="screen_time">Screen time</ion-select-option>
                    <ion-select-option value="supper">Supper choice</ion-select-option>
                    <ion-select-option value="outing">Outing</ion-select-option>
                    <ion-select-option value="rand">Pocket money</ion-select-option>
                    <ion-select-option value="other">Other</ion-select-option>
                  </ion-select>
                </ion-item>
              </ion-list>
              <ion-button
                expand="block"
                class="submit"
                [disabled]="busy() || !newRewardName.trim()"
                (click)="addReward()"
              >
                Add reward
              </ion-button>
            }
          }

          @case ('report') {
            @if (report(); as weekly) {
              <p class="lead">
                <ion-icon name="calendar-outline" aria-hidden="true" />
                Week of {{ weekly.week_start | date: 'd MMM' }} to
                {{ weekly.week_end | date: 'd MMM' }}. Each child's week on its own.
              </p>
              <div class="board">
                @for (row of weekly.children; track row.child_id) {
                  <section class="fm-card week">
                    <header>
                      <span class="avatar" aria-hidden="true">{{ initials(row.name) }}</span>
                      <div>
                        <strong>{{ row.name }}</strong>
                        <small>{{ row.level.label }} · {{ row.streak_days }} day streak</small>
                      </div>
                    </header>
                    <fm-kids-growth-wheel
                      [slices]="row.growth_wheel"
                      layout="side"
                      [size]="124"
                      unit="this week"
                    />
                    @if (goalTarget(row.weekly_goal) > 0) {
                      <div class="goal">
                        <div
                          class="bar"
                          role="progressbar"
                          aria-valuemin="0"
                          aria-valuemax="100"
                          [attr.aria-valuenow]="goalPercent(row.weekly_goal)"
                          aria-label="Weekly goal"
                        >
                          <span [style.width.%]="goalPercent(row.weekly_goal)"></span>
                        </div>
                        <small>
                          {{ points(row.weekly_goal.earned_points) }} /
                          {{ points(row.weekly_goal.target_points) }} pts of the weekly goal
                        </small>
                      </div>
                    }
                    @if (row.suggestions.length) {
                      <ul class="tips">
                        @for (tip of row.suggestions; track tip) {
                          <li>
                            <ion-icon name="bulb-outline" aria-hidden="true" />
                            <span>{{ tip }}</span>
                          </li>
                        }
                      </ul>
                    }
                  </section>
                } @empty {
                  <div class="fm-empty">
                    <ion-icon name="happy-outline" aria-hidden="true" />
                    <h3>No children yet</h3>
                    <p>Add a child on the Family tab to see their week here.</p>
                  </div>
                }
              </div>
            } @else {
              <div class="centered"><ion-spinner name="crescent" /></div>
            }
          }
        }
      }
    </ion-content>
  `,
})
export class KidsShellPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);

  readonly competitionId = signal('');
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  /** Owners and admins of the board are the guardians: they approve and manage. */
  readonly guardian = signal(false);
  readonly groupsEnabled = signal(true);
  readonly availableGroups = signal<MeasureGroupOption[]>([...KIDS_MEASURE_GROUPS]);
  readonly newGroupValue = NEW_MEASURE_GROUP_VALUE;
  private competitionSettings: Record<string, unknown> = {};
  readonly profiles = signal<ProfileSummary[]>([]);
  readonly profileQuery = signal('');
  readonly family = signal<KidsFamily | null>(null);
  readonly activeTab = signal<KidsTab>('family');
  readonly childTab = signal<KidsChildTab>('dashboard');
  readonly measures = signal<KidsMeasure[]>([]);
  readonly rewards = signal<KidsReward[]>([]);
  readonly pendingTicks = signal<KidsTick[]>([]);
  readonly pendingRedemptions = signal<KidsRedemption[]>([]);
  readonly report = signal<KidsWeeklyReport | null>(null);
  readonly examBands = signal<KidsExamBand[]>([]);
  readonly celebration = signal<CelebrateMoment | null>(null);
  readonly childMode = signal<ChildMode | null>(null);

  readonly pendingCount = computed(
    () => this.pendingTicks().length + this.pendingRedemptions().length,
  );
  readonly backHref = computed(() => {
    const id = this.competitionId();
    return id ? `/tabs/competitions/${id}` : '/tabs/competitions';
  });

  readonly visibleProfiles = computed(() => {
    const query = this.profileQuery().trim().toLowerCase();
    const profiles = this.profiles();
    if (!query) return profiles.slice(0, 40);
    return profiles
      .filter((profile) => {
        const name = (profile.display_name || '').toLowerCase();
        const email = (profile.email || '').toLowerCase();
        return name.includes(query) || email.includes(query);
      })
      .slice(0, 40);
  });

  readonly reservedProfileIds = computed(() => {
    const ids = new Set<string>();
    for (const child of this.family()?.children ?? []) {
      if (child.user_id) ids.add(child.user_id);
    }
    return ids;
  });

  /** Measures under their group heading, in the same order as the growth wheel. */
  readonly measureGroups = computed<MeasureGroup[]>(() => {
    if (!this.groupsEnabled()) {
      return [
        {
          key: '',
          look: kidsCategoryLook('other'),
          measures: this.measures(),
        },
      ];
    }
    const order = this.availableGroups().map((row) => row.key);
    const labels = new Map(this.availableGroups().map((row) => [row.key, row.label]));
    const byKey = new Map<string, KidsMeasure[]>();
    for (const measure of this.measures()) {
      const key = order.includes(measure.measure_category)
        ? measure.measure_category
        : 'other';
      byKey.set(key, [...(byKey.get(key) ?? []), measure]);
    }
    return [...order, 'other']
      .filter((key) => byKey.has(key))
      .map((key) => {
        const look = kidsCategoryLook(key);
        return {
          key,
          look: {
            ...look,
            label: labels.get(key) || look.label,
          },
          measures: byKey.get(key) ?? [],
        };
      });
  });

  private readonly measureGroupById = computed(
    () => new Map(this.measures().map((measure) => [measure.id, measure.measure_category])),
  );

  newChildName = '';
  newChildAge: number | string | null = null;
  newChildGrade: number | string | null = null;
  newChildPin = '';
  newChildGoal: number | string | null = 30;
  newMeasureName = '';
  newMeasurePoints: number | string | null = 5;
  newMeasureCategory = 'chores';
  newMeasureFrequency = 'daily';
  newRewardName = '';
  newRewardCost: number | string | null = 20;
  newRewardKind = 'screen_time';
  examChildId = '';
  examSubject = '';
  examPercent: number | string | null = null;

  constructor() {
    registerKidsIcons();
  }

  ngOnInit(): void {
    this.competitionId.set(this.route.snapshot.paramMap.get('id') ?? '');
    void this.reload();
  }

  ionViewWillEnter(): void {
    if (this.family()) void this.sync();
  }

  /** First load: who is asking, then the board. */
  async reload(): Promise<void> {
    const id = this.competitionId();
    if (!id) return;
    this.loading.set(true);
    this.error.set(null);
    try {
      const competition = await firstValueFrom(this.api.getCompetition(id));
      this.guardian.set(competition.my_role === 'owner' || competition.my_role === 'admin');
      this.competitionSettings = { ...(competition.settings_json ?? {}) };
      this.groupsEnabled.set(usesMeasureGroups(competition));
      const groups = competitionMeasureGroups(competition);
      this.availableGroups.set(groups.length ? groups : [...KIDS_MEASURE_GROUPS]);
      if (!this.availableGroups().some((row) => row.key === this.newMeasureCategory)) {
        this.newMeasureCategory = this.availableGroups()[0]?.key || 'chores';
      }
      this.ensureProfiles();
      await this.refresh();
    } catch (err) {
      this.error.set(extractErrorMessage(err));
    } finally {
      this.loading.set(false);
    }
  }

  stringValue(event: Event): string {
    return String((event as CustomEvent<{ value: string | null | undefined }>).detail?.value ?? '');
  }

  async onNewMeasureGroupChange(value: string): Promise<void> {
    if (value === NEW_MEASURE_GROUP_VALUE) {
      await this.promptNewMeasureGroup();
      return;
    }
    this.newMeasureCategory = value;
  }

  async promptNewMeasureGroup(): Promise<void> {
    const alert = await this.alerts.create({
      header: 'New measure group',
      inputs: [
        {
          name: 'label',
          type: 'text',
          placeholder: 'e.g. Health',
          attributes: { maxlength: 80 },
        },
      ],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Add', role: 'confirm' },
      ],
    });
    await alert.present();
    const result = await alert.onDidDismiss();
    if (result.role !== 'confirm') {
      this.newMeasureCategory = this.availableGroups()[0]?.key || 'chores';
      return;
    }
    const label = String(
      (result.data?.values as { label?: string } | undefined)?.label ?? '',
    ).trim();
    if (!label) {
      this.newMeasureCategory = this.availableGroups()[0]?.key || 'chores';
      return;
    }
    let key = slugifyMeasureGroup(label) || 'group';
    const used = new Set(this.availableGroups().map((row) => row.key));
    if (used.has(key)) {
      let n = 2;
      while (used.has(`${key}-${n}`)) n += 1;
      key = `${key}-${n}`;
    }
    const groups = [...this.availableGroups(), { key, label }];
    this.availableGroups.set(groups);
    this.newMeasureCategory = key;
    const id = this.competitionId();
    if (!id) return;
    const kids = {
      ...((this.competitionSettings['kids'] as Record<string, unknown> | undefined) ?? {}),
      categories: groups,
    };
    const settings = {
      ...this.competitionSettings,
      measure_groups_enabled: true,
      measure_groups: groups,
      kids,
    };
    try {
      const updated = await firstValueFrom(
        this.api.updateCompetition(id, { settings_json: settings }),
      );
      this.competitionSettings = { ...(updated.settings_json ?? settings) };
    } catch {
      // Local group still works for the measure being added.
    }
  }

  /** Reload everything on screen without the full-page spinner. */
  private async refresh(): Promise<void> {
    const id = this.competitionId();
    const none = { ticks: [] as KidsTick[], redemptions: [] as KidsRedemption[] };
    const [family, measures, rewards, approvals, bands] = await Promise.all([
      firstValueFrom(this.api.kidsFamily(id)),
      firstValueFrom(this.api.kidsMeasures(id)),
      firstValueFrom(this.api.kidsRewards(id)),
      this.guardian()
        ? firstValueFrom(this.api.kidsApprovals(id).pipe(catchError(() => of(none))))
        : none,
      firstValueFrom(this.api.kidsExamBands(id).pipe(catchError(() => of([] as KidsExamBand[])))),
    ]);
    this.family.set(family);
    this.measures.set(measures);
    this.rewards.set(rewards);
    this.pendingTicks.set(approvals.ticks);
    this.pendingRedemptions.set(approvals.redemptions);
    this.examBands.set(bands);
    if (!family.children.some((child) => child.child_id === this.examChildId)) {
      this.examChildId = family.children[0]?.child_id ?? '';
    }
    if (this.report()) void this.loadReport();
  }

  selectTab(tab: KidsTab): void {
    this.activeTab.set(tab);
    if (tab === 'report') void this.loadReport();
    if (tab === 'approvals') void this.sync();
  }

  // --- Child view -------------------------------------------------------------

  /** A child with a PIN unlocks their own view; without one a guardian opens it for them. */
  async openChild(child: KidsDashboard): Promise<void> {
    if (!child.has_pin) {
      if (!this.guardian()) {
        void this.notify(`Ask a parent to set a PIN for ${child.name}.`, 'warning');
        return;
      }
      this.enterChildMode({ id: child.child_id, name: child.name, token: null });
      return;
    }
    const pin = await this.askPin(`${child.name}'s PIN`, 'Enter the PIN to open this view.', 'Open');
    if (!pin) return;
    this.busy.set(true);
    try {
      const result = await firstValueFrom(
        this.api.kidsUnlock(this.competitionId(), child.child_id, pin),
      );
      this.enterChildMode({ id: child.child_id, name: child.name, token: result.child_token });
    } catch (err) {
      void this.notify(extractErrorMessage(err, 'That PIN did not match.'), 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  async promptPin(child: KidsDashboard): Promise<void> {
    const pin = await this.askPin(
      child.has_pin ? `New PIN for ${child.name}` : `Set a PIN for ${child.name}`,
      'At least four digits. It is not shown again.',
      'Save',
    );
    if (!pin) return;
    await this.act(async () => {
      await firstValueFrom(this.api.kidsSetPin(this.competitionId(), child.child_id, pin));
      void this.notify(`PIN saved for ${child.name}.`);
    });
  }

  exitChildMode(): void {
    this.childMode.set(null);
    this.activeTab.set('family');
    // Tasks ticked and rewards asked for in the child view should show on the board straight away.
    void this.sync();
  }

  private enterChildMode(mode: ChildMode): void {
    this.childTab.set('dashboard');
    this.childMode.set(mode);
  }

  private async askPin(header: string, message: string, confirm: string): Promise<string> {
    const alert = await this.alerts.create({
      header,
      message,
      inputs: [
        {
          name: 'pin',
          type: 'password',
          placeholder: 'PIN',
          attributes: { inputmode: 'numeric', maxlength: 12, autocomplete: 'off' },
        },
      ],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: confirm, role: 'confirm' },
      ],
    });
    await alert.present();
    const { role, data } = await alert.onDidDismiss();
    if (role !== 'confirm') return '';
    return String(data?.values?.pin ?? '').trim();
  }

  // --- Guardian actions -------------------------------------------------------

  private ensureProfiles(): void {
    if (this.profiles().length) return;
    // Kids boards only offer profiles strictly under 21.
    this.api.listProfiles({ underAge: 21 }).subscribe({
      next: (page) => this.profiles.set(page.results),
      error: () => this.profiles.set([]),
    });
  }

  profileBlocked(id: string): boolean {
    return this.reservedProfileIds().has(id);
  }

  childProfileNote(profile: ProfileSummary): string {
    if (this.profileBlocked(profile.id)) return 'Already on this board';
    return profile.email?.endsWith('@kids.fairmeasure.app')
      ? 'Kid profile'
      : profile.email || 'Fair Measure profile';
  }

  async addChildFromProfile(profile: ProfileSummary): Promise<void> {
    if (this.profileBlocked(profile.id) || this.busy()) return;
    await this.act(async () => {
      await firstValueFrom(
        this.api.kidsCreateChild(this.competitionId(), {
          user: profile.id,
          pin: this.newChildPin.trim(),
          weekly_goal: {
            target_points: this.toNumber(this.newChildGoal) ?? 0,
            label: 'Weekly points goal',
          },
        }),
      );
      this.profileQuery.set('');
      void this.notify(
        `${profile.display_name || profile.email} is on the family board.`,
      );
    });
  }

  async addChild(): Promise<void> {
    const name = this.newChildName.trim();
    if (!name) return;
    const grade = this.toNumber(this.newChildGrade);
    await this.act(async () => {
      await firstValueFrom(
        this.api.kidsCreateChild(this.competitionId(), {
          name,
          age: this.toNumber(this.newChildAge),
          grade: grade == null ? '' : String(grade),
          pin: this.newChildPin.trim(),
          weekly_goal: {
            target_points: this.toNumber(this.newChildGoal) ?? 0,
            label: 'Weekly points goal',
          },
        }),
      );
      this.newChildName = '';
      this.newChildAge = null;
      this.newChildGrade = null;
      this.newChildPin = '';
      this.ensureProfiles();
      void this.notify(`${name} has a profile and is on the family board.`);
    });
  }

  async approveTick(tickId: string): Promise<void> {
    await this.act(async () => {
      const result = await firstValueFrom(
        this.api.kidsApproveTick(this.competitionId(), tickId),
      );
      this.showCelebrate(result.celebrate);
    });
  }

  async rejectTick(tickId: string): Promise<void> {
    await this.act(() => firstValueFrom(this.api.kidsRejectTick(this.competitionId(), tickId)));
  }

  async approveRedemption(id: string): Promise<void> {
    await this.act(async () => {
      await firstValueFrom(this.api.kidsApproveRedemption(this.competitionId(), id));
      void this.notify('Reward approved. Enjoy it!');
    });
  }

  async denyRedemption(id: string): Promise<void> {
    await this.act(() => firstValueFrom(this.api.kidsDenyRedemption(this.competitionId(), id)));
  }

  async addMeasure(): Promise<void> {
    const name = this.newMeasureName.trim();
    const points = this.toNumber(this.newMeasurePoints);
    if (!name || points === null) return;
    await this.act(async () => {
      await firstValueFrom(
        this.api.kidsCreateMeasure(this.competitionId(), {
          name,
          points,
          measure_category: this.newMeasureCategory,
          frequency: this.newMeasureFrequency,
        }),
      );
      this.newMeasureName = '';
    });
  }

  async copyMeasure(measureId: string): Promise<void> {
    await this.act(() => firstValueFrom(this.api.kidsCopyMeasure(this.competitionId(), measureId)));
  }

  async archiveMeasure(measureId: string): Promise<void> {
    await this.act(() =>
      firstValueFrom(this.api.kidsArchiveMeasure(this.competitionId(), measureId, true)),
    );
  }

  async addReward(): Promise<void> {
    const name = this.newRewardName.trim();
    const cost = this.toNumber(this.newRewardCost);
    if (!name || cost === null) return;
    await this.act(async () => {
      await firstValueFrom(
        this.api.kidsCreateReward(this.competitionId(), { name, cost, kind: this.newRewardKind }),
      );
      this.newRewardName = '';
    });
  }

  async scoreExam(): Promise<void> {
    const percent = this.toNumber(this.examPercent);
    if (!this.examChildId || percent === null) return;
    await this.act(async () => {
      const result = await firstValueFrom(
        this.api.kidsExamScore(this.competitionId(), {
          child_id: this.examChildId,
          percent,
          subject: this.examSubject.trim(),
        }),
      );
      this.showCelebrate(result.celebrate);
      const bonus = Number(result.improvement_bonus) > 0
        ? `, with ${kidsPoints(result.improvement_bonus)} for improving`
        : '';
      void this.notify(`${kidsPoints(result.awarded)} pts awarded (${result.band}${bonus}).`);
      this.examPercent = null;
      this.examSubject = '';
    });
  }

  async loadReport(): Promise<void> {
    try {
      this.report.set(await firstValueFrom(this.api.kidsWeeklyReport(this.competitionId())));
    } catch (err) {
      void this.notify(extractErrorMessage(err, 'Could not load the weekly report.'), 'danger');
    }
  }

  // --- Template helpers -------------------------------------------------------

  points(value: string | number): string {
    return kidsPoints(value);
  }

  /** Earning measures read "+5"; a deduction keeps its minus sign. */
  signed(value: string | number): string {
    return Number(value) > 0 ? `+${kidsPoints(value)}` : kidsPoints(value);
  }

  initials(name: string): string {
    return kidsInitials(name);
  }

  rewardIcon(kind: string): string {
    return kidsRewardIcon(kind);
  }

  frequencyLabel(frequency: string): string {
    return FREQUENCY_LABELS[frequency] ?? frequency;
  }

  tickLook(tick: KidsTick): KidsCategoryLook {
    return kidsCategoryLook(this.measureGroupById().get(tick.category_id));
  }

  goalTarget(goal: KidsDashboard['weekly_goal']): number {
    return Number(goal.target_points) || 0;
  }

  goalPercent(goal: KidsDashboard['weekly_goal']): number {
    return Math.round(Math.min(Math.max(goal.progress, 0), 1) * 100);
  }

  // --- Internals --------------------------------------------------------------

  /** Bring the board up to date quietly, for example after coming back to this page. */
  private async sync(): Promise<void> {
    try {
      await this.refresh();
    } catch (err) {
      void this.notify(extractErrorMessage(err), 'danger');
    }
  }

  /** Run one change, then bring the whole board up to date. */
  private async act(change: () => Promise<unknown>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await change();
      await this.refresh();
    } catch (err) {
      void this.notify(extractErrorMessage(err), 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  private toNumber(value: number | string | null | undefined): number | null {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  private showCelebrate(celebrate: KidsCelebrate): void {
    let title = `+${kidsPoints(celebrate.awarded)} points!`;
    if (celebrate.level_up) {
      title = `Level up: ${celebrate.level.label}!`;
    } else if (celebrate.badges.length) {
      title = `New badge: ${celebrate.badges[0].name}`;
    }
    this.celebration.set(buildCelebrateMoment(title));
    window.setTimeout(() => this.celebration.set(null), 2800);
  }

  private async notify(
    message: string,
    color: 'success' | 'danger' | 'warning' = 'success',
  ): Promise<void> {
    const toast = await this.toasts.create({ message, duration: 2600, color });
    await toast.present();
  }
}
