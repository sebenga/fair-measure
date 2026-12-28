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
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { ActionSheetController, AlertController, IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonLabel, IonModal, IonSpinner, IonTitle, IonToolbar, ToastController, IonBackButton } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { ellipsisHorizontal, shareSocialOutline } from 'ionicons/icons';

import { forkJoin, of } from 'rxjs';

import {
  AdBreakGate,
  HOUSE_COMPETITION_AD,
  competitionAdCreative,
  kidsCompetitionAdCreative,
} from '../../core/ad-break';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import {
  competitionTabCommands,
  competitionTabFromSection,
  type CompetitionTab,
} from '../../core/competition-id.guard';
import { ReleasesService } from '../../core/releases.service';
import { DemoGuideService } from '../../core/demo-guide.service';
import { extractErrorMessage } from '../../core/error-message';
import type { CompetitionDetail, TeamPick } from '../../core/models';
import {
  isKidsBoard,
  isKpiBoard,
  isPointsTable,
  kidsHidesRanking,
  pointsByVoting,
  showsCup as competitionShowsCup,
  showsFantasy,
} from '../../core/models';
import { registerKidsIcons } from '../../core/kids-ui';
import { RealtimeService, competitionRoom } from '../../core/realtime.service';
import { TableShareService } from '../../core/table-share.service';
import { InviteSheetComponent } from './invite-sheet.component';
import { CompetitionCupComponent } from './tabs/competition-cup.component';
import { CompetitionFantasyComponent } from './tabs/competition-fantasy.component';
import { CompetitionFeedComponent } from './tabs/competition-feed.component';
import { CompetitionFixturesComponent } from './tabs/competition-fixtures.component';
import { CompetitionApprovalsComponent } from './tabs/competition-approvals.component';
import { CompetitionPartnersComponent } from './tabs/competition-partners.component';
import { CompetitionStandingsComponent } from './tabs/competition-standings.component';
import {
  CompetitionNavComponent,
  type CompetitionNavTab,
} from './competition-nav.component';
import { AdBreakComponent } from '../../shared/ad-break.component';
import { CommercialNoteComponent } from '../../shared/commercial-note.component';
import { LiveStripComponent } from '../../shared/live-strip.component';
import { PageHeroComponent } from '../../shared/page-hero.component';
import { MatchCentreComponent } from './match-centre.component';
import { KidsGrowthBoardComponent } from '../kids/kids-growth-board.component';
import { BackHrefPipe } from '../../shared/back-href.pipe';
import { CompetitionContestComponent } from './contest/contest-tab.component';
import { showsContest as competitionShowsContest } from '../../core/contest';

type Tab = CompetitionTab;

const FOLLOW_KEY = 'fm.follow';

