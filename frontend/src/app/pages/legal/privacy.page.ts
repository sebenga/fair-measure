import { Location, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowBackOutline } from 'ionicons/icons';

import { CompanyLegalService } from '../../core/company-legal.service';
import { LEGAL_SECTIONS, type LegalPoint, legalPieces } from '../../core/legal';
import { LegalFooterComponent } from '../../shared/legal-footer.component';

/**
 * Dedicated Privacy Policy page for Google OAuth / public disclosure.
 * Must stay crawlable at /privacy on the same domain as the homepage.
 */
@Component({
  selector: 'fm-privacy',
  standalone: true,
  imports: [IonContent, IonIcon, LegalFooterComponent, NgTemplateOutlet, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ion-page' },
  template: `
    <ion-content [fullscreen]="true">
      <div class="legal">
        <header class="nav">
          <button type="button" class="brand" (click)="home()">
            <span class="logo" aria-hidden="true"><span></span></span>
            {{ product() }}
          </button>
          <button type="button" class="back" (click)="back()">
            <ion-icon name="arrow-back-outline" aria-hidden="true" />
            Back
          </button>
        </header>

        <section class="head">
          <p class="eyebrow">Privacy</p>
          <h1>{{ product() }} Privacy Policy</h1>
          <dl>
            <div>
              <dt>Owner</dt>
              <dd>{{ owner() }}</dd>
            </div>
            <div>
              <dt>Website</dt>
              <dd>
                <a [href]="website()" target="_blank" rel="noopener">{{ website() }}</a>
              </dd>
            </div>
            <div>
              <dt>Effective</dt>
              <dd>{{ effective() }}</dd>
            </div>
          </dl>
        </section>

        <p class="lede">
          This page is our Privacy Policy. It covers how we handle personal information, including
          data from Google Sign-In. Full legal notices are on
          <a routerLink="/legal">/legal</a>.
        </p>

        <article class="section" id="privacy">
          <h2>{{ privacy.title }}</h2>
          @for (block of privacy.body; track $index) {
            @if (isList(block)) {
              <ul>
                @for (point of block; track $index) {
                  <li>
                    @if (point.label) {
                      <strong>{{ point.label }}:&nbsp;</strong>
                    }
                    <ng-container *ngTemplateOutlet="line; context: { $implicit: point.text }" />
                  </li>
                }
              </ul>
            } @else {
              <p><ng-container *ngTemplateOutlet="line; context: { $implicit: block }" /></p>
            }
          }
        </article>

        <ng-template #line let-text
          >@for (piece of pieces(text); track $index) {@switch (piece.kind) {@case ('blank')
          {<mark title="To be filled in">{{ piece.value }}</mark>}@case ('link')
          {<a [href]="piece.value" target="_blank" rel="noopener">{{ piece.value }}</a>}@default
          {{{ piece.value }}}}}</ng-template
        >

        <fm-legal-footer />
      </div>
    </ion-content>
  `,
  styles: `
    ion-content {
      --background: var(--ion-background-color, #f6f7f8);
    }
    .legal {
      display: grid;
      gap: 14px;
      width: min(880px, 100%);
      margin: 0 auto;
      padding: 16px 16px 0;
      box-sizing: border-box;
      color: var(--fm-ink);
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
    .back {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      border: 0;
      background: none;
      color: var(--fm-ink);
      font: inherit;
      cursor: pointer;
    }
    .brand {
      font-weight: 750;
    }
    .back {
      min-height: 36px;
      padding: 0 12px;
      border: 1px solid var(--fm-line);
      border-radius: 999px;
      font-size: 0.86rem;
      font-weight: 700;
    }
    .logo {
      display: grid;
      place-items: center;
      width: 26px;
      height: 26px;
      border-radius: 8px;
      background: var(--fm-gradient);
    }
    .logo span {
      width: 9px;
      height: 9px;
      border: 2px solid #fff;
      border-radius: 50%;
    }
    .head {
      padding: 22px 20px;
      border-radius: 24px;
      background: var(--fm-gradient);
      color: #fff;
      box-shadow: 0 12px 28px rgb(14 116 144 / 22%);
    }
    .eyebrow {
      margin: 0 0 6px;
      color: rgb(255 255 255 / 80%);
      font-size: 0.72rem;
      font-weight: 800;
      letter-spacing: 0.12em;
      text-transform: uppercase;
    }
    h1 {
      margin: 0 0 14px;
      font-size: clamp(1.4rem, 4vw, 2rem);
      font-weight: 800;
      line-height: 1.12;
      letter-spacing: -0.02em;
    }
    .head dl {
      display: grid;
      gap: 6px;
      margin: 0;
      font-size: 0.86rem;
    }
    .head dl div {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .head dt {
      font-weight: 800;
    }
    .head dt::after {
      content: ':';
    }
    .head dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .head a {
      color: #fff;
      font-weight: 700;
    }
    .lede {
      margin: 0;
      color: var(--ion-color-medium);
      line-height: 1.5;
    }
    .lede a {
      color: var(--fm-accent);
      font-weight: 700;
    }
    .section {
      padding: 18px 18px 8px;
      border-radius: 18px;
      background: var(--fm-surface);
      box-shadow: 0 8px 24px rgb(15 23 42 / 6%);
    }
    h2 {
      margin: 0 0 10px;
      font-size: 1.15rem;
    }
    p,
    li {
      color: var(--fm-ink);
      line-height: 1.55;
    }
    ul {
      margin: 0 0 12px;
      padding-left: 1.1rem;
      display: grid;
      gap: 8px;
    }
    mark {
      padding: 0 4px;
      border-radius: 4px;
      background: #fef3c7;
      color: #92400e;
      font-weight: 700;
    }
    @media (min-width: 760px) {
      .legal {
        padding: 20px 24px 0;
      }
      .head {
        padding: 30px 32px;
      }
      .section {
        padding: 24px 28px 12px;
      }
    }
  `,
})
export class PrivacyPage {
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly companyLegal = inject(CompanyLegalService);

  readonly privacy = LEGAL_SECTIONS.find((section) => section.id === 'privacy')!;
  readonly product = computed(() => this.companyLegal.company().product || 'Fair Measure');
  readonly owner = computed(
    () =>
      this.companyLegal.company().legal_name ||
      this.companyLegal.company().product ||
      'Fair Measure',
  );
  readonly website = computed(
    () => this.companyLegal.company().website || 'https://fair-measure.com',
  );
  readonly effective = computed(() => {
    const c = this.companyLegal.company();
    return c.privacy_policy_effective_date || c.terms_effective_date || '—';
  });

  constructor() {
    addIcons({ arrowBackOutline });
    this.companyLegal.ensureLoaded();
  }

  isList(block: string | LegalPoint[]): block is LegalPoint[] {
    return Array.isArray(block);
  }

  pieces(text: string) {
    return legalPieces(text, this.companyLegal.snapshot());
  }

  home(): void {
    void this.router.navigateByUrl('/');
  }

  back(): void {
    if (window.history.length > 1) this.location.back();
    else this.home();
  }
}
