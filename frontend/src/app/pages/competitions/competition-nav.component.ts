import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injectable,
  OnInit,
  booleanAttribute,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { competitionTabCommands, type CompetitionTab } from '../../core/competition-id.guard';
import { IonIcon, IonLabel, IonSegment, IonSegmentButton, IonToolbar } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  calendarOutline,
  chatbubblesOutline,
  checkmarkCircleOutline,
  gitNetworkOutline,
  mailOutline,
  optionsOutline,
  podiumOutline,
  starOutline,
  trophyOutline,
} from 'ionicons/icons';

import type { CompetitionDetail } from '../../core/models';
import {
  isKidsBoard,
  isKpiBoard,
  isPointsTable,
  kidsHidesRanking,
  showsCup,
  showsFantasy,
} from '../../core/models';
import { ReleasesService } from '../../core/releases.service';
import { showsContest } from '../../core/contest';

export type CompetitionNavTab =
  | 'feed'
  | 'fixtures'
  | 'cup'
  | 'standings'
  | 'fantasy'
  | 'partners'
  | 'approvals'
  | 'contest'
  | 'setup';

/** Keep navigation items visible while the next competition page loads. */
@Injectable({ providedIn: 'root' })
class CompetitionNavCache {
  private readonly auth = inject(AuthService);
  private readonly entries = new Map<string, CompetitionDetail>();
  private session = '';

  private syncSession(): void {
    const session = this.auth.isAuthenticated() ? `user:${this.auth.user()?.id ?? ''}` : 'guest';
    if (session !== this.session) {
      this.entries.clear();
      this.session = session;
    }
  }

  get(id: string | null): CompetitionDetail | null {
    this.syncSession();
    return id ? (this.entries.get(id) ?? null) : null;
  }

  set(competition: CompetitionDetail): void {
    this.syncSession();
    this.entries.delete(competition.id);
    this.entries.set(competition.id, competition);
    if (this.entries.size > 20) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
  }

  delete(id: string): void {
    this.entries.delete(id);
  }
}

