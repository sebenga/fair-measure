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
import { closeOutline, copyOutline, logoWhatsapp } from 'ionicons/icons';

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
            One link for {{ competitionName() }}. They join with their name — no account first.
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
              <a class="whatsapp" [href]="whatsappHref()" target="_blank" rel="noopener noreferrer">
                <ion-icon name="logo-whatsapp" aria-hidden="true" />
                Share to WhatsApp
              </a>
            </div>
            <figure class="qr">
              <img [src]="qrSrc()" width="180" height="180" alt="QR code for the touchline" />
              <figcaption>For the touchline. One scan, one person.</figcaption>
            </figure>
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

    .link input {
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
      border-radius: 12px;
      background: #128c7e;
      color: #fff;
      font-weight: 700;
      text-decoration: none;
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

  constructor() {
    addIcons({ closeOutline, copyOutline, logoWhatsapp });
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

  whatsappHref(): string {
    const url = this.link()?.url ?? '';
    const verb =
      this.role() === 'scorer' ? 'score' : this.role() === 'player' ? 'play in' : 'follow';
    const text = `You're invited to ${verb} ${this.competitionName()} on Fair Measure. Open this link to join — no account needed: ${url}`;
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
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
