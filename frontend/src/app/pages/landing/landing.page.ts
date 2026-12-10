import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { IonContent, IonHeader, IonSpinner, ToastController } from '@ionic/angular/standalone';
import { of } from 'rxjs';
import { catchError } from 'rxjs/operators';

import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { extractErrorMessage } from '../../core/error-message';
import type { Competition, StandingRow } from '../../core/models';
import { HeroMediaComponent } from './landing-media.component';
import { MarketingFooterLinksComponent } from './marketing-footer-links.component';
import { LegalFooterComponent } from '../../shared/legal-footer.component';
import {
  CompetitionStripComponent,
  type StripDemo,
} from '../../shared/competition-strip.component';

const STRIPES = ['#0f766e', '#ea580c', '#2563eb', '#7c3aed', '#0891b2'];

@Component({
  selector: 'fm-landing',
  standalone: true,
  imports: [
    CompetitionStripComponent,
    DatePipe,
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
    <ion-content [fullscreen]="false">
      <div class="landing">
        <section class="hero" id="top">
          <fm-hero-media (engage)="openThemed('sport')" />
          <div class="hero-copy">
            <h1>Build any competition you can describe — then run it.</h1>
            <p>
              Custom scoring, live results, league tables and a feed to share every moment.
              Families can run Fair Measure Kids: chores, school and character measures, with
              rewards instead of a ranking table.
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

        <section class="family-offer" id="kids">
          <div class="family-stage">
            <fm-hero-media
              [poster]="familyPoster"
              [clipSrc]="familyClipSrc"
              [shade]="false"
              (engage)="go('/kids')"
            />
          </div>
          <div class="family-copy">
            <p class="eyebrow">Available now</p>
            <h2>Fair Measure Kids</h2>
            <p>
              A family competition built from measures — chores, school, sport and character.
              Children tick what they did, a parent approves, and points become rewards on a
              shop you choose. Each child grows on their own wheel. No sibling ranking.
            </p>
            <ul>
              <li>Measures you name, with South African defaults ready to use</li>
              <li>PIN child mode, approvals, levels and a weekly growth report</li>
              <li>Private at home, or public on Discover when you want it seen</li>
            </ul>
            <div class="hero-actions">
              <button type="button" class="primary" (click)="go('/kids')">See Kids</button>
              <button
                type="button"
                class="ghost"
                [disabled]="demoBusy() !== null"
                (click)="startDemo('kids')"
              >
                @if (demoBusy() === 'kids') {
                  <ion-spinner name="crescent" />
                  Building…
                } @else {
                  Try the family board
                }
              </button>
            </div>
          </div>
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
            <article
              class="demo-card soccer"
              id="demo-soccer"
              [class.spot]="demoSpot() === 'soccer'"
              role="button"
              tabindex="0"
              (click)="startDemo('soccer')"
              (keydown.enter)="startDemo('soccer')"
            >
              <p class="demo-kind">Soccer</p>
              <h3>Football league demo</h3>
              <p>
                16 teams, a season in play, a cup, team sheets and ratings — the full soccer look
                and feel.
              </p>
              <button
                type="button"
                class="primary"
                [disabled]="demoBusy() !== null"
                (click)="$event.stopPropagation(); startDemo('soccer')"
              >
                @if (demoBusy() === 'soccer') {
                  <ion-spinner name="crescent" />
                  Building…
                } @else {
                  Try soccer for 1 hour
                }
              </button>
            </article>
            <article
              class="demo-card custom"
              id="demo-custom"
              [class.spot]="demoSpot() === 'custom'"
              role="button"
              tabindex="0"
              (click)="startDemo('custom')"
              (keydown.enter)="startDemo('custom')"
            >
              <p class="demo-kind">Custom VS</p>
              <h3>Your-rules VS demo</h3>
              <p>
                A head-to-head league with scoring you would define yourself — same boards, sheets
                and live match centre.
              </p>
              <button
                type="button"
                class="primary"
                [disabled]="demoBusy() !== null"
                (click)="$event.stopPropagation(); startDemo('custom')"
              >
                @if (demoBusy() === 'custom') {
                  <ion-spinner name="crescent" />
                  Building…
                } @else {
                  Try custom VS for 1 hour
                }
              </button>
            </article>
            <article
              class="demo-card points"
              id="demo-custom_points"
              [class.spot]="demoSpot() === 'custom_points'"
              role="button"
              tabindex="0"
              (click)="startDemo('custom_points')"
              (keydown.enter)="startDemo('custom_points')"
            >
              <p class="demo-kind">Custom points</p>
              <h3>Individual points demo</h3>
              <p>
                People on a points board with sample KPIs — score everyone on one criterion in the
                same round.
              </p>
              <button
                type="button"
                class="primary"
                [disabled]="demoBusy() !== null"
                (click)="$event.stopPropagation(); startDemo('custom_points')"
              >
                @if (demoBusy() === 'custom_points') {
                  <ion-spinner name="crescent" />
                  Building…
                } @else {
                  Try points board for 1 hour
                }
              </button>
            </article>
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
                <article
                  class="comp demo-comp soccer"
                  role="button"
                  tabindex="0"
                  (click)="startDemo('soccer')"
                  (keydown.enter)="startDemo('soccer')"
                >
                  <div class="stripe" [style.background]="stripe(0)"></div>
                  <p class="meta">Soccer · one-hour demo</p>
                  <h3>Football league demo</h3>
                  <p class="meta">
                    16 teams, a live match, cup, sheets and ratings. Deletes after an hour.
                  </p>
                  <div class="card-foot">
                    <span>Try the look and feel</span>
                    <button
                      type="button"
                      class="text"
                      [disabled]="demoBusy() !== null"
                      (click)="$event.stopPropagation(); startDemo('soccer')"
                    >
                      @if (demoBusy() === 'soccer') {
                        Building…
                      } @else {
                        Try soccer →
                      }
                    </button>
                  </div>
                </article>
                <article
                  class="comp demo-comp custom"
                  role="button"
                  tabindex="0"
                  (click)="startDemo('custom')"
                  (keydown.enter)="startDemo('custom')"
                >
                  <div class="stripe" [style.background]="stripe(1)"></div>
                  <p class="meta">Custom VS · one-hour demo</p>
                  <h3>Your-rules VS demo</h3>
                  <p class="meta">
                    Head-to-head league with custom scoring — same boards and match centre.
                  </p>
                  <div class="card-foot">
                    <span>Try the look and feel</span>
                    <button
                      type="button"
                      class="text"
                      [disabled]="demoBusy() !== null"
                      (click)="$event.stopPropagation(); startDemo('custom')"
                    >
                      @if (demoBusy() === 'custom') {
                        Building…
                      } @else {
                        Try custom VS →
                      }
                    </button>
                  </div>
                </article>
                <article
                  class="comp demo-comp points"
                  role="button"
                  tabindex="0"
                  (click)="startDemo('custom_points')"
                  (keydown.enter)="startDemo('custom_points')"
                >
                  <div class="stripe" [style.background]="stripe(2)"></div>
                  <p class="meta">Custom points · one-hour demo</p>
                  <h3>Individual points demo</h3>
                  <p class="meta">
                    People on a KPI board — score everyone on one criterion together.
                  </p>
                  <div class="card-foot">
                    <span>Try the look and feel</span>
                    <button
                      type="button"
                      class="text"
                      [disabled]="demoBusy() !== null"
                      (click)="$event.stopPropagation(); startDemo('custom_points')"
                    >
                      @if (demoBusy() === 'custom_points') {
                        Building…
                      } @else {
                        Try points board →
                      }
                    </button>
                  </div>
                </article>
                @for (competition of competitions(); track competition.id; let i = $index) {
                    <article
                      class="comp"
                      [class.has-banner]="!!competition.banner_url"
                      role="button"
                      tabindex="0"
                      (click)="openCompetition(competition.id)"
                      (keydown.enter)="openCompetition(competition.id)"
                    >
                      @if (competition.banner_url; as banner) {
                        <img
                          class="banner-bg"
                          [src]="banner"
                          alt=""
                          loading="lazy"
                          decoding="async"
                        />
                      } @else {
                        <div class="stripe" [style.background]="stripe(i + 3)"></div>
                      }
                      <p class="meta">
                        {{ competition.sport || 'Multi-sport' }} ·
                        {{ formatLabel(competition.format) }}
                      </p>
                      <h3>{{ competition.name }}</h3>
                      <p class="meta">
                        {{ competition.participant_count }}
                        {{ competition.participant_count === 1 ? 'entrant' : 'entrants' }}
                        · {{ competition.status }}
                      </p>
                      <div class="card-foot">
                        <span>Updated {{ competition.created_at | date: 'MMM d' }}</span>
                        <button
                          type="button"
                          class="text"
                          (click)="$event.stopPropagation(); openCompetition(competition.id)"
                        >
                          View →
                        </button>
                      </div>
                    </article>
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
                    <p>Pick up where you left off: your leagues, live games and the feed.</p>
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
                      Browsing is always free and open. Sign in only when you want to enter a
                      competition, run your own, or follow live results.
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
  readonly familyPoster = 'assets/landing/family-poster.jpg';
  readonly familyClipSrc = 'assets/landing/family-loop.mp4';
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
    if (fragment === 'try' || fragment === 'public' || fragment === 'kids' || fragment === 'top') {
      queueMicrotask(() => this.scrollTo(fragment));
    }
  }

  stripe(index: number): string {
    return STRIPES[index % STRIPES.length];
  }

  formatLabel(format: string): string {
    return format.replaceAll('_', ' ');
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
            ? `/tabs/competitions/${payload.competition_id}/kids`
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
