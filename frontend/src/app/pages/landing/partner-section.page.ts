import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonContent, IonSpinner, ToastController } from '@ionic/angular/standalone';
import { map } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { extractErrorMessage } from '../../core/error-message';
import { LegalFooterComponent } from '../../shared/legal-footer.component';
import {
  CORPORATE_STORIES,
  GOVERNMENT_STORIES,
  KIDS_STORIES,
  SPONSOR_STORIES,
  StoryTilesComponent,
} from './landing-media.component';
import { LandingContactComponent } from './landing-contact.component';
import { LandingEnquiryComponent } from './landing-enquiry.component';
import { MarketingFooterLinksComponent } from './marketing-footer-links.component';

type Section = 'corporate' | 'government' | 'sponsors' | 'kids' | 'enquire' | 'contact';

interface Offer {
  title: string;
  body: string;
}

interface Step {
  title: string;
  body: string;
}

const CORPORATE_OFFERS: Offer[] = [
  {
    title: 'KPI leagues',
    body: 'Turn sales, safety, service or wellness targets into a live table. Teams earn points on the measures you name — reviewed like a cup final, not a spreadsheet.',
  },
  {
    title: 'Custom measures',
    body: 'Build the scorecard you already use: points per call closed, per audit passed, per shift without incident. Fair Measure scores it; the feed keeps everyone honest.',
  },
  {
    title: 'Staff cups & inter-branch sport',
    body: 'Office football, netball or a walking challenge with fixtures, standings and a branded feed. One place for results and the chat after.',
  },
  {
    title: 'Live boards & brand',
    body: 'Put your logo on the league, the match page and the landing slot. Naming rights, kit colours and a board the lobby TV can show.',
  },
];

const CORPORATE_STEPS: Step[] = [
  {
    title: 'Name the measures',
    body: 'Import the KPIs your teams already chase, or start from a workplace preset and edit the weights.',
  },
  {
    title: 'Invite the branches',
    body: 'Admins score or approve entries; staff follow the table without sitting through another slide deck.',
  },
  {
    title: 'Review on the board',
    body: 'Quarterly review becomes a league night — standings, highlights and sponsor marks in one view.',
  },
];

const GOVERNMENT_OFFERS: Offer[] = [
  {
    title: 'Clean-up competitions',
    body: 'Points per bag, per street and per recycling stream. Classes, wards and NGOs compete for a cleaner community with a public table residents can follow.',
  },
  {
    title: 'School & municipal sport',
    body: 'Fixtures, results and pathways from ward games to provincial finals. Residents read the board without creating an account.',
  },
  {
    title: 'Custom civic measures',
    body: 'Attendance, literacy hours, garden plots, water-saving — score what the programme actually cares about, not only goals and tries.',
  },
  {
    title: 'Named public programmes',
    body: 'A department or federation gets a named presence, public results and a clear route for partners and volunteers.',
  },
];

const GOVERNMENT_STEPS: Step[] = [
  {
    title: 'Pick the programme shape',
    body: 'Clean & Proud, school sport, or a blank custom league with your own scoring rules.',
  },
  {
    title: 'Open it to the public',
    body: 'Tables and fixtures stay readable without login. Officials still control scoring and invites.',
  },
  {
    title: 'Report upward',
    body: 'District and provincial views build from the same local boards — one source of truth for residents and funders.',
  },
];

const SPONSOR_OFFERS: Offer[] = [
  {
    title: 'Pitchside & kit',
    body: 'Your mark on match pages, jerseys and the trophy presentation — where fans already look every weekend.',
  },
  {
    title: 'Feed & landing slots',
    body: 'Logo rails, feature stories and commercial banners on competitions people actually open.',
  },
  {
    title: 'Workplace & civic cups',
    body: 'Back a KPI league or a clean-up challenge and show up inside the programme, not only on a fence board.',
  },
  {
    title: 'Own or join a competition',
    body: 'Create a branded league in minutes, or message an existing organiser through the competition inbox.',
  },
];

