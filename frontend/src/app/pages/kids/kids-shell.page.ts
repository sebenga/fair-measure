import { DatePipe, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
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
  IonToggle,
  IonToolbar,
  ToastController,
} from '@ionic/angular/standalone';
import { catchError, firstValueFrom, of } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { extractErrorMessage } from '../../core/error-message';
import { type KidsLanguage, type KidsString, kidsText } from '../../core/kids-i18n';
import { clearKidsSession, saveKidsSession } from '../../core/kids-session';
import type {
  KidsCatalogue,
  KidsCelebrate,
  KidsDashboard,
  KidsExamBand,
  KidsFamily,
  KidsMeasure,
  KidsRedemption,
  KidsReward,
  KidsRewardIdea,
  KidsTermReport,
  KidsTick,
  KidsWeeklyReport,
} from '../../core/kids.models';
import {
  KIDS_BANDS,
  KIDS_FREQUENCIES,
  kidsCategoryLook,
  kidsFieldErrors,
  kidsInitials,
  kidsOrdinal,
  kidsPoints,
  kidsRewardIcon,
  kidsTimeAgo,
  kidsWeeksLine,
  registerKidsIcons,
  type KidsCategoryLook,
} from '../../core/kids-ui';
import {
  competitionMeasureGroups,
  KIDS_MEASURE_GROUPS,
  slugifyMeasureGroup,
  usesMeasureGroups,
  type MeasureGroupOption,
  type ProfileSummary,
} from '../../core/models';
import { PushService } from '../../core/push.service';
import { BackHrefPipe } from '../../shared/back-href.pipe';
import {
  CelebrateOverlayComponent,
  buildCelebrateMoment,
  type CelebrateMoment,
} from '../../shared/celebrate-overlay.component';
import { KidsChildCardComponent } from './kids-child-card.component';
import { KidsChildViewComponent, type KidsChildTab } from './kids-child-view.component';
import { KidsGrowthWheelComponent } from './kids-growth-wheel.component';
import { KidsMeasureFormComponent } from './kids-measure-form.component';
import { KidsPinPadComponent, type PinResult } from './kids-pin-pad.component';
import { shareKidsCard } from './kids-share';
import { SchoolTrackComponent } from './school-track.component';

type KidsTab = 'family' | 'approvals' | 'measures' | 'rewards' | 'school' | 'report';
type MeasuresView = 'list' | 'exam' | 'templates';
type ReportView = 'week' | 'term' | 'carer';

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

