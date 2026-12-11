import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  arrowForwardOutline,
  briefcaseOutline,
  checkmarkCircle,
  chevronDownOutline,
  closeCircleOutline,
  megaphoneOutline,
  peopleOutline,
  schoolOutline,
  searchOutline,
  shirtOutline,
  trophyOutline,
} from 'ionicons/icons';

import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { competitionTabCommands } from '../../core/competition-id.guard';
import type { Competition } from '../../core/models';

type Audience = 'corporate' | 'government';
type SponsorPath = 'new' | 'existing';

const PERKS = [
  {
    icon: 'megaphone-outline',
    title: 'Your logo where fans look',
    body: 'The sponsor showcase, league feeds and match-day pages.',
  },
  {
    icon: 'shirt-outline',
    title: 'Kit, naming rights and merchandise',
    body: 'Put your colours on the cup, the jerseys and the trophy.',
  },
  {
    icon: 'trophy-outline',
    title: 'Staff leagues and KPI cups',
    body: 'Score teams on targets, safety or wellness and review the table together.',
  },
  {
    icon: 'people-outline',
    title: 'School and civic programmes',
    body: 'Ward to provincial competitions with public tables for residents.',
  },
];

const STEPS = [
  {
    title: 'New competition',
    body:
      'Create your Fair Measure profile, then start a competition: pick the sport or Custom → choose structure → add teams → Create draft. In Setup → Look & sponsors, add your logo, banner and sponsor marks.',
    action: 'Create your profile',
    path: 'new' as const,
  },
  {
    title: 'Existing competition',
    body:
      'Search public competitions below, or open any competition → Inbox. Sponsors and signed-in profiles message the owner and admins as a group. Organisers can add your mark under Look & sponsors.',
    action: 'Find a competition',
    path: 'existing' as const,
  },
];

const INTERESTS: Record<Audience, string[]> = {
  corporate: ['Sponsorship', 'Staff league', 'KPI league', 'Merchandise', 'Broadcast board'],
  government: ['School programme', 'Municipal league', 'Provincial programme', 'Clean-up challenge', 'Talent pathway'],
};

