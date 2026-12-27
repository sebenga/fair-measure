import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { Subject, debounceTime, distinctUntilChanged, forkJoin, of, switchMap } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { IonButton, IonContent, IonIcon, IonSpinner } from '@ionic/angular/standalone';

import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { extractErrorMessage } from '../../core/error-message';
import { ReleasesService } from '../../core/releases.service';
import {
  FALLBACK_CAMPAIGN,
  FALLBACK_CORPORATE,
  FALLBACK_GOVERNMENT,
  FALLBACK_LOGOS,
  COMPETITION_SLIDE,
  competitionSlides,
  showcaseSlides,
} from '../../core/marketing-fallbacks';
import type { Competition, MarketingPlacement, Post } from '../../core/models';
import {
  CompetitionCardComponent,
  type CompetitionCardPromo,
} from '../../shared/competition-card.component';
import { PostCardComponent } from '../../shared/post-card.component';
import { PostComposerComponent } from '../../shared/post-composer.component';
import { PageHeroComponent } from '../../shared/page-hero.component';
import { PromoSlotComponent } from '../../shared/promo-slot.component';
import { CompetitionStripComponent } from '../../shared/competition-strip.component';
import { SponsorShowcaseComponent } from '../landing/sponsor-showcase.component';

type FeedItem =
  | { kind: 'competition'; id: string; competition: Competition }
  | { kind: 'post'; id: string; post: Post }
  | { kind: 'promo'; id: string; placement: MarketingPlacement };

/** The current-competitions carousel before anyone opts in: an invitation instead. */
const YOUR_LEAGUE_HERE: MarketingPlacement = {
  id: 'grow',
  audience: 'general',
  slot: 'feature',
  name: 'Put your league here',
  tagline: 'Current competition',
  body: 'Opt in when you create a competition so Discover and the landing page carry it.',
  cta_label: 'Create a public league',
  cta_url: '',
  logo_url: '',
  image_url: 'assets/landing/moment-fans.jpg',
  display_order: 0,
};

const EMPTY_PAGE = { count: 0, next: null, previous: null, results: [] };