interface PinPrompt {
  child: KidsDashboard;
  purpose: 'unlock' | 'set' | 'device';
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
    IonToggle,
    IonToolbar,
    KidsChildCardComponent,
    KidsChildViewComponent,
    KidsGrowthWheelComponent,
    KidsMeasureFormComponent,
    KidsPinPadComponent,
    NgTemplateOutlet,
    SchoolTrackComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './kids-shell.page.scss',
  host: {
    '[class.family-layout]': '!!family()',
    '(document:keydown)': 'onKey($event)',
  },
  template: `
    @if (family()) {
      <nav class="family-side-nav" [attr.aria-label]="childMode() ? 'Child sections' : 'Family sections'">
        @if (childMode(); as mode) {
          <p class="family-side-title">{{ mode.name }}</p>
          @for (item of childNav; track item.key) {
            <button
              type="button"
              class="child-nav"
              [class.active]="childTab() === item.key"
              [attr.aria-current]="childTab() === item.key ? 'page' : null"
              (click)="childTab.set(item.key)"
            >
              <ion-icon [name]="item.icon" aria-hidden="true" />
              <span>{{ childText(item.label) }}</span>
            </button>
          }
        } @else {
          <p class="family-side-title">Family board</p>
          @for (item of familyNav(); track item.key) {
            <button
              type="button"
              [class.active]="activeTab() === item.key"
              [attr.aria-current]="activeTab() === item.key ? 'page' : null"
              (click)="selectTab(item.key)"
            >
              <ion-icon [name]="item.icon" aria-hidden="true" />
              <span>{{ item.label }}</span>
              @if (item.key === 'approvals' && pendingCount() > 0) {
                <span class="count">{{ pendingCount() }}</span>
              }
            </button>
          }
        }
      </nav>
    }
    <ion-header>
      <ion-toolbar>
        @if (childMode(); as mode) {
          <ion-title>{{ mode.name }}</ion-title>
          <ion-buttons slot="end">
            <ion-button (click)="exitChildMode()">
              <ion-icon slot="start" name="exit-outline" aria-hidden="true" />
              {{ childText('exit') }}
            </ion-button>
          </ion-buttons>
        } @else {
          <ion-buttons slot="start">
            <ion-back-button [defaultHref]="backHref() | backHref" />
          </ion-buttons>
          <ion-title>{{ family()?.name || 'Family board' }}</ion-title>
          @if (guardian() && activeTab() === 'family' && family()?.children?.length) {
            <ion-buttons slot="end">
              <ion-button (click)="openAddChild()">＋ Add a child</ion-button>
            </ion-buttons>
          }
        }
      </ion-toolbar>

      @if (family()) {
        <ion-toolbar class="comp-nav-bar">
          @if (childMode()) {
            <ion-segment [value]="childTab()" class="child-segment">
              @for (item of childNav; track item.key) {
                <ion-segment-button [value]="item.key" layout="icon-start" (click)="childTab.set(item.key)">
                  <ion-icon [name]="item.icon" aria-hidden="true" />
                  <ion-label>{{ childText(item.label) }}</ion-label>
                </ion-segment-button>
              }
            </ion-segment>
          } @else {
            <ion-segment [value]="activeTab()" [scrollable]="true">
              @for (item of familyNav(); track item.key) {
                <ion-segment-button [value]="item.key" (click)="selectTab(item.key)">
                  <ion-label>
                    {{ item.label }}
                    @if (item.key === 'approvals' && pendingCount() > 0) {
                      <span class="count">{{ pendingCount() }}</span>
                    }
                  </ion-label>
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
          (idle)="exitChildMode()"
          (expired)="exitChildMode()"
          (languageChange)="childLanguage.set($event)"
        />
      } @else if (family(); as fam) {
        @switch (activeTab()) {
          @case ('family') {
            <p class="lead">
              <ion-icon name="leaf-outline" aria-hidden="true" />
              Every child grows at their own pace. Each wheel shows one child's own progress.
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

            @if (guardian() && fam.school_prompt; as prompt) {
              @if (!schoolDismissed()) {
                <div class="fm-card term-prompt">
                  <ion-icon name="school-outline" aria-hidden="true" />
                  <span class="text">
                    <strong>{{ prompt.label }} School Development Report</strong>
                    <small>A one-page report per child for the parent-teacher meeting.</small>
                  </span>
                  <ion-button size="small" (click)="openSchoolReport()">Open</ion-button>
                  <button type="button" class="x" aria-label="Dismiss" (click)="dismissSchool()">
                    <ion-icon name="close-outline" aria-hidden="true" />
                  </button>
                </div>
              }
            } @else if (guardian() && fam.term_prompt && fam.children.length && !termDismissed()) {
              <div class="fm-card term-prompt">
                <ion-icon name="school-outline" aria-hidden="true" />
                <span class="text">
                  <strong>Term {{ fam.term_prompt }} is wrapping up</strong>
                  <small>Capture this term's marks and share a Term {{ fam.term_prompt }} report.</small>
                </span>
                <ion-button size="small" (click)="openTerm()">Open</ion-button>
                <button type="button" class="x" aria-label="Dismiss" (click)="dismissTerm()">
                  <ion-icon name="close-outline" aria-hidden="true" />
                </button>
              </div>
            }

            <div class="board">
              @for (child of fam.children; track child.child_id) {
                <article>
                  <fm-kids-child-card [child]="child" [compact]="true" />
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
                      <ion-button fill="outline" (click)="editChild(child)" [disabled]="busy()">
                        <ion-icon slot="start" name="create-outline" aria-hidden="true" />
                        Edit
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

            @if (guardian() && !fam.children.length) {
              <h3 class="fm-section-title">Starter set</h3>
              <div class="chips" role="radiogroup" aria-label="Age band">
                @for (band of bands; track band.key) {
                  <button type="button" role="radio" [attr.aria-checked]="fam.band === band.key"
                    [class.on]="fam.band === band.key" [disabled]="busy()" (click)="chooseBand(band.key)">
                    {{ band.label }} {{ band.ages }}
                  </button>
                }
              </div>
              <ng-container [ngTemplateOutlet]="addChildPaths" />
            }
          }

          @case ('approvals') {
            @if (pendingCount() > 0) {
              <div class="toolbar-row">
                <ion-button expand="block" [disabled]="busy()" (click)="approveAll()">
                  <ion-icon slot="start" name="checkmark-circle-outline" aria-hidden="true" />
                  Approve all ({{ pendingCount() }})
                </ion-button>
              </div>
              <p class="hint keys-hint">Shortcuts: A approve · R reject · ↑ ↓ move</p>
            }
            @if (push.supported() && !push.enabled()) {
              <div class="toolbar-row">
                <ion-button fill="clear" size="small" (click)="enablePush()">
                  <ion-icon slot="start" name="notifications-outline" aria-hidden="true" />
                  Notify me when a child ticks a task
                </ion-button>
              </div>
            }
            <h3 class="fm-section-title">Tasks to approve</h3>
            @if (pendingTicks().length) {
              <ul class="rows fm-card">
                @for (tick of pendingTicks(); track tick.id; let i = $index) {
                  @let look = tickLook(tick);
                  <li [class.focus]="focusRow() === i" (click)="focusRow.set(i)">
                    <span class="icon" [style.--tint]="look.color">
                      <ion-icon [name]="look.icon" aria-hidden="true" />
                    </span>
                    <span class="text">
                      <strong>{{ tick.child_name }} · {{ tick.category_name }}</strong>
                      <small>
                        +{{ points(tick.points) }} pts · {{ ago(tick.created_at) }}
                        @if (repeatLabel(tick); as repeat) {
                          · {{ repeat }}
                        }
                      </small>
                      @if (tick.note && tick.note !== tick.category_name) {
                        <small class="quote">“{{ tick.note }}”</small>
                      }
                    </span>
                    <span class="acts">
                      <ion-button size="small" fill="outline" color="medium" [disabled]="busy()"
                        (click)="rejectTick(tick)">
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
                      <strong>{{ item.child_name }} · {{ item.reward_name }}</strong>
                      <small>{{ points(item.cost) }} pts · {{ ago(item.created_at) }}</small>
                    </span>
                    <span class="acts">
                      <ion-button size="small" fill="outline" color="medium" [disabled]="busy()"
                        (click)="denyRedemption(item.id)">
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

            @if (recentTicks().length) {
              <h3 class="fm-section-title">Approved in the last 24 hours</h3>
              <ul class="rows fm-card">
                @for (tick of recentTicks(); track tick.id) {
                  <li>
                    <span class="text">
                      <strong>{{ tick.child_name }} · {{ tick.category_name }}</strong>
                      <small>+{{ points(tick.points) }} pts · {{ ago(tick.reviewed_at || tick.created_at) }}@if (tick.approved_by === 'witness') { · ticked by {{ tick.witness_label }} }</small>
                      @if (tick.note && tick.note !== tick.category_name) {
                        <small class="quote">“{{ tick.note }}”</small>
                      }
                    </span>
                    <ion-button size="small" fill="clear" color="medium" [disabled]="busy()"
                      (click)="retractTick(tick)">Undo</ion-button>
                  </li>
                }
              </ul>
            }
          }

          @case ('measures') {
            @if (guardian()) {
              <ion-segment class="sub-nav" [value]="measuresView()">
                <ion-segment-button value="list" (click)="measuresView.set('list')">
                  <ion-label>Measures</ion-label>
                </ion-segment-button>
                <ion-segment-button value="exam" (click)="measuresView.set('exam')">
                  <ion-label>Score an exam</ion-label>
                </ion-segment-button>
                <ion-segment-button value="templates" (click)="measuresView.set('templates')">
                  <ion-label>Templates</ion-label>
                </ion-segment-button>
              </ion-segment>
            }

            @switch (guardian() ? measuresView() : 'list') {
              @case ('list') {
                @if (guardian()) {
                  <div class="toolbar-row">
                    <ion-button expand="block" fill="outline" (click)="openMeasure(null)">
                      <ion-icon slot="start" name="add-outline" aria-hidden="true" />
                      Add a measure
                    </ion-button>
                  </div>
                }
                @for (group of measureGroups(); track group.key) {
                  @if (groupsEnabled() && group.look.label) {
                    <h3 class="fm-section-title">{{ group.look.label }}</h3>
                  }
                  <ul class="rows fm-card">
                    @for (measure of group.measures; track measure.meta_id) {
                      <li>
                        <span class="icon" [style.--tint]="group.look.color">
                          <ion-icon [name]="measure.icon || group.look.icon" aria-hidden="true" />
                        </span>
                        <span class="text">
                          <strong>{{ measure.name }}</strong>
                          <small>
                            {{ signed(measure.points) }} pts · {{ frequencyLabel(measure.frequency) }}
                            @if ((measure.max_per_day ?? 1) > 1) {
                              · up to {{ measure.max_per_day }} a day
                            }
                            @if (measure.evidence === 'parent_witnessed') {
                              · grown-up awards
                            }
                            @if (measure.child_ids) {
                              · {{ childNames(measure.child_ids) }}
                            }
                          </small>
                          @if (measure.definition) {
                            <small class="def">{{ measure.definition }}</small>
                          }
                        </span>
                        @if (guardian()) {
                          <span class="acts">
                            @if (measure.evidence === 'parent_witnessed' && fam.children.length) {
                              <ion-button size="small" [disabled]="busy()" (click)="awardWitnessed(measure)">
                                Award
                              </ion-button>
                            }
                            <ion-button size="small" fill="clear" [disabled]="busy()" (click)="openMeasure(measure)">
                              <ion-icon slot="icon-only" name="create-outline" aria-label="Edit measure" />
                            </ion-button>
                            <ion-button size="small" fill="clear" [disabled]="busy()"
                              (click)="copyMeasure(measure.meta_id)">
                              <ion-icon slot="icon-only" name="copy-outline" aria-label="Copy measure" />
                            </ion-button>
                            <ion-button size="small" fill="clear" color="danger" type="button" [disabled]="busy()"
                              [attr.aria-label]="'Delete ' + measure.name" (click)="archiveMeasure(measure)">
                              <ion-icon slot="icon-only" name="trash-outline" aria-hidden="true" />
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
                @if (guardian() && hasSchoolMeasures()) {
                  <p class="hint">
                    School measures live on the School tab.
                    <ion-button size="small" fill="clear" (click)="selectTab('school')">Open School</ion-button>
                  </p>
                }
              }

              @case ('exam') {
                <h3 class="fm-section-title">Score an exam</h3>
                <ion-list inset="true">
                  <ion-item>
                    <ion-select label="Child" labelPlacement="stacked" [(ngModel)]="examChildId" name="exam-child">
                      @for (child of fam.children; track child.child_id) {
                        <ion-select-option [value]="child.child_id">{{ child.name }}</ion-select-option>
                      }
                    </ion-select>
                  </ion-item>
                  <ion-item>
                    <ion-input label="Subject" labelPlacement="stacked" [(ngModel)]="examSubject"
                      name="exam-subject" maxlength="60" placeholder="e.g. Maths" />
                  </ion-item>
                  <ion-item>
                    <ion-input label="Mark (%)" labelPlacement="stacked" type="number" inputmode="decimal"
                      min="0" max="100" [(ngModel)]="examPercent" name="exam-percent" />
                  </ion-item>
                  <ion-item>
                    <ion-input label="Date written" labelPlacement="stacked" type="date"
                      [(ngModel)]="examDate" name="exam-date" />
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
                  A mark higher than the child's last one for that subject adds an improvement bonus.
                  Each test is paid once.
                </p>
                <ion-button expand="block" class="submit"
                  [disabled]="busy() || !examChildId || examPercent === null || examPercent === ''"
                  (click)="scoreExam()">
                  Award exam points
                </ion-button>
              }

              @case ('templates') {
                @if (catalogue(); as cat) {
                  @if (fam.children.length > 1) {
                    <ion-list inset="true" class="spaced">
                      <ion-item>
                        <ion-select label="Add for" labelPlacement="stacked" [(ngModel)]="templateChild">
                          <ion-select-option value="">All children</ion-select-option>
                          @for (child of fam.children; track child.child_id) {
                            <ion-select-option [value]="child.child_id">{{ child.name }}</ion-select-option>
                          }
                        </ion-select>
                      </ion-item>
                    </ion-list>
                  }
                  <h3 class="fm-section-title">One-tap sets</h3>
                  <ul class="rows fm-card">
                    @for (template of cat.templates; track template.key) {
                      <li>
                        <span class="text">
                          <strong>{{ template.label }}</strong>
                          <small>{{ templateSummary(template.measures) }}</small>
                        </span>
                        <ion-button size="small" [disabled]="busy()" (click)="addTemplate(template.key, template.label)">
                          Add
                        </ion-button>
                      </li>
                    }
                  </ul>
                  <h3 class="fm-section-title">More ideas</h3>
                  <ul class="rows fm-card">
                    @for (idea of cat.optional_measures; track idea.key) {
                      <li>
                        <span class="text">
                          <strong>{{ idea.label }}</strong>
                          <small>+{{ idea.value }} pts · {{ frequencyLabel(idea.frequency) }}</small>
                        </span>
                        <ion-button size="small" fill="outline" [disabled]="busy() || hasMeasure(idea.key)"
                          (click)="addIdea(idea.key, idea.label)">
                          {{ hasMeasure(idea.key) ? 'Added' : 'Add' }}
                        </ion-button>
                      </li>
                    }
                  </ul>
                  @if (fam.children.length > 1) {
                    <h3 class="fm-section-title">Copy a child's measures</h3>
                    <ion-list inset="true">
                      <ion-item>
                        <ion-select label="From" labelPlacement="stacked" [(ngModel)]="copyFrom">
                          @for (child of fam.children; track child.child_id) {
                            <ion-select-option [value]="child.child_id">{{ child.name }}</ion-select-option>
                          }
                        </ion-select>
                      </ion-item>
                      <ion-item>
                        <ion-select label="To" labelPlacement="stacked" [(ngModel)]="copyTo">
                          @for (child of fam.children; track child.child_id) {
                            <ion-select-option [value]="child.child_id">{{ child.name }}</ion-select-option>
                          }
                        </ion-select>
                      </ion-item>
                    </ion-list>
                    <ion-button expand="block" class="submit"
                      [disabled]="busy() || !copyFrom || !copyTo || copyFrom === copyTo"
                      (click)="duplicateMeasures()">
                      Copy measures
                    </ion-button>
                  }
                }
              }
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
                      <small>
                        {{ points(reward.cost) }} pts
                        @if (weeks(reward.cost); as line) { · {{ line }} }
                        @if (reward.max_per_week) { · {{ reward.max_per_week }} a week }
                        @if (reward.saving_goal) { · saving goal }
                      </small>
                    </span>
                    @if (guardian()) {
                      <ion-button size="small" fill="clear" color="medium" [disabled]="busy()"
                        (click)="hideReward(reward)">
                        <ion-icon slot="icon-only" name="archive-outline" aria-label="Remove reward" />
                      </ion-button>
                    }
                  </li>
                }
              </ul>
              <p class="footnote">
                Children ask for a reward from the Shop in their own view.
                @if (priceBand(); as band) { Good prices sit between {{ band }}. }
              </p>
            } @else {
              <div class="fm-empty">
                <ion-icon name="gift-outline" aria-hidden="true" />
                <h3>No rewards yet</h3>
                <p>Rewards are what children spend their points on.</p>
              </div>
            }

            @if (guardian()) {
              @if (rewardIdeas().length) {
                <h3 class="fm-section-title">Reward ideas</h3>
                <div class="chips">
                  @for (idea of rewardIdeas(); track idea.name) {
                    <button type="button" [disabled]="busy()" (click)="addRewardIdea(idea)">
                      ＋ {{ idea.name }} · {{ idea.cost }}
                    </button>
                  }
                </div>
              }
              <h3 class="fm-section-title">Custom reward</h3>
              <ion-list inset="true">
                <ion-item>
                  <ion-input label="Name" labelPlacement="stacked" [(ngModel)]="newRewardName"
                    name="reward-name" maxlength="80" placeholder="e.g. Choose Friday supper" />
                </ion-item>
                <ion-item>
                  <ion-input label="Cost (points)" labelPlacement="stacked" type="number" inputmode="numeric"
                    min="1" [(ngModel)]="newRewardCost" name="reward-cost" />
                </ion-item>
                @if (weeks(newRewardCost); as line) {
                  <p class="field-note">{{ line }}{{ bigReward() ? ' · shows a saving-goal bar' : '' }}</p>
                }
                <ion-item>
                  <ion-select label="Type" labelPlacement="stacked" [(ngModel)]="newRewardKind" name="reward-kind">
                    <ion-select-option value="screen_time">Screen time</ion-select-option>
                    <ion-select-option value="supper">Supper choice</ion-select-option>
                    <ion-select-option value="outing">Outing</ion-select-option>
                    <ion-select-option value="rand">Pocket money</ion-select-option>
                    <ion-select-option value="other">Other</ion-select-option>
                  </ion-select>
                </ion-item>
                <ion-item>
                  <ion-input label="Times a week (optional)" labelPlacement="stacked" type="number" min="1"
                    [(ngModel)]="newRewardMax" name="reward-max" />
                </ion-item>
              </ion-list>
              <ion-button expand="block" class="submit" [disabled]="busy() || !newRewardName.trim()"
                (click)="addReward()">
                Add reward
              </ion-button>
            }
          }

          @case ('school') {
            <fm-school-track
              [boardId]="competitionId()"
              [children]="fam.children"
              [measures]="measures()"
              [openReport]="schoolReportOpen()"
              (changed)="sync()"
            />
          }

          @case ('report') {
            <ion-segment class="sub-nav" [value]="reportView()">
              <ion-segment-button value="week" (click)="showReport('week')"><ion-label>This week</ion-label></ion-segment-button>
              <ion-segment-button value="term" (click)="showReport('term')"><ion-label>Term</ion-label></ion-segment-button>
              <ion-segment-button value="carer" (click)="showReport('carer')"><ion-label>Carer digest</ion-label></ion-segment-button>
            </ion-segment>

            @if (reportView() === 'term') {
              @if (term(); as report) {
                <p class="lead">
                  <ion-icon name="school-outline" aria-hidden="true" />
                  {{ report.label }} · {{ report.term_start | date: 'd MMM' }} to {{ report.term_end | date: 'd MMM' }}
                </p>
                <div class="toolbar-row">
                  <ion-button expand="block" fill="outline" (click)="openExam()">Capture marks</ion-button>
                </div>
                <div class="board">
                  @for (row of report.children; track row.child_id) {
                    <section class="fm-card week">
                      <header>
                        <span class="avatar" aria-hidden="true">{{ initials(row.name) }}</span>
                        <div>
                          <strong>{{ row.name }}</strong>
                          <small>{{ report.label }} · {{ row.level.label }}</small>
                        </div>
                      </header>
                      <fm-kids-growth-wheel [slices]="row.growth_wheel" layout="side" [size]="124" unit="this term" />
                      @if (row.marks.length) {
                        <ul class="marks">
                          @for (mark of row.marks; track $index) {
                            <li><span>{{ mark.subject }}</span><strong>{{ mark.percent }}%</strong></li>
                          }
                        </ul>
                      } @else {
                        <p class="muted">No marks captured for this term yet.</p>
                      }
                      <ion-button fill="outline" size="small" (click)="shareTerm(report, row)">
                        <ion-icon slot="start" name="share-social-outline" aria-hidden="true" />
                        Share {{ report.label }}
                      </ion-button>
                    </section>
                  }
                </div>
              } @else {
                <div class="centered"><ion-spinner name="crescent" /></div>
              }
            } @else if (report(); as weekly) {
              @if (reportView() === 'carer') {
                <section class="fm-card digest">
                  <h3>Carer digest</h3>
                  <pre>{{ carerDigest() }}</pre>
                  <ion-button fill="outline" size="small" (click)="shareDigest()">
                    <ion-icon slot="start" name="share-social-outline" aria-hidden="true" />
                    Share digest
                  </ion-button>
                </section>
              } @else {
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
                      <fm-kids-growth-wheel [slices]="row.growth_wheel" layout="side" [size]="124" unit="this week" />
                      @if (row.school_wheel?.length) {
                        <small class="muted">School</small>
                        <fm-kids-growth-wheel [slices]="row.school_wheel ?? []" layout="side" [size]="124" unit="school" />
                      }
                      @if (goalTarget(row.weekly_goal) > 0) {
                        <div class="goal">
                          <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"
                            [attr.aria-valuenow]="goalPercent(row.weekly_goal)" aria-label="Weekly goal">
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
                      <ion-button fill="outline" size="small" (click)="shareWeek(weekly, row)">
                        <ion-icon slot="start" name="share-social-outline" aria-hidden="true" />
                        Share as image
                      </ion-button>
                    </section>
                  } @empty {
                    <div class="fm-empty">
                      <ion-icon name="happy-outline" aria-hidden="true" />
                      <h3>No children yet</h3>
                      <p>Add a child on the Family tab to see their week here.</p>
                    </div>
                  }
                </div>
              }
            } @else {
              <div class="centered"><ion-spinner name="crescent" /></div>
            }
          }
        }
      }
    </ion-content>

    <ng-template #addChildPaths>
      <section class="path">
        <h3 class="fm-section-title">Create a kid profile</h3>
        <p class="hint">Makes a Fair Measure profile for the child and adds them to this board.</p>
        <ion-list inset="true">
          <ion-item>
            <ion-input label="New child's name" labelPlacement="stacked" [(ngModel)]="newChildName"
              name="child-name" maxlength="80" />
          </ion-item>
          @if (childErrors()['name']; as msg) { <p class="field-err" role="alert">{{ msg }}</p> }
          <ion-item>
            <ion-input label="Age" labelPlacement="stacked" type="number" inputmode="numeric"
              min="3" max="21" [(ngModel)]="newChildAge" name="child-age" placeholder="3 to 21" />
          </ion-item>
          @if (childErrors()['age']; as msg) { <p class="field-err" role="alert">{{ msg }}</p> }
          <ion-item>
            <ion-input label="Grade" labelPlacement="stacked" type="number" inputmode="numeric"
              min="0" max="12" [(ngModel)]="newChildGrade" name="child-grade" placeholder="0 (Grade R) to 12" />
          </ion-item>
          @if (childErrors()['grade']; as msg) { <p class="field-err" role="alert">{{ msg }}</p> }
          <ion-item>
            <ion-input label="PIN (optional, 4 digits)" labelPlacement="stacked" type="password"
              inputmode="numeric" maxlength="4" autocomplete="off" [(ngModel)]="newChildPin" name="child-pin" />
          </ion-item>
          @if (childErrors()['pin']; as msg) { <p class="field-err" role="alert">{{ msg }}</p> }
          <ion-item>
            <ion-input label="Weekly goal (optional)" labelPlacement="stacked" type="number"
              inputmode="numeric" min="0" max="1000" [(ngModel)]="newChildGoal" name="child-goal"
              placeholder="Worked out from their measures" />
          </ion-item>
          @if (childErrors()['weekly_goal']; as msg) { <p class="field-err" role="alert">{{ msg }}</p> }
          <ion-item>
            <ion-toggle [(ngModel)]="newChildSchool" name="child-school">Also start a school track</ion-toggle>
          </ion-item>
        </ion-list>
        <ion-button expand="block" class="submit" [disabled]="busy() || !newChildName.trim()" (click)="addChild()">
          Create profile &amp; add
        </ion-button>
      </section>

      <section class="path">
        <h3 class="fm-section-title">Add from a profile</h3>
        <p class="hint">Profiles under 21 from your own family boards or invitations.</p>
        <ion-list inset="true">
          <ion-item>
            <ion-input label="Find a profile" labelPlacement="stacked" [value]="profileQuery()"
              (ionInput)="profileQuery.set(stringValue($event))" placeholder="Search by name or email" />
          </ion-item>
        </ion-list>
        <ion-list inset="true" class="profiles" lines="none">
          @for (profile of visibleProfiles(); track profile.id) {
            <ion-item>
              <ion-label>
                <h2>{{ profile.display_name || profile.email }}</h2>
                <p>{{ childProfileNote(profile) }}</p>
              </ion-label>
              <ion-button slot="end" size="small"
                [disabled]="profileBlocked(profile) || busy()" (click)="addChildFromProfile(profile)">
                Add
              </ion-button>
            </ion-item>
          } @empty {
            <ion-item>
              <ion-label><p>No matching profiles from your family.</p></ion-label>
            </ion-item>
          }
        </ion-list>
      </section>
    </ng-template>

    @if (sheet(); as open) {
      <div class="overlay" (click)="closeSheet()">
        <section class="sheet" role="dialog" aria-modal="true" [attr.aria-label]="sheetTitle()"
          (click)="$event.stopPropagation()">
          <header class="sheet-head">
            <h2>{{ sheetTitle() }}</h2>
            <button type="button" class="x" aria-label="Close" (click)="closeSheet()">
              <ion-icon name="close-outline" aria-hidden="true" />
            </button>
          </header>
          @switch (open) {
            @case ('add-child') {
              <ng-container [ngTemplateOutlet]="addChildPaths" />
            }
            @case ('measure') {
              <fm-kids-measure-form
                [boardId]="competitionId()"
                [measure]="editingMeasure()"
                [children]="family()?.children ?? []"
                [groups]="availableGroups()"
                [groupsEnabled]="groupsEnabled()"
                (newGroup)="promptNewMeasureGroup($event)"
                (saved)="measureSaved()"
              />
            }
            @case ('child') {
              @if (editingChild(); as child) {
                <ion-list inset="true">
                  <ion-item>
                    <ion-input label="Name" labelPlacement="stacked" [(ngModel)]="editName" maxlength="80" />
                  </ion-item>
                  @if (childErrors()['name']; as msg) { <p class="field-err" role="alert">{{ msg }}</p> }
                  <ion-item>
                    <ion-input label="Age" labelPlacement="stacked" type="number" min="3" max="21"
                      [(ngModel)]="editAge" />
                  </ion-item>
                  @if (childErrors()['age']; as msg) { <p class="field-err" role="alert">{{ msg }}</p> }
                  <ion-item>
                    <ion-input label="Grade" labelPlacement="stacked" type="number" min="0" max="12"
                      [(ngModel)]="editGrade" />
                  </ion-item>
                  @if (childErrors()['grade']; as msg) { <p class="field-err" role="alert">{{ msg }}</p> }
                  <ion-item>
                    <ion-input label="Weekly goal" labelPlacement="stacked" type="number" min="0" max="1000"
                      [(ngModel)]="editGoal" [placeholder]="'Automatic: ' + (child.weekly_goal.suggested || '0')" />
                  </ion-item>
                  @if (childErrors()['weekly_goal']; as msg) { <p class="field-err" role="alert">{{ msg }}</p> }
                  <p class="field-note">
                    Leave empty to use {{ child.weekly_goal.suggested || '0' }} pts, worked out from
                    {{ child.name }}'s measures (about {{ points(child.expected_income || 0) }} a week).
                  </p>
                  @if (goalWarning(child); as warning) { <p class="field-warn">{{ warning }}</p> }
                </ion-list>
                <ion-button expand="block" class="submit" [disabled]="busy()" (click)="saveChild(child)">
                  Save
                </ion-button>
                @if (child.has_pin) {
                  <h3 class="fm-section-title">{{ child.name }}'s own device</h3>
                  <p class="hint">
                    Locks this device to {{ child.name }}'s view for 12 hours and signs you out here.
                  </p>
                  <ion-button expand="block" fill="outline" class="submit" (click)="lockDevice(child)">
                    Use this device for {{ child.name }}
                  </ion-button>
                }
              }
            }
          }
        </section>
      </div>
    }

    @if (pinPrompt(); as prompt) {
      <fm-kids-pin-pad
        [title]="prompt.purpose === 'set' ? (prompt.child.has_pin ? 'New PIN for ' : 'Set a PIN for ') + prompt.child.name : prompt.child.name + '\\'s PIN'"
        [message]="prompt.purpose === 'set' ? 'Choose four. It is not shown again.' : 'Enter the PIN to open this view.'"
        [kind]="prompt.child.pin_kind || 'digits'"
        [choosable]="prompt.purpose === 'set'"
        [error]="pinError()"
        (done)="pinEntered(prompt, $event)"
        (cancel)="pinPrompt.set(null)"
      />
    }
  `,
})
export class KidsShellPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);
  readonly push = inject(PushService);

  readonly competitionId = signal('');
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  /** Owners and admins of the board are the guardians: they approve and manage. */
  readonly guardian = signal(false);
  readonly groupsEnabled = signal(true);
  readonly availableGroups = signal<MeasureGroupOption[]>([...KIDS_MEASURE_GROUPS]);
  private competitionSettings: Record<string, unknown> = {};
  readonly profiles = signal<ProfileSummary[]>([]);
  readonly profileQuery = signal('');
  readonly family = signal<KidsFamily | null>(null);
  readonly activeTab = signal<KidsTab>('family');
  readonly childTab = signal<KidsChildTab>('dashboard');
  readonly childLanguage = signal<KidsLanguage>('en');
  readonly measuresView = signal<MeasuresView>('list');
  readonly reportView = signal<ReportView>('week');
  readonly sheet = signal<'add-child' | 'measure' | 'child' | null>(null);
  readonly editingMeasure = signal<KidsMeasure | null>(null);
  readonly editingChild = signal<KidsDashboard | null>(null);
  readonly pinPrompt = signal<PinPrompt | null>(null);
  readonly pinError = signal('');
  readonly childErrors = signal<Record<string, string>>({});
  readonly focusRow = signal(0);
  readonly termDismissed = signal(false);
  readonly bands = KIDS_BANDS;

  readonly familyNav = computed(() => {
    const guardian = this.guardian();
    const items: { key: KidsTab; label: string; icon: string }[] = [
      { key: 'family', label: 'Family', icon: 'people-outline' },
    ];
    if (guardian) items.push({ key: 'approvals', label: 'Approvals', icon: 'checkmark-circle-outline' });
    items.push(
      { key: 'measures', label: 'Measures', icon: 'list-outline' },
      { key: 'rewards', label: 'Rewards', icon: 'gift-outline' },
    );
    if (guardian) items.push({ key: 'school', label: 'School', icon: 'school-outline' });
    if (guardian) items.push({ key: 'report', label: 'Weekly', icon: 'calendar-outline' });
    return items;
  });
  readonly childNav: { key: KidsChildTab; label: KidsString; icon: string }[] = [
    { key: 'dashboard', label: 'home', icon: 'home-outline' },
    { key: 'tasks', label: 'tasks', icon: 'list-outline' },
    { key: 'shop', label: 'shop', icon: 'bag-handle-outline' },
  ];
  readonly measures = signal<KidsMeasure[]>([]);
  readonly rewards = signal<KidsReward[]>([]);
  readonly pendingTicks = signal<KidsTick[]>([]);
  readonly pendingRedemptions = signal<KidsRedemption[]>([]);
  readonly recentTicks = signal<KidsTick[]>([]);
  readonly report = signal<KidsWeeklyReport | null>(null);
  readonly term = signal<KidsTermReport | null>(null);
  readonly catalogue = signal<KidsCatalogue | null>(null);
  readonly examBands = signal<KidsExamBand[]>([]);
  readonly celebration = signal<CelebrateMoment | null>(null);
  readonly childMode = signal<ChildMode | null>(null);

  readonly pendingCount = computed(
    () => this.pendingTicks().length + this.pendingRedemptions().length,
  );
  readonly backHref = computed(() => '/tabs/competitions');

  readonly sheetTitle = computed(() => {
    switch (this.sheet()) {
      case 'add-child':
        return 'Add a child';
      case 'measure':
        return this.editingMeasure() ? 'Edit measure' : 'Add a measure';
      case 'child':
        return `Edit ${this.editingChild()?.name ?? 'child'}`;
      default:
        return '';
    }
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
  readonly hasSchoolMeasures = computed(() => this.measures().some((m) => m.track === 'school'));
  readonly schoolReportOpen = signal(false);
  readonly schoolDismissed = signal(false);

  readonly measureGroups = computed<MeasureGroup[]>(() => {
    const home = this.measures().filter((m) => m.track !== 'school');
    if (!this.groupsEnabled()) {
      return home.length
        ? [{ key: '', look: kidsCategoryLook('other'), measures: home }]
        : [];
    }
    const order = this.availableGroups().map((row) => row.key);
    const labels = new Map(this.availableGroups().map((row) => [row.key, row.label]));
    const byKey = new Map<string, KidsMeasure[]>();
    for (const measure of home) {
      const key = order.includes(measure.measure_category) ? measure.measure_category : 'other';
      byKey.set(key, [...(byKey.get(key) ?? []), measure]);
    }
    return [...order, 'other']
      .filter((key) => byKey.has(key))
      .map((key) => {
        const look = kidsCategoryLook(key);
        return {
          key,
          look: { ...look, label: labels.get(key) || look.label },
          measures: byKey.get(key) ?? [],
        };
      });
  });

  private readonly measureGroupById = computed(
    () => new Map(this.measures().map((measure) => [measure.id, measure.measure_category])),
  );

  readonly rewardIdeas = computed(() => {
    const have = new Set(this.rewards().map((reward) => reward.name.toLowerCase()));
    return (this.catalogue()?.reward_ideas ?? []).filter((idea) => !have.has(idea.name.toLowerCase()));
  });

  readonly priceBand = computed(() => {
    const income = Number(this.family()?.board_income || 0);
    return income > 0 ? `${Math.round(income * 0.3)} and ${Math.round(income * 3)} pts` : '';
  });

  /** A read-only note for a grandparent or carer, one child at a time. */
  readonly carerDigest = computed(() => {
    const weekly = this.report();
    const family = this.family();
    if (!weekly || !family) return '';
    const byId = new Map(family.children.map((child) => [child.child_id, child]));
    const parts = weekly.children.map((row) => {
      const child = byId.get(row.child_id);
      const lines = [`${row.name}: ${kidsPoints(row.total_points)} points this week.`];
      const best = [...row.growth_wheel].sort((a, b) => b.percent - a.percent)[0];
      if (best && best.percent > 0) lines.push(`Strongest area: ${best.label}.`);
      if (row.streak_days > 1) lines.push(`${row.streak_days}-day streak.`);
      if (child?.badges.length) lines.push(`Latest badge: ${child.badges[0].name}.`);
      return lines.join(' ');
    });
    return [`${family.name} · week of ${weekly.week_start}`, ...parts].join('\n\n');
  });

  newChildName = '';
  newChildAge: number | string | null = null;
  newChildGrade: number | string | null = null;
  newChildPin = '';
  newChildGoal: number | string | null = null;
  newChildSchool = false;
  editName = '';
  editAge: number | string | null = null;
  editGrade: number | string | null = null;
  editGoal: number | string | null = null;
  newRewardName = '';
  newRewardCost: number | string | null = 20;
  newRewardKind = 'screen_time';
  newRewardMax: number | string | null = null;
  examChildId = '';
  examSubject = '';
  examPercent: number | string | null = null;
  examDate = new Date().toISOString().slice(0, 10);
  templateChild = '';
  copyFrom = '';
  copyTo = '';

  constructor() {
    registerKidsIcons();
  }

  ngOnInit(): void {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const id = params.get('id') ?? '';
      if (id === this.competitionId()) return;
      this.competitionId.set(id);
      this.family.set(null);
      this.childMode.set(null);
      this.sheet.set(null);
      this.report.set(null);
      this.term.set(null);
      this.activeTab.set('family');
      const tab = this.route.snapshot.queryParamMap.get('tab') as KidsTab | null;
      void this.reload().then(() => {
        if (tab && this.familyNav().some((item) => item.key === tab)) this.selectTab(tab);
      });
    });
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const tab = params.get('tab') as KidsTab | null;
      if (tab && this.family() && !this.childMode() && this.familyNav().some((item) => item.key === tab)) {
        this.selectTab(tab);
      }
    });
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
      this.ensureProfiles();
      void this.loadCatalogue();
      await this.refresh();
      const term = this.family()?.term_prompt;
      this.termDismissed.set(
        !!term && localStorage.getItem(this.termKey(term)) === '1',
      );
      const school = this.family()?.school_prompt;
      this.schoolDismissed.set(!!school && localStorage.getItem(this.schoolKey(school.key)) === '1');
    } catch (err) {
      this.error.set(extractErrorMessage(err));
    } finally {
      this.loading.set(false);
    }
  }

  stringValue(event: Event): string {
    return String((event as CustomEvent<{ value: string | null | undefined }>).detail?.value ?? '');
  }

  childText(key: KidsString): string {
    return kidsText(this.childLanguage(), key);
  }

  async promptNewMeasureGroup(done: (key: string) => void): Promise<void> {
    const alert = await this.alerts.create({
      header: 'New measure group',
      inputs: [{ name: 'label', type: 'text', placeholder: 'e.g. Health', attributes: { maxlength: 80 } }],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Add', role: 'confirm' },
      ],
    });
    await alert.present();
    const result = await alert.onDidDismiss();
    if (result.role !== 'confirm') return;
    const label = String((result.data?.values as { label?: string } | undefined)?.label ?? '').trim();
    if (!label) return;
    let key = slugifyMeasureGroup(label) || 'group';
    const used = new Set(this.availableGroups().map((row) => row.key));
    if (used.has(key)) {
      let n = 2;
      while (used.has(`${key}-${n}`)) n += 1;
      key = `${key}-${n}`;
    }
    const groups = [...this.availableGroups(), { key, label }];
    this.availableGroups.set(groups);
    done(key);
    const id = this.competitionId();
    if (!id) return;
    const kids = { ...(this.family()?.settings ?? {}), categories: groups };
    const settings = {
      ...this.competitionSettings,
      measure_groups_enabled: true,
      measure_groups: groups,
      kids,
    };
    try {
      const updated = await firstValueFrom(this.api.updateCompetition(id, { settings_json: settings }));
      this.competitionSettings = { ...(updated.settings_json ?? settings) };
    } catch {
      // Local group still works for the measure being added.
    }
  }

  /** Reload everything on screen without the full-page spinner. */
  private async refresh(): Promise<void> {
    const id = this.competitionId();
    const none = { ticks: [] as KidsTick[], redemptions: [] as KidsRedemption[], recent: [] as KidsTick[] };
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
    this.recentTicks.set(approvals.recent ?? []);
    this.examBands.set(bands);
    if (this.focusRow() >= approvals.ticks.length) {
      this.focusRow.set(Math.max(0, approvals.ticks.length - 1));
    }
    if (!family.children.some((child) => child.child_id === this.examChildId)) {
      this.examChildId = family.children[0]?.child_id ?? '';
    }
    if (this.report()) void this.loadReport();
    if (this.term()) void this.loadTerm();
  }

  private async loadCatalogue(): Promise<void> {
    try {
      this.catalogue.set(await firstValueFrom(this.api.kidsCatalogue(this.competitionId())));
    } catch {
      this.catalogue.set(null);
    }
  }

  selectTab(tab: KidsTab): void {
    this.schoolReportOpen.set(false);
    this.activeTab.set(tab);
    if (tab === 'school') void this.sync();
    if (tab === 'report') this.showReport(this.reportView());
    if (tab === 'approvals') void this.sync();
  }

  closeSheet(): void {
    this.sheet.set(null);
    this.childErrors.set({});
  }

  // --- Child view -------------------------------------------------------------

  /** A child with a PIN unlocks their own view; without one a guardian opens it for them. */
  openChild(child: KidsDashboard): void {
    if (!child.has_pin) {
      if (!this.guardian()) {
        void this.notify(`Ask a parent to set a PIN for ${child.name}.`, 'warning');
        return;
      }
      this.enterChildMode({ id: child.child_id, name: child.name, token: null });
      return;
    }
    this.pinError.set('');
    this.pinPrompt.set({ child, purpose: 'unlock' });
  }

  promptPin(child: KidsDashboard): void {
    this.pinError.set('');
    this.pinPrompt.set({ child, purpose: 'set' });
  }

  lockDevice(child: KidsDashboard): void {
    this.closeSheet();
    this.pinError.set('');
    this.pinPrompt.set({ child, purpose: 'device' });
  }

  async pinEntered(prompt: PinPrompt, result: PinResult): Promise<void> {
    if (this.busy()) return;
    const id = this.competitionId();
    const child = prompt.child;
    this.busy.set(true);
    this.pinError.set('');
    try {
      if (prompt.purpose === 'set') {
        await firstValueFrom(this.api.kidsSetPin(id, child.child_id, result.pin, result.kind));
        this.pinPrompt.set(null);
        void this.notify(`PIN saved for ${child.name}.`);
        await this.refresh();
        return;
      }
      const device = prompt.purpose === 'device';
      const unlocked = await firstValueFrom(
        this.api.kidsUnlock(id, child.child_id, result.pin, device),
      );
      this.pinPrompt.set(null);
      if (device) {
        saveKidsSession({
          boardId: id,
          childId: child.child_id,
          name: child.name,
          token: unlocked.child_token,
          deviceLock: true,
          expiresAt: Date.now() + (unlocked.expires_in ?? 43200) * 1000,
        });
        await this.router.navigate(['/family', id, 'child'], { replaceUrl: true });
        this.auth.logout(false);
        return;
      }
      this.enterChildMode({ id: child.child_id, name: child.name, token: unlocked.child_token });
    } catch (err) {
      this.pinError.set(kidsFieldErrors(err)['pin'] || extractErrorMessage(err, 'That PIN did not match.'));
    } finally {
      this.busy.set(false);
    }
  }

  exitChildMode(): void {
    clearKidsSession();
    this.childMode.set(null);
    this.activeTab.set('family');
    // Tasks ticked and rewards asked for in the child view should show on the board straight away.
    void this.sync();
  }

  private enterChildMode(mode: ChildMode): void {
    this.childTab.set('dashboard');
    this.childLanguage.set('en');
    this.childMode.set(mode);
  }

  // --- Guardian actions -------------------------------------------------------

  private ensureProfiles(): void {
    // Kids boards only offer profiles strictly under 21 from this family.
    this.api.listProfiles({ underAge: 21 }).subscribe({
      next: (page) => this.profiles.set(page.results),
      error: () => this.profiles.set([]),
    });
  }

  openAddChild(): void {
    this.childErrors.set({});
    this.ensureProfiles();
    this.sheet.set('add-child');
  }

  profileBlocked(profile: ProfileSummary): boolean {
    return !!profile.is_demo || this.reservedProfileIds().has(profile.id);
  }

  childProfileNote(profile: ProfileSummary): string {
    if (profile.is_demo) return 'Demo profile — example only';
    if (this.reservedProfileIds().has(profile.id)) return 'Already on this board';
    return profile.email?.endsWith('@kids.fairmeasure.app')
      ? 'Kid profile'
      : profile.email || 'Fair Measure profile';
  }

  async addChildFromProfile(profile: ProfileSummary): Promise<void> {
    if (this.profileBlocked(profile) || this.busy()) return;
    await this.act(async () => {
      await firstValueFrom(this.api.kidsCreateChild(this.competitionId(), { user: profile.id }));
      this.profileQuery.set('');
      this.closeSheet();
      void this.notify(`${profile.display_name || profile.email} is on the family board.`);
    });
  }

  private validateChild(
    name: string,
    age: number | null,
    grade: number | null,
    goal: number | null,
    pin = '',
  ): Record<string, string> {
    const errors: Record<string, string> = {};
    if (!name) errors['name'] = "Enter the child's name.";
    else if (!/\p{L}/u.test(name)) errors['name'] = "Enter the child's name using letters.";
    if (age !== null && (!Number.isInteger(age) || age < 3 || age > 21)) {
      errors['age'] = 'Age must be a whole number from 3 to 21.';
    }
    if (grade !== null && (!Number.isInteger(grade) || grade < 0 || grade > 12)) {
      errors['grade'] = 'Grade must be between 0 and 12.';
    }
    if (pin && !/^[0-9]{4}$/.test(pin)) errors['pin'] = 'PIN must be exactly 4 digits.';
    if (goal !== null && (goal < 0 || goal > 1000)) {
      errors['weekly_goal'] = 'Weekly goal must be between 0 and 1000.';
    }
    return errors;
  }

  async addChild(): Promise<void> {
    const name = this.newChildName.trim();
    const age = this.toNumber(this.newChildAge);
    const grade = this.toNumber(this.newChildGrade);
    const goal = this.toNumber(this.newChildGoal);
    const pin = this.newChildPin.trim();
    const errors = this.validateChild(name, age, grade, goal, pin);
    this.childErrors.set(errors);
    if (Object.keys(errors).length || this.busy()) return;
    this.busy.set(true);
    try {
      await firstValueFrom(
        this.api.kidsCreateChild(this.competitionId(), {
          name,
          age,
          grade: grade == null ? '' : String(grade),
          pin,
          ...(goal == null ? {} : { weekly_goal: goal }),
          ...(this.newChildSchool ? { school_track: true } : {}),
        }),
      );
      this.newChildName = '';
      this.newChildAge = null;
      this.newChildGrade = null;
      this.newChildPin = '';
      this.newChildGoal = null;
      this.newChildSchool = false;
      this.closeSheet();
      this.ensureProfiles();
      void this.notify(`${name} has a profile and is on the family board.`);
      await this.refresh();
    } catch (err) {
      this.showChildError(err);
    } finally {
      this.busy.set(false);
    }
  }

  editChild(child: KidsDashboard): void {
    this.editingChild.set(child);
    this.editName = child.name;
    this.editAge = child.age ?? null;
    const grade = /\d+/.exec(child.grade ?? '');
    this.editGrade = grade ? Number(grade[0]) : null;
    this.editGoal = child.weekly_goal.auto ? null : Number(child.weekly_goal.target_points);
    this.childErrors.set({});
    this.sheet.set('child');
  }

  goalWarning(child: KidsDashboard): string {
    const goal = this.toNumber(this.editGoal);
    const income = Number(child.expected_income || 0);
    if (goal === null || goal <= 0 || income <= 0) return '';
    if (goal < income * 0.3) return 'That is quite low for these measures.';
    if (goal > income) return 'That is more than these measures can earn in a week.';
    return '';
  }

  async saveChild(child: KidsDashboard): Promise<void> {
    const name = this.editName.trim();
    const age = this.toNumber(this.editAge);
    const grade = this.toNumber(this.editGrade);
    const goal = this.toNumber(this.editGoal);
    const errors = this.validateChild(name, age, grade, goal);
    this.childErrors.set(errors);
    if (Object.keys(errors).length || this.busy()) return;
    this.busy.set(true);
    try {
      await firstValueFrom(
        this.api.kidsUpdateChild(this.competitionId(), child.child_id, {
          name,
          age,
          grade: grade == null ? '' : String(grade),
          weekly_goal: goal,
        }),
      );
      this.closeSheet();
      void this.notify(`${name}'s details are saved.`);
      await this.refresh();
    } catch (err) {
      this.showChildError(err);
    } finally {
      this.busy.set(false);
    }
  }

  private showChildError(err: unknown): void {
    const fields = kidsFieldErrors(err);
    this.childErrors.set(fields);
    const known = ['name', 'age', 'grade', 'pin', 'weekly_goal'];
    if (!known.some((key) => fields[key])) void this.notify(extractErrorMessage(err), 'danger');
  }

  async chooseBand(band: string): Promise<void> {
    await this.act(async () => {
      await firstValueFrom(this.api.kidsBootstrap(this.competitionId(), band));
      await this.loadCatalogue();
    });
  }

  async approveTick(tickId: string): Promise<void> {
    await this.act(async () => {
      const result = await firstValueFrom(this.api.kidsApproveTick(this.competitionId(), tickId));
      this.confirmToParent(result.tick.child_name, result.celebrate);
    });
  }

  async approveAll(): Promise<void> {
    await this.act(async () => {
      const result = await firstValueFrom(this.api.kidsApproveAll(this.competitionId()));
      const extra = result.failed.length ? ` ${result.failed.length} still need a look.` : '';
      void this.notify(`${result.approved} approved · +${kidsPoints(result.awarded)} pts.${extra}`);
    });
  }

  async rejectTick(tick: KidsTick): Promise<void> {
    const reason = await this.askReason(
      `Not yet for ${tick.child_name}?`,
      `${tick.child_name} will see this reason.`,
      'e.g. the dishes are still wet',
      'Send back',
    );
    if (reason === null) return;
    await this.act(() => firstValueFrom(this.api.kidsRejectTick(this.competitionId(), tick.id, reason)));
  }

  async retractTick(tick: KidsTick): Promise<void> {
    const reason = await this.askReason(
      `Undo ${tick.category_name}?`,
      `${tick.child_name} will see why these points were taken back.`,
      'Reason (required)',
      'Undo award',
    );
    if (reason === null) return;
    if (!reason) {
      void this.notify('Add a reason to undo an award.', 'warning');
      return;
    }
    await this.act(() => firstValueFrom(this.api.kidsRetractTick(this.competitionId(), tick.id, reason)));
  }

  private async askReason(header: string, message: string, placeholder: string, confirm: string) {
    const alert = await this.alerts.create({
      header,
      message,
      inputs: [{ name: 'reason', type: 'text', placeholder, attributes: { maxlength: 280 } }],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: confirm, role: 'confirm' },
      ],
    });
    await alert.present();
    const { role, data } = await alert.onDidDismiss();
    if (role !== 'confirm') return null;
    return String(data?.values?.reason ?? '').trim();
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

  onKey(event: KeyboardEvent): void {
    if (this.activeTab() !== 'approvals' || this.childMode() || this.sheet() || this.pinPrompt()) return;
    // Ionic keeps visited pages alive in the background.
    if (!this.router.url.startsWith(`/tabs/family/${this.competitionId()}`)) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, ion-alert, [contenteditable]')) return;
    if (document.querySelector('ion-alert')) return;
    const ticks = this.pendingTicks();
    if (!ticks.length) return;
    const index = Math.min(this.focusRow(), ticks.length - 1);
    const key = event.key.toLowerCase();
    if (key === 'arrowdown' || key === 'arrowup') {
      event.preventDefault();
      const next = index + (key === 'arrowdown' ? 1 : -1);
      this.focusRow.set(Math.min(Math.max(next, 0), ticks.length - 1));
    } else if (key === 'a') {
      event.preventDefault();
      void this.approveTick(ticks[index].id);
    } else if (key === 'r') {
      event.preventDefault();
      void this.rejectTick(ticks[index]);
    }
  }

  async enablePush(): Promise<void> {
    const message = await this.push.enable();
    if (message) void this.notify(message, this.push.enabled() ? 'success' : 'warning');
  }

  openMeasure(measure: KidsMeasure | null): void {
    this.editingMeasure.set(measure);
    this.sheet.set('measure');
  }

  async measureSaved(): Promise<void> {
    this.closeSheet();
    void this.notify('Measure saved.');
    await this.sync();
  }

  async awardWitnessed(measure: KidsMeasure): Promise<void> {
    const children = (this.family()?.children ?? []).filter(
      (child) => !measure.child_ids || measure.child_ids.includes(child.child_id),
    );
    if (!children.length) return;
    const alert = await this.alerts.create({
      header: `Award ${measure.name}`,
      message: 'Who did you see doing this?',
      inputs: children.map((child, index) => ({
        type: 'radio' as const,
        label: child.name,
        value: child.child_id,
        checked: index === 0,
      })),
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Award', role: 'confirm' },
      ],
    });
    await alert.present();
    const { role, data } = await alert.onDidDismiss();
    if (role !== 'confirm' || !data?.values) return;
    const comment = await this.alerts.create({
      header: 'Add a comment',
      message: measure.name,
      inputs: [{ name: 'note', type: 'textarea', placeholder: 'Optional', attributes: { maxlength: 140 } }],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Award', role: 'confirm' },
      ],
    });
    await comment.present();
    const said = await comment.onDidDismiss();
    if (said.role !== 'confirm') return;
    await this.act(async () => {
      const tick = await firstValueFrom(
        this.api.kidsTick(this.competitionId(), {
          category_id: measure.id,
          note: String(said.data?.values?.note ?? '').trim(),
          child_id: String(data.values),
          witnessed: true,
        }),
      );
      void this.notify(`${tick.child_name} earned +${kidsPoints(tick.points)} pts.`);
    });
  }

  async copyMeasure(measureId: string): Promise<void> {
    await this.act(() => firstValueFrom(this.api.kidsCopyMeasure(this.competitionId(), measureId)));
  }

  async archiveMeasure(measure: KidsMeasure): Promise<void> {
    const alert = await this.alerts.create({
      header: `Delete ${measure.name}?`,
      message: 'This measure will no longer be available to tick.',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Delete', role: 'destructive' },
      ],
    });
    await alert.present();
    if ((await alert.onDidDismiss()).role !== 'destructive') return;
    await this.act(() =>
      firstValueFrom(this.api.kidsArchiveMeasure(this.competitionId(), measure.meta_id, true)),
    );
  }

  templateSummary(rows: { label: string }[]): string {
    return rows.map((row) => row.label).join(' · ');
  }

  hasMeasure(code: string): boolean {
    return this.measures().some((measure) => measure.code === code);
  }

  async addTemplate(key: string, label: string): Promise<void> {
    await this.act(async () => {
      await firstValueFrom(
        this.api.kidsAddFromCatalogue(this.competitionId(), {
          template: key,
          ...(this.templateChild ? { child_ids: [this.templateChild] } : {}),
        }),
      );
      void this.notify(`${label} added.`);
    });
  }

  async addIdea(key: string, label: string): Promise<void> {
    await this.act(async () => {
      await firstValueFrom(
        this.api.kidsAddFromCatalogue(this.competitionId(), {
          keys: [key],
          ...(this.templateChild ? { child_ids: [this.templateChild] } : {}),
        }),
      );
      void this.notify(`${label} added.`);
    });
  }

  async duplicateMeasures(): Promise<void> {
    await this.act(async () => {
      const result = await firstValueFrom(
        this.api.kidsDuplicateMeasures(this.competitionId(), this.copyFrom, this.copyTo),
      );
      void this.notify(
        result.copied ? `${result.copied} measures copied.` : 'They already share every measure.',
      );
    });
  }

  async addRewardIdea(idea: KidsRewardIdea): Promise<void> {
    await this.act(() =>
      firstValueFrom(
        this.api.kidsCreateReward(this.competitionId(), {
          name: idea.name,
          cost: idea.cost,
          kind: idea.kind,
          max_per_week: idea.max_per_week,
        }),
      ),
    );
  }

  async addReward(): Promise<void> {
    const name = this.newRewardName.trim();
    const cost = this.toNumber(this.newRewardCost);
    if (!name || cost === null) return;
    await this.act(async () => {
      await firstValueFrom(
        this.api.kidsCreateReward(this.competitionId(), {
          name,
          cost,
          kind: this.newRewardKind,
          max_per_week: this.toNumber(this.newRewardMax),
        }),
      );
      this.newRewardName = '';
      this.newRewardMax = null;
    });
  }

  async hideReward(reward: KidsReward): Promise<void> {
    await this.act(() =>
      firstValueFrom(this.api.kidsUpdateReward(this.competitionId(), reward.id, { active: false })),
    );
  }

  weeks(cost: string | number | null): string {
    return cost == null || cost === '' ? '' : kidsWeeksLine(cost, this.family()?.board_income);
  }

  bigReward(): boolean {
    const income = Number(this.family()?.board_income || 0);
    return income > 0 && Number(this.newRewardCost || 0) > income * 3;
  }

  openExam(): void {
    this.activeTab.set('measures');
    this.measuresView.set('exam');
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
          ...(this.examDate ? { taken_on: this.examDate } : {}),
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

  showReport(view: ReportView): void {
    this.reportView.set(view);
    if (view === 'term') void this.loadTerm();
    else void this.loadReport();
  }

  openTerm(): void {
    this.activeTab.set('report');
    this.showReport('term');
  }

  dismissTerm(): void {
    const term = this.family()?.term_prompt;
    if (term) localStorage.setItem(this.termKey(term), '1');
    this.termDismissed.set(true);
  }

  openSchoolReport(): void {
    this.selectTab('school');
    this.schoolReportOpen.set(true);
  }

  dismissSchool(): void {
    const prompt = this.family()?.school_prompt;
    if (prompt) localStorage.setItem(this.schoolKey(prompt.key), '1');
    this.schoolDismissed.set(true);
  }

  private schoolKey(term: string): string {
    return `fm.kids.school.${this.competitionId()}.${term}`;
  }

  private termKey(term: number): string {
    return `fm.kids.term.${this.competitionId()}.${new Date().getFullYear()}.${term}`;
  }

  async loadReport(): Promise<void> {
    try {
      this.report.set(await firstValueFrom(this.api.kidsWeeklyReport(this.competitionId())));
    } catch (err) {
      void this.notify(extractErrorMessage(err, 'Could not load the weekly report.'), 'danger');
    }
  }

  async loadTerm(): Promise<void> {
    try {
      this.term.set(await firstValueFrom(this.api.kidsTermReport(this.competitionId())));
    } catch (err) {
      void this.notify(extractErrorMessage(err, 'Could not load the term report.'), 'danger');
    }
  }

  async shareWeek(weekly: KidsWeeklyReport, row: KidsWeeklyReport['children'][number]): Promise<void> {
    const lines = [`${row.level.label} · ${row.streak_days} day streak`];
    if (this.goalTarget(row.weekly_goal) > 0) {
      lines.push(
        `Weekly goal: ${kidsPoints(row.weekly_goal.earned_points)} / ${kidsPoints(row.weekly_goal.target_points)}`,
      );
    }
    await shareKidsCard({
      title: 'My week',
      subtitle: `${weekly.week_start} to ${weekly.week_end}`,
      name: row.name,
      total: row.total_points,
      slices: row.growth_wheel,
      lines,
    });
  }

  async shareTerm(report: KidsTermReport, row: KidsTermReport['children'][number]): Promise<void> {
    await shareKidsCard({
      title: report.label,
      subtitle: `${report.term_start} to ${report.term_end}`,
      name: row.name,
      total: row.total_points,
      slices: row.growth_wheel,
      lines: row.marks.map((mark) => `${mark.subject}: ${mark.percent}%`),
    });
  }

  async shareDigest(): Promise<void> {
    const text = this.carerDigest();
    try {
      if (navigator.share) {
        await navigator.share({ text });
        return;
      }
      await navigator.clipboard.writeText(text);
      void this.notify('Digest copied. Paste it into WhatsApp.');
    } catch {
      // Sharing was cancelled.
    }
  }

  // --- Template helpers -------------------------------------------------------

  points(value: string | number): string {
    return kidsPoints(value);
  }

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
    return KIDS_FREQUENCIES[frequency] ?? frequency;
  }

  ago(iso: string): string {
    return kidsTimeAgo(iso);
  }

  repeatLabel(tick: KidsTick): string {
    const n = tick.ordinal_today ?? 1;
    return n > 1 ? `${kidsOrdinal(n)} today` : '';
  }

  childNames(ids: string[]): string {
    const names = (this.family()?.children ?? [])
      .filter((child) => ids.includes(child.child_id))
      .map((child) => child.name);
    return names.join(', ') || 'nobody';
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
  async sync(): Promise<void> {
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

  private confirmToParent(name: string, celebrate: KidsCelebrate): void {
    let message = `${name} earned +${kidsPoints(celebrate.awarded)} pts.`;
    if (celebrate.level_up) message += ` Level up: ${celebrate.level.label}!`;
    else if (celebrate.badges.length) message += ` New badge: ${celebrate.badges[0].name}.`;
    void this.notify(message);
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
