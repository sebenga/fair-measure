import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { Observable, forkJoin, map } from 'rxjs';
import {
  AlertController,
  IonBadge,
  IonButton,
  IonIcon,
  IonSegment,
  IonSegmentButton,
  IonLabel,
  ToastController,
} from '@ionic/angular/standalone';

import { ApiService } from '../../../core/api.service';
import { AuthService } from '../../../core/auth.service';
import { canOpenMatchDaySheet } from '../../../core/match-day-sheet';
import { extractErrorMessage } from '../../../core/error-message';
import {
  isFinishedFixture,
  showsFixtureScore,
  type CompetitionDetail,
  type Fixture,
  type FixtureSide,
  type FixtureHighlight,
  type MatchRating,
  type Paginated,
} from '../../../core/models';
import { RealtimeService } from '../../../core/realtime.service';
import { ResultsService } from '../../../core/results.service';
import { currentSeason, seasonsOf } from '../../../core/seasons';
import { SeasonPickerComponent } from '../../../shared/season-picker.component';
import { cupNameOf, isCupFixture } from './cup';
import { KnockoutTreeComponent } from './knockout-tree.component';

type Filter = 'live' | 'upcoming' | 'results' | 'all';

const MAX_MOMENTS = 8;

interface FixtureGroup {
  key: string;
  label: string;
  fixtures: Fixture[];
}

