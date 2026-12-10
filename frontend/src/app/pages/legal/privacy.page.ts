import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular/standalone';

import { PRIVACY_EFFECTIVE_DATE, PRIVACY_SECTIONS, privacyPieces } from './privacy-policy';
import { LegalFooterComponent } from '../../shared/legal-footer.component';

/**
 * Dedicated Privacy Policy page for Google OAuth / public disclosure.
 * Must stay crawlable at /privacy on the same domain as the homepage.
 */
@Component({
  selector: 'fm-privacy',
  standalone: true,
  imports: [IonContent, LegalFooterComponent, NgTemplateOutlet, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ion-page' },
  template: `
    <ion-content [fullscreen]="true">
      <div class="legal">
        <section class="head">
          <p class="eyebrow">Privacy</p>
          <h1>Fair Measure Privacy Policy</h1>
          <dl>
            <div>
              <dt>Owner</dt>
              <dd>Kenneth’s House (Pty) Ltd (Reg. 2026/934018/07)</dd>
            </div>
            <div>
              <dt>Website</dt>
              <dd>
                <a href="https://fair-measure.com" target="_blank" rel="noopener">https://fair-measure.com</a>
              </dd>
            </div>
            <div>
              <dt>Effective</dt>
              <dd>{{ effective }}</dd>
            </div>
          </dl>
        </section>

        <p class="lede">
          This Privacy Policy explains how we handle personal information, including data from
          Google sign-in. Our other legal notices are on the
          <a routerLink="/legal">Terms and Legal Notice</a> page.
        </p>

        @for (section of sections; track section.id) {
          <article class="section" [id]="section.id">
            <h2>{{ section.title }}</h2>
            @for (text of section.paragraphs ?? []; track $index) {
              <p><ng-container *ngTemplateOutlet="line; context: { $implicit: text }" /></p>
            }
            @if (section.items?.length) {
              <ul>
                @for (item of section.items; track $index) {
                  <li>
                    @if (item.label) {
                      <strong>{{ item.label }}:&nbsp;</strong>
                    }
                    <ng-container *ngTemplateOutlet="line; context: { $implicit: item.text }" />
                  </li>
                }
              </ul>
            }
            @for (text of section.after ?? []; track $index) {
              <p><ng-container *ngTemplateOutlet="line; context: { $implicit: text }" /></p>
            }
          </article>
        }

        <ng-template #line let-text
          >@for (piece of pieces(text); track $index) {@switch (piece.kind) {@case ('link')
          {<a [href]="piece.value" target="_blank" rel="noopener">{{ piece.value }}</a>}@case ('email')
          {<a [href]="'mailto:' + piece.value">{{ piece.value }}</a>}@default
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
  readonly sections = PRIVACY_SECTIONS;
  readonly effective = PRIVACY_EFFECTIVE_DATE;

  pieces(text: string) {
    return privacyPieces(text);
  }
}