const SPONSOR_STEPS: Step[] = [
  {
    title: 'Choose where you show up',
    body: 'Community sport, staff leagues, school programmes or a national pathway — pick the audience that fits the brand.',
  },
  {
    title: 'Add marks in Setup',
    body: 'Logo, banner and sponsor strip live under Look & sponsors. Campaigns go live without a code release.',
  },
  {
    title: 'Stay in the conversation',
    body: 'Message organisers from the inbox, share results, and keep the brand next to the moments people post.',
  },
];

const KIDS_OFFERS: Offer[] = [
  {
    title: 'Measures, not rankings',
    body: 'Chores, school, extra-mural activities and character — each child grows on their own wheel. No sibling league table.',
  },
  {
    title: 'Approve & reward',
    body: 'Children tick what they did; a parent approves. Teachers and coaches can tick school measures. Points become rewards in a shop you choose.',
  },
  {
    title: 'PIN child mode',
    body: 'Kids use a simple board with a PIN. Parents keep the admin tools, levels and weekly growth report.',
  },
  {
    title: 'Private or Discover',
    body: 'Keep it at home, or open the family board on Discover when you want it seen.',
  },
];

const KIDS_STEPS: Step[] = [
  {
    title: 'Start from SA defaults',
    body: 'Ready-made measures for home and school — rename, add or drop anything that does not fit your house.',
  },
  {
    title: 'Invite the family',
    body: 'Add children and co-parents. Approvals and rewards stay under adult control.',
  },
  {
    title: 'Watch the wheel grow',
    body: 'Levels and a weekly report show progress without turning brothers and sisters into rivals.',
  },
];

/**
 * Corporate, government, sponsors, kids and enquire live off the shortened home
 * page so each offering can grow its own story.
 */
