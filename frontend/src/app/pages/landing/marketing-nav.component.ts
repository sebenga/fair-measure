import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonIcon, IonSpinner, ToastController } from '@ionic/angular/standalone';

import { LANDING_STATE } from '../../core/auth.guard';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { extractErrorMessage } from '../../core/error-message';
import { ReleasesService } from '../../core/releases.service';
import { AppHeaderComponent } from '../../shared/app-header.component';

/**
 * Same top navigation on the home page, offering pages, auth, and in-app tabs
 * (Discover, leagues, football, profile, and the rest).
 * Desktop: inline links. Mobile: hamburger drawer.
 */
@Component({
  selector: 'fm-marketing-nav',
  standalone: true,
  imports: [RouterLink, IonIcon, IonSpinner, AppHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: block;
      position: relative;
    }
    .nav {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 10px 8px 12px;
      border-radius: 999px;
      background: var(--fm-surface);
      box-shadow: 0 8px 24px rgb(15 23 42 / 6%);
      overflow: visible;
    }
    .brand,
    .ghost,
    .primary,
    .links button,
    .links a,
    .drawer button,
    .drawer a,
    .menu-btn {
      border: 0;
      background: none;
      font: inherit;
      cursor: pointer;
      color: inherit;
      text-decoration: none;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 8px;
      flex: 0 0 auto;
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
    .links {
      display: none;
      flex: 1 1 auto;
      min-width: 0;
      justify-content: center;
      flex-wrap: wrap;
      gap: 10px 14px;
      color: var(--ion-color-medium);
      font-size: 0.92rem;
    }
    .links a,
    .links button {
      padding: 0;
      white-space: nowrap;
    }
    .end {
      display: flex;
      align-items: center;
      gap: 6px;
      flex: 0 0 auto;
      min-width: 0;
    }
    .auth {
      display: none;
      gap: 6px;
      flex: 0 0 auto;
      flex-wrap: wrap;
      justify-content: flex-end;
      max-width: min(100%, 420px);
    }
    .ghost,
    .primary {
      min-height: 36px;
      padding: 0 12px;
      border-radius: 999px;
      font-weight: 700;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
    }
    .ghost {
      background: var(--fm-surface);
      border: 1px solid var(--fm-line);
      color: var(--fm-ink);
    }
    .primary {
      background: var(--fm-gradient);
      color: var(--fm-on-fill);
      box-shadow: 0 8px 18px rgb(14 116 144 / 26%);
    }
    .primary:disabled {
      opacity: 0.7;
    }
    .auth .primary {
      white-space: normal;
      text-align: center;
      line-height: 1.2;
      padding: 6px 12px;
    }
    .menu-btn {
      display: grid;
      place-items: center;
      width: 40px;
      height: 40px;
      border-radius: 999px;
      border: 1px solid var(--fm-line);
      background: var(--fm-surface);
      color: var(--fm-ink);
      flex: 0 0 auto;
    }
    .menu-btn ion-icon {
      font-size: 1.35rem;
    }
    .menu-btn[aria-expanded='true'] {
      background: var(--fm-ink);
      border-color: transparent;
      color: var(--fm-on-fill, #fff);
    }
    .backdrop {
      position: fixed;
      inset: 0;
      z-index: 40;
      border: 0;
      padding: 0;
      background: rgb(15 23 42 / 35%);
      cursor: pointer;
    }
    .drawer {
      position: absolute;
      top: calc(100% + 8px);
      left: 0;
      right: 0;
      z-index: 50;
      display: grid;
      gap: 4px;
      padding: 12px;
      border-radius: 20px;
      background: var(--fm-surface);
      box-shadow: 0 16px 40px rgb(15 23 42 / 16%);
    }
    .drawer a,
    .drawer button.nav-item {
      display: flex;
      align-items: center;
      min-height: 44px;
      padding: 0 12px;
      border-radius: 12px;
      color: var(--fm-ink);
      font-weight: 650;
      text-align: left;
    }
    .drawer a:hover,
    .drawer button.nav-item:hover {
      background: var(--ion-color-step-50, #f1f5f9);
    }
    .drawer .actions {
      display: grid;
      gap: 8px;
      margin-top: 8px;
      padding-top: 10px;
      border-top: 1px solid var(--fm-line);
    }
    .drawer .actions .primary,
    .drawer .actions .ghost {
      width: 100%;
    }
    .mobile-inbox {
      display: grid;
    }
    @media (min-width: 880px) {
      .links {
        display: flex;
      }
      .auth {
        display: flex;
      }
      .menu-btn,
      .mobile-inbox,
      .drawer,
      .backdrop {
        display: none !important;
      }
    }
  `,
  template: `
    @if (auth.isAuthenticated()) {
      <fm-app-header />
    } @else {
    <header class="nav">
      <button type="button" class="brand" (click)="closeMenu(); goLanding()">
        <span class="logo" aria-hidden="true"><span></span></span>
        Fair Measure
      </button>
      <nav class="links" aria-label="Site">
        <button type="button" (click)="goLanding()">Home</button>
        <button type="button" (click)="goHomeSection('try')">Demos</button>
        <button type="button" (click)="goHomeSection('public')">Who uses it</button>
        @if (releases.isOpen('kids')) {
          <a routerLink="/child-development">Kids</a>
        }
        <a routerLink="/corporate">Corporate</a>
        <a routerLink="/government">Government</a>
        <a routerLink="/sponsors">Sponsors</a>
        <a routerLink="/contact">Contact</a>
      </nav>
      <div class="end">
        <div class="auth">
          @if (!auth.isAuthenticated()) {
            @if (showDemoCta()) {
              <button
                type="button"
                class="primary"
                [disabled]="demoBusy()"
                (click)="startSoccerDemo()"
              >
                @if (demoBusy()) {
                  <ion-spinner name="crescent" />
                  Starting…
                } @else {
                  Try a demo, no account needed
                }
              </button>
            }
            <a class="ghost" routerLink="/register">Sign up free</a>
          }
        </div>
        <button
          type="button"
          class="menu-btn"
          [attr.aria-expanded]="menuOpen()"
          aria-controls="fm-mobile-nav"
          aria-label="Open menu"
          (click)="toggleMenu()"
        >
          <ion-icon [name]="menuOpen() ? 'close-outline' : 'menu-outline'" aria-hidden="true" />
        </button>
      </div>
    </header>

    @if (menuOpen()) {
      <button type="button" class="backdrop" aria-label="Close menu" (click)="closeMenu()"></button>
      <nav id="fm-mobile-nav" class="drawer" aria-label="Site">
        <button type="button" class="nav-item" (click)="menuGoLanding()">Home</button>
        <button type="button" class="nav-item" (click)="menuGoSection('try')">Demos</button>
        <button type="button" class="nav-item" (click)="menuGoSection('public')">Who uses it</button>
        @if (releases.isOpen('kids')) {
          <a routerLink="/child-development" (click)="closeMenu()">Child development</a>
        }
        <a routerLink="/corporate" (click)="closeMenu()">Corporate</a>
        <a routerLink="/government" (click)="closeMenu()">Government</a>
        <a routerLink="/sponsors" (click)="closeMenu()">Sponsors</a>
        <a routerLink="/contact" (click)="closeMenu()">Contact</a>
        <div class="actions">
          @if (!auth.isAuthenticated()) {
            @if (showDemoCta()) {
              <button
                type="button"
                class="primary"
                [disabled]="demoBusy()"
                (click)="startSoccerDemo()"
              >
                @if (demoBusy()) {
                  <ion-spinner name="crescent" />
                  Starting…
                } @else {
                  Try a demo, no account needed
                }
              </button>
            }
            <a class="ghost" routerLink="/register" (click)="closeMenu()">Sign up free</a>
            <a class="ghost" routerLink="/login" (click)="closeMenu()">Sign in</a>
          }
        </div>
      </nav>
    }
    }
  `,
})
export class MarketingNavComponent {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly toasts = inject(ToastController);
  readonly auth = inject(AuthService);
  readonly releases = inject(ReleasesService);

  /** Home page can scroll in place; other pages navigate home then land on the section. */
  readonly homeMode = input(false);
  /** Match the home header: show the soccer demo CTA when signed out. */
  readonly showDemoCta = input(true);

  readonly demoBusy = signal(false);
  readonly menuOpen = signal(false);

  toggleMenu(): void {
    this.menuOpen.update((open) => !open);
  }

  closeMenu(): void {
    this.menuOpen.set(false);
  }

  menuGoLanding(): void {
    this.closeMenu();
    this.goLanding();
  }

  menuGoSection(id: 'try' | 'public' | 'top'): void {
    this.closeMenu();
    this.goHomeSection(id);
  }

  /** Always open the marketing landing page (not My leagues). */
  goLanding(fragment?: 'try' | 'public' | 'top'): void {
    if (this.homeMode() && (!fragment || fragment === 'top')) {
      this.scrollTo('top');
      return;
    }
    if (this.homeMode() && fragment) {
      this.scrollTo(fragment);
      return;
    }

    const path = this.auth.isAuthenticated() ? '/tabs/home' : '/';
    void this.router
      .navigate([path], {
        state: LANDING_STATE,
        fragment: fragment && fragment !== 'top' ? fragment : undefined,
      })
      .then(() => {
        if (fragment && fragment !== 'top') {
          setTimeout(() => this.scrollTo(fragment), 80);
        } else {
          setTimeout(() => this.scrollTo('top'), 80);
        }
      });
  }

  goHomeSection(id: 'try' | 'public' | 'top'): void {
    this.goLanding(id);
  }

  private scrollTo(id: string): void {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  startSoccerDemo(): void {
    if (this.demoBusy()) return;
    this.closeMenu();
    this.demoBusy.set(true);
    this.api.tryDemo('soccer').subscribe({
      next: (payload) => {
        if (payload.access && payload.refresh && payload.user) {
          this.auth.acceptSession({
            access: payload.access,
            refresh: payload.refresh,
            user: payload.user,
          });
        }
        this.demoBusy.set(false);
        void this.router.navigateByUrl(`/tabs/competitions/${payload.competition_id}/setup`, {
          replaceUrl: true,
        });
      },
      error: async (err: unknown) => {
        this.demoBusy.set(false);
        const toast = await this.toasts.create({
          message: extractErrorMessage(err, 'Could not start that demo.'),
          duration: 3200,
          color: 'danger',
        });
        await toast.present();
      },
    });
  }
}
