import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { AlertController, IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonSegment, IonSegmentButton, IonLabel, IonModal, IonSpinner, IonTitle, IonToolbar, ToastController, IonBackButton } from '@ionic/angular/standalone';

import { forkJoin, of } from 'rxjs';

import {
  AdBreakGate,
  HOUSE_COMPETITION_AD,
  competitionAdCreative,
  kidsCompetitionAdCreative,
} from '../../core/ad-break';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ReleasesService } from '../../core/releases.service';
import { DemoGuideService } from '../../core/demo-guide.service';
import { extractErrorMessage } from '../../core/error-message';
import type { CompetitionDetail, TeamPick } from '../../core/models';
import {
  isCleanupChallenge,
  isKidsBoard,
  isPointsTable,
  kidsHidesRanking,
  pointsByVoting,
  showsFantasy,
} from '../../core/models';
import { registerKidsIcons } from '../../core/kids-ui';
import { RealtimeService, competitionRoom } from '../../core/realtime.service';
import { CompetitionCupComponent } from './tabs/competition-cup.component';
import { CompetitionFantasyComponent } from './tabs/competition-fantasy.component';
import { CompetitionFeedComponent } from './tabs/competition-feed.component';
import { CompetitionFixturesComponent } from './tabs/competition-fixtures.component';
import { CompetitionStandingsComponent } from './tabs/competition-standings.component';
import { AdBreakComponent } from '../../shared/ad-break.component';
import { CommercialNoteComponent } from '../../shared/commercial-note.component';
import { LiveStripComponent } from '../../shared/live-strip.component';
import { PageHeroComponent } from '../../shared/page-hero.component';
import { MatchCentreComponent } from './match-centre.component';
import { KidsGrowthBoardComponent } from '../kids/kids-growth-board.component';
import { BackHrefPipe } from '../../shared/back-href.pipe';

type Tab = 'feed' | 'fixtures' | 'cup' | 'standings' | 'fantasy';

