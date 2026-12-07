import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { IonButton, IonContent, IonHeader, IonSpinner, IonTitle, IonToolbar } from '@ionic/angular/standalone';

import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { extractErrorMessage } from '../../core/error-message';
import type { InvitePreview, InviteRole } from '../../core/models';

const ROLE_WORD: Record<InviteRole, string> = {
  scorer: 'a scorer',
  player: 'a player',
  viewer: 'a viewer',
};

@Component({
  selector: 'fm-invite-join',
  standalone: true,
  imports: [ReactiveFormsModule, IonHeader, IonToolbar, IonTitle, IonContent, IonButton, IonSpinner],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ion-page' },
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>{{ preview()?.competition_name || 'Invite' }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="join">
      @if (loading()) {
        <div class="wait"><ion-spinner name="crescent" /></div>
      } @else if (invalid()) {
        <section class="card">
          <h1>This invite link is not valid</h1>
          <p>Check the message you were sent, or ask the organiser to send a new one.</p>
        </section>
      } @else if (preview(); as row) {
        @if (row.status === 'expired' || row.status === 'used') {
          <section class="card">
            <h1>
              {{
                row.status === 'expired'
                  ? 'This invite has expired'
                  : 'This invite has already been used'
              }}
            </h1>
            <p>
              {{
                row.status === 'expired'
                  ? 'It can no longer be used. The organiser can send a fresh link in a few seconds.'
                  : 'Each link works once. Ask the organiser for a new one if you still need to join.'
              }}
            </p>
            @if (asked()) {
              <p class="ok" role="status">The organiser has been asked for a new link.</p>
            } @else {
              <label>
                Your name
                <input type="text" [formControl]="askName" autocomplete="name" maxlength="120" />
              </label>
              <ion-button expand="block" (click)="requestNew()" [disabled]="busy()">
                Request a new link
              </ion-button>
            }
          </section>
        } @else if (joined()) {
          <section class="card">
            <h1>You're in</h1>
            <p>
              {{ preview()?.competition_name }} has you down as
              {{ ROLE_WORD[row.role] }}.
            </p>
            <ion-button expand="block" (click)="openLeague()">Open the league</ion-button>
            @if (guest()) {
              <form class="claim" [formGroup]="claim" (ngSubmit)="saveLogin()">
                <h2>Create an account</h2>
                <p>Optional. Add an email so you can sign in next time.</p>
                @if (claimError()) {
                  <p class="err" role="alert">{{ claimError() }}</p>
                }
                <label>
                  Email
                  <input type="email" formControlName="email" autocomplete="email" />
                </label>
                <label>
                  Password
                  <input type="password" formControlName="password" autocomplete="new-password" />
                </label>
                <ion-button expand="block" type="submit" [disabled]="busy()">
                  {{ claimed() ? 'Account saved' : 'Save this login' }}
                </ion-button>
              </form>
            }
          </section>
        } @else {
          <section class="card">
            <h1>Join {{ row.competition_name }}</h1>
            <p>
              @if (row.invited_by_name) {
                {{ row.invited_by_name }} invited you as {{ ROLE_WORD[row.role] }}.
              } @else {
                You're invited as {{ ROLE_WORD[row.role] }}.
              }
              Enter your name. You do not need an account.
            </p>
            @if (error()) {
              <p class="err" role="alert">{{ error() }}</p>
            }
            <label>
              Your name
              <input type="text" [formControl]="name" autocomplete="name" maxlength="120" />
            </label>
            <ion-button expand="block" (click)="join()" [disabled]="busy()">
              @if (busy()) {
                <ion-spinner name="crescent" />
              } @else {
                Join
              }
            </ion-button>
          </section>
        }
      }
    </ion-content>
  `,
  styles: `
    .join {
      --padding-start: 16px;
      --padding-end: 16px;
      --padding-top: 16px;
      --padding-bottom: 32px;
    }

    .wait {
      display: grid;
      place-items: center;
      padding: 64px 0;
    }

    .card {
      display: grid;
      gap: 12px;
      max-width: 420px;
      margin: 0 auto;
    }

    h1,
    h2 {
      margin: 0;
    }

    p {
      margin: 0;
      line-height: 1.45;
      color: var(--ion-color-medium);
    }

    label {
      display: grid;
      gap: 6px;
      font-weight: 700;
    }

    input {
      min-height: 44px;
      padding: 8px 12px;
      border: 1px solid var(--fm-line, var(--ion-color-step-200, #d7dde5));
      border-radius: 12px;
      background: var(--ion-background-color, #fff);
      color: inherit;
      font: inherit;
      font-weight: 500;
    }

    .claim {
      display: grid;
      gap: 12px;
      margin-top: 8px;
      padding-top: 8px;
    }

    .err {
      color: var(--ion-color-danger);
    }

    .ok {
      color: var(--ion-color-success);
    }
  `,
})
export class InviteJoinPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);

  readonly ROLE_WORD = ROLE_WORD;
  readonly loading = signal(true);
  readonly invalid = signal(false);
  readonly busy = signal(false);
  readonly joined = signal(false);
  readonly guest = signal(false);
  readonly claimed = signal(false);
  readonly asked = signal(false);
  readonly error = signal<string | null>(null);
  readonly claimError = signal<string | null>(null);
  readonly preview = signal<InvitePreview | null>(null);

  readonly name = this.fb.nonNullable.control('', [Validators.required, Validators.maxLength(120)]);
  readonly askName = this.fb.nonNullable.control('');
  readonly claim = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(8)]],
  });

  private token = '';

  ngOnInit(): void {
    this.token = this.route.snapshot.paramMap.get('token') ?? '';
    if (!this.token) {
      this.loading.set(false);
      this.invalid.set(true);
      return;
    }
    this.api.previewInvite(this.token).subscribe({
      next: (row) => {
        this.preview.set(row);
        this.joined.set(row.status === 'joined');
        this.guest.set(row.guest);
        this.loading.set(false);
      },
      error: () => {
        this.invalid.set(true);
        this.loading.set(false);
      },
    });
  }

  join(): void {
    const name = this.name.value.trim();
    if (!name || this.busy()) {
      this.error.set('Enter the name people should see.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.api.joinInvite(this.token, name).subscribe({
      next: (result) => {
        this.auth.acceptSession(result);
        this.busy.set(false);
        this.joined.set(true);
        this.guest.set(result.guest);
        this.preview.update((row) =>
          row
            ? { ...row, status: 'joined', competition_name: result.competition_name, role: result.role }
            : row,
        );
      },
      error: (err: unknown) => {
        this.busy.set(false);
        const code = (err as { error?: { error?: { code?: string } } })?.error?.error?.code;
        if (code === 'invite_expired' || code === 'invite_used') {
          this.preview.update((row) =>
            row ? { ...row, status: code === 'invite_expired' ? 'expired' : 'used' } : row,
          );
          return;
        }
        this.error.set(extractErrorMessage(err, 'Could not join with that link.'));
      },
    });
  }

  requestNew(): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.api.requestInvite(this.token, this.askName.value.trim()).subscribe({
      next: () => {
        this.busy.set(false);
        this.asked.set(true);
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.error.set(extractErrorMessage(err, 'Could not ask for a new link.'));
      },
    });
  }

  saveLogin(): void {
    if (this.claimed() || this.busy()) return;
    if (this.claim.invalid) {
      this.claimError.set('Use an email and a password of at least 8 characters.');
      return;
    }
    this.busy.set(true);
    this.claimError.set(null);
    const { email, password } = this.claim.getRawValue();
    this.auth.claimAccount(email.trim(), password).subscribe({
      next: () => {
        this.busy.set(false);
        this.claimed.set(true);
        this.guest.set(false);
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.claimError.set(extractErrorMessage(err, 'Could not save that login.'));
      },
    });
  }

  openLeague(): void {
    const id = this.preview()?.competition_id;
    if (!id) return;
    void this.router.navigate(['/tabs/competitions', id]);
  }
}
