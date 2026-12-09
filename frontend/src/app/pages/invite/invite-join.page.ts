import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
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
  imports: [
    ReactiveFormsModule,
    RouterLink,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonButton,
    IonSpinner,
  ],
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
                  ? 'It can no longer be used. The organiser can send a fresh link.'
                  : 'This email invite was already accepted. Ask the organiser for a new one if you still need to join.'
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
        } @else if (joined() || row.status === 'joined') {
          <section class="card">
            <h1>You're in</h1>
            <p>
              {{ preview()?.competition_name }} has you down as
              {{ ROLE_WORD[row.role] }}.
            </p>
            <ion-button expand="block" (click)="openLeague()">Open the league</ion-button>
          </section>
        } @else if (!signedIn()) {
          <section class="card">
            <h1>Join {{ row.competition_name }}</h1>
            <p>
              @if (row.invited_by_name) {
                {{ row.invited_by_name }} invited you as {{ ROLE_WORD[row.role] }}.
              } @else {
                You're invited as {{ ROLE_WORD[row.role] }}.
              }
              Create a Fair Measure profile (or sign in), then come back to this link.
            </p>
            <ion-button expand="block" [routerLink]="['/register']" [queryParams]="authQuery()">
              Create a profile
            </ion-button>
            <ion-button expand="block" fill="outline" [routerLink]="['/login']" [queryParams]="authQuery()">
              Sign in
            </ion-button>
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
              Join with your Fair Measure profile
              @if (auth.user(); as person) {
                ({{ person.display_name || person.email }}).
              } @else {
                .
              }
            </p>
            @if (error()) {
              <p class="err" role="alert">{{ error() }}</p>
            }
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

    h1 {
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

    .err {
      color: var(--ion-color-danger);
    }

    .ok {
      color: var(--ion-color-success);
    }
  `,
})
export class InviteJoinPage implements OnInit {
  readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);

  readonly ROLE_WORD = ROLE_WORD;
  readonly loading = signal(true);
  readonly invalid = signal(false);
  readonly busy = signal(false);
  readonly joined = signal(false);
  readonly asked = signal(false);
  readonly error = signal<string | null>(null);
  readonly preview = signal<InvitePreview | null>(null);
  readonly signedIn = computed(() => this.auth.isAuthenticated());

  readonly askName = this.fb.nonNullable.control('');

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
        this.loading.set(false);
      },
      error: () => {
        this.invalid.set(true);
        this.loading.set(false);
      },
    });
  }

  authQuery(): { next: string } {
    return { next: `/invite/${this.token}` };
  }

  join(): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    this.api.joinInvite(this.token).subscribe({
      next: (result) => {
        this.auth.acceptSession(result);
        this.busy.set(false);
        this.joined.set(true);
        this.preview.update((row) =>
          row
            ? {
                ...row,
                status: 'joined',
                competition_name: result.competition_name,
                role: result.role,
                guest: false,
              }
            : row,
        );
      },
      error: (err: unknown) => {
        this.busy.set(false);
        const code = (err as { error?: { error?: { code?: string } } })?.error?.error?.code;
        if (code === 'profile_required') {
          void this.router.navigate(['/register'], { queryParams: this.authQuery() });
          return;
        }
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

  openLeague(): void {
    const id = this.preview()?.competition_id;
    if (!id) return;
    void this.router.navigate(['/tabs/competitions', id]);
  }
}
