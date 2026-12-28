import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { LANDING_STATE } from '../../core/auth.guard';
import { AuthService } from '../../core/auth.service';
import { ReleasesService } from '../../core/releases.service';

/** Same offering links under every marketing page. */
@Component({
  selector: 'fm-marketing-footer-links',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: block;
    }
    nav {
      display: flex;
      flex-wrap: wrap;
      gap: 10px 14px;
      margin: 28px 0 12px;
      padding: 16px 2px 8px;
    }
    a,
    button {
      border: 0;
      background: none;
      padding: 0;
      color: var(--fm-accent, #0f766e);
      font: inherit;
      font-weight: 650;
      text-decoration: none;
      cursor: pointer;
    }
  `,
  template: `
    <nav aria-label="Offering pages">
      <button type="button" (click)="goLanding()">Home</button>
      @if (releases.isOpen('kids')) {
        <a routerLink="/child-development">Child development</a>
      }
      <a routerLink="/corporate">Corporate</a>
      <a routerLink="/government">Government</a>
      <a routerLink="/sponsors">Sponsors</a>
      <a routerLink="/enquire">Enquire</a>
      <a routerLink="/contact">Contact us</a>
    </nav>
  `,
})
export class MarketingFooterLinksComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly releases = inject(ReleasesService);

  goLanding(): void {
    const path = this.auth.isAuthenticated() ? '/tabs/home' : '/';
    void this.router.navigateByUrl(path, { state: LANDING_STATE });
  }
}
