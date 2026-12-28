import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import {
  AbstractControl,
  FormBuilder,
  FormsModule,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { IonButton, IonButtons, IonCheckbox, IonContent, IonFooter, IonHeader, IonIcon, IonInput, IonItem, IonLabel, IonList, IonSelect, IonSelectOption, IonSpinner, IonTextarea, IonTitle, IonToggle, IonToolbar, AlertController, NavController, IonBackButton } from '@ionic/angular/standalone';

import { KIDS_BANDS } from '../../core/kids-ui';
import { ApiService } from '../../core/api.service';
import { ENTRY_POINT_KEY } from '../../core/funnel.service';
import { competitionTabCommands } from '../../core/competition-id.guard';
import { COMMERCIAL, randAmount } from '../../core/commercial';
import { extractErrorMessage } from '../../core/error-message';
import { PaystackService } from '../../core/paystack.service';
import type { ScoutingCatalog } from '../../core/scouting.models';
import { ScoutingService, scoutingSportFor } from '../../core/scouting.service';
import type { CompetitionFormat, Preset, PresetKind } from '../../core/models';
import {
  isPointsPreset,
  NEW_MEASURE_GROUP_VALUE,
  kpiGroupLabel,
  presetUsesMeasureGroups,
  seedMeasureGroupsForPreset,
  slugifyMeasureGroup,
  type MeasureGroupOption,
} from '../../core/models';
import { CommercialNoteComponent } from '../../shared/commercial-note.component';
import {
  saveCreateFixturePlan,
  type CreateFixturePlanMode,
} from '../../core/fixture-plan';
import { ReleasesService } from '../../core/releases.service';

import { BackHrefPipe } from '../../shared/back-href.pipe';

type StepKey = 'sport' | 'name' | 'format' | 'points' | 'dates' | 'fixtures' | 'visibility' | 'review';
type CreateView = 'overview' | StepKey;

const STEPS: Array<{ key: StepKey; label: string; icon: string; description: string }> = [
  {
    key: 'sport',
    label: 'Sport',
    icon: 'trophy-outline',
    description: 'Choose the sport or workplace board and how scoring works.',
  },
  {
    key: 'name',
    label: 'Name',
    icon: 'text-outline',
    description: 'Give the competition a name people will recognise.',
  },
  {
    key: 'format',
    label: 'Format',
    icon: 'podium-outline',
    description: 'Pick the structure: league, cup, points board, or who takes part.',
  },
  {
    key: 'points',
    label: 'Points',
    icon: 'ribbon-outline',
    description: 'Set table points for a win, draw and loss, and any bonuses.',
  },
  {
    key: 'dates',
    label: 'Dates',
    icon: 'calendar-outline',
    description: 'Optional start and end dates for the season.',
  },
  {
    key: 'fixtures',
    label: 'Fixtures',
    icon: 'calendar-number-outline',
    description: 'Choose match days and kick-off, or leave fixtures for later.',
  },
  {
    key: 'visibility',
    label: 'Visibility',
    icon: 'eye-outline',
    description: 'Public or private, landing placement, and scouting.',
  },
  {
    key: 'review',
    label: 'Review',
    icon: 'checkmark-circle-outline',
    description: 'Check everything once, then create the competition.',
  },
];

interface CreateCheck {
  key: StepKey;
  label: string;
  description: string;
  status: string;
  done: boolean;
  icon: string;
}

type EntrantType = 'team' | 'individual' | 'pair' | 'combination';

const ENTRANT_OPTIONS: Array<{
  value: EntrantType;
  label: string;
  icon: string;
  versus: string;
  points: string;
}> = [
  {
    value: 'team',
    label: 'Teams',
    icon: 'people-outline',
    versus: 'Teams play each other. Players join a team, and each event names the player.',
    points: 'Teams collect points. Players join a team, and points can name the player.',
  },
  {
    value: 'individual',
    label: 'Individuals',
    icon: 'person-outline',
    versus: 'One person plays another. Each entrant is a single player with their own profile.',
    points: 'Each person collects their own points on their own profile.',
  },
  {
    value: 'pair',
    label: 'Pairs',
    icon: 'people-circle-outline',
    versus: 'Two people play as one side, as in doubles. Each pair is a named entrant.',
    points: 'Two people collect points together as one named entrant.',
  },
  {
    value: 'combination',
    label: 'Horse and rider',
    icon: 'paw-outline',
    versus: 'A rider and a horse enter together as one combination.',
    points: 'A rider and a horse collect points together as one combination.',
  }];

const ENTRANT_LABELS: Record<EntrantType, string> = {
  team: 'Teams',
  individual: 'Individuals',
  pair: 'Pairs',
  combination: 'Horse and rider combinations',
};

/** The furthest a competition can start ahead, and the longest it can run. */
const MAX_DAYS_AHEAD = 365;

interface FormatOption {
  value: CompetitionFormat;
  label: string;
  blurb: string;
  icon: string;
  /** League season that ends with a table playoff. */
  playoffs?: boolean;
}

interface ScoringDraft {
  key: number;
  name: string;
  description: string;
  points: string;
  /** Optional rule; blank means unlimited (original scoring). */
  max_points_per_award: string;
  affects_score: boolean;
  code: string;
  measure_group: string;
}

interface FamilyCard {
  key: string;
  label: string;
  icon?: string;
  caption: string;
  presets: Preset[];
}

const WEEKDAYS = [
  { value: 0, label: 'Mon' },
  { value: 1, label: 'Tue' },
  { value: 2, label: 'Wed' },
  { value: 3, label: 'Thu' },
  { value: 4, label: 'Fri' },
  { value: 5, label: 'Sat' },
  { value: 6, label: 'Sun' }];

const TIMEZONES = [
  'Africa/Cairo',
  'Africa/Johannesburg',
  'Africa/Lagos',
  'Africa/Nairobi',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/New_York',
  'America/Sao_Paulo',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
  'Europe/Amsterdam',
  'Europe/Berlin',
  'Europe/London',
  'Europe/Paris',
  'Pacific/Auckland',
  'UTC'];

function isoDay(base: Date, days = 0): string {
  const day = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

function addDays(iso: string, days: number): string {
  const [year, month, date] = iso.split('-').map(Number);
  return isoDay(new Date(year, month - 1, date), days);
}

/** No date before today, and no start more than a year away. */
function withinWindow(latest: string | null) {
  return (control: AbstractControl): ValidationErrors | null => {
    const value = control.value as string;
    if (!value) return null;
    if (value < isoDay(new Date())) return { pastDate: true };
    if (latest && value > latest) return { tooFar: true };
    return null;
  };
}

function datesInOrder(group: AbstractControl): ValidationErrors | null {
  const starts = group.get('starts_on')?.value as string;
  const ends = group.get('ends_on')?.value as string;
  if (!ends) return null;
  if (starts && ends < starts) return { dateOrder: true };
  if (ends > addDays(starts || isoDay(new Date()), MAX_DAYS_AHEAD)) return { tooLong: true };
  return null;
}

function localTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function presetKind(preset: Preset): PresetKind {
  if (preset.kind) return preset.kind;
  if (preset.key === 'custom') return 'custom';
  return 'sport';
}

@Component({
  selector: 'fm-competition-create',
  standalone: true,
  imports: [BackHrefPipe, IonBackButton, 
    FormsModule,
    ReactiveFormsModule,
    NgTemplateOutlet,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons, IonContent,
    IonFooter,
    IonList,
    IonItem,
    IonLabel,
    IonInput,
    IonTextarea,
    IonSelect,
    IonSelectOption,
    IonCheckbox,
    IonToggle,
    IonButton,
    IonIcon,
    IonSpinner,
    CommercialNoteComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './competition-create.page.scss',
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button [defaultHref]="'/tabs/competitions' | backHref" />
        </ion-buttons>
        <ion-title>New competition</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <div class="create-shell has-side">
        <nav class="create-side" aria-label="Create competition steps">
          <button
            type="button"
            class="side-link"
            [class.on]="step() === 'overview'"
            [attr.aria-current]="step() === 'overview' ? 'step' : null"
            (click)="showOverview()"
          >
            <span class="num overview">·</span>
            <span>Overview</span>
          </button>
          <p class="side-label">Steps</p>
          @for (item of visibleSteps(); track item.key; let i = $index) {
            <button
              type="button"
              class="side-link"
              [attr.data-step]="item.key"
              [class.on]="step() === item.key"
              [class.done]="stepDone(item.key)"
              [attr.aria-current]="step() === item.key ? 'step' : null"
              (click)="goTo(item.key)"
            >
              <span class="num">{{ i + 1 }}</span>
              <span>{{ item.label }}</span>
            </button>
          }
        </nav>
        <div class="create-main">
      <form [formGroup]="form" (ngSubmit)="onFormSubmit()" novalidate>
        @if (step() === 'overview') {
          <div class="checklist">
            <p class="group-label">Required</p>
            @for (row of overviewRows(); track row.key) {
              <button type="button" class="check-row" (click)="goTo(row.key)">
                <ion-icon [name]="row.icon" aria-hidden="true" />
                <span class="copy">
                  <strong>{{ row.label }}</strong>
                  <small class="description">{{ row.description }}</small>
                  <small class="status">{{ row.status }}</small>
                </span>
                @if (row.done) {
                  <ion-icon class="tick" name="checkmark-circle" aria-label="Done" />
                } @else {
                  <ion-icon class="open-mark" name="ellipse-outline" aria-hidden="true" />
                }
                <ion-icon class="chevron" name="chevron-forward-outline" aria-hidden="true" />
              </button>
            }
          </div>
        } @else {
          <button type="button" class="back-to-list mobile-only" (click)="showOverview()">
            Overview
          </button>
        @switch (step()) {
          @case ('sport') {
            @if (demoPreset(); as demo) {
              @if (showDemoSection()) {
                <div class="demo-start fm-card">
                  <ion-icon name="play-circle-outline" aria-hidden="true" />
                  <div class="demo-copy">
                    <strong>Just exploring? Start with a demo</strong>
                    <p>
                      One tap builds a {{ demo.family_label || demo.label }} league with 16 teams and
                      a season scheduled automatically: results already in, a match live right now,
                      a cup and scouting (Fantasy when that release is on). It deletes itself after an hour.
                    </p>
                  </div>
                  <ion-button
                    type="button"
                    expand="block"
                    [disabled]="saving()"
                    (click)="createDemo()"
                  >
                    @if (saving() && fillSample() && demoSeason() === 'live') {
                      <ion-spinner name="crescent" />
                    } @else {
                      Create a {{ demo.family_label || demo.label }} demo
                    }
                  </ion-button>
                  <div class="demo-finished">
                    <p>
                      <strong>Or see a season that has ended.</strong>
                      Every match played and the final table in, so you can start the next season.
                    </p>
                    <ion-button
                      type="button"
                      expand="block"
                      fill="outline"
                      [disabled]="saving()"
                      (click)="createDemo('finished')"
                    >
                      @if (saving() && fillSample() && demoSeason() === 'finished') {
                        <ion-spinner name="crescent" />
                      } @else {
                        <ion-icon slot="start" name="calendar-outline" aria-hidden="true" />
                        Finished season example
                      }
                    </ion-button>
                  </div>
                  <button type="button" class="demo-hide" (click)="showDemoSection.set(false)">
                    Hide demos
                  </button>
                </div>
                <p class="hint or">Or set up your own competition:</p>
              } @else {
                <button type="button" class="demo-request" (click)="showDemoSection.set(true)">
                  Just exploring? Show demos
                </button>
              }
            }
            <h3 class="fm-section-title">What are you running?</h3>
            <p class="hint">
              Open a group, then pick a competition. Sports are split into Ball, Racket and the rest;
              Workplace KPI has scoring and full-challenge variants under Work.
            </p>

            @if (focused()) {
              <p class="hint">Tap {{ activePreset()?.family_label || activePreset()?.label || 'it' }} again to hide its scoring and see every option.</p>
            }

            @if (!focused()) {
              <ion-list inset="true" class="find-sport">
                <ion-item>
                  <ion-input
                    label="Find a competition"
                    labelPlacement="stacked"
                    placeholder="Soccer, KPI, Kids, clean-up"
                    [value]="sportQuery()"
                    (ionInput)="sportQuery.set(stringValue($event))"
                  />
                </ion-item>
              </ion-list>
            }

            @for (group of shownCatalogGroups(); track group.key) {
              @if (!focused()) {
                <button
                  type="button"
                  class="group-toggle"
                  [class.open]="groupOpen(group.key)"
                  [attr.aria-expanded]="groupOpen(group.key)"
                  (click)="toggleGroup(group.key)"
                >
                  <span>{{ group.label }}</span>
                  <span class="count">{{ familyCards(group.presets).length }}</span>
                  <ion-icon name="chevron-forward-outline" aria-hidden="true" />
                </button>
              }
              @if (focused() || groupOpen(group.key)) {
                <div class="presets fm-stagger">
                  @for (card of familyCards(group.presets); track card.key) {
                    <button
                      type="button"
                      class="preset"
                      [class.selected]="familySelected(card)"
                      [attr.aria-pressed]="familySelected(card)"
                      (click)="tapFamily(card)"
                    >
                      <ion-icon [name]="presetIcon(card.presets[0])" aria-hidden="true" />
                      <span>{{ card.label }}</span>
                      <small>{{ card.caption }}</small>
                    </button>
                    @if (familySelected(card)) {
                      <div id="create-scoring-panel" class="inline-scoring">
                        @if (card.presets.length > 1) {
                          <div class="variant-chips">
                            @for (preset of card.presets; track preset.key) {
                              <button
                                type="button"
                                class="chip"
                                [class.selected]="selectedPreset() === preset.key"
                                (click)="selectVariant(preset.key, $event)"
                              >
                                {{ preset.variant_label || preset.label }}
                              </button>
                            }
                          </div>
                          @if (activePreset()?.description; as summary) {
                            <p class="variant-summary">{{ firstSentence(summary) }}</p>
                          }
                        }
                        <ng-container *ngTemplateOutlet="scoringPanel" />
                      </div>
                    }
                  }
                </div>
              }
            }

            @if (!focused() && sportQuery() && !shownCatalogGroups().length) {
              <p class="hint">No competition matches that.</p>
            }

            <ng-template #scoringPanel>
              @if (showTypeLabel()) {
                <ion-list inset="true">
                  <ion-item>
                    <ion-input
                      label="What is it?"
                      labelPlacement="stacked"
                      formControlName="sport"
                      [placeholder]="typePlaceholder()"
                      maxlength="80"
                    />
                  </ion-item>
                </ion-list>
              }

              @if (isCustom()) {
                <h3 id="create-scoring-kind" class="fm-section-title">How scoring works</h3>
                <p class="hint">
                  Pick prescribed criteria (with names and descriptions), voting, or both.
                  You choose VS matches vs a points board on the next step.
                </p>
                <div class="formats scoring-kinds">
                  <button
                    type="button"
                    class="format"
                    [class.selected]="customScoringKind() === 'prescribed'"
                    (click)="setCustomScoringKind('prescribed')"
                  >
                    <ion-icon name="create-outline" aria-hidden="true" />
                    <div>
                      <strong>Prescribed criteria</strong>
                      <p>Name each criterion, describe what the points mean, and set how many points one unit is worth. Admins or scorers enter the totals.</p>
                    </div>
                    @if (customScoringKind() === 'prescribed') {
                      <ion-icon name="checkmark-outline" class="tick" aria-hidden="true" />
                    }
                  </button>
                  <button
                    type="button"
                    class="format"
                    [class.selected]="customScoringKind() === 'voting'"
                    (click)="setCustomScoringKind('voting')"
                  >
                    <ion-icon name="people-circle-outline" aria-hidden="true" />
                    <div>
                      <strong>Vote only</strong>
                      <p>
                        Each person gets the number of votes you set below, casts them once across entrants,
                        then cannot vote again. The table is the vote count.
                      </p>
                    </div>
                    @if (customScoringKind() === 'voting') {
                      <ion-icon name="checkmark-outline" class="tick" aria-hidden="true" />
                    }
                  </button>
                  <button
                    type="button"
                    class="format"
                    [class.selected]="customScoringKind() === 'both'"
                    (click)="setCustomScoringKind('both')"
                  >
                    <ion-icon name="git-merge-outline" aria-hidden="true" />
                    <div>
                      <strong>Criteria + voting</strong>
                      <p>Keep prescribed criteria and point weights, and also open voting rounds that award those points.</p>
                    </div>
                    @if (customScoringKind() === 'both') {
                      <ion-icon name="checkmark-outline" class="tick" aria-hidden="true" />
                    }
                  </button>
                </div>

                <h3 id="create-criteria" class="fm-section-title">
                  {{ customScoringKind() === 'voting' ? 'Ballot label' : 'Scoring criteria' }}
                </h3>
                <p class="hint">
                  @if (customScoringKind() === 'voting') {
                    Name what this vote is for (optional extras if you open more than one ballot later). One ballot per person for the whole competition.
                  } @else if (customScoringKind() === 'both') {
                    Define each criterion’s name, description, and points per unit. Voting rounds award those same points.
                  } @else {
                    Each criterion needs a name, what the points mean, and how many points one unit is worth.
                  }
                </p>
              } @else {
                <h3 class="fm-section-title">{{ pointsTable() ? 'Scoring criteria' : 'Scoring' }}</h3>
                <p class="hint">
                  @if (scoringLocked()) {
                    Official scoring is fixed. These categories and point values
                    cannot be changed after the competition is created.
                  } @else if (selectedPreset() === 'clean_and_proud') {
                    Each row is a measure for the challenge. Change the name, the points,
                    or how it is scored. Add or remove rows the same way as a family board.
                  } @else if (selectedPreset() === 'kpi' || selectedPreset() === 'workplace_kpi') {
                    Seeded staff measures start at 1 per unit with Out of 10. Edit any
                    name, points, Out of, or description; remove what you do not need, or
                    add your own below.
                  } @else if (pointsTable()) {
                    Each row is a scoring criterion. The table accumulates what people
                    achieve on it. Leave “per unit” at 1 to add the number they enter.
                  } @else {
                    Each row is a scoring type: a name, what it means, and how many
                    points it is worth. Turn off “counts toward the score” to record
                    something without changing the total.
                  }
                </p>
              }

              @if (scoringLocked()) {
                @if (activePreset()?.result_type) {
                  <p class="hint">
                    Results are recorded on an event sheet after the competition is created.
                    Officials confirm each result. These rules cannot be edited.
                  </p>
                }
                @if (isScrabbleWordsPreset()) {
                  <ion-list inset="true">
                    <ion-item>
                      <ion-select
                        label="Dictionary"
                        labelPlacement="stacked"
                        interface="popover"
                        [value]="scrabbleDictionary()"
                        (ionChange)="scrabbleDictionary.set($any($event.detail.value))"
                      >
                        @for (row of scrabbleDictionaries(); track row.key) {
                          <ion-select-option [value]="row.key">{{ row.label }}</ion-select-option>
                        }
                      </ion-select>
                    </ion-item>
                  </ion-list>
                  <p class="hint">
                    Preferred list for local spellings. Missing words are also checked against an online English dictionary. You can change this later in setup.
                  </p>
                }
                <div class="scoring-list">
                  @for (row of scoringDrafts(); track row.key) {
                  <div class="score-row locked fm-card">
                    <div class="score-line">
                      <strong>{{ row.name }}</strong>
                      <span class="pts" [class.muted]="!row.affects_score">
                        {{ row.points }} {{ pointsTable() ? 'per unit' : 'pts' }}{{ row.affects_score ? '' : ' · recorded only' }}
                      </span>
                    </div>
                    @if (row.description) {
                      <p>{{ row.description }}</p>
                    }
                  </div>
                  }
                </div>
              } @else {
              @if (canManageMeasureGroups()) {
                <div class="measure-groups-panel">
                  <div class="measure-groups-toggle">
                    <div>
                      <strong>Measure groups</strong>
                      <p class="hint">
                        @if (isCustom()) {
                          Optional on a custom board. Group related criteria for standings analysis,
                          or leave off for a flat list.
                        } @else {
                          Group related measures for standings and setup. Turn off to keep a flat list.
                        }
                      </p>
                    </div>
                    <ion-toggle
                      [checked]="measureGroupsOn()"
                      (ionChange)="setMeasureGroupsOn(!!$any($event).detail.checked)"
                      aria-label="Use measure groups"
                    />
                  </div>
                  @if (measureGroupsOn()) {
                    <ul class="measure-groups-list">
                      @for (group of managedMeasureGroups(); track group.key) {
                        <li>
                          <ion-input
                            [value]="group.label"
                            label="Group name"
                            labelPlacement="stacked"
                            maxlength="80"
                            (ionInput)="renameMeasureGroup(group.key, stringValue($event))"
                          />
                          <ion-button
                            fill="clear"
                            color="danger"
                            size="small"
                            type="button"
                            [disabled]="managedMeasureGroups().length <= 1"
                            (click)="confirmRemoveMeasureGroup(group.key)"
                            [attr.aria-label]="'Delete ' + group.label"
                          >
                            <ion-icon slot="icon-only" name="trash-outline" aria-hidden="true" />
                          </ion-button>
                        </li>
                      }
                    </ul>
                    <ion-button fill="outline" size="small" type="button" (click)="promptNewMeasureGroup()">
                      <ion-icon slot="start" name="add-outline" />
                      Add group
                    </ion-button>
                  }
                </div>
              }
              <div class="scoring-list">
                @for (row of scoringDrafts(); track row.key) {
                  <div class="score-row fm-card">
                    <div class="score-head">
                      <ion-input
                        [label]="pointsTable() || isCustom() ? 'Criterion' : 'Name'"
                        labelPlacement="stacked"
                        [value]="row.name"
                        [placeholder]="pointsTable() || isCustom() ? 'e.g. Sales closed' : 'e.g. Try'"
                        maxlength="120"
                        (ionInput)="patchDraft(row.key, { name: stringValue($event) })"
                      />
                      @if (!(pointsByVoting() && accumulateAsVoteCount())) {
                        <ion-input
                          class="points"
                          [label]="pointsTable() ? 'Per unit' : 'Points'"
                          labelPlacement="stacked"
                          type="number"
                          inputmode="decimal"
                          [value]="row.points"
                          (ionInput)="patchDraft(row.key, { points: stringValue($event) })"
                        />
                      } @else {
                        <span class="pts muted">1 vote each</span>
                      }
                      <ion-button
                        fill="clear"
                        color="danger"
                        size="small"
                        type="button"
                        [disabled]="scoringDrafts().length === 1 && !row.name.trim() && !row.description.trim()"
                        (click)="confirmRemoveDraft(row.key)"
                      >
                        <ion-icon
                          slot="icon-only"
                          name="trash-outline"
                          [attr.aria-label]="pointsTable() ? 'Remove criterion' : 'Remove scoring type'"
                        />
                      </ion-button>
                    </div>
                    @if (showsMeasureGroups()) {
                      <ion-select
                        label="Group"
                        labelPlacement="stacked"
                        [value]="row.measure_group || defaultMeasureGroup()"
                        interface="popover"
                        (ionChange)="onDraftGroupChange(row.key, stringValue($event))"
                      >
                        @for (group of kpiGroups(); track group.key) {
                          <ion-select-option [value]="group.key">{{ group.label }}</ion-select-option>
                        }
                        <ion-select-option [value]="newGroupValue">+ Add new group…</ion-select-option>
                      </ion-select>
                    }
                    <ion-textarea
                      [label]="
                        isCustom()
                          ? customScoringKind() === 'voting'
                            ? 'What a vote means'
                            : 'Description of these points'
                          : pointsTable()
                            ? 'Description of these points'
                            : 'What this means'
                      "
                      labelPlacement="stacked"
                      [value]="row.description"
                      [placeholder]="
                        pointsTable() || isCustom()
                          ? 'Shown when someone expands this criterion on the table.'
                          : 'Describe when this score is awarded.'
                      "
                      autoGrow="true"
                      rows="2"
                      maxlength="2000"
                      (ionInput)="patchDraft(row.key, { description: stringValue($event) })"
                    />
                    @if (customScoringKind() !== 'voting') {
                      <ion-checkbox
                        labelPlacement="end"
                        [checked]="row.affects_score"
                        (ionChange)="patchDraft(row.key, { affects_score: checkboxValue($event) })"
                      >
                        {{ pointsTable() || isCustom() ? 'Counts toward the table' : 'Counts toward the score' }}
                      </ion-checkbox>
                    }
                    @if (showsOutOf()) {
                      <ion-input
                        label="Out of (optional)"
                        labelPlacement="stacked"
                        type="number"
                        inputmode="decimal"
                        min="0.01"
                        max="10000"
                        placeholder="e.g. 10 — no limit if blank"
                        [value]="row.max_points_per_award"
                        (ionInput)="patchDraft(row.key, { max_points_per_award: stringValue($event) })"
                      />
                      <p class="hint">
                        Caps one award for this criterion. Leave blank for unlimited scoring.
                      </p>
                    }
                  </div>
                }
              </div>

              <div class="add-score">
                <ion-button fill="outline" type="button" (click)="addDraft()">
                  <ion-icon slot="start" name="add-outline" />
                  {{
                    selectedPreset() === 'clean_and_proud'
                      ? 'Add measure'
                      : pointsTable() || isCustom()
                        ? 'Add scoring criterion'
                        : 'Add scoring type'
                  }}
                </ion-button>
              </div>
              }

              @if (isCustom()) {
                <h3 id="create-table-builds" class="fm-section-title">How the table builds</h3>
                <p class="hint">
                  Accumulative totals run across the competition. You can also score everyone on
                  one criterion in a single round. Voting can replace or sit alongside prescribed scoring.
                </p>
                <div class="formats">
                  <button
                    type="button"
                    class="format"
                    [class.selected]="!scoreAllOnCriterion()"
                    (click)="pickTableBuild(false)"
                  >
                    <ion-icon name="trending-up-outline" aria-hidden="true" />
                    <div>
                      <strong>Accumulative</strong>
                      <p>Points (or votes) add up over time for each entrant.</p>
                    </div>
                    @if (!scoreAllOnCriterion()) {
                      <ion-icon name="checkmark-outline" class="tick" aria-hidden="true" />
                    }
                  </button>
                  @if (customScoringKind() !== 'voting') {
                    <button
                      type="button"
                      class="format"
                      [class.selected]="scoreAllOnCriterion()"
                      (click)="pickTableBuild(true)"
                    >
                      <ion-icon name="people-outline" aria-hidden="true" />
                      <div>
                        <strong>Everyone on one criterion</strong>
                        <p>When adding points, pick a criterion and enter what each entrant achieved in the same round.</p>
                      </div>
                      @if (scoreAllOnCriterion()) {
                        <ion-icon name="checkmark-outline" class="tick" aria-hidden="true" />
                      }
                    </button>
                  }
                </div>

                @if (pointsByVoting()) {
                  <h3 id="create-who-votes" class="fm-section-title">Who can vote</h3>
                  <p class="hint">
                    Private competitions always keep voting to members. On a public competition you
                    can let any signed-in person score through a vote.
                  </p>
                  <div class="formats">
                    <button
                      type="button"
                      class="format"
                      [class.selected]="votingOpenTo() === 'members'"
                      (click)="pickVotingOpenTo('members')"
                    >
                      <ion-icon name="lock-closed-outline" aria-hidden="true" />
                      <div>
                        <strong>Members only</strong>
                        <p>Only people in the competition cast ballots. Required if the competition is private.</p>
                      </div>
                      @if (votingOpenTo() === 'members') {
                        <ion-icon name="checkmark-outline" class="tick" aria-hidden="true" />
                      }
                    </button>
                    <button
                      type="button"
                      class="format"
                      [class.selected]="votingOpenTo() === 'public'"
                      (click)="pickVotingOpenTo('public')"
                    >
                      <ion-icon name="globe-outline" aria-hidden="true" />
                      <div>
                        <strong>Anyone signed in</strong>
                        <p>Works when the competition is public. Visitors do not need to join first.</p>
                      </div>
                      @if (votingOpenTo() === 'public') {
                        <ion-icon name="checkmark-outline" class="tick" aria-hidden="true" />
                      }
                    </button>
                  </div>

                  <div id="create-vote-budget">
                  <ion-list inset="true" class="vote-budget">
                    <ion-item>
                      <ion-input
                        label="Votes each person gets per round"
                        labelPlacement="stacked"
                        type="number"
                        inputmode="numeric"
                        min="1"
                        max="100"
                        [value]="votesPerMember()"
                        (ionInput)="setVotesPerMember($any($event).detail.value)"
                      />
                    </ion-item>
                  </ion-list>
                  <p class="hint">
                    @if (customScoringKind() === 'voting') {
                      @if (votesPerMember() <= 1) {
                        Vote only: each person picks one entrant once for the whole competition. After casting, they cannot vote again.
                      } @else {
                        Vote only: each person must use all {{ votesPerMember() }} votes in one ballot, then cannot vote again.
                      }
                    } @else if (votesPerMember() <= 1) {
                      One vote each per round. The ballot locks after it is cast.
                    } @else {
                      Each person can split {{ votesPerMember() }} votes across entrants in one round, then the ballot locks.
                    }
                  </p>
                  </div>

                  <h3 id="create-vote-tallies" class="fm-section-title">Vote tallies</h3>
                  <div class="formats vote-visibility">
                    <button
                      type="button"
                      class="format"
                      [class.selected]="votingVisibility() === 'secret'"
                      (click)="pickVotingVisibility('secret')"
                    >
                      <ion-icon name="eye-off-outline" aria-hidden="true" />
                      <div>
                        <strong>Hide until close</strong>
                        <p>Tallies stay hidden from voters until an admin closes the round.</p>
                      </div>
                      @if (votingVisibility() === 'secret') {
                        <ion-icon name="checkmark-outline" class="tick" aria-hidden="true" />
                      }
                    </button>
                    <button
                      type="button"
                      class="format"
                      [class.selected]="votingVisibility() === 'visible'"
                      (click)="pickVotingVisibility('visible')"
                    >
                      <ion-icon name="eye-outline" aria-hidden="true" />
                      <div>
                        <strong>Show live tallies</strong>
                        <p>Voters see running counts while the round is open.</p>
                      </div>
                      @if (votingVisibility() === 'visible') {
                        <ion-icon name="checkmark-outline" class="tick" aria-hidden="true" />
                      }
                    </button>
                  </div>
                }
              }
            </ng-template>
          }

          @case ('name') {
            <h3 class="fm-section-title">The basics</h3>
            <p class="hint">
              @if (isCustom()) {
                Give it a name people will recognise on the table.
              } @else {
                Give it a name people will recognise on the fixture list.
              }
            </p>

            <ion-list inset="true">
              <ion-item>
                <ion-input
                  label="Name"
                  labelPlacement="stacked"
                  formControlName="name"
                  placeholder="Thursday Night Sevens"
                  maxlength="200"
                  errorText="A name is required."
                />
              </ion-item>
              @if (form.controls.name.touched && form.controls.name.invalid) {
                <p class="fm-form-error" role="alert">Give the competition a name.</p>
              }
              <ion-item>
                <ion-textarea
                  label="Description"
                  labelPlacement="stacked"
                  formControlName="description"
                  placeholder="Who is it for, and what are the stakes?"
                  autoGrow="true"
                  rows="3"
                  maxlength="2000"
                />
              </ion-item>
            </ion-list>

          }

          @case ('format') {
            <h3 class="fm-section-title">{{ isCustom() ? 'How points are added' : scoringLocked() ? 'Competition structure' : 'Format' }}</h3>
            <p class="hint">{{ formatHint() }}</p>

            @if (isCustom()) {
              <div id="create-board-mode" class="formats">
                <button
                  type="button"
                  class="format"
                  [class.selected]="pointsTable()"
                  (click)="setCustomMode('points')"
                >
                  <ion-icon name="stats-chart-outline" aria-hidden="true" />
                  <div>
                    <strong>Points board</strong>
                    <p>
                      No fixtures. The table uses the scoring options you set on the previous step
                      (prescribed criteria, voting, or both).
                    </p>
                  </div>
                  @if (pointsTable()) {
                    <ion-icon name="checkmark-outline" class="tick" aria-hidden="true" />
                  }
                </button>
                <button
                  type="button"
                  class="format"
                  [class.selected]="!pointsTable()"
                  (click)="setCustomMode('versus')"
                >
                  <ion-icon name="people-outline" aria-hidden="true" />
                  <div>
                    <strong>VS competition</strong>
                    <p>
                      Entrants play each other in fixtures. Your criteria score each match, the
                      higher total wins, and the table awards the points you set for a win, draw and loss.
                    </p>
                  </div>
                  @if (!pointsTable()) {
                    <ion-icon name="checkmark-outline" class="tick" aria-hidden="true" />
                  }
                </button>
              </div>
              @if (pointsTable() && pointsByVoting()) {
                <p class="hint">
                  Voting is on:
                  {{ customScoringKind() === 'voting' ? 'vote-count table' : 'criteria + voting' }},
                  {{ votesPerMember() }} vote{{ votesPerMember() === 1 ? '' : 's' }} each,
                  {{ votingOpenTo() === 'public' ? 'anyone signed in can vote when public' : 'members only' }}.
                </p>
              }

              <h3 id="create-who-takes-part" class="fm-section-title">{{ pointsTable() ? 'Who takes part' : 'Who plays' }}</h3>
              <div class="formats">
                @for (option of entrantOptions; track option.value) {
                  <button
                    type="button"
                    class="format"
                    [class.selected]="versusEntrants() === option.value"
                    [attr.aria-pressed]="versusEntrants() === option.value"
                    (click)="pickEntrants(option.value)"
                  >
                    <ion-icon [name]="option.icon" aria-hidden="true" />
                    <div>
                      <strong>{{ option.label }}</strong>
                      <p>{{ pointsTable() ? option.points : option.versus }}</p>
                    </div>
                    @if (versusEntrants() === option.value) {
                      <ion-icon name="checkmark-outline" class="tick" aria-hidden="true" />
                    }
                  </button>
                }
              </div>

              @if (!pointsTable()) {
                <h3 id="create-structure" class="fm-section-title">Format</h3>
                <p class="hint">
                  Choose league only, cup only, league and cup, groups and knockout, or league and
                  playoffs. You must pick one.
                </p>
                <div class="formats">
                  @for (option of structureFormats; track option.label) {
                    <button
                      type="button"
                      class="format"
                      [class.selected]="structureSelected(option)"
                      (click)="chooseStructure(option)"
                    >
                      <ion-icon [name]="option.icon" aria-hidden="true" />
                      <div>
                        <strong>{{ option.label }}</strong>
                        <p>{{ option.blurb }}</p>
                      </div>
                      @if (structureSelected(option)) {
                        <ion-icon name="checkmark-outline" class="tick" aria-hidden="true" />
                      }
                    </button>
                  }
                </div>
                @if (form.controls.format.value === 'league_knockout') {
                  <ng-container [ngTemplateOutlet]="leagueCupFields" />
                }
                <p class="hint">
                  Each match keeps a timeline: who scored, who was booked, and at which minute.
                  Yellow and red cards sit next to your scoring criteria. Rate players during the match.
                </p>
              }
            } @else if (scoringLocked()) {
              <p class="hint">{{ lockedStructureHint() }}</p>
              @if (!pointsTable()) {
                <div class="formats">
                  @for (option of structureChoices(); track option.label) {
                    <button
                      type="button"
                      class="format"
                      [class.selected]="structureSelected(option)"
                      (click)="chooseStructure(option)"
                    >
                      <ion-icon [name]="option.icon" aria-hidden="true" />
                      <div>
                        <strong>{{ option.label }}</strong>
                        <p>{{ option.blurb }}</p>
                      </div>
                      @if (structureSelected(option)) {
                        <ion-icon name="checkmark-outline" class="tick" aria-hidden="true" />
                      }
                    </button>
                  }
                </div>
                @if (form.controls.format.value === 'league_knockout') {
                  <ng-container [ngTemplateOutlet]="leagueCupFields" />
                }
              }
              @if (unitCountOptions(); as choice) {
                <h3 class="fm-section-title">{{ unitName(choice.unit) }}s per match</h3>
                <p class="hint">Chosen now and locked once the competition is created.</p>
                <div class="presets">
                  @for (count of choice.options; track count) {
                    <button
                      type="button"
                      class="preset"
                      [class.selected]="unitCount() === count"
                      (click)="unitCount.set(count)"
                    >
                      <span>{{ count }}</span>
                      <small>{{ unitName(choice.unit) }}s</small>
                    </button>
                  }
                </div>
              }
            } @else {
              <div class="formats">
                @for (option of structureChoices(); track option.label) {
                  <button
                    type="button"
                    class="format"
                    [class.selected]="structureSelected(option)"
                    (click)="chooseStructure(option)"
                  >
                    <ion-icon [name]="option.icon" aria-hidden="true" />
                    <div>
                      <strong>{{ option.label }}</strong>
                      <p>{{ option.blurb }}</p>
                    </div>
                    @if (structureSelected(option)) {
                      <ion-icon name="checkmark-outline" class="tick" aria-hidden="true" />
                    }
                  </button>
                }
              </div>
              @if (form.controls.format.value === 'league_knockout') {
                <ng-container [ngTemplateOutlet]="leagueCupFields" />
              }
            }

          }

          @case ('points') {
            <h3 class="fm-section-title">Table points</h3>
            <p class="hint">Points each entrant earns on the table for a result.</p>
            <ion-list inset="true">
              <ion-item>
                <ion-input
                  label="Win"
                  labelPlacement="stacked"
                  type="number"
                  inputmode="decimal"
                  [value]="winPoints()"
                  (ionInput)="winPoints.set(stringValue($event))"
                />
              </ion-item>
              <ion-item>
                <ion-input
                  label="Draw"
                  labelPlacement="stacked"
                  type="number"
                  inputmode="decimal"
                  [value]="drawPoints()"
                  (ionInput)="drawPoints.set(stringValue($event))"
                />
              </ion-item>
              <ion-item>
                <ion-input
                  label="Loss"
                  labelPlacement="stacked"
                  type="number"
                  inputmode="decimal"
                  [value]="lossPoints()"
                  (ionInput)="lossPoints.set(stringValue($event))"
                />
              </ion-item>
            </ion-list>

            <h3 class="fm-section-title">Bonus points</h3>
            <p class="hint">
              Extra table points from how the match was scored, or from the winning or losing
              margin. Switch them off to keep the table as win, draw and loss only.
            </p>
            <div class="formats">
              <button
                type="button"
                class="format"
                [class.selected]="bonusEnabled()"
                (click)="setBonusEnabled(true)"
              >
                <ion-icon name="sparkles-outline" aria-hidden="true" />
                <div>
                  <strong>Include bonus points</strong>
                  <p>The table also adds bonus points from scoring and from close or wide results.</p>
                </div>
                @if (bonusEnabled()) {
                  <ion-icon name="checkmark-outline" class="tick" aria-hidden="true" />
                }
              </button>
              <button
                type="button"
                class="format"
                [class.selected]="!bonusEnabled()"
                (click)="setBonusEnabled(false)"
              >
                <ion-icon name="remove-circle-outline" aria-hidden="true" />
                <div>
                  <strong>No bonus points</strong>
                  <p>The table only uses the win, draw and loss points above.</p>
                </div>
                @if (!bonusEnabled()) {
                  <ion-icon name="checkmark-outline" class="tick" aria-hidden="true" />
                }
              </button>
            </div>

            @if (bonusEnabled()) {
              <ion-list inset="true">
                <ion-item>
                  <ion-select
                    label="Scoring bonus counts"
                    labelPlacement="stacked"
                    interface="action-sheet"
                    [value]="scoringBonusCode()"
                    (ionChange)="scoringBonusCode.set(stringValue($event))"
                  >
                    <ion-select-option value="">Match score</ion-select-option>
                    @for (row of namedDrafts(); track row.key) {
                      <ion-select-option [value]="row.code || row.name.trim()">
                        {{ row.name.trim() }}
                      </ion-select-option>
                    }
                  </ion-select>
                </ion-item>
                <ion-item>
                  <ion-input
                    label="Award when they reach"
                    labelPlacement="stacked"
                    type="number"
                    inputmode="numeric"
                    [value]="scoringBonusThreshold()"
                    (ionInput)="scoringBonusThreshold.set(stringValue($event))"
                  />
                </ion-item>
                <ion-item>
                  <ion-input
                    label="Scoring bonus points"
                    labelPlacement="stacked"
                    type="number"
                    inputmode="decimal"
                    [value]="scoringBonusPoints()"
                    (ionInput)="scoringBonusPoints.set(stringValue($event))"
                  />
                </ion-item>
                <ion-item>
                  <ion-input
                    label="Winning-margin bonus at"
                    labelPlacement="stacked"
                    type="number"
                    inputmode="numeric"
                    [value]="winBonusMargin()"
                    (ionInput)="winBonusMargin.set(stringValue($event))"
                  />
                </ion-item>
                <ion-item>
                  <ion-input
                    label="Winning-margin bonus points"
                    labelPlacement="stacked"
                    type="number"
                    inputmode="decimal"
                    [value]="winBonusPoints()"
                    (ionInput)="winBonusPoints.set(stringValue($event))"
                  />
                </ion-item>
                <ion-item>
                  <ion-input
                    label="Losing bonus within"
                    labelPlacement="stacked"
                    type="number"
                    inputmode="numeric"
                    [value]="lossBonusMargin()"
                    (ionInput)="lossBonusMargin.set(stringValue($event))"
                  />
                </ion-item>
                <ion-item>
                  <ion-input
                    label="Losing bonus points"
                    labelPlacement="stacked"
                    type="number"
                    inputmode="decimal"
                    [value]="lossBonusPoints()"
                    (ionInput)="lossBonusPoints.set(stringValue($event))"
                  />
                </ion-item>
              </ion-list>
              <p class="hint">
                Leave a threshold blank to skip that bonus. Scoring bonus uses the count of the
                chosen criterion, or the match total when “Match score” is selected.
              </p>
            }
          }

          @case ('dates') {
            <h3 class="fm-section-title">When it runs</h3>
            <p class="hint">
              @if (pointsTable()) {
                Dates are optional. There is no fixture list and no match schedule.
              } @else {
                Competition dates are optional. Fixture days and kick-offs come on the next step.
              }
              Dates start from today, and a competition runs for at most a year.
            </p>

            <ion-list inset="true">
              <ion-item>
                <ion-input
                  label="Starts on"
                  labelPlacement="stacked"
                  type="date"
                  formControlName="starts_on"
                  (ionInput)="error.set(null)"
                  [min]="today"
                  [max]="latestStart"
                />
              </ion-item>
              @if (form.controls.starts_on.hasError('pastDate')) {
                <p class="fm-form-error" role="alert">The start date cannot be in the past.</p>
              } @else if (form.controls.starts_on.hasError('tooFar')) {
                <p class="fm-form-error" role="alert">Start within a year from today ({{ latestStart }} at the latest).</p>
              }
              <ion-item>
                <ion-input
                  label="Ends on"
                  labelPlacement="stacked"
                  type="date"
                  formControlName="ends_on"
                  (ionInput)="error.set(null)"
                  [min]="form.controls.starts_on.value || today"
                  [max]="latestEnd()"
                />
              </ion-item>
              @if (form.controls.ends_on.hasError('pastDate')) {
                <p class="fm-form-error" role="alert">The end date cannot be in the past.</p>
              } @else if (form.hasError('tooLong')) {
                <p class="fm-form-error" role="alert">A competition can run for at most a year (365 days).</p>
              }
              <ion-item>
                <ion-select
                  label="Timezone"
                  labelPlacement="stacked"
                  interface="action-sheet"
                  formControlName="timezone"
                >
                  @for (zone of timezones; track zone) {
                    <ion-select-option [value]="zone">{{ zone }}</ion-select-option>
                  }
                </ion-select>
              </ion-item>
            </ion-list>

            @if (form.hasError('dateOrder')) {
              <p class="fm-form-error" role="alert">The end date is before the start date.</p>
            }
          }

          @case ('fixtures') {
            <h3 class="fm-section-title">Fixture settings</h3>
            <p class="hint">
              Plan how match days and kick-offs will work once teams are in. You can do this later in
              Setup after you add entrants.
            </p>

            <div class="formats">
              <button
                type="button"
                class="format"
                [class.selected]="fixturePlan() === 'later'"
                (click)="fixturePlan.set('later')"
              >
                <strong>Do this later</strong>
                <p>Create the league first. Add teams in Setup, then generate or add fixtures there.</p>
              </button>
              <button
                type="button"
                class="format"
                [class.selected]="fixturePlan() === 'generate'"
                (click)="fixturePlan.set('generate')"
              >
                <strong>Set dates and times now</strong>
                <p>Choose match days and a fixed kick-off. Setup will open on Fixtures with these ready.</p>
              </button>
              <button
                type="button"
                class="format"
                [class.selected]="fixturePlan() === 'randomise'"
                (click)="fixturePlan.set('randomise')"
              >
                <strong>Randomise dates and times</strong>
                <p>Set a time window. Setup will open ready to randomise kick-offs inside your dates.</p>
              </button>
            </div>

            @if (fixturePlan() !== 'later') {
              <div class="weekdays">
                <p class="label">Usual match days</p>
                <div class="days">
                  @for (day of weekdays; track day.value) {
                    <button
                      type="button"
                      class="day"
                      [class.on]="isWeekdayOn(day.value)"
                      (click)="toggleWeekday(day.value)"
                    >
                      {{ day.label }}
                    </button>
                  }
                </div>
              </div>

              <ion-list inset="true">
                @if (fixturePlan() === 'generate') {
                  <ion-item>
                    <ion-input
                      label="Kick-off time"
                      labelPlacement="stacked"
                      type="time"
                      [(ngModel)]="fixtureKickoff"
                      [ngModelOptions]="{ standalone: true }"
                      name="fixtureKickoff"
                    />
                  </ion-item>
                } @else {
                  <ion-item>
                    <ion-input
                      label="Earliest kick-off"
                      labelPlacement="stacked"
                      type="time"
                      [(ngModel)]="fixtureKickoff"
                      [ngModelOptions]="{ standalone: true }"
                      name="fixtureKickoff"
                    />
                  </ion-item>
                  <ion-item>
                    <ion-input
                      label="Latest kick-off"
                      labelPlacement="stacked"
                      type="time"
                      [(ngModel)]="fixtureKickoffLatest"
                      [ngModelOptions]="{ standalone: true }"
                      name="fixtureKickoffLatest"
                    />
                  </ion-item>
                }
                <ion-item>
                  <ion-input
                    label="Minutes between fixtures"
                    labelPlacement="stacked"
                    type="number"
                    inputmode="numeric"
                    [(ngModel)]="fixtureGapMinutes"
                    [ngModelOptions]="{ standalone: true }"
                    name="fixtureGap"
                  />
                </ion-item>
                @if (form.controls.format.value === 'league' || form.controls.format.value === 'league_knockout') {
                  <ion-item>
                    <ion-checkbox
                      labelPlacement="end"
                      justify="start"
                      [(ngModel)]="fixtureDoubleRound"
                      [ngModelOptions]="{ standalone: true }"
                      name="fixtureDouble"
                    >
                      Home and away (play each pairing twice)
                    </ion-checkbox>
                  </ion-item>
                }
              </ion-list>
              <p class="hint">
                After create, add at least two entrants in Setup, then generate or randomise the schedule
                with these settings already filled in.
              </p>
            }
          }

          @case ('visibility') {
            @if (selectedPreset() === 'kids') {
            <h3 id="create-visibility" class="fm-section-title">Age band</h3>
            <p class="hint">Your family board starts with measures for this age. It stays private to your family.</p>
            <div class="visibility" role="radiogroup" aria-label="Age band">
              @for (band of kidsBands; track band.key) {
                <button
                  type="button"
                  class="vis"
                  role="radio"
                  [attr.aria-checked]="kidsBand() === band.key"
                  [class.selected]="kidsBand() === band.key"
                  (click)="kidsBand.set(band.key)"
                >
                  <strong>{{ band.label }}</strong>
                  <p>Ages {{ band.ages }}</p>
                </button>
              }
            </div>
            } @else {
            <h3 id="create-visibility" class="fm-section-title">Who can see it</h3>
            @if (pointsByVoting() && votingOpenTo() === 'public') {
              <p class="hint">
                Voting is open to anyone signed in. Keep the competition public for that to work;
                a private competition will lock voting to members.
              </p>
            }
            <div class="visibility">
              <button
                type="button"
                class="vis"
                [class.selected]="!form.controls.is_private.value"
                (click)="setPrivate(false)"
              >
                <ion-icon name="globe-outline" aria-hidden="true" />
                <strong>Public</strong>
                <p>Anyone signed in can find it and ask to join.</p>
              </button>
              <button
                type="button"
                class="vis"
                [class.selected]="form.controls.is_private.value"
                (click)="setPrivate(true)"
              >
                <ion-icon name="lock-closed-outline" aria-hidden="true" />
                <strong>Private</strong>
                <p>
                  Invite only. People you invite get a notification and join when they accept.
                  @if (paymentsEnabled()) {
                    Pay {{ privatePrice() }} with Paystack after create.
                  }
                </p>
              </button>
              @if (!form.controls.is_private.value) {
                <button
                  id="create-landing"
                  type="button"
                  class="vis landing"
                  [class.selected]="form.controls.show_on_landing.value"
                  (click)="form.controls.show_on_landing.setValue(!form.controls.show_on_landing.value); scrollToSection(scoutable() ? 'create-scouting' : 'create-landing')"
                >
                  <ion-icon name="megaphone-outline" aria-hidden="true" />
                  <strong>Show on the landing page</strong>
                  <p>
                    Visitors can see this competition before they sign in.
                    @if (paymentsEnabled()) {
                      Pay {{ landingPrice() }} with Paystack after create.
                    } @else {
                      Use this to make it more public.
                    }
                  </p>
                </button>
              }
            </div>
            }

            @if (offersScouting()) {
              <h3 id="create-scouting" class="fm-section-title">
                Can scouts see your players' profiles and stats?
              </h3>
              <p class="hint">
                Off by default. Turning this on makes player names, stats and results visible to
                verified scouts and clubs.
              </p>
              <div class="visibility">
                <button
                  type="button"
                  class="vis"
                  [class.selected]="!form.controls.open_to_scouts.value"
                  (click)="form.controls.open_to_scouts.setValue(false)"
                >
                  <ion-icon name="eye-off-outline" aria-hidden="true" />
                  <strong>No</strong>
                  <p>Scouts cannot see this competition's players.</p>
                </button>
                <button
                  type="button"
                  class="vis"
                  [class.selected]="form.controls.open_to_scouts.value"
                  (click)="form.controls.open_to_scouts.setValue(true)"
                >
                  <ion-icon name="ribbon-outline" aria-hidden="true" />
                  <strong>Yes</strong>
                  <p>Verified scouts and clubs can see player names, stats and results.</p>
                </button>
              </div>
            }

          }

          @case ('review') {
            <h3 class="fm-section-title">Check and create</h3>
            <p class="hint">Look it over. Tap any step above to change something before you create it.</p>
            <div class="summary fm-card">
              <h4>You are creating</h4>
              <dl>
                <div>
                  <dt>Name</dt>
                  <dd>{{ form.controls.name.value || 'Untitled' }}</dd>
                </div>
                <div>
                  <dt>Type</dt>
                  <dd>{{ typeLabel() }}</dd>
                </div>
                @if (activePreset()?.description) {
                  <div>
                    <dt>How points are earned</dt>
                    <dd>{{ activePreset()?.description }}</dd>
                  </div>
                }
                <div>
                  <dt>Scoring</dt>
                  <dd>
                    {{ namedDrafts().length }} criteria,
                    {{ scoringBasis() === 'criteria' ? 'summed' : 'win / draw / loss' }}
                  </dd>
                </div>
                <div>
                  <dt>Format</dt>
                  <dd>
                    @if (pointsTable()) {
                      Points accumulation
                    } @else if (isCustom()) {
                      VS competition · {{ formatShort(form.controls.format.value) }}
                    } @else {
                      {{ formatShort(form.controls.format.value) }}
                    }
                  </dd>
                </div>
                @if (isCustom()) {
                  <div>
                    <dt>{{ pointsTable() ? 'Who takes part' : 'Who plays' }}</dt>
                    <dd>{{ entrantLabel() }}</dd>
                  </div>
                }
                @if (isCustom() && pointsTable()) {
                  <div>
                    <dt>Scoring type</dt>
                    <dd>
                      @switch (customScoringKind()) {
                        @case ('voting') {
                          Vote only · one ballot
                        }
                        @case ('both') {
                          Prescribed criteria + voting
                        }
                        @default {
                          Prescribed criteria
                        }
                      }
                      ·
                      {{
                        scoreAllOnCriterion()
                          ? 'everyone on one criterion'
                          : 'accumulative'
                      }}
                    </dd>
                  </div>
                  @if (pointsByVoting()) {
                    <div>
                      <dt>Voting</dt>
                      <dd>
                        {{ votesPerMember() }} vote{{ votesPerMember() === 1 ? '' : 's' }} each ·
                        {{ votingOpenTo() === 'public' ? 'anyone signed in' : 'members only' }} ·
                        {{
                          votingVisibility() === 'visible'
                            ? 'live tallies'
                            : 'hidden until close'
                        }}
                      </dd>
                    </div>
                  }
                }
                @if (isCustom() && !pointsTable()) {
                  <div>
                    <dt>Table points</dt>
                    <dd>
                      Win {{ winPoints() || 0 }} · Draw {{ drawPoints() || 0 }} · Loss {{ lossPoints() || 0 }}
                    </dd>
                  </div>
                  <div>
                    <dt>Bonus points</dt>
                    <dd>{{ bonusSummary() }}</dd>
                  </div>
                }
                <div>
                  <dt>Dates</dt>
                  <dd>{{ datesLabel() }}</dd>
                </div>
                @if (!pointsTable()) {
                  <div>
                    <dt>Fixtures</dt>
                    <dd>{{ fixturesLabel() }}</dd>
                  </div>
                }
                <div>
                  <dt>Visibility</dt>
                  <dd>{{ visibilityLabel() }}</dd>
                </div>
                @if (offersScouting()) {
                  <div>
                    <dt>Scouts</dt>
                    <dd>
                      {{
                        form.controls.open_to_scouts.value
                          ? 'On: verified scouts and clubs can see players'
                          : 'Off'
                      }}
                    </dd>
                  </div>
                }
              </dl>
            </div>
            <fm-commercial-note />
          }
        }
        }

        <ng-template #leagueCupFields>
          <ion-list inset="true">
            <ion-item>
              <ion-input
                label="Cup game after every"
                labelPlacement="stacked"
                type="number"
                inputmode="numeric"
                min="1"
                formControlName="cup_every_league_rounds"
              />
            </ion-item>
            @for (name of cupNames(); track $index) {
              <ion-item>
                <ion-input
                  label="Cup name"
                  labelPlacement="stacked"
                  [value]="name"
                  (ionInput)="setCupName($index, $any($event).detail.value)"
                />
                @if (cupNames().length > 1) {
                  <ion-button slot="end" fill="clear" (click)="removeCup($index)">Remove</ion-button>
                }
              </ion-item>
            }
            <ion-item button="true" (click)="addCup()">
              <ion-label>Add another cup</ion-label>
            </ion-item>
          </ion-list>
          <p class="hint">
            Each cup needs a unique name. Only one cup runs at a time; the next starts after the current
            cup is finished.
          </p>
        </ng-template>
      </form>
        </div>
      </div>
    </ion-content>

    <ion-footer>
      <ion-toolbar>
        @if (error()) {
          <p class="fm-form-error" role="alert">{{ error() }}</p>
        } @else if (saving() && progress()) {
          <p class="progress" role="status" aria-live="polite">{{ progress() }}</p>
        }
        <div class="footer-actions">
          @if (step() !== 'overview') {
            <ion-button fill="clear" type="button" (click)="back()">Back</ion-button>
          } @else {
            <span></span>
          }

          <span class="step-count">
            @if (step() === 'overview') {
              Overview · {{ visibleSteps().length }} steps
            } @else {
              Step {{ stepIndex() + 1 }} of {{ visibleSteps().length }}
            }
          </span>
          @if (step() === 'overview') {
            <ion-button type="button" [disabled]="saving()" (click)="next()">
              {{ overviewContinueLabel() }}
            </ion-button>
          } @else if (!isLastStep()) {
            <ion-button type="button" [disabled]="saving()" (click)="next()">Continue</ion-button>
          } @else {
            <ion-button type="button" (click)="submit()" [disabled]="form.invalid || saving()">
              @if (saving()) {
                <ion-spinner name="crescent" />
              } @else {
                Create competition
              }
            </ion-button>
          }
        </div>
      </ion-toolbar>
    </ion-footer>
  `,
})
export class CompetitionCreatePage implements OnInit {
  readonly kidsBands = KIDS_BANDS;
  readonly kidsBand = signal('explorer');
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(ApiService);
  private readonly paystack = inject(PaystackService);
  private readonly navCtrl = inject(NavController);
  private readonly alerts = inject(AlertController);
  private readonly scouting = inject(ScoutingService);
  private readonly releases = inject(ReleasesService);

  readonly paymentsEnabled = signal(false);
  readonly privatePrice = signal(randAmount(COMMERCIAL.payments.privateCents));
  readonly landingPrice = signal(randAmount(COMMERCIAL.payments.landingCents));
  readonly scoutingCatalog = signal<ScoutingCatalog | null>(null);
  private nextDraftKey = 1;

  readonly weekdays = WEEKDAYS;
  readonly today = isoDay(new Date());
  readonly latestStart = isoDay(new Date(), MAX_DAYS_AHEAD);

  readonly formats: FormatOption[] = [
    {
      value: 'league',
      label: 'League only',
      blurb: 'Everyone plays everyone. Ranked on a table from match results.',
      icon: 'podium-outline',
    },
    {
      value: 'knockout',
      label: 'Cup only',
      blurb: 'Single elimination. Lose and you are out. There is no league table.',
      icon: 'git-network-outline',
    },
    {
      value: 'league_knockout',
      label: 'League and cup',
      blurb: 'A league table plus named cups. Cups run one at a time after every few league match days.',
      icon: 'git-merge-outline',
    },
    {
      value: 'group_knockout',
      label: 'Groups and knockout',
      blurb: 'Group stage first, then a knockout from the top finishers.',
      icon: 'grid-outline',
    },
    {
      value: 'ladder',
      label: 'Ladder',
      blurb: 'Challenge the person above you. Rankings move after each result.',
      icon: 'swap-vertical-outline',
    },
    {
      value: 'freeform',
      label: 'Freeform',
      blurb: 'No generated schedule. Add fixtures whenever you want.',
      icon: 'sparkles-outline',
    }];

  /** Match competitions must offer these five structures when producing. */
  readonly structureFormats: FormatOption[] = [
    this.formats[0],
    this.formats[1],
    this.formats[2],
    this.formats[3],
    {
      value: 'league',
      label: 'League and playoffs',
      blurb: 'A full league season, then a playoff from the table order.',
      icon: 'trophy-outline',
      playoffs: true,
    },
  ];

  readonly versusFormats = this.formats.filter((option) => option.value !== 'freeform');

  readonly winPoints = signal('3');
  readonly drawPoints = signal('1');
  readonly lossPoints = signal('0');
  /** League-only structure that continues into table playoffs. */
  readonly playoffsAfterLeague = signal(false);
  /** Who takes part in a custom competition, in points or VS mode. */
  readonly versusEntrants = signal<EntrantType>('team');
  readonly entrantOptions = ENTRANT_OPTIONS;
  readonly bonusEnabled = signal(false);
  readonly scoringBonusCode = signal('');
  readonly scoringBonusThreshold = signal('4');
  readonly scoringBonusPoints = signal('1');
  readonly winBonusMargin = signal('');
  readonly winBonusPoints = signal('1');
  readonly lossBonusMargin = signal('7');
  readonly lossBonusPoints = signal('1');

  readonly presets = signal<Preset[]>([]);
  readonly selectedPreset = signal<string>('custom');
  readonly scrabbleDictionary = signal<'csw' | 'twl'>('csw');
  readonly scoringDrafts = signal<ScoringDraft[]>([this.blankDraft()]);
  readonly step = signal<CreateView>('overview');
  readonly saving = signal(false);
  /** What the Create button is busy with, so a longer wait (the demo) is explained. */
  readonly progress = signal('');
  readonly error = signal<string | null>(null);

  readonly everydayPresets = computed(() =>
    this.presets()
      .filter((preset) => {
        if (presetKind(preset) === 'sport') return false;
        if (preset.key === 'kids' && !this.releases.isOpen('kids')) return false;
        if (preset.key === 'clean_and_proud' && !this.releases.isOpen('cleanup')) return false;
        if (preset.key === 'workplace_kpi' && !this.releases.isOpen('workplace')) return false;
        return true;
      })
      .slice()
      .sort((a, b) => (b.competitions ?? 0) - (a.competitions ?? 0) || a.label.localeCompare(b.label)),
  );

  readonly sportPresets = computed(() =>
    this.presets()
      .filter((preset) => presetKind(preset) === 'sport')
      .slice()
      .sort((a, b) => (b.competitions ?? 0) - (a.competitions ?? 0) || a.label.localeCompare(b.label)),
  );

  readonly sportQuery = signal('');

  /** Long sport catalogues stay closed until the reader opens them. */
  readonly closedGroups = signal(new Set(['olympic', 'winter', 'golf', 'target', 'board', 'equestrian']));

  private matchesQuery(preset: Preset, query: string): boolean {
    if (!query) return true;
    const aliases = (preset.search_aliases ?? []).map((alias) => alias.toLowerCase()).join(' ');
    return (
      preset.label.toLowerCase().includes(query) ||
      preset.sport.toLowerCase().includes(query) ||
      (preset.group_label ?? '').toLowerCase().includes(query) ||
      (preset.family_label ?? '').toLowerCase().includes(query) ||
      (preset.variant_label ?? '').toLowerCase().includes(query) ||
      presetKind(preset).includes(query) ||
      aliases.includes(query)
    );
  }

  readonly everydayGroups = computed(() => {
    const query = this.sportQuery().trim().toLowerCase();
    const rows = this.everydayPresets().filter((preset) => this.matchesQuery(preset, query));
    const order = [
      { key: 'custom', label: 'Custom' },
      { key: 'work', label: 'Work' },
      { key: 'home', label: 'Home' },
      { key: 'community', label: 'Community' },
    ];
    const buckets = new Map<string, Preset[]>();
    for (const preset of rows) {
      const key = presetKind(preset);
      const list = buckets.get(key) ?? [];
      list.push(preset);
      buckets.set(key, list);
    }
    for (const list of buckets.values()) {
      list.sort(
        (a, b) => (b.competitions ?? 0) - (a.competitions ?? 0) || a.label.localeCompare(b.label),
      );
    }
    return order
      .filter((group) => buckets.has(group.key))
      .map((group) => ({
        key: `kind:${group.key}`,
        label: group.label,
        presets: buckets.get(group.key) ?? [],
      }));
  });

  readonly sportGroups = computed(() => {
    const query = this.sportQuery().trim().toLowerCase();
    const sports = this.sportPresets().filter((preset) => this.matchesQuery(preset, query));
    const order = ['ball', 'racket', 'golf', 'target', 'board', 'equestrian', 'olympic', 'winter'];
    const buckets = new Map<string, Preset[]>();
    const labels = new Map<string, string>();
    for (const preset of sports) {
      const key = preset.group || 'other';
      const list = buckets.get(key) ?? [];
      list.push(preset);
      buckets.set(key, list);
      if (!labels.has(key)) labels.set(key, preset.group_label || 'Other');
    }
    for (const list of buckets.values()) {
      list.sort(
        (a, b) => (b.competitions ?? 0) - (a.competitions ?? 0) || a.label.localeCompare(b.label),
      );
    }
    const keys = [
      ...order.filter((key) => buckets.has(key)),
      ...[...buckets.keys()].filter((key) => !order.includes(key)),
    ];
    return keys.map((key) => ({
      key,
      label: labels.get(key) ?? 'Other',
      presets: buckets.get(key) ?? [],
    }));
  });

  /** Everyday kind groups first, then sport groups — all with family subgroups. */
  readonly catalogGroups = computed(() => [...this.everydayGroups(), ...this.sportGroups()]);

  readonly activePreset = computed(() => {
    const key = this.selectedPreset();
    return this.presets().find((preset) => preset.key === key) ?? null;
  });

  readonly scoringBasis = signal<'results' | 'criteria'>('criteria');
  /** Custom points boards only: score every entrant on the same criterion together. */
  readonly scoreAllOnCriterion = signal(false);
  readonly pointsByVoting = signal(false);
  readonly votingVisibility = signal<'secret' | 'visible'>('secret');
  /** Members only, or any signed-in viewer when the competition is public. */
  readonly votingOpenTo = signal<'members' | 'public'>('members');
  /** Per-round vote budget. Voting mode defaults to 1 (one ballot each). */
  readonly votesPerMember = signal(1);
  readonly accumulateAsVoteCount = signal(false);

  /** Prescribed criteria, vote-count scoring, or weighted criteria plus voting. */
  readonly customScoringKind = computed<'prescribed' | 'voting' | 'both'>(() => {
    if (!this.pointsByVoting()) return 'prescribed';
    return this.accumulateAsVoteCount() ? 'voting' : 'both';
  });

  setCustomScoringKind(kind: 'prescribed' | 'voting' | 'both'): void {
    if (kind === 'prescribed') {
      this.pointsByVoting.set(false);
      this.accumulateAsVoteCount.set(false);
      this.votingOpenTo.set('members');
      this.scrollToSection('create-criteria');
      return;
    }
    this.pointsByVoting.set(true);
    if (kind === 'voting') {
      this.accumulateAsVoteCount.set(true);
      this.scoreAllOnCriterion.set(false);
      this.votesPerMember.set(1);
      this.scoringDrafts.update((rows) =>
        rows.map((row) => (row.affects_score ? { ...row, points: '1' } : row)),
      );
    } else {
      this.accumulateAsVoteCount.set(false);
      if (this.votesPerMember() < 1) this.votesPerMember.set(5);
    }
    this.scrollToSection('create-criteria');
  }

  pickTableBuild(scoreAll: boolean): void {
    this.scoreAllOnCriterion.set(scoreAll);
    this.scrollToSection(this.pointsByVoting() ? 'create-who-votes' : 'create-table-builds');
  }

  pickVotingOpenTo(value: 'members' | 'public'): void {
    this.votingOpenTo.set(value);
    this.scrollToSection('create-vote-budget');
  }

  pickVotingVisibility(value: 'secret' | 'visible'): void {
    this.votingVisibility.set(value);
    this.scrollToSection('create-vote-tallies');
  }

  pickEntrants(value: EntrantType): void {
    this.versusEntrants.set(value);
    this.scrollToSection(this.pointsTable() ? 'create-who-takes-part' : 'create-structure');
  }

  setVotesPerMember(raw: string | number | null | undefined): void {
    const value = Math.floor(Number(raw));
    if (!Number.isFinite(value)) return;
    this.votesPerMember.set(Math.max(1, Math.min(100, value)));
  }

  readonly pointsTable = computed(() => this.scoringBasis() === 'criteria');
  readonly fillSample = signal(false);
  /** Demo card stays hidden until the visitor asks for it. */
  readonly showDemoSection = signal(false);
  /** Fixture prefs on create: later, fixed kick-off, or randomised window. */
  readonly fixturePlan = signal<CreateFixturePlanMode>('later');
  fixtureKickoff = '15:00';
  fixtureKickoffLatest = '20:00';
  fixtureGapMinutes = 0;
  fixtureDoubleRound = false;

  /**
   * The sport the one-tap demo uses: the one picked if it is played as matches (so
   * there is a schedule and a live game), otherwise football.
   */
  readonly demoPreset = computed(() => {
    const playable = (preset: Preset | null | undefined): preset is Preset =>
      !!preset &&
      presetKind(preset) === 'sport' &&
      !isPointsPreset(preset) &&
      !preset.result_type &&
      !!preset.format &&
      preset.format !== 'freeform';
    const chosen = this.activePreset();
    if (playable(chosen)) return chosen;
    const sports = this.sportPresets();
    return sports.find((preset) => preset.key === 'soccer' && playable(preset)) ?? sports.find(playable) ?? null;
  });

  /** Which demo the first step is building: a season in play, or one that has ended. */
  readonly demoSeason = signal<'live' | 'finished'>('live');

  /** Create a demo straight from the first step: sensible defaults, then the demo fills it. */
  createDemo(season: 'live' | 'finished' = 'live'): void {
    const demo = this.demoPreset();
    if (!demo || this.saving()) return;
    if (demo.key !== this.selectedPreset()) this.selectPreset(demo.key);
    const allowed = demo.formats_allowed ?? [];
    const sport = demo.family_label || demo.label;
    this.demoSeason.set(season);
    this.form.patchValue({
      name:
        this.form.controls.name.value.trim() ||
        (season === 'finished' ? `${sport} league · season ended` : `${sport} demo`),
      format:
        season === 'finished'
          ? allowed.includes('league') || demo.format === 'league'
            ? 'league'
            : demo.format
          : allowed.includes('league_knockout')
            ? 'league_knockout'
            : demo.format,
      starts_on: '',
      ends_on: '',
    });
    this.fillSample.set(true);
    this.submit();
    if (!this.saving()) this.fillSample.set(false);
  }

  sampleNoun(): string {
    if (this.pointsTable()) return 'competition';
    if (this.form.controls.format.value === 'knockout') return 'cup';
    return 'league';
  }

  entrantLabel(): string {
    return ENTRANT_LABELS[this.versusEntrants()];
  }

  samplePeople(): string {
    if (this.isCustom()) {
      const entrants = this.versusEntrants();
      if (entrants === 'pair') return 'pairs';
      if (entrants === 'combination') return 'horse and rider combinations';
      if (entrants === 'individual') return 'players';
      return 'teams';
    }
    if (this.pointsTable()) return 'players';
    return 'teams';
  }

  readonly namedDrafts = computed(() =>
    this.scoringDrafts().filter((row) => row.name.trim()),
  );

  readonly isCustom = computed(() => {
    const preset = this.activePreset();
    return this.selectedPreset() === 'custom' || (preset ? presetKind(preset) === 'custom' : true);
  });

  readonly scoringLocked = computed(() => {
    const preset = this.activePreset();
    if (!preset || preset.key === 'custom') return false;
    // KPI and Clean & Proud ship with seeded measures and stay editable.
    if (preset.key === 'kpi' || preset.key === 'workplace_kpi' || preset.key === 'clean_and_proud') {
      return false;
    }
    return preset.scoring_locked !== false;
  });

  /** “Out of” on any board with editable custom scoring criteria (not vote-only). */
  readonly showsOutOf = computed(() => {
    if (this.scoringLocked()) return false;
    if (this.customScoringKind() === 'voting') return false;
    return this.pointsTable() || this.isCustom();
  });

  readonly newGroupValue = NEW_MEASURE_GROUP_VALUE;
  /** Master switch: when off, scoring stays a flat list. */
  readonly measureGroupsOn = signal(false);
  /** Editable catalogue shown in the groups panel. */
  readonly managedMeasureGroups = signal<MeasureGroupOption[]>([]);

  /** Any editable points board — including custom — can turn groups on. */
  readonly canManageMeasureGroups = computed(
    () => !this.scoringLocked() && this.pointsTable(),
  );

  readonly showsMeasureGroups = computed(
    () => this.canManageMeasureGroups() && this.measureGroupsOn(),
  );

  readonly kpiGroups = computed(() => {
    const known = new Map(this.managedMeasureGroups().map((row) => [row.key, row]));
    for (const row of this.scoringDrafts()) {
      const key = (row.measure_group || '').trim();
      if (key && key !== NEW_MEASURE_GROUP_VALUE && !known.has(key)) {
        known.set(key, { key, label: kpiGroupLabel(key) });
      }
    }
    return [...known.values()];
  });

  readonly defaultMeasureGroup = computed(() => {
    const first = this.managedMeasureGroups()[0]?.key;
    if (first) return first;
    const key = this.selectedPreset();
    if (key === 'clean_and_proud') return 'area';
    if (key === 'kids') return 'chores';
    return 'attendance';
  });

  readonly timezones = this.buildTimezones();

  readonly cupNames = signal<string[]>(['Cup']);

  readonly form = this.fb.nonNullable.group(
    {
      name: ['', [Validators.required, Validators.maxLength(200)]],
      description: [''],
      sport: [''],
      format: ['league' as CompetitionFormat, [Validators.required]],
      cup_every_league_rounds: [3, [Validators.min(1)]],
      starts_on: ['', withinWindow(this.latestStart)],
      ends_on: ['', withinWindow(null)],
      timezone: [localTimezone()],
      is_private: [false],
      show_on_landing: [false],
      open_to_scouts: [false],
      match_weekdays: [[] as number[]],
    },
    { validators: datesInOrder },
  );

  addCup(): void {
    this.cupNames.update((names) => [...names, '']);
  }

  removeCup(index: number): void {
    this.cupNames.update((names) => names.filter((_, current) => current !== index));
  }

  setCupName(index: number, value: string | null | undefined): void {
    const next = value ?? '';
    const names = this.cupNames();
    if (names[index] === next) return;
    this.cupNames.set(names.map((name, current) => (current === index ? next : name)));
  }

  normalizedCups(): string[] {
    const seen = new Set<string>();
    const names: string[] = [];
    for (const raw of this.cupNames()) {
      const name = raw.trim();
      const key = name.toLowerCase();
      if (!name || seen.has(key)) continue;
      seen.add(key);
      names.push(name);
    }
    return names.length ? names : ['Cup'];
  }

  ngOnInit(): void {
    this.paystack.refreshConfig();
    void this.paystack.config().then((config) => {
      this.paymentsEnabled.set(!!config.enabled);
      this.privatePrice.set(randAmount(config.private_cents || COMMERCIAL.payments.privateCents));
      this.landingPrice.set(randAmount(config.landing_cents || COMMERCIAL.payments.landingCents));
    });
    this.scouting.catalog().subscribe({
      next: (catalog) => this.scoutingCatalog.set(catalog),
      error: () => this.scoutingCatalog.set(null),
    });
    this.api.listPresets().subscribe({
      next: (presets) => {
        this.presets.set(presets);
        this.selectPreset(this.selectedPreset());
      },
      error: () => this.presets.set([]),
    });
  }

  readonly unitCount = signal<number | null>(null);

  unitCountOptions(): { unit: string; options: number[]; default?: number } | null {
    const options = this.activePreset()?.unit_count_options;
    return options?.options?.length ? options : null;
  }

  unitName(unit: string): string {
    const text = unit.replace(/_/g, ' ');
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  isScrabbleWordsPreset(): boolean {
    return this.selectedPreset() === 'scrabble' || this.selectedPreset() === 'scrabble_words';
  }

  scrabbleDictionaries(): Array<{ key: string; label: string }> {
    const fromPreset = this.activePreset()?.dictionaries;
    if (fromPreset?.length) return fromPreset;
    return [
      { key: 'csw', label: 'CSW (Collins)' },
      { key: 'twl', label: 'TWL (NASPA)' },
    ];
  }

  selectPreset(key: string): void {
    this.selectedPreset.set(key);
    const preset = this.presets().find((candidate) => candidate.key === key);
    this.unitCount.set(preset?.unit_count_options?.default ?? null);
    if (preset?.format) {
      this.form.patchValue({ format: preset.format, sport: preset.sport });
    }
    if (preset) {
      this.replaceScoring(preset.scoring_categories);
    } else if (key === 'custom') {
      this.form.patchValue({ sport: '' });
      this.replaceScoring([]);
    }
    this.scoringBasis.set(isPointsPreset(preset ?? { key }) ? 'criteria' : 'results');
    if (this.isCustom()) {
      this.scoringBasis.set('criteria');
      this.form.controls.format.setValue('freeform');
      this.form.controls.match_weekdays.setValue([]);
    } else if (key === 'scrabble' || key === 'scrabble_words') {
      this.scoringBasis.set('criteria');
      this.form.controls.format.setValue('league');
      this.form.controls.match_weekdays.setValue([]);
    } else {
      this.ensureCompatibleFormat();
    }
    if (key === 'kids') {
      this.form.controls.open_to_scouts.setValue(false);
      this.setPrivate(true);
      if (!this.form.controls.name.value?.trim()) {
        this.form.controls.name.setValue('Our family');
      }
    }
    if (key === 'clean_and_proud' && !this.form.controls.name.value?.trim()) {
      this.form.controls.name.setValue('Clean & Proud Challenge');
    }
    const dict = String(preset?.scrabble_dictionary || 'csw').toLowerCase();
    this.scrabbleDictionary.set(dict === 'twl' ? 'twl' : 'csw');
    // Workplace KPI: name stays empty until the organiser enters one (required).
    this.resetMeasureGroupsForPreset(key, preset?.measure_groups);
  }

  private resetMeasureGroupsForPreset(
    key: string,
    fromApi?: MeasureGroupOption[] | null,
  ): void {
    const on = presetUsesMeasureGroups(key);
    this.measureGroupsOn.set(on);
    const seed = fromApi?.length ? fromApi : seedMeasureGroupsForPreset(key);
    this.managedMeasureGroups.set(seed.map((row) => ({ ...row })));
  }

  setMeasureGroupsOn(enabled: boolean): void {
    this.measureGroupsOn.set(enabled);
    if (enabled && !this.managedMeasureGroups().length) {
      const seed = seedMeasureGroupsForPreset(this.selectedPreset());
      this.managedMeasureGroups.set(
        seed.length
          ? seed.map((row) => ({ ...row }))
          : [{ key: 'general', label: 'General' }],
      );
      const fallback = this.defaultMeasureGroup();
      this.scoringDrafts.update((rows) =>
        rows.map((row) => ({
          ...row,
          measure_group: row.measure_group || fallback,
        })),
      );
    }
  }

  renameMeasureGroup(key: string, label: string): void {
    const next = label.trim().slice(0, 80);
    if (!next) return;
    this.managedMeasureGroups.update((rows) =>
      rows.map((row) => (row.key === key ? { ...row, label: next } : row)),
    );
  }

  async confirmRemoveMeasureGroup(key: string): Promise<void> {
    if (this.managedMeasureGroups().length <= 1) return;
    const group = this.managedMeasureGroups().find((row) => row.key === key);
    if (!group) return;
    const alert = await this.alerts.create({
      header: `Delete ${group.label}?`,
      message: 'Measures in this group move to another group.',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Delete',
          role: 'destructive',
          handler: () => this.removeMeasureGroup(key),
        },
      ],
    });
    await alert.present();
  }

  private removeMeasureGroup(key: string): void {
    const remaining = this.managedMeasureGroups().filter((row) => row.key !== key);
    if (!remaining.length) return;
    this.managedMeasureGroups.set(remaining);
    const fallback = remaining[0].key;
    this.scoringDrafts.update((rows) =>
      rows.map((row) =>
        row.measure_group === key ? { ...row, measure_group: fallback } : row,
      ),
    );
  }

  async promptNewMeasureGroup(assignToDraftKey?: number): Promise<string | null> {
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
      if (assignToDraftKey !== undefined) {
        this.patchDraft(assignToDraftKey, {
          measure_group: this.defaultMeasureGroup(),
        });
      }
      return null;
    }
    const label = String(
      (result.data?.values as { label?: string } | undefined)?.label ?? '',
    ).trim();
    if (!label) {
      if (assignToDraftKey !== undefined) {
        this.patchDraft(assignToDraftKey, {
          measure_group: this.defaultMeasureGroup(),
        });
      }
      return null;
    }
    let key = slugifyMeasureGroup(label) || 'group';
    const used = new Set(this.managedMeasureGroups().map((row) => row.key));
    if (used.has(key)) {
      let n = 2;
      while (used.has(`${key}-${n}`)) n += 1;
      key = `${key}-${n}`;
    }
    this.managedMeasureGroups.update((rows) => [...rows, { key, label }]);
    this.measureGroupsOn.set(true);
    if (assignToDraftKey !== undefined) {
      this.patchDraft(assignToDraftKey, { measure_group: key });
    }
    return key;
  }

  async onDraftGroupChange(draftKey: number, value: string): Promise<void> {
    if (value === NEW_MEASURE_GROUP_VALUE) {
      await this.promptNewMeasureGroup(draftKey);
      return;
    }
    this.patchDraft(draftKey, { measure_group: value });
  }

  setCustomMode(mode: 'points' | 'versus'): void {
    if (mode === 'versus') {
      this.scoringBasis.set('results');
      this.measureGroupsOn.set(false);
      this.scoreAllOnCriterion.set(false);
      this.pointsByVoting.set(false);
      this.votingVisibility.set('secret');
      this.votingOpenTo.set('members');
      this.votesPerMember.set(1);
      this.accumulateAsVoteCount.set(false);
      if (this.form.controls.format.value === 'freeform') {
        this.form.controls.format.setValue('league');
      }
      this.scrollToSection('create-who-takes-part');
      return;
    }
    this.scoringBasis.set('criteria');
    this.form.controls.format.setValue('freeform');
    this.form.controls.match_weekdays.setValue([]);
    this.scrollToSection('create-who-takes-part');
  }

  setPrivate(value: boolean): void {
    this.form.controls.is_private.setValue(value);
    if (value) {
      this.form.controls.show_on_landing.setValue(false);
      this.votingOpenTo.set('members');
      this.scrollToSection(this.scoutable() ? 'create-scouting' : 'create-visibility');
      return;
    }
    this.scrollToSection('create-landing');
  }

  setBonusEnabled(enabled: boolean): void {
    this.bonusEnabled.set(enabled);
    if (!enabled) return;
    if (!this.scoringBonusCode()) {
      const first = this.namedDrafts()[0];
      this.scoringBonusCode.set(first ? first.code || first.name.trim() : '');
    }
  }

  bonusSummary(): string {
    if (!this.bonusEnabled()) return 'Off';
    const parts: string[] = [];
    if (this.scoringBonusThreshold()) {
      const of = this.scoringBonusLabel();
      parts.push(`+${this.scoringBonusPoints() || 0} for ${this.scoringBonusThreshold()}+ ${of}`);
    }
    if (this.winBonusMargin()) {
      parts.push(`+${this.winBonusPoints() || 0} winning by ${this.winBonusMargin()}`);
    }
    if (this.lossBonusMargin()) {
      parts.push(`+${this.lossBonusPoints() || 0} losing by ${this.lossBonusMargin()}`);
    }
    return parts.length ? parts.join(' · ') : 'On, no thresholds set';
  }

  private scoringBonusLabel(): string {
    const code = this.scoringBonusCode();
    if (!code) return 'match score';
    return this.namedDrafts().find((row) => (row.code || row.name.trim()) === code)?.name.trim() || code;
  }

  private tableBonusPayload(): Record<string, unknown> {
    if (!this.bonusEnabled()) return { enabled: false };
    return {
      enabled: true,
      scoring_threshold: Number(this.scoringBonusThreshold()) || null,
      scoring_points: Number(this.scoringBonusPoints() || 0),
      scoring_code: this.scoringBonusCode(),
      win_margin: Number(this.winBonusMargin()) || null,
      win_points: Number(this.winBonusPoints() || 0),
      loss_margin: Number(this.lossBonusMargin()) || null,
      loss_points: Number(this.lossBonusPoints() || 0),
    };
  }

  formatHint(): string {
    if (this.isCustom()) {
      return this.pointsTable()
        ? 'A points board has no fixtures. Scoring criteria and voting were set on the previous step.'
        : 'Choose league, knockout, or both. A VS competition plays fixtures and ranks on match results.';
    }
    if (this.scoringLocked()) {
      return 'Scoring follows the official rules. Choose whether this is a league, a knockout, or both.';
    }
    return 'Choose league, knockout, or both. You can still add one-off matches later.';
  }

  lockedStructureHint(): string {
    const preset = this.activePreset();
    if (!preset) return '';
    if (this.isScrabbleWordsPreset()) {
      return 'League only. Players do not play fixtures — each submitted word’s tile score (with DL/TL and DW/TW) is added to that player’s points on the table. Highest total ranks first.';
    }
    if (preset.table_mode === 'points') {
      const order = preset.accumulation_ranking === 'lowest_first' ? 'lowest total first' : 'highest first';
      return `Entrants do not play each other. The table ranks by points accumulated from the scoring rules above, ${order}.`;
    }
    return 'Choose league, knockout, or league and knockout. Scoring stays as the official rules.';
  }

  showTypeLabel(): boolean {
    const preset = this.activePreset();
    if (!preset) return true;
    return presetKind(preset) !== 'sport';
  }

  typePlaceholder(): string {
    const preset = this.activePreset();
    const kind = preset ? presetKind(preset) : 'custom';
    if (kind === 'work') return 'e.g. sales KPIs, support SLAs';
    if (kind === 'home') return 'e.g. flat cleaning, garden jobs';
    return 'e.g. chess, office olympics, chores';
  }

  kindCaption(preset: Preset): string {
    switch (presetKind(preset)) {
      case 'work':
        return 'Official scoring';
      case 'home':
        return 'Official scoring';
      case 'community':
        return 'Clean-up challenge';
      case 'custom':
        return 'Define scoring yourself';
      default:
        return this.formatShort(preset.format);
    }
  }

  presetIcon(preset: Preset): string {
    return preset.icon || 'trophy-outline';
  }

  /** Tapping a card shows only that card and its scoring; tapping it again shows every card. */
  readonly focused = signal(false);
  private readonly content = viewChild(IonContent);

  readonly shownCatalogGroups = computed(() => {
    if (!this.focused()) return this.catalogGroups();
    const chosen = this.presets().find((preset) => preset.key === this.selectedPreset());
    if (!chosen) return [];
    const kind = presetKind(chosen);
    if (kind === 'sport') {
      const members = chosen.family
        ? this.sportPresets().filter((preset) => preset.family === chosen.family)
        : [chosen];
      return [
        {
          key: chosen.group || 'other',
          label: chosen.group_label || 'Other',
          presets: members,
        },
      ];
    }
    const members = chosen.family
      ? this.everydayPresets().filter((preset) => preset.family === chosen.family)
      : [chosen];
    const label =
      kind === 'work'
        ? 'Work'
        : kind === 'home'
          ? 'Home'
          : kind === 'community'
            ? 'Community'
            : 'Custom';
    return [{ key: `kind:${kind}`, label, presets: members }];
  });

  familyCards(presets: Preset[]): FamilyCard[] {
    const families = new Map<string, Preset[]>();
    const singles: Preset[] = [];
    for (const preset of presets) {
      if (preset.family) {
        const members = families.get(preset.family) ?? [];
        members.push(preset);
        families.set(preset.family, members);
      } else {
        singles.push(preset);
      }
    }
    const cards: FamilyCard[] = [];
    for (const [family, members] of families) {
      const head = this.familyHead(members);
      cards.push({
        key: family,
        label: head.family_label || head.label,
        icon: head.icon,
        caption: members.length === 1 ? this.presetSide(head) : `${members.length} codes`,
        presets: members,
      });
    }
    for (const preset of singles) {
      cards.push({
        key: preset.key,
        label: preset.label,
        icon: preset.icon,
        caption: this.presetSide(preset),
        presets: [preset],
      });
    }
    return cards;
  }

  familySelected(card: FamilyCard): boolean {
    return this.focused() && card.presets.some((preset) => preset.key === this.selectedPreset());
  }

  tapFamily(card: FamilyCard): void {
    if (this.familySelected(card)) {
      this.focused.set(false);
      return;
    }
    const current = card.presets.find((preset) => preset.key === this.selectedPreset());
    this.selectPreset((current ?? this.familyHead(card.presets)).key);
    this.focused.set(true);
    this.scrollToSection(this.isCustom() ? 'create-scoring-kind' : 'create-scoring-panel');
  }

  selectVariant(key: string, event: Event): void {
    event.stopPropagation();
    this.selectPreset(key);
    this.focused.set(true);
    this.scrollToSection('create-scoring-panel');
  }

  firstSentence(text: string): string {
    const match = text.match(/^[^.!?]+[.!?]?/);
    return (match?.[0] ?? text).trim();
  }

  private familyHead(members: Preset[]): Preset {
    return (
      members.find((preset) =>
        ['association', 'fifteens', 'thirteens'].includes(preset.variant ?? ''),
      ) ?? members[0]
    );
  }

  tapPreset(key: string): void {
    if (this.focused() && key === this.selectedPreset()) {
      this.focused.set(false);
      return;
    }
    if (key !== this.selectedPreset()) this.selectPreset(key);
    this.focused.set(true);
    this.scrollToSection(key === 'custom' || this.isCustom() ? 'create-scoring-kind' : 'create-scoring-panel');
  }

  groupOpen(key: string): boolean {
    if (this.sportQuery().trim()) return true;
    return !this.closedGroups().has(key);
  }

  toggleGroup(key: string): void {
    if (this.sportQuery().trim()) return;
    this.closedGroups.update((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  formatChoices(): FormatOption[] {
    const allowed = this.activePreset()?.formats_allowed;
    if (!allowed?.length) return this.formats;
    const mapped = new Set(allowed.map((value) => this.modelFormat(value)));
    if (mapped.has('league') && mapped.has('knockout')) mapped.add('league_knockout');
    const choices = this.formats.filter((option) => mapped.has(option.value));
    return choices.length ? choices : this.formats;
  }

  structureChoices(): FormatOption[] {
    if (this.selectedPreset() === 'clean_and_proud') return this.structureFormats;
    // Scrabble and other points boards never offer playoffs / cups.
    if (this.isScrabbleWordsPreset() || this.pointsTable()) {
      return this.structureFormats.filter((option) => option.value === 'league' && !option.playoffs);
    }
    const allowed = new Set(this.formatChoices().map((option) => option.value));
    const choices = this.structureFormats.filter((option) => {
      // Playoffs is only for custom / Clean & Proud, not league-only locked sports.
      if (option.playoffs) return false;
      return allowed.has(option.value);
    });
    return choices.length ? choices : this.structureFormats.filter((option) => !option.playoffs);
  }

  private modelFormat(value: string): CompetitionFormat {
    if (value === 'groups_knockout') return 'group_knockout';
    if (value === 'round_robin') return 'league';
    if (
      value === 'league' ||
      value === 'knockout' ||
      value === 'league_knockout' ||
      value === 'group_knockout' ||
      value === 'ladder' ||
      value === 'freeform'
    ) {
      return value;
    }
    return 'league';
  }

  formatShort(format: string): string {
    return this.formats.find((option) => option.value === format)?.label ?? format;
  }

  presetSide(preset: Preset): string {
    const starters = preset.team_sheet?.starters;
    if (starters === 1) return '1 player';
    if (starters && starters > 0) return `${starters}-a-side`;
    return this.formatShort(preset.format);
  }

  structureSelected(option: FormatOption): boolean {
    if (option.playoffs) {
      return this.form.controls.format.value === 'league' && this.playoffsAfterLeague();
    }
    if (option.value === 'league' && !option.playoffs) {
      return this.form.controls.format.value === 'league' && !this.playoffsAfterLeague();
    }
    return this.form.controls.format.value === option.value && !this.playoffsAfterLeague();
  }

  chooseStructure(option: FormatOption): void {
    this.playoffsAfterLeague.set(Boolean(option.playoffs));
    this.chooseFormat(option.value);
  }

  chooseFormat(value: CompetitionFormat): void {
    this.form.controls.format.setValue(value);
    if (value !== 'league') this.playoffsAfterLeague.set(false);
    if (value !== 'freeform') {
      this.ensureMatchEventDrafts();
    }
    this.scrollToSection('create-structure');
  }

  /** VS matches record who scored or was booked, so those event types stay on the sheet. */
  private ensureMatchEventDrafts(): void {
    const have = new Set(
      this.scoringDrafts().map((row) => (row.code || row.name).trim().toLowerCase()),
    );
    const extras: Array<Partial<ScoringDraft>> = [
      {
        name: 'Yellow card',
        code: 'yellow-card',
        points: '0',
        affects_score: false,
        description: 'A booking. Shown on the match timeline with the minute and the player.',
      },
      {
        name: 'Red card',
        code: 'red-card',
        points: '0',
        affects_score: false,
        description: 'A sending-off. Shown on the match timeline with the minute and the player.',
      }];
    const add = extras.filter((row) => !have.has((row.code || row.name || '').toLowerCase()));
    if (!add.length) return;
    this.scoringDrafts.update((rows) => [...rows, ...add.map((row) => this.blankDraft(row))]);
  }

  private ensureCompatibleFormat(): void {
    const allowed = new Set(this.formatChoices().map((option) => option.value));
    if (!allowed.size || !allowed.has(this.form.controls.format.value)) {
      this.form.controls.format.setValue('league');
    }
  }

  typeLabel(): string {
    const typed = this.form.controls.sport.value.trim();
    if (typed) return typed;
    return this.activePreset()?.label ?? this.selectedPreset();
  }

  stringValue(event: Event): string {
    return String((event as CustomEvent<{ value: string | null | undefined }>).detail?.value ?? '');
  }

  checkboxValue(event: Event): boolean {
    return Boolean((event as CustomEvent<{ checked: boolean }>).detail?.checked);
  }

  patchDraft(key: number, patch: Partial<ScoringDraft>): void {
    this.scoringDrafts.update((rows) => {
      const current = rows.find((row) => row.key === key);
      if (!current) return rows;
      const next = { ...current, ...patch };
      const unchanged = (Object.keys(patch) as Array<keyof ScoringDraft>).every(
        (field) => current[field] === next[field],
      );
      if (unchanged) return rows;
      return rows.map((row) => (row.key === key ? next : row));
    });
  }

  /** A failed scroll must not surface as "Something went wrong on this screen." */
  private scrollToStart(): void {
    void this.content()
      ?.scrollToTop(250)
      ?.catch(() => undefined);
  }

  /** After a choice, bring the next section into view inside ion-content. */
  scrollToSection(id: string, delayMs = 90): void {
    window.setTimeout(() => {
      const host = document.getElementById(id);
      if (!host) return;
      const content = this.content();
      if (!content) {
        host.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      void content
        .getScrollElement()
        .then((scrollEl) => {
          const top =
            host.getBoundingClientRect().top -
            scrollEl.getBoundingClientRect().top +
            scrollEl.scrollTop -
            20;
          return content.scrollToPoint(0, Math.max(0, top), 320);
        })
        .catch(() => undefined);
    }, delayMs);
  }

  addDraft(): void {
    this.scoringDrafts.update((rows) => [...rows, this.blankDraft()]);
  }

  /** Ask before deleting a filled-in scoring item; an empty row just goes. */
  async confirmRemoveDraft(key: number): Promise<void> {
    const row = this.scoringDrafts().find((item) => item.key === key);
    if (!row) return;
    if (!row.name.trim() && !row.description.trim()) {
      this.removeDraft(key);
      return;
    }
    const unit = this.pointsTable() ? 'per unit' : 'pts';
    const alert = await this.alerts.create({
      header: `Delete ${row.name.trim() || 'this scoring item'}?`,
      message: `${row.points || '0'} ${unit}. This removes it from the scoring.`,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Delete', role: 'destructive', handler: () => this.removeDraft(key) }],
    });
    await alert.present();
  }

  removeDraft(key: number): void {
    this.scoringDrafts.update((rows) => {
      const next = rows.filter((row) => row.key !== key);
      return next.length ? next : [this.blankDraft()];
    });
  }

  isWeekdayOn(day: number): boolean {
    return this.form.controls.match_weekdays.value.includes(day);
  }

  toggleWeekday(day: number): void {
    const current = this.form.controls.match_weekdays.value;
    const next = current.includes(day)
      ? current.filter((candidate) => candidate !== day)
      : [...current, day].sort((a, b) => a - b);
    this.form.controls.match_weekdays.setValue(next);
  }

  /** Custom VS gets Points; fixture settings only apply when there is a fixture list. */
  readonly visibleSteps = computed(() =>
    STEPS.filter((item) => {
      if (item.key === 'points') return this.isCustom() && !this.pointsTable();
      if (item.key === 'fixtures') return !this.pointsTable();
      return true;
    }),
  );
  readonly stepIndex = computed(() => {
    if (this.step() === 'overview') return -1;
    return Math.max(0, this.visibleSteps().findIndex((item) => item.key === this.step()));
  });
  readonly isLastStep = computed(
    () => this.step() !== 'overview' && this.stepIndex() === this.visibleSteps().length - 1,
  );

  readonly overviewRows = computed((): CreateCheck[] =>
    this.visibleSteps().map((item) => this.stepCheck(item)),
  );

  latestEnd(): string {
    return addDays(this.form.controls.starts_on.value || this.today, MAX_DAYS_AHEAD);
  }

  datesLabel(): string {
    const { starts_on, ends_on } = this.form.getRawValue();
    if (starts_on && ends_on) return `${starts_on} to ${ends_on}`;
    if (starts_on) return `From ${starts_on}`;
    if (ends_on) return `Until ${ends_on}`;
    return 'Not set yet';
  }

  fixturesLabel(): string {
    const plan = this.fixturePlan();
    if (plan === 'later') return 'Set up later in Setup';
    const days = this.form.controls.match_weekdays.value;
    const dayNames = this.weekdays
      .filter((day) => days.includes(day.value))
      .map((day) => day.label)
      .join(', ');
    const when = dayNames || 'match days not set';
    if (plan === 'randomise') {
      return `Randomise · ${when} · ${this.fixtureKickoff || '15:00'}–${this.fixtureKickoffLatest || '20:00'}`;
    }
    return `Fixed kick-off · ${when} · ${this.fixtureKickoff || '15:00'}`;
  }

  /** What stops this step from moving on, if anything. */
  private stepProblem(key: StepKey): string | null {
    switch (key) {
      case 'sport':
        return this.isCustom() && this.namedDrafts().length === 0
          ? 'Define at least one scoring criterion before continuing.'
          : null;
      case 'name':
        if (this.form.controls.name.invalid) {
          this.form.controls.name.markAsTouched();
          return 'Give the competition a name.';
        }
        return null;
      case 'dates': {
        const { starts_on, ends_on } = this.form.controls;
        if (starts_on.hasError('pastDate') || ends_on.hasError('pastDate')) {
          return 'Dates cannot be in the past.';
        }
        if (starts_on.hasError('tooFar')) return 'The start date must be within a year from today.';
        if (this.form.hasError('dateOrder')) return 'The end date is before the start date.';
        if (this.form.hasError('tooLong')) return 'A competition can run for at most a year (365 days).';
        return null;
      }
      default:
        return null;
    }
  }

  private stepCheck(item: (typeof STEPS)[number]): CreateCheck {
    const key = item.key;
    const problem = this.stepProblem(key);
    let status = 'Not set yet';
    let done = problem === null;
    switch (key) {
      case 'sport': {
        const preset = this.activePreset();
        const criteria = this.namedDrafts().length;
        status = preset
          ? `${preset.family_label || preset.label}${
              this.isCustom() ? ` · ${criteria} criteria` : ''
            }`
          : 'Choose a sport or board';
        done = !!preset && problem === null;
        break;
      }
      case 'name': {
        const name = this.form.controls.name.value.trim();
        status = name || 'Name required';
        done = !!name && problem === null;
        break;
      }
      case 'format':
        status = this.pointsTable()
          ? `Points board · ${this.entrantLabel()}`
          : this.formatShort(this.form.controls.format.value);
        done = true;
        break;
      case 'points':
        status = `Win ${this.winPoints() || 0} · Draw ${this.drawPoints() || 0} · Loss ${this.lossPoints() || 0}`;
        done = true;
        break;
      case 'dates':
        status = this.datesLabel();
        done = problem === null;
        break;
      case 'fixtures':
        status = this.fixturesLabel();
        done = true;
        break;
      case 'visibility':
        status = this.visibilityLabel();
        done = true;
        break;
      case 'review': {
        const pending = this.firstIncomplete();
        status = this.form.invalid || pending ? 'Finish the steps above first' : 'Ready to create';
        done = !this.form.invalid && !pending;
        break;
      }
    }
    return {
      key,
      label: item.label,
      description: item.description,
      status,
      done,
      icon: item.icon,
    };
  }

  stepDone(key: StepKey): boolean {
    if (key === 'review') {
      return !this.form.invalid && !this.firstIncomplete();
    }
    return this.stepCheck(STEPS.find((item) => item.key === key) ?? STEPS[0]).done;
  }

  /** First unfinished step before Review (Review is never returned). */
  firstIncomplete(): StepKey | null {
    for (const item of this.visibleSteps()) {
      if (item.key === 'review') continue;
      if (this.stepProblem(item.key)) return item.key;
      if (item.key === 'sport' && !this.activePreset()) return item.key;
      if (item.key === 'name' && !this.form.controls.name.value.trim()) return item.key;
    }
    return null;
  }

  overviewContinueLabel(): string {
    const incomplete = this.firstIncomplete();
    if (!incomplete) return 'Review and create';
    const label = STEPS.find((item) => item.key === incomplete)?.label ?? 'Continue';
    return `Continue · ${label}`;
  }

  showOverview(): void {
    this.error.set(null);
    this.step.set('overview');
    this.scrollToStart();
  }

  private show(key: StepKey): void {
    this.step.set(key);
    this.scrollToStart();
  }

  next(): void {
    if (this.step() === 'overview') {
      const incomplete = this.firstIncomplete();
      if (incomplete) {
        this.error.set(null);
        this.show(incomplete);
        return;
      }
      this.error.set(null);
      this.show('review');
      return;
    }
    const current = this.step();
    if (current === 'overview') return;
    const problem = this.stepProblem(current);
    if (problem) {
      this.error.set(problem);
      this.scrollToStart();
      return;
    }
    this.error.set(null);
    const steps = this.visibleSteps();
    const index = this.stepIndex();
    if (index < steps.length - 1) {
      this.show(steps[index + 1].key);
    }
  }

  onFormSubmit(): void {
    if (this.step() === 'overview' || !this.isLastStep()) {
      this.next();
      return;
    }
    this.submit();
  }

  back(): void {
    if (this.step() === 'overview') return;
    const index = this.stepIndex();
    this.error.set(null);
    if (index <= 0) {
      this.showOverview();
      return;
    }
    this.show(this.visibleSteps()[index - 1].key);
  }

  /** Jump back freely; jump ahead only past steps that are complete. */
  goTo(target: CreateView): void {
    if (target === 'overview') {
      this.showOverview();
      return;
    }
    const steps = this.visibleSteps();
    const targetIndex = steps.findIndex((item) => item.key === target);
    const currentIndex = this.step() === 'overview' ? -1 : this.stepIndex();
    if (targetIndex <= currentIndex) {
      this.error.set(null);
      this.show(target);
      return;
    }
    for (const item of steps.slice(Math.max(0, currentIndex), targetIndex)) {
      const problem = this.stepProblem(item.key);
      if (problem) {
        this.error.set(problem);
        this.show(item.key);
        return;
      }
    }
    this.error.set(null);
    this.show(target);
  }

  visibilityLabel(): string {
    if (this.form.controls.is_private.value) return 'Private';
    if (this.form.controls.show_on_landing.value) return 'Public · on the landing page';
    return 'Public';
  }

  /** Only sports that scouting covers can be opened to scouts. */
  scoutable(): boolean {
    return scoutingSportFor(this.form.controls.sport.value, this.scoutingCatalog()) !== null;
  }

  /** Kids boards never offer the question. Other scoutable sports ask once, and start off. */
  offersScouting(): boolean {
    if (this.selectedPreset() === 'kids') return false;
    if (this.form.controls.sport.value.trim().toLowerCase() === 'kids') return false;
    return this.scoutable();
  }

  submit(): void {
    if (this.form.invalid || this.saving()) {
      this.form.markAllAsTouched();
      const blocked = this.visibleSteps().find((item) => this.stepProblem(item.key));
      if (blocked) {
        this.error.set(this.stepProblem(blocked.key));
        this.show(blocked.key);
      }
      return;
    }

    this.saving.set(true);
    this.progress.set(this.fillSample() ? `Creating your ${this.sampleNoun()}…` : '');
    this.error.set(null);

    const raw = this.form.getRawValue();
    const preset = this.selectedPreset();
    const locked = this.scoringLocked();
    if (!this.pointsTable()) {
      saveCreateFixturePlan({
        mode: this.fixturePlan(),
        kickoff: this.fixtureKickoff || '15:00',
        kickoff_latest: this.fixtureKickoffLatest || '20:00',
        minutes_between_fixtures: Number(this.fixtureGapMinutes) || 0,
        double_round: !!this.fixtureDoubleRound,
      });
    }
    if (!this.pointsTable() && raw.format !== 'freeform') {
      this.ensureMatchEventDrafts();
    }
    const scoring_categories = this.namedDrafts().map((row) => {
      const maxRaw = row.max_points_per_award.trim();
      const maxValue = Number(maxRaw);
      const maxPoints =
        this.showsOutOf() && maxRaw && Number.isFinite(maxValue) && maxValue > 0
          ? String(Math.min(10000, maxValue))
          : undefined;
      return {
        name: row.name.trim(),
        description: row.description.trim(),
        points:
          this.pointsByVoting() && this.accumulateAsVoteCount() && row.affects_score
            ? '1'
            : row.points || (this.pointsTable() ? '1' : '0'),
        affects_score: row.affects_score,
        ...(maxPoints ? { max_points_per_award: maxPoints } : {}),
        ...(row.code ? { code: row.code } : {}),
        ...(this.showsMeasureGroups()
          ? { measure_group: row.measure_group || this.defaultMeasureGroup() }
          : {}),
      };
    });

    const settingsJson: Record<string, unknown> = {};
    if (this.isCustom() && this.pointsTable()) {
      settingsJson['score_all_on_criterion'] = this.scoreAllOnCriterion();
      settingsJson['points_by_voting'] = this.pointsByVoting();
      settingsJson['voting_visibility'] = this.pointsByVoting()
        ? this.votingVisibility()
        : 'secret';
      if (this.pointsByVoting()) {
        settingsJson['votes_per_member'] = this.votesPerMember();
        settingsJson['accumulate_as_vote_count'] = this.accumulateAsVoteCount();
        settingsJson['voting_open_to'] = raw.is_private ? 'members' : this.votingOpenTo();
      }
    }
    if (preset === 'scrabble' || preset === 'scrabble_words') {
      settingsJson['scrabble_dictionary'] = this.scrabbleDictionary();
    }
    if (this.playoffsAfterLeague()) {
      settingsJson['playoffs_after_league'] = true;
    }
    if (this.canManageMeasureGroups()) {
      settingsJson['measure_groups_enabled'] = this.measureGroupsOn();
      settingsJson['measure_groups'] = this.managedMeasureGroups().map((row) => ({
        key: row.key,
        label: row.label,
      }));
      if (preset === 'kids') {
        settingsJson['kids'] = {
          categories: this.managedMeasureGroups().map((row) => ({
            key: row.key,
            label: row.label,
          })),
        };
      }
    }

    if (preset === 'kids') {
      settingsJson['kids'] = {
        ...((settingsJson['kids'] as Record<string, unknown> | undefined) ?? {}),
        band: this.kidsBand(),
      };
    }

    const createFormat =
      preset === 'scrabble' || preset === 'scrabble_words' ? 'league' : raw.format;

    this.api
      .createCompetition({
        name: raw.name.trim(),
        entry_point: sessionStorage.getItem(ENTRY_POINT_KEY) || 'direct',
        description: raw.description.trim(),
        sport: raw.sport.trim(),
        format: createFormat,
        ...(createFormat === 'league_knockout'
          ? {
              cup_every_league_rounds: Number(raw.cup_every_league_rounds) || 3,
              cups: this.normalizedCups(),
            }
          : {}),
        ...(locked ? {} : { scoring_basis: this.scoringBasis(), scoring_categories }),
        ...(this.unitCountOptions() && this.unitCount() ? { unit_count: this.unitCount() } : {}),
        ...(this.isCustom() ? { participant_type: this.versusEntrants() } : {}),
        ...(this.isCustom() && !this.pointsTable()
          ? {
              league_points: {
                win: Number(this.winPoints() || 0),
                draw: Number(this.drawPoints() || 0),
                loss: Number(this.lossPoints() || 0),
              },
              table_bonus: this.tableBonusPayload(),
            }
          : {}),
        ...(Object.keys(settingsJson).length ? { settings_json: settingsJson } : {}),
        // When Paystack is on, create public/hidden first; Setup starts checkout from intent.
        // Family boards are always private.
        is_private: preset === 'kids' ? true : this.paymentsEnabled() ? false : raw.is_private,
        show_on_landing: this.paymentsEnabled() || preset === 'kids'
          ? false
          : !raw.is_private && raw.show_on_landing,
        open_to_scouts: this.offersScouting() && raw.open_to_scouts,
        starts_on: raw.starts_on || null,
        ends_on: raw.ends_on || null,
        timezone: raw.timezone,
        match_weekdays: this.scoringBasis() === 'criteria' ? [] : raw.match_weekdays,
        preset,
      })
      .subscribe({
        next: (competition) => {
          const payIntent = this.paymentsEnabled()
            ? raw.is_private
              ? 'private'
              : raw.show_on_landing
                ? 'landing'
                : null
            : null;
          const goSetup = () => {
            this.saving.set(false);
            this.progress.set('');
            if (preset === 'kids') {
              void this.navCtrl.navigateForward(`/tabs/family/${competition.id}`, {
                replaceUrl: true,
              });
              return;
            }
            const openSchedule =
              !this.pointsTable() &&
              !this.fillSample() &&
              this.fixturePlan() !== 'later';
            void this.navCtrl.navigateForward(`/tabs/competitions/${competition.id}/setup`, {
              replaceUrl: true,
              queryParams: {
                ...(payIntent ? { pay: payIntent } : {}),
                ...(openSchedule ? { section: 'schedule' } : {}),
              },
            });
          };
          if (!this.fillSample()) {
            goSetup();
            return;
          }
          this.progress.set(
            `Building the demo: ${this.samplePeople()}, fixtures, results and ratings. ` +
              'A few seconds…',
          );
          if (this.demoSeason() === 'finished') {
            const goTable = () => {
              this.saving.set(false);
              this.progress.set('');
              void this.navCtrl.navigateForward(competitionTabCommands(competition.id, 'standings'), {
                replaceUrl: true,
              });
            };
            this.api.generateDemoLeague(competition.id, 'finished').subscribe({ next: goTable, error: goSetup });
            return;
          }
          this.api.generateDemoLeague(competition.id).subscribe({
            next: () => goSetup(),
            error: () => goSetup(),
          });
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.progress.set('');
          this.error.set(extractErrorMessage(err, 'Could not create that competition.'));
        },
      });
  }

  private blankDraft(partial?: Partial<ScoringDraft>): ScoringDraft {
    const key = this.nextDraftKey++;
    const kpi =
      this.selectedPreset() === 'kpi' || this.selectedPreset() === 'workplace_kpi';
    return {
      key,
      name: partial?.name ?? '',
      description: partial?.description ?? '',
      points: partial?.points ?? '1',
      max_points_per_award:
        partial?.max_points_per_award ?? (kpi ? '10' : ''),
      affects_score: partial?.affects_score ?? true,
      code: partial?.code ?? '',
      measure_group: partial?.measure_group ?? this.defaultMeasureGroup(),
    };
  }

  private replaceScoring(categories: Preset['scoring_categories'] | null | undefined): void {
    if (!categories?.length) {
      this.scoringDrafts.set([this.blankDraft()]);
      return;
    }
    const fallbackGroup = this.defaultMeasureGroup();
    const kpi =
      this.selectedPreset() === 'kpi' || this.selectedPreset() === 'workplace_kpi';
    this.scoringDrafts.set(
      categories.map((category) => {
        const maxRaw = category.max_points_per_award;
        const maxPoints =
          maxRaw != null && String(maxRaw).trim() !== ''
            ? String(maxRaw)
            : kpi
              ? '10'
              : '';
        return this.blankDraft({
          name: category.name,
          description: category.description ?? '',
          points: kpi ? category.points || '1' : category.points,
          max_points_per_award: maxPoints,
          affects_score: category.affects_score,
          code: category.code,
          measure_group: category.measure_group || fallbackGroup,
        });
      }),
    );
  }

  private buildTimezones(): string[] {
    const local = localTimezone();
    const zones = new Set(TIMEZONES);
    zones.add(local);
    return [...zones].sort((a, b) => a.localeCompare(b));
  }
}
