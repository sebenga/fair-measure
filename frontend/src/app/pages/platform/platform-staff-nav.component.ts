import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  documentTextOutline,
  peopleOutline,
  personOutline,
  rocketOutline,
  statsChartOutline,
} from 'ionicons/icons';

addIcons({
  documentTextOutline,
  peopleOutline,
  personOutline,
  rocketOutline,
  statsChartOutline,
});

/**
 * Side navigation for platform staff pages (dashboard, releases, accounts, legal).
 */
@Component({
  selector: 'fm-platform-staff-nav',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonIcon, RouterLink, RouterLinkActive],
  template: `
    <nav class="staff-side" aria-label="Staff sections">
      <p class="side-label">Staff</p>
      <a
        class="side-link"
        routerLink="/tabs/platform/dashboard"
        routerLinkActive="on"
        [routerLinkActiveOptions]="{ exact: true }"
      >
        <ion-icon name="stats-chart-outline" aria-hidden="true" />
        <span>Dashboard</span>
      </a>
      <a
        class="side-link"
        routerLink="/tabs/platform"
        routerLinkActive="on"
        [routerLinkActiveOptions]="{ exact: true }"
      >
        <ion-icon name="rocket-outline" aria-hidden="true" />
        <span>Releases</span>
      </a>
      <a class="side-link" routerLink="/tabs/platform/accounts" routerLinkActive="on">
        <ion-icon name="people-outline" aria-hidden="true" />
        <span>Accounts</span>
      </a>
      <a
        class="side-link"
        routerLink="/tabs/platform/legal"
        routerLinkActive="on"
        [routerLinkActiveOptions]="{ exact: true }"
      >
        <ion-icon name="document-text-outline" aria-hidden="true" />
        <span>Company legal</span>
      </a>
      @if (showProfile) {
        <p class="side-label">You</p>
        <a class="side-link" routerLink="/tabs/profile" routerLinkActive="on">
          <ion-icon name="person-outline" aria-hidden="true" />
          <span>Profile</span>
        </a>
      }
    </nav>
  `,
  styles: `
    :host {
      display: block;
    }

    .staff-side {
      flex: none;
      width: 220px;
      padding: 12px 10px 24px;
      border-right: 1px solid var(--ion-color-step-150, #e4e6ea);
      background: var(--ion-background-color, #fff);
      position: sticky;
      top: 0;
      align-self: flex-start;
      max-height: calc(100vh - 100px);
      overflow: auto;
    }

    .side-label {
      margin: 14px 8px 6px;
      font-size: 0.7rem;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--ion-color-medium);
    }

    .side-label:first-child {
      margin-top: 4px;
    }

    .side-link {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      margin: 0 0 4px;
      padding: 10px 10px;
      border: 0;
      border-radius: 10px;
      background: transparent;
      color: inherit;
      font: inherit;
      font-weight: 600;
      font-size: 0.92rem;
      text-align: left;
      text-decoration: none;
      cursor: pointer;
    }

    .side-link ion-icon {
      flex: none;
      font-size: 18px;
      color: var(--ion-color-medium);
    }

    .side-link span {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .side-link.on {
      background: color-mix(in srgb, var(--ion-color-primary) 12%, transparent);
      color: var(--ion-color-primary);
    }

    .side-link.on ion-icon {
      color: var(--ion-color-primary);
    }

    @media (max-width: 900px) {
      .staff-side {
        width: 100%;
        max-height: none;
        position: sticky;
        top: 0;
        z-index: 3;
        display: flex;
        flex-wrap: nowrap;
        gap: 6px;
        align-items: center;
        padding: 10px 12px;
        overflow-x: auto;
        border-right: 0;
        border-bottom: 1px solid var(--ion-color-step-150, #e4e6ea);
        -webkit-overflow-scrolling: touch;
      }

      .side-label {
        display: none;
      }

      .side-link {
        width: auto;
        flex: none;
        margin: 0;
        padding: 8px 12px;
        white-space: nowrap;
        border: 1px solid var(--ion-color-step-200, #d7d8da);
        border-radius: 999px;
        background: var(--fm-surface, #fff);
      }

      .side-link span {
        flex: none;
      }
    }
  `,
})
export class PlatformStaffNavComponent {
  @Input() showProfile = true;
}