@Component({
  selector: 'fm-competition-fixtures',
  standalone: true,
  imports: [
    DatePipe,
    SeasonPickerComponent,
    IonIcon,
    IonButton,
    IonBadge,
    IonSegment,
    IonSegmentButton,
    IonLabel,
    KnockoutTreeComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (resultType() && canManage()) {
      <div class="event-bar">
        <button type="button" class="new-event" (click)="newEvent()">
          <ion-icon name="add-outline" aria-hidden="true" />
          New event
        </button>
        <span>Every active entrant is entered. Results are recorded on the event's page.</span>
      </div>
    }
    @if (seasons().length > 1 && track() !== 'cup') {
      <fm-season-picker [seasons]="seasons()" [selected]="seasonId()" (choose)="chooseSeason($event)" />
    }
    <div class="filter">
      <ion-segment [value]="filter()" (ionChange)="setFilter($any($event).detail.value)">
        <ion-segment-button value="live" [class.has-live]="liveCount() > 0">
          <ion-label>
            <span class="live-dot" aria-hidden="true"></span>Live@if (liveCount()) {
              <span class="live-count">{{ liveCount() }}</span>
            }
          </ion-label>
        </ion-segment-button>
        <ion-segment-button value="upcoming"><ion-label>Upcoming</ion-label></ion-segment-button>
        <ion-segment-button value="results"><ion-label>Results</ion-label></ion-segment-button>
        <ion-segment-button value="all"><ion-label>All</ion-label></ion-segment-button>
      </ion-segment>
    </div>

    @if (filter() !== 'live' ? structureLayout() : null; as layout) {
      @if (layout === 'both') {
        @if (leagueFixtures().length) {
          <h3 class="fm-section-title">League</h3>
          <fm-knockout-tree [fixtures]="leagueFixtures()" layout="rounds" (select)="openFixture($event)" />
        }
        @if (cupGroups().length) {
          <p class="cup-hint">Cups have unique names and run one at a time.</p>
        }
        @for (group of cupGroups(); track group.id) {
          <h3 class="fm-section-title">{{ group.name }}</h3>
          <fm-knockout-tree [fixtures]="group.fixtures" layout="bracket" (select)="openFixture($event)" />
        }
      } @else if (visibleFixtures().length) {
        <fm-knockout-tree [fixtures]="visibleFixtures()" [layout]="layout" (select)="openFixture($event)" />
      }
    }

    @if (loading()) {
      <div aria-busy="true" aria-label="Loading fixtures">
        @for (n of skeletons; track n) {
          <div class="fixture fm-card skeleton-card">
            <span class="fm-skeleton" style="width: 44px; height: 30px"></span>
            <span class="skeleton-lines">
              <span class="fm-skeleton" style="width: 70%"></span>
              <span class="fm-skeleton" style="width: 55%"></span>
            </span>
          </div>
        }
      </div>
    } @else if (error()) {
      <div class="fm-empty">
        <ion-icon name="alert-circle-outline" aria-hidden="true" />
        <h3>Fixtures unavailable</h3>
        <p>{{ error() }}</p>
        <ion-button fill="clear" (click)="load()">Try again</ion-button>
      </div>
    } @else if (
      groups().length === 0 &&
      !(filter() !== 'live' && structureLayout() && visibleFixtures().length)
    ) {
      <div class="fm-empty">
        <ion-icon name="calendar-outline" aria-hidden="true" />
        <h3>{{ emptyTitle() }}</h3>
        <p>
          @if (filter() === 'live') {
            Games appear here the moment they kick off.
          } @else if (track() === 'cup') {
            Cup ties appear after the schedule is generated.
          } @else if (canManage()) {
            Add participants, then generate a schedule from the setup screen.
          } @else {
            Nothing scheduled here yet.
          }
        </p>
        @if (filter() === 'live') {
          <ion-button fill="clear" (click)="setFilter(restingFilter())">See the fixtures</ion-button>
        } @else if (canManage()) {
          <ion-button (click)="openSetup()">Open setup</ion-button>
        }
      </div>
    } @else {
      @for (group of groups(); track group.key) {
        <h3 class="fm-section-title">{{ group.label }}</h3>

        @for (fixture of group.fixtures; track fixture.id; let index = $index) {
          <button
            type="button"
            class="fixture fm-card fm-lift fm-enter"
            [class.is-live]="fixture.status === 'live'"
            [style.animation-delay.ms]="index * 50"
            (click)="openFixture(fixture)"
          >
            <div class="when">
              @if (fixture.status === 'live') {
                <span class="fm-live">Live</span>
              } @else if (fixture.scheduled_at) {
                <span class="time">{{ fixture.scheduled_at | date: 'HH:mm' }}</span>
              } @else {
                <span class="time tbd">TBD</span>
              }
              @if (isCup(fixture)) {
                <span class="round cup">{{ cupName(fixture) }}</span>
              } @else if (fixture.round_number) {
                <span class="round">R{{ fixture.round_number }}</span>
              }
            </div>

            <div class="sides">
              @for (side of fixture.sides; track side.id) {
                <div
                  class="side"
                  [class.winner]="side.outcome === 'win'"
                  [class.sheet-access]="canOpenSheet(fixture, side)"
                  (click)="openSheetFromList($event, fixture, side)"
                >
                  <span
                    class="name"
                    [attr.role]="canOpenSheet(fixture, side) ? 'button' : null"
                    [attr.tabindex]="canOpenSheet(fixture, side) ? 0 : null"
                    [attr.aria-label]="canOpenSheet(fixture, side) ? 'Team sheet for ' + side.participant.name : null"
                    (keydown.enter)="openSheetFromList($event, fixture, side)"
                    (keydown.space)="openSheetFromList($event, fixture, side)"
                  >{{ side.participant.short_name || side.participant.name }}</span>
                  @if (canOpenSheet(fixture, side)) {
                    <span class="sheet-label">Team sheet</span>
                  }
                  @if (side.forfeited) {
                    <ion-badge color="danger">FF</ion-badge>
                  }
                  <span class="score" [class.fm-bump]="bumped().has(side.id)">{{
                    showScores(fixture) ? trim(side.score) : '–'
                  }}</span>
                </div>
              }

              @if (highlightsFor(fixture); as moments) {
                @if (moments.shown.length) {
                  <ul class="moments" [attr.aria-label]="'Match events'">
                    @for (moment of moments.shown; track moment.id; let last = $last) {
                      <li
                        class="moment"
                        [class.away]="isAway(fixture, moment.side)"
                        [class.latest]="last && fixture.status === 'live' && moments.hidden === 0"
                      >
                        <span class="minute">{{ moment.minute !== null ? moment.minute + "'" : '' }}</span>
                        @switch (moment.kind) {
                          @case ('yellow') {
                            <span class="card yellow" aria-label="Yellow card"></span>
                          }
                          @case ('red') {
                            <span class="card red" aria-label="Red card"></span>
                          }
                          @case ('green') {
                            <span class="card green" aria-label="Green card"></span>
                          }
                          @default {
                            <ion-icon
                              class="ball"
                              [name]="isGoal(moment) ? 'football-outline' : 'ellipse'"
                              [attr.aria-label]="moment.label"
                            />
                          }
                        }
                        <span class="who">
                          {{ moment.player_name || moment.label }}
                          @if (moment.kind === 'own_goal') {
                            <em>(OG)</em>
                          } @else if (moment.kind === 'score' && !isGoal(moment) && moment.player_name) {
                            <em>{{ moment.label }}</em>
                          }
                        </span>
                      </li>
                    }
                  </ul>
                  @if (moments.hidden) {
                    <p class="more">+{{ moments.hidden }} more</p>
                  }
                }
              }
              @if (ratingsFor(fixture); as rates) {
                @if (rates.length) {
                  <p class="rates">
                    @for (row of rates; track row.id) {
                      <span>{{ row.player_name }} {{ row.rating }}</span>
                    }
                  </p>
                }
              }
            </div>

            <ion-icon name="chevron-forward-outline" class="chevron" aria-hidden="true" />
          </button>
        }
      }

      <div class="tail"></div>
    }
  `,
  styles: [
    `
      .event-bar {
        display: flex;
        align-items: center;
        gap: 10px;
        margin: 12px 16px 0;
        font-size: 0.8rem;
        color: var(--ion-color-medium);
      }

      .new-event {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        flex: 0 0 auto;
        min-height: 40px;
        padding: 8px 16px;
        border: 0;
        border-radius: 999px;
        background: var(--fm-gradient);
        color: var(--ion-color-primary-contrast);
        font: inherit;
        font-weight: 700;
        cursor: pointer;
      }

      .filter {
        padding: 12px 16px 4px;
      }

      .live-dot {
        display: inline-block;
        width: 7px;
        height: 7px;
        margin-right: 5px;
        border-radius: 50%;
        background: var(--ion-color-medium);
        vertical-align: middle;
      }

      .has-live .live-dot {
        background: var(--ion-color-danger);
        animation: fm-pulse 1.6s ease-in-out infinite;
      }

      .live-count {
        margin-left: 4px;
        padding: 0 6px;
        border-radius: 999px;
        background: var(--ion-color-danger);
        color: #fff;
        font-size: 0.72rem;
        font-weight: 700;
      }

      @keyframes fm-pulse {
        50% {
          opacity: 0.35;
        }
      }

      .cup-hint {
        margin: 0 20px 4px;
        font-size: 0.78rem;
        color: var(--ion-color-medium);
      }

      .skeleton-card {
        display: flex;
        gap: 14px;
        align-items: center;
      }

      .skeleton-lines {
        flex: 1;
        display: grid;
        gap: 8px;
      }

      .fixture.is-live {
        position: relative;
        box-shadow:
          var(--fm-shadow),
          inset 3px 0 0 var(--ion-color-danger);
      }

      .fixture.is-live::after {
        content: '';
        position: absolute;
        inset: 0;
        border-radius: inherit;
        pointer-events: none;
        animation: fm-ring 2.2s ease-out infinite;
      }

      .fixture {
        display: flex;
        align-items: center;
        gap: 12px;
        width: calc(100% - 32px);
        margin: 8px 16px;
        padding: 12px 14px;
        border: none;
        text-align: left;
        cursor: pointer;
        background: var(--ion-card-background, #fff);
      }

      .when {
        flex: 0 0 auto;
        width: 52px;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 4px;

        .time {
          font-size: 0.9rem;
          font-weight: 650;
          font-variant-numeric: tabular-nums;
        }

        .time.tbd {
          color: var(--ion-color-medium);
          font-weight: 500;
        }

        .round {
          font-size: 0.65rem;
          color: var(--ion-color-medium);
          text-transform: uppercase;
        }

        .round.cup {
          color: var(--ion-color-primary);
          font-weight: 700;
          letter-spacing: 0.05em;
        }
      }

      .sides {
        flex: 1 1 auto;
        min-width: 0;
        display: grid;
        gap: 4px;
      }

      .side {
        display: flex;
        align-items: center;
        gap: 8px;

        .name {
          flex: 1 1 auto;
          min-width: 0;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          font-size: 0.92rem;
          color: var(--ion-color-medium-shade);
        }

        .score {
          flex: 0 0 auto;
          font-size: 0.95rem;
          font-weight: 600;
          font-variant-numeric: tabular-nums;
          color: var(--ion-color-medium);
        }

        ion-badge {
          font-size: 0.6rem;
        }
      }

      .side.sheet-access {
        cursor: pointer;
        border-radius: 6px;
      }

      .side.sheet-access .name {
        color: var(--ion-text-color);
        font-weight: 650;
      }

      .side.sheet-access:hover {
        background: color-mix(in srgb, var(--ion-color-primary) 8%, transparent);
      }

      .sheet-label {
        flex: 0 0 auto;
        padding: 2px 6px;
        border-radius: 6px;
        background: color-mix(in srgb, var(--ion-color-primary) 12%, transparent);
        color: var(--ion-text-color);
        font-size: 0.68rem;
        font-weight: 600;
      }

      .side.winner {
        .name,
        .score {
          color: var(--ion-text-color);
          font-weight: 700;
        }
      }

      .chevron {
        flex: 0 0 auto;
        color: var(--ion-color-medium);
      }

      .moments {
        display: grid;
        gap: 3px;
        margin: 6px 0 0;
        padding: 6px 0 0;
        border-top: 1px solid var(--ion-color-step-100, #eef0f2);
        list-style: none;
      }

      .moment {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 2px 6px;
        border-radius: 6px;
        font-size: 0.76rem;
        color: var(--ion-color-medium-shade);
        transition: background 0.3s ease;
      }

      .moment.away {
        flex-direction: row-reverse;
        text-align: right;
      }

      .moment.latest {
        background: rgba(var(--ion-color-success-rgb, 45, 211, 111), 0.12);
        color: var(--ion-text-color);
        font-weight: 650;
        animation: moment-in 0.6s ease-out;
      }

      .moment .minute {
        flex: 0 0 auto;
        min-width: 24px;
        font-variant-numeric: tabular-nums;
        color: var(--ion-color-medium);
      }

      .moment .ball {
        flex: 0 0 auto;
        font-size: 0.85rem;
      }

      .moment .card {
        flex: 0 0 auto;
        width: 8px;
        height: 11px;
        border-radius: 1.5px;
      }

      .card.yellow {
        background: #f5c400;
      }

      .card.red {
        background: #e0242e;
      }

      .card.green {
        background: #22a34a;
      }

      .moment .who {
        min-width: 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;

        em {
          font-style: normal;
          color: var(--ion-color-medium);
        }
      }

      .more {
        margin: 2px 6px 0;
        font-size: 0.72rem;
        color: var(--ion-color-medium);
      }

      .rates {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 8px;
        margin: 4px 6px 0;
        font-size: 0.72rem;
        color: var(--ion-color-medium);
      }

      @keyframes moment-in {
        from {
          background: rgba(var(--ion-color-success-rgb, 45, 211, 111), 0.35);
        }
      }

      .tail {
        height: 32px;
      }
    `,
  ],
})
export class CompetitionFixturesComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly results = inject(ResultsService);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);

  readonly competition = input.required<CompetitionDetail>();
  readonly track = input<'all' | 'league' | 'cup'>('all');

  readonly fixtures = signal<Fixture[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly filter = signal<Filter>('upcoming');
  /** Once someone picks a filter, live games coming and going no longer move them. */
  private chosenFilter = false;
  readonly skeletons = [0, 1, 2];
  /** Sides whose score just changed, so the number can pop. */
  readonly bumped = signal<Set<string>>(new Set());
  private lastScores = new Map<string, string>();
  private bumpTimer: ReturnType<typeof setTimeout> | undefined;

  isKnockout(): boolean {
    return this.competition().format === 'knockout';
  }

  isCup(fixture: Fixture): boolean {
    return isCupFixture(fixture, this.competition().stages);
  }

  cupName(fixture: Fixture): string {
    return cupNameOf(fixture, this.competition().stages);
  }

  readonly cupGroups = computed(() => {
    const stages = this.competition().stages.filter((stage) => stage.kind === 'knockout');
    const groups = stages
      .map((stage) => ({
        id: stage.id,
        name: stage.name,
        fixtures: this.cupFixtures().filter((fixture) => fixture.stage === stage.id),
      }))
      .filter((group) => group.fixtures.length);
    const seen = new Set(groups.flatMap((group) => group.fixtures.map((fixture) => fixture.id)));
    const leftover = this.cupFixtures().filter((fixture) => !seen.has(fixture.id));
    if (leftover.length) groups.push({ id: 'cup', name: 'Cup', fixtures: leftover });
    return groups;
  });

  readonly seasons = computed(() => seasonsOf(this.competition()));
  /** The season whose league matches are shown; cups are listed whatever the season. */
  readonly seasonId = signal<string | null>(null);
  private chosenSeason = false;
  private started = false;

  readonly leagueFixtures = computed(() => {
    const season = this.seasons().length > 1 ? this.seasonId() : null;
    return this.fixtures().filter(
      (fixture) => !this.isCup(fixture) && (!season || fixture.stage === season),
    );
  });

  readonly cupFixtures = computed(() => this.fixtures().filter((fixture) => this.isCup(fixture)));

  readonly visibleFixtures = computed(() => {
    const track = this.track();
    if (track === 'league') return this.leagueFixtures();
    if (track === 'cup') return this.cupFixtures();
    if (this.seasons().length > 1) return [...this.leagueFixtures(), ...this.cupFixtures()];
    return this.fixtures();
  });

  readonly liveCount = computed(
    () => this.visibleFixtures().filter((fixture) => fixture.status === 'live').length,
  );

  structureLayout(): 'bracket' | 'rounds' | 'both' | null {
    if (this.resultType()) return null;
    const track = this.track();
    if (track === 'cup') return 'bracket';
    if (track === 'league') return 'rounds';
    const format = this.competition().format;
    if (format === 'knockout') return 'bracket';
    if (format === 'league_knockout') return 'both';
    if (format === 'league' || format === 'ladder' || format === 'group_knockout') return 'rounds';
    return null;
  }

  readonly groups = computed<FixtureGroup[]>(() => {
    const filtered = this.visibleFixtures().filter((fixture) => this.matchesFilter(fixture));
    const buckets = new Map<string, FixtureGroup>();

    for (const fixture of filtered) {
      const key = fixture.scheduled_at ? fixture.scheduled_at.slice(0, 10) : 'unscheduled';
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = { key, label: this.groupLabel(key, fixture), fixtures: [] };
        buckets.set(key, bucket);
      }
      bucket.fixtures.push(fixture);
    }

    for (const bucket of buckets.values()) {
      if (bucket.fixtures.length && bucket.fixtures.every((fixture) => this.isCup(fixture))) {
        const names = new Set(bucket.fixtures.map((fixture) => this.cupName(fixture)));
        const name = names.size === 1 ? [...names][0] : 'Cup';
        bucket.label = `${name} · ${bucket.label}`;
      }
    }

    const groups = [...buckets.values()];
    // Results read best newest-first; a schedule reads best soonest-first.
    const descending = this.filter() === 'results';
    groups.sort((a, b) => {
      if (a.key === 'unscheduled') return 1;
      if (b.key === 'unscheduled') return -1;
      return descending ? b.key.localeCompare(a.key) : a.key.localeCompare(b.key);
    });
    return groups;
  });

  constructor() {
    effect(() => {
      const current = currentSeason(this.competition())?.id ?? null;
      untracked(() => {
        if (this.chosenSeason || current === this.seasonId()) return;
        this.seasonId.set(current);
        if (this.started) this.load(false);
      });
    });
  }

  chooseSeason(id: string | null): void {
    this.chosenSeason = true;
    this.seasonId.set(id);
    this.chosenFilter = true;
    const season = this.seasons().find((item) => item.id === id);
    if (season?.finished) this.filter.set('results');
    this.load();
  }

  /** With several seasons, only the chosen one is fetched, with every cup alongside it. */
  private fixturesForView(): Observable<Paginated<Fixture>> {
    const competition = this.competition();
    const season = this.seasons().length > 1 ? this.seasonId() : null;
    if (!season) return this.api.listAllFixtures(competition.id);
    const stages = [
      season,
      ...competition.stages.filter((stage) => stage.kind === 'knockout').map((stage) => stage.id),
    ];
    return forkJoin(stages.map((stage) => this.api.listAllFixtures(competition.id, { stage }))).pipe(
      map((pages) => ({
        count: pages.reduce((total, page) => total + page.count, 0),
        next: null,
        previous: null,
        results: pages.flatMap((page) => page.results),
      })),
    );
  }

  ngOnInit(): void {
    this.seasonId.set(currentSeason(this.competition())?.id ?? null);
    this.started = true;
    this.filter.set(this.restingFilter());
    this.load();

    this.realtime
      .onAny([
        'fixture.created',
        'fixture.updated',
        'fixture.deleted',
        'fixture.live',
        'fixture.completed',
        'fixtures.generated',
        'score.recorded',
        'score.corrected',
        'score.removed',
      ])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.load(false));
  }

  load(showSpinner = true): void {
    if (showSpinner) this.loading.set(true);
    this.error.set(null);

    this.fixturesForView().subscribe({
      next: (page) => {
        this.noteScoreChanges(page.results);
        this.fixtures.set(page.results);
        this.landOnLive();
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(extractErrorMessage(err));
        this.loading.set(false);
      },
    });
  }

  private noteScoreChanges(next: Fixture[]): void {
    const changed = new Set<string>();
    const scores = new Map<string, string>();
    for (const fixture of next) {
      for (const side of fixture.sides) {
        scores.set(side.id, side.score);
        const before = this.lastScores.get(side.id);
        if (before !== undefined && before !== side.score) changed.add(side.id);
      }
    }
    this.lastScores = scores;
    clearTimeout(this.bumpTimer);
    this.bumped.set(changed);
    if (changed.size) this.bumpTimer = setTimeout(() => this.bumped.set(new Set()), 1200);
  }

  setFilter(value: string | undefined): void {
    if (value === 'live' || value === 'upcoming' || value === 'results' || value === 'all') {
      if (value !== this.filter()) this.chosenFilter = true;
      this.filter.set(value);
    }
  }

  /** The filter without live games: the whole bracket for cups, otherwise what is next. */
  restingFilter(): Filter {
    const format = this.competition().format;
    if (this.isKnockout() || this.track() === 'cup' || format === 'league_knockout') return 'all';
    return 'upcoming';
  }

  /** Open on Live while any game is in play, and step back once the last one ends. */
  private landOnLive(): void {
    if (this.chosenFilter) return;
    this.filter.set(this.liveCount() ? 'live' : this.restingFilter());
  }

  private matchesFilter(fixture: Fixture): boolean {
    switch (this.filter()) {
      case 'live':
        return fixture.status === 'live';
      case 'upcoming':
        return ['scheduled', 'live', 'postponed'].includes(fixture.status);
      case 'results':
        return isFinishedFixture(fixture.status);
      default:
        return true;
    }
  }

  private groupLabel(key: string, fixture: Fixture): string {
    if (key === 'unscheduled') {
      return fixture.round_number ? `Round ${fixture.round_number} · date TBD` : 'Date to be confirmed';
    }

    const date = new Date(`${key}T00:00:00`);
    const today = new Date();
    const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const dayDelta = Math.round((date.getTime() - startOfToday.getTime()) / 86_400_000);

    if (dayDelta === 0) return 'Today';
    if (dayDelta === 1) return 'Tomorrow';
    if (dayDelta === -1) return 'Yesterday';

    return date.toLocaleDateString(undefined, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      ...(date.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }),
    });
  }

  highlightsFor(fixture: Fixture): { shown: FixtureHighlight[]; hidden: number } {
    const all = fixture.highlights ?? [];
    const shown = fixture.status === 'live' ? all.slice(-MAX_MOMENTS) : all.slice(0, MAX_MOMENTS);
    return { shown, hidden: all.length - shown.length };
  }

  isAway(fixture: Fixture, sideId: string): boolean {
    const side = fixture.sides.find((item) => item.id === sideId);
    return !!side && side.position > 0;
  }

  isGoal(moment: FixtureHighlight): boolean {
    return moment.kind === 'own_goal' || moment.label.trim().toLowerCase() === 'goal';
  }

  ratingsFor(fixture: Fixture): MatchRating[] {
    return [...(fixture.ratings ?? [])]
      .sort((left, right) => Number(right.rating) - Number(left.rating))
      .slice(0, 3);
  }

  showScores(fixture: Fixture): boolean {
    return showsFixtureScore(fixture.status);
  }

  trim(value: string): string {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? String(parsed) : value;
  }

  emptyTitle(): string {
    if (this.track() === 'cup' && this.filter() === 'all') return 'No cup fixtures yet';
    switch (this.filter()) {
      case 'live':
        return 'No games live right now';
      case 'upcoming':
        return 'Nothing scheduled';
      case 'results':
        return 'No results yet';
      default:
        return 'No fixtures yet';
    }
  }

  canManage(): boolean {
    const role = this.competition().my_role;
    return role === 'owner' || role === 'admin';
  }

  readonly canOpenSheet = (fixture: Fixture, side: FixtureSide): boolean =>
    this.auth.isAuthenticated() && !this.resultType() && canOpenMatchDaySheet(fixture, side);

  openSheetFromList(event: Event, fixture: Fixture, side: FixtureSide): void {
    if (!this.canOpenSheet(fixture, side)) return;
    event.preventDefault();
    event.stopPropagation();
    void this.router.navigate(
      ['/tabs/competitions', this.competition().id, 'teams', side.participant.id],
      { queryParams: { sheet: fixture.id } },
    );
  }

  openFixture(fixture: Fixture): void {
    void this.router.navigate([
      '/tabs/competitions',
      this.competition().id,
      this.resultType() ? 'events' : 'fixtures',
      fixture.id,
    ]);
  }

  /** Performance-result competitions run events (races, classes, rides) instead of matches. */
  resultType(): string | null {
    return (this.competition().settings_json?.['result_type'] as string | undefined) ?? null;
  }

  async newEvent(): Promise<void> {
    const alert = await this.alerts.create({
      header: 'New event',
      inputs: [{ name: 'label', type: 'text', placeholder: 'e.g. Race 3 or Class 1' }],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Create',
          handler: (values: { label?: string }) => {
            const label = (values?.label ?? '').trim();
            if (!label) return false;
            this.results.createEvent(this.competition().id, { label }).subscribe({
              next: (sheet) =>
                void this.router.navigate(['/tabs/competitions', this.competition().id, 'events', sheet.fixture.id]),
              error: async (err: unknown) => {
                const toast = await this.toasts.create({
                  message: extractErrorMessage(err, 'Could not create the event.'),
                  color: 'danger',
                  duration: 2600,
                  position: 'top',
                });
                await toast.present();
              },
            });
            return true;
          },
        },
      ],
    });
    await alert.present();
  }

  openSetup(): void {
    void this.router.navigate(['/tabs/competitions', this.competition().id, 'setup']);
  }
}
