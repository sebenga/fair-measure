import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import {
  ActionSheetController,
  AlertController,
  IonBadge,
  IonButton,
  IonButtons,
  IonContent,
  IonFab,
  IonFabButton,
  IonHeader,
  IonIcon,
  IonRefresher,
  IonRefresherContent,
  IonSkeletonText,
  IonTitle,
  IonToolbar,
  ToastController,
  type RefresherCustomEvent,
} from '@ionic/angular/standalone';

import { AuthService } from '../../core/auth.service';
import { ReleasesService } from '../../core/releases.service';
import { ApiService } from '../../core/api.service';
import { InvitesService } from '../../core/invites.service';
import { extractErrorMessage } from '../../core/error-message';
import type { Competition } from '../../core/models';
import { CompetitionCardComponent } from '../../shared/competition-card.component';
import { InboxTrayComponent } from '../../shared/inbox-tray.component';
import { PageHeroComponent } from '../../shared/page-hero.component';

const SHOW_DEMOS_KEY = 'fm.my-leagues.show-demos';

@Component({
  selector: 'fm-competition-list',
  standalone: true,
  imports: [
    InboxTrayComponent,
    NgTemplateOutlet,
    PageHeroComponent,
    DatePipe,
    RouterLink,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonContent,
    IonRefresher,
    IonRefresherContent,
    IonFab,
    IonFabButton,
    IonIcon,
    IonBadge,
    IonSkeletonText,
    CompetitionCardComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-header translucent="true">
      <ion-toolbar>
        <ion-title>
          <a
            class="title-link"
            [routerLink]="auth.isAuthenticated() ? '/tabs/competitions/new' : '/login'"
            [queryParams]="auth.isAuthenticated() ? { entry: 'my_leagues' } : null"
            routerDirection="forward"
          >
            Create competitions
          </a>
        </ion-title>
        <ion-buttons slot="end">
          @if (auth.isAuthenticated()) {
            <fm-inbox-tray />
            @if (releases.isOpen('games')) {
              <ion-button type="button" routerLink="/tabs/games" routerDirection="forward">
                <ion-icon slot="start" name="trophy-outline" aria-hidden="true" />
                Games
              </ion-button>
            }
            @if (hasOwnLeagues()) {
              <ion-button type="button" routerLink="/tabs/competitions/new" [queryParams]="{ entry: 'my_leagues' }" routerDirection="forward">
                <ion-icon slot="icon-only" name="add-outline" aria-label="New competition" />
              </ion-button>
            }
          } @else {
            <ion-button type="button" routerLink="/login">Sign in</ion-button>
          }
        </ion-buttons>
      </ion-toolbar>
    </ion-header>

    <ion-content fullscreen="true">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)">
        <ion-refresher-content />
      </ion-refresher>

      <div class="page-body">
        @if (!auth.isAuthenticated() && (loading() || error() || competitions().length === 0)) {
          <ng-container [ngTemplateOutlet]="createBanner" />
        }
        @for (invite of competitionInvites.pending(); track invite.id) {
          <div class="pick-banner">
            <p>
              <strong>{{ invite.invited_by_name || 'An organiser' }}</strong> invited you to
              <strong>{{ invite.competition_name }}</strong>.
            </p>
            <ion-button
              size="small"
              (click)="competitionInvites.accept(invite)"
              [disabled]="competitionInvites.answering() === invite.id"
            >
              Accept
            </ion-button>
            <ion-button
              size="small"
              fill="outline"
              (click)="competitionInvites.decline(invite)"
              [disabled]="competitionInvites.answering() === invite.id"
            >
              Decline
            </ion-button>
          </div>
        }
        @for (pick of competitionInvites.teamPicks(); track pick.id) {
          <div class="pick-banner">
            <p>
              <strong>{{ pick.team_name }}</strong> picked you in {{ pick.competition_name }}.
            </p>
            <ion-button
              size="small"
              (click)="competitionInvites.answerPick(pick, 'accept')"
              [disabled]="competitionInvites.answering() === pick.id"
            >
              Accept
            </ion-button>
            <ion-button
              size="small"
              fill="outline"
              (click)="competitionInvites.answerPick(pick, 'decline')"
              [disabled]="competitionInvites.answering() === pick.id"
            >
              Decline
            </ion-button>
          </div>
        }
        @if (loading()) {
          @for (placeholder of [1, 2, 3]; track placeholder) {
            <div class="fm-card">
              <ion-skeleton-text animated style="width: 55%; height: 20px" />
              <ion-skeleton-text animated style="width: 35%" />
              <ion-skeleton-text animated style="width: 80%" />
            </div>
          }
        } @else if (error()) {
        <div class="fm-empty">
          <ion-icon name="flag-outline" aria-hidden="true" />
          <h3>Could not load your competitions</h3>
          <p>{{ error() }}</p>
          <ion-button fill="clear" (click)="load()">Try again</ion-button>
        </div>
      } @else if (listIsEmpty()) {
        <a class="sample-pin" href="/tabs/competitions/sample" target="_blank" rel="noopener">
          Not sure yet? Look inside a finished league →
        </a>
        <div class="fm-empty">
          <ion-icon name="trophy-outline" aria-hidden="true" />
          <h3>No competitions yet</h3>
          <p>Free for community leagues. No team limit, no card.</p>
          <ion-button type="button" routerLink="/tabs/competitions/new" [queryParams]="{ entry: 'my_leagues' }" routerDirection="forward">
            Create a competition
          </ion-button>
        </div>
      } @else if (competitions().length === 0 && deleted().length === 0) {
        <div class="fm-empty">
          <ion-icon name="trophy-outline" aria-hidden="true" />
          <h3>No featured leagues yet</h3>
          <p>
            Public leagues appear here once organisers feature them. Open one to see the
            table, fixtures and feed — no account needed.
          </p>
        </div>
      } @else {
        @if (realCompetitions().length > 0) {
        <div class="league-grid main-grid">
        @for (competition of realCompetitions(); track competition.id; let index = $index) {
          <fm-competition-card
            [style.--i]="index"
            [competition]="competition"
            social
            expandable
            shortcuts
            [showMenu]="true"
            (open)="openCompetition(competition.id)"
            (menuClick)="openMenu(competition)"
          />
        }
        </div>
        }

        @if (demoCompetitions().length > 0) {
          <div class="demo-section">
            <div class="demo-head">
              <div>
                <p class="demo-eyebrow">One-hour demos</p>
                <h3>{{ demoCompetitions().length }} demo competition{{ demoCompetitions().length === 1 ? '' : 's' }}</h3>
              </div>
              <ion-button
                size="small"
                fill="outline"
                type="button"
                (click)="toggleDemos()"
              >
                {{ showDemos() ? 'Hide' : 'Show' }}
              </ion-button>
            </div>
            @if (showDemos()) {
              <div class="league-grid">
              @for (competition of demoCompetitions(); track competition.id; let index = $index) {
                <fm-competition-card
                  [style.--i]="index"
                  [competition]="competition"
                  social
                  expandable
                  shortcuts
                  [showMenu]="true"
                  (open)="openCompetition(competition.id)"
                  (menuClick)="openMenu(competition)"
                />
              }
              </div>
            } @else {
              <p class="demo-hidden">
                Demos stay on this page until they expire. Tap Show to open them again.
              </p>
            }
          </div>
        }

        @if (deleted().length > 0) {
          <div class="deleted-section">
            <p class="demo-eyebrow">Deleted</p>
            <h3>Restore a competition</h3>
            <p class="demo-hidden">
              These are hidden from Create competitions. Scores, fixtures and the feed are still kept.
            </p>
            @for (competition of deleted(); track competition.id) {
              <div class="deleted-row">
                <span>{{ competition.name }}</span>
                <ion-button size="small" fill="outline" type="button" (click)="restore(competition)">
                  Restore
                </ion-button>
                <ion-button
                  size="small"
                  fill="clear"
                  color="danger"
                  type="button"
                  (click)="confirmPurge(competition)"
                >
                  Delete permanently
                </ion-button>
              </div>
            }
          </div>
        }

        @if (realCompetitions().length === 0 && demoCompetitions().length > 0 && !showDemos()) {
          <div class="fm-empty compact">
            <ion-icon name="hourglass-outline" aria-hidden="true" />
            <h3>Only demos right now</h3>
            <p>Show the one-hour demos above, or create your own competition.</p>
          </div>
        }

        <!-- Competitions are the point of this page, so they come first. -->
        <ng-container [ngTemplateOutlet]="createBanner" />

        <p class="footnote">
          <ion-badge color="light">{{ visibleCount() }}</ion-badge>
          shown · last refreshed {{ refreshedAt() | date: 'shortTime' }}
        </p>
      }

      </div>

      <ng-template #createBanner>
        <fm-page-hero
          [eyebrow]="'Create competitions'"
          [title]="auth.isAuthenticated() ? 'Your competitions, live.' : 'See how a competition runs.'"
          subtitle="Run as many competitions as you need, each with its own scoring, table and feed."
          image="assets/landing/moment-fans.jpg"
          compact
        >
          <ion-button
            size="small"
            type="button"
            [routerLink]="auth.isAuthenticated() ? '/tabs/competitions/new' : '/register'"
            [queryParams]="auth.isAuthenticated() ? { entry: 'my_leagues' } : null"
            routerDirection="forward"
          >
            {{ auth.isAuthenticated() ? 'Create a competition' : 'Create an account' }}
          </ion-button>
        </fm-page-hero>
      </ng-template>

      @if (auth.isAuthenticated() && hasOwnLeagues()) {
      <ion-fab slot="fixed" vertical="bottom" horizontal="end">
        <ion-fab-button
          type="button"
          routerLink="/tabs/competitions/new"
          [queryParams]="{ entry: 'my_leagues' }"
          routerDirection="forward"
          aria-label="New competition"
        >
          <ion-icon name="add-outline" />
        </ion-fab-button>
      </ion-fab>
      }
    </ion-content>
  `,
  styles: [
    `
      .title-link {
        color: inherit;
        text-decoration: none;
        cursor: pointer;
      }

      .sample-pin {
        display: block;
        margin: 16px 16px 0;
        padding: 14px 16px;
        border-radius: 14px;
        background: color-mix(in srgb, var(--ion-color-primary) 12%, transparent);
        color: var(--ion-color-primary, #12382c);
        font-weight: 650;
        line-height: 1.4;
        text-decoration: none;
      }

      .fm-empty ion-button {
        margin-top: 16px;
      }

      .lede {
        margin: 16px 20px 4px;
        font-size: 0.82rem;
        line-height: 1.45;
        color: var(--ion-color-medium);
      }

      .footnote {
        text-align: center;
        color: var(--ion-color-medium);
        font-size: 0.78rem;
        margin: 20px 16px 96px;
      }

      .page-body {
        position: relative;
        z-index: 1;
      }

      .pick-banner {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        margin: 12px 16px 0;
        padding: 12px 14px;
        border-radius: 14px;
        background: color-mix(in srgb, var(--ion-color-primary) 12%, transparent);
      }

      .pick-banner p {
        flex: 1 1 160px;
        margin: 0;
        font-size: 0.9rem;
        line-height: 1.4;
      }

      .demo-section {
        margin: 20px 16px 8px;
        padding: 14px 0 4px;
        border-top: 1px solid color-mix(in srgb, var(--ion-color-medium) 28%, transparent);
      }

      .demo-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin: 0 0 8px;
        padding: 0 2px;
      }

      .demo-eyebrow {
        margin: 0;
        font-size: 0.72rem;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--ion-color-medium);
      }

      .demo-head h3 {
        margin: 2px 0 0;
        font-size: 1rem;
        font-weight: 650;
      }

      /* Match the public competition cards on the landing page. */
      .league-grid {
        --landing-card-width: 100%;
        display: grid;
        grid-template-columns: repeat(auto-fill, min(100%, var(--landing-card-width)));
        justify-content: start;
        align-items: start;
        gap: 12px;
      }

      .league-grid fm-competition-card {
        display: block;
        min-width: 0;
        width: 100%;
      }

      .main-grid {
        margin: 12px;
      }

      .demo-section {
        margin-left: 12px;
        margin-right: 12px;
      }

      @media (min-width: 880px) {
        .league-grid {
          --landing-card-width: calc((100vw - 56px - 260px - 16px - 12px) / 2);
        }
        .main-grid {
          margin: 12px 28px;
        }
        .demo-section {
          margin-left: 28px;
          margin-right: 28px;
        }
      }

      @media (min-width: 1200px) {
        .league-grid {
          --landing-card-width: calc((100vw - 56px - 260px - 16px - 24px) / 3);
        }
      }

      @media (min-width: 1280px) {
        .league-grid {
          --landing-card-width: calc((100vw - 72px - 260px - 16px - 24px) / 3);
        }
        .main-grid {
          margin: 14px 36px;
        }
        .demo-section {
          margin-left: 36px;
          margin-right: 36px;
        }
      }

      .demo-hidden {
        margin: 0 2px 8px;
        font-size: 0.86rem;
        line-height: 1.45;
        color: var(--ion-color-medium);
      }

      .fm-empty.compact {
        margin-top: 8px;
        padding-top: 12px;
        padding-bottom: 12px;
      }

      .deleted-section {
        margin: 8px 16px 16px;
        padding-top: 8px;
      }

      .deleted-section h3 {
        margin: 2px 0 0;
        font-size: 1rem;
        font-weight: 650;
      }

      .deleted-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin: 8px 0;
        padding: 10px 12px;
        border-radius: 12px;
        background: var(--ion-color-step-50, #f4f5f8);
      }

      .deleted-row span {
        font-weight: 650;
      }
    `,
  ],
})
export class CompetitionListPage {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  readonly releases = inject(ReleasesService);
  private readonly router = inject(Router);
  private readonly sheets = inject(ActionSheetController);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);

  readonly competitions = signal<Competition[]>([]);
  readonly deleted = signal<Competition[]>([]);
  readonly competitionInvites = inject(InvitesService);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly refreshedAt = signal(new Date());
  readonly showDemos = signal(CompetitionListPage.readShowDemos());

  readonly realCompetitions = computed(() =>
    this.competitions().filter((competition) => !competition.is_demo),
  );
  readonly demoCompetitions = computed(() =>
    this.competitions().filter((competition) => competition.is_demo),
  );
  readonly visibleCount = computed(
    () =>
      this.realCompetitions().length +
      (this.showDemos() ? this.demoCompetitions().length : 0),
  );
  readonly hasOwnLeagues = computed(
    () => this.competitions().length > 0 || this.deleted().length > 0,
  );
  readonly listIsEmpty = computed(
    () =>
      this.auth.isAuthenticated() &&
      !this.loading() &&
      !this.error() &&
      !this.hasOwnLeagues(),
  );

  constructor() {
    // A new invite or an answered one changes this list.
    this.competitionInvites.arrived.pipe(takeUntilDestroyed()).subscribe(() => this.load(false));
  }

  ionViewWillEnter(): void {
    this.load(this.competitions().length === 0);
    this.competitionInvites.refresh();
  }

  toggleDemos(): void {
    const next = !this.showDemos();
    this.showDemos.set(next);
    try {
      localStorage.setItem(SHOW_DEMOS_KEY, next ? '1' : '0');
    } catch {
      /* private mode — preference stays in memory for this visit */
    }
  }

  private static readShowDemos(): boolean {
    try {
      const raw = localStorage.getItem(SHOW_DEMOS_KEY);
      if (raw === '0') return false;
      if (raw === '1') return true;
    } catch {
      /* ignore */
    }
    return true;
  }

  private listQuery(): { mine?: boolean; show_on_landing?: boolean; page_size: number } {
    return this.auth.isAuthenticated()
      ? { mine: true, page_size: 50 }
      : { show_on_landing: true, page_size: 50 };
  }

  load(showSpinner = true): void {
    if (showSpinner) this.loading.set(true);
    this.error.set(null);

    this.api.listCompetitions(this.listQuery()).subscribe({
      next: (page) => {
        this.competitions.set(page.results);
        this.refreshedAt.set(new Date());
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(extractErrorMessage(err));
        this.loading.set(false);
      },
    });
    this.loadDeleted();
  }

  refresh(event: RefresherCustomEvent): void {
    this.api.listCompetitions(this.listQuery()).subscribe({
      next: (page) => {
        this.competitions.set(page.results);
        this.refreshedAt.set(new Date());
        void event.target.complete();
      },
      error: () => void event.target.complete(),
    });
    this.loadDeleted();
    this.competitionInvites.refresh();
  }

  openCompetition(id: string): void {
    void this.router.navigate(['/tabs/competitions', id]);
  }

  async openMenu(competition: Competition): Promise<void> {
    const buttons: { text: string; role?: string; handler?: () => void }[] = [
      { text: 'Share', handler: () => void this.share(competition) },
    ];
    if (competition.my_role === 'owner' || competition.my_role === 'admin') {
      buttons.push({
        text: 'Settings',
        handler: () =>
          void this.router.navigate(['/tabs/competitions', competition.id, 'setup']),
      });
    }
    if (competition.my_role === 'owner') {
      buttons.push({
        text: 'Delete',
        role: 'destructive',
        handler: () =>
          void this.router.navigate(['/tabs/competitions', competition.id, 'setup'], {
            queryParams: { section: 'danger' },
          }),
      });
    }
    buttons.push({ text: 'Cancel', role: 'cancel' });
    const sheet = await this.sheets.create({ header: competition.name, buttons });
    await sheet.present();
  }

  restore(competition: Competition): void {
    this.api.restoreCompetition(competition.id).subscribe({
      next: () => {
        this.deleted.update((current) => current.filter((item) => item.id !== competition.id));
        this.load(false);
        void this.toast(`${competition.name} is back on Create competitions.`, 'success');
      },
      error: (err: unknown) => {
        void this.toast(extractErrorMessage(err, 'Could not restore that competition.'), 'danger');
      },
    });
  }

  async confirmPurge(competition: Competition): Promise<void> {
    const alert = await this.alerts.create({
      header: `Delete ${competition.name} permanently?`,
      message: 'Scores, fixtures and the feed are removed. This cannot be undone.',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Delete permanently',
          role: 'destructive',
          handler: () => this.purge(competition),
        },
      ],
    });
    await alert.present();
  }

  purge(competition: Competition): void {
    this.api.purgeCompetition(competition.id).subscribe({
      next: () => {
        this.deleted.update((current) => current.filter((item) => item.id !== competition.id));
        void this.toast(`${competition.name} was permanently deleted.`, 'success');
      },
      error: (err: unknown) => {
        void this.toast(extractErrorMessage(err, 'Could not permanently delete that competition.'), 'danger');
      },
    });
  }

  private loadDeleted(): void {
    if (!this.auth.isAuthenticated()) {
      this.deleted.set([]);
      return;
    }
    this.api.listCompetitions({ deleted: true, page_size: 50 }).subscribe({
      next: (page) => this.deleted.set(page.results),
      error: () => this.deleted.set([]),
    });
  }

  private async share(competition: Competition): Promise<void> {
    const url = `${location.origin}/tabs/competitions/${competition.id}`;
    const nav = navigator as Navigator & { share?: (data: ShareData) => Promise<void> };
    if (typeof nav.share === 'function') {
      try {
        await nav.share({ title: competition.name, url });
        return;
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      void this.toast('Link copied.', 'success');
    } catch {
      void this.toast(url, 'medium');
    }
  }

  private async toast(message: string, color: string): Promise<void> {
    const toast = await this.toasts.create({ message, color, duration: 2600 });
    await toast.present();
  }
}
