import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
  IonFooter,
  IonHeader,
  IonIcon,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  airplaneOutline,
  americanFootballOutline,
  barbellOutline,
  baseballOutline,
  basketballOutline,
  bicycleOutline,
  boatOutline,
  bodyOutline,
  briefcaseOutline,
  calendarOutline,
  checkmarkCircle,
  chevronForwardOutline,
  colorWandOutline,
  constructOutline,
  createOutline,
  diceOutline,
  eyeOutline,
  discOutline,
  ellipseOutline,
  extensionPuzzleOutline,
  fitnessOutline,
  flagOutline,
  flashOutline,
  footballOutline,
  gitMergeOutline,
  gitNetworkOutline,
  golfOutline,
  gridOutline,
  handLeftOutline,
  happyOutline,
  helpCircleOutline,
  leafOutline,
  listOutline,
  locateOutline,
  medalOutline,
  musicalNotesOutline,
  peopleCircleOutline,
  peopleOutline,
  podiumOutline,
  ribbonOutline,
  snowOutline,
  sparklesOutline,
  speedometerOutline,
  statsChartOutline,
  stopwatchOutline,
  tennisballOutline,
  textOutline,
  trendingUpOutline,
  trophyOutline,
  walkOutline,
  waterOutline,
} from 'ionicons/icons';
import { catchError, of, switchMap } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { ENTRY_POINT_KEY, FunnelService } from '../../core/funnel.service';
import { extractErrorMessage } from '../../core/error-message';
import {
  isPointsTable,
  pointsByVoting,
  scoresAllOnCriterion,
  type CompetitionDetail,
  type CompetitionFormat,
  type Preset,
  type PresetKind,
} from '../../core/models';
import { ReleasesService } from '../../core/releases.service';
import { CompetitionCreatePage } from './competition-create.page';

const DRAFT_KEY = 'fm.startDraft';

const WEEKDAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function isoDay(base: Date, days = 0): string {
  const day = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

/** Saturday is 6 in JavaScript. Today counts when it is already Saturday. */
export function nextSaturday(from = new Date()): string {
  const delta = (6 - from.getDay() + 7) % 7;
  return isoDay(from, delta);
}

/** Keep draft starts on/after today so recreate never fails on a stale date. */
export function ensureFutureStart(iso: string | null | undefined, from = new Date()): string {
  const today = isoDay(from);
  if (!iso || iso < today) return nextSaturday(from);
  return iso;
}

/** Monday is 0, matching the API. */
function weekdayIndex(iso: string): number {
  const [year, month, date] = iso.split('-').map(Number);
  return (new Date(year, month - 1, date).getDay() + 6) % 7;
}

function localTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

type CustomScoring = 'measures' | 'votes' | 'matches';
type CustomAccumulate = 'one' | 'everyone';
/** Structure chosen when producing a match competition. */
type MatchStructure =
  | 'league'
  | 'knockout'
  | 'league_knockout'
  | 'group_knockout'
  | 'league_playoffs';

type StartSection = 'menu' | 'type' | 'name' | 'when' | 'visibility';

interface StartCheck {
  id: Exclude<StartSection, 'menu'>;
  label: string;
  description: string;
  status: string;
  done: boolean;
  icon: string;
}

type StructureOption = {
  value: MatchStructure;
  label: string;
  blurb: string;
  icon: string;
};

const STRUCTURE_OPTIONS: StructureOption[] = [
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
    blurb: 'A league table plus named cups that run after league match days.',
    icon: 'git-merge-outline',
  },
  {
    value: 'group_knockout',
    label: 'Groups and knockout',
    blurb: 'Group stage first, then a knockout from the top finishers.',
    icon: 'grid-outline',
  },
  {
    value: 'league_playoffs',
    label: 'League and playoffs',
    blurb: 'A full league season, then a playoff from the table order.',
    icon: 'trophy-outline',
  },
];

function needsMatchStructure(preset: Preset | undefined, customScoring: CustomScoring): boolean {
  if (!preset) return false;
  if (preset.key === 'kids' || preset.key === 'workplace_kpi' || preset.key === 'kpi') return false;
  // Custom match-results mode shows a structure picker even though the preset
  // catalog marks Custom as an accumulation board by default.
  if (preset.key === 'custom') return customScoring === 'matches';
  if (preset.key === 'clean_and_proud') return true;
  // Points / accumulation boards (e.g. Scrabble) are league-only — no structure picker.
  if (preset.table_mode === 'points' || preset.contest_type === 'accumulation') return false;
  if (preset.key === 'scrabble' || preset.key === 'scrabble_words') return false;
  return preset.format !== 'freeform';
}