@Component({
  selector: 'fm-competition-detail',
  standalone: true,
  imports: [
    BackHrefPipe,
    IonBackButton,
    IonHeader,
    IonToolbar,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
    IonSegment,
    IonSegmentButton,
    IonLabel,
    IonSpinner,
    IonModal,
    IonTitle,
    CompetitionFeedComponent,
    CompetitionFixturesComponent,
    CompetitionCupComponent,
    CompetitionStandingsComponent,
    CompetitionFantasyComponent,
    AdBreakComponent,
    CommercialNoteComponent,
    LiveStripComponent,
    MatchCentreComponent,
    PageHeroComponent,
    KidsGrowthBoardComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-header [attr.inert]="adOpenings().length ? '' : null">
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button [defaultHref]="(auth.isAuthenticated() ? '/tabs/competitions' : '/') | backHref" />
        </ion-buttons>
        <div class="title-cluster" slot="start">
          @if (competition()?.logo_url; as logo) {
            <img class="comp-logo" [src]="logo" alt="" />
          }
          <span class="name">{{ competition()?.name ?? 'Competition' }}</span>
          @if (hasLiveMatch()) {
            <span class="fm-live" title="A match is live">Live</span>
          } @else if (competition()?.status === 'active') {
            <span class="fm-live fm-active" title="Competition is active">Active</span>
          }
        </div>
        <ion-buttons slot="end">
          @if (canOpenScore()) {
            @if (pointsLeague()) {
              <ion-button (click)="openScore()">
                <ion-icon
                  slot="icon-only"
                  [name]="votingEnabled() && !canScore() ? 'people-outline' : 'add-outline'"
                  [attr.aria-label]="votingEnabled() && !canScore() ? 'Vote' : 'Add points'"
                />
              </ion-button>
            } @else {
              <ion-button (click)="openScore()">
                <ion-icon slot="icon-only" name="create-outline" aria-label="Record scores" />
              </ion-button>
            }
          }
          @if (isKidsBoard() && releases.isOpen('kids')) {
            <ion-button (click)="openKids()">
              <ion-icon slot="start" name="happy-outline" aria-hidden="true" />
              Kids
            </ion-button>
          }
          @if (isCleanup() && releases.isOpen('cleanup')) {
            <ion-button (click)="openCleanup()">
              <ion-icon slot="start" name="leaf-outline" aria-hidden="true" />
              Challenge
            </ion-button>
          }
          @if (canManage()) {
            <ion-button (click)="openSetup()">
              <ion-icon slot="start" name="options-outline" aria-hidden="true" />
              Setup
            </ion-button>
          }
          @if (isOwner()) {
            <ion-button color="danger" (click)="confirmDelete()">
              <ion-icon slot="icon-only" name="trash-outline" aria-label="Delete competition" />
            </ion-button>
          }
        </ion-buttons>
      </ion-toolbar>

      <ion-toolbar>
        <ion-segment [value]="tab()" [scrollable]="true">
          <ion-segment-button value="feed" (click)="selectTab('feed')">
            <ion-label>Feed</ion-label>
          </ion-segment-button>
          @if (showsFixtures()) {
            <ion-segment-button value="fixtures" (click)="selectTab('fixtures')">
              <ion-label>Fixtures</ion-label>
            </ion-segment-button>
          }
          @if (showsCup()) {
            <ion-segment-button value="cup" (click)="selectTab('cup')">
              <ion-label>Cup</ion-label>
            </ion-segment-button>
          }
          @if (competition()?.format !== 'knockout') {
            <ion-segment-button value="standings" (click)="selectTab('standings')">
              <ion-label>{{ growthBoard() ? 'Growth' : 'Table' }}</ion-label>
            </ion-segment-button>
          }
          @if (showsFantasyTab()) {
            <ion-segment-button value="fantasy" (click)="selectTab('fantasy')">
              <ion-label>Fantasy</ion-label>
            </ion-segment-button>
          }
        </ion-segment>
      </ion-toolbar>
      @if (competition(); as comp) {
        @if (!pointsLeague()) {
          <fm-live-strip class="live-strip" [competition]="comp" />
        }
      }
    </ion-header>

    <ion-content fullscreen="true" [attr.inert]="adOpenings().length ? '' : null">
      @if (loading()) {
        <div class="centered"><ion-spinner name="crescent" /></div>
      } @else if (error()) {
        <div class="fm-empty">
          <ion-icon name="alert-circle-outline" aria-hidden="true" />
          <h3>Could not load this competition</h3>
          <p>{{ error() }}</p>
          <ion-button fill="clear" (click)="load()">Try again</ion-button>
        </div>
      } @else if (competition(); as comp) {
        <fm-page-hero
          [image]="backdrop(comp)"
          [eyebrow]="comp.sport || 'Competition'"
          [title]="comp.name"
          [subtitle]="comp.description || ''"
        >
          @if (shownSponsors(comp).length) {
            <ul class="sponsor-row">
              @for (sponsor of shownSponsors(comp); track sponsor.id) {
                <li>
                  @if (sponsor.href) {
                    <a [href]="sponsor.href" target="_blank" rel="noopener noreferrer">
                      @if (sponsor.logo_url) {
                        <img [src]="sponsor.logo_url" [alt]="sponsor.name" />
                      }
                      <span>{{ sponsor.name }}</span>
                    </a>
                  } @else {
                    <span class="mark">
                      @if (sponsor.logo_url) {
                        <img [src]="sponsor.logo_url" [alt]="" />
                      }
                      {{ sponsor.name }}
                    </span>
                  }
                </li>
              }
            </ul>
          }
        </fm-page-hero>
        <fm-match-centre [competition]="comp" />
        @if (demoExpiryLabel(); as expiry) {
          <div class="pick-banner demo-bar">
            <p>One-hour demo · deletes at {{ expiry }}</p>
            <ion-button size="small" (click)="startTour(comp)">
              <ion-icon slot="start" name="school-outline" aria-hidden="true" />
              Guided tour
            </ion-button>
          </div>
        }
        @if (!auth.isAuthenticated()) {
          <div class="pick-banner">
            <p>Public competition. Browse the table, fixtures and feed without an account.</p>
            <ion-button size="small" (click)="goLogin()">Sign in</ion-button>
          </div>
        }
        @for (pick of myPicks(); track pick.id) {
          <div class="pick-banner">
            <p><strong>{{ pick.team_name }}</strong> picked you. Accept to join the team.</p>
            <ion-button size="small" (click)="acceptPick(pick)" [disabled]="responding()">Accept</ion-button>
            <ion-button size="small" fill="outline" (click)="declinePick(pick)" [disabled]="responding()">
              Decline
            </ion-button>
          </div>
        }
        @if (canManage()) {
          <fm-commercial-note [compact]="true" />
        }
        @if (tab() !== 'fantasy') {
          @if (hasInfo(comp)) {
            <button type="button" class="info-bar" (click)="infoOpen.set(true)">
              <ion-icon name="book-outline" aria-hidden="true" />
              <span>
                <strong>Rules &amp; info</strong>
                <small>{{ infoSummary(comp) }}</small>
              </span>
              <ion-icon name="chevron-up-outline" aria-hidden="true" />
            </button>
          }
          @if (canScheduleNext()) {
            <section class="next-season fm-card fm-enter">
              <ion-icon name="calendar-outline" aria-hidden="true" />
              <div>
                <strong>This season is finished</strong>
                <p>Schedule a new season, or a knockout from the table.</p>
                <div class="actions">
                  <ion-button size="small" [disabled]="scheduling()" (click)="scheduleNext('season')">
                    New season
                  </ion-button>
                  <ion-button size="small" fill="outline" [disabled]="scheduling()" (click)="scheduleNext('knockout')">
                    Knockout
                  </ion-button>
                </div>
              </div>
            </section>
          }
        }

        <ion-modal
          class="info-sheet"
          [isOpen]="infoOpen()"
          [initialBreakpoint]="0.75"
          [breakpoints]="[0, 0.75, 1]"
          (didDismiss)="infoOpen.set(false)"
        >
          <ng-template>
            <ion-header>
              <ion-toolbar>
                <ion-title>Rules &amp; info</ion-title>
                <ion-buttons slot="end">
                  <ion-button (click)="infoOpen.set(false)">Close</ion-button>
                </ion-buttons>
              </ion-toolbar>
            </ion-header>
            <ion-content class="info-content">
              @if (demoExpiryLabel(); as expiry) {
                <p class="info-note">
                  This is a one-hour demo with 16 teams, a league and a full cup. It deletes at
                  {{ expiry }}.
                </p>
              }
              @if (governance(); as g) {
                <section class="governance fm-card">
                  <ion-icon name="ribbon-outline" aria-hidden="true" />
                  <div>
                    <strong>{{ g.body }}</strong>
                    @if (g.rulebook) {
                      <small>Rules: {{ g.rulebook }}</small>
                    }
                    @if (g.local) {
                      <small>Locally: {{ g.local }}</small>
                    }
                    @if (howItScores()) {
                      <p>{{ howItScores() }}</p>
                    }
                  </div>
                </section>
              } @else if (howItScores()) {
                <p class="how-points">{{ howItScores() }}</p>
              }
              @if (comp.rules.length) {
                <section class="rules fm-card">
                  <h3>
                    <ion-icon name="book-outline" aria-hidden="true" />
                    Rules of play
                    <span class="count">{{ comp.rules.length }}</span>
                  </h3>
                  <ol>
                    @for (rule of comp.rules; track rule.id) {
                      <li>
                        <strong>{{ rule.name }}</strong>
                        @if (rule.description) {
                          <p>{{ rule.description }}</p>
                        }
                      </li>
                    }
                  </ol>
                </section>
              }
              @if (comp.open_to_scouts || canManage()) {
                <button type="button" class="scouted" (click)="fromInfo('squad')">
                  <ion-icon name="ribbon-outline" aria-hidden="true" />
                  <span>
                    <strong>{{ canManage() ? 'League squad' : 'Open to scouts' }}</strong>
                    <small>
                      {{
                        canManage()
                          ? 'Amend the league squad: add, drop or move players by position.'
                          : 'See the league squad: its best players, picked by position.'
                      }}
                    </small>
                  </span>
                  <ion-icon name="chevron-forward-outline" aria-hidden="true" />
                </button>
              }
              @if (canManage()) {
                <button type="button" class="scouted" (click)="fromInfo('setup')">
                  <ion-icon name="options-outline" aria-hidden="true" />
                  <span>
                    <strong>Setup</strong>
                    <small>Change teams, scoring, fixtures or officials.</small>
                  </span>
                  <ion-icon name="chevron-forward-outline" aria-hidden="true" />
                </button>
              }
            </ion-content>
          </ng-template>
        </ion-modal>
        @switch (tab()) {
          @case ('feed') {
            <fm-competition-feed [competition]="comp" />
          }
          @case ('fixtures') {
            @if (showsFixtures()) {
              <fm-competition-fixtures [competition]="comp" />
            }
          }
          @case ('cup') {
            @if (showsCup()) {
              <fm-competition-cup [competition]="comp" (changed)="competition.set($event)" />
            }
          }
          @case ('standings') {
            @if (pointsLeague() && canOpenScore()) {
              <div class="add-points">
                <ion-button expand="block" (click)="openScore()">
                  {{ votingEnabled() && !canScore() ? 'Vote for points' : 'Add points' }}
                </ion-button>
              </div>
            }
            @if (growthBoard()) {
              <fm-kids-growth-board [competitionId]="comp.id" />
            } @else {
              <fm-competition-standings [competition]="comp" />
            }
          }
          @case ('fantasy') {
            <fm-competition-fantasy [competition]="comp" />
          }
        }
      }
    </ion-content>
    @for (opening of adOpenings(); track opening) {
      <fm-ad-break [creative]="adCreative()" (finished)="finishAdBreak()" />
    }
  `,
  styles: [
    `
      .live-strip {
        background: var(--ion-toolbar-background, var(--ion-background-color));
      }

      .title-cluster {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        max-width: min(52vw, 240px);
        padding-inline-end: 6px;
      }

      .title-cluster .comp-logo {
        flex: 0 0 auto;
        width: 28px;
        height: 28px;
        border-radius: 8px;
        object-fit: cover;
        background: var(--ion-color-step-100, #eceff3);
      }

      .title-cluster .name {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 1.05rem;
        font-weight: 600;
      }

      @media (max-width: 479px) {
        .title-cluster {
          max-width: min(44vw, 168px);
        }

        .title-cluster .fm-live {
          font-size: 0;
          letter-spacing: 0;
          gap: 0;
        }
      }

      .centered {
        display: grid;
        place-items: center;
        padding: 64px 0;
      }

      .sponsor-row {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin: 0;
        padding: 0;
        list-style: none;
      }

      .sponsor-row a,
      .sponsor-row .mark {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-height: 34px;
        padding: 4px 10px 4px 4px;
        border-radius: 999px;
        background: rgb(15 23 42 / 55%);
        color: #fff;
        font-size: 0.82rem;
        font-weight: 700;
        text-decoration: none;
        backdrop-filter: blur(6px);
      }

      .sponsor-row img {
        width: 26px;
        height: 26px;
        border-radius: 50%;
        object-fit: cover;
        background: #fff;
      }

      .add-points {
        margin: 12px 16px 0;
      }

      .how-points {
        margin: 16px 32px 0;
        color: var(--ion-color-medium);
        font-size: 0.95rem;
        line-height: 1.45;
      }

      .governance {
        display: flex;
        gap: 12px;
        margin: 12px 16px 0;
        padding: 14px 16px;

        > ion-icon {
          flex: 0 0 auto;
          font-size: 1.4rem;
          color: var(--ion-color-primary);
        }

        div {
          display: grid;
          gap: 2px;
        }

        small {
          color: var(--ion-color-medium);
        }

        p {
          margin: 6px 0 0;
          color: var(--ion-color-medium);
          font-size: 0.9rem;
          line-height: 1.45;
        }
      }

      .scouted {
        display: flex;
        align-items: center;
        gap: 12px;
        width: calc(100% - 32px);
        margin: 12px 16px 0;
        padding: 12px 14px;
        border: 0;
        border-radius: 16px;
        background: color-mix(in srgb, var(--ion-color-primary) 10%, transparent);
        color: var(--ion-text-color);
        font: inherit;
        text-align: left;
        cursor: pointer;

        > ion-icon:first-child {
          font-size: 1.4rem;
          color: var(--ion-color-primary);
        }

        span {
          flex: 1 1 auto;
          display: grid;
        }

        small {
          color: var(--ion-color-medium);
        }
      }

      .rules {
        margin: 12px 16px 0;
        padding: 14px 16px;
      }

      .rules h3 {
        display: flex;
        align-items: center;
        gap: 10px;
        margin: 0 0 10px;
        font-size: 1rem;
        font-weight: 650;
      }

      .rules .count {
        padding: 1px 8px;
        border-radius: 999px;
        font-size: 0.72rem;
        background: var(--ion-color-step-100, #e9ecf1);
      }

      .rules ol {
        margin: 0;
        padding-left: 20px;
      }

      .rules li + li {
        margin-top: 10px;
      }

      .rules li p {
        margin: 2px 0 0;
        color: var(--ion-color-medium);
        font-size: 0.86rem;
        line-height: 1.45;
      }

      .info-bar {
        display: flex;
        align-items: center;
        gap: 12px;
        width: calc(100% - 32px);
        margin: 10px 16px 0;
        padding: 10px 14px;
        border: 1px solid var(--ion-color-step-150, #e3e6eb);
        border-radius: 14px;
        background: var(--ion-card-background, #fff);
        color: var(--ion-text-color);
        font: inherit;
        text-align: left;
        cursor: pointer;

        > ion-icon:first-child {
          font-size: 1.25rem;
          color: var(--ion-color-primary);
        }

        span {
          flex: 1 1 auto;
          min-width: 0;
          display: grid;
        }

        small {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          color: var(--ion-color-medium);
        }

        > ion-icon:last-child {
          color: var(--ion-color-medium);
        }
      }

      .info-content {
        --padding-bottom: 24px;
      }

      .info-content .info-note {
        margin: 16px 16px 0;
        color: var(--ion-color-medium);
        font-size: 0.92rem;
      }

      .info-content .scouted:last-child {
        margin-bottom: 24px;
      }

      .demo-bar {
        padding: 8px 8px 8px 12px;
      }

      .demo-bar p {
        font-size: 0.9rem;
      }

      .next-season {
        display: flex;
        gap: 12px;
        margin: 12px 16px 0;
        padding: 14px 16px;

        > ion-icon {
          flex: 0 0 auto;
          font-size: 1.4rem;
          color: var(--ion-color-primary);
        }

        div {
          min-width: 0;
        }

        p {
          margin: 4px 0 10px;
          color: var(--ion-color-medium);
          font-size: 0.9rem;
          line-height: 1.45;
        }

        .actions {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }
      }

      .pick-banner {
        margin: 12px 16px 0;
        padding: 12px;
        border-radius: 12px;
        background: var(--ion-color-light);
        color: var(--ion-color-light-contrast);
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
      }

      .pick-banner p {
        margin: 0;
        flex: 1 1 180px;
      }
    `],
})
export class CompetitionDetailPage implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  readonly releases = inject(ReleasesService);
  private readonly guide = inject(DemoGuideService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);
  private readonly destroyRef = inject(DestroyRef);
  readonly realtime = inject(RealtimeService);

  private competitionId = '';
  private focusTimer = 0;

  private readonly standings = viewChild(CompetitionStandingsComponent);
  private readonly growth = viewChild(KidsGrowthBoardComponent);
  private readonly adGate = new AdBreakGate();

  /** Fair Measure house creative for this opening; refreshed when a new break starts. */
  readonly adCreative = signal(HOUSE_COMPETITION_AD);
  /** One entry while the pre-roll for this opening is on screen. The id changes on each open. */
  readonly adOpenings = signal<readonly number[]>([]);
  readonly competition = signal<CompetitionDetail | null>(null);
  readonly myPicks = signal<TeamPick[]>([]);
  readonly infoOpen = signal(false);
  readonly loading = signal(true);
  readonly responding = signal(false);
  readonly error = signal<string | null>(null);
  readonly tab = signal<Tab>('feed');
  readonly scheduling = signal(false);

  readonly hasLiveMatch = computed(() => (this.competition()?.live_count ?? 0) > 0);

  constructor() {
    // The Kids toolbar button draws before the growth board does, so its icon is needed up front.
    registerKidsIcons();
  }

  ngOnInit(): void {
    this.adGate.start();
    this.competitionId = this.route.snapshot.paramMap.get('id') ?? '';
    const requestedTab = this.route.snapshot.queryParamMap.get('tab');
    if (
      requestedTab === 'feed' ||
      requestedTab === 'fixtures' ||
      requestedTab === 'cup' ||
      requestedTab === 'standings' ||
      requestedTab === 'fantasy'
    ) {
      this.tab.set(requestedTab);
    }

    this.load();
    this.realtime.subscribe(competitionRoom(this.competitionId));

    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const tab = params.get('tab');
      if (tab === 'feed' || tab === 'fixtures' || tab === 'cup' || tab === 'standings' || tab === 'fantasy') {
        this.tab.set(tab);
      }
    });

    this.realtime
      .on<{ competition_id: string }>('competition.updated')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((payload) => {
        if (payload.competition_id === this.competitionId) {
          this.load(false);
        }
      });
  }

  ionViewWillEnter(): void {
    this.adGate.enter();
    // Only decide from cache when it still matches this route. A stale private
    // payload must not lock the opening before load() returns the public board.
    if (this.competition()?.id === this.competitionId) {
      this.publishAd();
    } else {
      this.syncAdOpenings();
    }
    this.standings()?.load(false);
    this.growth()?.load(false);
    if (this.competitionId) this.load(false);
  }

  ionViewWillLeave(): void {
    this.adGate.leave();
    this.syncAdOpenings();
  }

  ngOnDestroy(): void {
    window.clearTimeout(this.focusTimer);
    if (this.competitionId) {
      this.realtime.unsubscribe(competitionRoom(this.competitionId));
    }
  }

  load(showSpinner = true): void {
    if (showSpinner) this.loading.set(true);
    this.error.set(null);

    forkJoin({
      competition: this.api.getCompetition(this.competitionId),
      picks: this.auth.isAuthenticated()
        ? this.api.myTeamPicks(this.competitionId)
        : of([] as TeamPick[]),
    }).subscribe({
      next: ({ competition, picks }) => {
        this.competition.set(competition);
        this.publishAd();
        this.maybeOfferGuide();
        this.myPicks.set(picks);
        if (isPointsTable(competition) && this.tab() === 'fixtures') {
          this.selectTab('standings');
        }
        if (!this.showsFantasyTab() && this.tab() === 'fantasy') {
          this.selectTab('feed');
        }
        if (!this.showsCup() && this.tab() === 'cup') {
          this.selectTab('feed');
        }
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(extractErrorMessage(err));
        this.loading.set(false);
      },
    });
  }

  acceptPick(pick: TeamPick): void {
    this.respond(pick, 'accept');
  }

  declinePick(pick: TeamPick): void {
    this.respond(pick, 'decline');
  }

  private respond(pick: TeamPick, action: 'accept' | 'decline'): void {
    if (this.responding()) return;
    this.responding.set(true);
    const request =
      action === 'accept'
        ? this.api.acceptTeamPick(this.competitionId, pick.id)
        : this.api.declineTeamPick(this.competitionId, pick.id);
    request.subscribe({
      next: () => {
        this.responding.set(false);
        this.load(false);
      },
      error: async (err: unknown) => {
        this.responding.set(false);
        const toast = await this.toasts.create({
          message: extractErrorMessage(err, 'Could not update that pick.'),
          color: 'danger',
          duration: 2500,
        });
        await toast.present();
      },
    });
  }

  pointsLeague(): boolean {
    const competition = this.competition();
    return competition ? isPointsTable(competition) : false;
  }

  /** Governing body and rulebook, for presets that follow one. */
  governance(): { body: string; rulebook: string; local: string } | null {
    const settings = this.competition()?.settings_json ?? {};
    const body = String(settings['governing_body'] ?? '').trim();
    if (!body) return null;
    return {
      body,
      rulebook: String(settings['rulebook'] ?? '').trim(),
      local: String(settings['local_body'] ?? '').trim(),
    };
  }

  howItScores(): string {
    const value = this.competition()?.settings_json?.['description'];
    return typeof value === 'string' ? value : '';
  }

  startTour(competition: CompetitionDetail): void {
    const ctx = this.guide.contextFor(competition);
    if (ctx) this.guide.start(ctx);
  }

  demoExpiryLabel(): string {
    const settings = this.competition()?.settings_json?.['demo_league'];
    const raw =
      settings && typeof settings === 'object'
        ? (settings as { active?: boolean; expires_at?: string }).expires_at
        : undefined;
    if (!raw || !(settings as { active?: boolean }).active) return '';
    const when = new Date(raw);
    return Number.isNaN(when.getTime()) ? '' : when.toLocaleString();
  }

  showsFixtures(): boolean {
    const structure = this.competition()?.settings_json?.['match_structure'];
    if (Array.isArray(structure) && structure.length > 0) return true;
    return !this.pointsLeague();
  }

  showsCup(): boolean {
    const competition = this.competition();
    // A knockout between siblings is the comparison a family board leaves out.
    if (competition && kidsHidesRanking(competition)) return false;
    const format = competition?.format;
    return format === 'league' || format === 'league_knockout' || format === 'group_knockout';
  }

  showsFantasyTab(): boolean {
    const competition = this.competition();
    return competition ? showsFantasy(competition) && this.releases.isOpen('fantasy') : false;
  }

  selectTab(value: string | undefined): void {
    if (value === 'fixtures' && !this.showsFixtures()) return;
    if (value === 'cup' && !this.showsCup()) return;
    if (value === 'fantasy' && !this.showsFantasyTab()) return;
    if (
      value !== 'feed' &&
      value !== 'fixtures' &&
      value !== 'cup' &&
      value !== 'standings' &&
      value !== 'fantasy'
    ) {
      return;
    }
    if (value === this.tab()) return;
    this.tab.set(value);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab: value },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  canScore(): boolean {
    const role = this.competition()?.my_role;
    return role === 'owner' || role === 'admin' || role === 'scorer';
  }

  votingEnabled(): boolean {
    const competition = this.competition();
    return competition ? pointsByVoting(competition) : false;
  }

  canOpenScore(): boolean {
    if (this.canScore()) return true;
    return this.pointsLeague() && this.votingEnabled() && Boolean(this.competition()?.my_role);
  }

  canManage(): boolean {
    const role = this.competition()?.my_role;
    return role === 'owner' || role === 'admin';
  }

  canScheduleNext(): boolean {
    const competition = this.competition();
    return !!competition?.season_finished && this.canManage() && this.showsFixtures();
  }

  async scheduleNext(kind: 'season' | 'knockout'): Promise<void> {
    const competition = this.competition();
    if (!competition || this.scheduling()) return;

    const start = new Date();
    start.setDate(start.getDate() + 7);
    const startsOn = start.toISOString().slice(0, 10);
    const sides = competition.participants.length;
    const inputs: Array<{
      name: string;
      type: 'date' | 'time' | 'number';
      value?: string | number;
      placeholder?: string;
      min?: number;
      max?: number;
    }> = [
      { name: 'starts_on', type: 'date', value: startsOn },
      { name: 'kickoff', type: 'time', value: '15:00' }];
    if (kind === 'knockout' && sides > 2) {
      const suggested = sides >= 8 ? 8 : sides >= 4 ? 4 : sides;
      inputs.push({
        name: 'advance',
        type: 'number',
        value: suggested,
        placeholder: 'Sides that advance',
        min: 2,
        max: sides,
      });
    }

    const alert = await this.alerts.create({
      header: kind === 'knockout' ? 'Schedule a knockout' : 'Schedule a new season',
      message:
        kind === 'knockout'
          ? 'The table order is the seed. Leave the number blank to include every side.'
          : 'Everyone plays everyone again. Completed matches stay in the record.',
      inputs,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Schedule', role: 'confirm' }],
    });
    await alert.present();
    const { role, data } = await alert.onDidDismiss();
    if (role !== 'confirm') return;

    const values = (data?.values ?? {}) as { starts_on?: string; kickoff?: string; advance?: string };
    const starts = values.starts_on || startsOn;
    const rawKickoff = values.kickoff || '15:00';
    const kickoff = rawKickoff.length === 5 ? `${rawKickoff}:00` : rawKickoff;
    const advance = Number(values.advance);
    this.scheduling.set(true);
    this.api
      .scheduleNextSeason(this.competitionId, {
        kind,
        starts_on: starts,
        kickoff,
        weekdays: competition.match_weekdays,
        ...(kind === 'knockout' && advance >= 2 ? { advance } : {}),
      })
      .subscribe({
        next: (result) => {
          this.scheduling.set(false);
          this.competition.set(result.competition);
          this.selectTab('fixtures');
          void this.toast(
            kind === 'knockout'
              ? `${result.stage.name} is scheduled.`
              : `${result.stage.name} is scheduled.`,
            'success',
          );
        },
        error: (err: unknown) => {
          this.scheduling.set(false);
          void this.toast(
            extractErrorMessage(err, 'Could not schedule the next season.'),
            'danger',
          );
        },
      });
  }

  isOwner(): boolean {
    return this.competition()?.my_role === 'owner';
  }

  openScore(): void {
    void this.router.navigate(['/tabs/competitions', this.competitionId, 'score']);
  }

  openSetup(): void {
    void this.router.navigate(['/tabs/competitions', this.competitionId, 'setup']);
  }

  backdrop(comp: CompetitionDetail): string {
    if (comp.banner_url) return comp.banner_url;
    return isKidsBoard(comp)
      ? 'assets/landing/family-poster.jpg'
      : 'assets/landing/hero.jpg';
  }

  shownSponsors(comp: CompetitionDetail) {
    return (comp.sponsors ?? []).filter((sponsor) => sponsor.visible);
  }

  isKidsBoard(): boolean {
    const competition = this.competition();
    return competition ? isKidsBoard(competition) : false;
  }

  /**
   * A family board swaps the table for each child's own diagrams, so siblings are not
   * ranked. Only people the family API serves (signed-in members) get the diagrams.
   */
  growthBoard(): boolean {
    const competition = this.competition();
    return Boolean(
      competition &&
        kidsHidesRanking(competition) &&
        this.releases.isOpen('kids') &&
        this.auth.isAuthenticated(),
    );
  }

  openKids(): void {
    void this.router.navigate(['/tabs/competitions', this.competitionId, 'kids']);
  }

  isCleanup(): boolean {
    const competition = this.competition();
    return competition ? isCleanupChallenge(competition) : false;
  }

  openCleanup(): void {
    void this.router.navigate(['/tabs/competitions', this.competitionId, 'cleanup']);
  }

  openSquad(): void {
    void this.router.navigate(['/tabs/competitions', this.competitionId, 'squad']);
  }

  /** Rules, scoring and links live in a sheet so the fixtures or table come first. */
  hasInfo(competition: CompetitionDetail): boolean {
    return Boolean(
      this.governance() ||
        this.howItScores() ||
        competition.rules.length ||
        competition.open_to_scouts ||
        this.canManage(),
    );
  }

  infoSummary(competition: CompetitionDetail): string {
    const parts: string[] = [];
    const body = this.governance()?.body;
    if (body) parts.push(body);
    if (this.howItScores()) parts.push('how points are scored');
    if (competition.rules.length) {
      parts.push(`${competition.rules.length} rule${competition.rules.length === 1 ? '' : 's'}`);
    }
    if (competition.open_to_scouts || this.canManage()) parts.push('league squad');
    return parts.join(' · ');
  }

  fromInfo(target: 'squad' | 'setup'): void {
    this.infoOpen.set(false);
    if (target === 'squad') this.openSquad();
    else this.openSetup();
  }

  async confirmDelete(): Promise<void> {
    const name = this.competition()?.name ?? 'this competition';
    const alert = await this.alerts.create({
      header: `Delete ${name}?`,
      message: 'Scoring, fixtures, and the feed are removed. This cannot be undone.',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Delete', role: 'destructive' }],
    });
    await alert.present();

    const { role } = await alert.onDidDismiss();
    if (role !== 'destructive') {
      return;
    }

    this.api.deleteCompetition(this.competitionId).subscribe({
      next: () => {
        void this.toast('Competition deleted.', 'success');
        void this.router.navigate(['/tabs/competitions'], { replaceUrl: true });
      },
      error: (err: unknown) => {
        this.error.set(extractErrorMessage(err, 'Could not delete that competition.'));
        void this.toast(
          extractErrorMessage(err, 'Could not delete that competition.'),
          'danger',
        );
      },
    });
  }

  finishAdBreak(): void {
    this.adGate.complete();
    this.syncAdOpenings();
    this.maybeOfferGuide();
    window.clearTimeout(this.focusTimer);
    this.focusTimer = window.setTimeout(() => this.focusAfterAd(), 0);
  }

  /** Public competitions play the pre-roll. A refresh of the same opening does not restart it. */
  private publishAd(): void {
    const competition = this.competition();
    if (!competition) {
      this.syncAdOpenings();
      return;
    }
    const wasShowing = this.adGate.show;
    this.adGate.consider(!competition.is_private);
    if (this.adGate.show && !wasShowing) {
      this.adCreative.set(
        isKidsBoard(competition)
          ? kidsCompetitionAdCreative(competition.kids_ad_bands ?? [])
          : competitionAdCreative(),
      );
    }
    this.syncAdOpenings();
  }

  private syncAdOpenings(): void {
    this.adOpenings.set(this.adGate.show ? [this.adGate.opening] : []);
  }

  /** The demo tour waits until the pre-roll has finished, so it does not talk over the ad. */
  private maybeOfferGuide(): void {
    if (this.adOpenings().length > 0) return;
    const competition = this.competition();
    if (competition) this.guide.offerFor(competition);
  }

  private focusAfterAd(): void {
    if (this.adOpenings().length > 0) return;
    (document.querySelector('fm-competition-detail ion-back-button') as HTMLElement | null)?.focus();
  }

  goLogin(): void {
    void this.router.navigate(['/login'], {
      queryParams: { next: `/tabs/competitions/${this.competitionId}` },
    });
  }

  private async toast(message: string, color: string): Promise<void> {
    const toast = await this.toasts.create({ message, color, duration: 2600 });
    await toast.present();
  }
}
