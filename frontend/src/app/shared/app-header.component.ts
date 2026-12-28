import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { chevronDownOutline, logOutOutline, personCircleOutline } from 'ionicons/icons';
import { filter } from 'rxjs';

import { LANDING_STATE } from '../core/auth.guard';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { type Competition, isKidsBoard } from '../core/models';
import { ReleasesService } from '../core/releases.service';
import { InboxTrayComponent } from './inbox-tray.component';

const BOARD_PATH = /^\/tabs\/(?:competitions|family)\/([0-9a-f-]{36})/i;

/** The signed-in header: board switcher, notifications, My boards and the profile menu. */
@Component({
  selector: 'fm-app-header',
  standalone: true,
  imports: [RouterLink, IonIcon, InboxTrayComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'close()' },
  template: `
    <header class="bar">
      <a class="brand" routerLink="/tabs/competitions" aria-label="Fair Measure" (click)="close()">
        <span class="logo" aria-hidden="true"><span></span></span>
        <span class="brand-name">Fair Measure</span>
      </a>

      <div class="menu-wrap switcher">
        <button
          type="button"
          class="switch"
          aria-haspopup="menu"
          [attr.aria-expanded]="open() === 'boards'"
          (click)="toggle('boards')"
        >
          <span>{{ currentName() }}</span>
          <ion-icon name="chevron-down-outline" aria-hidden="true" />
        </button>
        @if (open() === 'boards') {
          <div class="menu" role="menu" aria-label="Switch board">
            @for (board of boards(); track board.id) {
              <a
                role="menuitem"
                [routerLink]="link(board)"
                [class.on]="board.id === currentId()"
                (click)="close()"
              >
                {{ board.name }}
              </a>
            } @empty {
              <p>{{ loaded() ? 'No boards yet.' : 'Loading…' }}</p>
            }
            <a role="menuitem" class="foot" routerLink="/tabs/competitions/new" (click)="close()">
              New board
            </a>
          </div>
        }
      </div>

      <nav class="links" aria-label="Site">
        <button type="button" (click)="goHome()">Home</button>
        @if (releases.isOpen('kids')) {
          <a routerLink="/child-development" (click)="close()">Kids</a>
        }
        <a routerLink="/corporate" (click)="close()">Corporate</a>
        <a routerLink="/government" (click)="close()">Government</a>
        <a routerLink="/sponsors" (click)="close()">Sponsors</a>
        <a routerLink="/contact" (click)="close()">Contact</a>
      </nav>

      <div class="end">
        <fm-inbox-tray />
        <a class="primary" routerLink="/tabs/competitions" (click)="close()">My boards</a>
        <div class="menu-wrap">
          <button
            type="button"
            class="avatar"
            aria-label="Profile menu"
            aria-haspopup="menu"
            [attr.aria-expanded]="open() === 'profile'"
            (click)="toggle('profile')"
          >
            {{ initials() }}
          </button>
          @if (open() === 'profile') {
            <div class="menu right" role="menu" aria-label="Profile">
              <p>{{ auth.user()?.display_name || auth.user()?.email }}</p>
              <a role="menuitem" routerLink="/tabs/profile" (click)="close()">
                <ion-icon name="person-circle-outline" aria-hidden="true" /> Profile
              </a>
              <button type="button" role="menuitem" (click)="signOut()">
                <ion-icon name="log-out-outline" aria-hidden="true" /> Sign out
              </button>
            </div>
          }
        </div>
      </div>
    </header>
    @if (open()) {
      <button type="button" class="scrim" aria-label="Close menu" (click)="close()"></button>
    }
  `,
  styles: `
    :host {
      display: block;
      position: relative;
    }
    .bar {
      position: relative;
      z-index: 2;
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 8px 10px 8px 12px;
      border-radius: 999px;
      background: var(--fm-surface);
      box-shadow: 0 8px 24px rgb(15 23 42 / 6%);
    }
    a,
    button {
      font: inherit;
      color: var(--fm-ink);
      text-decoration: none;
      cursor: pointer;
    }
    button {
      border: 0;
      background: none;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 8px;
      font-weight: 750;
      white-space: nowrap;
    }
    .logo {
      width: 26px;
      height: 26px;
      border-radius: 8px;
      display: grid;
      place-items: center;
      background: var(--fm-gradient);
    }
    .logo span {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      border: 2px solid #fff;
    }
    .menu-wrap {
      position: relative;
      min-width: 0;
    }
    .switcher {
      flex: 0 1 auto;
    }
    .links {
      display: none;
      flex: 1 1 auto;
      min-width: 0;
      justify-content: center;
      flex-wrap: wrap;
      gap: 8px 12px;
      color: var(--ion-color-medium);
      font-size: 0.88rem;
    }
    .links a,
    .links button {
      padding: 0;
      white-space: nowrap;
      font-weight: 650;
    }
    .switch {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      max-width: 100%;
      min-height: 36px;
      padding: 0 12px;
      border-radius: 999px;
      background: var(--fm-chip-bg);
      font-weight: 700;
      font-size: 0.92rem;
    }
    .switch span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 260px;
    }
    .switch ion-icon {
      flex: 0 0 auto;
    }
    .end {
      margin-left: auto;
      display: flex;
      align-items: center;
      gap: 8px;
      flex: 0 0 auto;
    }
    .primary {
      display: inline-flex;
      align-items: center;
      min-height: 36px;
      padding: 0 14px;
      border-radius: 999px;
      background: var(--fm-gradient);
      color: var(--fm-on-fill);
      font-weight: 700;
      white-space: nowrap;
    }
    .avatar {
      width: 36px;
      height: 36px;
      border-radius: 50%;
      border: 1px solid var(--fm-line);
      font-weight: 800;
      font-size: 0.82rem;
    }
    .menu {
      position: absolute;
      top: calc(100% + 10px);
      left: 0;
      z-index: 3;
      width: 260px;
      max-height: 60vh;
      overflow: auto;
      display: grid;
      gap: 2px;
      padding: 8px;
      border-radius: 16px;
      background: var(--fm-surface);
      box-shadow: 0 16px 40px rgb(15 23 42 / 18%);
    }
    .menu.right {
      left: auto;
      right: 0;
      width: 220px;
    }
    .menu a,
    .menu button {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 40px;
      padding: 0 10px;
      border-radius: 10px;
      text-align: left;
      font-weight: 600;
      font-size: 0.92rem;
    }
    .menu a:hover,
    .menu button:hover,
    .menu a.on {
      background: var(--fm-chip-bg);
    }
    .menu .foot {
      border-top: 1px solid var(--fm-line);
      border-radius: 0 0 10px 10px;
      color: var(--fm-accent);
    }
    .menu p {
      margin: 4px 10px 6px;
      color: var(--ion-color-medium);
      font-size: 0.84rem;
      overflow-wrap: anywhere;
    }
    .scrim {
      position: fixed;
      inset: 0;
      z-index: 1;
      cursor: default;
    }
    @media (min-width: 880px) {
      .links {
        display: flex;
      }
      .switch span {
        max-width: 140px;
      }
    }
    @media (max-width: 640px) {
      .brand-name {
        display: none;
      }
      .primary {
        padding: 0 10px;
        font-size: 0.84rem;
      }
      .switch span {
        max-width: 120px;
      }
    }
  `,
})
export class AppHeaderComponent {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  readonly auth = inject(AuthService);
  readonly releases = inject(ReleasesService);

