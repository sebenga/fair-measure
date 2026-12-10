import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonSpinner, ToastController } from '@ionic/angular/standalone';

import { LANDING_STATE } from '../../core/auth.guard';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { extractErrorMessage } from '../../core/error-message';
import { InboxTrayComponent } from '../../shared/inbox-tray.component';

/**
 * Same top navigation on the home page, offering pages, auth, and in-app tabs
 * (Discover, leagues, football, profile, and the rest).
 */
@Component({
  selector: 'fm-marketing-nav',
  standalone: true,
  imports: [RouterLink, IonSpinner, InboxTrayComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: block;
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
    }
    .brand,
    .ghost,
    .primary,
    .links button,
    .links a {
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
      gap: 18px;
      color: var(--ion-color-medium);
      font-size: 0.92rem;
    }
    .links a,
    .links button {
      padding: 0;
    }
    .auth {
      display: flex;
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
    @media (min-width: 880px) {
      .links {
        display: flex;
      }
    }
  `,
  template: `
    <header class="nav">
      <button type="button" class="brand" (click)="goLanding()">
        <span class="logo" aria-hidden="true"><span></span></span>
        Fair Measure
      </button>
      <nav class="links" aria-label="Site">
        <button type="button" (click)="goLanding()">Home</button>
        <button type="button" (click)="goHomeSection('try')">Demos</button>
        <a routerLink="/kids">Kids</a>
        <button type="button" (click)="goHomeSection('public')">Who uses it</button>
        <a routerLink="/corporate">Corporate</a>
        <a routerLink="/government">Government</a>
        <a routerLink="/sponsors">Sponsors</a>
      </nav>
      <div class="auth">
        @if (auth.isAuthenticated()) {
          <fm-inbox-tray />
          <a class="primary" routerLink="/tabs/competitions">My leagues</a>
        } @else {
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
    </header>
  `,
})
export class MarketingNavComponent {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly toasts = inject(ToastController);
  readonly auth = inject(AuthService);

  /** Home page can scroll in place; other pages navigate home then land on the section. */
  readonly homeMode = input(false);
  /** Match the home header: show the soccer demo CTA when signed out. */
  readonly showDemoCta = input(true);

  readonly demoBusy = signal(false);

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