function structureFrom(competition: CompetitionDetail): MatchStructure {
  const settings = competition.settings_json ?? {};
  if (settings['playoffs_after_league']) return 'league_playoffs';
  const format = (competition.format || settings['format'] || 'league') as string;
  if (format === 'knockout') return 'knockout';
  if (format === 'league_knockout') return 'league_knockout';
  if (format === 'group_knockout') return 'group_knockout';
  return 'league';
}

function modelFormat(structure: MatchStructure): CompetitionFormat {
  if (structure === 'league_playoffs') return 'league';
  return structure;
}

function structureAllowed(preset: Preset | undefined, value: MatchStructure): boolean {
  // Custom match boards and Clean & Proud always offer the full structure menu.
  if (preset?.key === 'custom' || preset?.key === 'clean_and_proud') return true;
  const allowed = preset?.formats_allowed;
  if (!allowed?.length) return true;
  const mapped = new Set(
    allowed.map((item) => {
      if (item === 'groups_knockout') return 'group_knockout';
      if (item === 'round_robin') return 'league';
      return item;
    }),
  );
  // Playoffs is only for custom / Clean & Proud — not for league-only sports like Scrabble.
  if (value === 'league_playoffs') return false;
  if (value === 'league_knockout') {
    return mapped.has('league_knockout') || (mapped.has('league') && mapped.has('knockout'));
  }
  return mapped.has(value);
}

function customScoringFrom(competition: CompetitionDetail): CustomScoring {
  if (!isPointsTable(competition)) return 'matches';
  if (pointsByVoting(competition)) return 'votes';
  return 'measures';
}

function customAccumulateFrom(competition: CompetitionDetail): CustomAccumulate {
  return scoresAllOnCriterion(competition) ? 'everyone' : 'one';
}

function matchesQuery(preset: Preset, query: string): boolean {
  if (!query) return true;
  const aliases = (preset.search_aliases ?? []).map((alias) => alias.toLowerCase()).join(' ');
  return (
    preset.label.toLowerCase().includes(query) ||
    preset.sport.toLowerCase().includes(query) ||
    (preset.group_label ?? '').toLowerCase().includes(query) ||
    (preset.family_label ?? '').toLowerCase().includes(query) ||
    (preset.variant_label ?? '').toLowerCase().includes(query) ||
    aliases.includes(query)
  );
}

function featureAllows(preset: Preset, releases: ReleasesService): boolean {
  if (preset.key === 'kids') return releases.isOpen('kids');
  if (preset.key === 'clean_and_proud') return releases.isOpen('cleanup');
  if (preset.key === 'workplace_kpi') return releases.isOpen('workplace');
  return true;
}

function presetKind(preset: Preset): PresetKind {
  if (preset.kind) return preset.kind;
  if (preset.key === 'custom') return 'custom';
  return 'sport';
}

type Category = { key: string; label: string; icon: string };

const EVERYDAY_CATEGORIES: Category[] = [
  { key: 'custom', label: 'Custom', icon: 'color-wand-outline' },
  { key: 'work', label: 'Work', icon: 'briefcase-outline' },
  { key: 'kids', label: 'Kids', icon: 'happy-outline' },
  { key: 'community', label: 'Community', icon: 'people-outline' },
];

const SPORT_CATEGORIES: Category[] = [
  { key: 'ball', label: 'Ball sports', icon: 'football-outline' },
  { key: 'racket', label: 'Racket sports', icon: 'tennisball-outline' },
  { key: 'golf', label: 'Golf', icon: 'golf-outline' },
  { key: 'target', label: 'Target and cue', icon: 'locate-outline' },
  { key: 'board', label: 'Board and table', icon: 'dice-outline' },
  { key: 'equestrian', label: 'Horse sports', icon: 'ribbon-outline' },
  { key: 'olympic', label: 'Olympic sports', icon: 'medal-outline' },
  { key: 'winter', label: 'Winter Olympic', icon: 'snow-outline' },
  { key: 'other', label: 'Other sports', icon: 'trophy-outline' },
];

function categoryKey(preset: Preset): string {
  if (preset.key === 'kids' || presetKind(preset) === 'home') return 'kids';
  const kind = presetKind(preset);
  if (kind !== 'sport') return kind;
  return preset.group || 'other';
}

