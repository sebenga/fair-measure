import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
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
  colorWandOutline,
  constructOutline,
  createOutline,
  diceOutline,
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
  trendingUpOutline,
  trophyOutline,
  walkOutline,
  waterOutline,
} from 'ionicons/icons';
import { catchError, forkJoin, of, switchMap } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { ENTRY_POINT_KEY, FunnelService } from '../../core/funnel.service';
import { parseEntrantNames } from '../../core/entrant-names';
import { extractErrorMessage } from '../../core/error-message';
import {
  isPointsTable,
  pointsByVoting,
  scoresAllOnCriterion,
  type CompetitionDetail,
  type CompetitionFormat,
  type Preset,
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

function addIsoDays(iso: string, days: number): string {
  const [year, month, date] = iso.split('-').map(Number);
  return isoDay(new Date(year, month - 1, date), days);
}

/** Saturday is 6 in JavaScript. Today counts when it is already Saturday. */
export function nextSaturday(from = new Date()): string {
  const delta = (6 - from.getDay() + 7) % 7;
  return isoDay(from, delta);
}

/** Monday is 0, matching the API. */
function weekdayIndex(iso: string): number {
  const [year, month, date] = iso.split('-').map(Number);
  return (new Date(year, month - 1, date).getDay() + 6) % 7;
}

/** Even counts play every week until each side has met the others. Odd counts add a bye week. */
export function matchWeeks(count: number): number {
  if (count < 2) return 0;
  return count % 2 === 0 ? count - 1 : count;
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

function usesMatchWeeks(
  preset: Preset | undefined,
  customScoring: CustomScoring,
  structure: MatchStructure,
): boolean {
  if (!preset) return true;
  if (preset.key === 'kids' || preset.key === 'clean_and_proud' || preset.key === 'workplace_kpi') {
    return false;
  }
  if (preset.key === 'custom' && customScoring !== 'matches') return false;
  if (structure === 'knockout' || structure === 'group_knockout') return false;
  return preset.format !== 'freeform';
}

function needsMatchStructure(preset: Preset | undefined, customScoring: CustomScoring): boolean {
  if (!preset) return false;
  if (preset.key === 'kids' || preset.key === 'workplace_kpi') return false;
  if (preset.key === 'clean_and_proud') return true;
  if (preset.key === 'custom') return customScoring === 'matches';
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
  if (value === 'league_playoffs') return mapped.has('league');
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

@Component({
  selector: 'fm-competition-start',
  standalone: true,
  imports: [FormsModule, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonButton, IonIcon, IonSpinner],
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
      <h1>Name it. Answer a few questions. Then it exists.</h1>

      <section>
        <h2>What are you running?</h2>
        @if (!focused()) {
          <label class="find" for="sport-find">
            Find a sport
            <input
              id="sport-find"
              type="search"
              [ngModel]="sportQuery()"
              (ngModelChange)="sportQuery.set($event)"
              placeholder="Football, netball, chess"
              [disabled]="saving() || loading()"
              autocomplete="off"
            />
          </label>
        }
        @if (loading()) {
          <p class="when">Loading released sports…</p>
        } @else if (!cards().length) {
          <p class="when">{{ sportQuery().trim() ? 'No sport matches that.' : 'No released sports yet.' }}</p>
        } @else {
          <p class="when">{{ browseHint() }}</p>
          <div class="cards" [class.focused]="focused()">
            @for (card of cards(); track card.key) {
              <button
                type="button"
                class="card"
                [class.on]="focused() && preset() === card.key"
                [attr.aria-pressed]="focused() && preset() === card.key"
                [disabled]="saving()"
                (click)="choose(card)"
              >
                <ion-icon [name]="card.icon || 'trophy-outline'" aria-hidden="true" />
                <span>{{ card.label }}</span>
                @if (card.variant_label || card.family_label) {
                  <small>{{ card.variant_label || card.family_label }}</small>
                }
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
          <p class="saved">Saved. You can leave and find it under My leagues.</p>
        }
      </section>

      @if (focused()) {
        <section id="league-name">
          <h2>
            <label for="league-name-input">What is it called?</label>
          </h2>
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
        </section>
      }

      <section id="who">
        <h2>
          <label for="who-list">Who is in it?</label>
        </h2>
        <textarea
          id="who-list"
          rows="5"
          [ngModel]="names()"
          (ngModelChange)="names.set($event)"
          placeholder="One name per line, or separated by commas"
          [disabled]="saving()"
        ></textarea>
        <button
          type="button"
          class="later"
          [disabled]="!canFinish()"
          (click)="addLater()"
        >
          I'll add them later
        </button>
      </section>

      <section>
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

      @if (error()) {
        <p class="err" role="alert">{{ error() }}</p>
      }

      <ion-button expand="block" [disabled]="!canFinish()" (click)="finish(false)">
        @if (saving() && finishing()) {
          <ion-spinner name="crescent" />
        } @else {
          Create draft
        }
      </ion-button>
    </ion-content>
  `,
  styleUrl: './competition-start.page.scss',
})
export class CompetitionStartPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly releases = inject(ReleasesService);

  readonly today = isoDay(new Date());
  readonly names = signal('');
  readonly leagueName = signal('');
  readonly nameTouched = signal(false);
  readonly startsOn = signal(nextSaturday());
  readonly draft = signal<CompetitionDetail | null>(null);
  readonly preset = signal('');
  readonly saving = signal(false);
  readonly finishing = signal(false);
  readonly error = signal<string | null>(null);
  readonly sportQuery = signal('');
  readonly loading = signal(true);
  /** One card chosen: the rest stay hidden until that card is tapped again. */
  readonly focused = signal(false);
  readonly canFinish = computed(
    () => !!this.draft() && !this.saving() && !!this.leagueName().trim(),
  );
  /** Custom only: measures, votes, or match results. */
  readonly customScoring = signal<CustomScoring>('measures');
  /** Custom measures: one entrant at a time, or everyone on the same criterion. */
  readonly customAccumulate = signal<CustomAccumulate>('one');
  /** Match competitions: league, cup, groups, playoffs. */
  readonly matchStructure = signal<MatchStructure>('league');
  private readonly catalogue = signal<Preset[]>([]);

  readonly cards = computed(() => {
    const query = this.sportQuery().trim().toLowerCase();
    const rows = this.catalogue().filter(
      (preset) => featureAllows(preset, this.releases) && matchesQuery(preset, query),
    );
    if (!this.focused()) return rows;
    const key = this.preset();
    return rows.filter((preset) => preset.key === key);
  });

  readonly browseHint = computed(() => {
    if (this.focused()) {
      const label = this.catalogue().find((item) => item.key === this.preset())?.label ?? 'it';
      return `Tap ${label} again to see every option.`;
    }
    if (this.sportQuery().trim()) {
      const count = this.cards().length;
      return `${count} ${count === 1 ? 'match' : 'matches'}.`;
    }
    return 'Most used first. Type to find any released sport.';
  });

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
    const selected = this.catalogue().find((item) => item.key === this.preset());
    const count = parseEntrantNames(this.names()).length;
    const weeks = usesMatchWeeks(selected, this.customScoring(), this.matchStructure())
      ? matchWeeks(count)
      : 0;
    if (!weeks) return `Every ${day}.`;
    return `Every ${day}. ${weeks} ${weeks === 1 ? 'week' : 'weeks'}.`;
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
      colorWandOutline,
      constructOutline,
      createOutline,
      diceOutline,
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
        if (this.preset() === 'custom') {
          this.customScoring.set(customScoringFrom(competition));
          this.customAccumulate.set(customAccumulateFrom(competition));
        }
        this.matchStructure.set(structureFrom(competition));
        if (competition.starts_on) this.startsOn.set(competition.starts_on);
        this.hydrateLeagueNameFromDraft();
      },
      error: () => sessionStorage.removeItem(DRAFT_KEY),
    });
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
    if (this.saving() || !this.showStructure()) return;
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

  addLater(): void {
    this.names.set('');
    this.finish(true);
  }

  finish(skipNames: boolean): void {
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
    const names = skipNames ? [] : parseEntrantNames(this.names());
    const starts = this.startsOn() || nextSaturday();
    const selected = this.catalogue().find((item) => item.key === this.preset());
    const weeks = usesMatchWeeks(selected, this.customScoring(), this.matchStructure())
      ? matchWeeks(names.length)
      : 0;
    const rows = Array.isArray(competition.participants) ? competition.participants : [];
    const existing = new Set(rows.map((row) => row.name.toLowerCase()));
    const fresh = names.filter((entrant) => !existing.has(entrant.toLowerCase()));
    const kind =
      this.preset() === 'custom' && this.customScoring() !== 'matches'
        ? 'individual'
        : selected?.participant_type === 'individual'
          ? 'individual'
          : 'team';
    const people = fresh.length
      ? forkJoin(
          fresh.map((entrant) =>
            this.preset() === 'kids'
              ? this.api.createChild(competition.id, entrant)
              : this.api.createParticipant(competition.id, { name: entrant, kind }),
          ),
        )
      : of(null);

    this.api
      .updateCompetition(competition.id, {
        name,
        starts_on: starts,
        ends_on: weeks ? addIsoDays(starts, (weeks - 1) * 7) : null,
        match_weekdays: weeks ? [weekdayIndex(starts)] : [],
        timezone: localTimezone(),
      })
      .pipe(switchMap(() => people))
      .subscribe({
        next: () => {
          sessionStorage.removeItem(DRAFT_KEY);
          this.saving.set(false);
          this.finishing.set(false);
          const preset = this.preset();
          const commands =
            preset === 'kids'
              ? ['/tabs/competitions', competition.id, 'kids']
              : preset === 'clean_and_proud'
                ? ['/tabs/competitions', competition.id, 'cleanup']
                : preset === 'workplace_kpi'
                  ? ['/tabs/competitions', competition.id, 'workplace']
                  : ['/tabs/competitions', competition.id];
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
    const starts = this.startsOn() || nextSaturday();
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
    };
    if (card.key !== 'kids') body['is_private'] = false;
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
