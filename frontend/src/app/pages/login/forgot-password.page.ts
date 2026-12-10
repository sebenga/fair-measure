import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonContent, IonSpinner } from '@ionic/angular/standalone';

import { AuthService } from '../../core/auth.service';
import { extractErrorMessage } from '../../core/error-message';
import { AuthShellComponent } from './auth-shell.component';

@Component({
  selector: 'fm-forgot-password',
  standalone: true,
  imports: [ReactiveFormsModule, IonContent, IonSpinner, AuthShellComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ion-page' },
  styleUrl: './login.page.scss',
  template: `
    <ion-content [fullscreen]="true">
      <fm-auth-shell
        eyebrow="Account help"
        title="Reset your password."
        subtitle="We will email a link if that address has a Fair Measure account."
      >
        <h2>Forgot password</h2>
        <p class="lede">Enter the email you signed up with.</p>

        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }
        @if (sent()) {
          <p class="hint" role="status">
            If an account exists for that email, a reset link is on its way. Check your inbox and
            spam folder, then open the link to choose a new password.
          </p>
          <p class="switch">
            <a routerLink="/login">Back to sign in</a>
          </p>
        } @else {
          <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
            <label class="field">
              Email
              <input
                type="email"
                inputmode="email"
                autocomplete="email"
                formControlName="email"
                placeholder="alex@example.com"
              />
            </label>

            <button type="submit" class="primary" [disabled]="loading()">
              @if (loading()) {
                <ion-spinner name="crescent" />
              } @else {
                Email reset link
              }
            </button>
          </form>

          <p class="switch">
            Remembered it?
            <a routerLink="/login">Sign in</a>
          </p>
        }
      </fm-auth-shell>
    </ion-content>
  `,
})
export class ForgotPasswordPage {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly sent = signal(false);

  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
  });

  submit(): void {
    if (this.loading()) return;
    if (this.form.invalid) {
      this.error.set('Enter the email for your account.');
      return;
    }

    this.loading.set(true);
    this.error.set(null);
    const email = this.form.controls.email.value.trim();
    this.auth.requestPasswordReset(email).subscribe({
      next: () => {
        this.loading.set(false);
        this.sent.set(true);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.error.set(extractErrorMessage(err, 'Could not send a reset email. Try again.'));
      },
    });
  }
}