@Component({
  selector: 'fm-competition-nav',
  standalone: true,
  imports: [IonToolbar, IonSegment, IonSegmentButton, IonLabel, IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // display:contents so ion-toolbar is a direct layout child of ion-header and stays pinned.
  host: { class: 'fm-competition-nav' },
  template: `
    @if (!subpage()) {
    <ion-toolbar class="comp-nav-bar">
      <ion-segment [value]="active()" [scrollable]="true">
        <ion-segment-button value="feed" (click)="pick('feed')">
          <ion-label>Feed</ion-label>
        </ion-segment-button>
        @if (showsFixtures()) {
          <ion-segment-button value="fixtures" (click)="pick('fixtures')">
            <ion-label>Fixtures</ion-label>
          </ion-segment-button>
        }
        @if (showsCupTab()) {
          <ion-segment-button value="cup" (click)="pick('cup')">
            <ion-label>Cup</ion-label>
          </ion-segment-button>
        }
        @if (showsContestTab()) {
          <ion-segment-button value="contest" (click)="pick('contest')">
            <ion-label>Contest</ion-label>
          </ion-segment-button>
        }
        @if (showsTable()) {
          <ion-segment-button value="standings" (click)="pick('standings')">
            <ion-label>{{ growthLabel() ? 'Growth' : 'Table' }}</ion-label>
          </ion-segment-button>
        }
        @if (showsFantasyTab()) {
          <ion-segment-button value="fantasy" (click)="pick('fantasy')">
            <ion-label>Fantasy</ion-label>
          </ion-segment-button>
        }
        <ion-segment-button value="partners" (click)="pick('partners')">
          <ion-label>Inbox</ion-label>
        </ion-segment-button>
        @if (showsApprovals()) {
          <ion-segment-button value="approvals" (click)="pick('approvals')">
            <ion-label>Approvals</ion-label>
          </ion-segment-button>
        }
        @if (manager()) {
          <ion-segment-button value="setup" (click)="pick('setup')">
            <ion-label>Setup</ion-label>
          </ion-segment-button>
        }
      </ion-segment>
    </ion-toolbar>
    }
    <nav class="comp-side-nav" aria-label="Competition sections">
      <p class="comp-side-title">Competition</p>
      @for (item of items(); track item.key) {
        <button
          type="button"
          [class.active]="active() === item.key"
          [attr.aria-current]="active() === item.key ? 'page' : null"
          (click)="pick(item.key)"
        >
          <ion-icon [name]="item.icon" aria-hidden="true" />
          <span>{{ item.label }}</span>
        </button>
      }
    </nav>
  `,
  styles: [
    `
      :host {
        display: contents;
      }
      .comp-side-nav {
        display: none;
      }
      @media (min-width: 900px) {
        .comp-nav-bar {
          display: none;
        }
        .comp-side-nav {
          grid-area: side;
          box-sizing: border-box;
          display: flex;
          flex-direction: column;
          gap: 4px;
          min-height: 0;
          width: 220px;
          padding: 16px 10px 24px;
          overflow-y: auto;
          background: var(--ion-background-color, #fff);
          border-right: 1px solid var(--ion-color-step-150, #e4e6ea);
          z-index: 10;
        }
      }
      .comp-side-title {
        margin: 0 8px 6px;
        color: var(--ion-color-medium);
        font-size: 0.7rem;
        font-weight: 700;
        letter-spacing: 0.04em;
        text-transform: uppercase;
      }
      .comp-side-nav button {
        display: flex;
        align-items: center;
        flex: none;
        gap: 8px;
        width: 100%;
        padding: 10px 10px;
        border: 0;
        border-radius: 10px;
        background: transparent;
        color: var(--ion-text-color, #0f172a);
        font: inherit;
        font-size: 0.92rem;
        font-weight: 600;
        text-align: left;
        cursor: pointer;
      }
      .comp-side-nav ion-icon {
        flex: none;
        font-size: 18px;
        color: var(--ion-color-medium);
      }
      .comp-side-nav button:hover {
        background: var(--ion-color-step-50, #f4f5f8);
      }
      .comp-side-nav button.active {
        background: color-mix(in srgb, var(--ion-color-primary) 12%, transparent);
        color: var(--ion-color-primary);

        ion-icon {
          color: var(--ion-color-primary);
        }
      }
      .comp-side-nav button:focus-visible {
        outline: 2px solid var(--ion-color-primary);
        outline-offset: -2px;
      }
      .comp-nav-bar {
        --background: var(--ion-toolbar-background, var(--ion-background-color, #fff));
        position: sticky;
        top: 0;
        z-index: 20;
      }
    `,
  ],
})
export class CompetitionNavComponent implements OnInit {
  private readonly releases = inject(ReleasesService);
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly loaded = signal<CompetitionDetail | null>(null);
  private readonly cache = inject(CompetitionNavCache);
  private readonly cacheRevision = signal(0);

  constructor() {
    addIcons({
      calendarOutline,
      chatbubblesOutline,
      checkmarkCircleOutline,
      gitNetworkOutline,
      mailOutline,
      optionsOutline,
      podiumOutline,
      starOutline,
      trophyOutline,
    });
  }

  readonly competition = input<CompetitionDetail | null>(null);
  readonly active = input<CompetitionNavTab | ''>('feed');
  readonly canManage = input(false);
  readonly selected = output<CompetitionNavTab>();
  /** Desktop-only sidebar for secondary pages within a competition. */
  readonly subpage = input(false, { transform: booleanAttribute });
  private routeId(): string | null {
    const params = this.route.snapshot.paramMap;
    return params.get('id') || params.get('competitionId');
  }

  private readonly data = computed(() => {
    this.cacheRevision();
    const current = this.competition() ?? this.loaded();
    if (current) {
      this.cache.set(current);
      return current;
    }
    return this.cache.get(this.routeId());
  });
  protected readonly manager = computed(() => {
    if (!this.subpage() && this.competition()) return this.canManage();
    const role = this.data()?.my_role;
    return role === 'owner' || role === 'admin';
  });

  ngOnInit(): void {
    if (!this.subpage()) return;
    const params = this.route.snapshot.paramMap;
    const id = params.get('id') || params.get('competitionId');
    if (id) {
      this.api
        .getCompetition(id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: (competition) => this.loaded.set(competition), error: () => {
              this.cache.delete(id);
              this.loaded.set(null);
              this.cacheRevision.update((value) => value + 1);
            } });
    }
  }

  readonly growthLabel = computed(() => {
    const competition = this.data();
    return competition ? isKidsBoard(competition) && kidsHidesRanking(competition) : false;
  });

  showsFixtures(): boolean {
    const competition = this.data();
    return competition ? !isPointsTable(competition) : false;
  }

  showsCupTab(): boolean {
    return showsCup(this.data());
  }

  showsContestTab(): boolean {
    return showsContest(this.data());
  }

  showsTable(): boolean {
    return this.data()?.format !== 'knockout';
  }

  showsFantasyTab(): boolean {
    const competition = this.data();
    return competition ? showsFantasy(competition) && this.releases.isOpen('fantasy') : false;
  }

  showsApprovals(): boolean {
    const competition = this.data();
    if (!competition || !this.manager()) return false;
    return isKpiBoard(competition) && Boolean(competition.settings_json?.['require_manager_approval']);
  }

  readonly items = computed(() => {
    const items: { key: CompetitionNavTab; label: string; icon: string }[] = [
      { key: 'feed', label: 'Feed', icon: 'chatbubbles-outline' },
    ];
    if (this.showsFixtures()) items.push({ key: 'fixtures', label: 'Fixtures', icon: 'calendar-outline' });
    if (this.showsCupTab()) items.push({ key: 'cup', label: 'Cup', icon: 'git-network-outline' });
    if (this.showsContestTab()) items.push({ key: 'contest', label: 'Contest', icon: 'trophy-outline' });
    if (this.showsTable()) {
      items.push({ key: 'standings', label: this.growthLabel() ? 'Growth' : 'Table', icon: 'podium-outline' });
    }
    if (this.showsFantasyTab()) items.push({ key: 'fantasy', label: 'Fantasy', icon: 'star-outline' });
    items.push({ key: 'partners', label: 'Inbox', icon: 'mail-outline' });
    if (this.showsApprovals()) {
      items.push({ key: 'approvals', label: 'Approvals', icon: 'checkmark-circle-outline' });
    }
    if (this.manager()) items.push({ key: 'setup', label: 'Setup', icon: 'options-outline' });
    return items;
  });

  pick(tab: CompetitionNavTab): void {
    if (this.subpage()) {
      const params = this.route.snapshot.paramMap;
      const id = this.data()?.id || params.get('id') || params.get('competitionId');
      if (!id) return;
      if (tab === 'setup') {
        void this.router.navigate(['/tabs/competitions', id, 'setup']);
      } else {
        void this.router.navigate(competitionTabCommands(id, tab as CompetitionTab));
      }
      return;
    }
    this.selected.emit(tab);
  }
}
