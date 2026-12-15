import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';

import { competitionTabCommands, type CompetitionTab } from '../../core/competition-id.guard';
import { AlertController, IonBackButton, IonButton, IonButtons, IonCheckbox, IonContent, IonFooter, IonHeader, IonIcon, IonInput, IonItem, IonLabel, IonList, IonNote, IonSearchbar, IonSelect, IonSelectOption, IonSpinner, IonTextarea, IonTitle, IonToggle, IonToolbar, ToastController } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  alertCircle,
  briefcaseOutline,
  businessOutline,
  calendarOutline,
  chatbubbleEllipsesOutline,
  checkmarkCircle,
  chevronForwardOutline,
  ellipseOutline,
  eyeOutline,
  flagOutline,
  imageOutline,
  listOutline,
  openOutline,
  peopleOutline,
  personAddOutline,
  podiumOutline,
  ribbonOutline,
  trashOutline,
} from 'ionicons/icons';

import { ApiService } from '../../core/api.service';
import { COMMERCIAL, randAmount } from '../../core/commercial';
import { inspectEntrantCsv, inspectEntrantNames, parseEntrantNames } from '../../core/entrant-names';
import { describeApiError, extractErrorMessage, type ErrorFix } from '../../core/error-message';
import { formatPoints } from '../../core/grammar';
import { takeCreateFixturePlan } from '../../core/fixture-plan';
import { PaystackService } from '../../core/paystack.service';
import type { CompetitionOfficial, Horse } from '../../core/results.models';
import { ResultsService } from '../../core/results.service';
import type { LeagueScout } from '../../core/scouting.models';
import { ScoutingService } from '../../core/scouting.service';
import type {
  CompetitionDetail,
  CompetitionInvite,
  CompetitionSponsor,
  DraftBoard,
  GenerateFixturesRequest,
  Membership,
  Participant,
  PointsPolicy,
  ProfileSummary,
  ScoringCategory,
  VisibilityCheckoutKind,
} from '../../core/models';
import {
  competitionProgramme,
  competitionMeasureGroups,
  isKidsBoard,
  isKpiBoard,
  usesMeasureGroups,
  isPointsTable,
  isScoringLocked,
  accumulatesAsVoteCount,
  kidsHidesRanking,
  kpiGroupLabel,
  NEW_MEASURE_GROUP_VALUE,
  pointsByVoting,
  pointsMilestones,
  scoresAllOnCriterion,
  seedMeasureGroupsForPreset,
  showsCup as competitionShowsCup,
  showsFantasy,
  slugifyMeasureGroup,
  type CompetitionProgramme,
  type MeasureGroupOption,
  type PointsMilestoneDef,
  squadSizeOf,
  tableBonusOf,
  votesPerMember,
  votingOpenTo,
  votingVisibility,
} from '../../core/models';
import { ReleasesService } from '../../core/releases.service';
import { CommercialNoteComponent } from '../../shared/commercial-note.component';
import { ImageUploadFieldComponent } from '../../shared/image-upload-field.component';
import { BackHrefPipe } from '../../shared/back-href.pipe';
import {
  CompetitionNavComponent,
  type CompetitionNavTab,
} from './competition-nav.component';

type Section = 'menu' | 'look' | 'entrants' | 'scoring' | 'schedule' | 'officials' | 'scouting' | 'messages' | 'danger';

interface SetupCheck {
  id: Exclude<Section, 'menu' | 'danger'>;
  label: string;
  /** Short blurb shown on every checklist card. */
  description: string;
  /** Current state, or what is still missing when incomplete. */
  status: string;
  done: boolean;
  icon: string;
  /** Greyed out until another required section is ready (e.g. fixtures waiting on entrants). */
  locked?: boolean;
}
type ScheduleMode = 'generate' | 'add' | 'randomise';

type KpiPeriod = 'quarter' | 'semester' | 'year';
type KpiScoringCadence = 'daily' | 'weekly' | 'monthly' | 'quarter' | 'semester' | 'year';

const KPI_SCORING_CADENCES: Array<{ value: KpiScoringCadence; label: string }> = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Per week' },
  { value: 'monthly', label: 'Per month' },
  { value: 'quarter', label: 'Per quarter' },
  { value: 'semester', label: 'Per semester' },
  { value: 'year', label: 'Per year' },
];

function parseKpiScoringCadence(raw: unknown): KpiScoringCadence {
  const value = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (value === 'daily' || value === 'monthly' || value === 'quarter' || value === 'semester' || value === 'year') {
    return value;
  }
  // Legacy: checkbox stored weekly / none — default to weekly scoring.
  if (value === 'none') return 'weekly';
  return 'weekly';
}

function kpiScoringCadenceLabel(cadence: KpiScoringCadence): string {
  return KPI_SCORING_CADENCES.find((row) => row.value === cadence)?.label ?? 'Per week';
}

