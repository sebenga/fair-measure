import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { IonContent, IonHeader, IonSpinner, ToastController } from '@ionic/angular/standalone';
import { of } from 'rxjs';
import { catchError } from 'rxjs/operators';

import { COMMERCIAL_EXAMPLE, COMMERCIAL_HOME_WAYS } from '../../core/commercial';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { extractErrorMessage } from '../../core/error-message';
import type { Competition, StandingRow } from '../../core/models';
import { CompetitionCardComponent } from '../../shared/competition-card.component';
import { HeroMediaComponent } from './landing-media.component';
import { MarketingFooterLinksComponent } from './marketing-footer-links.component';
import { LegalFooterComponent } from '../../shared/legal-footer.component';
import {
  CompetitionStripComponent,
  type StripDemo,
} from '../../shared/competition-strip.component';

@Component({
  selector: 'fm-landing',
  standalone: true,
  imports: [
    CompetitionStripComponent,
    CompetitionCardComponent,
    IonContent,
    IonHeader,
    IonSpinner,
    HeroMediaComponent,
    LegalFooterComponent,
    MarketingFooterLinksComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ion-page' },
  styleUrl: './landing.page.scss',
  template: `
    <!-- Header keeps the strip out of ion-content so swipe is not stolen. -->
    <ion-header class="ion-no-border top-competitions-header">
      <fm-competition-strip
        class="top-competitions"
        title="Competitions on Fair Measure"
        [competitions]="competitions()"
        [demos]="stripDemos()"
        (open)="openCompetition($event.id)"
        (tryDemo)="showDemo($event)"
      />
    </ion-header>
    <ion-content [fullscreen]="false" [scrollY]="true" class="landing-scroll">
      <div class="landing">
        <section class="hero" id="top">
          <fm-hero-media (engage)="openThemed('sport')" />
          <div class="hero-copy">
            <h1>Build any competition you can describe — then run it.</h1>
            <p>
              Custom scoring, live results, league tables and a feed to share every moment.
            </p>
            <div class="hero-actions">
              @if (!auth.isAuthenticated()) {
                <button
                  type="button"
                  class="primary"
                  [disabled]="demoBusy() !== null"
                  (click)="startDemo('soccer')"
                >
                  @if (demoBusy() === 'soccer') {
                    Starting…
                  } @else {
                    Try a demo, no account needed
                  }
                </button>
                <button type="button" class="ghost" (click)="go('/register')">Sign up free</button>
              } @else {
                <button type="button" class="primary" (click)="startCompetition()">
                  Create a competition
                </button>
                <button type="button" class="ghost" (click)="scrollTo('public')">
                  Browse examples
                </button>
              }
            </div>
          </div>
          @if (liveCount() > 0) {
            <button type="button" class="live-pill" (click)="scrollTo('public')">
              <span></span>
              {{ liveCount() }} competition{{ liveCount() === 1 ? '' : 's' }} live right now
            </button>
          }
        </section>

        <section class="earn" id="earn">
          <div class="section-head">
            <div>
              <p class="eyebrow">What you keep</p>
              <h2>Three ways a competition earns</h2>
            </div>
          </div>
          <p class="lede">
            Fair Measure only earns when you do. The shares below are what you keep from
            sponsorships, tickets and fans. Ad income on your pages is shared equally.
          </p>
          <div class="earn-grid">
            @for (way of earnWays; track way.title) {
              <article class="earn-card">
                <strong>{{ way.figure }}</strong>
                <h3>{{ way.title }}</h3>
                <p>{{ way.text }}</p>
              </article>
            }
          </div>
          <div class="earn-example">
            <p class="example-title">A school with R11,500 of sponsors</p>
            <dl>
              @for (line of earnExample; track line.label) {
                <div [class.total]="line.total">
                  <dt>{{ line.label }}</dt>
                  <dd>{{ line.amount }}</dd>
                </div>
              }
            </dl>
          </div>
          <button type="button" class="text" (click)="go('/tabs/commercial')">
            See every share, price and payout rule
          </button>
        </section>

        <section class="try-demos" id="try">
          <div class="section-head">
            <div>
              <p class="eyebrow">Try before you build</p>
              <h2>One-hour demos</h2>
            </div>
          </div>
          <p class="lede try-lede">
            Jump straight into a filled competition — soccer, a custom VS league, or an individual
            points board. Each demo deletes itself after an hour.
          </p>
          <div class="demo-grid">
            @for (demo of landingDemos; track demo.kind) {
              <fm-competition-card
                class="demo-card"
                [id]="'demo-' + demo.kind"
                [class.spot]="demoSpot() === demo.kind"
                social
                expandable
                demoCard
                [competition]="demo.competition"
                [actionLabel]="demo.action"
                [actionBusy]="demoBusy() === demo.kind"
                [actionDisabled]="demoBusy() !== null"
                (open)="startDemo(demo.kind)"
              />
            }
          </div>
          <p class="hint try-hint">No account needed — each demo lasts one hour, then deletes itself.</p>
        </section>

        <section class="public" id="public">
          <div class="section-head">
            <div>
              <p class="eyebrow">Who already uses it</p>
              <h2>Public competitions</h2>
            </div>
            <button type="button" class="text" (click)="go('/tabs/competitions')">View all →</button>
          </div>

          @if (loading()) {
            <div class="centered"><ion-spinner name="crescent" /></div>
          } @else {
            <div class="board">
              <div class="cards">
                @for (demo of landingDemos; track demo.kind) {
                  <fm-competition-card
                    class="comp-landing"
                    social
                    expandable
                    demoCard
                    [competition]="demo.competition"
                    [actionLabel]="demo.shortAction"
                    [actionBusy]="demoBusy() === demo.kind"
                [actionDisabled]="demoBusy() !== null"
                    (open)="startDemo(demo.kind)"
                  />
                }
                @for (competition of competitions(); track competition.id) {
                  <fm-competition-card
                    class="comp-landing"
                    social
                    expandable
                    shortcuts
                    [competition]="competition"
                    (open)="openCompetition(competition.id)"
                  />
                }
              </div>

              <aside>
                <div class="card">
                  <h3>Top of the table</h3>
                  @if (table().length === 0) {
                    <p class="hint">Tables appear here once a public league has results.</p>
                  } @else {
                    <ol>
                      @for (row of table(); track row.participant.id) {
                        <li>
                          <button type="button" class="table-row" (click)="openThemed('sport')">
                            <span>{{ row.position }}</span>
                            <strong>{{ row.participant.name }}</strong>
                            <em>{{ row.points }} pts</em>
                          </button>
                        </li>
                      }
                    </ol>
                  }
                </div>
                @if (auth.isAuthenticated()) {
                  <div class="card why">
                    <h3>You're signed in</h3>
                    <p>Return to your leagues, live games and the feed.</p>
                    <button type="button" class="primary block" (click)="go('/tabs/competitions')">
                      My leagues
                    </button>
                    <button type="button" class="ghost block" (click)="go('/tabs/discover')">
                      Discover
                    </button>
                  </div>
                } @else {
                  <div class="card why">
                    <h3>Why sign in?</h3>
                    <p>
                      Browse for free. Sign in to join, run or follow competitions.
                    </p>
                    <button type="button" class="primary block" (click)="go('/register')">
                      Sign up free
                    </button>
                    <button type="button" class="ghost block" (click)="go('/login')">Sign in</button>
                  </div>
                }
              </aside>
            </div>
          }
        </section>

        <fm-marketing-footer-links />
        <fm-legal-footer />
      </div>
    </ion-content>
  `,
})
export class LandingPage {
  readonly earnWays = COMMERCIAL_HOME_WAYS;
  readonly earnExample = COMMERCIAL_EXAMPLE;

  readonly landingDemos: Array<{
    kind: 'soccer' | 'custom' | 'custom_points';
    competition: Competition;
    action: string;
    shortAction: string;
  }> = [
    {
      kind: 'soccer',
      competition: landingDemo('soccer', 'Football league demo', 'soccer',
        '16 teams, a season in play, a live match, a cup, team sheets and ratings. Deletes after an hour.'),
      action: 'Try soccer for 1 hour',
      shortAction: 'Try soccer',
    },
    {
      kind: 'custom',
      competition: landingDemo('custom', 'Your-rules VS demo', 'Custom VS',
        'A head-to-head league with custom scoring — same boards and match centre. Deletes after an hour.'),
      action: 'Try custom VS for 1 hour',
      shortAction: 'Try custom VS',
    },
    {
      kind: 'custom_points',
      competition: landingDemo('custom_points', 'Individual points demo', 'Custom points',
        'People on a points board with sample KPIs — score everyone on one criterion together. Deletes after an hour.'),
      action: 'Try points board for 1 hour',
      shortAction: 'Try points board',
    },
  ];

  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly toasts = inject(ToastController);
  readonly auth = inject(AuthService);

  readonly loading = signal(true);
  readonly competitions = signal<Competition[]>([]);
  readonly table = signal<StandingRow[]>([]);
  readonly liveCount = signal(0);
  readonly demoBusy = signal<'soccer' | 'custom' | 'custom_points' | 'kids' | null>(null);
  /** The demo card the top strip just pointed at, outlined for a moment. */
  readonly demoSpot = signal<'soccer' | 'custom' | 'custom_points' | 'kids' | null>(null);
  private demoSpotTimer: ReturnType<typeof setTimeout> | undefined;
  /** Always offer the one-hour demos in the top strip, including when logged out. */
  readonly stripDemos = computed<StripDemo[]>(() => [
    {
      kind: 'soccer',
      name: 'Football league demo',
      sport: 'Soccer',
      blurb: '16 teams · live match',
    },
    {
      kind: 'custom',
      name: 'Custom VS demo',
      sport: 'Custom',
      blurb: 'Your rules · 1 hour',
    },
    {
      kind: 'custom_points',
      name: 'Individual points demo',
      sport: 'Custom',
      blurb: 'Score everyone · 1 hour',
    },
  ]);

  constructor() {
    this.load();
    const pending = this.route.snapshot.queryParamMap.get('demo');
    if (
      (pending === 'soccer' ||
        pending === 'custom' ||
        pending === 'custom_points' ||
        pending === 'kids') &&
      this.auth.isAuthenticated()
    ) {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { demo: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
      this.startDemo(pending);
    }
    const fragment = this.route.snapshot.fragment;
    if (fragment === 'try' || fragment === 'public' || fragment === 'top') {
      queueMicrotask(() => this.scrollTo(fragment));
    }
  }

  go(path: string): void {
    void this.router.navigateByUrl(path, { replaceUrl: path === '/login' || path === '/register' });
  }

  /** Sign in first when needed, then open this in-app path (usually a competition). */
  promptLogin(next = '/tabs/competitions'): void {
    if (this.auth.isAuthenticated()) {
      void this.router.navigateByUrl(next);
      return;
    }
    void this.router.navigate(['/login'], {
      queryParams: { next },
      replaceUrl: true,
    });
  }

  /**
   * Prefer a matching public competition on the landing strip; otherwise start the
   * matching one-hour demo (or create flow) after sign-in.
   */
  openThemed(theme: 'sport' | 'kids' | 'workplace' | 'cleanup'): void {
    const match = this.pickCompetition(theme);
    if (match) {
      this.openCompetition(match.id);
      return;
    }
    const fallback: Record<typeof theme, string> = {
      sport: '/?demo=soccer',
      kids: '/?demo=kids',
      workplace: '/?demo=custom_points',
      cleanup: '/tabs/competitions/new?preset=clean_and_proud&entry=landing',
    };
    this.promptLogin(fallback[theme]);
  }

  private pickCompetition(theme: 'sport' | 'kids' | 'workplace' | 'cleanup'): Competition | null {
    const rows = this.competitions();
    if (!rows.length) return null;
    const needles: Record<typeof theme, string[]> = {
      sport: ['soccer', 'football', 'rugby', 'netball', 'cricket', 'hockey', 'sport'],
      kids: ['kids', 'family', 'child'],
      workplace: ['workplace', 'kpi', 'staff', 'office'],
      cleanup: ['clean', 'proud', 'cleanup', 'school'],
    };
    const hit = rows.find((row) => {
      const preset = String(row.settings_json?.['preset'] ?? '');
      const hay = `${row.sport} ${row.name} ${preset}`.toLowerCase();
      return needles[theme].some((needle) => hay.includes(needle));
    });
    return hit ?? (theme === 'sport' ? rows[0] : null);
  }

  startCompetition(): void {
    if (this.auth.isAuthenticated()) {
      void this.router.navigate(['/tabs/competitions/new'], { queryParams: { entry: 'landing' } });
      return;
    }
    void this.router.navigate(['/register'], {
      queryParams: { next: '/tabs/competitions/new?entry=landing' },
      replaceUrl: true,
    });
  }

  startDemo(kind: 'soccer' | 'custom' | 'custom_points' | 'kids'): void {
    if (this.demoBusy()) return;
    this.demoBusy.set(kind);
    this.api.tryDemo(kind).subscribe({
      next: (payload) => {
        if (payload.access && payload.refresh && payload.user) {
          this.auth.acceptSession({
            access: payload.access,
            refresh: payload.refresh,
            user: payload.user,
          });
        }
        this.demoBusy.set(null);
        const path =
          kind === 'kids'
            ? `/tabs/family/${payload.competition_id}`
            : kind === 'custom_points'
              ? `/tabs/competitions/${payload.competition_id}/score`
              : `/tabs/competitions/${payload.competition_id}/setup`;
        void this.router.navigateByUrl(path, { replaceUrl: true });
      },
      error: async (err: unknown) => {
        this.demoBusy.set(null);
        const toast = await this.toasts.create({
          message: extractErrorMessage(err, 'Could not start that demo.'),
          duration: 3200,
          color: 'danger',
        });
        await toast.present();
      },
    });
  }

  /** Public competition pages are open to everyone — do not bounce to login first. */
  openCompetition(id: string): void {
    void this.router.navigateByUrl(`/tabs/competitions/${id}`);
  }

  scrollTo(id: string): void {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /** A demo tile in the top strip leads to its card in the one-hour demos section. */
  showDemo(kind: 'soccer' | 'custom' | 'custom_points' | 'kids'): void {
    const section = document.getElementById('try');
    const card = document.getElementById(`demo-${kind}`);
    if (!section) return;

    // Land on the section heading when the card fits under it; on a phone the cards
    // stack, so go to the card itself rather than leave it below the fold.
    const fits =
      !card ||
      card.getBoundingClientRect().bottom - section.getBoundingClientRect().top <=
        window.innerHeight;
    if (fits) {
      section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    this.demoSpot.set(kind);
    clearTimeout(this.demoSpotTimer);
    this.demoSpotTimer = setTimeout(() => this.demoSpot.set(null), 2200);
  }

  private load(): void {
    this.api
      .listCompetitions({ page_size: 8, show_on_landing: true })
      .pipe(
        catchError(() => this.api.listCompetitions({ page_size: 8, is_private: false })),
        catchError(() => of({ next: null, previous: null, results: [] as Competition[] })),
      )
      .subscribe({
        next: (competitions) => {
          const rows = competitions.results.filter(
            (item) =>
              !item.is_private && item.show_on_landing !== false && item.status !== 'archived',
          );
          this.competitions.set(rows.slice(0, 3));
          this.liveCount.set(rows.filter((item) => item.status === 'active').length || rows.length);
          this.loading.set(false);
          const first = rows[0];
          if (first) {
            this.api.getStandings(first.id).subscribe({
              next: (standings) => this.table.set(standings.rows.slice(0, 3)),
              error: () => this.table.set([]),
            });
          }
        },
        error: () => this.loading.set(false),
      });
  }
}

function landingDemo(kind: string, name: string, sport: string, description: string): Competition {
  return {
    id: `landing-demo-${kind}`,
    name,
    slug: `landing-demo-${kind}`,
    description,
    sport,
    logo_url: '',
    banner_url: '',
    format: 'league',
    status: 'active',
    is_private: false,
    starts_on: null,
    ends_on: null,
    owner: {} as Competition['owner'],
    participant_count: 0,
    my_role: null,
    is_demo: true,
    created_at: '',
  };
}