@Component({
  selector: 'fm-competition-start',
  standalone: true,
  imports: [
    FormsModule,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonBackButton,
    IonContent,
    IonFooter,
    IonButton,
    IonIcon,
    IonSpinner,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button defaultHref="/tabs/competitions" />
        </ion-buttons>
        <ion-title>New competition</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="start">
      <div class="start-shell has-side">
        <nav class="start-side" aria-label="Create sections">
          <button
            type="button"
            class="side-link"
            [class.on]="section() === 'menu'"
            (click)="setSection('menu')"
          >
            <ion-icon name="list-outline" aria-hidden="true" />
            <span>Overview</span>
          </button>
          <p class="side-label">Categories</p>
          @for (category of categories(); track category.key) {
            <button
              type="button"
              class="side-link"
              [class.on]="section() === 'type' && activeCategory() === category.key"
              (click)="selectCategory(category.key)"
            >
              <ion-icon [name]="category.icon" aria-hidden="true" />
              <span>{{ category.label }}</span>
            </button>
          }
        </nav>
        <div class="start-main">
      @if (section() === 'menu') {
        <div class="checklist">
          <p class="group-label">Required</p>
          @for (row of overviewRows(); track row.id) {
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
        <button type="button" class="back-to-list mobile-only" (click)="setSection('menu')">
          Overview
        </button>
      @switch (section()) {
        @case ('type') {
      <section id="start-type">
        <h2>What are you running?</h2>
        @if (!focused()) {
          <label class="find" for="sport-find">
            Find a competition
            <input
              id="sport-find"
              type="search"
              [ngModel]="sportQuery()"
              (ngModelChange)="onSportQuery($event)"
              placeholder="Football, netball, chess"
              [disabled]="saving() || loading()"
              autocomplete="off"
            />
          </label>
        }
        @if (loading()) {
          <p class="when">Loading released sports…</p>
        } @else if (!cards().length) {
          <p class="when">{{ sportQuery().trim() ? 'No competition matches that.' : 'Nothing in this category yet.' }}</p>
        } @else {
          <p class="when">{{ browseHint() }}</p>
          <div class="cards icon-grid" [class.focused]="focused()">
            @for (card of cards(); track card.key) {
              <button
                type="button"
                class="card icon-card"
                [class.on]="focused() && preset() === card.key"
                [attr.aria-pressed]="focused() && preset() === card.key"
                [attr.aria-label]="card.label"
                [disabled]="saving()"
                (click)="choose(card)"
              >
                <ion-icon [name]="card.icon || 'trophy-outline'" aria-hidden="true" />
                <span>{{ card.label }}</span>
              </button>
            }
          </div>
        }
        @if (focused() && preset() === 'custom') {
          <div id="custom-scoring" class="custom-scoring">
            <h3>How scoring works</h3>
            <p class="when">
              Measures are named standards an organiser enters. Votes let people cast ballots.
              Match results keep a win, draw and loss table.
            </p>
            <div class="choice-list">
              <button
                type="button"
                class="choice"
                [class.on]="customScoring() === 'measures'"
                [disabled]="saving()"
                (click)="setCustomScoring('measures')"
              >
                <ion-icon name="create-outline" aria-hidden="true" />
                <span>
                  <strong>Measure standard</strong>
                  <small>Named criteria with points. Totals build the table.</small>
                </span>
              </button>
              <button
                type="button"
                class="choice"
                [class.on]="customScoring() === 'votes'"
                [disabled]="saving()"
                (click)="setCustomScoring('votes')"
              >
                <ion-icon name="people-circle-outline" aria-hidden="true" />
                <span>
                  <strong>Votes</strong>
                  <small>Each person casts a ballot. The table is the vote count.</small>
                </span>
              </button>
              <button
                type="button"
                class="choice"
                [class.on]="customScoring() === 'matches'"
                [disabled]="saving()"
                (click)="setCustomScoring('matches')"
              >
                <ion-icon name="podium-outline" aria-hidden="true" />
                <span>
                  <strong>Match results</strong>
                  <small>Fixtures with win, draw and loss points.</small>
                </span>
              </button>
            </div>

            @if (customScoring() !== 'matches') {
              <h3>How points accumulate</h3>
              <p class="when">
                @if (customScoring() === 'votes') {
                  Votes add up per entrant. One ballot at a time is the usual path.
                } @else {
                  Score one entrant at a time, or enter everyone on the same measure in one round.
                }
              </p>
              <div class="choice-list">
                <button
                  type="button"
                  class="choice"
                  [class.on]="customAccumulate() === 'one'"
                  [disabled]="saving()"
                  (click)="setCustomAccumulate('one')"
                >
                  <ion-icon name="trending-up-outline" aria-hidden="true" />
                  <span>
                    <strong>One at a time</strong>
                    <small>Add points or votes for each entrant as you go.</small>
                  </span>
                </button>
                @if (customScoring() === 'measures') {
                  <button
                    type="button"
                    class="choice"
                    [class.on]="customAccumulate() === 'everyone'"
                    [disabled]="saving()"
                    (click)="setCustomAccumulate('everyone')"
                  >
                    <ion-icon name="people-outline" aria-hidden="true" />
                    <span>
                      <strong>Everyone on the same measure</strong>
                      <small>Pick one criterion and score every entrant in the same round.</small>
                    </span>
                  </button>
                }
              </div>
            } @else {
              <h3>Competition structure</h3>
              <p class="when">Choose how the season is built. You must pick one.</p>
              <div id="match-structure" class="choice-list">
                @for (option of structureChoices(); track option.value) {
                  <button
                    type="button"
                    class="choice"
                    [class.on]="matchStructure() === option.value"
                    [disabled]="saving()"
                    (click)="setMatchStructure(option.value)"
                  >
                    <ion-icon [name]="option.icon" aria-hidden="true" />
                    <span>
                      <strong>{{ option.label }}</strong>
                      <small>{{ option.blurb }}</small>
                    </span>
                  </button>
                }
              </div>
            }
          </div>
        }
        @if (showStructure() && preset() !== 'custom') {
          <div id="match-structure" class="custom-scoring">
            <h3>Competition structure</h3>
            <p class="when">Choose how the season is built. You must pick one.</p>
            <div class="choice-list">
              @for (option of structureChoices(); track option.value) {
                <button
                  type="button"
                  class="choice"
                  [class.on]="matchStructure() === option.value"
                  [disabled]="saving()"
                  (click)="setMatchStructure(option.value)"
                >
                  <ion-icon [name]="option.icon" aria-hidden="true" />
                  <span>
                    <strong>{{ option.label }}</strong>
                    <small>{{ option.blurb }}</small>
                  </span>
                </button>
              }
            </div>
          </div>
        }
        @if (draft()) {
          <p class="saved">Saved. You can leave and find it under Create competitions.</p>
        }
      </section>
        }
        @case ('name') {
        <section id="league-name">
          <h2>
            <label for="league-name-input">What is it called?</label>
          </h2>
          @if (!focused()) {
            <p class="when">Pick a competition type first, then name it.</p>
            <ion-button fill="outline" type="button" (click)="setSection('type')">
              Choose type
            </ion-button>
          } @else {
            <p class="when">Give your league a name people will recognise. Required.</p>
            <label class="find" for="league-name-input">
              League name
              <input
                id="league-name-input"
                type="text"
                maxlength="200"
                [ngModel]="leagueName()"
                (ngModelChange)="leagueName.set($event)"
                placeholder="e.g. Harbour Workplace KPI"
                [disabled]="saving()"
                autocomplete="off"
                required
              />
            </label>
            @if (nameTouched() && !leagueName().trim()) {
              <p class="err" role="alert">A league name is required.</p>
            }
          }
        </section>
        }
        @case ('when') {
      <section id="start-when">
        <h2>When?</h2>
        <label class="date" for="starts-on">
          Starts
          <input
            id="starts-on"
            type="date"
            [min]="today"
            [ngModel]="startsOn()"
            (ngModelChange)="startsOn.set($event)"
            [disabled]="saving()"
          />
        </label>
        <p class="when">{{ whenLine() }}</p>
      </section>
        }
        @case ('visibility') {
      <section id="visibility">
        <h2>Who can see it?</h2>
        <div class="visibility" role="radiogroup" aria-label="Visibility">
          <button
            type="button"
            class="vis"
            [class.selected]="!isPrivate()"
            [disabled]="saving()"
            (click)="isPrivate.set(false)"
          >
            <strong>Public</strong>
            <p>Anyone signed in can find it.</p>
          </button>
          <button
            type="button"
            class="vis"
            [class.selected]="isPrivate()"
            [disabled]="saving()"
            (click)="isPrivate.set(true)"
          >
            <strong>Private</strong>
            <p>Invite only. People accept from their notifications.</p>
          </button>
        </div>
      </section>
        }
      }

      @if (error()) {
        <p class="err" role="alert">{{ error() }}</p>
      }
      }
        </div>
      </div>
    </ion-content>
    <ion-footer>
      <div class="next-bar">
        <p class="progress">{{ progressLine() }}</p>
        <ion-button expand="block" [disabled]="!canFinish()" (click)="finish()">
          @if (saving() && finishing()) {
            <ion-spinner name="crescent" />
          } @else {
            Create draft
          }
        </ion-button>
      </div>
    </ion-footer>
  `,
  styleUrl: './competition-start.page.scss',
})
export class CompetitionStartPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly releases = inject(ReleasesService);

  readonly today = isoDay(new Date());
  readonly leagueName = signal('');
  readonly nameTouched = signal(false);
  readonly startsOn = signal(nextSaturday());
  /** Private = invite only; invitees accept from notifications. */
  readonly isPrivate = signal(false);
  readonly draft = signal<CompetitionDetail | null>(null);
  readonly preset = signal('');
  readonly saving = signal(false);
  readonly finishing = signal(false);
  readonly error = signal<string | null>(null);
  readonly sportQuery = signal('');
  readonly loading = signal(true);
  /** One card chosen: the rest stay hidden until that card is tapped again. */
  readonly focused = signal(false);
  readonly activeCategory = signal('custom');
  readonly section = signal<StartSection>('menu');
  readonly canFinish = computed(
    () => !!this.draft() && !this.saving() && !!this.leagueName().trim(),
  );

  readonly overviewRows = computed((): StartCheck[] => {
    const selected = this.catalogue().find((item) => item.key === this.preset());
    const typeStatus = !this.focused()
      ? 'Not chosen yet'
      : selected
        ? selected.family_label || selected.label
        : 'Not chosen yet';
    const name = this.leagueName().trim();
    return [
      {
        id: 'type',
        label: 'Type',
        description: 'Choose the sport or board and how scoring works.',
        status: typeStatus,
        done: this.focused() && !!selected,
        icon: 'trophy-outline',
      },
      {
        id: 'name',
        label: 'Name',
        description: 'Give the competition a name people will recognise.',
        status: name || 'Required',
        done: !!name,
        icon: 'text-outline',
      },
      {
        id: 'when',
        label: 'When',
        description: 'Set the start date for the season.',
        status: this.startsOn() ? `${this.startsOn()} · ${this.whenLine()}` : 'Not set',
        done: !!this.startsOn(),
        icon: 'calendar-outline',
      },
      {
        id: 'visibility',
        label: 'Visibility',
        description: 'Public for anyone signed in, or private invite-only.',
        status: this.isPrivate() ? 'Private · invite only' : 'Public',
        done: true,
        icon: 'eye-outline',
      },
    ];
  });

  setSection(value: StartSection): void {
    this.section.set(value);
    const id =
      value === 'type'
        ? 'start-type'
        : value === 'name'
          ? 'league-name'
          : value === 'when'
            ? 'start-when'
            : value === 'visibility'
              ? 'visibility'
              : null;
    if (id) {
      queueMicrotask(() =>
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
      );
    }
  }

  progressLine(): string {
    const rows = this.overviewRows();
    const done = rows.filter((row) => row.done).length;
    return `${done} of ${rows.length} required done`;
  }

  /** Custom only: measures, votes, or match results. */
  readonly customScoring = signal<CustomScoring>('measures');
  /** Custom measures: one entrant at a time, or everyone on the same criterion. */
  readonly customAccumulate = signal<CustomAccumulate>('one');
  /** Match competitions: league, cup, groups, playoffs. */
  readonly matchStructure = signal<MatchStructure>('league');
  private readonly catalogue = signal<Preset[]>([]);

  readonly categories = computed(() => {
    const available = new Set(
      this.catalogue()
        .filter((preset) => featureAllows(preset, this.releases))
        .map((preset) => categoryKey(preset)),
    );
    const everyday = EVERYDAY_CATEGORIES.filter((category) => available.has(category.key));
    const sports = SPORT_CATEGORIES.filter((category) => available.has(category.key));
    return [...everyday, ...sports];
  });

  readonly cards = computed(() => {
    const query = this.sportQuery().trim().toLowerCase();
    const category = this.activeCategory();
    let rows = this.catalogue().filter(
      (preset) =>
        featureAllows(preset, this.releases) &&
        matchesQuery(preset, query) &&
        (query ? true : categoryKey(preset) === category),
    );
    if (query) {
      rows = rows.slice().sort((a, b) => {
        const aHit = categoryKey(a) === category ? 0 : 1;
        const bHit = categoryKey(b) === category ? 0 : 1;
        return aHit - bHit || (b.competitions ?? 0) - (a.competitions ?? 0) || a.label.localeCompare(b.label);
      });
    } else {
      rows = rows
        .slice()
        .sort(
          (a, b) =>
            (b.competitions ?? 0) - (a.competitions ?? 0) || a.label.localeCompare(b.label),
        );
    }
    if (!this.focused()) return rows;
    const key = this.preset();
    return rows.filter((preset) => preset.key === key);
  });

  readonly browseHint = computed(() => {
    if (this.focused()) {
      const label = this.catalogue().find((item) => item.key === this.preset())?.label ?? 'it';
      return `Tap ${label} again to browse this category.`;
    }
    const count = this.cards().length;
    if (this.sportQuery().trim()) {
      return `${count} ${count === 1 ? 'match' : 'matches'}.`;
    }
    const category = this.categories().find((item) => item.key === this.activeCategory());
    return category
      ? `${category.label} — pick an icon to continue.`
      : 'Pick a category, then a competition.';
  });

  selectCategory(key: string): void {
    this.setSection('type');
    if (this.activeCategory() === key) {
      document.getElementById('start-type')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    this.activeCategory.set(key);
    this.sportQuery.set('');
    const selected = this.catalogue().find((item) => item.key === this.preset());
    if (this.focused() && selected && categoryKey(selected) !== key) {
      this.focused.set(false);
    }
    document.getElementById('start-type')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  onSportQuery(value: string): void {
    this.sportQuery.set(value);
  }

  readonly showStructure = computed(() => {
    if (!this.focused()) return false;
    const selected = this.catalogue().find((item) => item.key === this.preset());
    return needsMatchStructure(selected, this.customScoring());
  });

  readonly structureChoices = computed(() => {
    const selected = this.catalogue().find((item) => item.key === this.preset());
    if (selected?.key === 'custom' || selected?.key === 'clean_and_proud') return STRUCTURE_OPTIONS;
    const rows = STRUCTURE_OPTIONS.filter((option) => structureAllowed(selected, option.value));
    return rows.length ? rows : STRUCTURE_OPTIONS;
  });

  readonly whenLine = computed(() => {
    const day = WEEKDAY[weekdayIndex(this.startsOn() || this.today)] ?? 'Saturday';
    return `Every ${day}.`;
  });

  constructor() {
    addIcons({
      airplaneOutline,
      americanFootballOutline,
      barbellOutline,
      baseballOutline,
      basketballOutline,
      bicycleOutline,
      boatOutline,
      bodyOutline,
      briefcaseOutline,
      calendarOutline,
      checkmarkCircle,
      chevronForwardOutline,
      colorWandOutline,
      constructOutline,
      createOutline,
      diceOutline,
      discOutline,
      ellipseOutline,
      eyeOutline,
      extensionPuzzleOutline,
      fitnessOutline,
      flagOutline,
      flashOutline,
      footballOutline,
      gitMergeOutline,
      gitNetworkOutline,
      golfOutline,
      gridOutline,
      handLeftOutline,
      happyOutline,
      helpCircleOutline,
      leafOutline,
      listOutline,
      locateOutline,
      medalOutline,
      musicalNotesOutline,
      peopleCircleOutline,
      peopleOutline,
      podiumOutline,
      ribbonOutline,
      snowOutline,
      sparklesOutline,
      speedometerOutline,
      statsChartOutline,
      stopwatchOutline,
      tennisballOutline,
      textOutline,
      trendingUpOutline,
      trophyOutline,
      walkOutline,
      waterOutline,
    });
  }

  ngOnInit(): void {
    this.api.listPresets().subscribe({
      next: (rows) => {
        this.catalogue.set(rows);
        this.loading.set(false);
        this.syncCategoryFromSelection();
        this.hydrateLeagueNameFromDraft();
      },
      error: () => {
        this.catalogue.set([]);
        this.loading.set(false);
        this.error.set('Could not load released sports.');
      },
    });
    const saved = sessionStorage.getItem(DRAFT_KEY);
    if (!saved) return;
    this.api.getCompetition(saved).subscribe({
      next: (competition) => {
        if (competition.deleted_at || competition.status !== 'draft') {
          sessionStorage.removeItem(DRAFT_KEY);
          return;
        }
        this.draft.set(competition);
        this.preset.set(String(competition.settings_json?.['preset'] ?? ''));
        if (this.preset()) this.focused.set(true);
        this.syncCategoryFromSelection();
        if (this.preset() === 'custom') {
          this.customScoring.set(customScoringFrom(competition));
          this.customAccumulate.set(customAccumulateFrom(competition));
        }
        this.matchStructure.set(structureFrom(competition));
        if (competition.starts_on) {
          this.startsOn.set(ensureFutureStart(competition.starts_on));
        }
        this.hydrateLeagueNameFromDraft();
      },
      error: () => sessionStorage.removeItem(DRAFT_KEY),
    });
  }

  private syncCategoryFromSelection(): void {
    const key = this.preset();
    if (!key) {
      const first = this.categories()[0]?.key;
      if (first) this.activeCategory.set(first);
      return;
    }
    const selected = this.catalogue().find((item) => item.key === key);
    if (selected) this.activeCategory.set(categoryKey(selected));
  }

  /** Prefer a real league name; ignore interim titles that match the preset label. */
  private hydrateLeagueNameFromDraft(): void {
    const competition = this.draft();
    if (!competition) return;
    const presetLabel =
      this.catalogue().find((item) => item.key === this.preset())?.label ?? '';
    const savedName = (competition.name || '').trim();
    if (!savedName) {
      this.leagueName.set('');
      return;
    }
    if (presetLabel && savedName.toLowerCase() === presetLabel.toLowerCase()) {
      this.leagueName.set('');
      return;
    }
    this.leagueName.set(savedName);
  }

  choose(card: Preset): void {
    if (this.saving()) return;
    if (this.focused() && this.preset() === card.key) {
      this.focused.set(false);
      return;
    }
    if (card.key === 'custom' && this.preset() !== 'custom') {
      this.customScoring.set('measures');
      this.customAccumulate.set('one');
    }
    this.matchStructure.set('league');
    this.nameTouched.set(false);
    this.activeCategory.set(categoryKey(card));
    const scrollTo =
      card.key === 'custom'
        ? 'custom-scoring'
        : needsMatchStructure(card, this.customScoring())
          ? 'match-structure'
          : 'league-name';
    this.recreateDraft(card, { scrollTo });
  }

  setCustomScoring(mode: CustomScoring): void {
    if (this.saving() || this.preset() !== 'custom') return;
    if (this.customScoring() === mode) return;
    this.customScoring.set(mode);
    if (mode === 'votes' || mode === 'matches') this.customAccumulate.set('one');
    if (mode === 'matches') this.matchStructure.set('league');
    const card = this.catalogue().find((item) => item.key === 'custom');
    if (!card) return;
    this.recreateDraft(card, {
      scrollTo: mode === 'matches' ? 'match-structure' : 'custom-scoring',
    });
  }

  setCustomAccumulate(mode: CustomAccumulate): void {
    if (this.saving() || this.preset() !== 'custom') return;
    if (this.customScoring() !== 'measures') return;
    if (this.customAccumulate() === mode) return;
    this.customAccumulate.set(mode);
    const card = this.catalogue().find((item) => item.key === 'custom');
    if (!card) return;
    this.recreateDraft(card, { scrollTo: 'custom-scoring' });
  }

  setMatchStructure(mode: MatchStructure): void {
    if (this.saving()) return;
    // Custom match-results (and Clean & Proud) render their own structure list;
    // other presets use showStructure().
    const customMatches = this.preset() === 'custom' && this.customScoring() === 'matches';
    if (!customMatches && !this.showStructure()) return;
    if (this.matchStructure() === mode) return;
    this.matchStructure.set(mode);
    const card = this.catalogue().find((item) => item.key === this.preset());
    if (!card) return;
    this.recreateDraft(card, { scrollTo: 'match-structure' });
  }

  private recreateDraft(card: Preset, options: { scrollTo: string }): void {
    this.saving.set(true);
    this.finishing.set(false);
    this.error.set(null);
    const previous = this.draft();
    const create = this.api.createCompetition(this.payload(card));
    const request = previous
      ? this.api.deleteCompetition(previous.id).pipe(
          catchError(() => of(null)),
          switchMap(() => create),
        )
      : create;
    request.subscribe({
      next: (competition) => {
        this.draft.set(competition);
        this.preset.set(card.key);
        this.focused.set(true);
        sessionStorage.setItem(DRAFT_KEY, competition.id);
        this.saving.set(false);
        document.getElementById(options.scrollTo)?.scrollIntoView({ block: 'start' });
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.error.set(extractErrorMessage(err, 'Could not start that.'));
      },
    });
  }

  finish(): void {
    const competition = this.draft();
    const name = this.leagueName().trim();
    this.nameTouched.set(true);
    if (!competition || this.saving()) return;
    if (!name) {
      this.error.set('A league name is required.');
      document.getElementById('league-name')?.scrollIntoView({ block: 'start' });
      return;
    }
    this.saving.set(true);
    this.finishing.set(true);
    this.error.set(null);
    const starts = ensureFutureStart(this.startsOn());
    this.startsOn.set(starts);

    this.api
      .updateCompetition(competition.id, {
        name,
        starts_on: starts,
        ends_on: null,
        match_weekdays: [],
        timezone: localTimezone(),
        is_private: this.isPrivate(),
        ...(this.isPrivate() ? { show_on_landing: false } : {}),
      })
      .subscribe({
        next: () => {
          sessionStorage.removeItem(DRAFT_KEY);
          this.saving.set(false);
          this.finishing.set(false);
          const preset = this.preset();
          const commands =
            preset === 'kids'
              ? ['/tabs/competitions', competition.id, 'kids']
              : ['/tabs/competitions', competition.id, 'setup'];
          void this.router.navigate(commands, { replaceUrl: true });
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.finishing.set(false);
          this.error.set(extractErrorMessage(err, 'Could not save that draft.'));
          this.api.getCompetition(competition.id).subscribe({
            next: (freshDraft) => this.draft.set(freshDraft),
          });
        },
      });
  }

  private payload(card: Preset): Record<string, unknown> {
    const starts = ensureFutureStart(this.startsOn());
    if (starts !== this.startsOn()) this.startsOn.set(starts);
    const named = this.leagueName().trim();
    const body: Record<string, unknown> = {
      // Interim draft title until the organiser enters a required league name.
      name: named || card.label,
      preset: card.key,
      entry_point: sessionStorage.getItem(ENTRY_POINT_KEY) || 'direct',
      status: 'draft',
      starts_on: starts,
      match_weekdays: [weekdayIndex(starts)],
      timezone: localTimezone(),
      open_to_scouts: false,
      show_on_landing: false,
      is_private: this.isPrivate(),
    };
    if (card.key === 'custom') {
      body['sport'] = 'Custom';
      const scoring = this.customScoring();
      if (scoring === 'matches') {
        this.applyMatchStructure(body);
        body['participant_type'] = 'team';
        body['scoring_basis'] = 'results';
        body['league_points'] = { win: 3, draw: 1, loss: 0 };
        body['scoring_categories'] = [{ name: 'Point', points: '1', affects_score: true }];
      } else if (scoring === 'votes') {
        body['format'] = 'freeform';
        body['participant_type'] = 'individual';
        body['scoring_basis'] = 'criteria';
        body['match_weekdays'] = [];
        body['scoring_categories'] = [{ name: 'Vote', points: '1', affects_score: true }];
        body['settings_json'] = {
          score_all_on_criterion: false,
          points_by_voting: true,
          voting_visibility: 'secret',
          votes_per_member: 1,
          accumulate_as_vote_count: true,
          voting_open_to: 'members',
        };
      } else {
        const everyone = this.customAccumulate() === 'everyone';
        body['format'] = 'freeform';
        body['participant_type'] = 'individual';
        body['scoring_basis'] = 'criteria';
        body['match_weekdays'] = [];
        body['scoring_categories'] = [
          {
            name: 'Points',
            points: '1',
            affects_score: true,
            description: everyone
              ? 'Score every entrant on the same measure in one round.'
              : 'Add points for one entrant at a time.',
          },
        ];
        body['settings_json'] = {
          score_all_on_criterion: everyone,
          points_by_voting: false,
        };
      }
    } else if (needsMatchStructure(card, this.customScoring())) {
      this.applyMatchStructure(body);
    } else if (
      card.table_mode === 'points' ||
      card.contest_type === 'accumulation' ||
      card.key === 'scrabble' ||
      card.key === 'scrabble_words'
    ) {
      // Scrabble and other points boards: league only, never playoffs.
      body['format'] = 'league';
      body['match_weekdays'] = [];
    }
    return body;
  }

  private applyMatchStructure(body: Record<string, unknown>): void {
    const structure = this.matchStructure();
    body['format'] = modelFormat(structure);
    if (structure === 'league_knockout') {
      body['cup_every_league_rounds'] = 3;
      body['cups'] = ['Cup'];
    }
    if (structure === 'league_playoffs') {
      body['settings_json'] = {
        ...((body['settings_json'] as Record<string, unknown> | undefined) ?? {}),
        playoffs_after_league: true,
      };
    }
    if (structure === 'knockout' || structure === 'group_knockout') {
      body['match_weekdays'] = [];
    }
  }
}

@Component({
  selector: 'fm-competition-create-entry',
  standalone: true,
  imports: [CompetitionStartPage, CompetitionCreatePage],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ion-page' },
  template: `
    @if (releases.isOpen('classic_wizard')) {
      <fm-competition-create class="create-slot" />
    } @else {
      <fm-competition-start class="create-slot" />
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
    }

    .create-slot {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-height: 0;
    }
  `,
})
export class CompetitionCreateEntry implements OnInit {
  readonly releases = inject(ReleasesService);
  private readonly route = inject(ActivatedRoute);
  private readonly funnel = inject(FunnelService);

  ngOnInit(): void {
    const entry = this.route.snapshot.queryParamMap.get('entry') || 'direct';
    this.funnel.started(entry);
  }
}