@Component({
  selector: 'fm-partner-section',
  standalone: true,
  imports: [
    IonContent,
    IonSpinner,
    RouterLink,
    LegalFooterComponent,
    MarketingFooterLinksComponent,
    StoryTilesComponent,
    LandingContactComponent,
    LandingEnquiryComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ion-page' },
  styles: `
    :host {
      display: block;
      min-height: 100%;
      background: var(--ion-background-color, #f6f7f8);
      --ink: var(--fm-ink);
      --teal: var(--fm-accent, #0f766e);
    }
    ion-content {
      --background: var(--ion-background-color, #f6f7f8);
    }
    .page {
      box-sizing: border-box;
      width: 100%;
      min-height: 100%;
      margin: 0;
      padding: 10px 12px 28px;
      color: var(--ink);
    }
    @media (min-width: 880px) {
      .page {
        padding: 12px 28px 40px;
      }
    }
    @media (min-width: 1280px) {
      .page {
        padding: 14px 36px 44px;
      }
    }
    .ghost,
    .primary {
      border: 0;
      background: none;
      font: inherit;
      cursor: pointer;
      min-height: 42px;
      padding: 0 16px;
      border-radius: 999px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      text-decoration: none;
    }
    .ghost {
      border: 1px solid var(--fm-line);
      background: var(--fm-surface);
      color: var(--fm-ink);
    }
    .primary {
      background: var(--fm-gradient);
      color: var(--fm-on-fill);
    }
    .primary:disabled {
      opacity: 0.7;
    }
    .hero {
      display: grid;
      gap: 16px;
      margin: 18px 0 8px;
      grid-template-columns: 1fr;
    }
    .eyebrow {
      margin: 0 0 6px;
      color: var(--teal);
      font-size: 0.72rem;
      font-weight: 800;
      letter-spacing: 0.12em;
      text-transform: uppercase;
    }
    h1 {
      margin: 0 0 8px;
      font-size: clamp(1.55rem, 4.2vw, 2.15rem);
      letter-spacing: -0.03em;
      line-height: 1.15;
    }
    .lede {
      margin: 0;
      max-width: 62ch;
      color: var(--ion-color-medium);
      line-height: 1.5;
    }
    .hero-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-top: 16px;
    }
    .hero-actions .primary,
    .hero-actions .ghost {
      min-height: 42px;
      padding: 0 16px;
      text-decoration: none;
    }
    @media (max-width: 559px) {
      .hero-actions {
        flex-direction: column;
        align-items: stretch;
      }
      .hero-actions .primary,
      .hero-actions .ghost {
        width: 100%;
        justify-content: center;
      }
    }
    .hero-media {
      order: -1;
      width: 100%;
      height: var(--fm-media-height, 260px);
      min-height: var(--fm-media-height, 260px);
      margin: 0;
      border-radius: 18px;
      overflow: hidden;
      background: #0b1220;
      box-shadow: 0 18px 40px rgb(15 23 42 / 12%);
    }
    .hero-media img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .child-dev {
      display: grid;
      gap: 14px;
      margin-top: 8px;
      padding: 12px;
      border-radius: 18px;
      background: var(--fm-surface);
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.05);
    }
    .child-dev-media {
      margin: 0;
      overflow: hidden;
      border-radius: 14px;
      background: #0b1220;
    }
    .child-dev-media img {
      display: block;
      width: 100%;
      height: 100%;
      aspect-ratio: 16 / 9;
      object-fit: cover;
    }
    .child-dev-copy {
      display: grid;
      align-content: center;
      gap: 10px;
      padding: 4px 4px 6px;
    }
    .child-dev-copy .eyebrow,
    .child-dev-copy h1 {
      margin: 0;
    }
    .child-dev-copy h1 {
      font-weight: 750;
    }
    .child-dev-copy ul {
      display: grid;
      gap: 4px;
      margin: 0;
      padding-left: 1.1rem;
      color: var(--ion-color-medium);
      line-height: 1.45;
    }
    .child-dev-copy .hero-actions {
      margin-top: 6px;
    }
    @media (min-width: 880px) {
      .child-dev {
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        gap: 28px;
      }
      .child-dev-copy {
        padding: 16px 16px 16px 0;
      }
    }
    fm-story-tiles {
      display: block;
      width: 100%;
    }
    .section {
      margin-top: 28px;
    }
    .section h2 {
      margin: 0 0 6px;
      font-size: clamp(1.2rem, 3vw, 1.45rem);
      letter-spacing: -0.02em;
    }
    .section > .lede {
      margin-bottom: 14px;
    }
    .offer-grid {
      display: grid;
      gap: 12px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    @media (min-width: 640px) {
      .offer-grid {
        grid-template-columns: 1fr 1fr;
      }
    }
    .offer-grid li {
      padding: 16px 16px 18px;
      border-radius: 16px;
      background: var(--fm-surface);
      border: 1px solid var(--fm-line);
    }
    .offer-grid strong {
      display: block;
      margin-bottom: 6px;
      font-size: 1.02rem;
    }
    .offer-grid p {
      margin: 0;
      color: var(--ion-color-medium);
      line-height: 1.45;
      font-size: 0.94rem;
    }
    .steps {
      display: grid;
      gap: 12px;
      margin: 0;
      padding: 0;
      list-style: none;
      counter-reset: step;
    }
    .steps li {
      position: relative;
      padding: 14px 14px 14px 52px;
      border-radius: 14px;
      background: var(--fm-surface);
      border: 1px solid var(--fm-line);
      counter-increment: step;
    }
    .steps li::before {
      content: counter(step);
      position: absolute;
      left: 14px;
      top: 14px;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      background: var(--fm-gradient);
      color: var(--fm-on-fill);
      font-size: 0.85rem;
      font-weight: 800;
    }
    .steps strong {
      display: block;
      margin-bottom: 4px;
    }
    .steps p {
      margin: 0;
      color: var(--ion-color-medium);
      line-height: 1.45;
      font-size: 0.94rem;
    }
    .offers {
      margin-top: 12px;
    }
    .cta-band {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-top: 22px;
      padding: 16px 18px;
      border-radius: 16px;
      background: linear-gradient(135deg, rgb(15 118 110 / 12%), rgb(14 165 233 / 10%));
      border: 1px solid rgb(15 118 110 / 18%);
    }
    .cta-band p {
      margin: 0;
      max-width: 42ch;
      font-weight: 650;
      line-height: 1.35;
    }
    .cta-band .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    @media (max-width: 559px) {
      .cta-band {
        flex-direction: column;
        align-items: stretch;
      }
      .cta-band .actions {
        display: grid;
        width: 100%;
      }
      .cta-band .actions .primary,
      .cta-band .actions .ghost {
        width: 100%;
      }
    }
    .become {
      display: inline-block;
      margin-top: 14px;
      color: var(--teal);
      font-weight: 700;
      text-decoration: none;
    }
  `,
  template: `
    <ion-content [fullscreen]="true">
      <div class="page">
        @switch (section()) {
          @case ('corporate') {
            <section class="hero">
              <div>
                <p class="eyebrow">Corporate</p>
                <h1>Run the office like a league — KPIs, custom measures and staff cups.</h1>
                <p class="lede">
                  Fair Measure turns the targets you already chase into live standings, a feed and
                  branded boards. Score what matters at work, review it together, and keep sponsors
                  next to the moments teams share.
                </p>
                <div class="hero-actions">
                  <a class="primary" routerLink="/enquire">Talk to partnerships</a>
                  <button type="button" class="ghost" (click)="startDemo('custom_points')">
                    @if (demoBusy() === 'custom_points') {
                      <ion-spinner name="crescent" />
                      Starting…
                    } @else {
                      Try a points demo
                    }
                  </button>
                </div>
              </div>
              <figure class="hero-media">
                <img
                  src="assets/landing/corp-kpi.jpg"
                  alt=""
                  width="900"
                  height="675"
                  decoding="async"
                />
              </figure>
            </section>

            <section class="section">
              <h2>What companies use it for</h2>
              <p class="lede">Built for HR, ops and brand teams who want results people can follow.</p>
              <ul class="offer-grid">
                @for (offer of corporateOffers; track offer.title) {
                  <li>
                    <strong>{{ offer.title }}</strong>
                    <p>{{ offer.body }}</p>
                  </li>
                }
              </ul>
            </section>

            <section class="section">
              <h2>How a workplace league runs</h2>
              <ol class="steps">
                @for (step of corporateSteps; track step.title) {
                  <li>
                    <strong>{{ step.title }}</strong>
                    <p>{{ step.body }}</p>
                  </li>
                }
              </ol>
            </section>

            <section class="section">
              <h2>In the room and on the kit</h2>
              <fm-story-tiles [stories]="corporateStories" (engage)="goEnquire()" />
            </section>

            <div class="cta-band">
              <p>Ready for a staff KPI cup or a branded branch league?</p>
              <div class="actions">
                <a class="primary" routerLink="/enquire">Book a corporate slot</a>
                <button type="button" class="ghost" (click)="goRegister()">Sign up free</button>
              </div>
            </div>
          }

          @case ('government') {
            <section class="hero">
              <div>
                <p class="eyebrow">Government</p>
                <h1>Clean-ups, school sport and civic measures the public can follow.</h1>
                <p class="lede">
                  Municipalities, departments and schools run competitions on Fair Measure —
                  cleaning challenges, local sport and custom scoring — with tables residents can
                  read without an account.
                </p>
                <div class="hero-actions">
                  <a class="primary" routerLink="/enquire">Plan a programme</a>
                  <button type="button" class="ghost" (click)="startDemo('custom')">
                    @if (demoBusy() === 'custom') {
                      <ion-spinner name="crescent" />
                      Starting…
                    } @else {
                      Try a custom demo
                    }
                  </button>
                </div>
              </div>
              <figure class="hero-media">
                <img
                  src="assets/landing/gov-cleanup.jpg"
                  alt=""
                  width="900"
                  height="675"
                  decoding="async"
                />
              </figure>
            </section>

            <section class="section">
              <h2>What programmes look like</h2>
              <p class="lede">From a single school cup to a provincial pathway on one platform.</p>
              <ul class="offer-grid">
                @for (offer of governmentOffers; track offer.title) {
                  <li>
                    <strong>{{ offer.title }}</strong>
                    <p>{{ offer.body }}</p>
                  </li>
                }
              </ul>
            </section>

            <section class="section">
              <h2>From ward to province</h2>
              <ol class="steps">
                @for (step of governmentSteps; track step.title) {
                  <li>
                    <strong>{{ step.title }}</strong>
                    <p>{{ step.body }}</p>
                  </li>
                }
              </ol>
            </section>

            <section class="section">
              <h2>Seen in the community</h2>
              <fm-story-tiles [stories]="governmentStories" (engage)="goEnquire()" />
            </section>

            <div class="cta-band">
              <p>Need a Clean & Proud challenge or a public school league?</p>
              <div class="actions">
                <a class="primary" routerLink="/enquire">Partner with a programme</a>
                <button type="button" class="ghost" (click)="goRegister()">Sign up free</button>
              </div>
            </div>
          }

          @case ('sponsors') {
            <section class="hero">
              <div>
                <p class="eyebrow">Sponsors</p>
                <h1>Get involved where the community already looks.</h1>
                <p class="lede">
                  Back a club, a workplace cup or a civic challenge. Your mark sits on match pages,
                  feeds and live boards — next to the results people share, not buried in a brochure.
                </p>
                <div class="hero-actions">
                  <a class="primary" routerLink="/enquire">Become a partner</a>
                  <button type="button" class="ghost" (click)="goRegister()">Sign up free</button>
                </div>
              </div>
              <figure class="hero-media">
                <img
                  src="assets/landing/corp-merch.jpg"
                  alt=""
                  width="900"
                  height="675"
                  decoding="async"
                />
              </figure>
            </section>

            <section class="section">
              <h2>Ways to show up</h2>
              <p class="lede">Pick the surface that fits the brand — then grow from one league to many.</p>
              <ul class="offer-grid">
                @for (offer of sponsorOffers; track offer.title) {
                  <li>
                    <strong>{{ offer.title }}</strong>
                    <p>{{ offer.body }}</p>
                  </li>
                }
              </ul>
            </section>

            <section class="section">
              <h2>How brands get involved</h2>
              <ol class="steps">
                @for (step of sponsorSteps; track step.title) {
                  <li>
                    <strong>{{ step.title }}</strong>
                    <p>{{ step.body }}</p>
                  </li>
                }
              </ol>
            </section>

            <section class="section">
              <h2>Partners on the board</h2>
              <fm-story-tiles [stories]="sponsorStories" (engage)="goEnquire()" />
            </section>

            <div class="cta-band">
              <p>Want a slot on a live competition or a named staff cup?</p>
              <div class="actions">
                <a class="primary" routerLink="/enquire">Enquire about sponsorship</a>
                <button type="button" class="ghost" (click)="goRegister()">Sign up free</button>
              </div>
            </div>
          }

          @case ('kids') {
            <section class="child-dev">
              <figure class="child-dev-media">
                <img src="assets/landing/family-poster.jpg" alt="" width="1280" height="720" decoding="async" />
              </figure>
              <div class="child-dev-copy">
                <p class="eyebrow">Child development</p>
                <h1>Daily habits, school growth and rewards</h1>
                <p class="lede">
                  Children tick what they did each day, a parent approves, and points become rewards
                  you choose. Each child grows on their own wheel, with no sibling ranking.
                </p>
                <ul>
                  <li>Chores, learning, extra-mural activities and character at home</li>
                  <li>A school track that teachers and coaches can tick</li>
                  <li>PIN child mode, levels and a weekly growth report</li>
                </ul>
                <div class="hero-actions">
                  <button
                    type="button"
                    class="primary"
                    [disabled]="demoBusy() !== null"
                    (click)="startDemo('kids')"
                  >
                    @if (demoBusy() === 'kids') {
                      <ion-spinner name="crescent" />
                      Starting…
                    } @else {
                      Try the family board
                    }
                  </button>
                  @if (!auth.isAuthenticated()) {
                    <button type="button" class="ghost" (click)="goRegister()">Sign up free</button>
                  }
                </div>
              </div>
            </section>

            <section class="section">
              <h2>Built for home</h2>
              <p class="lede">South African defaults ready to use — rename anything that does not fit.</p>
              <ul class="offer-grid">
                @for (offer of kidsOffers; track offer.title) {
                  <li>
                    <strong>{{ offer.title }}</strong>
                    <p>{{ offer.body }}</p>
                  </li>
                }
              </ul>
            </section>

            <section class="section">
              <h2>How a family board works</h2>
              <ol class="steps">
                @for (step of kidsSteps; track step.title) {
                  <li>
                    <strong>{{ step.title }}</strong>
                    <p>{{ step.body }}</p>
                  </li>
                }
              </ol>
            </section>

            <section class="section">
              <h2>Life at home</h2>
              <fm-story-tiles [stories]="kidsStories" (engage)="startDemo('kids')" />
            </section>

            <div class="cta-band">
              <p>Start a one-hour Kids demo, or sign up and keep your family board.</p>
              <div class="actions">
                <button
                  type="button"
                  class="primary"
                  [disabled]="demoBusy() !== null"
                  (click)="startDemo('kids')"
                >
                  @if (demoBusy() === 'kids') {
                    <ion-spinner name="crescent" />
                    Building…
                  } @else {
                    Try Kids for 1 hour
                  }
                </button>
                <button type="button" class="ghost" (click)="goRegister()">Sign up free</button>
              </div>
            </div>
          }

          @case ('enquire') {
            <section class="hero" style="grid-template-columns: 1fr">
              <div>
                <p class="eyebrow">Partnerships</p>
                <h1>Talk to Fair Measure</h1>
                <p class="lede">
                  Corporate KPI leagues, government programmes and sponsor slots — tell us what you
                  want to run.
                </p>
              </div>
            </section>
            <fm-landing-enquiry />
          }

          @case ('contact') {
            <section class="hero" style="grid-template-columns: 1fr">
              <div>
                <p class="eyebrow">Contact us</p>
                <h1>Get in touch</h1>
                <p class="lede">
                  Support, product questions, or anything else — send a message and we will reply by
                  email.
                </p>
              </div>
            </section>
            <fm-landing-contact />
          }
        }

        <fm-marketing-footer-links />
        <fm-legal-footer />
      </div>
    </ion-content>
  `,
})
export class PartnerSectionPage {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toasts = inject(ToastController);

  readonly corporateStories = CORPORATE_STORIES;
  readonly governmentStories = GOVERNMENT_STORIES;
  readonly sponsorStories = SPONSOR_STORIES;
  readonly kidsStories = KIDS_STORIES;
  readonly corporateOffers = CORPORATE_OFFERS;
  readonly corporateSteps = CORPORATE_STEPS;
  readonly governmentOffers = GOVERNMENT_OFFERS;
  readonly governmentSteps = GOVERNMENT_STEPS;
  readonly sponsorOffers = SPONSOR_OFFERS;
  readonly sponsorSteps = SPONSOR_STEPS;
  readonly kidsOffers = KIDS_OFFERS;
  readonly kidsSteps = KIDS_STEPS;
  readonly demoBusy = signal<'soccer' | 'custom' | 'custom_points' | 'kids' | null>(null);

  readonly section = toSignal(
    this.route.data.pipe(map((data) => (data['section'] as Section | undefined) || 'enquire')),
    { initialValue: 'enquire' as Section },
  );

  goRegister(): void {
    void this.router.navigateByUrl('/register');
  }

  goEnquire(): void {
    void this.router.navigateByUrl('/enquire');
  }

  startDemo(kind: 'soccer' | 'custom' | 'custom_points' | 'kids'): void {
    if (this.demoBusy()) return;
    this.demoBusy.set(kind);
    this.api.tryDemo(kind).subscribe({
      next: (payload) => {
        if (payload.access && payload.refresh && payload.user) {
          this.auth.acceptSession({
            access: payload.access,
            refresh: payload.refresh,
            user: payload.user,
          });
        }
        this.demoBusy.set(null);
        const path =
          kind === 'kids'
            ? `/tabs/family/${payload.competition_id}`
            : kind === 'custom_points'
              ? `/tabs/competitions/${payload.competition_id}/score`
              : `/tabs/competitions/${payload.competition_id}/setup`;
        void this.router.navigateByUrl(path, { replaceUrl: true });
      },
      error: async (err: unknown) => {
        this.demoBusy.set(null);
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