  private readonly url = signal(this.router.url);
  readonly boards = signal<Competition[]>([]);
  readonly loaded = signal(false);
  readonly open = signal<'boards' | 'profile' | null>(null);

  readonly currentId = computed(() => BOARD_PATH.exec(this.url())?.[1] ?? '');
  readonly currentName = computed(() => {
    const id = this.currentId();
    return this.boards().find((board) => board.id === id)?.name ?? 'Switch board';
  });
  readonly initials = computed(() => {
    const user = this.auth.user();
    const name = user?.display_name || user?.email || '?';
    return name
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('');
  });

  constructor() {
    addIcons({ chevronDownOutline, logOutOutline, personCircleOutline });
    this.load();
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe((event) => {
        this.url.set(event.urlAfterRedirects);
        this.open.set(null);
        const id = this.currentId();
        if (id && this.loaded() && !this.boards().some((board) => board.id === id)) this.load();
      });
  }

  link(board: Competition): string[] {
    return isKidsBoard(board) ? ['/tabs/family', board.id] : ['/tabs/competitions', board.id];
  }

  toggle(menu: 'boards' | 'profile'): void {
    const next = this.open() === menu ? null : menu;
    this.open.set(next);
    if (next === 'boards') this.load();
  }

  close(): void {
    this.open.set(null);
  }

  goHome(): void {
    this.close();
    void this.router.navigateByUrl('/tabs/home', { state: LANDING_STATE });
  }

  signOut(): void {
    this.close();
    this.auth.logout();
  }

  private load(): void {
    this.api.listCompetitions({ mine: true, page_size: 50 }).subscribe({
      next: (page) => {
        this.boards.set(page.results);
        this.loaded.set(true);
      },
      error: () => this.loaded.set(true),
    });
  }
}