/** Inclusive end date for a KPI period that starts on `iso` (YYYY-MM-DD). */
function addKpiPeriod(iso: string, period: KpiPeriod): string {
  const [year, month, day] = iso.split('-').map(Number);
  if (!year || !month || !day) return iso;
  const start = new Date(year, month - 1, day);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  if (period === 'quarter') end.setMonth(end.getMonth() + 3);
  else if (period === 'semester') end.setMonth(end.getMonth() + 6);
  else end.setFullYear(end.getFullYear() + 1);
  end.setDate(end.getDate() - 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}`;
}

@Component({
  selector: 'fm-competition-setup',
  standalone: true,
  imports: [
    BackHrefPipe,
    IonBackButton,
    FormsModule,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonContent,
    IonFooter,
    IonLabel,
    IonList,
    IonItem,
    IonInput,
    IonTextarea,
    IonSelect,
    IonSelectOption,
    IonCheckbox,
    IonButton,
    IonIcon,
    IonNote,
    IonSearchbar,
    IonSpinner,
    IonToggle,
    CommercialNoteComponent,
    ImageUploadFieldComponent,
    CompetitionNavComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-header class="ion-no-border comp-sticky-header">
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button [defaultHref]="(backHref()) | backHref" />
        </ion-buttons>
        <ion-title>{{ sectionTitle() }}</ion-title>
      </ion-toolbar>
      <fm-competition-nav
        [competition]="competition()"
        active="setup"
        [canManage]="canManage()"
        (selected)="onCompetitionNav($event)"
      />
    </ion-header>

    <ion-content>
      @if (loading()) {
        <div class="centered"><ion-spinner name="crescent" /></div>
      } @else if (competition(); as comp) {
        <div class="setup-shell" [class.has-side]="canManage()">
          @if (canManage()) {
            <nav class="setup-side" aria-label="Setup sections">
              <button
                type="button"
                class="side-link"
                [class.on]="section() === 'menu'"
                (click)="showChecklist()"
              >
                <ion-icon name="list-outline" aria-hidden="true" />
                <span>Overview</span>
              </button>
              <p class="side-label">Required</p>
              @for (row of requiredRows(); track row.id) {
                <button
                  type="button"
                  class="side-link"
                  [class.on]="section() === row.id"
                  [class.done]="row.done"
                  [class.locked]="!!row.locked"
                  [class.incomplete]="!row.done"
                  (click)="setSection(row.id)"
                >
                  <ion-icon [name]="row.icon" aria-hidden="true" />
                  <span>{{ row.label }}</span>
                  @if (row.done) {
                    <ion-icon class="side-tick" name="checkmark-circle" aria-label="Done" />
                  } @else {
                    <ion-icon
                      class="side-gap"
                      name="alert-circle"
                      [attr.aria-label]="row.status"
                    />
                  }
                </button>
              }
              <p class="side-label">Optional</p>
              @for (row of optionalRows(); track row.id) {
                <button
                  type="button"
                  class="side-link"
                  [class.on]="section() === row.id"
                  [class.done]="row.done"
                  (click)="setSection(row.id)"
                >
                  <ion-icon [name]="row.icon" aria-hidden="true" />
                  <span>{{ row.label }}</span>
                  @if (row.done) {
                    <ion-icon class="side-tick" name="checkmark-circle" aria-label="Done" />
                  }
                </button>
              }
              @if (isOwner()) {
                <button
                  type="button"
                  class="side-link danger"
                  [class.on]="section() === 'danger'"
                  (click)="setSection('danger')"
                >
                  <ion-icon name="trash-outline" aria-hidden="true" />
                  <span>Delete</span>
                </button>
              }
            </nav>
          }
          <div class="setup-main">
        @if (section() === 'menu') {
          <div class="checklist">
            <p class="group-label">Required</p>
            @for (row of requiredRows(); track row.id) {
              <button
                type="button"
                class="check-row"
                [class.locked]="!!row.locked"
                [class.incomplete]="!row.done"
                (click)="setSection(row.id)"
              >
                <ion-icon [name]="row.icon" aria-hidden="true" />
                <span class="copy">
                  <strong>{{ row.label }}</strong>
                  <small class="description">{{ row.description }}</small>
                  <small class="status" [class.gap]="!row.done">{{ row.status }}</small>
                </span>
                @if (row.done) {
                  <ion-icon class="tick" name="checkmark-circle" aria-label="Done" />
                } @else {
                  <ion-icon
                    class="gap-mark"
                    name="alert-circle"
                    [attr.aria-label]="row.status"
                  />
                }
                <ion-icon class="chevron" name="chevron-forward-outline" aria-hidden="true" />
              </button>
            }
            <p class="group-label">Optional</p>
            @for (row of optionalRows(); track row.id) {
              <button type="button" class="check-row" (click)="setSection(row.id)">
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
          @if (!canManage()) {
            <button type="button" class="back-to-list" (click)="showChecklist()">All sections</button>
          } @else {
            <button type="button" class="back-to-list mobile-only" (click)="showChecklist()">Overview</button>
          }
          <h2 class="section-heading">{{ sectionTitle() }}</h2>
        @if (canManage() && (section() === 'look' || section() === 'entrants')) {
          <section class="branding">
            <h3 class="fm-section-title">Competition photos</h3>
            <p class="hint">
              Upload a logo and a wide background picture for this competition. They show on the
              league pages and cards.
            </p>
            <div class="photo-fields">
              <fm-image-upload-field
                label="Profile / logo picture"
                hint="Square mark for lists, cards and the header."
                icon="trophy-outline"
                [url]="comp.logo_url"
                [competitionId]="competitionId"
                [disabled]="lookBusy() === 'logo_url'"
                (changed)="setLook('logo_url', $event)"
              />
              <fm-image-upload-field
                label="Background picture"
                hint="Wide banner behind the competition."
                icon="image-outline"
                [url]="comp.banner_url"
                [wide]="true"
                [competitionId]="competitionId"
                [disabled]="lookBusy() === 'banner_url'"
                (changed)="setLook('banner_url', $event)"
              />
            </div>
            @if (section() === 'look') {
              <div class="sponsors">
                <h3 class="fm-section-title">Sponsors</h3>
                <p class="hint">
                  Sponsors marked visible appear on the competition background. Hidden ones stay
                  here until you turn them on.
                </p>
                @for (sponsor of comp.sponsors ?? []; track sponsor.id) {
                  <div class="sponsor-row">
                    @if (sponsor.logo_url) {
                      <img [src]="sponsor.logo_url" [alt]="" />
                    }
                    <div>
                      <strong>{{ sponsor.name }}</strong>
                      <small>{{ sponsor.visible ? 'Visible on the competition' : 'Hidden' }}</small>
                    </div>
                    <ion-toggle
                      [checked]="sponsor.visible"
                      [disabled]="sponsorBusy() === sponsor.id"
                      (ionChange)="setSponsorVisible(sponsor, $any($event).detail.checked)"
                      [attr.aria-label]="'Show ' + sponsor.name"
                    />
                    <ion-button
                      fill="clear"
                      color="danger"
                      [disabled]="sponsorBusy() === sponsor.id"
                      (click)="removeSponsor(sponsor)"
                    >
                      Remove
                    </ion-button>
                  </div>
                }
                <div class="sponsor-form">
                  <ion-input
                    label="Sponsor name"
                    labelPlacement="stacked"
                    fill="outline"
                    [value]="sponsorName()"
                    (ionInput)="sponsorName.set($any($event).detail.value ?? '')"
                  />
                  <ion-input
                    label="Website"
                    labelPlacement="stacked"
                    fill="outline"
                    placeholder="https://"
                    [value]="sponsorHref()"
                    (ionInput)="sponsorHref.set($any($event).detail.value ?? '')"
                  />
                  <fm-image-upload-field
                    label="Sponsor logo"
                    hint="Optional mark shown with the name."
                    icon="image-outline"
                    [url]="sponsorLogo()"
                    [competitionId]="competitionId"
                    [disabled]="sponsorBusy() === 'new'"
                    (changed)="sponsorLogo.set($event)"
                  />
                  <ion-item lines="none">
                    <ion-toggle
                      [checked]="sponsorVisible()"
                      (ionChange)="sponsorVisible.set($any($event).detail.checked)"
                    >
                      Visible on the competition
                    </ion-toggle>
                  </ion-item>
                  <ion-button
                    [disabled]="sponsorBusy() !== null || !sponsorName().trim()"
                    (click)="addSponsor()"
                  >
                    Add sponsor
                  </ion-button>
                </div>
              </div>
            }
          </section>
        }
        @switch (section()) {
          @case ('look') {
            @if (!canManage()) {
              <section class="branding">
                <h3 class="fm-section-title">Competition photos</h3>
                <p class="hint">
                  Only a competition owner or admin can change these photos. Sponsors and signed-in
                  profiles can message you in the competition inbox.
                </p>
                <ion-button
                  fill="outline"
                  size="small"
                  type="button"
                  (click)="openPartnersInbox()"
                >
                  Open competition inbox
                </ion-button>
                <div class="photo-preview-row">
                  <div class="photo-preview">
                    <span>Logo</span>
                    @if (comp.logo_url) {
                      <img [src]="comp.logo_url" alt="" />
                    } @else {
                      <em>Not set</em>
                    }
                  </div>
                  <div class="photo-preview wide">
                    <span>Background</span>
                    @if (comp.banner_url) {
                      <img [src]="comp.banner_url" alt="" />
                    } @else {
                      <em>Not set</em>
                    }
                  </div>
                </div>
              </section>
            }
          }
          @case ('entrants') {
            <h3 class="fm-section-title">Entrants ({{ participants().length }})</h3>
            @if (requiredGap('entrants'); as gap) {
              <p class="setup-gap" role="status">
                <ion-icon name="alert-circle" aria-hidden="true" />
                <span>{{ gap }}</span>
              </p>
            }

            @if (canManage() && showDemoTools()) {
              <div class="add-row demo-league">
                @if (demoActive()) {
                  <p class="hint">
                    This is a one-hour demo {{ sampleNoun() }}. Teams, officials
                    @if (!pointsTable() && entrantKind() === 'team') {
                      , picks, fixtures, player ratings, player stats and the league squad
                    } @else if (!pointsTable()) {
                      , picks and fixtures
                    } @else {
                      and results
                    }
                    are already filled in. The whole competition deletes
                    @if (demoExpiryLabel()) {
                      at {{ demoExpiryLabel() }}
                    } @else {
                      after one hour
                    }.
                  </p>
                  <div class="demo-actions">
                    <ion-button size="small" fill="outline" [disabled]="busy()" (click)="generateDemoLeague()">
                      Refresh demo
                    </ion-button>
                    <ion-button size="small" fill="clear" [disabled]="busy()" (click)="clearDemoLeague()">
                      Delete demo
                    </ion-button>
                  </div>
                } @else {
                  <p class="hint">
                    Skip the admin work and generate a one-hour demo {{ sampleNoun() }} with
                    {{ samplePeople() }}, officials
                    @if (!pointsTable() && entrantKind() === 'team') {
                      , picks, fixtures, player ratings, player stats and a league squad
                    } @else if (!pointsTable()) {
                      , picks and fixtures
                    }
                    already in place. It deletes itself after an hour.
                  </p>
                  <ion-button
                    size="small"
                    [disabled]="busy() || hasRealEntrants()"
                    (click)="generateDemoLeague()"
                  >
                    Generate a demo {{ sampleNoun() }}
                  </ion-button>
                  @if (hasRealEntrants()) {
                    <p class="hint">A demo has to start empty. Remove your own {{ samplePeople() }} first.</p>
                  }
                }
              </div>
            }

            @if (entrantKind() === 'team' && !isCombination()) {
              @if (!teamEntry()) {
                <p class="hint">
                  Choose how teams are filled.
                  @if (squadSize() > 0) {
                    A team needs at least {{ squadSize() }} players, and you can pick or draft more than that.
                  }
                  A competition uses one method — pick teams, or draft. You cannot switch later.
                </p>
                <div class="entry-modes">
                  <button type="button" (click)="setTeamEntry('pick')" [disabled]="busy()">
                    Pick teams
                  </button>
                  <button type="button" (click)="setTeamEntry('draft')" [disabled]="busy()">
                    Draft
                  </button>
                </div>
              } @else {
                <p class="hint">
                  @if (!entryOpen()) {
                    Name every team first. When the list is complete, start
                    {{ teamEntry() === 'pick' ? 'picking' : 'the draft' }}.
                    You can still add more teams later if a new club joins.
                  } @else if (teamEntry() === 'pick') {
                    Open a team and pick
                    @if (squadSize() > 0) {
                      at least {{ squadSize() }} profiles. You can pick more than that.
                    } @else {
                      players.
                    }
                    They accept before they count. Add a late team below any time, fill its squad, then regenerate the schedule with “Replace fixtures that have not been played” so they catch up.
                  } @else {
                    Draft
                    @if (squadSize() > 0) {
                      at least {{ squadSize() }} players onto each team. You can keep drafting after that.
                    } @else {
                      players onto each team.
                    }
                    They join when they are drafted. Add a late team below any time, fill its squad, then regenerate the schedule with “Replace fixtures that have not been played” so they catch up.
                  }
                </p>
              }
            }

            @if (isCombination() && !demoActive()) {
              <form class="add-row combo-form" (submit)="addCombination($event)">
                <p class="hint">
                  Each entrant is a horse with its rider. Results belong to the pair; the table also keeps
                  separate records for each horse, rider and trainer.
                </p>
                <label class="combo-field">
                  Horse
                  <select [value]="comboHorse()" (change)="comboHorse.set($any($event.target).value)">
                    <option value="">Choose a horse</option>
                    @for (horse of horseChoices(); track horse.id) {
                      <option [value]="horse.id" [selected]="horse.id === comboHorse()">
                        {{ horse.name }}{{ horse.registration_number ? ' · ' + horse.registration_number : '' }}
                      </option>
                    }
                  </select>
                </label>
                <ion-searchbar
                  placeholder="Search the horse registry"
                  [debounce]="250"
                  (ionInput)="searchHorses($any($event).detail?.value ?? '')"
                  (ionClear)="searchHorses('')"
                />
                <label class="combo-field">
                  Rider (or jockey)
                  <input [(ngModel)]="comboRiderName" name="comboRider" placeholder="Name" maxlength="120" />
                </label>
                <label class="combo-field">
                  Link a Fair Measure profile (optional)
                  <select [value]="comboRiderId()" (change)="comboRiderId.set($any($event.target).value)">
                    <option value="">No profile</option>
                    @for (profile of riderChoices(); track profile.id) {
                      <option [value]="profile.id" [selected]="profile.id === comboRiderId()">{{ profile.display_name || profile.email }}</option>
                    }
                  </select>
                </label>
                <label class="combo-field">
                  Trainer (optional)
                  <input [(ngModel)]="comboTrainerName" name="comboTrainer" placeholder="Name" maxlength="120" />
                </label>
                <div class="combo-actions">
                  <ion-button type="submit" size="small" [disabled]="busy() || !comboHorse() || (!comboRiderName.trim() && !comboRiderId())">
                    Enter the combination
                  </ion-button>
                  <ion-button type="button" size="small" fill="clear" (click)="openHorses()">Register a horse</ion-button>
                </div>
              </form>
            } @else if (!demoActive() && (entrantKind() !== 'team' || teamEntry())) {
              <form class="add-row" (submit)="addParticipant($event)">
                <p class="hint">
                  @if (profileEntrants() && pointsTable()) {
                    Search for a profile and add them. Each profile enters once, and the table ranks them on their total.
                  } @else if (profileEntrants()) {
                    Search for a profile and add them. Each profile enters once, plays the others, and the table ranks them on match results.
                  } @else if (entrantKind() === 'individual' && pointsTable()) {
                    Add each person by name. The table ranks them on their total.
                  } @else if (entrantKind() === 'individual') {
                    Add each person by name. They play each other, and the table ranks them on match results.
                  } @else if (entrantKind() === 'pair') {
                    Name the pair first. Open it and pick two profiles. Each person accepts before they are in.
                  } @else if (teamEntry() && !entryOpen()) {
                    Add the team name only. Do not pick or draft players until you start
                    {{ teamEntry() === 'pick' ? 'picking' : 'the draft' }}.
                  } @else if (teamEntry() === 'draft') {
                    Add another team any time. Draft
                    @if (squadSize() > 0) {
                      at least {{ squadSize() }} players onto it,
                    } @else {
                      players onto it,
                    }
                    then regenerate unplayed fixtures so the league catches up.
                  } @else if (teamEntry() === 'pick') {
                    Add another team any time, or import a CSV of team names. Open a team to pick
                    @if (squadSize() > 0) {
                      at least {{ squadSize() }} players,
                    } @else {
                      players,
                    }
                    then regenerate unplayed fixtures so the league catches up.
                  }
                </p>
                @if (teamEntry() === 'pick') {
                  <p class="hint csv-callout">
                    Import a club spreadsheet of team names below — CSV works for pick teams.
                  </p>
                }
                @if (profileEntrants()) {
                  <ion-searchbar
                    placeholder="Search profiles"
                    [debounce]="150"
                    (ionInput)="profileQuery.set($any($event).detail?.value ?? '')"
                    (ionClear)="profileQuery.set('')"
                  />
                  <ion-list class="profiles" lines="none">
                    @for (profile of visibleProfiles(); track profile.id) {
                      <ion-item>
                        <ion-label>
                          <h2>{{ profile.display_name || profile.email }}</h2>
                          <p>{{ profileNote(profile) }}</p>
                        </ion-label>
                        <ion-button
                          slot="end"
                          size="small"
                          [disabled]="profileBlocked(profile.id) || busy()"
                          (click)="addProfileEntrant(profile)"
                        >
                          Add
                        </ion-button>
                      </ion-item>
                    }
                  </ion-list>
                } @else {
                  <div class="paste-box">
                    <ion-textarea
                      [(ngModel)]="newParticipantName"
                      name="participant"
                      [placeholder]="entrantKind() === 'individual' ? 'Player name, or paste a list' : 'Team name, or paste a list'"
                      [autoGrow]="true"
                      rows="3"
                      (ionInput)="onEntrantInput($any($event).detail?.value ?? '')"
                      (ionClear)="onEntrantInput('')"
                    />
                    <p class="hint">One name per line, or separated by commas. Blank lines and repeats are left out.</p>
                    @if (listPreview()) {
                      <p class="preview-count">
                        {{ pastedNames().length }}
                        {{ entrantNoun(pastedNames().length) }} found
                      </p>
                      @if (pasteNote()) {
                        <p class="hint">{{ pasteNote() }}</p>
                      }
                      <ul class="paste-preview">
                        @for (name of pastedNames(); track $index) {
                          <li>
                            <input
                              [value]="name"
                              [attr.aria-label]="'Entrant ' + ($index + 1)"
                              maxlength="200"
                              (change)="renamePasted($index, $any($event.target).value)"
                            />
                            <button type="button" (click)="removePasted($index)">Remove</button>
                          </li>
                        }
                      </ul>
                    }
                    <div class="add-name">
                      <ion-button
                        type="submit"
                        size="small"
                        [disabled]="!canAddParticipant() || busy()"
                      >
                        @if (listPreview() && pastedNames().length) {
                          Add {{ pastedNames().length }} {{ entrantNoun(pastedNames().length) }}
                        } @else {
                          Add
                        }
                      </ion-button>
                      <label class="csv-import">
                        Import CSV
                        <input
                          type="file"
                          accept=".csv,text/csv,text/plain"
                          aria-label="Import a CSV of entrants"
                          (change)="importEntrantCsv($event)"
                        />
                      </label>
                    </div>
                    <p class="hint">For a club or organisation spreadsheet. A column named Name, Team, Club or Organisation is used. Otherwise the first column.</p>
                  </div>
                }
              </form>
            }

            @if (teamEntry() && !entryOpen() && participants().length >= 2) {
              <div class="add-row">
                <p class="hint">
                  {{ participants().length }} teams are named. Start
                  {{ teamEntry() === 'pick' ? 'picking' : 'the draft' }} when this is the full list.
                </p>
                <ion-button type="button" [disabled]="busy()" (click)="openTeamEntry()">
                  {{ teamEntry() === 'pick' ? 'Start picking' : 'Start the draft' }}
                </ion-button>
              </div>
            }

            @if (teamEntry() === 'draft' && entryOpen() && draftBoard(); as board) {
              <h3 class="fm-section-title">Draft</h3>
              @if (board.on_the_clock) {
                <p class="hint">
                  On the clock: {{ board.on_the_clock.name }}. Draft a profile onto that team.
                  Click Draft again to undo a pick.
                  @if (board.complete) {
                    Every team has the minimum of {{ squadSize() }}. You can keep drafting.
                  }
                </p>
              } @else {
                <p class="hint">Name the teams first, then draft profiles onto them.</p>
              }
              <ion-list inset="true">
                @for (team of board.teams; track team.id) {
                  <ion-item>
                    <ion-label>
                      <h2>{{ team.name }}</h2>
                      <p>
                        @if (team.accepted >= board.squad_size) {
                          {{ team.accepted }} drafted
                        } @else {
                          {{ team.accepted }} of {{ board.squad_size }} drafted
                        }
                      </p>
                    </ion-label>
                  </ion-item>
                }
              </ion-list>
              @if (board.teams.length) {
                <ion-searchbar
                  placeholder="Search profiles"
                  [debounce]="150"
                  (ionInput)="profileQuery.set($any($event).detail?.value ?? '')"
                  (ionClear)="profileQuery.set('')"
                />
                <ion-list class="profiles" lines="none">
                  @for (profile of visibleProfiles(); track profile.id) {
                    <ion-item>
                      <ion-label>
                        <h2>{{ profile.display_name || profile.email }}</h2>
                        <p>{{ profileNote(profile) }}</p>
                      </ion-label>
                      <ion-button
                        slot="end"
                        size="small"
                        [fill]="draftedTeam(profile.id) ? 'outline' : 'solid'"
                        [disabled]="draftBusy(profile.id)"
                        (click)="draftProfile(profile)"
                      >
                        Draft
                      </ion-button>
                    </ion-item>
                  }
                </ion-list>
              }
            }

            @if (participants().length === 0) {
              <div class="fm-empty">
                <ion-icon name="people-outline" aria-hidden="true" />
                <h3>No entrants yet</h3>
                <p>
                  @if (pointsTable()) {
                    Add the {{ entrantKind() === 'individual' ? 'people' : 'teams' }} who will score into the table.
                  } @else {
                    Add at least two {{ entrantKind() === 'individual' ? 'players' : 'teams' }} before generating a schedule.
                  }
                </p>
              </div>
            } @else {
              <div class="entrant-grid" role="list">
                @for (participant of participants(); track participant.id) {
                  <div
                    class="entrant-tile"
                    role="listitem"
                    [class.selected]="adminPickerFor() === participant.id"
                    [class.team]="participant.kind === 'team'"
                    [class.below-min]="belowSquadMinimum(participant)"
                  >
                    <button
                      type="button"
                      class="entrant-avatar"
                      [class.team]="participant.kind === 'team'"
                      [class.below-min]="belowSquadMinimum(participant)"
                      [attr.aria-label]="'Open ' + participant.name"
                      (click)="openTeam(participant, $event)"
                    >
                      @if (participant.logo_url) {
                        <img [src]="participant.logo_url" [alt]="" />
                      } @else {
                        <ion-icon name="people-outline" aria-hidden="true" />
                      }
                    </button>
                    <button
                      type="button"
                      class="entrant-name"
                      [class.below-min]="belowSquadMinimum(participant)"
                      (click)="openTeam(participant, $event)"
                    >
                      {{ participant.name }}
                      @if (isDemo(participant)) {
                        <small>Demo</small>
                      }
                    </button>
                    <p class="entrant-meta" [class.below-min]="belowSquadMinimum(participant)">
                      {{ entrantCardMeta(participant) }}
                    </p>
                    <div class="entrant-tile-actions">
                      @if (participant.kind === 'team' && canAssignTeamAdmins()) {
                        <button
                          type="button"
                          class="tile-action"
                          [disabled]="busy()"
                          [attr.aria-label]="'Add admin for ' + participant.name"
                          (click)="toggleAdminPicker(participant, $event)"
                        >
                          <ion-icon name="person-add-outline" aria-hidden="true" />
                        </button>
                      }
                      <button
                        type="button"
                        class="tile-action"
                        [attr.aria-label]="'Profile for ' + participant.name"
                        (click)="openTeam(participant, $event)"
                      >
                        <ion-icon name="open-outline" aria-hidden="true" />
                      </button>
                      @if (canManage() || isDemo(participant)) {
                        <button
                          type="button"
                          class="tile-action danger"
                          [attr.aria-label]="'Remove ' + participant.name"
                          (click)="removeParticipant(participant, $event)"
                        >
                          <ion-icon name="trash-outline" aria-hidden="true" />
                        </button>
                      }
                    </div>
                  </div>
                }
              </div>
              @if (adminPickerTeam(); as participant) {
                <div class="admin-picker" (click)="$event.stopPropagation()">
                  <div class="admin-picker-head">
                    <strong>{{ participant.name }}</strong>
                    <button type="button" class="tile-action" (click)="closeAdminPicker($event)">
                      Close
                    </button>
                  </div>
                  <p class="hint">
                    Search competition members and assign as many team admins as you need.
                    Admins open this team to pick any number of players.
                  </p>
                  <ion-searchbar
                    [debounce]="200"
                    [value]="adminSearch()"
                    placeholder="Search members"
                    (ionInput)="adminSearch.set(fieldValue($event))"
                    (click)="$event.stopPropagation()"
                  />
                  <ion-list lines="none">
                    @for (member of adminCandidatesFor(participant); track member.user.id) {
                      <ion-item>
                        <ion-label>
                          <h2>{{ member.user.display_name }}</h2>
                          <p>{{ member.member_email || member.role }}</p>
                        </ion-label>
                        <ion-button
                          slot="end"
                          size="small"
                          fill="outline"
                          [disabled]="busy()"
                          (click)="addTeamAdmin(participant, member.user.id, $event)"
                        >
                          Add
                        </ion-button>
                      </ion-item>
                    } @empty {
                      <ion-item>
                        <ion-label>
                          <p>
                            @if (adminSearch().trim()) {
                              No matching members.
                            } @else {
                              Every member who can be a team admin is already assigned.
                            }
                          </p>
                        </ion-label>
                      </ion-item>
                    }
                  </ion-list>
                  @if ((participant.admins ?? []).length) {
                    <p class="admin-current-label">Current admins</p>
                    <ion-list lines="none">
                      @for (admin of participant.admins ?? []; track admin.id) {
                        <ion-item>
                          <ion-label>
                            <h2>{{ admin.display_name }}</h2>
                          </ion-label>
                          <ion-button
                            slot="end"
                            size="small"
                            fill="clear"
                            color="danger"
                            [disabled]="busy()"
                            (click)="removeTeamAdmin(participant, admin.id, $event)"
                          >
                            Remove
                          </ion-button>
                        </ion-item>
                      }
                    </ion-list>
                  }
                </div>
              }
            }
          }

          @case ('scoring') {
            <h3 class="fm-section-title">{{ pointsTable() ? 'How points are earned' : 'Scoring types' }}</h3>
            @if (requiredGap('scoring'); as gap) {
              <p class="setup-gap" role="status">
                <ion-icon name="alert-circle" aria-hidden="true" />
                <span>{{ gap }}</span>
              </p>
            }
            <p class="hint">
              @if (scoringLocked() && isScrabbleWordsBoard()) {
                Word play adds each submitted word’s tile score (blanks, DL/TL, DW/TW,
                and bingo +50). At the end, leftover tiles are subtracted and the player
                who goes out gains everyone else’s leftovers. Pass, exchange and lost
                challenge record a 0-point turn so the history stays complete.
              } @else if (scoringLocked()) {
                This competition uses an official preset. Scoring categories and
                league points are fixed.
              } @else if (isKpi()) {
                Each KPI is something people can achieve. Logging a result adds
                what they achieved, multiplied by the per-unit value. Leave that
                at 1 to accumulate the number itself. Add your own custom measures
                any time with the form below.
              } @else if (pointsTable()) {
                Each measure adds to the table when you log what was achieved, multiplied
                by the per-unit value. Leave that at 1 to accumulate the number itself.
              } @else {
                Each type has a name, what it means, and how many points it is
                worth. A rugby try is 5, a missed chore might be −1. Turn off
                “counts toward the score” to record something without changing
                the total.
              }
            </p>

            @if (isScrabbleWordsBoard()) {
              <ion-list inset="true">
                <ion-item>
                  <ion-select
                    label="Dictionary"
                    labelPlacement="stacked"
                    interface="popover"
                    [value]="scrabbleDictionary()"
                    [disabled]="busy()"
                    (ionChange)="setScrabbleDictionary($any($event.detail.value))"
                  >
                    <ion-select-option value="csw">CSW (Collins)</ion-select-option>
                    <ion-select-option value="twl">TWL (NASPA)</ion-select-option>
                  </ion-select>
                </ion-item>
              </ion-list>
              <p class="hint">Preferred list for local spellings. Missing words are also checked against an online English dictionary before points are added.</p>
            }

            @if (!scoringLocked() && canManageMeasureGroups()) {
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
                    [checked]="groupedMeasures()"
                    [disabled]="busy()"
                    (ionChange)="setMeasureGroupsEnabled(!!$any($event).detail.checked)"
                    aria-label="Use measure groups"
                  />
                </div>
                @if (groupedMeasures()) {
                  <ul class="measure-groups-list">
                    @for (group of measureGroups(); track group.key) {
                      <li>
                        <ion-input
                          [value]="groupLabelValue(group)"
                          label="Group name"
                          labelPlacement="stacked"
                          maxlength="80"
                          [disabled]="busy()"
                          (ionInput)="onGroupLabelInput(group.key, fieldValue($event))"
                          (ionBlur)="confirmRenameMeasureGroup(group.key)"
                        />
                        <ion-button
                          fill="clear"
                          color="danger"
                          size="small"
                          type="button"
                          [disabled]="busy() || measureGroups().length <= 1"
                          (click)="confirmRemoveMeasureGroup(group)"
                          [attr.aria-label]="'Delete ' + group.label"
                        >
                          <ion-icon slot="icon-only" name="trash-outline" aria-hidden="true" />
                        </ion-button>
                      </li>
                    }
                  </ul>
                  <ion-button
                    fill="outline"
                    size="small"
                    type="button"
                    [disabled]="busy()"
                    (click)="promptNewMeasureGroup()"
                  >
                    <ion-icon slot="start" name="add-outline" />
                    Add group
                  </ion-button>
                }
              </div>
            }

            @if (!scoringLocked()) {
            <form class="add-category" (submit)="addCategory($event)">
              @if (groupedMeasures()) {
                <h4 class="add-measure-title">Add a measure</h4>
              }
              <ion-input
                [(ngModel)]="newCategoryName"
                name="categoryName"
                [label]="isKpi() || pointsTable() ? 'Measure' : 'Name'"
                labelPlacement="stacked"
                [placeholder]="isKpi() || pointsTable() ? 'e.g. Sales closed' : 'e.g. Try'"
                maxlength="120"
              />
              <ion-textarea
                [(ngModel)]="newCategoryDescription"
                name="categoryDescription"
                [label]="isKpi() || pointsTable() ? 'What you achieve' : 'What this means'"
                labelPlacement="stacked"
                [placeholder]="
                  isKpi() || pointsTable()
                    ? 'What does one unit of this measure mean?'
                    : 'When is this score awarded?'
                "
                autoGrow="true"
                rows="2"
                maxlength="2000"
              />
              @if (groupedMeasures()) {
                <ion-select
                  label="Group"
                  labelPlacement="stacked"
                  [(ngModel)]="newCategoryGroup"
                  name="categoryGroup"
                  interface="popover"
                  placeholder="Choose a group"
                  (ionChange)="onNewCategoryGroupChange(fieldValue($event))"
                >
                  <ion-select-option value="">Choose a group</ion-select-option>
                  @for (group of measureGroups(); track group.key) {
                    <ion-select-option [value]="group.key">{{ group.label }}</ion-select-option>
                  }
                  <ion-select-option [value]="newGroupValue">+ Add new group…</ion-select-option>
                </ion-select>
              }
              <div class="add-category-meta">
                @if (!voteCountTable()) {
                  <ion-input
                    class="points-input"
                    [(ngModel)]="newCategoryPoints"
                    name="categoryPoints"
                    [label]="isKpi() || pointsTable() ? 'Per unit' : 'Points'"
                    labelPlacement="stacked"
                    type="number"
                    inputmode="decimal"
                    [disabled]="newCategoryIsDeduction"
                  />
                }
                @if (isKpi() || pointsTable()) {
                  <ion-checkbox
                    [(ngModel)]="newCategoryIsDeduction"
                    name="categoryIsDeduction"
                    labelPlacement="end"
                    (ionChange)="onNewDeductionToggle($any($event).detail.checked)"
                  >
                    Deduct points
                  </ion-checkbox>
                }
                <ion-checkbox
                  [(ngModel)]="newCategoryAffectsScore"
                  name="categoryAffectsScore"
                  labelPlacement="end"
                >
                  {{
                    isKpi() || pointsTable() ? 'Counts toward the table' : 'Counts toward the score'
                  }}
                </ion-checkbox>
                <ion-button
                  type="submit"
                  size="small"
                  [disabled]="!canAddCategory() || busy()"
                >
                  {{ groupedMeasures() ? 'Add measure' : 'Add' }}
                </ion-button>
              </div>
              @if (showsOutOf()) {
                <ion-input
                  [(ngModel)]="newCategoryMaxPoints"
                  name="categoryMaxPoints"
                  [label]="outOfLabel()"
                  labelPlacement="stacked"
                  type="number"
                  inputmode="decimal"
                  min="0.01"
                  max="10000"
                  [placeholder]="outOfPlaceholder()"
                />
                <p class="hint out-of-hint">{{ outOfHint() }}</p>
              }
            </form>
            }

            @if (scoringLocked()) {
              <div class="scoring-list">
                @for (category of categories(); track category.id) {
                  <div class="score-row locked fm-card">
                    <div class="score-line">
                      <strong>{{ category.name }}</strong>
                      <span class="pts" [class.muted]="!category.affects_score">
                        @if (voteCountTable() && category.affects_score) {
                          1 vote each
                        } @else if (pointsTable()) {
                          {{ measurePointsLabel(category) }}
                        } @else {
                          {{ formatPointsLabel(category.points) }}
                        }
                        @if (!category.affects_score) {
                          · recorded only
                        }
                      </span>
                    </div>
                    @if (category.description) {
                      <p>{{ category.description }}</p>
                    }
                    @if (categoryMaxPointsValue(category)) {
                      <p class="out-of-line">Out of {{ categoryMaxPointsValue(category) }}</p>
                    }
                  </div>
                } @empty {
                  <p class="empty-scores hint">
                    {{ pointsTable() ? 'No KPIs yet.' : 'No scoring types yet.' }}
                  </p>
                }
              </div>
            } @else {
              <div class="scoring-list">
                @for (group of categoryGroups(); track group.key) {
                  @if (groupedMeasures() && group.label) {
                    <h4 class="measure-group-label">{{ group.label }}</h4>
                  }
                  @for (category of group.categories; track category.id) {
                    <div class="score-row fm-card">
                      <div class="score-head">
                        <ion-input
                          [label]="isKpi() || pointsTable() ? 'Measure' : 'Name'"
                          labelPlacement="stacked"
                          [value]="editValue(category.id, 'name', category.name)"
                          maxlength="120"
                          (ionInput)="bufferCategory(category.id, 'name', fieldValue($event))"
                          (ionBlur)="commitCategory(category, 'name')"
                        />
                        @if (!voteCountTable()) {
                          <ion-input
                            class="points"
                            [label]="isKpi() || pointsTable() ? 'Per unit' : 'Points'"
                            labelPlacement="stacked"
                            type="number"
                            inputmode="decimal"
                            [value]="editValue(category.id, 'points', category.points)"
                            (ionInput)="bufferCategory(category.id, 'points', fieldValue($event))"
                            (ionBlur)="commitCategory(category, 'points')"
                          />
                        } @else if (category.affects_score) {
                          <span class="pts muted">1 vote each</span>
                        }
                        <ion-button
                          fill="clear"
                          color="danger"
                          size="small"
                          type="button"
                          [attr.aria-label]="'Delete ' + category.name"
                          (click)="removeCategory(category)"
                        >
                          <ion-icon slot="icon-only" name="trash-outline" aria-hidden="true" />
                        </ion-button>
                      </div>
                      @if (groupedMeasures()) {
                        <ion-select
                          label="Group"
                          labelPlacement="stacked"
                          [value]="editValue(category.id, 'measure_group', category.measure_group || '')"
                          interface="popover"
                          (ionChange)="onCategoryGroupChange(category, fieldValue($event))"
                        >
                          @for (option of measureGroups(); track option.key) {
                            <ion-select-option [value]="option.key">{{ option.label }}</ion-select-option>
                          }
                          <ion-select-option [value]="newGroupValue">+ Add new group…</ion-select-option>
                        </ion-select>
                      }
                      <ion-textarea
                        [label]="isKpi() || pointsTable() ? 'What you achieve' : 'What this means'"
                        labelPlacement="stacked"
                        [value]="editValue(category.id, 'description', category.description)"
                        autoGrow="true"
                        rows="2"
                        maxlength="2000"
                        (ionInput)="bufferCategory(category.id, 'description', fieldValue($event))"
                        (ionBlur)="commitCategory(category, 'description')"
                      />
                      <ion-checkbox
                        labelPlacement="end"
                        [checked]="category.affects_score"
                        (ionChange)="
                          saveCategory(category, { affects_score: !!$any($event).detail.checked })
                        "
                      >
                        {{
                          isKpi() || pointsTable()
                            ? 'Counts toward the table'
                            : 'Counts toward the score'
                        }}
                      </ion-checkbox>
                      @if (showsOutOf()) {
                        <ion-input
                          [label]="outOfLabel()"
                          labelPlacement="stacked"
                          type="number"
                          inputmode="decimal"
                          min="0.01"
                          max="10000"
                          [placeholder]="outOfPlaceholder()"
                          [value]="
                            editValue(
                              category.id,
                              'max_points_per_award',
                              categoryMaxPointsValue(category)
                            )
                          "
                          (ionInput)="
                            bufferCategory(category.id, 'max_points_per_award', fieldValue($event))
                          "
                          (ionBlur)="commitCategory(category, 'max_points_per_award')"
                        />
                      }
                    </div>
                  }
                } @empty {
                  <p class="hint empty-scores">
                    {{ pointsTable() ? 'No KPIs yet. Add one above.' : 'No scoring types yet. Add one above.' }}
                  </p>
                }
              </div>
            }

            @if (pointsTable() && isCustom()) {
              <h3 class="fm-section-title">How scoring works</h3>
              <p class="hint">
                Prescribed criteria (admin enters points), voting, or both. Voting can be
                members only, or anyone signed in when the competition is public.
              </p>
              <ion-list inset="true">
                <ion-item>
                  <ion-select
                    label="Scoring type"
                    labelPlacement="stacked"
                    [value]="customScoringKind()"
                    [disabled]="busy()"
                    (ionChange)="setCustomScoringKind($any($event).detail.value)"
                  >
                    <ion-select-option value="prescribed">Prescribed criteria</ion-select-option>
                    <ion-select-option value="voting">Vote only (one ballot, vote-count table)</ion-select-option>
                    <ion-select-option value="both">Criteria + voting</ion-select-option>
                  </ion-select>
                </ion-item>
                @if (customScoringKind() !== 'voting') {
                  <ion-item>
                    <ion-checkbox
                      labelPlacement="end"
                      justify="start"
                      [checked]="scoreAllOnCriterion()"
                      [disabled]="busy()"
                      (ionChange)="setScoreAllOnCriterion($any($event).detail.checked === true)"
                    >
                      Score everyone on one criterion
                    </ion-checkbox>
                  </ion-item>
                }
                @if (votingEnabled()) {
                  <ion-item>
                    <ion-input
                      label="Votes per person (per round)"
                      labelPlacement="stacked"
                      type="number"
                      inputmode="numeric"
                      min="1"
                      max="100"
                      [value]="memberVoteBudget()"
                      [disabled]="busy()"
                      (ionBlur)="setVotesPerMember($any($event.target).value)"
                    />
                  </ion-item>
                  <ion-item>
                    <ion-select
                      label="Who can vote"
                      labelPlacement="stacked"
                      [value]="ballotOpenTo()"
                      [disabled]="busy() || competition()?.is_private"
                      (ionChange)="setVotingOpenTo($any($event).detail.value)"
                    >
                      <ion-select-option value="members">Members only</ion-select-option>
                      <ion-select-option value="public">Anyone signed in (public comps)</ion-select-option>
                    </ion-select>
                  </ion-item>
                  <ion-item>
                    <ion-select
                      label="Vote tallies"
                      labelPlacement="stacked"
                      [value]="ballotVisibility()"
                      [disabled]="busy()"
                      (ionChange)="setVotingVisibility($any($event).detail.value)"
                    >
                      <ion-select-option value="secret">Hide until close</ion-select-option>
                      <ion-select-option value="visible">Show live tallies</ion-select-option>
                    </ion-select>
                  </ion-item>
                }
              </ion-list>
              <ion-note class="footnote">
                @if (customScoringKind() === 'voting') {
                  The table total is vote count (1 per vote).
                } @else if (customScoringKind() === 'both') {
                  Voting rounds award each criterion’s point weight.
                }
                @if (customScoringKind() !== 'voting') {
                  Set an optional “Out of” max on each criterion. Leave blank for unlimited scoring.
                }
                Private competitions always keep voting to members.
              </ion-note>

              <h3 class="fm-section-title">Points milestones</h3>
              <p class="hint">
                Optional named goals that recur every N points — for example
                “Star sticker” every 50, “Treat” every 100. Fireworks play each time
                an entrant’s total crosses that mark again.
              </p>
              <ion-list inset="true">
                @for (item of milestones(); track item.id) {
                  <ion-item>
                    <ion-input
                      label="Name"
                      labelPlacement="stacked"
                      [value]="item.name"
                      maxlength="80"
                      [disabled]="busy()"
                      (ionBlur)="renameMilestone(item.id, $any($event.target).value)"
                    />
                    <ion-input
                      slot="end"
                      label="Every"
                      labelPlacement="stacked"
                      type="number"
                      inputmode="numeric"
                      min="1"
                      max="100000"
                      [value]="item.interval"
                      [disabled]="busy()"
                      (ionBlur)="setMilestoneEvery(item.id, $any($event.target).value)"
                      style="max-width: 7rem"
                    />
                    <ion-button
                      slot="end"
                      fill="clear"
                      color="danger"
                      size="small"
                      [disabled]="busy()"
                      (click)="removeMilestone(item.id)"
                    >
                      <ion-icon slot="icon-only" name="trash-outline" aria-label="Remove milestone" />
                    </ion-button>
                  </ion-item>
                }
                <ion-item lines="none">
                  <ion-input
                    label="New milestone name"
                    labelPlacement="stacked"
                    [(ngModel)]="newMilestoneName"
                    name="newMilestoneName"
                    maxlength="80"
                    placeholder="e.g. Star sticker"
                    [disabled]="busy()"
                  />
                </ion-item>
                <ion-item>
                  <ion-input
                    label="Points interval"
                    labelPlacement="stacked"
                    type="number"
                    inputmode="numeric"
                    min="1"
                    max="100000"
                    [(ngModel)]="newMilestoneInterval"
                    name="newMilestoneInterval"
                    placeholder="50"
                    [disabled]="busy()"
                  />
                  <ion-button
                    slot="end"
                    size="small"
                    [disabled]="busy() || !canAddMilestone()"
                    (click)="addMilestone()"
                  >
                    Add
                  </ion-button>
                </ion-item>
              </ion-list>
              @if (milestones().length) {
                <ion-note class="footnote">
                  @for (item of milestones(); track item.id; let last = $last) {
                    “{{ item.name }}” at {{ item.interval }}, {{ item.interval * 2 }},
                    {{ item.interval * 3 }}…@if (!last) { · }
                  }
                </ion-note>
              }
            }

            @if (pointsTable()) {
              <ion-note class="footnote">
                The table ranks by accumulated achievement. Win, draw and loss
                points are not used.
              </ion-note>
            } @else {
            <h3 class="fm-section-title">League points</h3>
            @if (policy(); as pol) {
              <ion-list inset="true">
                <ion-item>
                  <ion-input
                    label="Points for a win"
                    labelPlacement="stacked"
                    type="number"
                    inputmode="decimal"
                    [value]="trim(pol.win_points)"
                    [readonly]="scoringLocked()"
                    (ionBlur)="patchPolicy({ win_points: $any($event.target).value })"
                  />
                </ion-item>
                <ion-item>
                  <ion-input
                    label="Points for a draw"
                    labelPlacement="stacked"
                    type="number"
                    inputmode="decimal"
                    [value]="trim(pol.draw_points)"
                    [disabled]="!pol.allow_draws"
                    [readonly]="scoringLocked()"
                    (ionBlur)="patchPolicy({ draw_points: $any($event.target).value })"
                  />
                </ion-item>
                <ion-item>
                  <ion-input
                    label="Points for a loss"
                    labelPlacement="stacked"
                    type="number"
                    inputmode="decimal"
                    [value]="trim(pol.loss_points)"
                    [readonly]="scoringLocked()"
                    (ionBlur)="patchPolicy({ loss_points: $any($event.target).value })"
                  />
                </ion-item>
                <ion-item>
                  <ion-checkbox
                    labelPlacement="end"
                    justify="start"
                    [checked]="pol.allow_draws"
                    [disabled]="scoringLocked()"
                    (ionChange)="patchPolicy({ allow_draws: $any($event).detail.checked })"
                  >
                    Draws are possible
                  </ion-checkbox>
                </ion-item>
              </ion-list>
              <ion-note class="footnote">
                {{ leaguePointsNote() }}
                Tie-breakers are applied in this order:
                {{ pol.tiebreakers.join(', ') }}.
              </ion-note>
            }
            @if (!scoringLocked()) {
              <h3 class="fm-section-title">Bonus points</h3>
              <p class="hint">
                Extra table points from scoring, or from winning or losing by a set margin.
                Switch them off to keep the table as win, draw and loss only.
              </p>
              <ion-list inset="true">
                <ion-item>
                  <ion-toggle
                    labelPlacement="start"
                    justify="space-between"
                    [checked]="bonusEnabled()"
                    [disabled]="scoringLocked()"
                    (ionChange)="setBonusEnabled($any($event).detail.checked)"
                  >
                    Award bonus points
                  </ion-toggle>
                </ion-item>
                @if (bonusEnabled()) {
                  <ion-item>
                    <ion-select
                      label="Scoring bonus counts"
                      labelPlacement="stacked"
                      interface="action-sheet"
                      [value]="scoringBonusCode()"
                      [disabled]="scoringLocked()"
                      (ionChange)="scoringBonusCode.set($any($event).detail.value ?? ''); saveBonus()"
                    >
                      <ion-select-option value="">Match score</ion-select-option>
                      @for (category of categories(); track category.id) {
                        <ion-select-option [value]="category.code">{{ category.name }}</ion-select-option>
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
                      [readonly]="scoringLocked()"
                      (ionBlur)="scoringBonusThreshold.set($any($event.target).value); saveBonus()"
                    />
                  </ion-item>
                  <ion-item>
                    <ion-input
                      label="Scoring bonus points"
                      labelPlacement="stacked"
                      type="number"
                      inputmode="decimal"
                      [value]="scoringBonusPoints()"
                      [readonly]="scoringLocked()"
                      (ionBlur)="scoringBonusPoints.set($any($event.target).value); saveBonus()"
                    />
                  </ion-item>
                  <ion-item>
                    <ion-input
                      label="Winning-margin bonus at"
                      labelPlacement="stacked"
                      type="number"
                      inputmode="numeric"
                      [value]="winBonusMargin()"
                      [readonly]="scoringLocked()"
                      (ionBlur)="winBonusMargin.set($any($event.target).value); saveBonus()"
                    />
                  </ion-item>
                  <ion-item>
                    <ion-input
                      label="Winning-margin bonus points"
                      labelPlacement="stacked"
                      type="number"
                      inputmode="decimal"
                      [value]="winBonusPoints()"
                      [readonly]="scoringLocked()"
                      (ionBlur)="winBonusPoints.set($any($event.target).value); saveBonus()"
                    />
                  </ion-item>
                  <ion-item>
                    <ion-input
                      label="Losing bonus within"
                      labelPlacement="stacked"
                      type="number"
                      inputmode="numeric"
                      [value]="lossBonusMargin()"
                      [readonly]="scoringLocked()"
                      (ionBlur)="lossBonusMargin.set($any($event.target).value); saveBonus()"
                    />
                  </ion-item>
                  <ion-item>
                    <ion-input
                      label="Losing bonus points"
                      labelPlacement="stacked"
                      type="number"
                      inputmode="decimal"
                      [value]="lossBonusPoints()"
                      [readonly]="scoringLocked()"
                      (ionBlur)="lossBonusPoints.set($any($event.target).value); saveBonus()"
                    />
                  </ion-item>
                }
              </ion-list>
            }
            }
          }

          @case ('schedule') {
            @if (demoActive() && !pointsTable()) {
              <h3 class="fm-section-title">Fixtures</h3>
              <p class="hint">
                The demo scheduled its whole season automatically: league rounds on match days, a
                cup in between, finished results, matches live now and fixtures still to come. In
                your own competition, this is where you generate the schedule.
              </p>
              <ion-button expand="block" class="submit" (click)="openFixtures()">
                See the fixtures
              </ion-button>
            } @else if (!pointsTable()) {
              <h3 class="fm-section-title">Fixtures</h3>
              @if (!entrantsReadyForFixtures()) {
                <div class="fixtures-locked" role="status">
                  <ion-icon name="alert-circle" aria-hidden="true" />
                  <div>
                    <strong>Fixtures are locked</strong>
                    <p>
                      @if (teamsShortForSchedule().length) {
                        {{ squadsBeforeFixturesMessage(teamsShortForSchedule()) }}
                      } @else {
                        Add at least two entrants first. Schedule tools stay hidden until the
                        entrant list is ready.
                      }
                    </p>
                    <ion-button size="small" fill="outline" (click)="setSection('entrants')">
                      Go to Entrants
                    </ion-button>
                  </div>
                </div>
              } @else {
              @if (requiredGap('schedule'); as gap) {
                <p class="setup-gap" role="status">
                  <ion-icon name="alert-circle" aria-hidden="true" />
                  <span>{{ gap }}</span>
                </p>
              }
              <p class="hint">
                @if (competition()?.season_finished) {
                  This season is finished. Build a new season or knockout here, or use the buttons
                  on the competition page. Completed fixtures stay in the record.
                } @else {
                  Create fixtures one by one, generate a full schedule with set dates and times, or
                  randomise match days and kick-offs inside a window. Every fixture needs a start
                  date; an end date is optional.
                }
              </p>

              <ion-list inset="true">
                <ion-item>
                  <ion-select
                    label="How to schedule"
                    labelPlacement="stacked"
                    interface="popover"
                    [ngModel]="scheduleMode()"
                    (ngModelChange)="scheduleMode.set($event)"
                    name="scheduleMode"
                  >
                    <ion-select-option value="generate">
                      Generate schedule — set dates and times
                    </ion-select-option>
                    <ion-select-option value="add">
                      Add fixtures — pick teams, date and time
                    </ion-select-option>
                    <ion-select-option value="randomise">
                      Randomise schedule — random dates and times
                    </ion-select-option>
                  </ion-select>
                </ion-item>
              </ion-list>

              @if (scheduleMode() === 'add') {
                <h3 class="fm-section-title">Add a fixture</h3>
                <p class="hint">
                  Choose two entrants, a match date and a kick-off time. You can add as many as you need.
                </p>
                <ion-list inset="true">
                  <ion-item>
                    <ion-select
                      label="Home"
                      labelPlacement="stacked"
                      interface="popover"
                      [(ngModel)]="manual.homeId"
                      name="manualHome"
                    >
                      @for (participant of participants(); track participant.id) {
                        <ion-select-option [value]="participant.id">{{ participant.name }}</ion-select-option>
                      }
                    </ion-select>
                  </ion-item>
                  <ion-item>
                    <ion-select
                      label="Away"
                      labelPlacement="stacked"
                      interface="popover"
                      [(ngModel)]="manual.awayId"
                      name="manualAway"
                    >
                      @for (participant of participants(); track participant.id) {
                        <ion-select-option [value]="participant.id">{{ participant.name }}</ion-select-option>
                      }
                    </ion-select>
                  </ion-item>
                  <ion-item>
                    <ion-input
                      label="Match date"
                      labelPlacement="stacked"
                      type="date"
                      [(ngModel)]="manual.matchDate"
                      name="manualDate"
                    />
                  </ion-item>
                  <ion-item>
                    <ion-input
                      label="Kick-off time"
                      labelPlacement="stacked"
                      type="time"
                      [(ngModel)]="manual.kickoff"
                      name="manualKickoff"
                    />
                  </ion-item>
                  <ion-item>
                    <ion-input
                      label="Venue"
                      labelPlacement="stacked"
                      [(ngModel)]="manual.location"
                      name="manualLocation"
                      placeholder="Optional"
                    />
                  </ion-item>
                  <ion-item>
                    <ion-input
                      label="Label"
                      labelPlacement="stacked"
                      [(ngModel)]="manual.label"
                      name="manualLabel"
                      placeholder="Optional — e.g. Round 1"
                    />
                  </ion-item>
                </ion-list>

                @if (error()) {
                  <p class="fm-form-error" role="alert">
                    {{ error() }}
                    @if (errorFix(); as fix) {
                      <button type="button" class="fix-link" (click)="openErrorFix(fix)">{{ fix.label }}</button>
                    }
                  </p>
                }

                <ion-button
                  expand="block"
                  class="submit"
                  [disabled]="!entrantsReadyForFixtures() || busy()"
                  (click)="addManualFixture()"
                >
                  @if (busy()) {
                    <ion-spinner name="crescent" />
                  } @else {
                    Add fixture
                  }
                </ion-button>
                <ion-button expand="block" fill="outline" (click)="openFixtures()">
                  See the fixtures
                </ion-button>
              } @else {
                <h3 class="fm-section-title">
                  {{ scheduleMode() === 'randomise' ? 'Randomise schedule' : 'Generate schedule' }}
                </h3>
                <p class="hint">
                  @if (scheduleMode() === 'randomise') {
                    Builds the full league or knockout, then places each round on a random match day
                    and kick-off inside your date and time window.
                  } @else {
                    This creates the whole schedule at once with a fixed first match day and kick-off.
                    Completed fixtures are never touched.
                  }
                </p>

                <ion-list inset="true">
                  <ion-item>
                    <ion-select
                      label="Method"
                      labelPlacement="stacked"
                      interface="popover"
                      [(ngModel)]="generate.method"
                      name="method"
                      [disabled]="!!competition()?.format && competition()!.format !== 'freeform'"
                    >
                      <ion-select-option value="round_robin">
                        League — everyone plays everyone
                      </ion-select-option>
                      <ion-select-option value="knockout">
                        Knockout — single elimination
                      </ion-select-option>
                      <ion-select-option value="league_knockout">
                        League and knockout
                      </ion-select-option>
                    </ion-select>
                  </ion-item>

                  @if (generate.method === 'league_knockout') {
                    <ion-item>
                      <ion-input
                        label="Cup game after every"
                        labelPlacement="stacked"
                        type="number"
                        inputmode="numeric"
                        min="1"
                        [(ngModel)]="generate.cup_every_league_rounds"
                        name="cupEvery"
                      />
                    </ion-item>
                    @for (name of cupNames(); track $index) {
                      <ion-item>
                        <ion-input
                          label="Cup name"
                          labelPlacement="stacked"
                          [ngModel]="name"
                          (ngModelChange)="setCupName($index, $event)"
                          [name]="'cupName' + $index"
                        />
                        @if (cupNames().length > 1) {
                          <ion-button slot="end" fill="clear" (click)="removeCupName($index)">Remove</ion-button>
                        }
                      </ion-item>
                    }
                    <ion-item button="true" (click)="addCupName()">
                      <ion-label>Add another cup</ion-label>
                    </ion-item>
                    <ion-item>
                      <ion-button slot="start" size="small" [disabled]="busy()" (click)="saveCups()">
                        Save cups
                      </ion-button>
                    </ion-item>
                    <p class="hint">
                      Cups need unique names and run one at a time. Add or rename them here, then save.
                      The next cup starts after the current one is finished.
                    </p>
                  }

                  <ion-item>
                    <ion-input
                      id="fixture-starts-on"
                      [label]="scheduleMode() === 'randomise' ? 'From date' : 'Start date'"
                      labelPlacement="stacked"
                      type="date"
                      [(ngModel)]="generate.starts_on"
                      name="startsOn"
                      required
                    />
                  </ion-item>
                  <ion-item>
                    <ion-input
                      id="fixture-ends-on"
                      [label]="scheduleMode() === 'randomise' ? 'To date' : 'End date (optional)'"
                      labelPlacement="stacked"
                      type="date"
                      [(ngModel)]="generate.ends_on"
                      name="endsOn"
                    />
                  </ion-item>

                  @if (scheduleMode() === 'randomise') {
                    <ion-item>
                      <ion-input
                        id="fixture-kickoff"
                        label="Earliest kick-off"
                        labelPlacement="stacked"
                        type="time"
                        [(ngModel)]="generate.kickoff"
                        name="kickoff"
                      />
                    </ion-item>
                    <ion-item>
                      <ion-input
                        label="Latest kick-off"
                        labelPlacement="stacked"
                        type="time"
                        [(ngModel)]="generate.kickoff_latest"
                        name="kickoffLatest"
                      />
                    </ion-item>
                  } @else {
                    <ion-item>
                      <ion-input
                        id="fixture-kickoff"
                        label="Kick-off time"
                        labelPlacement="stacked"
                        type="time"
                        [(ngModel)]="generate.kickoff"
                        name="kickoff"
                      />
                    </ion-item>
                  }

                  <ion-item>
                    <ion-input
                      label="Venue"
                      labelPlacement="stacked"
                      [(ngModel)]="generate.location"
                      name="location"
                      placeholder="Optional"
                    />
                  </ion-item>

                  <ion-item>
                    <ion-input
                      label="Minutes between fixtures"
                      labelPlacement="stacked"
                      type="number"
                      inputmode="numeric"
                      [(ngModel)]="generate.minutes_between_fixtures"
                      name="gap"
                    />
                  </ion-item>

                  @if (generate.method === 'round_robin') {
                    <ion-item>
                      <ion-checkbox
                        labelPlacement="end"
                        justify="start"
                        [(ngModel)]="generate.double_round"
                        name="doubleRound"
                      >
                        Home and away (play each pairing twice)
                      </ion-checkbox>
                    </ion-item>
                  }

                  <ion-item>
                    <ion-checkbox
                      labelPlacement="end"
                      justify="start"
                      [(ngModel)]="generate.replace_existing"
                      name="replaceExisting"
                    >
                      Replace fixtures that have not been played
                    </ion-checkbox>
                  </ion-item>
                </ion-list>
                <p class="hint">
                  After a late team joins and has a squad, tick “Replace fixtures that have not been played”
                  so the schedule rebuilds for the full league. Finished matches stay on the table.
                </p>

                <div class="weekdays" id="fixture-weekdays">
                  <p class="label">Match days</p>
                  <div class="days">
                    @for (day of weekdays; track day.value) {
                      <button
                        type="button"
                        class="day"
                        [class.on]="selectedWeekdays().includes(day.value)"
                        (click)="toggleWeekday(day.value)"
                      >
                        {{ day.label }}
                      </button>
                    }
                  </div>
                </div>

                @if (error()) {
                  <p class="fm-form-error" role="alert">
                    {{ error() }}
                    @if (errorFix(); as fix) {
                      <button type="button" class="fix-link" (click)="openErrorFix(fix)">{{ fix.label }}</button>
                    }
                  </p>
                }

                <ion-button
                  expand="block"
                  class="submit"
                  [disabled]="!entrantsReadyForFixtures() || busy()"
                  (click)="generateFixtures()"
                >
                  @if (busy()) {
                    <ion-spinner name="crescent" />
                  } @else if (scheduleMode() === 'randomise') {
                    Randomise schedule
                  } @else {
                    Generate schedule
                  }
                </ion-button>
              }
              }
            } @else if (isKpi()) {
              <h3 class="fm-section-title">KPI schedule</h3>
              @if (requiredGap('schedule'); as gap) {
                <p class="setup-gap" role="status">
                  <ion-icon name="alert-circle" aria-hidden="true" />
                  <span>{{ gap }}</span>
                </p>
              }
              <p class="hint">
                Set how long the board runs, then choose how often scoring happens — daily, weekly,
                monthly, or by quarter, semester or year. There is no match list.
              </p>
              <ion-list inset="true">
                <ion-item>
                  <ion-select
                    label="Board period"
                    labelPlacement="stacked"
                    interface="popover"
                    [value]="kpiPeriod()"
                    [disabled]="busy() || !canManage()"
                    (ionChange)="setKpiPeriod($any($event).detail.value)"
                  >
                    <ion-select-option value="quarter">Quarterly</ion-select-option>
                    <ion-select-option value="semester">Per semester</ion-select-option>
                    <ion-select-option value="year">Per year</ion-select-option>
                  </ion-select>
                </ion-item>
                <ion-item>
                  <ion-input
                    label="Starts"
                    labelPlacement="stacked"
                    type="date"
                    [value]="kpiStartsOn()"
                    [disabled]="busy() || !canManage()"
                    (ionInput)="setKpiStartsOn(fieldValue($event))"
                  />
                </ion-item>
                <ion-item>
                  <ion-input
                    label="Ends"
                    labelPlacement="stacked"
                    type="date"
                    [value]="kpiEndsOn()"
                    [readonly]="true"
                  />
                </ion-item>
                <ion-item>
                  <ion-select
                    label="Scoring happens"
                    labelPlacement="stacked"
                    interface="popover"
                    [value]="kpiScoringCadence()"
                    [disabled]="busy() || !canManage()"
                    (ionChange)="setKpiScoringCadence($any($event).detail.value)"
                  >
                    @for (option of kpiScoringCadenceOptions; track option.value) {
                      <ion-select-option [value]="option.value">{{ option.label }}</ion-select-option>
                    }
                  </ion-select>
                </ion-item>
              </ion-list>
              <p class="hint">{{ kpiScheduleSummary() }}</p>
              <ion-list inset="true">
                <ion-item>
                  <ion-toggle
                    [checked]="requireManagerApproval()"
                    [disabled]="busy() || !canManage()"
                    (ionChange)="setRequireManagerApproval($any($event).detail.checked)"
                  >
                    Require manager approval
                  </ion-toggle>
                </ion-item>
              </ion-list>
              <p class="hint">
                When on, staff-logged entries stay pending until an organiser approves them on the
                Approvals tab. Organiser entries still count straight away.
              </p>
              @if (canManage() && kpiStartsOn()) {
                <ion-button
                  expand="block"
                  fill="outline"
                  [disabled]="busy()"
                  (click)="confirmCloseKpiPeriod()"
                >
                  Close period and start next
                </ion-button>
              }
            } @else {
              <h3 class="fm-section-title">When it runs</h3>
              @if (requiredGap('schedule'); as gap) {
                <p class="setup-gap" role="status">
                  <ion-icon name="alert-circle" aria-hidden="true" />
                  <span>{{ gap }}</span>
                </p>
              }
              <p class="hint">
                This board keeps a running total, so there is no match list. Set the dates and a short
                description people will see on the board.
              </p>
              <ion-list inset="true">
                <ion-item>
                  <ion-textarea
                    label="Description"
                    labelPlacement="stacked"
                    rows="3"
                    autoGrow="true"
                    maxlength="2000"
                    [value]="comp.description || ''"
                    [disabled]="busy() || !canManage()"
                    (ionBlur)="saveBoardDescription($any($event.target).value)"
                  />
                </ion-item>
                <ion-item>
                  <ion-input
                    type="date"
                    label="Starts"
                    labelPlacement="stacked"
                    [value]="comp.starts_on || ''"
                    [disabled]="busy() || !canManage()"
                    (ionBlur)="saveBoardDates({ starts_on: $any($event.target).value })"
                  />
                </ion-item>
                <ion-item>
                  <ion-input
                    type="date"
                    label="Ends (optional)"
                    labelPlacement="stacked"
                    [value]="comp.ends_on || ''"
                    [disabled]="busy() || !canManage()"
                    (ionBlur)="saveBoardDates({ ends_on: $any($event.target).value })"
                  />
                </ion-item>
              </ion-list>
            }
          }
          @case ('officials') {
            <h3 class="fm-section-title">Visibility</h3>
            <p class="hint">
              Public competitions can be found in the app. Private ones stay invite-only: people you
              invite get a notification and only join once they accept.
              @if (paymentsEnabled()) {
                Turning private or landing placement on uses Paystack (test):
                {{ privatePrice() }} private, {{ landingPrice() }} landing.
              }
            </p>
            <ion-list inset="true">
              <ion-item>
                <ion-toggle
                  [checked]="!comp.is_private"
                  [disabled]="busy() || !canManage() || (paymentsEnabled() && !comp.is_private)"
                  (ionChange)="onPublicToggle($any($event).detail.checked)"
                >
                  <ion-label>
                    <h2>{{ comp.is_private ? 'Private · invite only' : 'Public' }}</h2>
                    @if (comp.is_private) {
                      <p>Only invited people can see it and accept from notifications</p>
                    } @else if (paymentsEnabled()) {
                      <p>Use Pay private below to lock this competition</p>
                    }
                  </ion-label>
                </ion-toggle>
              </ion-item>
              @if (paymentsEnabled() && canManage() && !comp.is_private) {
                <ion-item lines="none">
                  <ion-button
                    expand="block"
                    [disabled]="busy()"
                    (click)="payFor('private')"
                  >
                    Pay {{ privatePrice() }} · make private
                  </ion-button>
                </ion-item>
              }
              <ion-item>
                <ion-toggle
                  [checked]="!!comp.show_on_landing"
                  [disabled]="
                    busy() ||
                    !canManage() ||
                    !!comp.is_private ||
                    (paymentsEnabled() && !comp.show_on_landing)
                  "
                  (ionChange)="onLandingToggle($any($event).detail.checked)"
                >
                  <ion-label>
                    <h2>
                      {{
                        comp.show_on_landing
                          ? 'Shown on the landing page'
                          : 'Hidden from the landing page'
                      }}
                    </h2>
                    @if (paymentsEnabled() && !comp.is_private && !comp.show_on_landing) {
                      <p>Use Pay landing below to feature this competition</p>
                    }
                  </ion-label>
                </ion-toggle>
              </ion-item>
              @if (paymentsEnabled() && canManage() && !comp.is_private && !comp.show_on_landing) {
                <ion-item lines="none">
                  <ion-button
                    expand="block"
                    fill="outline"
                    [disabled]="busy()"
                    (click)="payFor('landing')"
                  >
                    Pay {{ landingPrice() }} · show on landing
                  </ion-button>
                </ion-item>
              }
            </ion-list>
            @if (comp.is_private) {
              <p class="hint">Private competitions stay off the landing page. Make it public first.</p>
            }

            <h3 class="fm-section-title">Programme</h3>
            <p class="hint">
              Mark this competition as a corporate, government, or national and provincial programme
              when it belongs in those spaces. Leave it as community when it is a local or club league.
            </p>
            <div class="programme-list" role="radiogroup" aria-label="Programme">
              @for (option of programmeOptions; track option.value) {
                <button
                  type="button"
                  class="programme"
                  role="radio"
                  [attr.aria-checked]="selectedProgramme() === option.value"
                  [class.on]="selectedProgramme() === option.value"
                  [disabled]="busy() || !canManage()"
                  (click)="setProgramme(option.value)"
                >
                  <ion-icon [name]="option.icon" aria-hidden="true" />
                  <span>
                    <strong>{{ option.label }}</strong>
                    <small>{{ option.blurb }}</small>
                  </span>
                </button>
              }
            </div>

            @if (!pointsTable()) {
              <fm-commercial-note />

              <h3 class="fm-section-title">Game time</h3>
              <p class="hint">
                Every game needs a time limit and a referee before kickoff. Prescribed time is split into two
                halves; a half must end after it overruns by 10% of the prescribed time. Overtime is optional:
                set it to 0 or remove it. Saving applies to every game that has not started; an admin can still
                change one game on its match page.
              </p>
              <form class="add-row" (submit)="saveTimeLimits($event)">
                <ion-input
                  type="number"
                  inputmode="numeric"
                  min="1"
                  required
                  label="Time limit (required)"
                  labelPlacement="stacked"
                  [(ngModel)]="timeLimit"
                  name="timeLimit"
                  placeholder="Minutes"
                />
                <ion-input
                  type="number"
                  inputmode="numeric"
                  min="0"
                  label="Overtime"
                  labelPlacement="stacked"
                  [(ngModel)]="overtimeLimit"
                  name="overtime"
                  placeholder="0 for none"
                />
                <ion-button type="submit" size="small" [disabled]="busy() || !canManage() || !timeLimit">
                  Save
                </ion-button>
                @if (canManage() && overtimeLimit && overtimeLimit !== '0') {
                  <ion-button
                    type="button"
                    size="small"
                    fill="outline"
                    [disabled]="busy()"
                    (click)="removeOvertime()"
                  >
                    Remove overtime
                  </ion-button>
                }
              </form>

              <h3 class="fm-section-title">Stewards, judges and ground jury</h3>
              <p class="hint">
                @if (officialsRequired()) {
                  This competition's results are official: only these people can confirm or amend a result,
                  disqualify an entrant or record a vet elimination. Every change is logged with a reason.
                } @else {
                  Officials can confirm and amend results, and record eliminations. Every change is logged.
                }
              </p>
              <ion-list inset="true">
                @for (official of officials(); track official.id) {
                  <ion-item>
                    <ion-label>
                      <h2>{{ official.name }}</h2>
                      <p>{{ official.title_label }}</p>
                    </ion-label>
                    @if (canManage()) {
                      <ion-button slot="end" fill="clear" size="small" [disabled]="busy()" (click)="removeOfficial(official.id)">
                        Remove
                      </ion-button>
                    }
                  </ion-item>
                } @empty {
                  <ion-item><ion-label><p>No officials appointed yet.</p></ion-label></ion-item>
                }
              </ion-list>
              @if (canManage()) {
                <div class="add-row">
                  <label class="combo-field">
                    Role
                    <select [value]="officialTitle()" (change)="officialTitle.set($any($event.target).value)">
                      @for (title of officialTitles(); track title.key) {
                        <option [value]="title.key" [selected]="title.key === officialTitle()">{{ title.label }}</option>
                      }
                    </select>
                  </label>
                </div>
                <ion-searchbar
                  placeholder="Search profiles to appoint"
                  [debounce]="150"
                  (ionInput)="stewardQuery.set($any($event).detail?.value ?? '')"
                  (ionClear)="stewardQuery.set('')"
                />
                <ion-list class="profiles" lines="none">
                  @for (profile of stewardChoices(); track profile.id) {
                    <ion-item>
                      <ion-label>
                        <h2>{{ profile.display_name || profile.email }}</h2>
                        <p>{{ profile.email }}</p>
                      </ion-label>
                      <ion-button slot="end" size="small" [disabled]="busy()" (click)="appointOfficial(profile)">
                        Appoint
                      </ion-button>
                    </ion-item>
                  }
                </ion-list>
              }
            }

            <h3 class="fm-section-title">Admins</h3>
            <p class="hint">
              @if (pointsTable()) {
                The creator and admins choose who else can run this competition and add points.
              } @else {
                The creator and admins choose who else can run this competition. Referees are chosen on each game and score only that game.
              }
            </p>
            <ion-list inset="true">
              @for (membership of admins(); track membership.id) {
                <ion-item>
                  <ion-label>
                    <h2>{{ membership.user.display_name || membership.member_email }}</h2>
                    <p>{{ membership.role === 'owner' ? 'Creator' : 'Admin' }}</p>
                  </ion-label>
                  @if (canManage() && isOwner() && membership.role === 'admin') {
                    <ion-button slot="end" fill="clear" size="small" (click)="dismissAdmin(membership)">
                      Remove
                    </ion-button>
                  }
                </ion-item>
              }
              @for (invite of pendingInvites(); track invite.id) {
                <ion-item>
                  <ion-label>
                    <h2>{{ invite.user.display_name || 'Invited profile' }}</h2>
                    <p>Invited as {{ invite.role === 'admin' ? 'an admin' : invite.role === 'scorer' ? 'a scorer' : 'a member' }} · waiting for an answer</p>
                  </ion-label>
                  @if (canManage()) {
                    <ion-button slot="end" fill="clear" size="small" [disabled]="busy()" (click)="withdrawInvite(invite)">
                      Cancel
                    </ion-button>
                  }
                </ion-item>
              }
            </ion-list>
            @if (canManage()) {
              <ion-searchbar
                placeholder="Search profiles"
                [debounce]="150"
                (ionInput)="officialQuery.set($any($event).detail?.value ?? '')"
                (ionClear)="officialQuery.set('')"
              />
              <ion-list class="profiles" lines="none">
                @for (profile of officialChoices(); track profile.id) {
                  <ion-item>
                    <ion-label>
                      <h2>{{ profile.display_name || profile.email }}</h2>
                      <p>{{ profile.email }}</p>
                    </ion-label>
                    <ion-button slot="end" size="small" [disabled]="busy()" (click)="appointAdmin(profile)">
                      Make admin
                    </ion-button>
                  </ion-item>
                }
              </ion-list>
            }
          }
          @case ('scouting') {
            @if (showScouting()) {
            <h3 class="fm-section-title">Can scouts see your players' profiles and stats?</h3>
            <p class="hint">
              Off by default. Turning this on makes player names, stats and results visible to verified
              scouts and clubs.
            </p>
            <ion-list inset="true">
              <ion-item>
                <ion-toggle
                  [checked]="comp.open_to_scouts"
                  [disabled]="busy() || !canManage()"
                  (ionChange)="setOpenToScouts($any($event).detail.checked === true)"
                >
                  Open to scouts
                </ion-toggle>
              </ion-item>
            </ion-list>
            @if (comp.open_to_scouts) {
            <ion-list inset="true">
              <ion-item>
                <ion-select
                  label="Competition level"
                  labelPlacement="stacked"
                  interface="popover"
                  placeholder="Not set"
                  [value]="comp.settings_json['level'] ?? ''"
                  [disabled]="busy() || !canManage()"
                  (ionChange)="setLevel($any($event).detail.value)"
                >
                  @for (level of competitionLevels; track level.key) {
                    <ion-select-option [value]="level.key">{{ level.label }}</ion-select-option>
                  }
                </ion-select>
              </ion-item>
            </ion-list>
            <p class="hint">Scouts can search for players by the level they play at: the highest level of their teams' competitions.</p>

            @if (canManage()) {
              <div class="add-row">
                <p class="hint">
                  Admins can pick, change and republish the league squad at any time — add or drop
                  players, move them between positions, then publish again.
                </p>
                <ion-button size="small" (click)="openSquad()">
                  <ion-icon slot="start" name="shirt-outline" aria-hidden="true" />
                  Amend league squad
                </ion-button>
              </div>
            }

            <h3 class="fm-section-title">League scouts</h3>
            <p class="hint">
              League scouts follow this league and help pick its squad with you. They need a scout role in a
              scouting organisation; add them with the email they sign in with.
            </p>
            <ion-list inset="true">
              @for (scout of leagueScouts(); track scout.id) {
                <ion-item>
                  <ion-label>
                    <h2>{{ scout.name }}</h2>
                    <p>{{ scout.organisation ?? 'Independent scout' }}</p>
                  </ion-label>
                  @if (canManage()) {
                    <ion-button slot="end" fill="clear" size="small" [disabled]="busy()" (click)="removeScout(scout.id)">
                      Remove
                    </ion-button>
                  }
                </ion-item>
              } @empty {
                <ion-item><ion-label><p>No scouts attached yet.</p></ion-label></ion-item>
              }
            </ion-list>
            @if (canManage()) {
              <form class="add-row" (submit)="addScout($event)">
                <ion-input
                  type="email"
                  label="Scout's email"
                  labelPlacement="stacked"
                  [(ngModel)]="scoutEmail"
                  name="scoutEmail"
                  placeholder="scout@club.org"
                />
                <ion-button type="submit" size="small" [disabled]="busy() || !scoutEmail.trim()">Add scout</ion-button>
              </form>
            }
            }
            } @else {
              <p class="hint">Scouting is not used for this competition.</p>
            }
          }
          @case ('messages') {
            <section>
              <h3 class="fm-section-title">Messages</h3>
              <p class="hint">
                Reminders stay in the app and on web push, which are free. WhatsApp and SMS stay
                off until you turn them on here. If you do, Fair Measure sends you one digest a
                week. It does not send a message every time someone scores.
              </p>
              @if (comp.message_policy; as policy) {
                <p class="hint">
                  WhatsApp utility messages are {{ cents(policy.whatsapp_utility_cents) }} each.
                  Marketing messages are {{ cents(policy.whatsapp_marketing_cents) }}. A weekly
                  digest is about {{ cents(policy.whatsapp_utility_cents * 4) }} a month.
                  Fair Measure stops at {{ policy.effective_daily_cap }} paid messages a day for
                  this league
                  @if (policy.daily_limit === null) {
                    unless you set a higher limit.
                  } @else {
                    (the limit you set).
                  }
                  Sent today: {{ policy.sent_today }}.
                </p>
                @if (canManage()) {
                  <div class="add-row">
                    <ion-button [disabled]="busy()" (click)="setPaidChannel('whatsapp', !policy.whatsapp)">
                      {{ policy.whatsapp ? 'Turn off WhatsApp' : 'Turn on WhatsApp' }}
                    </ion-button>
                    <ion-button fill="outline" [disabled]="busy()" (click)="setPaidChannel('sms', !policy.sms)">
                      {{ policy.sms ? 'Turn off SMS' : 'Turn on SMS' }}
                    </ion-button>
                  </div>
                  @if (policy.whatsapp || policy.sms) {
                    <form class="add-row" (submit)="savePaidLimit($event)">
                      <ion-input
                        type="number"
                        inputmode="numeric"
                        label="Daily paid-message limit"
                        labelPlacement="stacked"
                        fill="outline"
                        [value]="paidLimitDraft()"
                        (ionInput)="paidLimitDraft.set($any($event).detail.value ?? '')"
                      />
                      <p class="hint">
                        Leave this empty to keep the cap at {{ policy.platform_daily_cap }}.
                        @if (raisedLimitCost(); as cost) {
                          {{ cost }}
                        }
                      </p>
                      <ion-button type="submit" size="small" [disabled]="busy()">Save limit</ion-button>
                    </form>
                  }
                }
              }
            </section>
          }
          @case ('danger') {
            @if (isOwner()) {
              <section class="danger-zone">
                <h3 class="fm-section-title">Danger zone</h3>
                @if (purgeOnDelete()) {
                  <p class="hint">
                    Your testing account permanently wipes {{ comp.name }}: fixtures, scores, members
                    and the feed. This cannot be restored.
                  </p>
                } @else {
                  <p class="hint">
                    Deleting hides {{ comp.name }} from My leagues, Discover and search. Scores, fixtures
                    and the feed are kept, and you can restore it from My leagues.
                  </p>
                }
                <p class="hint">
                  Type <strong>{{ comp.name }}</strong> below to unlock delete.
                </p>
                <ion-input
                  label="Competition name"
                  labelPlacement="stacked"
                  fill="outline"
                  [ngModel]="deleteName()"
                  (ngModelChange)="setDeleteName($event)"
                  (ionInput)="setDeleteName($any($event).detail?.value)"
                  [placeholder]="comp.name"
                  autocomplete="off"
                  enterkeyhint="done"
                />
                @if (deleteName().trim() && !nameMatches()) {
                  <p class="hint err-hint" role="status">That does not match {{ comp.name }}.</p>
                }
                <ion-button
                  expand="block"
                  color="danger"
                  type="button"
                  [disabled]="busy() || !nameMatches()"
                  (click)="deleteCompetition()"
                >
                  {{ purgeOnDelete() ? 'Wipe competition permanently' : 'Delete competition' }}
                </ion-button>
              </section>
            }
          }
        }
        }
          </div>
        </div>
      }
    </ion-content>
    @if (!loading() && competition() && canManage()) {
      <ion-footer>
        <div class="next-bar">
          <p class="progress">{{ progressLine() }}</p>
          @if (explainOpen() && openBlockers().length) {
            <ul class="readiness">
              @for (row of openBlockers(); track row.id) {
                <li>
                  <strong>{{ row.label }}.</strong>
                  {{ row.status }}. {{ row.why }}
                </li>
              }
            </ul>
          }
          @if (openError()) {
            <p class="open-error" role="alert">{{ openError() }}</p>
          }
          <ion-button
            expand="block"
            [class.waiting]="!readyToOpen()"
            [attr.aria-disabled]="readyToOpen() ? null : 'true'"
            (click)="openOrExplain()"
          >
            Open competition
          </ion-button>
        </div>
      </ion-footer>
    }
  `,
  styleUrl: './competition-setup.page.scss',
})
export class CompetitionSetupPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly paystack = inject(PaystackService);
  private readonly scouting = inject(ScoutingService);
  private readonly results = inject(ResultsService);
  private readonly releases = inject(ReleasesService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);

  readonly programmeOptions: Array<{
    value: CompetitionProgramme;
    label: string;
    blurb: string;
    icon: string;
  }> = [
    {
      value: '',
      label: 'Community',
      blurb: 'Local clubs, friends and everyday leagues.',
      icon: 'people-outline',
    },
    {
      value: 'corporate',
      label: 'Corporate',
      blurb: 'Workplace leagues, brand, kit and broadcast boards.',
      icon: 'briefcase-outline',
    },
    {
      value: 'government',
      label: 'Government',
      blurb: 'Schools, municipalities and public-sector competitions.',
      icon: 'business-outline',
    },
    {
      value: 'national_provincial',
      label: 'National and provincial programmes',
      blurb: 'Ward to provincial and national pathways with public tables.',
      icon: 'flag-outline',
    },
  ];

  constructor() {
    addIcons({
      alertCircle,
      briefcaseOutline,
      businessOutline,
      peopleOutline,
      personAddOutline,
      openOutline,
      podiumOutline,
      calendarOutline,
      flagOutline,
      imageOutline,
      ribbonOutline,
      eyeOutline,
      chatbubbleEllipsesOutline,
      checkmarkCircle,
      ellipseOutline,
      chevronForwardOutline,
      listOutline,
      trashOutline,
    });
  }

  competitionId = '';
  private requestedSection: Section | null = null;
  /** When true, keep Overview instead of jumping to the first unfinished section. */
  private keepOverview = false;

  readonly paymentsEnabled = signal(false);
  readonly privatePrice = signal(randAmount(COMMERCIAL.payments.privateCents));
  readonly landingPrice = signal(randAmount(COMMERCIAL.payments.landingCents));
  readonly competition = signal<CompetitionDetail | null>(null);
  readonly participants = signal<Participant[]>([]);
  readonly categories = signal<ScoringCategory[]>([]);
  readonly profiles = signal<ProfileSummary[]>([]);
  readonly profileQuery = signal('');
  readonly selectedProfileIds = signal<string[]>([]);
  readonly draftBoard = signal<DraftBoard | null>(null);
  readonly memberships = signal<Membership[]>([]);
  /** Invites sent from here that are still waiting for the person's answer. */
  readonly pendingInvites = signal<CompetitionInvite[]>([]);
  readonly officialQuery = signal('');
  readonly policy = signal<PointsPolicy | null>(null);
  readonly bonusEnabled = signal(false);
  readonly scoringBonusCode = signal('');
  readonly scoringBonusThreshold = signal('4');
  readonly scoringBonusPoints = signal('1');
  readonly winBonusMargin = signal('');
  readonly winBonusPoints = signal('1');
  readonly lossBonusMargin = signal('7');
  readonly lossBonusPoints = signal('1');
  readonly loading = signal(true);
  readonly busy = signal(false);
  /** Which competition photo is currently saving — keeps the other field usable. */
  readonly lookBusy = signal<'logo_url' | 'banner_url' | null>(null);
  readonly sponsorName = signal('');
  readonly sponsorHref = signal('');
  readonly sponsorLogo = signal('');
  readonly sponsorVisible = signal(true);
  readonly sponsorBusy = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  readonly errorFix = signal<ErrorFix | null>(null);
  readonly section = signal<Section>('menu');
  readonly fixtureCount = signal<number | null>(null);
  readonly kidsCount = signal<number | null>(null);
  readonly deleteName = signal('');
  readonly nameMatches = computed(() => {
    const expected = (this.competition()?.name ?? '').trim();
    const typed = this.deleteName().trim();
    if (!expected || !typed) return false;
    return typed.localeCompare(expected, undefined, { sensitivity: 'accent' }) === 0;
  });

  setDeleteName(value: string | null | undefined): void {
    this.deleteName.set(value == null ? '' : String(value));
  }
  readonly leagueScouts = signal<LeagueScout[]>([]);
  scoutEmail = '';
  readonly selectedWeekdays = signal<number[]>([5]);
  /** Which team tile has the inline admin search open. */
  readonly adminPickerFor = signal<string | null>(null);
  readonly adminSearch = signal('');
  readonly adminPickerTeam = computed(() => {
    const id = this.adminPickerFor();
    if (!id) return null;
    return this.participants().find((row) => row.id === id) ?? null;
  });

  readonly pointsTable = computed(() => {
    const competition = this.competition();
    return competition ? isPointsTable(competition) : false;
  });

  readonly entrantCount = computed(() => {
    if (this.isKidsCompetition()) return this.kidsCount() ?? this.participants().length;
    return this.participants().length;
  });

  /**
   * Match fixtures need two sides, and (for team leagues) every squad must meet
   * the accepted/drafted minimum before schedule tools unlock.
   */
  readonly entrantsReadyForFixtures = computed(() => {
    if (this.participants().length < 2) return false;
    if (this.needsSquadMinimum() && this.teamsShortForSchedule().length > 0) return false;
    return true;
  });

  readonly requiredRows = computed((): SetupCheck[] => [
    this.entrantCheck(),
    this.scoringCheck(),
    this.scheduleCheck(),
  ]);

  requiredGap(id: SetupCheck['id']): string | null {
    const row = this.requiredRows().find((item) => item.id === id);
    if (!row || row.done) return null;
    return row.status;
  }

  readonly optionalRows = computed((): SetupCheck[] => {
    const rows = [this.lookCheck(), this.officialsCheck()];
    if (!this.isKpi()) rows.push(this.scoutingCheck());
    rows.push(this.messagesCheck());
    return rows;
  });

  readonly progressLine = computed(() => {
    const rows = this.requiredRows();
    const done = rows.filter((row) => row.done).length;
    return `${done} of ${rows.length} required done`;
  });

  readonly readyToOpen = computed(() => this.requiredRows().every((row) => row.done));
  readonly explainOpen = signal(false);
  readonly paidLimitDraft = signal('');
  readonly openError = signal<string | null>(null);
  readonly openBlockers = computed(() =>
    this.requiredRows()
      .filter((row) => !row.done)
      .map((row) => ({ ...row, why: this.whyItMatters(row.id) })),
  );

  readonly isCustom = computed(() => {
    const competition = this.competition();
    if (!competition) return false;
    const preset = String(competition.settings_json?.['preset'] ?? '');
    return preset === 'custom' || !preset;
  });

  readonly isKpi = computed(() => isKpiBoard(this.competition()));

  readonly kpiScoringCadenceOptions = KPI_SCORING_CADENCES;

  readonly kpiPeriod = computed<'quarter' | 'semester' | 'year'>(() => {
    const raw = String(this.competition()?.settings_json?.['kpi_period'] ?? 'quarter')
      .trim()
      .toLowerCase();
    if (raw === 'semester' || raw === 'year') return raw;
    return 'quarter';
  });

  readonly kpiScoringCadence = computed<KpiScoringCadence>(() =>
    parseKpiScoringCadence(this.competition()?.settings_json?.['kpi_sprint']),
  );

  readonly requireManagerApproval = computed(() =>
    Boolean(this.competition()?.settings_json?.['require_manager_approval']),
  );

  readonly kpiStartsOn = computed(() => this.competition()?.starts_on || '');

  readonly kpiEndsOn = computed(() => {
    const starts = this.kpiStartsOn();
    if (!starts) return '';
    return addKpiPeriod(starts, this.kpiPeriod());
  });

  kpiScheduleSummary(): string {
    const starts = this.kpiStartsOn();
    const ends = this.kpiEndsOn();
    const period =
      this.kpiPeriod() === 'semester'
        ? 'semester'
        : this.kpiPeriod() === 'year'
          ? 'year'
          : 'quarter';
    const scoring = `${kpiScoringCadenceLabel(this.kpiScoringCadence())} scoring.`;
    if (!starts) return `Pick a start date for this ${period}. ${scoring}`;
    return `Runs for one ${period}: ${this.shortDate(starts)} – ${this.shortDate(ends)}. ${scoring}`;
  }

  saveBoardDescription(raw: string): void {
    const competition = this.competition();
    if (!competition || this.busy() || !this.canManage()) return;
    const description = String(raw ?? '').trim();
    if (description === (competition.description || '').trim()) return;
    this.busy.set(true);
    this.api.updateCompetition(this.competitionId, { description }).subscribe({
      next: (updated) => {
        this.busy.set(false);
        this.applyCompetition(updated);
        void this.toast('Description saved.', 'success');
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not save the description.'), 'danger');
      },
    });
  }

  saveBoardDates(patch: { starts_on?: string; ends_on?: string }): void {
    const competition = this.competition();
    if (!competition || this.busy() || !this.canManage()) return;
    const body: { starts_on?: string | null; ends_on?: string | null } = {};
    if (patch.starts_on !== undefined) {
      const starts = String(patch.starts_on ?? '').trim() || null;
      if (starts === (competition.starts_on || null)) return;
      body.starts_on = starts;
    }
    if (patch.ends_on !== undefined) {
      const ends = String(patch.ends_on ?? '').trim() || null;
      if (ends === (competition.ends_on || null)) return;
      body.ends_on = ends;
    }
    if (!Object.keys(body).length) return;
    this.busy.set(true);
    this.api.updateCompetition(this.competitionId, body).subscribe({
      next: (updated) => {
        this.busy.set(false);
        this.applyCompetition(updated);
        void this.toast('Dates saved.', 'success');
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not save those dates.'), 'danger');
      },
    });
  }

  setKpiPeriod(value: string): void {
    const period = value === 'semester' || value === 'year' ? value : 'quarter';
    if (period === this.kpiPeriod() && this.competition()?.settings_json?.['kpi_period']) return;
    this.saveKpiSchedule({ period });
  }

  setKpiStartsOn(value: string): void {
    const starts = (value || '').trim();
    if (!starts || starts === this.kpiStartsOn()) return;
    this.saveKpiSchedule({ starts_on: starts });
  }

  setKpiScoringCadence(value: string): void {
    const cadence = parseKpiScoringCadence(value);
    if (cadence === this.kpiScoringCadence() && this.competition()?.settings_json?.['kpi_sprint'] !== undefined) {
      return;
    }
    this.saveKpiSchedule({ sprint: cadence });
  }

  setRequireManagerApproval(on: boolean): void {
    const competition = this.competition();
    if (!competition || this.busy() || !this.canManage()) return;
    if (Boolean(competition.settings_json?.['require_manager_approval']) === on) return;
    this.busy.set(true);
    this.api
      .updateCompetition(this.competitionId, {
        settings_json: {
          ...(competition.settings_json ?? {}),
          require_manager_approval: on,
        },
      })
      .subscribe({
        next: (updated) => {
          this.busy.set(false);
          this.competition.set({
            ...competition,
            ...updated,
            settings_json: {
              ...(competition.settings_json ?? {}),
              ...(updated.settings_json ?? {}),
              require_manager_approval: on,
            },
          });
          void this.toast(
            on ? 'Manager approval required for staff entries.' : 'Staff entries count straight away.',
            'success',
          );
        },
        error: (err: unknown) => {
          this.busy.set(false);
          void this.toast(extractErrorMessage(err, 'Could not update approval setting.'), 'danger');
        },
      });
  }

  async confirmCloseKpiPeriod(): Promise<void> {
    if (this.busy() || !this.canManage()) return;
    const sheet = await this.alerts.create({
      header: 'Close this period?',
      message:
        'Standings are archived as final results for this period. Totals reset and the next period starts from the day after the current end date.',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Close period', role: 'confirm' },
      ],
    });
    await sheet.present();
    const { role } = await sheet.onDidDismiss();
    if (role !== 'confirm') return;
    this.busy.set(true);
    this.api.closeKpiPeriod(this.competitionId).subscribe({
      next: (result) => {
        this.busy.set(false);
        const competition = this.competition();
        if (competition) {
          this.competition.set({
            ...competition,
            starts_on: result.starts_on,
            ends_on: result.ends_on,
          });
        }
        void this.toast(
          `${result.archived_label} archived. Next period ${result.starts_on} – ${result.ends_on}.`,
          'success',
        );
        this.load();
      },
      error: (err: unknown) => {
        this.busy.set(false);
        void this.toast(extractErrorMessage(err, 'Could not close the period.'), 'danger');
      },
    });
  }

  private saveKpiSchedule(options: {
    period?: 'quarter' | 'semester' | 'year';
    starts_on?: string;
    sprint?: KpiScoringCadence;
  }): void {
    const competition = this.competition();
    if (!competition || this.busy() || !this.canManage()) return;
    const period = options.period ?? this.kpiPeriod();
    const starts = options.starts_on ?? this.kpiStartsOn();
    const sprint = options.sprint ?? this.kpiScoringCadence();
    const ends = starts ? addKpiPeriod(starts, period) : null;
    this.busy.set(true);
    this.api
      .updateCompetition(this.competitionId, {
        starts_on: starts || null,
        ends_on: ends,
        settings_json: {
          ...(competition.settings_json ?? {}),
          kpi_period: period,
          kpi_sprint: sprint,
        },
      })
      .subscribe({
        next: (updated) => {
          this.busy.set(false);
          const scoringCategories = Array.isArray(updated.scoring_categories)
            ? updated.scoring_categories
            : this.categories();
          this.competition.set({
            ...competition,
            ...updated,
            scoring_categories: scoringCategories,
            settings_json: updated.settings_json ?? {
              ...(competition.settings_json ?? {}),
              kpi_period: period,
              kpi_sprint: sprint,
            },
          });
          this.categories.set(scoringCategories);
          void this.toast('KPI schedule saved.', 'success');
        },
        error: async (err: unknown) => {
          this.busy.set(false);
          await this.toast(extractErrorMessage(err, 'Could not save the KPI schedule.'), 'danger');
        },
      });
  }

  /**
   * Per-criterion “Out of” ceiling for any board with custom/editable scoring criteria
   * (KPI, custom points, clean-up, kids, and other points boards — not vote-only).
   */
  readonly showsOutOf = computed(() => {
    if (this.scoringLocked() || this.voteCountTable()) return false;
    if (this.customScoringKind() === 'voting') return false;
    return this.pointsTable() || this.isCustom();
  });

  readonly newGroupValue = NEW_MEASURE_GROUP_VALUE;

  outOfLabel(): string {
    return this.isKpi() ? 'Out of' : 'Out of (optional)';
  }

  outOfPlaceholder(): string {
    return this.isKpi() ? '10' : 'e.g. 10 — no limit if blank';
  }

  outOfHint(): string {
    if (this.isKpi()) {
      return 'KPI measures default to 1 per unit and Out of 10. Both stay editable. With those defaults a score entry cannot be more than 10 for that measure.';
    }
    return 'Caps how many points one award can add for this criterion. If Out of is 10 and each unit is 1, a score entry cannot be more than 10 for that criterion.';
  }

  /** Any editable points board — including custom — can turn groups on. */
  readonly canManageMeasureGroups = computed(() => {
    if (this.scoringLocked()) return false;
    return this.pointsTable();
  });

  /** KPI, clean-up, kids, or any board with groups switched on. */
  readonly groupedMeasures = computed(() => usesMeasureGroups(this.competition()));

  readonly defaultMeasureGroup = computed(() => {
    // KPI: prefer last used group; otherwise leave empty so the organiser must choose.
    if (this.isKpi()) return this.lastMeasureGroup || '';
    const first = this.measureGroups()[0]?.key;
    if (first) return first;
    const preset = String(this.competition()?.settings_json?.['preset'] ?? '');
    if (preset === 'kids') return 'chores';
    if (preset === 'clean_and_proud') return 'area';
    return 'attendance';
  });

  readonly measureGroups = computed<MeasureGroupOption[]>(() => {
    if (!this.groupedMeasures()) return [];
    const known = new Map(
      competitionMeasureGroups(this.competition()).map((row) => [row.key, row]),
    );
    const categories = this.categories();
    if (Array.isArray(categories)) {
      for (const category of categories) {
        const key = (category.measure_group || '').trim();
        if (key && key !== NEW_MEASURE_GROUP_VALUE && !known.has(key)) {
          known.set(key, { key, label: kpiGroupLabel(key) });
        }
      }
    }
    return [...known.values()];
  });

  /** Grouped measures listed under their group heading. */
  readonly categoryGroups = computed(() => {
    const categories = Array.isArray(this.categories()) ? this.categories() : [];
    if (!this.groupedMeasures()) {
      return [{ key: '', label: '', categories }];
    }
    const byKey = new Map<string, ScoringCategory[]>();
    for (const category of categories) {
      const key = (category.measure_group || '').trim() || 'other';
      byKey.set(key, [...(byKey.get(key) ?? []), category]);
    }
    const groups = this.measureGroups();
    const ordered: Array<{ key: string; label: string; categories: ScoringCategory[] }> = [];
    for (const group of groups) {
      const rows = byKey.get(group.key);
      if (rows?.length) ordered.push({ key: group.key, label: group.label, categories: rows });
      byKey.delete(group.key);
    }
    for (const [key, rows] of byKey) {
      ordered.push({ key, label: kpiGroupLabel(key === 'other' ? '' : key), categories: rows });
    }
    return ordered;
  });

  readonly scoreAllOnCriterion = computed(() => {
    const competition = this.competition();
    return competition ? scoresAllOnCriterion(competition) : false;
  });

  readonly votingEnabled = computed(() => {
    const competition = this.competition();
    return competition ? pointsByVoting(competition) : false;
  });

  readonly ballotVisibility = computed(() => {
    const competition = this.competition();
    return competition ? votingVisibility(competition) : 'secret';
  });

  readonly ballotOpenTo = computed(() => {
    const competition = this.competition();
    return competition ? votingOpenTo(competition) : 'members';
  });

  readonly memberVoteBudget = computed(() => {
    const competition = this.competition();
    return competition ? votesPerMember(competition) : 1;
  });

  readonly voteCountTable = computed(() => {
    const competition = this.competition();
    return competition ? accumulatesAsVoteCount(competition) : false;
  });

  readonly milestones = computed(() => {
    const competition = this.competition();
    return competition ? pointsMilestones(competition) : [];
  });

  newMilestoneName = '';
  newMilestoneInterval = '50';

  readonly customScoringKind = computed<'prescribed' | 'voting' | 'both'>(() => {
    if (!this.votingEnabled()) return 'prescribed';
    return this.voteCountTable() ? 'voting' : 'both';
  });

  squadSize(): number {
    const competition = this.competition();
    return competition ? squadSizeOf(competition) : 0;
  }

  readonly scoringLocked = computed(() => {
    const competition = this.competition();
    return competition ? isScoringLocked(competition) : false;
  });

  isScrabbleWordsBoard(): boolean {
    const preset = String(this.competition()?.settings_json?.['preset'] ?? '');
    return preset === 'scrabble' || preset === 'scrabble_words';
  }

  scrabbleDictionary(): string {
    const value = String(this.competition()?.settings_json?.['scrabble_dictionary'] ?? 'csw')
      .trim()
      .toLowerCase();
    return value === 'twl' ? 'twl' : 'csw';
  }

  setScrabbleDictionary(value: string): void {
    const next = value === 'twl' ? 'twl' : 'csw';
    if (next === this.scrabbleDictionary()) return;
    this.patchScoringSettings({ scrabble_dictionary: next }, `Dictionary set to ${next.toUpperCase()}.`);
  }

  private patchScoringSettings(
    patch: Record<string, unknown>,
    successMessage: string,
  ): void {
    const competition = this.competition();
    if (!competition || this.busy()) return;
    this.busy.set(true);
    this.api
      .updateCompetition(this.competitionId, {
        settings_json: { ...(competition.settings_json ?? {}), ...patch },
      })
      .subscribe({
        next: (updated) => {
          this.busy.set(false);
          // PATCH uses CompetitionWriteSerializer — scoring_categories is write-only
          // and omitted from the response. Keep the local list when it is missing.
          const scoringCategories = Array.isArray(updated.scoring_categories)
            ? updated.scoring_categories
            : this.categories();
          this.competition.set({
            ...competition,
            ...updated,
            scoring_categories: scoringCategories,
            settings_json: updated.settings_json ?? {
              ...(competition.settings_json ?? {}),
              ...patch,
            },
          });
          this.categories.set(scoringCategories);
          void this.toast(successMessage, 'success');
        },
        error: async (err: unknown) => {
          this.busy.set(false);
          await this.toast(extractErrorMessage(err, 'Could not update scoring options.'), 'danger');
        },
      });
  }

  /** Draft labels while editing; saved only after a confirm popup. */
  private readonly groupLabelDrafts = signal<Record<string, string>>({});

  private measureGroupSettingsPatch(
    groups: MeasureGroupOption[],
    enabled: boolean,
  ): Record<string, unknown> {
    const competition = this.competition();
    const patch: Record<string, unknown> = {
      measure_groups_enabled: enabled,
      measure_groups: groups.map((row) => ({ key: row.key, label: row.label })),
    };
    if (competition && isKidsBoard(competition)) {
      const kids = {
        ...((competition.settings_json?.['kids'] as Record<string, unknown> | undefined) ?? {}),
        categories: groups.map((row) => ({ key: row.key, label: row.label })),
      };
      patch['kids'] = kids;
    }
    return patch;
  }

  groupLabelValue(group: MeasureGroupOption): string {
    return this.groupLabelDrafts()[group.key] ?? group.label;
  }

  onGroupLabelInput(key: string, label: string): void {
    this.groupLabelDrafts.update((drafts) => ({ ...drafts, [key]: label }));
  }

  async setMeasureGroupsEnabled(enabled: boolean): Promise<void> {
    if (this.groupedMeasures() === enabled || this.busy()) return;
    const alert = await this.alerts.create({
      header: enabled ? 'Turn measure groups on?' : 'Turn measure groups off?',
      message: enabled
        ? 'Measures will be organised under groups on scoring and standings.'
        : 'Measures stay on the board, but groups will no longer apply.',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: enabled ? 'Turn on' : 'Turn off', role: 'confirm' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role !== 'confirm') {
      // Snap the toggle back — ionChange already flipped the control visually.
      const competition = this.competition();
      if (competition) this.competition.set({ ...competition });
      return;
    }

    let groups = competitionMeasureGroups(this.competition());
    if (enabled && !groups.length) {
      const preset = String(this.competition()?.settings_json?.['preset'] ?? '');
      groups = seedMeasureGroupsForPreset(preset);
      if (!groups.length) groups = [{ key: 'general', label: 'General' }];
    }
    this.patchScoringSettings(
      this.measureGroupSettingsPatch(groups, enabled),
      enabled ? 'Measure groups on.' : 'Measure groups off.',
    );
  }

  async confirmRenameMeasureGroup(key: string): Promise<void> {
    const draft = (this.groupLabelDrafts()[key] ?? '').trim().slice(0, 80);
    const current = this.measureGroups().find((row) => row.key === key);
    if (!current || !draft || draft === current.label) {
      this.groupLabelDrafts.update((drafts) => {
        const next = { ...drafts };
        delete next[key];
        return next;
      });
      return;
    }
    const alert = await this.alerts.create({
      header: 'Save group name?',
      message: `Rename “${current.label}” to “${draft}”.`,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Save', role: 'confirm' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    this.groupLabelDrafts.update((drafts) => {
      const next = { ...drafts };
      delete next[key];
      return next;
    });
    if (role !== 'confirm') return;

    const groups = this.measureGroups().map((row) =>
      row.key === key ? { ...row, label: draft } : row,
    );
    this.patchScoringSettings(this.measureGroupSettingsPatch(groups, true), 'Group renamed.');
  }

  async confirmRemoveMeasureGroup(group: MeasureGroupOption): Promise<void> {
    if (this.measureGroups().length <= 1) return;
    const alert = await this.alerts.create({
      header: `Delete ${group.label}?`,
      message: 'Measures in this group move to another group. This cannot be undone from here.',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Delete',
          role: 'destructive',
          handler: () => {
            void this.removeMeasureGroup(group.key);
          },
        },
      ],
    });
    await alert.present();
  }

  private async removeMeasureGroup(key: string): Promise<void> {
    const remaining = this.measureGroups().filter((row) => row.key !== key);
    if (!remaining.length) return;
    const fallback = remaining[0].key;
    const toMove = this.categories().filter((row) => (row.measure_group || '') === key);
    for (const category of toMove) {
      await new Promise<void>((resolve) => {
        this.api
          .updateScoringCategory(this.competitionId, category.id, {
            measure_group: fallback,
          })
          .subscribe({
            next: (updated) => {
              this.categories.update((rows) =>
                rows.map((row) => (row.id === updated.id ? updated : row)),
              );
              resolve();
            },
            error: () => resolve(),
          });
      });
    }
    this.patchScoringSettings(
      this.measureGroupSettingsPatch(remaining, true),
      'Group deleted.',
    );
    if (this.newCategoryGroup === key) this.newCategoryGroup = fallback;
  }

  async promptNewMeasureGroup(assignToCategory?: ScoringCategory): Promise<string | null> {
    const alert = await this.alerts.create({
      header: 'New measure group',
      message: 'Name the group, then confirm to save it on this board.',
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
        { text: 'Save group', role: 'confirm' },
      ],
    });
    await alert.present();
    const result = await alert.onDidDismiss();
    if (result.role !== 'confirm') {
      if (assignToCategory) {
        this.bufferCategory(
          assignToCategory.id,
          'measure_group',
          assignToCategory.measure_group || this.defaultMeasureGroup(),
        );
      } else {
        this.newCategoryGroup = this.defaultMeasureGroup();
      }
      return null;
    }
    const label = String(
      (result.data?.values as { label?: string } | undefined)?.label ?? '',
    ).trim();
    if (!label) {
      if (assignToCategory) {
        this.bufferCategory(
          assignToCategory.id,
          'measure_group',
          assignToCategory.measure_group || this.defaultMeasureGroup(),
        );
      } else {
        this.newCategoryGroup = this.defaultMeasureGroup();
      }
      return null;
    }
    let key = slugifyMeasureGroup(label) || 'group';
    const used = new Set(this.measureGroups().map((row) => row.key));
    if (used.has(key)) {
      let n = 2;
      while (used.has(`${key}-${n}`)) n += 1;
      key = `${key}-${n}`;
    }
    const groups = [...this.measureGroups(), { key, label }];
    this.patchScoringSettings(this.measureGroupSettingsPatch(groups, true), 'Group added.');
    if (assignToCategory) {
      this.bufferCategory(assignToCategory.id, 'measure_group', key);
      this.commitCategory(assignToCategory, 'measure_group');
    } else {
      this.newCategoryGroup = key;
    }
    return key;
  }

  async onNewCategoryGroupChange(value: string): Promise<void> {
    if (value === NEW_MEASURE_GROUP_VALUE) {
      await this.promptNewMeasureGroup();
      return;
    }
    this.newCategoryGroup = value;
  }

  async onCategoryGroupChange(category: ScoringCategory, value: string): Promise<void> {
    if (value === NEW_MEASURE_GROUP_VALUE) {
      await this.promptNewMeasureGroup(category);
      return;
    }
    this.bufferCategory(category.id, 'measure_group', value);
    this.commitCategory(category, 'measure_group');
  }

  setScoreAllOnCriterion(enabled: boolean): void {
    if (this.scoreAllOnCriterion() === enabled) return;
    this.patchScoringSettings(
      { score_all_on_criterion: enabled },
      enabled
        ? 'Add points will score everyone on one criterion together.'
        : 'Add points will score one entrant at a time.',
    );
  }

  setCustomScoringKind(kind: 'prescribed' | 'voting' | 'both'): void {
    if (kind === this.customScoringKind()) return;
    if (kind === 'prescribed') {
      this.patchScoringSettings(
        {
          points_by_voting: false,
          accumulate_as_vote_count: false,
          voting_open_to: 'members',
        },
        'Prescribed criteria only. Voting is off.',
      );
      return;
    }
    const accumulate = kind === 'voting';
    const budget = accumulate
      ? 1
      : this.memberVoteBudget() > 1
        ? this.memberVoteBudget()
        : 5;
    this.patchScoringSettings(
      {
        points_by_voting: true,
        accumulate_as_vote_count: accumulate,
        voting_visibility: this.ballotVisibility(),
        voting_open_to: this.ballotOpenTo(),
        votes_per_member: budget,
        ...(accumulate ? { score_all_on_criterion: false } : {}),
      },
      kind === 'voting'
        ? 'Voting on. One vote each; the table accumulates vote counts.'
        : 'Criteria plus voting. Rounds award each criterion’s point weight.',
    );
  }

  setVotingOpenTo(value: 'members' | 'public'): void {
    if (!this.votingEnabled() || this.ballotOpenTo() === value) return;
    if (this.competition()?.is_private && value === 'public') return;
    this.patchScoringSettings(
      { voting_open_to: value },
      value === 'public'
        ? 'Anyone signed in can vote while this competition is public.'
        : 'Only members can vote.',
    );
  }

  setVotesPerMember(raw: string | number | null | undefined): void {
    if (!this.votingEnabled()) return;
    const value = Math.floor(Number(raw));
    if (!Number.isFinite(value)) return;
    const clamped = Math.max(1, Math.min(100, value));
    if (clamped === this.memberVoteBudget()) return;
    this.patchScoringSettings(
      { votes_per_member: clamped },
      clamped === 1
        ? 'One vote each per round. The ballot locks after it is cast.'
        : `Each person gets ${clamped} votes per round to split across entrants, then the ballot locks.`,
    );
  }

  setVotingVisibility(value: 'secret' | 'visible'): void {
    if (this.ballotVisibility() === value || !this.votingEnabled()) return;
    this.patchScoringSettings(
      { voting_visibility: value },
      value === 'visible'
        ? 'Vote tallies are public while a round is open.'
        : 'Vote tallies stay private until a round closes.',
    );
  }

  canAddMilestone(): boolean {
    return !!this.newMilestoneName.trim() && Number(this.newMilestoneInterval) >= 1;
  }

  private saveMilestones(next: PointsMilestoneDef[], message: string): void {
    this.patchScoringSettings(
      {
        points_milestones: next,
        points_milestone_interval: null,
      },
      message,
    );
  }

  addMilestone(): void {
    if (!this.canAddMilestone() || this.busy()) return;
    const name = this.newMilestoneName.trim();
    const interval = Math.max(1, Math.min(100_000, Math.floor(Number(this.newMilestoneInterval))));
    if (!Number.isFinite(interval)) return;
    const id = `ms-${Date.now().toString(36)}`;
    const next = [...this.milestones(), { id, name, interval }];
    this.newMilestoneName = '';
    this.newMilestoneInterval = '50';
    this.saveMilestones(next, `Added “${name}” every ${interval} points.`);
  }

  renameMilestone(id: string, raw: string | null | undefined): void {
    const name = String(raw ?? '').trim();
    if (!name) return;
    const current = this.milestones();
    const item = current.find((row) => row.id === id);
    if (!item || item.name === name) return;
    this.saveMilestones(
      current.map((row) => (row.id === id ? { ...row, name } : row)),
      `Renamed milestone to “${name}”.`,
    );
  }

  setMilestoneEvery(id: string, raw: string | number | null | undefined): void {
    const interval = Math.floor(Number(raw));
    if (!Number.isFinite(interval)) return;
    const clamped = Math.max(1, Math.min(100_000, interval));
    const current = this.milestones();
    const item = current.find((row) => row.id === id);
    if (!item || item.interval === clamped) return;
    this.saveMilestones(
      current.map((row) => (row.id === id ? { ...row, interval: clamped } : row)),
      `“${item.name}” now every ${clamped} points.`,
    );
  }

  removeMilestone(id: string): void {
    const current = this.milestones();
    const item = current.find((row) => row.id === id);
    if (!item) return;
    this.saveMilestones(
      current.filter((row) => row.id !== id),
      `Removed “${item.name}”.`,
    );
  }

  leaguePointsNote(): string {
    const raw = this.competition()?.settings_json?.['league_points'];
    if (!raw || typeof raw !== 'object') return '';
    const points = raw as Record<string, number>;
    const parts: string[] = [];
    if (points['win'] != null) parts.push(`a win is ${points['win']}`);
    if (points['draw'] != null) parts.push(`a draw is ${points['draw']}`);
    if (points['loss'] != null) parts.push(`a loss is ${points['loss']}`);
    if (points['extra_time_win'] != null) parts.push(`a win in extra time is ${points['extra_time_win']}`);
    if (points['penalty_win'] != null) parts.push(`a win on penalties is ${points['penalty_win']}`);
    return parts.length ? `This variant awards ${parts.join(', ')}. ` : '';
  }

  readonly visibleProfiles = computed(() => {
    const query = this.profileQuery().trim().toLowerCase();
    const profiles = this.profiles();
    if (!query) return profiles;
    return profiles.filter((profile) => {
      const name = (profile.display_name || '').toLowerCase();
      const email = (profile.email || '').toLowerCase();
      return name.includes(query) || email.includes(query);
    });
  });

  readonly reservedIds = computed(() => {
    const ids = new Set<string>();
    for (const participant of this.participants()) {
      for (const member of participant.roster) {
        if (member.user) ids.add(member.user);
      }
      for (const userId of participant.pending_user_ids ?? []) ids.add(userId);
    }
    return ids;
  });

  readonly weekdays = [
    { value: 0, label: 'Mon' },
    { value: 1, label: 'Tue' },
    { value: 2, label: 'Wed' },
    { value: 3, label: 'Thu' },
    { value: 4, label: 'Fri' },
    { value: 5, label: 'Sat' },
    { value: 6, label: 'Sun' }];

  newParticipantName = '';
  readonly pastedNames = signal<string[]>([]);
  readonly listPreview = signal(false);
  readonly pasteNote = signal('');
  timeLimit = '';
  overtimeLimit = '';
  newCategoryName = '';
  newCategoryDescription = '';
  newCategoryPoints = '1';
  /** KPI standard Out of 10; blank elsewhere means unlimited. */
  newCategoryMaxPoints = '';
  newCategoryAffectsScore = true;
  newCategoryIsDeduction = false;
  /** Empty until the organiser picks a group (or reuses the last one). */
  newCategoryGroup = '';
  private lastMeasureGroup = '';
  /** In-progress edits for measure rows (saved on blur). */
  private readonly categoryEdits = new Map<string, Record<string, string>>();

  readonly scheduleMode = signal<ScheduleMode>('generate');

  generate = {
    method: 'round_robin' as GenerateFixturesRequest['method'],
    starts_on: new Date().toISOString().slice(0, 10),
    ends_on: '',
    kickoff: '15:00',
    kickoff_latest: '20:00',
    location: '',
    minutes_between_fixtures: 0,
    double_round: false,
    replace_existing: false,
    cup_every_league_rounds: 3,
  };

  manual = {
    homeId: '',
    awayId: '',
    matchDate: new Date().toISOString().slice(0, 10),
    kickoff: '15:00',
    location: '',
    label: '',
  };

  readonly cupNames = signal<string[]>(['Cup']);

  ngOnInit(): void {
    this.competitionId = this.route.snapshot.paramMap.get('id') ?? '';
    this.applyCreateFixturePlan();
    this.paystack.refreshConfig();
    void this.paystack.config().then((config) => {
      this.paymentsEnabled.set(!!config.enabled);
      this.privatePrice.set(randAmount(config.private_cents || COMMERCIAL.payments.privateCents));
      this.landingPrice.set(randAmount(config.landing_cents || COMMERCIAL.payments.landingCents));
    });
    this.load();
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      if (this.loading()) return;
      const next = params.get('section');
      if (!next) return;
      if (next === 'menu') {
        this.showChecklist();
      } else {
        this.setSection(next);
      }
      const anchor = params.get('focus') ?? '';
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { section: null, focus: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
      if (next !== 'menu') this.focusAnchor(anchor);
    });
    const section = this.route.snapshot.queryParamMap.get('section');
    if (section === 'menu') {
      this.keepOverview = true;
      this.showChecklist();
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { section: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    } else if (
      section === 'look' ||
      section === 'schedule' ||
      section === 'entrants' ||
      section === 'scoring' ||
      section === 'officials' ||
      section === 'scouting' ||
      section === 'messages' ||
      section === 'danger'
    ) {
      this.section.set(section);
      this.requestedSection = section;
      this.keepOverview = true;
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { section: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    }
    const pay = this.route.snapshot.queryParamMap.get('pay');
    if (pay === 'private' || pay === 'landing' || pay === 'both') {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { pay: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
      // Wait for the competition to load, then start the matching checkout(s).
      queueMicrotask(() => void this.startPendingPayments(pay));
    }
  }

  /** Prefill schedule controls from Create → Fixtures when the visitor planned ahead. */
  private applyCreateFixturePlan(): void {
    const plan = takeCreateFixturePlan();
    if (!plan || plan.mode === 'later') return;
    this.scheduleMode.set(plan.mode === 'randomise' ? 'randomise' : 'generate');
    this.generate.kickoff = plan.kickoff || this.generate.kickoff;
    this.generate.kickoff_latest = plan.kickoff_latest || this.generate.kickoff_latest;
    this.generate.minutes_between_fixtures = plan.minutes_between_fixtures || 0;
    this.generate.double_round = !!plan.double_round;
  }

  load(): void {
    this.loading.set(true);

    this.api.getCompetition(this.competitionId).subscribe({
      next: (competition) => {
        this.competition.set(competition);
        this.participants.set(competition.participants);
        this.categories.set(
          Array.isArray(competition.scoring_categories) ? competition.scoring_categories : [],
        );
        this.policy.set(competition.points_policy);
        this.newCategoryGroup = this.lastMeasureGroup || '';
        this.resetNewCategoryDefaults();
        this.readBonus(competition);
        if (this.isCombination() && this.section() === 'entrants') this.loadHorses();
        if (this.requestedSection === 'danger') {
          this.section.set(competition.my_role === 'owner' ? 'danger' : 'menu');
          this.requestedSection = null;
        }
        if (competition.match_weekdays.length) {
          this.selectedWeekdays.set(competition.match_weekdays);
        }
        if (competition.starts_on) {
          this.generate.starts_on = competition.starts_on;
          this.manual.matchDate = competition.starts_on;
        }
        if (!this.generate.ends_on) {
          const end = new Date(`${this.generate.starts_on}T12:00:00`);
          end.setDate(end.getDate() + 56);
          this.generate.ends_on = end.toISOString().slice(0, 10);
        }
        if (!this.manual.homeId && competition.participants[0]) {
          this.manual.homeId = competition.participants[0].id;
        }
        if (!this.manual.awayId && competition.participants[1]) {
          this.manual.awayId = competition.participants[1].id;
        }
        if (competition.format === 'knockout') this.generate.method = 'knockout';
        if (competition.format === 'league_knockout') {
          this.generate.method = 'league_knockout';
          const every = Number(competition.settings_json?.['cup_every_league_rounds']);
          if (Number.isFinite(every) && every > 0) this.generate.cup_every_league_rounds = every;
          const stored = competition.settings_json?.['cups'];
          if (Array.isArray(stored) && stored.length) {
            this.cupNames.set(stored.map((item) => String(item)).filter(Boolean));
          }
        }
        const limit = competition.settings_json?.['time_limit_minutes'];
        const overtime = competition.settings_json?.['overtime_minutes'];
        this.timeLimit = limit === undefined || limit === null ? '' : String(limit);
        this.overtimeLimit = overtime === undefined || overtime === null ? '' : String(overtime);
        this.loading.set(false);
        if (!this.canManage()) {
          void this.router.navigate(competitionTabCommands(this.competitionId, 'feed'), {
            replaceUrl: true,
          });
          return;
        }
        if (this.teamEntry() === 'draft' || this.teamEntry() === 'pick' || this.profileEntrants()) {
          this.ensureProfiles();
        }
        if (this.teamEntry() === 'draft') this.loadDraft();
        this.api.listMembers(this.competitionId).subscribe({
          next: (page) => this.memberships.set(page.results),
        });
        this.api.competitionInvites(this.competitionId).subscribe({
          next: (invites) => this.pendingInvites.set(invites),
          error: () => this.pendingInvites.set([]),
        });
        this.refreshChecklistCounts();
        // Land managers in the first unfinished required section so setup is
        // immediately usable with the side navigation.
        if (this.section() === 'menu' && !this.keepOverview) {
          const firstOpen = this.requiredRows().find((row) => !row.done);
          if (firstOpen) this.setSection(firstOpen.id);
        }
      },
      error: async (err: unknown) => {
        this.loading.set(false);
        await this.toast(extractErrorMessage(err), 'danger');
      },
    });
  }

  showsFixtures(): boolean {
    const competition = this.competition();
    const structure = competition?.settings_json?.['match_structure'];
    if (Array.isArray(structure) && structure.length > 0) return true;
    return competition ? !isPointsTable(competition) : true;
  }

  showsCup(): boolean {
    return competitionShowsCup(this.competition());
  }

  showsFantasyTab(): boolean {
    const competition = this.competition();
    return competition ? showsFantasy(competition) && this.releases.isOpen('fantasy') : false;
  }

  growthBoard(): boolean {
    const competition = this.competition();
    return Boolean(competition && kidsHidesRanking(competition) && this.releases.isOpen('kids'));
  }

  openCompetitionTab(tab: CompetitionTab): void {
    void this.router.navigate(competitionTabCommands(this.competitionId, tab));
  }

  onCompetitionNav(tab: CompetitionNavTab): void {
    if (tab === 'setup') {
      this.showChecklist();
      return;
    }
    this.openCompetitionTab(tab);
  }

  openErrorFix(fix: ErrorFix): void {
    this.setSection(fix.section);
    this.focusAnchor(fix.anchor);
  }

  sectionTitle(): string {
    const current = this.section();
    if (current === 'menu') return 'Overview';
    if (current === 'danger') return 'Delete';
    const row = [...this.requiredRows(), ...this.optionalRows()].find((item) => item.id === current);
    return row?.label ?? 'Setup';
  }

  setSection(value: string | undefined): void {
    if (value === 'danger' && !this.isOwner()) return;
    if (value === 'schedule' && this.needsSquadMinimum() && this.teamsShortForSchedule().length > 0) {
      void this.promptSquadsBeforeFixtures();
      return;
    }
    if (
      value === 'look' ||
      value === 'entrants' ||
      value === 'scoring' ||
      value === 'schedule' ||
      value === 'officials' ||
      value === 'scouting' ||
      value === 'messages' ||
      value === 'danger'
    ) {
      this.section.set(value);
      if (value === 'officials') {
        this.ensureProfiles();
        this.loadOfficials();
      }
      if (value === 'entrants' && this.isCombination()) this.loadHorses();
      if (value === 'scouting') this.loadScouts();
      if (value === 'messages') {
        const limit = this.competition()?.message_policy?.daily_limit;
        this.paidLimitDraft.set(limit === null || limit === undefined ? '' : String(limit));
      }
    }
  }

  showChecklist(): void {
    this.section.set('menu');
    this.refreshChecklistCounts();
  }

  openOrExplain(): void {
    if (!this.readyToOpen()) {
      this.explainOpen.set(true);
      this.openError.set(null);
      return;
    }
    const competition = this.competition();
    if (!competition || this.busy()) return;
    if (competition.status !== 'draft') {
      this.openCompetition();
      return;
    }
    this.busy.set(true);
    this.openError.set(null);
    this.api.updateCompetition(this.competitionId, { status: 'active' }).subscribe({
      next: (updated) => {
        this.busy.set(false);
        this.applyCompetition({ ...updated, status: 'active' });
        this.openCompetition();
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.explainOpen.set(true);
        this.openError.set(
          extractErrorMessage(err, 'Add at least one entrant before opening this competition.'),
        );
      },
    });
  }

  private refreshChecklistCounts(): void {
    this.api.listFixtures(this.competitionId, { page_size: 1 }).subscribe({
      next: (page) => this.fixtureCount.set(page.count),
      error: () => this.fixtureCount.set(0),
    });
    this.loadOfficials();
    if (this.isKidsCompetition()) {
      this.api.kidsChildren(this.competitionId).subscribe({
        next: (rows) => this.kidsCount.set(rows.length),
        error: () => this.kidsCount.set(this.participants().length),
      });
    }
    if (this.competition()?.open_to_scouts) this.loadScouts();
  }

  private entrantCheck(): SetupCheck {
    const count = this.entrantCount();
    const shortTeams = this.teamsBelowSquadMinimum();
    let status =
      count === 0
        ? 'Add at least one entrant'
        : count === 1
          ? '1 entrant'
          : `${count} entrants`;
    let done = count > 0;
    if (this.needsSquadMinimum() && count > 0) {
      if (shortTeams.length) {
        const need = this.squadSize();
        status =
          shortTeams.length === 1
            ? `${shortTeams[0].name} needs at least ${need} players`
            : `${shortTeams.length} teams below the ${need}-player minimum`;
        done = false;
      } else if (this.teamEntry() && !this.entryOpen()) {
        status = `${count} teams named · start picking to fill squads`;
        done = false;
      }
    }
    return {
      id: 'entrants',
      label: 'Entrants',
      description: this.sectionDescription('entrants'),
      status,
      done,
      icon: 'people-outline',
    };
  }

  private scoringCheck(): SetupCheck {
    const row: SetupCheck = {
      id: 'scoring',
      label: 'Scoring',
      description: this.sectionDescription('scoring'),
      status: this.pointsTable()
        ? 'Add at least one measure'
        : 'Set win points or add a scoring type',
      done: false,
      icon: 'podium-outline',
    };
    if (this.votingEnabled() && this.voteCountTable()) {
      return { ...row, status: 'Vote count', done: true };
    }
    const win = Number(this.policy()?.win_points);
    if (!this.pointsTable() && Number.isFinite(win) && win > 0) {
      const points = Number.isInteger(win) ? String(win) : String(win);
      return { ...row, status: `Win = ${points} pts`, done: true };
    }
    const count = this.categories().length;
    if (count > 0) {
      return { ...row, status: count === 1 ? '1 scoring type' : `${count} scoring types`, done: true };
    }
    return row;
  }

  private scheduleCheck(): SetupCheck {
    const row: SetupCheck = {
      id: 'schedule',
      label: this.pointsTable() ? 'Schedule' : 'Fixtures',
      description: this.sectionDescription('schedule'),
      status: this.pointsTable() ? 'Set a start date' : 'Add fixtures with a start date',
      done: false,
      icon: 'calendar-outline',
    };
    if (this.isKpi()) {
      const starts = this.kpiStartsOn();
      if (!starts) {
        return { ...row, status: 'Set the board start date' };
      }
      const period =
        this.kpiPeriod() === 'semester'
          ? 'Semester'
          : this.kpiPeriod() === 'year'
            ? 'Year'
            : 'Quarter';
      const scoring = kpiScoringCadenceLabel(this.kpiScoringCadence()).toLowerCase();
      return {
        ...row,
        status: `${period} · ${this.shortDate(starts)}–${this.shortDate(this.kpiEndsOn())} · ${scoring}`,
        done: true,
      };
    }
    if (this.pointsTable()) {
      const starts = this.competition()?.starts_on;
      return starts
        ? { ...row, status: `Starts ${this.shortDate(starts)}`, done: true }
        : { ...row, status: 'Set a start date' };
    }
    if (!this.entrantsReadyForFixtures()) {
      const short = this.teamsShortForSchedule();
      if (short.length) {
        return {
          ...row,
          status: this.squadsBeforeFixturesMessage(short),
          locked: true,
        };
      }
      return {
        ...row,
        status: 'Add at least two entrants before fixtures unlock',
        locked: true,
      };
    }
    const count = this.fixtureCount() ?? 0;
    if (!count) {
      return { ...row, status: 'Add fixtures — start date required, end date optional' };
    }
    return { ...row, status: count === 1 ? '1 fixture' : `${count} fixtures`, done: true };
  }

  private lookCheck(): SetupCheck {
    const competition = this.competition();
    const sponsors = competition?.sponsors?.length ?? 0;
    const logo = !!competition?.logo_url;
    const banner = !!competition?.banner_url;
    const sponsorLabel = sponsors === 1 ? '1 sponsor' : `${sponsors} sponsors`;
    let status = 'No logo yet';
    if (logo && sponsors) status = `Logo · ${sponsorLabel}`;
    else if (logo) status = 'Logo added';
    else if (banner && sponsors) status = `Banner · ${sponsorLabel}`;
    else if (banner) status = 'Banner added';
    else if (sponsors) status = sponsorLabel;
    return {
      id: 'look',
      label: 'Look & sponsors',
      description: this.sectionDescription('look'),
      status,
      done: logo || banner || sponsors > 0,
      icon: 'image-outline',
    };
  }

  private officialsCheck(): SetupCheck {
    if (this.isKpi() || this.pointsTable()) {
      return {
        id: 'officials',
        label: 'Visibility',
        description: 'Public or private, landing page, and who can administer this board.',
        status: this.competition()?.is_private ? 'Private' : 'Public',
        done: true,
        icon: 'eye-outline',
      };
    }
    const count = this.officials().length;
    return {
      id: 'officials',
      label: 'Officials & visibility',
      description: this.sectionDescription('officials'),
      status: count === 0 ? 'None added' : count === 1 ? '1 official' : `${count} officials`,
      done: count > 0,
      icon: 'ribbon-outline',
    };
  }

  private messagesCheck(): SetupCheck {
    const policy = this.competition()?.message_policy;
    const on = [policy?.whatsapp ? 'WhatsApp' : '', policy?.sms ? 'SMS' : ''].filter(Boolean);
    return {
      id: 'messages',
      label: 'Messages',
      description: this.sectionDescription('messages'),
      status: on.length ? `${on.join(' and ')} weekly digest` : 'In-app and web push',
      done: true,
      icon: 'chatbubble-ellipses-outline',
    };
  }

  private scoutingCheck(): SetupCheck {
    const row: SetupCheck = {
      id: 'scouting',
      label: 'Scouting',
      description: this.sectionDescription('scouting'),
      status: 'Closed to scouts',
      done: false,
      icon: 'eye-outline',
    };
    if (!this.showScouting()) return { ...row, status: 'Not used here' };
    if (!this.competition()?.open_to_scouts) return row;
    const count = this.leagueScouts().length;
    const status = count === 0 ? 'Open to scouts' : count === 1 ? 'Open · 1 scout' : `Open · ${count} scouts`;
    return { ...row, status, done: true };
  }

  private sectionDescription(id: SetupCheck['id']): string {
    if (id === 'entrants') return 'Add the people or teams who take part and can be scored.';
    if (id === 'scoring') return 'Set how points are earned so every result can build the table.';
    if (id === 'schedule') {
      if (this.isKpi()) {
        return 'Set a quarterly, semester or yearly board period, and choose scoring daily, weekly, monthly, or by quarter, semester or year.';
      }
      return this.pointsTable()
        ? 'Choose when this board starts so the season has a clear beginning.'
        : 'Build fixtures or set match days so there is a season to play.';
    }
    if (id === 'look') return 'Add a logo, banner and sponsors so the league looks like yours.';
    if (id === 'officials') {
      return 'Appoint officials, set public or private, landing placement, and programme type.';
    }
    if (id === 'messages') return 'Choose how members get digests: in-app, push, WhatsApp or SMS.';
    if (id === 'scouting') return 'Open the league to scouts and set the competition level they search by.';
    return '';
  }

  private whyItMatters(id: SetupCheck['id']): string {
    return this.sectionDescription(id);
  }

  private shortDate(iso: string): string {
    const [, month, day] = iso.split('-').map(Number);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    if (!day || !month) return iso;
    return `${day} ${months[month - 1] ?? ''}`.trim();
  }

  readonly competitionLevels = [
    { key: 'school', label: 'School' },
    { key: 'club', label: 'Club' },
    { key: 'provincial', label: 'Provincial' },
    { key: 'national', label: 'National' },
    { key: 'international', label: 'International' }];

  readonly selectedProgramme = computed(() => {
    const competition = this.competition();
    return competition ? competitionProgramme(competition) : '';
  });

  setProgramme(programme: CompetitionProgramme): void {
    const competition = this.competition();
    if (!competition || !this.canManage() || this.busy()) return;
    if (competitionProgramme(competition) === programme) return;
    this.busy.set(true);
    const settings = {
      ...(competition.settings_json ?? {}),
      programme,
    };
    this.api.updateCompetition(this.competitionId, { settings_json: settings }).subscribe({
      next: (updated) => {
        this.applyCompetition(updated);
        this.busy.set(false);
        const label =
          this.programmeOptions.find((option) => option.value === programme)?.label ?? 'Community';
        void this.toast(`Programme set to ${label}.`, 'success');
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not save that programme.'), 'danger');
      },
    });
  }

  setLevel(level: string): void {
    const competition = this.competition();
    if (!competition || (competition.settings_json?.['level'] ?? '') === level) return;
    this.busy.set(true);
    this.api
      .updateCompetition(this.competitionId, { settings_json: { ...(competition.settings_json ?? {}), level } })
      .subscribe({
        next: (updated) => {
          this.applyCompetition(updated);
          this.busy.set(false);
        },
        error: () => this.busy.set(false),
      });
  }

  /** Public toggle: turning public off is paid; turning public on (leaving private) is free. */
  onPublicToggle(isPublic: boolean): void {
    void this.setPrivate(!isPublic);
  }

  onLandingToggle(show: boolean): void {
    void this.setShowOnLanding(show);
  }

  setPrivate(isPrivate: boolean): void {
    const competition = this.competition();
    if (!competition || !!competition.is_private === isPrivate || this.busy()) return;
    if (isPrivate && this.paymentsEnabled()) {
      void this.payFor('private');
      return;
    }
    this.busy.set(true);
    this.api
      .updateCompetition(this.competitionId, {
        is_private: isPrivate,
        ...(isPrivate ? { show_on_landing: false } : {}),
      })
      .subscribe({
        next: async (updated) => {
          this.applyCompetition(updated);
          this.busy.set(false);
          await this.toast(
            isPrivate
              ? 'This competition is now private.'
              : 'This competition is now public.',
            'success',
          );
        },
        error: async (err: unknown) => {
          this.busy.set(false);
          this.competition.set({ ...competition });
          await this.toast(extractErrorMessage(err, 'Could not change visibility.'), 'danger');
        },
      });
  }

  setShowOnLanding(show: boolean): void {
    const competition = this.competition();
    if (!competition || !!competition.show_on_landing === show || this.busy()) return;
    if (show && competition.is_private) {
      void this.toast('Make the competition public before showing it on the landing page.', 'danger');
      this.competition.set({ ...competition });
      return;
    }
    if (show && this.paymentsEnabled()) {
      void this.payFor('landing');
      return;
    }
    this.busy.set(true);
    this.api.updateCompetition(this.competitionId, { show_on_landing: show }).subscribe({
      next: async (updated) => {
        this.applyCompetition(updated);
        this.busy.set(false);
        await this.toast(
          show
            ? 'This competition will appear on the landing page.'
            : 'This competition is no longer on the landing page.',
          'success',
        );
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        this.competition.set({ ...competition });
        await this.toast(
          extractErrorMessage(err, 'Could not change the landing page setting.'),
          'danger',
        );
      },
    });
  }

  private async startPendingPayments(pay: 'private' | 'landing' | 'both'): Promise<void> {
    const enabled = await this.paystack.paymentsEnabled();
    this.paymentsEnabled.set(enabled);
    if (!enabled) return;
    // Give load() a moment to finish so toasts refer to a loaded competition.
    for (let i = 0; i < 20 && !this.competition(); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (pay === 'both' || pay === 'private') {
      await this.payFor('private');
    }
    if (pay === 'both' || pay === 'landing') {
      const competition = this.competition();
      if (competition && !competition.is_private) {
        await this.payFor('landing');
      }
    }
  }

  async payFor(kind: VisibilityCheckoutKind): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      const result = await this.paystack.startCheckout(this.competitionId, kind);
      if (result === 'redirect') return;
      if (result === 'cancelled') {
        await this.toast('Payment cancelled. Visibility was not changed.', 'medium');
        // Force the toggle UI to re-read the current competition.
        this.competition.set({ ...(this.competition() as CompetitionDetail) });
        return;
      }
      await new Promise<void>((resolve) => {
        this.api.getCompetition(this.competitionId).subscribe({
          next: (updated) => {
            this.applyCompetition(updated);
            resolve();
          },
          error: () => resolve(),
        });
      });
      await this.toast(
        kind === 'private'
          ? 'Private competition unlocked.'
          : 'Landing page placement unlocked.',
        'success',
      );
    } catch (err: unknown) {
      await this.toast(extractErrorMessage(err, 'Could not start Paystack checkout.'), 'danger');
      const competition = this.competition();
      if (competition) this.competition.set({ ...competition });
    } finally {
      this.busy.set(false);
    }
  }

  /** Kids boards have no scouting control. Other scoutable sports can opt in. */
  showScouting(): boolean {
    const competition = this.competition();
    if (!competition?.scouting_eligible || this.isKidsCompetition()) return false;
    return true;
  }

  isKidsCompetition(): boolean {
    const competition = this.competition();
    if (!competition) return false;
    return isKidsBoard(competition) || competition.sport.trim().toLowerCase() === 'kids';
  }

  cents(value: number): string {
    return randAmount(value);
  }

  raisedLimitCost(): string {
    const policy = this.competition()?.message_policy;
    const raw = Number(this.paidLimitDraft());
    if (!policy || !Number.isInteger(raw) || raw <= policy.platform_daily_cap) return '';
    return `That is about ${randAmount(raw * policy.whatsapp_utility_cents)} a day if every one of those is a WhatsApp utility message.`;
  }

  async setPaidChannel(channel: 'whatsapp' | 'sms', on: boolean): Promise<void> {
    const competition = this.competition();
    const policy = competition?.message_policy;
    if (!competition || !policy || !this.canManage() || this.busy()) return;
    const enabled = channel === 'whatsapp' ? policy.whatsapp : policy.sms;
    if (enabled === on) return;
    const name = channel === 'whatsapp' ? 'WhatsApp' : 'SMS';
    if (on) {
      const utility = randAmount(policy.whatsapp_utility_cents);
      const marketing = randAmount(policy.whatsapp_marketing_cents);
      const month = randAmount(policy.whatsapp_utility_cents * 4);
      const message =
        channel === 'whatsapp'
          ? `WhatsApp utility messages cost about ${utility} each. Marketing messages cost about ${marketing}. Fair Measure will send you one digest a week, about ${month} a month, not a message every time someone scores. Nothing is sent until you turn this on. The daily cap stays at ${policy.platform_daily_cap} unless you set a higher limit.`
          : `Each SMS is a paid message and counts toward the same daily cap of ${policy.platform_daily_cap}. Fair Measure will send you one a week, not a message every time someone scores. WhatsApp utility is ${utility}; SMS is charged by the network. Nothing is sent until you turn this on.`;
      const alert = await this.alerts.create({
        header: `Turn on ${name}?`,
        message,
        buttons: [
          { text: 'Cancel', role: 'cancel' },
          { text: `Turn on ${name}`, role: 'confirm' },
        ],
      });
      await alert.present();
      const { role } = await alert.onDidDismiss();
      if (role !== 'confirm') return;
    }
    const body =
      channel === 'whatsapp' ? { whatsapp_updates: on } : { sms_updates: on };
    this.busy.set(true);
    this.api.updateCompetition(this.competitionId, body).subscribe({
      next: (updated) => {
        this.applyCompetition(updated);
        this.busy.set(false);
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, `Could not change ${name}.`), 'danger');
      },
    });
  }

  savePaidLimit(event: Event): void {
    event.preventDefault();
    const competition = this.competition();
    if (!competition || !this.canManage() || this.busy()) return;
    const raw = this.paidLimitDraft().trim();
    const value = raw === '' ? null : Number(raw);
    if (value !== null && (!Number.isInteger(value) || value < 0 || value > 10000)) {
      void this.toast('Use a whole number from 0 to 10000, or leave it empty.', 'danger');
      return;
    }
    this.busy.set(true);
    this.api.updateCompetition(this.competitionId, { paid_message_daily_limit: value }).subscribe({
      next: (updated) => {
        this.applyCompetition(updated);
        this.busy.set(false);
        void this.toast('Daily limit saved.', 'success');
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not save that limit.'), 'danger');
      },
    });
  }

  setOpenToScouts(on: boolean): void {
    const competition = this.competition();
    if (!competition || !this.canManage() || this.busy() || !this.showScouting()) return;
    if (competition.open_to_scouts === on) return;
    this.busy.set(true);
    this.api.updateCompetition(this.competitionId, { open_to_scouts: on }).subscribe({
      next: (updated) => {
        this.applyCompetition({ ...updated, open_to_scouts: on });
        this.busy.set(false);
        if (on) this.loadScouts();
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        this.competition.set({ ...competition });
        await this.toast(extractErrorMessage(err, 'Could not change scouting.'), 'danger');
      },
    });
  }

  loadScouts(): void {
    this.scouting.leagueScouts(this.competitionId).subscribe({
      next: (result) => this.leagueScouts.set(result.scouts),
      error: () => this.leagueScouts.set([]),
    });
  }

  addScout(event: Event): void {
    event.preventDefault();
    const email = this.scoutEmail.trim();
    if (!email || this.busy()) return;
    this.busy.set(true);
    this.scouting.addLeagueScout(this.competitionId, email).subscribe({
      next: async (result) => {
        this.leagueScouts.set(result.scouts);
        this.scoutEmail = '';
        this.busy.set(false);
        await this.toast('Scout added. They can now help pick the squad.', 'success');
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not add that scout.'), 'danger');
      },
    });
  }

  removeScout(scoutId: string): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.scouting.removeLeagueScout(this.competitionId, scoutId).subscribe({
      next: (result) => {
        this.leagueScouts.set(result.scouts);
        this.busy.set(false);
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not remove that scout.'), 'danger');
      },
    });
  }

  openSquad(): void {
    void this.router.navigate(['/tabs/competitions', this.competitionId, 'squad']);
  }

  openCompetition(): void {
    void this.router.navigate(['/tabs/competitions', this.competitionId]);
  }

  backHref(): string {
    return `/tabs/competitions/${this.competitionId}`;
  }

  // --- Entrants -------------------------------------------------------------

  entrantKind(): 'team' | 'individual' | 'pair' {
    const value = this.competition()?.settings_json?.['participant_type'];
    if (value === 'individual' || value === 'pair') return value;
    return 'team';
  }

  /** Individuals here are profiles, picked from a search rather than typed in. */
  profileEntrants(): boolean {
    return this.entrantKind() === 'individual';
  }

  addProfileEntrant(profile: ProfileSummary): void {
    if (this.profileBlocked(profile.id) || this.busy()) return;
    this.busy.set(true);
    this.api
      .createParticipant(this.competitionId, { kind: 'individual', user: profile.id })
      .subscribe({
        next: (participant) => {
          this.participants.update((current) => [...current, participant]);
          this.busy.set(false);
        },
        error: async (err: unknown) => {
          this.busy.set(false);
          await this.toast(extractErrorMessage(err, 'Could not add that profile.'), 'danger');
        },
      });
  }

  teamEntry(): 'pick' | 'draft' | null {
    if (this.entrantKind() !== 'team') return null;
    const value = this.competition()?.settings_json?.['team_entry'];
    return value === 'pick' || value === 'draft' ? value : null;
  }

  entryOpen(): boolean {
    if (!this.teamEntry()) return true;
    return this.competition()?.settings_json?.['team_entry_open'] === true;
  }

  isDemo(participant: Participant): boolean {
    return participant.metadata?.['demo'] === true;
  }

  demoActive(): boolean {
    const settings = this.competition()?.settings_json?.['demo_league'];
    if (settings && typeof settings === 'object' && (settings as { active?: boolean }).active) {
      return true;
    }
    return this.participants().some((participant) => this.isDemo(participant));
  }

  demoExpiryLabel(): string {
    const settings = this.competition()?.settings_json?.['demo_league'];
    const raw =
      settings && typeof settings === 'object'
        ? (settings as { expires_at?: string }).expires_at
        : undefined;
    if (!raw) return '';
    const when = new Date(raw);
    return Number.isNaN(when.getTime()) ? '' : when.toLocaleString();
  }

  hasRealEntrants(): boolean {
    return this.realEntrantCount() > 0;
  }

  realEntrantCount(): number {
    return this.participants().filter((participant) => !this.isDemo(participant)).length;
  }

  /**
   * Demo tools only once the competition is (or is becoming) a demo. Avoid flashing
   * “Generate a demo / A demo has to start empty” on a normal board while entrants load.
   */
  showDemoTools(): boolean {
    // Workplace KPI boards are not fixture demos — hide the demo generator there.
    if (this.isKpi()) return false;
    return this.demoActive() || this.competition()?.is_demo === true;
  }

  sampleNoun(): string {
    const format = this.competition()?.format;
    if (this.pointsTable()) return 'competition';
    if (format === 'knockout') return 'cup';
    return 'league';
  }

  samplePeople(): string {
    const kind = this.entrantKind();
    if (kind === 'individual') return 'players';
    if (kind === 'pair') return 'pairs';
    if (this.isCombination()) return 'combinations';
    return 'teams';
  }

  demoExtras(): string {
    if (this.pointsTable()) return '';
    if (this.entrantKind() === 'team') {
      return ', picks, fixtures, player ratings, player stats and the league squad';
    }
    return ', picks and fixtures';
  }

  async generateDemoLeague(): Promise<void> {
    if (this.busy() || this.hasRealEntrants()) return;
    const updating = this.demoActive();
    const alert = await this.alerts.create({
      header: updating ? 'Refresh the demo?' : `Generate a demo ${this.sampleNoun()}?`,
      message: updating
        ? `This rebuilds the demo ${this.samplePeople()}, officials and fixtures and restarts the one-hour timer.`
        : `This turns the competition into a one-hour demo. ${this.samplePeople()}, officials${this.demoExtras()} are filled in. The whole thing deletes after an hour.`,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: updating ? 'Refresh' : 'Generate demo', role: 'confirm' }],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role !== 'confirm') return;
    this.busy.set(true);
    this.api.generateDemoLeague(this.competitionId).subscribe({
      next: async (result) => {
        this.busy.set(false);
        if (result.competition) {
          this.competition.set(result.competition);
          this.participants.set(result.competition.participants);
        } else {
          this.load();
        }
        await this.toast(
          result.fixtures
            ? `Demo ready: ${result.teams} ${this.samplePeople()}${this.entrantKind() === 'team' ? ', ratings, player stats and league squad' : ''}. It deletes in one hour.`
            : `Demo ready: ${result.teams} ${this.samplePeople()}. It deletes in one hour.`,
          'success',
        );
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not generate the sample league.'), 'danger');
      },
    });
  }

  async clearDemoLeague(): Promise<void> {
    if (this.busy() || !this.demoActive()) return;
    const alert = await this.alerts.create({
      header: 'Delete this demo?',
      message: `This clears demo ${this.samplePeople()}, fixtures, officials, league-table scores and demo profiles. The competition itself stays.`,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Delete demo', role: 'confirm', cssClass: 'alert-button-danger' }],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role !== 'confirm') return;
    this.busy.set(true);
    this.api.clearDemoLeague(this.competitionId).subscribe({
      next: async () => {
        this.busy.set(false);
        this.load();
        await this.toast('Demo data and demo profiles cleared.', 'success');
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not delete the demo league.'), 'danger');
      },
    });
  }

  canManage(): boolean {
    const role = this.competition()?.my_role;
    return role === 'owner' || role === 'admin';
  }

  /** Keep my_role / owner fields when a write response is slim or partial. */
  private applyCompetition(updated: CompetitionDetail): void {
    const current = this.competition();
    if (!current) {
      this.competition.set(updated);
      return;
    }
    const merged: CompetitionDetail = { ...current, ...updated };
    if (!merged.my_role && current.my_role) {
      merged.my_role = current.my_role;
    }
    if (!merged.owner && current.owner) {
      merged.owner = current.owner;
    }
    this.competition.set(merged);
  }

  openPartnersInbox(): void {
    void this.router.navigate(competitionTabCommands(this.competitionId, 'partners'));
  }

  setLook(field: 'logo_url' | 'banner_url', url: string): void {
    if (this.lookBusy()) return;
    const previous = this.competition();
    if (previous) {
      this.competition.set({ ...previous, [field]: url });
    }
    this.lookBusy.set(field);
    this.api.updateCompetition(this.competitionId, { [field]: url }).subscribe({
      next: async (updated) => {
        this.applyCompetition(updated);
        this.lookBusy.set(null);
        await this.toast(url ? 'Photo updated.' : 'Photo removed.', 'success');
      },
      error: async (err: unknown) => {
        if (previous) this.competition.set(previous);
        this.lookBusy.set(null);
        await this.toast(extractErrorMessage(err, 'Could not save that photo.'), 'danger');
      },
    });
  }

  addSponsor(): void {
    const name = this.sponsorName().trim();
    if (!name || this.sponsorBusy()) return;
    this.sponsorBusy.set('new');
    this.api
      .createCompetitionSponsor(this.competitionId, {
        name,
        href: this.sponsorHref().trim(),
        logo_url: this.sponsorLogo(),
        visible: this.sponsorVisible(),
      })
      .subscribe({
        next: async (sponsor) => {
          this.patchSponsors([...(this.competition()?.sponsors ?? []), sponsor]);
          this.sponsorName.set('');
          this.sponsorHref.set('');
          this.sponsorLogo.set('');
          this.sponsorVisible.set(true);
          this.sponsorBusy.set(null);
          await this.toast(
            sponsor.visible ? `${sponsor.name} is visible on the competition.` : `${sponsor.name} is saved, hidden.`,
            'success',
          );
        },
        error: async (err: unknown) => {
          this.sponsorBusy.set(null);
          await this.toast(extractErrorMessage(err, 'Could not add that sponsor.'), 'danger');
        },
      });
  }

  setSponsorVisible(sponsor: CompetitionSponsor, visible: boolean): void {
    if (this.sponsorBusy() || sponsor.visible === visible) return;
    this.sponsorBusy.set(sponsor.id);
    this.api.updateCompetitionSponsor(this.competitionId, sponsor.id, { visible }).subscribe({
      next: async (updated) => {
        this.patchSponsors(
          (this.competition()?.sponsors ?? []).map((row) => (row.id === updated.id ? updated : row)),
        );
        this.sponsorBusy.set(null);
      },
      error: async (err: unknown) => {
        this.sponsorBusy.set(null);
        await this.toast(extractErrorMessage(err, 'Could not change that sponsor.'), 'danger');
      },
    });
  }

  removeSponsor(sponsor: CompetitionSponsor): void {
    if (this.sponsorBusy()) return;
    this.sponsorBusy.set(sponsor.id);
    this.api.deleteCompetitionSponsor(this.competitionId, sponsor.id).subscribe({
      next: async () => {
        this.patchSponsors((this.competition()?.sponsors ?? []).filter((row) => row.id !== sponsor.id));
        this.sponsorBusy.set(null);
        await this.toast(`${sponsor.name} removed.`, 'success');
      },
      error: async (err: unknown) => {
        this.sponsorBusy.set(null);
        await this.toast(extractErrorMessage(err, 'Could not remove that sponsor.'), 'danger');
      },
    });
  }

  private patchSponsors(sponsors: CompetitionSponsor[]): void {
    const current = this.competition();
    if (current) this.competition.set({ ...current, sponsors });
  }

  isOwner(): boolean {
    return this.competition()?.my_role === 'owner';
  }

  readonly purgeOnDelete = computed(() => this.releases.purgeOnDelete());

  deleteCompetition(): void {
    const competition = this.competition();
    if (!competition || !this.isOwner() || this.busy() || !this.nameMatches()) return;
    this.busy.set(true);
    const wiped = this.purgeOnDelete();
    this.api.deleteCompetition(this.competitionId).subscribe({
      next: async () => {
        this.busy.set(false);
        await this.toast(
          wiped
            ? `${competition.name} was wiped permanently.`
            : `${competition.name} is hidden. Restore it from My leagues.`,
          'success',
        );
        void this.router.navigate(['/tabs/competitions'], { replaceUrl: true });
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not delete that competition.'), 'danger');
      },
    });
  }

  readonly admins = computed(() =>
    this.memberships().filter((membership) => membership.role === 'owner' || membership.role === 'admin'),
  );

  readonly officials = signal<CompetitionOfficial[]>([]);
  readonly officialTitles = signal<Array<{ key: string; label: string }>>([]);
  readonly officialsRequired = signal(false);
  readonly officialTitle = signal('steward');
  readonly stewardQuery = signal('');
  readonly horses = signal<Horse[]>([]);
  readonly horseHits = signal<Horse[]>([]);
  readonly comboHorse = signal('');
  readonly comboRiderId = signal('');
  comboRiderName = '';
  comboTrainerName = '';

  readonly stewardChoices = computed(() => {
    const query = this.stewardQuery().trim().toLowerCase();
    if (!query) return [];
    return this.profiles()
      .filter((profile) => {
        const name = (profile.display_name || '').toLowerCase();
        return name.includes(query) || profile.email.toLowerCase().includes(query);
      })
      .slice(0, 12);
  });

  readonly horseChoices = computed(() => {
    const seen = new Set<string>();
    return [...this.horses(), ...this.horseHits()].filter((horse) => {
      if (seen.has(horse.id) || horse.status !== 'active') return false;
      seen.add(horse.id);
      return true;
    });
  });

  readonly riderChoices = computed(() => this.profiles().slice(0, 300));

  isCombination(): boolean {
    return this.competition()?.settings_json?.['participant_type'] === 'combination';
  }

  loadOfficials(): void {
    this.results.officials(this.competitionId).subscribe({
      next: (response) => {
        this.officials.set(response.officials);
        this.officialTitles.set(response.titles);
        this.officialsRequired.set(response.required);
      },
    });
  }

  appointOfficial(profile: ProfileSummary): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.results.appointOfficial(this.competitionId, profile.id, this.officialTitle()).subscribe({
      next: async (response) => {
        this.officials.set(response.officials);
        this.busy.set(false);
        this.stewardQuery.set('');
        await this.toast(`${profile.display_name || profile.email} appointed.`, 'success');
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not appoint that official.'), 'danger');
      },
    });
  }

  removeOfficial(officialId: string): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.results.removeOfficial(this.competitionId, officialId).subscribe({
      next: (response) => {
        this.officials.set(response.officials);
        this.busy.set(false);
      },
      error: () => this.busy.set(false),
    });
  }

  loadHorses(): void {
    this.results.horses().subscribe({ next: (rows) => this.horses.set(rows) });
    this.ensureProfiles();
  }

  searchHorses(query: string): void {
    if (!query.trim()) {
      this.horseHits.set([]);
      return;
    }
    this.results.horses(query).subscribe({ next: (rows) => this.horseHits.set(rows) });
  }

  openHorses(): void {
    void this.router.navigateByUrl('/tabs/horses');
  }

  addCombination(event: Event): void {
    event.preventDefault();
    if (this.busy() || !this.comboHorse()) return;
    this.busy.set(true);
    this.results
      .addCombination(this.competitionId, {
        horse: this.comboHorse(),
        ...(this.comboRiderId() ? { rider: this.comboRiderId() } : { rider_name: this.comboRiderName.trim() }),
        ...(this.comboTrainerName.trim() ? { trainer_name: this.comboTrainerName.trim() } : {}),
      })
      .subscribe({
        next: async (created) => {
          this.busy.set(false);
          this.comboHorse.set('');
          this.comboRiderId.set('');
          this.comboRiderName = '';
          this.comboTrainerName = '';
          await this.toast(`${created.name} entered.`, 'success');
          this.load();
        },
        error: async (err: unknown) => {
          this.busy.set(false);
          await this.toast(extractErrorMessage(err, 'Could not enter that combination.'), 'danger');
        },
      });
  }

  readonly officialChoices = computed(() => {
    const taken = new Set([
      ...this.admins().map((membership) => membership.user.id),
      ...this.pendingInvites().map((invite) => invite.user.id)]);
    const query = this.officialQuery().trim().toLowerCase();
    return this.profiles()
      .filter((profile) => !taken.has(profile.id))
      .filter((profile) => {
        if (!query) return true;
        const name = (profile.display_name || '').toLowerCase();
        return name.includes(query) || profile.email.toLowerCase().includes(query);
      })
      .slice(0, 20);
  });

  canAddParticipant(): boolean {
    if (this.listPreview()) return this.pastedNames().some((name) => name.trim());
    return !!parseEntrantNames(this.newParticipantName).length;
  }

  entrantNoun(count: number): string {
    const plural = this.samplePeople();
    if (count === 1) {
      if (plural === 'teams') return 'team';
      if (plural === 'players') return 'player';
      if (plural === 'pairs') return 'pair';
      if (plural === 'combinations') return 'combination';
    }
    return plural;
  }

  onEntrantInput(value: string): void {
    this.newParticipantName = value;
    if (!/[\n,;]/.test(value)) {
      this.clearPastePreview();
      return;
    }
    const report = inspectEntrantNames(value);
    if (report.names.length < 2 && report.duplicate === 0 && report.blank === 0) {
      this.clearPastePreview();
      return;
    }
    this.applyPastePreview(report.names, report.blank, report.duplicate);
  }

  renamePasted(index: number, value: string): void {
    const name = value.replace(/\s+/g, ' ').trim().slice(0, 200);
    this.pastedNames.update((list) => list.map((item, i) => (i === index ? name : item)));
  }

  removePasted(index: number): void {
    const next = this.pastedNames().filter((_, i) => i !== index);
    this.pastedNames.set(next);
    this.newParticipantName = next.join('\n');
  }

  importEntrantCsv(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.busy()) return;
    const reader = new FileReader();
    reader.onload = () => {
      const report = inspectEntrantCsv(String(reader.result ?? ''));
      if (!report.names.length) {
        this.clearPastePreview();
        void this.toast('No names in that file.', 'danger');
        return;
      }
      this.newParticipantName = report.names.join('\n');
      this.applyPastePreview(report.names, report.blank, report.duplicate);
    };
    reader.readAsText(file);
  }

  addCupName(): void {
    this.cupNames.update((names) => [...names, '']);
  }

  removeCupName(index: number): void {
    this.cupNames.update((names) => names.filter((_, current) => current !== index));
  }

  setCupName(index: number, value: string): void {
    this.cupNames.update((names) => names.map((name, current) => (current === index ? value : name)));
  }

  normalizedCups(): string[] {
    return this.cupPayload().map((row) => row.name);
  }

  cupPayload(): Array<{ id?: string; name: string }> {
    const stages = (this.competition()?.stages ?? []).filter((stage) => stage.kind === 'knockout');
    const seen = new Set<string>();
    const rows: Array<{ id?: string; name: string }> = [];
    this.cupNames().forEach((raw, index) => {
      const name = raw.trim();
      const key = name.toLowerCase();
      if (!name || seen.has(key)) return;
      seen.add(key);
      const match =
        stages.find((stage) => stage.name.toLowerCase() === key) ?? stages[index];
      rows.push(match ? { id: match.id, name } : { name });
    });
    return rows.length ? rows : [{ name: 'Cup' }];
  }

  saveCups(): void {
    const competition = this.competition();
    if (!competition || this.busy()) return;
    this.busy.set(true);
    this.api.updateCompetition(this.competitionId, { cups: this.cupPayload() }).subscribe({
      next: () => {
        this.api.getCompetition(this.competitionId).subscribe({
          next: (updated) => {
            this.busy.set(false);
            this.applyCompetition(updated);
            const stored = updated.settings_json?.['cups'];
            if (Array.isArray(stored) && stored.length) {
              this.cupNames.set(stored.map((item) => String(item)).filter(Boolean));
            }
            void this.toast('Cups saved.', 'success');
          },
          error: async (err: unknown) => {
            this.busy.set(false);
            await this.toast(extractErrorMessage(err, 'Saved, but could not reload the competition.'), 'warning');
          },
        });
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not save those cups.'), 'danger');
      },
    });
  }

  setTeamEntry(mode: 'pick' | 'draft'): void {
    const competition = this.competition();
    if (!competition || this.busy() || this.teamEntry()) return;
    this.busy.set(true);
    const settings = {
      ...(competition.settings_json ?? {}),
      participant_type: 'team',
      team_entry: mode,
    };
    this.api.updateCompetition(this.competitionId, { settings_json: settings }).subscribe({
      next: (updated) => {
        const settingsJson =
          updated.settings_json && Object.keys(updated.settings_json).length
            ? updated.settings_json
            : settings;
        this.competition.update((current) =>
          current ? { ...current, settings_json: settingsJson } : current,
        );
        this.selectedProfileIds.set([]);
        this.busy.set(false);
        this.ensureProfiles();
        this.draftBoard.set(null);
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not save that choice.'), 'danger');
      },
    });
  }

  openTeamEntry(): void {
    const competition = this.competition();
    if (!competition || this.busy() || this.entryOpen() || this.participants().length < 2) return;
    this.busy.set(true);
    const settings = {
      ...(competition.settings_json ?? {}),
      team_entry_open: true,
    };
    this.api.updateCompetition(this.competitionId, { settings_json: settings }).subscribe({
      next: (updated) => {
        const settingsJson =
          updated.settings_json && Object.keys(updated.settings_json).length
            ? updated.settings_json
            : settings;
        this.competition.update((current) =>
          current ? { ...current, settings_json: settingsJson } : current,
        );
        this.busy.set(false);
        this.ensureProfiles();
        if (this.teamEntry() === 'draft') this.loadDraft();
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not start picking or drafting.'), 'danger');
      },
    });
  }

  profileBlocked(id: string): boolean {
    return this.reservedIds().has(id);
  }

  profileNote(profile: ProfileSummary): string {
    const team = this.draftedTeam(profile.id);
    if (team) return `Drafted to ${team}. Click Draft again to take them off.`;
    if (this.reservedIds().has(profile.id)) {
      return this.profileEntrants() ? 'Already entered' : 'Already picked in this league';
    }
    return profile.email;
  }

  draftedTeam(id: string): string | null {
    return this.draftBoard()?.picks?.find((pick) => pick.user === id)?.team_name ?? null;
  }

  draftBusy(id: string): boolean {
    if (this.busy()) return true;
    return this.profileBlocked(id) && !this.draftedTeam(id);
  }

  toggleProfile(id: string, event: CustomEvent<{ checked: boolean }>): void {
    if (this.profileBlocked(id)) return;
    const checked = !!event.detail?.checked;
    this.selectedProfileIds.update((current) => {
      const selected = current.includes(id);
      if (checked === selected) return current;
      return checked ? [...current, id] : current.filter((item) => item !== id);
    });
  }

  draftProfile(profile: ProfileSummary): void {
    if (this.draftBusy(profile.id)) return;
    const takingOff = !!this.draftedTeam(profile.id);
    this.busy.set(true);
    this.api.draftPlayer(this.competitionId, profile.id).subscribe({
      next: async (board) => {
        this.draftBoard.set(board);
        this.busy.set(false);
        this.refreshEntrants();
        if (board.undrafted || takingOff) {
          await this.toast(`${profile.display_name || profile.email} is off the board.`, 'success');
        }
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(
          extractErrorMessage(err, takingOff ? 'Could not undraft that profile.' : 'Could not draft that profile.'),
          'danger',
        );
      },
    });
  }

  private ensureProfiles(): void {
    if (this.profiles().length) return;
    this.api.listProfiles().subscribe({
      next: (page) => this.profiles.set(page.results),
    });
  }

  private loadDraft(): void {
    this.api.getDraft(this.competitionId).subscribe({
      next: (board) => this.draftBoard.set(board),
    });
  }

  private refreshEntrants(): void {
    this.api.getCompetition(this.competitionId).subscribe({
      next: (competition) => {
        this.competition.set(competition);
        this.participants.set(competition.participants);
      },
    });
  }

  removeOvertime(): void {
    this.overtimeLimit = '0';
    this.saveTimeLimits(new Event('submit'));
  }

  saveTimeLimits(event: Event): void {
    event.preventDefault();
    const competition = this.competition();
    if (!competition || !this.canManage() || this.busy()) return;
    const regulation = Number(this.timeLimit);
    const overtime = Number(this.overtimeLimit || 0);
    if (!Number.isFinite(regulation) || regulation < 1) {
      void this.toast('Enter a time limit of at least 1 minute.', 'danger');
      return;
    }
    if (!Number.isFinite(overtime) || overtime < 0) {
      void this.toast('Overtime cannot be negative. Use 0 for no overtime.', 'danger');
      return;
    }
    this.busy.set(true);
    const settings = {
      ...(competition.settings_json ?? {}),
      time_limit_minutes: regulation,
      overtime_minutes: overtime,
    };
    this.api.updateCompetition(this.competitionId, { settings_json: settings }).subscribe({
      next: (updated) => {
        const settingsJson =
          updated.settings_json && Object.keys(updated.settings_json).length
            ? updated.settings_json
            : settings;
        this.competition.update((current) =>
          current ? { ...current, settings_json: settingsJson } : current,
        );
        this.busy.set(false);
        this.overtimeLimit = String(overtime);
        void this.toast(
          overtime > 0 ? 'Game time saved for games not yet started.' : 'Overtime removed for games not yet started.',
          'success',
        );
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not save the time limit.'), 'danger');
      },
    });
  }

  appointAdmin(profile: ProfileSummary): void {
    if (!this.canManage() || this.busy()) return;
    const name = profile.display_name || profile.email;
    const existing = this.memberships().find((membership) => membership.user.id === profile.id);
    this.busy.set(true);
    if (existing) {
      this.api.updateMember(this.competitionId, existing.id, { role: 'admin' }).subscribe({
        next: (membership) => {
          this.memberships.update((current) => [
            ...current.filter((item) => item.id !== membership.id),
            membership]);
          this.busy.set(false);
          void this.toast(`${name} is now an admin.`, 'success');
        },
        error: async (err: unknown) => {
          this.busy.set(false);
          await this.toast(extractErrorMessage(err, 'Could not make that person an admin.'), 'danger');
        },
      });
      return;
    }
    // Not in the competition yet: they are invited and become an admin once they accept.
    this.api.inviteMember(this.competitionId, { user_id: profile.id, role: 'admin' }).subscribe({
      next: (invite) => {
        this.pendingInvites.update((current) => [...current, invite]);
        this.busy.set(false);
        void this.toast(`Invite sent to ${name}. They become an admin once they accept.`, 'success');
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not invite that person.'), 'danger');
      },
    });
  }

  withdrawInvite(invite: CompetitionInvite): void {
    if (!this.canManage() || this.busy()) return;
    this.busy.set(true);
    this.api.cancelInvite(this.competitionId, invite.id).subscribe({
      next: () => {
        this.pendingInvites.update((current) => current.filter((item) => item.id !== invite.id));
        this.busy.set(false);
        void this.toast('Invite cancelled.', 'success');
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not cancel that invite.'), 'danger');
      },
    });
  }

  dismissAdmin(membership: Membership): void {
    if (!this.isOwner() || this.busy()) return;
    this.busy.set(true);
    this.api.updateMember(this.competitionId, membership.id, { role: 'member' }).subscribe({
      next: (updated) => {
        this.memberships.update((current) =>
          current.map((item) => (item.id === updated.id ? updated : item)),
        );
        this.busy.set(false);
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not remove that admin.'), 'danger');
      },
    });
  }

  private clearPastePreview(): void {
    this.pastedNames.set([]);
    this.listPreview.set(false);
    this.pasteNote.set('');
  }

  private applyPastePreview(names: string[], blank: number, duplicate: number): void {
    const existing = new Set(
      this.participants().map((participant) => participant.name.trim().toLowerCase()),
    );
    const fresh: string[] = [];
    let already = 0;
    for (const name of names) {
      if (existing.has(name.toLowerCase())) already += 1;
      else fresh.push(name);
    }
    this.pastedNames.set(fresh);
    this.listPreview.set(true);
    const notes: string[] = [];
    if (blank) notes.push(blank === 1 ? '1 blank line dropped' : `${blank} blank lines dropped`);
    if (duplicate) notes.push(duplicate === 1 ? '1 duplicate skipped' : `${duplicate} duplicates skipped`);
    if (already) notes.push(already === 1 ? '1 already in this league' : `${already} already in this league`);
    this.pasteNote.set(notes.join('. '));
  }

  private confirmPasted(): void {
    const seen = new Set<string>();
    const names: string[] = [];
    for (const raw of this.pastedNames()) {
      const name = raw.replace(/\s+/g, ' ').trim().slice(0, 200);
      if (!name) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      names.push(name);
    }
    if (!names.length || this.busy()) return;
    this.busy.set(true);
    this.api.createParticipants(this.competitionId, names).subscribe({
      next: async (result) => {
        this.participants.update((current) => [...current, ...result.created]);
        this.newParticipantName = '';
        this.clearPastePreview();
        this.busy.set(false);
        const made = result.created.length;
        const extra = result.skipped.length
          ? ` ${result.skipped.length} already in the league.`
          : '';
        await this.toast(`${made} ${this.entrantNoun(made)} added.${extra}`, 'success');
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not add those entrants.'), 'danger');
      },
    });
  }

  addParticipant(event: Event): void {
    event.preventDefault();
    if (this.listPreview() && this.pastedNames().some((name) => name.trim())) {
      this.confirmPasted();
      return;
    }
    const name = parseEntrantNames(this.newParticipantName)[0] ?? '';
    if (!this.canAddParticipant() || this.busy()) return;

    this.busy.set(true);
    this.api
      .createParticipant(this.competitionId, {
        name,
        kind: this.entrantKind() === 'individual' ? 'individual' : 'team',
      })
      .subscribe({
      next: async (participant) => {
        this.participants.update((current) => [...current, participant]);
        this.newParticipantName = '';
        this.clearPastePreview();
        this.selectedProfileIds.set([]);
        this.busy.set(false);
        if (this.teamEntry() && this.entryOpen() && participant.kind === 'team') {
          await this.toast(
            'Team added. Fill its squad, then regenerate unplayed fixtures on Schedule so they catch up.',
            'success',
          );
          void this.router.navigate([
            '/tabs/competitions',
            this.competitionId,
            'teams',
            participant.id,
          ]);
          return;
        }
        if (this.teamEntry()) return;
        if (participant.kind === 'team') {
          void this.router.navigate([
            '/tabs/competitions',
            this.competitionId,
            'teams',
            participant.id]);
        }
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not add that entrant.'), 'danger');
      },
    });
  }

  openTeam(participant: Participant, event?: Event): void {
    event?.stopPropagation();
    const profileId = this.profileEntrants() ? participant.roster[0]?.user : null;
    if (profileId) {
      void this.router.navigate(['/tabs/competitions', this.competitionId, 'players', profileId]);
      return;
    }
    void this.router.navigate(['/tabs/competitions', this.competitionId, 'teams', participant.id]);
  }

  canAssignTeamAdmins(): boolean {
    const role = this.competition()?.my_role;
    return role === 'owner' || role === 'admin';
  }

  needsSquadMinimum(): boolean {
    return !!this.teamEntry() && this.squadSize() > 0 && !this.pointsTable();
  }

  acceptedRosterCount(participant: Participant): number {
    if (this.teamEntry() === 'draft') return participant.roster.length;
    // Pick mode: pending invites are on the roster but do not count toward the minimum.
    const pending = new Set(participant.pending_user_ids ?? []);
    return participant.roster.filter((member) => {
      if (member.awaiting_acceptance) return false;
      if (member.user && pending.has(member.user)) return false;
      return true;
    }).length;
  }

  belowSquadMinimum(participant: Participant): boolean {
    if (!this.needsSquadMinimum() || participant.kind !== 'team') return false;
    // Before picking/draft starts, squads are empty by design — mark red once filling begins.
    if (!this.entryOpen()) return false;
    return this.acceptedRosterCount(participant) < this.squadSize();
  }

  teamsBelowSquadMinimum(): Participant[] {
    if (!this.needsSquadMinimum()) return [];
    return this.participants().filter(
      (participant) => participant.kind === 'team' && this.belowSquadMinimum(participant),
    );
  }

  /** Teams under the squad minimum for schedule gating (counts even before entry opens). */
  teamsShortForSchedule(): Participant[] {
    if (!this.needsSquadMinimum()) return [];
    const need = this.squadSize();
    return this.participants().filter(
      (participant) =>
        participant.kind === 'team' && this.acceptedRosterCount(participant) < need,
    );
  }

  squadsBeforeFixturesMessage(short: Participant[]): string {
    const need = this.squadSize();
    const verb = this.teamEntry() === 'draft' ? 'drafted' : 'accepted';
    const names = short.map((team) => team.name).join(', ');
    return `Each team needs ${need} ${verb} players before a schedule. Still short: ${names}`;
  }

  private async promptSquadsBeforeFixtures(): Promise<void> {
    const short = this.teamsShortForSchedule();
    if (!short.length) return;
    const alert = await this.alerts.create({
      header: 'Fixtures locked',
      message: this.squadsBeforeFixturesMessage(short),
      buttons: [
        {
          text: 'Go to Entrants',
          handler: () => {
            this.setSection('entrants');
          },
        },
      ],
    });
    await alert.present();
  }

  entrantCardMeta(participant: Participant): string {
    if (this.teamEntry() === 'draft' && participant.kind === 'team') {
      const count = participant.roster.length;
      const need = this.squadSize();
      if (need > 0 && count < need) {
        return `${count} of ${need} drafted · below minimum`;
      }
      if (count >= need && need > 0) {
        return `${count} drafted · no player cap`;
      }
      return `${count} drafted`;
    }
    if (this.teamEntry() && participant.kind === 'team') {
      const accepted = this.acceptedRosterCount(participant);
      const need = this.squadSize();
      let base =
        need > 0 && accepted < need
          ? `${accepted} of ${need} accepted · below minimum`
          : need > 0
            ? `${accepted} accepted · no player cap`
            : `${accepted} accepted`;
      if (participant.pending_count) {
        base = `${base} · ${participant.pending_count} waiting`;
      }
      return base;
    }
    if (this.profileEntrants()) {
      return participant.roster[0]?.user ? 'Player profile' : 'No profile linked';
    }
    return `${participant.roster.length} ${participant.roster.length === 1 ? 'member' : 'members'}`;
  }

  adminNames(participant: Participant): string {
    return (participant.admins ?? []).map((admin) => admin.display_name).join(', ');
  }

  toggleAdminPicker(participant: Participant, event?: Event): void {
    event?.stopPropagation();
    if (!this.canAssignTeamAdmins() || participant.kind !== 'team') return;
    this.adminPickerFor.update((current) => (current === participant.id ? null : participant.id));
    this.adminSearch.set('');
    if (this.memberships().length === 0) {
      this.api.listMembers(this.competitionId).subscribe({
        next: (page) => this.memberships.set(page.results),
      });
    }
  }

  closeAdminPicker(event?: Event): void {
    event?.stopPropagation();
    this.adminPickerFor.set(null);
    this.adminSearch.set('');
  }

  adminCandidatesFor(participant: Participant): Membership[] {
    const taken = new Set((participant.admins ?? []).map((admin) => admin.id));
    const query = this.adminSearch().trim().toLowerCase();
    return this.memberships().filter((member) => {
      if (taken.has(member.user.id)) return false;
      if (!query) return true;
      const haystack = [
        member.user.display_name,
        member.member_email ?? '',
        member.role,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }

  addTeamAdmin(participant: Participant, userId: string, event?: Event): void {
    event?.stopPropagation();
    if (!this.canAssignTeamAdmins() || this.busy()) return;
    const adminIds = [...(participant.admins ?? []).map((admin) => admin.id), userId];
    this.saveTeamAdmins(participant, adminIds, 'Team admin added.');
  }

  removeTeamAdmin(participant: Participant, userId: string, event?: Event): void {
    event?.stopPropagation();
    if (!this.canAssignTeamAdmins() || this.busy()) return;
    const adminIds = (participant.admins ?? [])
      .map((admin) => admin.id)
      .filter((id) => id !== userId);
    this.saveTeamAdmins(participant, adminIds, 'Team admin removed.');
  }

  private saveTeamAdmins(participant: Participant, adminIds: string[], success: string): void {
    this.busy.set(true);
    this.api.updateParticipant(this.competitionId, participant.id, { admin_ids: adminIds }).subscribe({
      next: (updated) => {
        this.participants.update((rows) =>
          rows.map((row) => (row.id === updated.id ? { ...row, ...updated } : row)),
        );
        this.busy.set(false);
        void this.toast(success, 'success');
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not update team admins.'), 'danger');
      },
    });
  }

  async removeParticipant(participant: Participant, event?: Event): Promise<void> {
    event?.stopPropagation();
    const alert = await this.alerts.create({
      header: `Remove ${participant.name}?`,
      message: 'Their fixtures and results are removed too.',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Remove',
          role: 'destructive',
          handler: () => {
            this.api.deleteParticipant(this.competitionId, participant.id).subscribe({
              next: () => {
                this.participants.update((current) =>
                  current.filter((candidate) => candidate.id !== participant.id),
                );
                if (this.adminPickerFor() === participant.id) this.adminPickerFor.set(null);
              },
            });
          },
        }],
    });
    await alert.present();
  }

  // --- Scoring --------------------------------------------------------------

  fieldValue(event: Event): string {
    const detail = (event as CustomEvent<{ value?: string | null }> | null)?.detail;
    if (detail && typeof detail === 'object' && 'value' in detail) {
      return String(detail.value ?? '');
    }
    const target = event?.target as { value?: string } | null;
    return String(target?.value ?? '');
  }

  editValue(categoryId: string, field: string, fallback: string): string {
    const draft = this.categoryEdits.get(categoryId);
    if (draft && field in draft) return draft[field] ?? fallback;
    return fallback;
  }

  bufferCategory(categoryId: string, field: string, value: string): void {
    const current = this.categoryEdits.get(categoryId) ?? {};
    this.categoryEdits.set(categoryId, { ...current, [field]: value });
  }

  commitCategory(
    category: ScoringCategory,
    field: 'name' | 'description' | 'points' | 'measure_group' | 'max_points_per_award',
  ): void {
    const draft = this.categoryEdits.get(category.id);
    if (!draft || !(field in draft)) return;
    const value = draft[field] ?? '';
    this.saveCategory(category, { [field]: value });
  }

  categoryMaxPointsValue(category: ScoringCategory): string {
    if (category.max_points_per_award == null || category.max_points_per_award === '') {
      return '';
    }
    return `${category.max_points_per_award}`;
  }

  private parseOptionalMaxPoints(raw: string | number | null | undefined): string | null | undefined {
    if (raw === null || raw === undefined) return null;
    const text = `${raw}`.trim();
    if (!text) return null;
    const value = Number(text);
    if (!Number.isFinite(value) || value <= 0) return undefined;
    return `${Math.min(10000, value)}`;
  }

  /** KPI standard: 1 per unit and Out of 10; other boards leave Out of blank. */
  private resetNewCategoryDefaults(): void {
    this.newCategoryPoints = this.newCategoryIsDeduction ? '1' : '1';
    this.newCategoryMaxPoints = this.isKpi() ? '10' : '';
    this.newCategoryIsDeduction = false;
    this.newCategoryGroup = this.lastMeasureGroup || '';
  }

  canAddCategory(): boolean {
    if (!this.newCategoryName.trim()) return false;
    if (this.groupedMeasures() && !this.newCategoryGroup.trim()) return false;
    return true;
  }

  onNewDeductionToggle(on: boolean): void {
    this.newCategoryIsDeduction = on;
    const magnitude = Math.abs(Number(this.newCategoryPoints)) || 1;
    this.newCategoryPoints = String(magnitude);
  }

  measurePointsLabel(category: ScoringCategory): string {
    const n = Number(category.points);
    if (category.is_deduction || n < 0) {
      return `${formatPoints(n)} per unit · deduction`;
    }
    return `${formatPoints(n)} per unit`;
  }

  formatPointsLabel(count: number | string | null | undefined): string {
    return formatPoints(count);
  }

  addCategory(event: Event): void {
    event.preventDefault();
    const name = this.newCategoryName.trim();
    if (!this.canAddCategory() || this.busy()) return;

    this.busy.set(true);
    const magnitude = Math.abs(Number(this.newCategoryPoints) || 0);
    const points =
      this.voteCountTable() && this.newCategoryAffectsScore
        ? '1'
        : this.newCategoryIsDeduction
          ? String(-(magnitude || 1))
          : String(this.newCategoryPoints || '0');
    const maxPoints =
      this.showsOutOf()
        ? this.parseOptionalMaxPoints(this.newCategoryMaxPoints)
        : undefined;
    const group = this.newCategoryGroup.trim();
    if (group) this.lastMeasureGroup = group;
    this.api
      .createScoringCategory(this.competitionId, {
        name,
        description: this.newCategoryDescription.trim(),
        points,
        affects_score: this.newCategoryAffectsScore,
        is_deduction: this.newCategoryIsDeduction,
        ...(maxPoints ? { max_points_per_award: maxPoints } : {}),
        ...(this.groupedMeasures() ? { measure_group: group } : {}),
      })
      .subscribe({
        next: (category) => {
          this.categories.update((current) => [...current, category]);
          this.newCategoryName = '';
          this.newCategoryDescription = '';
          this.newCategoryAffectsScore = true;
          this.resetNewCategoryDefaults();
          this.busy.set(false);
          void this.toast(
            this.isKpi() ? `Added “${category.name}”.` : `${category.name} added.`,
            'success',
          );
        },
        error: async (err: unknown) => {
          this.busy.set(false);
          await this.toast(
            extractErrorMessage(err, this.isKpi() ? 'Could not add that measure.' : 'Could not add that category.'),
            'danger',
          );
        },
      });
  }

  /** Persist edits to a seeded or custom measure. No-op when nothing changed. */
  saveCategory(
    category: ScoringCategory,
    patch: Partial<
      Pick<
        ScoringCategory,
        'name' | 'description' | 'points' | 'affects_score' | 'measure_group' | 'max_points_per_award'
      >
    >,
  ): void {
    if (this.scoringLocked() || this.busy()) return;
    const next: Partial<ScoringCategory> = {};
    if (patch.name !== undefined) {
      const name = String(patch.name ?? '').trim();
      if (!name || name === category.name) return;
      next.name = name;
    }
    if (patch.description !== undefined) {
      const description = String(patch.description ?? '');
      if (description === (category.description || '')) return;
      next.description = description;
    }
    if (patch.points !== undefined) {
      const points = String(patch.points ?? '').trim() || '0';
      if (points === String(category.points)) return;
      next.points = points;
    }
    if (patch.max_points_per_award !== undefined) {
      const parsed = this.parseOptionalMaxPoints(patch.max_points_per_award as string | number | null);
      if (parsed === undefined) return;
      const previous =
        category.max_points_per_award == null || category.max_points_per_award === ''
          ? null
          : String(category.max_points_per_award);
      if (parsed === previous) return;
      next.max_points_per_award = parsed;
    }
    if (patch.affects_score !== undefined) {
      if (patch.affects_score === category.affects_score) return;
      next.affects_score = patch.affects_score;
      if (this.voteCountTable() && patch.affects_score) next.points = '1';
    }
    if (patch.measure_group !== undefined) {
      const measureGroup = String(patch.measure_group ?? '');
      if (measureGroup === (category.measure_group || '')) return;
      next.measure_group = measureGroup;
    }
    if (!Object.keys(next).length) return;

    this.busy.set(true);
    this.api.updateScoringCategory(this.competitionId, category.id, next).subscribe({
      next: (updated) => {
        this.categories.update((current) =>
          current.map((row) => (row.id === updated.id ? updated : row)),
        );
        const draft = this.categoryEdits.get(category.id);
        if (draft) {
          for (const key of Object.keys(next)) delete draft[key];
          if (!Object.keys(draft).length) this.categoryEdits.delete(category.id);
          else this.categoryEdits.set(category.id, draft);
        }
        this.busy.set(false);
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(
          extractErrorMessage(
            err,
            this.isKpi()
              ? `Could not update measure “${category.name}”.`
              : `Could not update ${category.name}.`,
          ),
          'danger',
        );
      },
    });
  }

  async removeCategory(category: ScoringCategory): Promise<void> {
    const points = this.pointsTable() ? `${this.trim(category.points)} per unit` : `${this.trim(category.points)} pts`;
    const alert = await this.alerts.create({
      header: this.isKpi() ? `Delete measure “${category.name}”?` : `Delete ${category.name}?`,
      message: this.isKpi()
        ? `${points}. This measure will no longer be available for scoring.`
        : `${points}. It will no longer be available for scoring in this competition.`,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Delete',
          role: 'destructive',
          handler: () => {
            this.api.deleteScoringCategory(this.competitionId, category.id).subscribe({
              next: () => {
                this.categoryEdits.delete(category.id);
                this.categories.update((current) =>
                  current.filter((candidate) => candidate.id !== category.id),
                );
                void this.toast(
                  this.isKpi() ? `Deleted “${category.name}”.` : `${category.name} deleted.`,
                  'success',
                );
              },
              error: async (err: unknown) => {
                await this.toast(
                  extractErrorMessage(
                    err,
                    this.isKpi()
                      ? `Could not delete measure “${category.name}”.`
                      : `Could not delete ${category.name}.`,
                  ),
                  'danger',
                );
              },
            });
          },
        }],
    });
    await alert.present();
  }

  private readBonus(competition: CompetitionDetail): void {
    const bonus = tableBonusOf(competition);
    const policy = competition.points_policy;
    const enabled =
      bonus && 'enabled' in bonus
        ? !!bonus.enabled
        : policy.bonus_win_margin != null || policy.bonus_loss_margin != null;
    this.bonusEnabled.set(enabled);
    this.scoringBonusCode.set(bonus?.scoring_code ?? '');
    this.scoringBonusThreshold.set(bonus?.scoring_threshold != null ? String(bonus.scoring_threshold) : '4');
    this.scoringBonusPoints.set(bonus?.scoring_points != null ? String(bonus.scoring_points) : '1');
    const winMargin = bonus?.win_margin ?? policy.bonus_win_margin;
    const lossMargin = bonus?.loss_margin ?? policy.bonus_loss_margin;
    this.winBonusMargin.set(winMargin != null ? String(winMargin) : '');
    this.winBonusPoints.set(
      bonus?.win_points != null ? String(bonus.win_points) : this.trim(policy.bonus_win_points) || '1',
    );
    this.lossBonusMargin.set(lossMargin != null ? String(lossMargin) : enabled ? '7' : '');
    this.lossBonusPoints.set(
      bonus?.loss_points != null ? String(bonus.loss_points) : this.trim(policy.bonus_loss_points) || '1',
    );
  }

  setBonusEnabled(enabled: boolean): void {
    this.bonusEnabled.set(enabled);
    if (enabled && !this.scoringBonusCode()) {
      this.scoringBonusCode.set(this.categories()[0]?.code ?? '');
    }
    this.saveBonus();
  }

  saveBonus(): void {
    if (this.scoringLocked()) return;
    const competition = this.competition();
    if (!competition) return;
    const enabled = this.bonusEnabled();
    const winMargin = Number(this.winBonusMargin()) || null;
    const winPoints = Number(this.winBonusPoints() || 0);
    const lossMargin = Number(this.lossBonusMargin()) || null;
    const lossPoints = Number(this.lossBonusPoints() || 0);
    const tableBonus = enabled
      ? {
          enabled: true,
          scoring_threshold: Number(this.scoringBonusThreshold()) || null,
          scoring_points: Number(this.scoringBonusPoints() || 0),
          scoring_code: this.scoringBonusCode(),
          win_margin: winMargin,
          win_points: winPoints,
          loss_margin: lossMargin,
          loss_points: lossPoints,
        }
      : { enabled: false };
    const settings = { ...(competition.settings_json ?? {}), table_bonus: tableBonus };
    this.api.updateCompetition(this.competitionId, { settings_json: settings }).subscribe({
      next: (updated) => {
        const settingsJson =
          updated.settings_json && Object.keys(updated.settings_json).length
            ? updated.settings_json
            : settings;
        this.competition.update((current) =>
          current ? { ...current, settings_json: settingsJson } : current,
        );
        this.patchPolicy({
          bonus_win_margin: enabled ? winMargin : null,
          bonus_win_points: String(enabled ? winPoints : 0),
          bonus_loss_margin: enabled ? lossMargin : null,
          bonus_loss_points: String(enabled ? lossPoints : 0),
        });
      },
      error: async (err: unknown) => {
        await this.toast(extractErrorMessage(err, 'Could not save bonus points.'), 'danger');
      },
    });
  }

  patchPolicy(patch: Partial<PointsPolicy>): void {
    if (this.scoringLocked()) return;
    this.api.updatePointsPolicy(this.competitionId, patch).subscribe({
      next: (policy) => this.policy.set(policy),
      error: async (err: unknown) => {
        await this.toast(extractErrorMessage(err, 'Could not save that.'), 'danger');
      },
    });
  }

  // --- Schedule -------------------------------------------------------------

  toggleWeekday(day: number): void {
    this.selectedWeekdays.update((current) =>
      current.includes(day)
        ? current.filter((candidate) => candidate !== day)
        : [...current, day].sort((a, b) => a - b),
    );
  }

  openFixtures(): void {
    void this.router.navigate(competitionTabCommands(this.competitionId, 'fixtures'));
  }

  addManualFixture(): void {
    if (this.busy()) return;
    if (!this.entrantsReadyForFixtures()) {
      const short = this.teamsShortForSchedule();
      if (short.length) {
        void this.promptSquadsBeforeFixtures();
        return;
      }
      this.fail('Add at least two entrants before adding fixtures.');
      return;
    }
    const homeId = this.manual.homeId;
    const awayId = this.manual.awayId;
    if (!homeId || !awayId) {
      this.fail('Choose home and away.');
      return;
    }
    if (homeId === awayId) {
      this.fail('Home and away must be different.');
      return;
    }
    if (!this.manual.matchDate || !this.manual.kickoff) {
      this.fail('Set a match date and kick-off time.');
      return;
    }

    this.busy.set(true);
    this.error.set(null);
    this.errorFix.set(null);
    const kickoff = this.manual.kickoff.length === 5 ? `${this.manual.kickoff}:00` : this.manual.kickoff;
    const scheduledAt = new Date(`${this.manual.matchDate}T${kickoff}`).toISOString();

    this.api
      .createFixture(this.competitionId, {
        scheduled_at: scheduledAt,
        location: this.manual.location.trim(),
        label: this.manual.label.trim(),
        sides: [
          { participant_id: homeId, position: 0, is_home: true },
          { participant_id: awayId, position: 1, is_home: false },
        ],
      })
      .subscribe({
        next: async () => {
          this.busy.set(false);
          this.fixtureCount.update((count) => (count ?? 0) + 1);
          await this.toast('Fixture added.', 'success');
          this.manual.label = '';
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.showApiError(err, 'Could not add that fixture.');
        },
      });
  }

  generateFixtures(): void {
    if (this.busy()) return;
    if (!this.entrantsReadyForFixtures()) {
      const short = this.teamsShortForSchedule();
      if (short.length) {
        void this.promptSquadsBeforeFixtures();
        return;
      }
      this.fail('Add at least two entrants before generating fixtures.');
      return;
    }

    const randomise = this.scheduleMode() === 'randomise';
    if (!this.generate.starts_on) {
      this.fail(randomise ? 'Set a from date.' : 'Set a start date.');
      return;
    }
    if (randomise && !this.generate.ends_on) {
      this.fail('Set a to date for the random window.');
      return;
    }
    if (this.generate.ends_on && this.generate.ends_on < this.generate.starts_on) {
      this.fail(
        randomise
          ? 'The to date must be on or after the from date.'
          : 'The end date must be on or after the start date.',
      );
      return;
    }

    this.busy.set(true);
    this.error.set(null);
    this.errorFix.set(null);

    const kickoff =
      this.generate.kickoff.length === 5 ? `${this.generate.kickoff}:00` : this.generate.kickoff;
    const latestRaw = this.generate.kickoff_latest || this.generate.kickoff;
    const kickoffLatest = latestRaw.length === 5 ? `${latestRaw}:00` : latestRaw;

    const body: GenerateFixturesRequest = {
      method: this.generate.method,
      kickoff,
      weekdays: this.selectedWeekdays(),
      location: this.generate.location,
      minutes_between_fixtures: Number(this.generate.minutes_between_fixtures) || 0,
      double_round: this.generate.double_round,
      replace_existing: this.generate.replace_existing,
      starts_on: this.generate.starts_on,
      ...(this.generate.ends_on ? { ends_on: this.generate.ends_on } : {}),
      ...(randomise
        ? {
            randomise_times: true,
            kickoff_latest: kickoffLatest,
          }
        : {}),
      ...(this.generate.method === 'league_knockout'
        ? {
            cup_every_league_rounds: Number(this.generate.cup_every_league_rounds) || 3,
            cups: this.normalizedCups(),
          }
        : {}),
    };

    this.api
      .generateFixtures(this.competitionId, body)
      .subscribe({
        next: async (fixtures) => {
          this.busy.set(false);
          await this.toast(
            randomise
              ? `Randomised ${fixtures.length} fixtures.`
              : `Created ${fixtures.length} fixtures.`,
            'success',
          );
          void this.router.navigate(competitionTabCommands(this.competitionId, 'fixtures'));
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.showApiError(
            err,
            randomise ? 'Could not randomise the schedule.' : 'Could not generate the schedule.',
          );
        },
      });
  }

  private fail(message: string): void {
    this.error.set(message);
    this.errorFix.set(null);
  }

  private showApiError(err: unknown, fallback: string): void {
    const described = describeApiError(
      err,
      fallback,
      `/api/v1/competitions/${this.competitionId}/fixtures/generate`,
    );
    this.error.set(described.message);
    this.errorFix.set(described.fix);
  }

  private focusAnchor(anchor: string): void {
    if (!anchor) return;
    setTimeout(() => {
      document.getElementById(anchor)?.scrollIntoView({ block: 'center' });
    }, 60);
  }

  trim(value: string): string {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? String(parsed) : value;
  }

  private async toast(message: string, color: string): Promise<void> {
    const toast = await this.toasts.create({ message, color, duration: 2600 });
    await toast.present();
  }
}
