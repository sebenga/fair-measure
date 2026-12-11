import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { checkmarkCircle, mailOutline } from 'ionicons/icons';

import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';

/** Public Contact Us form — messages go to the marketing inbox. */
@Component({
  selector: 'fm-landing-contact',
  standalone: true,
  imports: [IonIcon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: block;
    }
    .panel {
      display: grid;
      gap: 18px;
      margin: 12px 0 8px;
    }
    @media (min-width: 900px) {
      .panel {
        grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.05fr);
        gap: 22px;
        align-items: start;
      }
    }
    .pitch {
      display: grid;
      gap: 14px;
      padding: 22px;
      border-radius: 24px;
      background: linear-gradient(145deg, #0f766e 0%, #0e7490 55%, #155e75 100%);
      color: #fff;
      box-shadow: 0 18px 40px rgb(15 118 110 / 22%);
    }
    .eyebrow {
      margin: 0 0 6px;
      color: #5eead4;
      font-size: 0.72rem;
      font-weight: 800;
      letter-spacing: 0.12em;
      text-transform: uppercase;
    }
    h2 {
      margin: 0 0 8px;
      font-size: clamp(1.35rem, 2.4vw, 1.85rem);
      line-height: 1.2;
    }
    .lede {
      margin: 0;
      color: rgb(255 255 255 / 82%);
      line-height: 1.55;
    }
    .points {
      display: grid;
      gap: 10px;
      margin: 4px 0 0;
      padding: 0;
      list-style: none;
    }
    .points li {
      display: grid;
      grid-template-columns: 36px 1fr;
      gap: 10px;
      align-items: start;
    }
    .points .icon {
      display: grid;
      place-items: center;
      width: 36px;
      height: 36px;
      border-radius: 12px;
      background: rgb(255 255 255 / 14%);
      font-size: 1.15rem;
    }
    .points strong,
    .points small {
      display: block;
    }
    .points small {
      margin-top: 2px;
      color: rgb(255 255 255 / 72%);
      line-height: 1.4;
    }
    .form-card {
      display: grid;
      gap: 12px;
      padding: 20px;
      border-radius: 24px;
      background: var(--fm-surface, #fff);
      border: 1px solid var(--fm-line, #e2e8f0);
      box-shadow: 0 12px 28px rgb(15 23 42 / 6%);
    }
    .form-card h3 {
      margin: 0;
      font-size: 1.15rem;
    }
    .hint {
      margin: 0;
      color: var(--ion-color-medium);
      font-size: 0.9rem;
      line-height: 1.45;
    }
    form {
      display: grid;
      gap: 12px;
    }
    .fields {
      display: grid;
      gap: 12px;
    }
    @media (min-width: 560px) {
      .fields {
        grid-template-columns: 1fr 1fr;
      }
      .fields .wide {
        grid-column: 1 / -1;
      }
    }
    label {
      display: grid;
      gap: 6px;
      font-size: 0.82rem;
      font-weight: 650;
      color: var(--fm-ink, #0f172a);
    }
    input,
    textarea {
      width: 100%;
      box-sizing: border-box;
      min-height: 44px;
      padding: 10px 12px;
      border: 1.5px solid var(--fm-line, #e2e8f0);
      border-radius: 12px;
      background: var(--fm-chip-bg, #f8fafc);
      color: inherit;
      font: inherit;
    }
    textarea {
      min-height: 140px;
      resize: vertical;
    }
    input:focus,
    textarea:focus {
      outline: none;
      border-color: #0f766e;
      box-shadow: 0 0 0 3px rgb(15 118 110 / 14%);
      background: #fff;
    }
    .alert {
      margin: 0;
      color: #b91c1c;
      font-size: 0.88rem;
    }
    .submit {
      min-height: 46px;
      padding: 0 18px;
      border: 0;
      border-radius: 999px;
      background: var(--fm-gradient, linear-gradient(135deg, #0f766e, #0e7490));
      color: var(--fm-on-fill, #fff);
      font: inherit;
      font-weight: 750;
      cursor: pointer;
      justify-self: start;
      box-shadow: 0 8px 18px rgb(14 116 144 / 26%);
    }
    .submit:disabled {
      opacity: 0.7;
      cursor: default;
    }
    .done {
      display: grid;
      gap: 10px;
      justify-items: start;
      padding: 8px 0;
    }
    .done ion-icon {
      font-size: 2rem;
      color: #0f766e;
    }
    .done h3 {
      margin: 0;
    }
    .done p {
      margin: 0;
      color: var(--ion-color-medium);
      line-height: 1.5;
    }
    .ghost {
      min-height: 40px;
      padding: 0 14px;
      border: 1px solid var(--fm-line, #e2e8f0);
      border-radius: 999px;
      background: var(--fm-surface, #fff);
      color: var(--fm-ink, #0f172a);
      font: inherit;
      font-weight: 700;
      cursor: pointer;
    }
  `,
  template: `
    <div class="panel">
      <aside class="pitch">
        <div>
          <p class="eyebrow">Contact</p>
          <h2>We read every message</h2>
          <p class="lede">
            Questions about your league, account, invites, or anything else on Fair Measure —
            send a note and we will reply by email.
          </p>
        </div>
        <ul class="points">
          <li>
            <span class="icon"><ion-icon name="mail-outline" aria-hidden="true" /></span>
            <span>
              <strong>Support and product questions</strong>
              <small>Invites, results, Kids, scouting, or how a competition works.</small>
            </span>
          </li>
          <li>
            <span class="icon"><ion-icon name="mail-outline" aria-hidden="true" /></span>
            <span>
              <strong>Partnerships?</strong>
              <small>
                For corporate or government slots, use
                <a routerLink="/enquire" style="color:#5eead4;font-weight:750">Become a partner</a>
                instead — or mention it here and we will route it.
              </small>
            </span>
          </li>
        </ul>
      </aside>

      <div class="form-card">
        @if (sent()) {
          <div class="done" role="status">
            <ion-icon name="checkmark-circle" aria-hidden="true" />
            <h3>Thanks, {{ sentName() }}.</h3>
            <p>Your message is with the Fair Measure team. We will reply by email.</p>
            <button type="button" class="ghost" (click)="reset()">Send another message</button>
          </div>
        } @else {
          <h3>Contact Fair Measure</h3>
          <p class="hint">Tell us how we can help. Phone is optional.</p>
          <form (submit)="submit($event)" novalidate>
            <div class="fields">
              <label class="wide">
                Subject
                <input
                  name="organisation"
                  maxlength="200"
                  placeholder="e.g. Help with my invite code"
                  [disabled]="sending()"
                />
              </label>
              <label>
                Your name
                <input
                  name="contact_name"
                  required
                  maxlength="160"
                  [value]="auth.user()?.display_name || ''"
                  [disabled]="sending()"
                />
              </label>
              <label>
                Email
                <input
                  name="email"
                  type="email"
                  required
                  [value]="auth.user()?.email || ''"
                  [disabled]="sending()"
                />
              </label>
              <label>
                Cellphone (optional)
                <input
                  name="phone"
                  type="tel"
                  maxlength="32"
                  autocomplete="tel"
                  [value]="auth.user()?.phone || ''"
                  [disabled]="sending()"
                />
              </label>
              <label class="wide">
                Message
                <textarea
                  name="message"
                  required
                  minlength="12"
                  rows="6"
                  placeholder="What do you need help with?"
                  [disabled]="sending()"
                ></textarea>
              </label>
            </div>
            @if (error()) {
              <p class="alert" role="alert">{{ error() }}</p>
            }
            <button type="submit" class="submit" [disabled]="sending()">
              {{ sending() ? 'Sending…' : 'Send message' }}
            </button>
          </form>
        }
      </div>
    </div>
  `,
})
export class LandingContactComponent {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);

  readonly sending = signal(false);
  readonly sent = signal(false);
  readonly sentName = signal('');
  readonly error = signal<string | null>(null);

  constructor() {
    addIcons({ checkmarkCircle, mailOutline });
  }

  submit(event: Event): void {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const data = new FormData(form);
    const value = (key: string) => String(data.get(key) ?? '').trim();
    const contact_name = value('contact_name');
    const email = value('email');
    const message = value('message');
    const organisation = value('organisation');
    const phone = value('phone');
    if (!contact_name || !email || message.length < 12) {
      this.error.set('Enter your name, email and a short message.');
      return;
    }
    this.sending.set(true);
    this.error.set(null);
    this.api
      .sendEnquiry({
        kind: 'contact',
        organisation: organisation || 'Contact us',
        contact_name,
        email,
        phone: phone || undefined,
        message,
      })
      .subscribe({
        next: () => {
          this.sending.set(false);
          this.sentName.set(contact_name.split(/\s+/)[0] || contact_name);
          this.sent.set(true);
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
}