function tabFromSection(section: string | null): Tab | null {
  return competitionTabFromSection(section);
}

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
    IonLabel,
  IonSpinner,
  IonModal,
  IonTitle,
  InviteSheetComponent,
    CompetitionNavComponent,
    CompetitionFeedComponent,
    CompetitionFixturesComponent,
    CompetitionCupComponent,
    CompetitionStandingsComponent,
    CompetitionContestComponent,
    CompetitionFantasyComponent,
    CompetitionPartnersComponent,
    CompetitionApprovalsComponent,
    AdBreakComponent,
    CommercialNoteComponent,
    LiveStripComponent,
    MatchCentreComponent,
    PageHeroComponent,
    KidsGrowthBoardComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-header class="ion-no-border comp-sticky-header" [attr.inert]="adOpenings().length ? '' : null">
      <ion-toolbar>
        <div class="comp-bar">
          <ion-back-button [defaultHref]="(auth.isAuthenticated() ? '/tabs/competitions' : '/') | backHref" />
          <h1 class="comp-title">{{ competition()?.name ?? 'Competition' }}</h1>
          @if (competition()) {
            <ion-button class="more" fill="clear" (click)="openHeaderMenu()" aria-label="More">
              <ion-icon slot="icon-only" name="ellipsis-horizontal" aria-hidden="true" />
            </ion-button>
          }
        </div>
      </ion-toolbar>
      <fm-competition-nav
        [competition]="competition()"
        [active]="tab()"
        [canManage]="canManage()"
        (selected)="selectTab($event)"
      />
      @if (competition(); as comp) {
        @if (!pointsLeague()) {
          <fm-live-strip class="live-strip" [competition]="comp" />
        }
      }
    </ion-header>

    <ion-content [attr.inert]="adOpenings().length ? '' : null">
      @if (loading()) {
        <div class="centered"><ion-spinner name="crescent" /></div>
      } @else if (error()) {
        <div class="fm-empty">
          <ion-icon name="alert-circle-outline" aria-hidden="true" />
          @if (demoEnded()) {
            <h3>Sign up to keep this competition</h3>
            <p>
              That one-hour demo has ended and was removed. Create a free account to run your own
              league that stays.
            </p>
            <ion-button (click)="goRegister()">Sign up free</ion-button>
            <ion-button fill="clear" (click)="goHome()">Back home</ion-button>
          } @else {
            <h3>Could not load this competition</h3>
            <p>{{ error() }}</p>
            @if (!auth.isAuthenticated()) {
              <ion-button (click)="goLogin()">Sign in</ion-button>
            }
            <ion-button fill="clear" (click)="load()">Try again</ion-button>
          }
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
            <ion-button size="small" (click)="keepCompetition()" [disabled]="keepBusy()">
              {{
                auth.isGuestAccount()
                  ? 'Sign up to keep this competition'
                  : 'Keep this competition'
              }}
            </ion-button>
            <ion-button size="small" fill="outline" (click)="startTour(comp)">
              <ion-icon slot="start" name="school-outline" aria-hidden="true" />
              Guided tour
            </ion-button>
          </div>
        }
        @if (showFollow()) {
          <div class="pick-banner">
            <p>Public league. Follow it to get updates in Discover and on this feed.</p>
            <ion-button size="small" (click)="follow()" [disabled]="followingBusy()">
              Follow for updates
            </ion-button>
          </div>
        }
        @if (showUnfollow()) {
          <div class="pick-banner">
            <p>You follow this league for updates.</p>
            <ion-button size="small" fill="outline" (click)="unfollow()" [disabled]="followingBusy()">
              Unfollow
            </ion-button>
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
            <div class="share-table">
              <ion-button expand="block" (click)="shareTable()" [disabled]="tableShare.busy()">
                <ion-icon slot="start" name="share-social-outline" aria-hidden="true" />
                Share table
              </ion-button>
            </div>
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
          @case ('partners') {
            @if (showsPartners()) {
              <fm-competition-partners [competition]="comp" />
            }
          }
          @case ('approvals') {
            @if (showsApprovals()) {
              <fm-competition-approvals [competition]="comp" />
            }
          }
          @case ('contest') {
            @if (showsContest()) {
              <fm-competition-contest [competition]="comp" [canManage]="canManage()" />
            }
          }
        }
      }
    </ion-content>

    @if (competition(); as invited) {
      <fm-invite-sheet
        [open]="inviteOpen()"
        [competitionId]="invited.id"
        [competitionName]="invited.name"
        (closed)="inviteOpen.set(false)"
      />
    }
    @for (opening of adOpenings(); track opening) {
      <fm-ad-break [creative]="adCreative()" (finished)="finishAdBreak()" />
    }
  `,
  styles: [
    `
      .comp-sticky-header {
        position: sticky;
        top: 0;
        z-index: 30;
      }

      .live-strip {
        background: var(--ion-toolbar-background, var(--ion-background-color));
      }

      .share-table {
        margin: 12px 16px 0;

        ion-button {
          margin: 0;
          --border-radius: 12px;
        }
      }

      .comp-bar {
        display: flex;
        align-items: center;
        gap: 2px;
        width: 100%;
        padding: 2px 4px 2px 0;
      }

      .comp-title {
        flex: 1 1 auto;
        min-width: 0;
        margin: 0;
        padding: 6px 4px;
        font-size: 1.05rem;
        font-weight: 650;
        line-height: 1.25;
        white-space: normal;
        overflow: visible;
        text-overflow: unset;
      }

      .comp-bar .more {
        flex: 0 0 auto;
        margin: 0;
        --padding-start: 8px;
        --padding-end: 8px;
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
  private readonly sheets = inject(ActionSheetController);
  private readonly toasts = inject(ToastController);
  private readonly destroyRef = inject(DestroyRef);
  readonly realtime = inject(RealtimeService);

  private competitionId = '';
  private focusTimer = 0;
  private demoExpiryTimer = 0;
  private demoEndPrompted = false;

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
  readonly inviteOpen = signal(false);
  readonly loading = signal(true);
  readonly followingBusy = signal(false);
  readonly responding = signal(false);
  readonly keepBusy = signal(false);
  readonly demoEnded = signal(false);
  readonly error = signal<string | null>(null);
  readonly tab = signal<Tab>('feed');
  readonly scheduling = signal(false);
  readonly tableShare = inject(TableShareService);

  readonly hasLiveMatch = computed(() => (this.competition()?.live_count ?? 0) > 0);
  readonly showFollow = computed(() => {
    const competition = this.competition();
    return !!competition && !competition.is_private && !competition.my_role;
  });
  readonly showUnfollow = computed(() => this.competition()?.my_role === 'viewer');

  constructor() {
    // The Kids toolbar button draws before the growth board does, so its icon is needed up front.
    registerKidsIcons();
    addIcons({ ellipsisHorizontal, shareSocialOutline });
  }

  ngOnInit(): void {
    this.adGate.start();

    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const sectionTab = tabFromSection(params.get('section'));
      if (sectionTab) {
        this.tab.set(sectionTab);
      } else if (!params.get('section')) {
        const queryTab = tabFromSection(this.route.snapshot.queryParamMap.get('tab'));
        if (queryTab) this.tab.set(queryTab);
      }
      const id = params.get('id') ?? '';
      if (id === this.competitionId) return;
      if (this.competitionId) this.realtime.unsubscribe(competitionRoom(this.competitionId));
      this.competitionId = id;
      if (!id) return;
      this.realtime.subscribe(competitionRoom(id));
      this.load();
    });

    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      if (this.route.snapshot.paramMap.get('section')) return;
      const tab = tabFromSection(params.get('tab'));
      if (tab) this.tab.set(tab);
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
    window.clearTimeout(this.demoExpiryTimer);
    if (this.competitionId) {
      this.realtime.unsubscribe(competitionRoom(this.competitionId));
    }
  }

  load(showSpinner = true): void {
    if (showSpinner) this.loading.set(true);
    this.error.set(null);
    this.demoEnded.set(false);

    forkJoin({
      competition: this.api.getCompetition(this.competitionId),
      picks: this.auth.isAuthenticated()
        ? this.api.myTeamPicks(this.competitionId)
        : of([] as TeamPick[]),
    }).subscribe({
      next: ({ competition, picks }) => {
        const demo = competition.settings_json?.['demo_league'] as { active?: boolean } | undefined;
        if (
          isKidsBoard(competition) &&
          !demo?.active &&
          competition.my_role &&
          this.auth.isAuthenticated() &&
          this.releases.isOpen('kids')
        ) {
          void this.router.navigate(['/tabs/family', competition.id], { replaceUrl: true });
          return;
        }
        this.competition.set(competition);
        this.publishAd();
        this.maybeOfferGuide();
        this.scheduleDemoEndPrompt(competition);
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
        this.consumeFollow(competition);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        const missing =
          err instanceof HttpErrorResponse && (err.status === 404 || err.status === 410);
        this.demoEnded.set(missing);
        this.error.set(
          missing
            ? 'Sign up to keep this competition'
            : extractErrorMessage(err),
        );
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

  /** Keep the filled demo and, for guests, collect a real login. */
  async keepCompetition(): Promise<void> {
    if (this.keepBusy() || !this.competitionId) return;
    this.keepBusy.set(true);
    this.api.keepDemo(this.competitionId).subscribe({
      next: async (payload) => {
        this.competition.set(payload.competition);
        window.clearTimeout(this.demoExpiryTimer);
        this.keepBusy.set(false);
        if (this.auth.isGuestAccount()) {
          await this.promptGuestSignup();
          return;
        }
        void this.toast('This competition will stay on your account.', 'success');
      },
      error: async (err: unknown) => {
        this.keepBusy.set(false);
        const missing =
          err instanceof HttpErrorResponse && (err.status === 404 || err.status === 410);
        if (missing) {
          this.demoEnded.set(true);
          this.competition.set(null);
          this.error.set('Sign up to keep this competition');
          await this.promptDemoEndedSignup();
          return;
        }
        void this.toast(extractErrorMessage(err, 'Could not keep this demo.'), 'danger');
      },
    });
  }

  goRegister(): void {
    if (this.auth.isGuestAccount()) {
      this.auth.logout(false);
    }
    void this.router.navigate(['/register'], {
      queryParams: { next: '/tabs/competitions' },
      replaceUrl: true,
    });
  }

  goHome(): void {
    void this.router.navigateByUrl('/');
  }

  private scheduleDemoEndPrompt(competition: CompetitionDetail): void {
    window.clearTimeout(this.demoExpiryTimer);
    const settings = competition.settings_json?.['demo_league'];
    if (!settings || typeof settings !== 'object') return;
    const info = settings as { active?: boolean; expires_at?: string };
    if (!info.active || !info.expires_at) return;
    const when = new Date(info.expires_at).getTime();
    if (Number.isNaN(when)) return;
    const wait = Math.max(0, when - Date.now());
    this.demoExpiryTimer = window.setTimeout(() => {
      void this.promptDemoEndedSignup();
    }, wait);
  }

  private async promptDemoEndedSignup(): Promise<void> {
    if (this.demoEndPrompted) return;
    this.demoEndPrompted = true;
    const alert = await this.alerts.create({
      header: 'Demo finished',
      message: 'Sign up to keep this competition.',
      buttons: [
        { text: 'Not now', role: 'cancel' },
        {
          text: 'Sign up free',
          handler: () => {
            if (this.competition()?.is_demo || this.demoExpiryLabel()) {
              void this.keepCompetition();
              return;
            }
            this.goRegister();
          },
        },
      ],
    });
    await alert.present();
  }

  private async promptGuestSignup(): Promise<void> {
    const alert = await this.alerts.create({
      header: 'Sign up to keep this competition',
      message: 'Add an email and password so this league stays on your account.',
      inputs: [
        { name: 'email', type: 'email', placeholder: 'Email' },
        { name: 'password', type: 'password', placeholder: 'Password (8+ characters)' },
      ],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Sign up',
          handler: (value) => {
            const email = String(value?.email || '').trim();
            const password = String(value?.password || '');
            if (!email || password.length < 8) {
              void this.toast('Enter an email and a password of at least 8 characters.', 'danger');
              return false;
            }
            this.auth.claimAccount(email, password).subscribe({
              next: () => {
                void this.toast('Account saved. This competition is yours to keep.', 'success');
              },
              error: (err: unknown) => {
                void this.toast(extractErrorMessage(err, 'Could not create that login.'), 'danger');
              },
            });
            return true;
          },
        },
      ],
    });
    await alert.present();
  }

  showsFixtures(): boolean {
    const structure = this.competition()?.settings_json?.['match_structure'];
    if (Array.isArray(structure) && structure.length > 0) return true;
    return !this.pointsLeague();
  }

  showsCup(): boolean {
    return competitionShowsCup(this.competition());
  }

  showsFantasyTab(): boolean {
    const competition = this.competition();
    return competition ? showsFantasy(competition) && this.releases.isOpen('fantasy') : false;
  }

  showsPartners(): boolean {
    // Every competition has an inbox; guests are asked to sign in inside the tab.
    return !!this.competition();
  }

  showsApprovals(): boolean {
    const competition = this.competition();
    if (!competition || !this.canManage()) return false;
    return (
      isKpiBoard(competition) && Boolean(competition.settings_json?.['require_manager_approval'])
    );
  }

  showsContest(): boolean {
    return competitionShowsContest(this.competition());
  }

  selectTab(value: string | CompetitionNavTab | undefined): void {
    if (value === 'setup') {
      if (!this.canManage()) return;
      this.openSetup();
      return;
    }
    if (value === 'fixtures' && !this.showsFixtures()) return;
    if (value === 'cup' && !this.showsCup()) return;
    if (value === 'fantasy' && !this.showsFantasyTab()) return;
    if (value === 'partners' && !this.showsPartners()) return;
    if (value === 'approvals' && !this.showsApprovals()) return;
    if (value === 'contest' && !this.showsContest()) return;
    if (!tabFromSection(value ?? null) || !value) return;
    const tab = tabFromSection(value);
    if (!tab) return;
    if (tab === this.tab() && tabFromSection(this.route.snapshot.paramMap.get('section')) === tab) {
      return;
    }
    if (tab === this.tab() && !this.route.snapshot.paramMap.get('section') && tab === 'feed') return;
    this.tab.set(tab);
    void this.router.navigate(competitionTabCommands(this.competitionId, tab), { replaceUrl: true });
  }

  follow(): void {
    if (!this.auth.isAuthenticated()) {
      this.rememberFollow();
      this.goLogin();
      return;
    }
    this.startFollow();
  }

  unfollow(): void {
    if (this.followingBusy() || !this.competitionId) return;
    this.followingBusy.set(true);
    this.api.unfollowCompetition(this.competitionId).subscribe({
      next: () => {
        this.followingBusy.set(false);
        this.load(false);
        void this.toast('Unfollowed.', 'success');
      },
      error: (err: unknown) => {
        this.followingBusy.set(false);
        void this.toast(extractErrorMessage(err, 'Could not unfollow this league.'), 'danger');
      },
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
    // Always land on the setup checklist, even if a category was open before.
    void this.router.navigate(['/tabs/competitions', this.competitionId, 'setup'], {
      queryParams: { section: 'menu' },
    });
  }

  shareTable(): void {
    const competition = this.competition();
    if (!competition) return;
    void this.tableShare.share(competition);
  }

  async openHeaderMenu(): Promise<void> {
    const competition = this.competition();
    if (!competition) return;
    const buttons: { text: string; role?: string; handler?: () => void }[] = [
      { text: 'Share', handler: () => this.shareTable() },
    ];
    if (this.canOpenScore()) {
      buttons.push({ text: this.scoreLabel(), handler: () => this.openScore() });
    }
    if (this.showsPartners()) {
      buttons.push({ text: 'Competition inbox', handler: () => this.selectTab('partners') });
    }
    if (this.showsApprovals()) {
      buttons.push({ text: 'Approvals', handler: () => this.selectTab('approvals') });
    }
    if (this.showsContest()) {
      buttons.push({ text: 'Contest', handler: () => this.selectTab('contest') });
    }
    if (this.canManage() && this.isKpiCompetition()) {
      buttons.push({ text: 'KPI report', handler: () => void this.downloadKpiReport() });
    }
    if (this.canManage()) {
      buttons.push({ text: 'Invite', handler: () => this.inviteOpen.set(true) });
      buttons.push({ text: 'Setup', handler: () => this.openSetup() });
    }
    if (this.isKidsBoard() && this.releases.isOpen('kids')) {
      buttons.push({ text: 'Family', handler: () => this.openKids() });
    }
    if (this.canManage() && this.scoutingAvailable()) {
      buttons.push({
        text: competition.open_to_scouts ? 'Close to scouts' : 'Open to scouts',
        handler: () => this.toggleScouting(),
      });
    }
    if (this.isOwner()) {
      buttons.push({ text: 'Delete', role: 'destructive', handler: () => void this.confirmDelete() });
    }
    buttons.push({ text: 'Cancel', role: 'cancel' });
    const sheet = await this.sheets.create({ header: competition.name, buttons });
    await sheet.present();
  }

  private scoreLabel(): string {
    if (this.pointsLeague() && this.votingEnabled() && !this.canScore()) return 'Vote';
    if (this.pointsLeague()) return 'Add points';
    return 'Record scores';
  }

  private isKpiCompetition(): boolean {
    return isKpiBoard(this.competition());
  }

  private async downloadKpiReport(): Promise<void> {
    const competition = this.competition();
    if (!competition) return;
    this.api.downloadKpiReport(competition.id).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `${competition.name.replace(/[^\w.-]+/g, '-')}-kpi-report.csv`;
        anchor.click();
        URL.revokeObjectURL(url);
      },
      error: (err: unknown) => {
        void this.toast(extractErrorMessage(err, 'Could not download the KPI report.'), 'danger');
      },
    });
  }

  private scoutingAvailable(): boolean {
    const competition = this.competition();
    return Boolean(competition?.scouting_eligible && !this.isKidsBoard());
  }

  private toggleScouting(): void {
    const competition = this.competition();
    if (!competition || !this.canManage() || !this.scoutingAvailable()) return;
    const on = !competition.open_to_scouts;
    this.api.updateCompetition(this.competitionId, { open_to_scouts: on }).subscribe({
      next: (updated) => {
        this.competition.set({ ...competition, ...updated, open_to_scouts: on });
        void this.toast(on ? 'Open to scouts.' : 'Scouting is off.', 'success');
      },
      error: (err: unknown) => {
        void this.toast(extractErrorMessage(err, 'Could not change scouting.'), 'danger');
      },
    });
  }

  private async confirmDelete(): Promise<void> {
    const competition = this.competition();
    if (!competition || !this.isOwner()) return;
    const wipe = this.releases.purgeOnDelete();
    const alert = await this.alerts.create({
      header: wipe ? `Wipe ${competition.name}?` : `Delete ${competition.name}?`,
      message: wipe
        ? 'Permanent. Fixtures, scores, members and the feed are removed. This cannot be restored.'
        : 'It leaves My leagues. Scores, fixtures and the feed are kept, and you can restore it from My leagues.',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: wipe ? 'Wipe permanently' : 'Delete',
          role: 'destructive',
          handler: () => this.deleteCompetition(),
        },
      ],
    });
    await alert.present();
  }

  private deleteCompetition(): void {
    const competition = this.competition();
    if (!competition || !this.isOwner()) return;
    const wipe = this.releases.purgeOnDelete();
    this.api.deleteCompetition(this.competitionId).subscribe({
      next: () => {
        void this.toast(
          wipe
            ? `${competition.name} was wiped permanently.`
            : `${competition.name} is hidden. Restore it from My leagues.`,
          'success',
        );
        void this.router.navigate(['/tabs/competitions'], { replaceUrl: true });
      },
      error: (err: unknown) => {
        void this.toast(extractErrorMessage(err, 'Could not delete that competition.'), 'danger');
      },
    });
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
    void this.router.navigate(['/tabs/family', this.competitionId]);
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

  finishAdBreak(): void {
    this.adGate.complete();
    this.syncAdOpenings();
    this.maybeOfferGuide();
    window.clearTimeout(this.focusTimer);
    this.focusTimer = window.setTimeout(() => this.focusAfterAd(), 0);
  }

  /**
   * Pre-roll only for a public board opened by a non-member.
   * Owners, members, and private competitions go straight to the content.
   * Discover and profile do not mount this break.
   */
  private publishAd(): void {
    const competition = this.competition();
    if (!competition) {
      this.syncAdOpenings();
      return;
    }
    if (!this.playsPublicVisitorAd(competition)) {
      this.adGate.dismiss();
      this.syncAdOpenings();
      return;
    }
    const wasShowing = this.adGate.show;
    this.adGate.consider(true);
    if (this.adGate.show && !wasShowing) {
      this.adCreative.set(
        isKidsBoard(competition)
          ? kidsCompetitionAdCreative(competition.kids_ad_bands ?? [])
          : competitionAdCreative(),
      );
    }
    this.syncAdOpenings();
  }

  private playsPublicVisitorAd(competition: CompetitionDetail): boolean {
    return !competition.is_private && !competition.my_role;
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
      queryParams: { next: this.router.url },
    });
  }

  private startFollow(): void {
    if (this.followingBusy() || !this.competitionId) return;
    this.followingBusy.set(true);
    this.api.followCompetition(this.competitionId).subscribe({
      next: () => {
        this.followingBusy.set(false);
        this.load(false);
        void this.toast("You're following this league for updates.", 'success');
      },
      error: (err: unknown) => {
        this.followingBusy.set(false);
        void this.toast(extractErrorMessage(err, 'Could not follow this league.'), 'danger');
      },
    });
  }

  /** Completes a Follow tap that had to wait for sign-in. */
  private consumeFollow(competition: CompetitionDetail): void {
    if (!this.auth.isAuthenticated() || !this.pendingFollow()) return;
    this.clearFollow();
    if (competition.my_role || competition.is_private) return;
    this.startFollow();
  }

  private pendingFollow(): boolean {
    try {
      return sessionStorage.getItem(FOLLOW_KEY) === this.competitionId;
    } catch {
      return false;
    }
  }

  private rememberFollow(): void {
    try {
      sessionStorage.setItem(FOLLOW_KEY, this.competitionId);
    } catch {
      // Private browsing can refuse storage; sign-in still returns to this page.
    }
  }

  private clearFollow(): void {
    try {
      sessionStorage.removeItem(FOLLOW_KEY);
    } catch {
      // Ignore.
    }
  }

  private async toast(message: string, color: string): Promise<void> {
    const toast = await this.toasts.create({ message, color, duration: 2600 });
    await toast.present();
  }
}
