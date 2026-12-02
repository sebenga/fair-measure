import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowBackOutline } from 'ionicons/icons';

import { COPYRIGHT_OWNER } from '../../core/legal';
import { LegalFooterComponent } from '../../shared/legal-footer.component';

/** Public terms of use. Reachable without an account. */
@Component({
  selector: 'fm-terms',
  standalone: true,
  imports: [IonContent, IonIcon, LegalFooterComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ion-page' },
  template: `
    <ion-content [fullscreen]="true">
      <div class="legal">
        <header class="nav">
          <button type="button" class="brand" (click)="home()">
            <span class="logo" aria-hidden="true"><span></span></span>
            Fair Measure
          </button>
          <button type="button" class="back" (click)="back()">
            <ion-icon name="arrow-back-outline" aria-hidden="true" />
            Back
          </button>
        </header>

        <section class="head">
          <p class="eyebrow">Terms of Use</p>
          <h1>Fair Measure terms of use</h1>
          <p class="updated">Last updated: {{ owner.termsUpdated }}</p>
        </section>

        <article class="section">
          <p>
            These terms apply to Fair Measure, a sports competition platform (this website and the
            Fair Measure app). By using the platform you agree to them. If you do not agree, do not
            use it.
          </p>
        </article>

        <article class="section" id="ownership">
          <h2>Who owns the platform</h2>
          <p>
            The platform is owned and operated by {{ owner.name }}, a company registered in the
            Republic of South Africa (CIPC registration number {{ owner.registrationNumber }}).
          </p>
          <p>
            {{ owner.name }} owns the platform, its software and source code, the name
            "Fair Measure", the Fair Measure logo, and the content we publish on the platform,
            including text, designs, graphics and scoring tools. {{ owner.notice }}
          </p>
        </article>

        <article class="section" id="licence">
          <h2>Your permission to use it</h2>
          <p>
            We allow you to use the platform for your own personal, non-commercial purposes. That
            permission is limited. You may not copy, modify, distribute, sublicense or use the
            software, source code, designs or content for any other purpose unless
            {{ owner.name }} has given you prior written permission.
          </p>
        </article>

        <article class="section" id="conduct">
          <h2>What you must not do</h2>
          <p>You must not:</p>
          <ul>
            <li>copy, reproduce or republish the platform, its code, designs or content;</li>
            <li>scrape, harvest or systematically download data from the platform;</li>
            <li>reverse engineer, decompile or try to extract the source code;</li>
            <li>resell, rent or commercially exploit the platform or access to it;</li>
            <li>
              misuse another user's information, including collecting it or using it for a purpose
              they did not agree to.
            </li>
          </ul>
          <p>You must also follow the law while you use the platform.</p>
        </article>

        <article class="section" id="accounts">
          <h2>Your account and content you submit</h2>
          <p>
            You are responsible for activity on your account and for keeping your sign-in details
            private.
          </p>
          <p>
            You keep ownership of the content you submit, such as team lists, scores, photos and
            posts. By submitting it you give {{ owner.name }} a non-exclusive licence to host,
            store and display that content on the platform so the service can operate, including
            showing it to other people in the competition or page you posted it to. You confirm
            that you have the right to submit it.
          </p>
        </article>

        <article class="section" id="privacy">
          <h2>Privacy</h2>
          <p>
            Personal information is handled in line with the Protection of Personal Information Act
            4 of 2013 (POPIA). We use it to run the platform, for example to create your account
            and to show the competitions you take part in. Questions about your personal
            information can be sent to
            <a [href]="'mailto:' + owner.email">{{ owner.email }}</a>.
          </p>
        </article>

        <article class="section" id="liability">
          <h2>Disclaimers and liability</h2>
          <p>
            The platform is provided as it is and as it is available. Scores, tables, ratings and
            other results are worked out from information entered by users and from the rules of
            each competition. They are there to inform people and to run competitions. They are not
            necessarily the official results of a sports federation.
          </p>
          <p>
            To the extent the law allows, {{ owner.name }} is not liable for loss or damage
            arising from your use of the platform, or from your being unable to use it. This
            includes the Consumer Protection Act 68 of 2008. Nothing in these terms takes away a
            right that the law says cannot be limited or excluded, including rights you may have
            under the Consumer Protection Act.
          </p>
        </article>

        <article class="section" id="changes">
          <h2>Changes to these terms</h2>
          <p>
            We may change these terms. When we do, we update the "Last updated" date at the top of
            this page. If you keep using the platform after a change, you accept the updated terms.
          </p>
        </article>

        <article class="section" id="law">
          <h2>Governing law</h2>
          <p>
            These terms are governed by the laws of the Republic of South Africa. The courts of the
            Republic of South Africa may hear disputes about them. That does not limit any right you
            have to approach another court or forum where the law allows it.
          </p>
        </article>

        <article class="section" id="contact">
          <h2>Contact</h2>
          <p>
            {{ owner.name }}<br />
            CIPC registration number {{ owner.registrationNumber }}<br />
            {{ owner.address }}<br />
            Email: <a [href]="'mailto:' + owner.email">{{ owner.email }}</a>
          </p>
          <p>
            <a routerLink="/">Back to Fair Measure</a>
          </p>
        </article>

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
      margin: 0;
      font-size: clamp(1.4rem, 4vw, 2rem);
      font-weight: 800;
      line-height: 1.12;
      letter-spacing: -0.02em;
    }
    .updated {
      margin: 12px 0 0;
      font-size: 0.9rem;
    }
    .section {
      padding: 18px 18px 8px;
      border-radius: 18px;
      background: var(--fm-surface);
      box-shadow: var(--fm-shadow);
    }
    .section h2 {
      margin: 0 0 10px;
      font-size: 1.05rem;
      font-weight: 800;
      line-height: 1.3;
    }
    .section p,
    .section li {
      color: var(--fm-ink);
      font-size: 0.92rem;
      line-height: 1.6;
      overflow-wrap: anywhere;
    }
    .section p {
      margin: 0 0 12px;
    }
    .section ul {
      display: grid;
      gap: 6px;
      margin: 0 0 12px;
      padding-left: 18px;
    }
    .section a {
      color: var(--fm-accent);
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
export class TermsPage {
  private readonly router = inject(Router);
  private readonly location = inject(Location);

  readonly owner = COPYRIGHT_OWNER;

  constructor() {
    addIcons({ arrowBackOutline });
  }

  home(): void {
    void this.router.navigateByUrl('/');
  }

  back(): void {
    if (window.history.length > 1) this.location.back();
    else this.home();
  }
}
