import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonModal,
  IonSpinner,
  IonTitle,
  IonToolbar,
  ToastController,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { closeOutline, copyOutline, logoWhatsapp, mailOutline, printOutline } from 'ionicons/icons';

import { ApiService } from '../../core/api.service';
import { extractErrorMessage } from '../../core/error-message';
import type { InviteLink, InviteRole } from '../../core/models';

const ROLES: { id: InviteRole; label: string; hint: string }[] = [
  { id: 'scorer', label: 'Scorer', hint: 'Records results from the touchline' },
  { id: 'player', label: 'Player', hint: 'Joins the league' },
  { id: 'viewer', label: 'Viewer', hint: 'Can follow, not score' },
];

@Component({
  selector: 'fm-invite-sheet',
  standalone: true,
  imports: [IonModal, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonIcon, IonContent, IonSpinner],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-modal
      [isOpen]="open()"
      [initialBreakpoint]="0.92"
      [breakpoints]="[0, 0.92, 1]"
      (didPresent)="ensure()"
      (didDismiss)="closed.emit()"
    >
      <ng-template>
        <ion-header>
          <ion-toolbar>
            <ion-title>Invite</ion-title>
            <ion-buttons slot="end">
              <ion-button (click)="closed.emit()">
                <ion-icon slot="icon-only" name="close-outline" aria-label="Close" />
              </ion-button>
            </ion-buttons>
          </ion-toolbar>
        </ion-header>
        <ion-content class="sheet">
          <p class="lede">
            Share a QR or link for {{ competitionName() }}. People create a Fair Measure profile
            first, then join.
          </p>
          <div class="roles" role="radiogroup" aria-label="Role">
            @for (choice of roles; track choice.id) {
              <button
                type="button"
                role="radio"
                [attr.aria-checked]="role() === choice.id"
                [class.on]="role() === choice.id"
                (click)="choose(choice.id)"
              >
                <strong>{{ choice.label }}</strong>
                <small>{{ choice.hint }}</small>
              </button>
            }
          </div>

          @if (error()) {
            <p class="err" role="alert">{{ error() }}</p>
            <ion-button expand="block" fill="outline" (click)="ensure(true)">Try again</ion-button>
          } @else if (!link()) {
            <div class="wait"><ion-spinner name="crescent" /></div>
          } @else {
            <label class="link">
              Invite link
              <input readonly [value]="link()!.url" (focus)="$any($event.target).select()" />
            </label>
            <div class="actions">
              <ion-button expand="block" (click)="copy()">
                <ion-icon slot="start" name="copy-outline" aria-hidden="true" />
                {{ copied() ? 'Copied' : 'Copy link' }}
              </ion-button>
              <button
                type="button"
                class="whatsapp"
                (click)="shareWhatsApp()"
                [disabled]="whatsappBusy()"
              >
                <ion-icon name="logo-whatsapp" aria-hidden="true" />
                {{ whatsappBusy() ? 'Preparing…' : 'Share to WhatsApp' }}
              </button>
              <ion-button expand="block" fill="outline" (click)="printQr()">
                <ion-icon slot="start" name="print-outline" aria-hidden="true" />
                Print QR code
              </ion-button>
            </div>
            <figure class="qr">
              <img [src]="qrSrc()" width="180" height="180" alt="QR code for this competition" />
              <figcaption>Open QR — reusable until it expires. Profile required to join.</figcaption>
            </figure>

            <section class="email">
              <h2>Send by email</h2>
              <p>Creates a one-person invite for that address and emails the link plus QR.</p>
              <label>
                Email
                <input
                  type="email"
                  autocomplete="email"
                  [value]="email()"
                  (input)="email.set($any($event.target).value)"
                  placeholder="friend@example.com"
                />
              </label>
              @if (emailError()) {
                <p class="err" role="alert">{{ emailError() }}</p>
              }
              <ion-button expand="block" fill="outline" (click)="sendEmail()" [disabled]="emailBusy()">
                <ion-icon slot="start" name="mail-outline" aria-hidden="true" />
                @if (emailBusy()) {
                  Sending…
                } @else {
                  Send invite email
                }
              </ion-button>
            </section>
          }
        </ion-content>
      </ng-template>
    </ion-modal>
  `,
  styles: `
    .sheet {
      --padding-start: 16px;
      --padding-end: 16px;
      --padding-top: 8px;
      --padding-bottom: 24px;
    }

    .lede {
      margin: 8px 0 12px;
      color: var(--ion-color-medium);
      line-height: 1.4;
    }

    .roles {
      display: grid;
      gap: 8px;
    }

    .roles button {
      display: grid;
      gap: 2px;
      padding: 10px 12px;
      border: 1px solid var(--fm-line, var(--ion-color-step-200, #d7dde5));
      border-radius: 12px;
      background: var(--ion-background-color, #fff);
      color: inherit;
      text-align: left;
      font: inherit;
    }

    .roles button.on {
      border-color: var(--ion-color-primary);
      background: color-mix(in srgb, var(--ion-color-primary) 12%, transparent);
    }

    .roles small {
      color: var(--ion-color-medium);
    }

    .link {
      display: grid;
      gap: 6px;
      margin-top: 16px;
      font-size: 0.85rem;
      font-weight: 700;
    }

    .link input,
    .email input {
      min-height: 44px;
      padding: 8px 10px;
      border: 1px solid var(--fm-line, var(--ion-color-step-200, #d7dde5));
      border-radius: 12px;
      background: var(--ion-color-light, #f4f5f8);
      color: inherit;
      font: inherit;
      font-weight: 500;
    }

    .actions {
      display: grid;
      gap: 8px;
      margin-top: 12px;
    }

    .whatsapp {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 44px;
      border: 0;
      border-radius: 12px;
      background: #128c7e;
      color: #fff;
      font: inherit;
      font-weight: 700;
      cursor: pointer;
    }

    .whatsapp:disabled {
      opacity: 0.7;
      cursor: wait;
    }

    .qr {
      display: grid;
      justify-items: center;
      gap: 8px;
      margin: 18px 0 0;
    }

    .qr img {
      border-radius: 12px;
      background: #fff;
    }

    .qr figcaption,
    .err {
      margin: 0;
      color: var(--ion-color-medium);
      text-align: center;
    }

    .err {
      color: var(--ion-color-danger);
      text-align: left;
    }

    .wait {
      display: grid;
      place-items: center;
      padding: 28px 0;
    }

    .email {
      display: grid;
      gap: 10px;
      margin-top: 24px;
      padding-top: 16px;
      border-top: 1px solid var(--fm-line, var(--ion-color-step-200, #d7dde5));
    }

    .email h2 {
      margin: 0;
      font-size: 1.05rem;
    }

    .email p {
      margin: 0;
      color: var(--ion-color-medium);
      line-height: 1.4;
    }

    .email label {
      display: grid;
      gap: 6px;
      font-size: 0.85rem;
      font-weight: 700;
    }
  `,
})
export class InviteSheetComponent {
  private readonly api = inject(ApiService);
  private readonly toasts = inject(ToastController);
  private readonly cache = new Map<InviteRole, InviteLink>();

  readonly open = input(false);
  readonly competitionId = input.required<string>();
  readonly competitionName = input.required<string>();
  readonly closed = output<void>();

  readonly roles = ROLES;
  readonly role = signal<InviteRole>('scorer');
  readonly link = signal<InviteLink | null>(null);
  readonly error = signal<string | null>(null);
  readonly copied = signal(false);
  readonly email = signal('');
  readonly emailError = signal<string | null>(null);
  readonly emailBusy = signal(false);
  readonly whatsappBusy = signal(false);

  constructor() {
    addIcons({ closeOutline, copyOutline, logoWhatsapp, mailOutline, printOutline });
  }

  choose(role: InviteRole): void {
    if (role === this.role() && this.link()) return;
    this.role.set(role);
    this.copied.set(false);
    const cached = this.cache.get(role);
    if (cached) {
      this.link.set(cached);
      this.error.set(null);
      return;
    }
    this.fetch(role);
  }

  ensure(force = false): void {
    const role = this.role();
    if (!force && this.cache.has(role)) {
      this.link.set(this.cache.get(role) ?? null);
      return;
    }
    this.fetch(role);
  }

  qrSrc(): string {
    const url = this.link()?.url;
    return url ? this.api.inviteQrUrl(url) : '';
  }

  async copy(): Promise<void> {
    const url = this.link()?.url;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      this.copied.set(true);
    } catch {
      this.copied.set(false);
      const toast = await this.toasts.create({
        message: 'Select the link and copy it.',
        duration: 2200,
      });
      await toast.present();
    }
  }

  whatsappText(): string {
    const url = this.link()?.url ?? '';
    const verb =
      this.role() === 'scorer' ? 'score' : this.role() === 'player' ? 'play in' : 'follow';
    return (
      `You're invited to ${verb} ${this.competitionName()} on Fair Measure.\n\n` +
      `Create a profile (or sign in), then open this link:\n${url}\n\n` +
      `Or scan the QR code if one is attached.`
    );
  }

  async shareWhatsApp(): Promise<void> {
    const row = this.link();
    if (!row || this.whatsappBusy()) return;
    this.whatsappBusy.set(true);
    const text = this.whatsappText();
    try {
      const qrFile = await this.qrFile();
      if (qrFile && typeof navigator.share === 'function') {
        const payload: ShareData = { title: this.competitionName(), text, url: row.url, files: [qrFile] };
        if (!navigator.canShare || navigator.canShare(payload)) {
          await navigator.share(payload);
          return;
        }
        const textOnly: ShareData = { title: this.competitionName(), text, url: row.url };
        if (!navigator.canShare || navigator.canShare(textOnly)) {
          await navigator.share(textOnly);
          return;
        }
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
    } finally {
      this.whatsappBusy.set(false);
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  }

  private async qrFile(): Promise<File | null> {
    const src = this.qrSrc();
    if (!src) return null;
    try {
      const response = await fetch(src);
      if (!response.ok) return null;
      const blob = await response.blob();
      const type = blob.type || 'image/svg+xml';
      const ext = type.includes('png') ? 'png' : 'svg';
      return new File([blob], `fair-measure-invite.${ext}`, { type });
    } catch {
      return null;
    }
  }

  async printQr(): Promise<void> {
    const row = this.link();
    if (!row) return;
    const qr = this.qrSrc();
    const roleLabel = this.roles.find((choice) => choice.id === this.role())?.label ?? this.role();
    const name = this.competitionName();
    const win = window.open('', '_blank', 'noopener,noreferrer,width=520,height=720');
    if (!win) {
      const toast = await this.toasts.create({
        message: 'Allow pop-ups to print the QR code.',
        duration: 2800,
      });
      await toast.present();
      return;
    }
    const safeName = escapeHtml(name);
    const safeRole = escapeHtml(roleLabel);
    const safeUrl = escapeHtml(row.url);
    const safeQr = escapeHtml(qr);
    win.document.write(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Invite QR — ${safeName}</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 32px; color: #0b1220; text-align: center; }
    h1 { font-size: 1.4rem; margin: 0 0 8px; }
    p { margin: 0 0 12px; color: #445; }
    img { width: 280px; height: 280px; background: #fff; }
    .url { margin-top: 16px; font-size: 0.95rem; word-break: break-all; }
    @media print {
      body { margin: 16px; }
      button { display: none; }
    }
  </style>
</head>
<body>
  <h1>${safeName}</h1>
  <p>Join as ${safeRole} on Fair Measure</p>
  <p>Create a profile (or sign in), then scan this code.</p>
  <img src="${safeQr}" width="280" height="280" alt="Invite QR code" />
  <p class="url"><strong>Link:</strong><br />${safeUrl}</p>
  <script>
    const img = document.querySelector('img');
    const go = () => { window.focus(); window.print(); };
    if (img.complete) go();
    else img.addEventListener('load', go);
    img.addEventListener('error', go);
  </script>
</body>
</html>`);
    win.document.close();
  }

  sendEmail(): void {
    const address = this.email().trim();
    if (!address || !address.includes('@')) {
      this.emailError.set('Enter a valid email address.');
      return;
    }
    if (this.emailBusy()) return;
    this.emailBusy.set(true);
    this.emailError.set(null);
    this.api
      .createInviteLink(this.competitionId(), {
        role: this.role(),
        email: address,
        send_email: true,
      })
      .subscribe({
        next: async () => {
          this.emailBusy.set(false);
          this.email.set('');
          const toast = await this.toasts.create({
            message: `Invite emailed to ${address}. Check the server console in local dev.`,
            duration: 3200,
          });
          await toast.present();
        },
        error: (err: unknown) => {
          this.emailBusy.set(false);
          this.emailError.set(extractErrorMessage(err, 'Could not send that invite email.'));
        },
      });
  }

  private fetch(role: InviteRole): void {
    this.link.set(null);
    this.error.set(null);
    this.api.createInviteLink(this.competitionId(), { role }).subscribe({
      next: (created) => {
        this.cache.set(role, created);
        if (this.role() === role) this.link.set(created);
      },
      error: (err: unknown) => {
        if (this.role() === role) {
          this.error.set(extractErrorMessage(err, 'Could not create an invite link.'));
        }
      },
    });
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