/** The partnerships pitch and enquiry form at the foot of the landing page. */
@Component({
  selector: 'fm-landing-enquiry',
  standalone: true,
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="panel">
      <aside class="pitch">
        <button
          type="button"
          class="pitch-media"
          (click)="goLogin()"
          aria-label="Sign in to open the competition"
        >
          <img src="assets/landing/gov-programme.jpg" alt="" loading="lazy" decoding="async" />
        </button>
        <div class="pitch-copy">
          <p class="eyebrow">Partnerships</p>
          <h2>Put your name where the community plays</h2>
          <p class="lede">
            From the Saturday league to the boardroom KPI cup, partners sit in the middle of the
            moments people share. Sponsors and profiles can message any competition through its
            inbox, or create a new one and add marks in Setup.
          </p>
          <ul class="perks">
            @for (perk of perks; track perk.title) {
              <li>
                <span class="icon"><ion-icon [name]="perk.icon" aria-hidden="true" /></span>
                <span>
                  <strong>{{ perk.title }}</strong>
                  <small>{{ perk.body }}</small>
                </span>
              </li>
            }
          </ul>
          <div class="how">
            <p class="how-label">How to set it up</p>
            @for (step of steps; track step.title) {
              <article class="how-card" [class.on]="sponsorPath() === step.path">
                <strong>{{ step.title }}</strong>
                <p>{{ step.body }}</p>
                <button type="button" class="how-action" (click)="goPath(step.path)">
                  {{ step.action }}
                  <ion-icon name="arrow-forward-outline" aria-hidden="true" />
                </button>
              </article>
            }
          </div>
          <p class="who">
            @for (who of audiences; track who) {
              <span>{{ who }}</span>
            }
          </p>
        </div>
      </aside>

      <div class="form-card">
        @if (sent()) {
          <div class="done" role="status">
            <ion-icon name="checkmark-circle" aria-hidden="true" />
            <h3>Thanks, {{ sentName() }}.</h3>
            <p>Your enquiry is with partnerships. We will reply by email or on your cellphone.</p>
            <button type="button" class="ghost" (click)="reset()">Send another enquiry</button>
          </div>
        } @else {
          <h3>Book a corporate or government slot</h3>
          <p class="hint">Tell us who you are and what you would like to run or sponsor.</p>
          <div class="path" role="radiogroup" aria-label="New or existing competition">
            <button
              type="button"
              role="radio"
              [attr.aria-checked]="sponsorPath() === 'new'"
              [class.selected]="sponsorPath() === 'new'"
              (click)="choosePath('new')"
            >
              <strong>New competition</strong>
              <small>Create your profile, then start it in Fair Measure</small>
            </button>
            <button
              type="button"
              role="radio"
              [attr.aria-checked]="sponsorPath() === 'existing'"
              [class.selected]="sponsorPath() === 'existing'"
              (click)="choosePath('existing')"
            >
              <strong>Existing competition</strong>
              <small>Search public leagues and open the inbox</small>
            </button>
          </div>
          @if (sponsorPath() === 'new') {
            <p class="path-hint">
              After you send this enquiry you can also start now:
              <button type="button" class="linkish" (click)="goPath('new')">Create your profile →</button>
            </p>
          } @else {
            <p class="path-hint">
              Pick a public competition below. Sponsors and profiles message the owner and admins in
              its <strong>Inbox</strong>.
            </p>
          }
          <form (submit)="submit($event)" novalidate>
            <div class="audience" role="radiogroup" aria-label="Who is enquiring">
              <button
                type="button"
                role="radio"
                [attr.aria-checked]="audience() === 'corporate'"
                [class.selected]="audience() === 'corporate'"
                (click)="choose('corporate')"
              >
                <ion-icon name="briefcase-outline" aria-hidden="true" />
                <span><strong>Corporate</strong><small>Brands, companies, staff leagues</small></span>
              </button>
              <button
                type="button"
                role="radio"
                [attr.aria-checked]="audience() === 'government'"
                [class.selected]="audience() === 'government'"
                (click)="choose('government')"
              >
                <ion-icon name="school-outline" aria-hidden="true" />
                <span><strong>Government</strong><small>Schools, municipalities, provinces</small></span>
              </button>
            </div>

            <fieldset class="interests">
              <legend>I'm interested in</legend>
              @for (interest of interests[audience()]; track interest) {
                <button
                  type="button"
                  [class.on]="picked().includes(interest)"
                  [attr.aria-pressed]="picked().includes(interest)"
                  (click)="toggle(interest)"
                >
                  {{ interest }}
                </button>
              }
            </fieldset>

            <div class="fields">
              <label>
                Organisation
                <input name="organisation" required maxlength="200" autocomplete="organization" [disabled]="sending()" />
              </label>
              <label>
                Your name
                <input name="contact_name" required maxlength="160" autocomplete="name" [disabled]="sending()" />
              </label>
              <label>
                Email
                <input name="email" type="email" required autocomplete="email" [disabled]="sending()" />
              </label>
              <label>
                Cellphone number
                <input name="phone" type="tel" required maxlength="32" autocomplete="tel" [disabled]="sending()" />
              </label>
              @if (sponsorPath() === 'existing') {
                <div class="wide picker">
                  <span class="picker-label">Public competition</span>
                  @if (selectedCompetition(); as chosen) {
                    <div class="picked">
                      <div>
                        <strong>{{ chosen.name }}</strong>
                        <small>
                          {{ chosen.sport || 'Competition' }}
                          · {{ chosen.participant_count }}
                          {{ chosen.participant_count === 1 ? 'entrant' : 'entrants' }}
                        </small>
                      </div>
                      <div class="picked-actions">
                        <button
                          type="button"
                          class="ghost-mini"
                          [disabled]="sending()"
                          (click)="openCompetitionInbox(chosen)"
                        >
                          Open inbox
                        </button>
                        <button
                          type="button"
                          class="icon-clear"
                          aria-label="Clear competition"
                          [disabled]="sending()"
                          (click)="clearCompetition()"
                        >
                          <ion-icon name="close-circle-outline" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  } @else {
                    <div class="combo" [class.open]="competitionMenuOpen()">
                      <label class="combo-field">
                        <ion-icon name="search-outline" aria-hidden="true" />
                        <input
                          type="search"
                          name="competition_search"
                          autocomplete="off"
                          maxlength="200"
                          placeholder="Search public competitions"
                          [value]="competitionQuery()"
                          [disabled]="sending()"
                          (focus)="openCompetitionMenu()"
                          (input)="onCompetitionQuery($event)"
                        />
                        <ion-icon name="chevron-down-outline" aria-hidden="true" />
                      </label>
                      @if (competitionMenuOpen()) {
                        <ul class="combo-list" role="listbox" aria-label="Public competitions">
                          @if (competitionsLoading()) {
                            <li class="muted">Searching…</li>
                          } @else if (competitionOptions().length === 0) {
                            <li class="muted">No public competitions match that search.</li>
                          } @else {
                            @for (option of competitionOptions(); track option.id) {
                              <li>
                                <button
                                  type="button"
                                  role="option"
                                  (click)="selectCompetition(option)"
                                >
                                  <strong>{{ option.name }}</strong>
                                  <small>
                                    {{ option.sport || 'Competition' }}
                                    · {{ option.participant_count }}
                                    {{ option.participant_count === 1 ? 'entrant' : 'entrants' }}
                                  </small>
                                </button>
                              </li>
                            }
                          }
                        </ul>
                      }
                    </div>
                  }
                </div>
              }
              <label class="wide">
                What would you like to run or sponsor?
                <textarea
                  name="message"
                  required
                  minlength="12"
                  rows="4"
                  [placeholder]="placeholder()"
                  [disabled]="sending()"
                ></textarea>
              </label>
            </div>

            @if (error()) {
              <p class="error" role="alert">{{ error() }}</p>
            }
            <button type="submit" class="primary" [disabled]="sending()">
              {{ sending() ? 'Sending…' : 'Send enquiry' }}
              @if (!sending()) {
                <ion-icon name="arrow-forward-outline" aria-hidden="true" />
              }
            </button>
          </form>
        }
      </div>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .panel {
      display: grid;
      overflow: hidden;
      border-radius: 24px;
      background: var(--fm-surface, #fff);
      box-shadow: 0 14px 36px rgb(15 23 42 / 10%);
    }
    .pitch {
      position: relative;
      width: 100%;
      /* Grow with copy on phones — a fixed 260px box spilled white text over the form. */
      height: auto;
      min-height: var(--fm-media-height, 260px);
      color: #fff;
      background: #0b1220;
      overflow: hidden;
    }
    .pitch-media {
      position: absolute;
      inset: 0;
      margin: 0;
      padding: 0;
      border: 0;
      background: transparent;
      cursor: pointer;
    }
    .pitch-media img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .pitch::after {
      content: '';
      position: absolute;
      inset: 0;
      background:
        linear-gradient(0deg, rgb(4 10 22 / 45%), transparent 70%),
        var(--fm-gradient);
      opacity: 0.92;
    }
    .pitch-copy {
      position: relative;
      z-index: 1;
      display: grid;
      gap: 10px;
      padding: 20px 18px;
    }
    .eyebrow {
      margin: 0;
      color: #5eead4;
      font-size: 0.72rem;
      font-weight: 800;
      letter-spacing: 0.12em;
      text-transform: uppercase;
    }
    h2 {
      margin: 0;
      font-size: clamp(1.5rem, 3.4vw, 2.2rem);
      line-height: 1.1;
      letter-spacing: -0.02em;
    }
    .lede {
      margin: 0;
      color: rgb(255 255 255 / 82%);
      line-height: 1.55;
    }
    .perks {
      display: grid;
      gap: 12px;
      margin: 4px 0 0;
      padding: 0;
      list-style: none;
    }
    .perks li {
      display: grid;
      grid-template-columns: 38px 1fr;
      gap: 12px;
      align-items: start;
    }
    .perks .icon {
      display: grid;
      place-items: center;
      width: 38px;
      height: 38px;
      border-radius: 12px;
      background: rgb(255 255 255 / 14%);
      font-size: 1.2rem;
    }
    .perks strong,
    .perks small {
      display: block;
    }
    .perks small {
      margin-top: 2px;
      color: rgb(255 255 255 / 72%);
      line-height: 1.4;
    }
    .who {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin: 4px 0 0;
    }
    .who span {
      padding: 4px 10px;
      border: 1px solid rgb(255 255 255 / 30%);
      border-radius: 999px;
      font-size: 0.74rem;
      font-weight: 700;
    }
    .how {
      display: grid;
      gap: 10px;
      margin-top: 4px;
    }
    .how-label {
      margin: 0;
      color: #5eead4;
      font-size: 0.72rem;
      font-weight: 800;
      letter-spacing: 0.12em;
      text-transform: uppercase;
    }
    .how-card {
      display: grid;
      gap: 6px;
      padding: 12px 14px;
      border: 1px solid rgb(255 255 255 / 18%);
      border-radius: 14px;
      background: rgb(255 255 255 / 8%);
    }
    .how-card.on {
      border-color: rgb(94 234 212 / 55%);
      background: rgb(15 118 110 / 28%);
    }
    .how-card strong {
      font-size: 0.95rem;
    }
    .how-card p {
      margin: 0;
      color: rgb(255 255 255 / 78%);
      font-size: 0.84rem;
      line-height: 1.45;
    }
    .how-action {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      margin-top: 2px;
      padding: 0;
      border: 0;
      background: transparent;
      color: #5eead4;
      font: inherit;
      font-size: 0.82rem;
      font-weight: 750;
      cursor: pointer;
      justify-self: start;
    }
    .path {
      display: grid;
      grid-template-columns: 1fr;
      gap: 10px;
      margin-bottom: 12px;
    }
    @media (min-width: 560px) {
      .path {
        grid-template-columns: 1fr 1fr;
      }
    }
    .path button {
      display: grid;
      gap: 4px;
      padding: 12px;
      border: 1.5px solid var(--fm-line, #e2e8f0);
      border-radius: 14px;
      background: var(--fm-chip-bg, #f1f5f9);
      color: var(--fm-ink, #0f172a);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .path button.selected {
      border-color: #0f766e;
      background: var(--fm-chip-selected, #e6f4f2);
      box-shadow: 0 0 0 3px rgb(15 118 110 / 14%);
    }
    .path strong,
    .path small {
      display: block;
    }
    .path small {
      color: var(--ion-color-medium);
      font-size: 0.74rem;
      line-height: 1.35;
    }
    .path-hint {
      margin: 0 0 12px;
      color: var(--ion-color-medium);
      font-size: 0.86rem;
      line-height: 1.45;
    }
    .linkish {
      display: inline;
      margin: 0;
      padding: 0;
      border: 0;
      background: transparent;
      color: #0f766e;
      font: inherit;
      font-weight: 750;
      cursor: pointer;
    }
    .picker {
      display: grid;
      gap: 8px;
    }
    .picker-label {
      font-size: 0.82rem;
      font-weight: 650;
    }
    .picked {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px;
      border: 1.5px solid #0f766e;
      border-radius: 14px;
      background: var(--fm-chip-selected, #e6f4f2);
    }
    .picked strong,
    .picked small {
      display: block;
    }
    .picked small {
      margin-top: 2px;
      color: var(--ion-color-medium);
      font-size: 0.74rem;
    }
    .picked-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }
    .ghost-mini {
      padding: 7px 10px;
      border: 1px solid #0f766e;
      border-radius: 999px;
      background: #fff;
      color: #0f766e;
      font: inherit;
      font-size: 0.78rem;
      font-weight: 750;
      cursor: pointer;
    }
    .icon-clear {
      display: grid;
      place-items: center;
      width: 34px;
      height: 34px;
      padding: 0;
      border: 0;
      border-radius: 999px;
      background: transparent;
      color: var(--ion-color-medium);
      font-size: 1.25rem;
      cursor: pointer;
    }
    .combo {
      position: relative;
    }
    .combo-field {
      display: grid;
      grid-template-columns: auto 1fr auto;
      gap: 8px;
      align-items: center;
      padding: 0 12px;
      border: 1px solid var(--fm-line, #e2e8f0);
      border-radius: 12px;
      background: var(--fm-field-bg, #fff);
    }
    .combo.open .combo-field {
      border-color: #0f766e;
      box-shadow: 0 0 0 3px rgb(15 118 110 / 14%);
    }
    .combo-field input {
      border: 0;
      padding: 11px 0;
      background: transparent;
      box-shadow: none;
      outline: none;
    }
    .combo-field ion-icon {
      color: var(--ion-color-medium);
      font-size: 1.1rem;
    }
    .combo-list {
      position: absolute;
      z-index: 5;
      top: calc(100% + 6px);
      left: 0;
      right: 0;
      max-height: 240px;
      overflow: auto;
      margin: 0;
      padding: 6px;
      list-style: none;
      border: 1px solid var(--fm-line, #e2e8f0);
      border-radius: 14px;
      background: #fff;
      box-shadow: 0 14px 28px rgb(15 23 42 / 12%);
    }
    .combo-list li.muted {
      padding: 12px;
      color: var(--ion-color-medium);
      font-size: 0.84rem;
    }
    .combo-list button {
      display: grid;
      gap: 2px;
      width: 100%;
      padding: 10px 12px;
      border: 0;
      border-radius: 10px;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .combo-list button:hover,
    .combo-list button:focus-visible {
      background: var(--fm-chip-bg, #f1f5f9);
    }
    .combo-list strong,
    .combo-list small {
      display: block;
    }
    .combo-list small {
      color: var(--ion-color-medium);
      font-size: 0.74rem;
    }
    .form-card {
      padding: 18px 16px 20px;
    }
    h3 {
      margin: 0;
      font-size: 1.15rem;
    }
    .hint {
      margin: 4px 0 10px;
      color: var(--ion-color-medium);
    }
    form {
      display: grid;
      gap: 12px;
    }
    .audience {
      display: grid;
      grid-template-columns: 1fr;
      gap: 10px;
    }
    @media (min-width: 560px) {
      .audience {
        grid-template-columns: 1fr 1fr;
      }
    }
    .audience button {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 10px;
      align-items: center;
      padding: 12px;
      border: 1.5px solid var(--fm-line, #e2e8f0);
      border-radius: 14px;
      background: var(--fm-chip-bg, #f1f5f9);
      color: var(--fm-ink, #0f172a);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .audience ion-icon {
      font-size: 1.4rem;
      color: #0f766e;
    }
    .audience strong,
    .audience small {
      display: block;
    }
    .audience small {
      color: var(--ion-color-medium);
      font-size: 0.74rem;
    }
    .audience button.selected {
      border-color: #0f766e;
      background: var(--fm-chip-selected, #e6f4f2);
      box-shadow: 0 0 0 3px rgb(15 118 110 / 14%);
    }
    .interests {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin: 0;
      padding: 0;
      border: 0;
    }
    legend {
      width: 100%;
      margin-bottom: 8px;
      font-size: 0.82rem;
      font-weight: 700;
    }
    .interests button {
      padding: 7px 12px;
      border: 1px solid var(--fm-line, #e2e8f0);
      border-radius: 999px;
      background: transparent;
      color: var(--fm-ink, #0f172a);
      font: inherit;
      font-size: 0.82rem;
      font-weight: 650;
      cursor: pointer;
    }
    .interests button.on {
      border-color: #ea580c;
      background: #ea580c;
      color: #fff;
    }
    .fields {
      display: grid;
      gap: 12px;
    }
    label {
      display: grid;
      gap: 6px;
      font-size: 0.82rem;
      font-weight: 650;
    }
    input,
    textarea {
      box-sizing: border-box;
      width: 100%;
      padding: 11px 12px;
      border: 1px solid var(--fm-line, #e2e8f0);
      border-radius: 12px;
      background: var(--fm-field-bg, #fff);
      color: var(--fm-ink, #0f172a);
      font: inherit;
    }
    input:focus,
    textarea:focus {
      outline: 2px solid rgb(15 118 110 / 35%);
      border-color: #0f766e;
    }
    .error {
      margin: 0;
      color: var(--ion-color-danger);
      font-size: 0.86rem;
    }
    .primary,
    .ghost {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 46px;
      padding: 0 18px;
      border-radius: 999px;
      font: inherit;
      font-weight: 800;
      cursor: pointer;
    }
    .primary {
      border: 0;
      background: var(--fm-gradient);
      color: #fff;
      box-shadow: 0 8px 18px rgb(14 116 144 / 26%);
    }
    .primary:disabled {
      opacity: 0.6;
      cursor: default;
    }
    .ghost {
      border: 1px solid var(--fm-line, #e2e8f0);
      background: transparent;
      color: var(--fm-ink, #0f172a);
    }
    .done {
      display: grid;
      justify-items: start;
      gap: 10px;
      padding: 20px 0;
    }
    .done ion-icon {
      font-size: 3rem;
      color: #16a34a;
    }
    .done p {
      margin: 0;
      color: var(--ion-color-medium);
      line-height: 1.5;
    }
    @media (min-width: 880px) {
      .panel {
        grid-template-columns: 1fr;
      }
      .pitch-copy {
        padding: 24px 22px;
      }
      .form-card {
        padding: 22px;
      }
      .fields {
        grid-template-columns: 1fr 1fr;
      }
      .fields .wide {
        grid-column: 1 / -1;
      }
    }
  `,
})
export class LandingEnquiryComponent {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly perks = PERKS;
  readonly steps = STEPS;
  readonly interests = INTERESTS;
  readonly audiences = ['Clubs', 'Schools', 'Municipalities', 'Companies', 'Brands'];
  readonly audience = signal<Audience>('corporate');
  readonly sponsorPath = signal<SponsorPath>('new');
  readonly picked = signal<string[]>([]);
  readonly sending = signal(false);
  readonly sent = signal(false);
  readonly sentName = signal('');
  readonly error = signal<string | null>(null);
  readonly competitionQuery = signal('');
  readonly competitionOptions = signal<Competition[]>([]);
  readonly selectedCompetition = signal<Competition | null>(null);
  readonly competitionMenuOpen = signal(false);
  readonly competitionsLoading = signal(false);
  private competitionSearchTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    addIcons({
      arrowForwardOutline,
      briefcaseOutline,
      checkmarkCircle,
      chevronDownOutline,
      closeCircleOutline,
      megaphoneOutline,
      peopleOutline,
      schoolOutline,
      searchOutline,
      shirtOutline,
      trophyOutline,
    });
  }

  choose(audience: Audience): void {
    if (this.audience() === audience) return;
    this.audience.set(audience);
    this.picked.set([]);
  }

  choosePath(path: SponsorPath): void {
    this.sponsorPath.set(path);
    if (path === 'existing') {
      this.openCompetitionMenu();
      this.loadPublicCompetitions(this.competitionQuery());
    } else {
      this.competitionMenuOpen.set(false);
    }
  }

  toggle(interest: string): void {
    this.picked.update((list) =>
      list.includes(interest) ? list.filter((item) => item !== interest) : [...list, interest],
    );
  }

  placeholder(): string {
    if (this.sponsorPath() === 'existing') {
      return this.audience() === 'government'
        ? 'e.g. We want naming rights on the district schools cup and a Partners chat with the organisers.'
        : 'e.g. We want our logo on Harbour Sunday League kit and to chat with the owner in Partners.';
    }
    return this.audience() === 'government'
      ? 'e.g. A district schools cup for 40 schools, with public tables for parents.'
      : 'e.g. A quarterly KPI league for 6 branches, and our logo on the Saturday league.';
  }

  submit(event: Event): void {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const data = new FormData(form);
    const value = (key: string) => String(data.get(key) ?? '').trim();
    const note = value('message');
    const interests = this.picked();
    const pathLabel = this.sponsorPath() === 'new' ? 'New competition' : 'Existing competition';
    const chosen = this.selectedCompetition();
    const parts = [
      `Path: ${pathLabel}.`,
      interests.length ? `Interested in: ${interests.join(', ')}.` : '',
      chosen ? `Competition: ${chosen.name} (${chosen.id}).` : '',
      note,
    ].filter(Boolean);
    const message = parts.join('\n\n');
    if (!value('organisation') || !value('contact_name') || !value('email') || value('phone').length < 7 || note.length < 12) {
      this.error.set('Fill in the organisation, your name, email, cellphone and a short note.');
      return;
    }
    if (this.sponsorPath() === 'existing' && !chosen) {
      this.error.set('Search and pick a public competition, or open its inbox once you are signed in.');
      return;
    }
    this.sending.set(true);
    this.error.set(null);
    this.api
      .sendEnquiry({
        kind: 'partnership',
        audience: this.audience(),
        organisation: value('organisation'),
        contact_name: value('contact_name'),
        email: value('email'),
        phone: value('phone'),
        message,
      })
      .subscribe({
        next: () => {
          this.sending.set(false);
          this.error.set(null);
          this.sentName.set(value('contact_name').split(/\s+/)[0]);
          this.sent.set(true);
          this.picked.set([]);
          this.selectedCompetition.set(null);
          form.reset();
        },
        error: () => {
          this.sending.set(false);
          this.error.set('Could not send that just now. Try again in a moment.');
        },
      });
  }

  reset(): void {
    this.sent.set(false);
    this.error.set(null);
  }

  openCompetitionMenu(): void {
    this.competitionMenuOpen.set(true);
    if (!this.competitionOptions().length) {
      this.loadPublicCompetitions(this.competitionQuery());
    }
  }

  onCompetitionQuery(event: Event): void {
    const value = String((event.target as HTMLInputElement).value ?? '');
    this.competitionQuery.set(value);
    this.competitionMenuOpen.set(true);
    if (this.competitionSearchTimer) clearTimeout(this.competitionSearchTimer);
    this.competitionSearchTimer = setTimeout(() => this.loadPublicCompetitions(value), 220);
  }

  loadPublicCompetitions(search = ''): void {
    this.competitionsLoading.set(true);
    this.api
      .listCompetitions({
        is_private: false,
        page_size: 30,
        search: search.trim() || undefined,
      })
      .subscribe({
        next: (page) => {
          this.competitionOptions.set(
            page.results.filter((row) => !row.is_private && row.status !== 'archived'),
          );
          this.competitionsLoading.set(false);
        },
        error: () => {
          this.competitionOptions.set([]);
          this.competitionsLoading.set(false);
        },
      });
  }

  selectCompetition(option: Competition): void {
    this.selectedCompetition.set(option);
    this.competitionQuery.set(option.name);
    this.competitionMenuOpen.set(false);
  }

  clearCompetition(): void {
    this.selectedCompetition.set(null);
    this.competitionQuery.set('');
    this.competitionMenuOpen.set(true);
    this.loadPublicCompetitions('');
  }

  openCompetitionInbox(competition: Competition): void {
    const commands = competitionTabCommands(competition.id, 'partners');
    if (this.auth.isAuthenticated()) {
      void this.router.navigate(commands);
      return;
    }
    void this.router.navigate(['/login'], {
      queryParams: { next: commands.join('/') },
      replaceUrl: true,
    });
  }

  goPath(path: SponsorPath): void {
    this.sponsorPath.set(path);
    if (path === 'new') {
      this.goCreateProfile();
      return;
    }
    this.choosePath('existing');
  }

  goCreateProfile(): void {
    if (this.auth.isAuthenticated()) {
      void this.router.navigate(['/tabs/profile'], {
        queryParams: { next: '/tabs/competitions/new' },
      });
      return;
    }
    void this.router.navigate(['/register'], {
      queryParams: { next: '/tabs/competitions/new' },
    });
  }

  goLogin(): void {
    const next = '/?demo=soccer';
    if (this.auth.isAuthenticated()) {
      void this.router.navigateByUrl(next);
      return;
    }
    void this.router.navigate(['/login'], {
      queryParams: { next },
      replaceUrl: true,
    });
  }
}

