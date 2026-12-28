import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { IonIcon, IonLabel, IonTabBar, IonTabButton } from '@ionic/angular/standalone';

import { AuthService } from '../core/auth.service';
import { ReleasesService } from '../core/releases.service';

@Component({
  selector: 'fm-bottom-nav',
  standalone: true,
  imports: [IonTabBar, IonTabButton, IonIcon, IonLabel],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
      <ion-tab-bar slot="bottom" (ionTabButtonClick)="onTabClick($event)" [selectedTab]="selectedTab()">
        <ion-tab-button tab="home" href="/tabs/home">
          <ion-icon name="home-outline" aria-hidden="true" />
          <ion-label>Home</ion-label>
        </ion-tab-button>

        <ion-tab-button
          tab="competitions"
          [href]="auth.isAuthenticated() ? '/tabs/competitions' : '/tabs/competitions/new?entry=my_leagues'"
        >
          <ion-icon name="trophy-outline" aria-hidden="true" />
          <ion-label>My boards</ion-label>
        </ion-tab-button>

        @if (releases.isOpen('football')) {
          <ion-tab-button tab="football" href="/tabs/football">
            <ion-icon name="football-outline" aria-hidden="true" />
            <ion-label>{{ auth.isAuthenticated() ? 'Leagues' : 'Football' }}</ion-label>
          </ion-tab-button>
        }

        @if (auth.isAuthenticated()) {
          @if (releases.isOpen('discover')) {
            <ion-tab-button tab="discover" href="/tabs/discover">
              <ion-icon name="search-outline" aria-hidden="true" />
              <ion-label>Discover</ion-label>
            </ion-tab-button>
          }
          @if (releases.isOpen('pilot')) {
            <ion-tab-button tab="pilot" href="/tabs/pilot">
              <ion-icon name="bulb-outline" aria-hidden="true" />
              <ion-label>Ideas</ion-label>
            </ion-tab-button>
          }
          @if (releases.isOpen('scouting')) {
            <ion-tab-button tab="scouting" href="/tabs/scouting">
              <ion-icon name="ribbon-outline" aria-hidden="true" />
              <ion-label>Scouting</ion-label>
            </ion-tab-button>
          }
          <ion-tab-button tab="profile" href="/tabs/profile">
            <ion-icon name="person-circle-outline" aria-hidden="true" />
            <ion-label>Profile</ion-label>
          </ion-tab-button>
        } @else {
          <ion-tab-button tab="login" [href]="signInHref()">
            <ion-icon name="person-circle-outline" aria-hidden="true" />
            <ion-label>Sign in</ion-label>
          </ion-tab-button>
        }
      </ion-tab-bar>
  `,
  styles: `
    :host {
      display: block;
      flex: 0 0 auto;
      position: relative;
      z-index: 100;
    }
    ion-tab-bar {
      width: 100%;
    }
  `,
})
export class BottomNavComponent {
  private readonly router = inject(Router);
  private readonly currentUrl = signal(this.router.url);
  readonly global = input(false);
  readonly auth = inject(AuthService);
  readonly releases = inject(ReleasesService);

  readonly selectedTab = computed(() => {
    const path = this.currentUrl().split('?')[0].split('#')[0];
    const parts = path.split('/');
    if (parts[1] !== 'tabs') return '';
    const tab = parts[2] || 'competitions';
    return tab === 'family' ? 'competitions' : tab;
  });

  constructor() {
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe((event) => this.currentUrl.set(event.urlAfterRedirects));
  }

  onTabClick(event: Event): void {
    if (!this.global()) return;
    const detail = (event as CustomEvent<{ tab: string; href?: string; selected: boolean }>).detail;
    const path = this.router.url.split('?')[0].split('#')[0];
    if (path === '/tabs' || path.startsWith('/tabs/')) {
      const tabs = Array.from(document.querySelectorAll('fm-tabs ion-tabs')).find(
        (element) => !element.closest('.ion-page-hidden'),
      );
      if (tabs) {
        event.stopPropagation();
        tabs.dispatchEvent(new CustomEvent('ionTabButtonClick', { detail, bubbles: true }));
        return;
      }
    }
    void this.router.navigateByUrl(detail.href || `/tabs/${detail.tab}`);
  }

  /** Sign-in keeps the page the visitor was reading, including a shared fixture or table link. */
  signInHref(): string {
    const current = this.currentUrl().split('#')[0];
    const path = current.split('?')[0];
    if (path === '/login' || path === '/register') return '/login';
    return `/login?next=${encodeURIComponent(current)}`;
  }
}