@Component({
  selector: 'fm-discover',
  standalone: true,
  imports: [
    CompetitionStripComponent,
    SponsorShowcaseComponent,
    PageHeroComponent,
    IonContent,
    IonSpinner,
    IonIcon,
    IonButton,
    CompetitionCardComponent,
    PostCardComponent,
    PostComposerComponent,
    PromoSlotComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './discover.page.scss',
  template: `
    <ion-content fullscreen="true">
      <section class="discover-top" aria-label="Find a competition">
        <span class="field" aria-hidden="true"></span>
        <ion-icon class="ball" name="football-outline" aria-hidden="true" />
        <p class="pulse-line">
          @if (inPlay()) {
            <span class="dot" aria-hidden="true"></span>
            <b>{{ inPlay() }}</b> in play ·
          }
          <b>{{ publicCount() }}</b> {{ query() ? 'matching' : 'public' }}
          {{ publicCount() === 1 ? 'competition' : 'competitions' }}
        </p>
        <h2>Find your next match</h2>
        <label class="search" [class.open]="searchOpen() || typed()">
          <ion-icon name="search-outline" aria-hidden="true" />
          <input
            type="search"
            enterkeyhint="search"
            placeholder="Search competitions"
            aria-label="Search public competitions"
            [value]="typed()"
            (input)="type($any($event.target).value)"
            (focus)="searchOpen.set(true)"
            (blur)="searchOpen.set(false)"
          />
          @if (typed()) {
            <button type="button" class="clear" aria-label="Clear search" (click)="type('')">
              <ion-icon name="close-outline" aria-hidden="true" />
            </button>
          }
        </label>
        @if (sports().length) {
          <div class="sports" role="group" aria-label="Browse by sport">
            <button type="button" [class.on]="!query()" style="--i: 0" (click)="type('')">All</button>
            @for (sport of sports(); track sport; let index = $index) {
              <button
                type="button"
                [class.on]="query().toLowerCase() === sport.toLowerCase()"
                [style.--i]="index + 1"
                (click)="type(sport)"
              >
                {{ sport }}
              </button>
            }
          </div>
        }
      </section>

      @if (loading()) {
        <div class="centered"><ion-spinner name="crescent" /></div>
      } @else if (error() && !results().length && !landing().length) {
        <div class="fm-empty">
          <ion-icon name="alert-circle-outline" aria-hidden="true" />
          <h3>Search unavailable</h3>
          <p>{{ error() }}</p>
          <ion-button fill="clear" (click)="load()">Try again</ion-button>
        </div>
      } @else {
        <fm-competition-strip
          [title]="query() ? 'Matching competitions' : 'Competitions'"
          [competitions]="topCompetitions()"
          (open)="open($event)"
        />
        <div class="discover-shell">
          <aside class="sponsored-rail left" aria-label="Corporate marketing">
            <div class="rail-block">
              <p class="rail-kicker">Commercial</p>
              <h3 class="rail-title">Corporate</h3>
              <fm-sponsor-showcase
                compact
                dense
                label="Corporate partners"
                [sponsors]="corporateSlides()"
                (open)="openSlide($event)"
              />
            </div>
            @if (logos().length) {
              <div class="rail-block logo-card">
                <p class="rail-kicker">Partners on this page</p>
                <div class="logo-row">
                  @for (logo of logos(); track logo.id) {
                    <button
                      type="button"
                      class="logo-chip"
                      [attr.aria-label]="logo.name"
                      (click)="openPlacement(logo)"
                    >
                      @if (logo.logo_url) {
                        <img [src]="logo.logo_url" [alt]="logo.name" />
                      } @else {
                        <span>{{ logo.name }}</span>
                      }
                    </button>
                  }
                </div>
              </div>
            }
          </aside>

          <div class="feed">
            <fm-page-hero
              class="campaigns"
              eyebrow="Campaign"
              [title]="campaign().name"
              [subtitle]="campaign().body"
              [image]="campaign().image_url || 'assets/landing/moment-fans.jpg'"
              compact
            >
              <ion-button size="small" type="button" (click)="openPlacement(campaign())">
                {{ campaign().cta_label || 'Create a public league' }}
              </ion-button>
            </fm-page-hero>

            <section class="market-band" aria-label="Partners and featured competitions">
              <div class="section-head">
                <p>Partners</p>
                <h3>Corporate, government and current competitions</h3>
              </div>
              <fm-sponsor-showcase
                class="market-carousel"
                compact
                dense
                label="Corporate, government and current competitions"
                [sponsors]="marketSlides()"
                (open)="openSlide($event)"
              />
            </section>

            @if (composerLeague(); as league) {
              <div class="composer-wrap">
                @if (mine().length > 1) {
                  <label>
                    Posting to
                    <select
                      [value]="league.id"
                      (change)="composerLeagueId.set($any($event.target).value)"
                    >
                      @for (row of mine(); track row.id) {
                        <option [value]="row.id">{{ row.name }}</option>
                      }
                    </select>
                  </label>
                }
                <fm-post-composer
                  [competitionId]="league.id"
                  placeholder="Post as yourself — an update, a photo or a clip for this league"
                  (posted)="prependPost($event)"
                />
              </div>
            }

            @if (featured().length) {
              <section class="rail scout-rail">
                <div class="section-head">
                  <p>Scouting</p>
                  <h3>Open to scouts</h3>
                </div>
                <div class="scroller">
                  @for (league of featured(); track league.id) {
                    <button type="button" class="chip" (click)="open(league)">
                      <span>Talent pathway</span>
                      <strong>{{ league.name }}</strong>
                      <small>{{ league.sport || 'League' }} · {{ league.participant_count }} sides</small>
                    </button>
                  }
                </div>
              </section>
            }

            @if (stream().length === 0) {
              <div class="fm-empty">
                <ion-icon name="search-outline" aria-hidden="true" />
                <h3>{{ query() ? 'Nothing matched' : 'No updates yet' }}</h3>
                <p>
                  @if (query()) {
                    Try a shorter search, or a sport name.
                  } @else {
                    Updates from leagues you belong to or follow, and your own posts, show up here.
                    Open a public league and tap Follow for updates.
                  }
                </p>
              </div>
            } @else {
              @for (item of stream(); track item.kind + item.id; let index = $index) {
                @if (item.kind === 'competition') {
                  <fm-competition-card
                    social
                    [style.--i]="index"
                    [competition]="item.competition"
                    [size]="isSoccerLeague(item.competition) ? 'large' : 'default'"
                    shortcuts
                    showFollow
                    [promo]="cardPromo(item.competition, index)"
                    (open)="open(item.competition)"
                    (promoClick)="onCardPromo(item.competition, index)"
                    (roleChange)="onFollowChange($event)"
                  />
                } @else if (item.kind === 'promo') {
                  <fm-promo-slot
                    social
                    [style.--i]="index"
                    [kind]="promoKind(item.placement)"
                    [eyebrow]="promoEyebrow(item.placement)"
                    [title]="item.placement.name"
                    [body]="item.placement.tagline || item.placement.body"
                    [action]="item.placement.cta_label || 'Learn more'"
                    [logo]="item.placement.logo_url || ''"
                    [image]="item.placement.image_url || ''"
                    [icon]="promoIcon(item.placement)"
                    (open)="openPlacement(item.placement)"
                  />
                } @else {
                  <fm-post-card
                    social
                    [style.--i]="index"
                    [post]="item.post"
                    [competitionId]="item.post.competition"
                    [showLeague]="true"
                    (deleted)="removePost($event)"
                  />
                }
              }
            }

            @if (suggested().length) {
              <section class="suggest">
                <div class="section-head">
                  <p>For you</p>
                  <h3>Suggested leagues</h3>
                </div>
                <p class="suggest-copy">Leagues like the ones people in your network join.</p>
                @for (league of suggested(); track league.id) {
                  <fm-promo-slot
                    social
                    kind="suggested"
                    eyebrow="Suggested"
                    [title]="league.name"
                    [body]="(league.sport || 'League') + ' · ' + league.participant_count + ' entrants'"
                    action="Open"
                    [logo]="league.logo_url || ''"
                    [image]="league.banner_url || ''"
                    icon="people-outline"
                    (open)="open(league)"
                  />
                }
              </section>
            }
          </div>

          <aside class="sponsored-rail right" aria-label="Government and current competitions">
            <div class="rail-block">
              <p class="rail-kicker">Public sector</p>
              <h3 class="rail-title">Government</h3>
              <fm-sponsor-showcase
                compact
                dense
                label="Government programmes"
                [sponsors]="governmentSlides()"
                (open)="openSlide($event)"
              />
            </div>

            <div class="rail-block">
              <p class="rail-kicker">Featured</p>
              <h3 class="rail-title">Current competitions</h3>
              <fm-sponsor-showcase
                compact
                dense
                label="Current competitions"
                [sponsors]="leagueSlides()"
                (open)="openSlide($event)"
              />
            </div>
          </aside>
        </div>
      }
    </ion-content>
  `,
})
export class DiscoverPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly releases = inject(ReleasesService);
  private readonly router = inject(Router);
  private readonly queries = new Subject<string>();

  readonly results = signal<Competition[]>([]);
  readonly posts = signal<Post[]>([]);
  readonly mine = signal<Competition[]>([]);
  readonly landing = signal<Competition[]>([]);
  readonly placements = signal<MarketingPlacement[]>([]);
  readonly composerLeagueId = signal('');
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly query = signal('');
  /** What is in the search box right now; the search itself waits for a pause in typing. */
  readonly typed = signal('');
  readonly searchOpen = signal(false);
  /** Every sport seen on Discover, kept when a search narrows the list. */
  private readonly seenSports = signal<string[]>([]);
  readonly sports = computed(() => this.seenSports().slice(0, 8));
  readonly inPlay = computed(() => this.topCompetitions().filter((row) => row.status === 'active').length);
  readonly publicCount = computed(() => this.topCompetitions().length);

  readonly featured = computed(() =>
    this.results().filter((row) => row.open_to_scouts).slice(0, 8),
  );
  readonly suggested = computed(() =>
    this.results()
      .filter((row) => !row.open_to_scouts && row.status === 'active')
      .slice(0, 3),
  );
  readonly currentCompetitions = computed(() => {
    const opted = this.landing().length ? this.landing() : this.results().filter((row) => row.show_on_landing);
    return opted.slice(0, 8);
  });
  /** Yours first, then featured and public ones: the row at the top of the page. */
  readonly topCompetitions = computed(() => {
    const seen = new Set<string>();
    const rows: Competition[] = [];
    // Private boards stay in My leagues for everyone else; staff can also see them here.
    const mineForStrip = this.releases.platformAdmin()
      ? this.mine()
      : this.mine().filter((row) => !row.is_private);
    const sources = this.query()
      ? [this.results()]
      : [mineForStrip, this.currentCompetitions(), this.results()];
    for (const source of sources) {
      for (const row of source) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        rows.push(row);
      }
    }
    return rows.slice(0, 16);
  });
  readonly campaigns = computed(() => {
    const rows = this.placements().filter((item) => item.slot === 'banner');
    return rows.length ? rows : [FALLBACK_CAMPAIGN];
  });
  readonly corporate = computed(() => {
    const rows = this.placements().filter(
      (item) => item.audience === 'corporate' && item.slot === 'feature',
    );
    return rows.length ? rows : FALLBACK_CORPORATE;
  });
  readonly government = computed(() => {
    const rows = this.placements().filter(
      (item) => item.audience === 'government' && item.slot === 'feature',
    );
    return rows.length ? rows : FALLBACK_GOVERNMENT;
  });
  readonly logos = computed(() => {
    const rows = this.placements().filter((item) => item.slot === 'logo');
    return rows.length ? rows : FALLBACK_LOGOS;
  });
  readonly corporateSlides = computed(() =>
    showcaseSlides(this.corporate(), 'Corporate', 'Talk to partnerships'),
  );
  readonly governmentSlides = computed(() =>
    showcaseSlides(this.government(), 'Government', 'Plan a programme'),
  );
  readonly leagueSlides = computed(() => {
    const slides = competitionSlides(this.currentCompetitions());
    return slides.length ? slides : [YOUR_LEAGUE_HERE];
  });
  /** Phones have no side columns, so one carousel carries all three. */
  readonly marketSlides = computed(() => [
    ...this.corporateSlides(),
    ...this.governmentSlides(),
    ...this.leagueSlides().slice(0, 4),
  ]);
  readonly campaignSlides = computed(() =>
    showcaseSlides(this.campaigns(), 'Campaign', 'Create a public league'),
  );
  /** Same compact create banner as My leagues — content from the active campaign. */
  readonly campaign = computed(() => this.campaignSlides()[0] ?? FALLBACK_CAMPAIGN);
  readonly feedSlides = computed(() => [...this.corporateSlides(), ...this.governmentSlides()]);
  readonly composerLeague = computed(
    () => this.mine().find((row) => row.id === this.composerLeagueId()) ?? this.mine()[0] ?? null,
  );
  readonly stream = computed<FeedItem[]>(() => {
    const competitions = this.results();
    const posts = this.query() ? [] : this.posts();
    const ads = this.inFeedAds();
    const items: FeedItem[] = [];
    let postIndex = 0;
    let adIndex = 0;
    let sinceAd = 0;
    for (const competition of competitions) {
      items.push({ kind: 'competition', id: competition.id, competition });
      sinceAd += 1;
      if (sinceAd >= 2 && ads[adIndex]) {
        items.push(ads[adIndex]);
        adIndex += 1;
        sinceAd = 0;
      }
      const post = posts[postIndex];
      if (post) {
        items.push({ kind: 'post', id: post.id, post });
        postIndex += 1;
      }
    }
    while (postIndex < posts.length) {
      const post = posts[postIndex];
      items.push({ kind: 'post', id: post.id, post });
      postIndex += 1;
    }
    return items;
  });

  constructor() {
    this.queries
      .pipe(
        debounceTime(280),
        distinctUntilChanged(),
        switchMap((query) => {
          this.loading.set(true);
          this.query.set(query);
          return this.api
            .listCompetitions(this.competitionQuery({ search: query, page_size: 30 }))
            .pipe(
            catchError((err: unknown) => {
              // Keep the stream alive: one failed keystroke must not kill Discover.
              this.error.set(extractErrorMessage(err));
              this.loading.set(false);
              return of({ ...EMPTY_PAGE, results: [] as Competition[] });
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe({
        next: (page) => {
          this.results.set(page.results);
          this.noteSports(page.results);
          if (page.results.length) this.error.set(null);
          this.loading.set(false);
        },
      });

  }

  ngOnInit(): void {
    this.load();
  }

  ionViewWillEnter(): void {
    this.load(this.results().length === 0);
  }

  /** Staff see private leagues too; everyone else only browses public ones here. */
  private competitionQuery(base: Record<string, string | number | boolean>): Record<string, string | number | boolean> {
    if (this.releases.platformAdmin()) return base;
    return { ...base, is_private: false };
  }

  load(showSpinner = true): void {
    if (showSpinner) this.loading.set(true);
    this.error.set(null);

    forkJoin({
      competitions: this.api
        .listCompetitions(this.competitionQuery({ search: this.query(), page_size: 30 }))
        .pipe(
        catchError((err: unknown) => {
          this.error.set(extractErrorMessage(err));
          return of({ ...EMPTY_PAGE, results: [] as Competition[] });
        }),
      ),
      posts: this.api.listDiscoverPosts({ page_size: 20 }).pipe(
        catchError(() => of({ next: null, previous: null, results: [] as Post[] })),
      ),
      mine: this.auth.isAuthenticated()
        ? this.api.listCompetitions({ mine: true, page_size: 20 }).pipe(
            catchError(() => of({ ...EMPTY_PAGE, results: [] as Competition[] })),
          )
        : of({ ...EMPTY_PAGE, results: [] as Competition[] }),
      placements: this.api.listPlacements().pipe(catchError(() => of([] as MarketingPlacement[]))),
      landing: this.api.listCompetitions({ show_on_landing: true, page_size: 8 }).pipe(
        catchError(() => of({ ...EMPTY_PAGE, results: [] as Competition[] })),
      ),
    }).subscribe({
      next: ({ competitions, posts, mine, placements, landing }) => {
        this.results.set(competitions.results);
        this.noteSports([...competitions.results, ...mine.results, ...landing.results]);
        this.posts.set(posts.results);
        this.mine.set(mine.results);
        this.placements.set(placements);
        this.landing.set(landing.results);
        if (!this.composerLeagueId() && mine.results[0]) {
          this.composerLeagueId.set(mine.results[0].id);
        }
        if (competitions.results.length || landing.results.length) {
          this.error.set(null);
        }
        this.loading.set(false);
      },
    });
  }

  prependPost(post: Post): void {
    this.posts.update((current) => [post, ...current.filter((row) => row.id !== post.id)]);
  }

  removePost(postId: string): void {
    this.posts.update((current) => current.filter((row) => row.id !== postId));
  }

  onFollowChange(change: { id: string; my_role: Competition['my_role'] }): void {
    const patch = (rows: Competition[]) =>
      rows.map((row) => (row.id === change.id ? { ...row, my_role: change.my_role } : row));
    this.results.update(patch);
    this.mine.update(patch);
    this.landing.update(patch);
  }

  onQuery(value: string): void {
    this.queries.next(value.trim());
  }

  type(value: string): void {
    this.typed.set(value);
    this.onQuery(value);
  }

  private noteSports(rows: Competition[]): void {
    const known = new Map(this.seenSports().map((sport) => [sport.toLowerCase(), sport]));
    for (const row of rows) {
      const sport = (row.sport || '').trim();
      if (sport && !known.has(sport.toLowerCase())) {
        known.set(sport.toLowerCase(), sport.charAt(0).toUpperCase() + sport.slice(1));
      }
    }
    this.seenSports.set([...known.values()]);
  }

  isSoccerLeague(competition: Competition): boolean {
    const sport = (competition.sport || '').toLowerCase();
    const name = (competition.name || '').toLowerCase();
    return /soccer|football|premier/.test(`${sport} ${name}`);
  }

  cardPromo(competition: Competition, index: number): CompetitionCardPromo | null {
    if (competition.show_on_landing) {
      return {
        kind: 'featured',
        eyebrow: 'Current competition',
        title: 'Featured on the public landing page',
      };
    }
    const corporate = this.corporate();
    const government = this.government();
    if (index % 3 === 0 && corporate.length) {
      const ad = corporate[Math.floor(index / 3) % corporate.length];
      return { kind: 'corporate', eyebrow: 'Corporate', title: ad.name };
    }
    if (index % 3 === 1 && government.length) {
      const ad = government[Math.floor(index / 3) % government.length];
      return { kind: 'government', eyebrow: 'Government', title: ad.name };
    }
    const featured = this.currentCompetitions()[0];
    if (featured) {
      return {
        kind: 'competition',
        eyebrow: 'Current competition',
        title: featured.name,
      };
    }
    return null;
  }

  onCardPromo(competition: Competition, index: number): void {
    const promo = this.cardPromo(competition, index);
    if (!promo) return;
    if (promo.kind === 'featured' || promo.kind === 'competition') {
      const featured = this.currentCompetitions().find((row) => row.name === promo.title);
      this.open(featured ?? competition);
      return;
    }
    const pool = promo.kind === 'government' ? this.government() : this.corporate();
    const match = pool.find((row) => row.name === promo.title) ?? pool[0];
    if (match) this.openPlacement(match);
  }

  promoKind(placement: MarketingPlacement): 'banner' | 'corporate' | 'government' | 'sponsored' {
    if (placement.audience === 'corporate') return 'corporate';
    if (placement.audience === 'government') return 'government';
    if (placement.slot === 'banner') return 'banner';
    return 'sponsored';
  }

  promoEyebrow(placement: MarketingPlacement): string {
    if (placement.audience === 'corporate') return 'Corporate';
    if (placement.audience === 'government') return 'Government';
    return placement.slot === 'banner' ? 'Campaign' : 'Sponsored';
  }

  promoIcon(placement: MarketingPlacement): string {
    if (placement.audience === 'corporate') return 'briefcase-outline';
    if (placement.audience === 'government') return 'business-outline';
    return 'megaphone-outline';
  }

  open(competition: Competition): void {
    void this.router.navigate(['/tabs/competitions', competition.id]);
  }

  openSlide(slide: MarketingPlacement): void {
    if (slide.id.startsWith(COMPETITION_SLIDE)) {
      void this.router.navigate(['/tabs/competitions', slide.id.slice(COMPETITION_SLIDE.length)]);
      return;
    }
    this.openPlacement(slide);
  }

  createLeague(): void {
    void this.router.navigate(['/tabs/competitions/new'], { queryParams: { entry: 'discover' } });
  }

  openPlacement(placement: MarketingPlacement): void {
    if (placement.id === 'grow' && !placement.cta_url) {
      this.createLeague();
      return;
    }
    if (placement.cta_url) {
      window.open(placement.cta_url, '_blank', 'noopener');
      return;
    }
    const audience = placement.audience === 'government' ? 'government' : 'corporate';
    void this.router.navigate(['/tabs/partnerships'], {
      queryParams: { audience, placement: placement.id },
    });
  }

  private inFeedAds(): FeedItem[] {
    // Prefer the photo-ready slides so in-feed cards match the rails.
    const slides = this.feedSlides();
    const ads = slides.length
      ? slides
      : [...this.corporate().slice(0, 1), ...this.government().slice(0, 1)];
    return ads.map((placement) => ({
      kind: 'promo' as const,
      id: `promo-${placement.id}`,
      placement,
    }));
  }
}
