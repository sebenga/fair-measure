import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonSpinner } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowForwardOutline, eyeOffOutline, eyeOutline, logoGoogle } from 'ionicons/icons';

import { AuthService } from '../../core/auth.service';
import { extractErrorMessage } from '../../core/error-message';
import { safeReturnUrl } from '../../core/return-url';
import { GoogleIdentityService } from '../../core/google-identity.service';
import { AuthShellComponent } from './auth-shell.component';

@Component({
  selector: 'fm-login',
  standalone: true,
  imports: [ReactiveFormsModule, IonContent, IonIcon, IonSpinner, AuthShellComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ion-page' },
  styleUrl: './login.page.scss',
  template: `
    <ion-content [fullscreen]="true">
      <fm-auth-shell
        eyebrow="Welcome back"
        title="Your match day is waiting."
        subtitle="Scores, tables, ratings and the conversation around them, right where you left them."
      >
        <h2>Sign in</h2>
        <p class="lede">Your leagues, feed and workspace are here.</p>

        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }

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

          <label class="field">
            Password
            <span class="password-row">
              <input
                [type]="showPassword() ? 'text' : 'password'"
                autocomplete="current-password"
                formControlName="password"
                placeholder="••••••••••••"
              />
              <button
                type="button"
                class="ghost"
                [attr.aria-pressed]="showPassword()"
                [attr.aria-label]="showPassword() ? 'Hide password' : 'Show password'"
                (click)="togglePassword()"
              >
                <ion-icon
                  [name]="showPassword() ? 'eye-off-outline' : 'eye-outline'"
                  aria-hidden="true"
                />
              </button>
            </span>
          </label>

          <button type="button" class="link forgot" (click)="forgotPassword()">
            Forgot password?
          </button>

          <button type="submit" class="primary" [disabled]="loading()">
            @if (loading()) {
              <ion-spinner name="crescent" />
            } @else {
              Sign in
              <ion-icon name="arrow-forward-outline" aria-hidden="true" />
            }
          </button>
        </form>

        <div class="divider"><span>or</span></div>

        <button type="button" class="google" (click)="continueWithGoogle()" [disabled]="loading()">
          <ion-icon name="logo-google" aria-hidden="true" />
          Continue with Google
        </button>
        <p class="legal-note">
          By continuing with Google you agree to our
          <a routerLink="/privacy">Privacy Policy</a>
          and
          <a routerLink="/legal">Terms</a>.
        </p>

        <p class="switch">
          New to Fair Measure?
          <button type="button" class="link" (click)="goRegister()">Create a free account</button>
        </p>
      </fm-auth-shell>
    </ion-content>
  `,
})
export class LoginPage {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly googleIdentity = inject(GoogleIdentityService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  private returnUrl(): string {
    return safeReturnUrl(this.route.snapshot.queryParamMap.get('next')) ?? '/tabs/competitions';
  }

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly showPassword = signal(false);
  readonly googleEnabled = this.googleIdentity.isConfigured();

  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required]],
  });

  constructor() {
    addIcons({ arrowForwardOutline, eyeOffOutline, eyeOutline, logoGoogle });
  }

  togglePassword(): void {
    this.showPassword.update((visible) => !visible);
  }

  forgotPassword(): void {
    this.error.set(
      'Password reset is not available yet. Try the email you registered with, or create a new account.',
    );
  }

  goRegister(): void {
    const next = safeReturnUrl(this.route.snapshot.queryParamMap.get('next'));
    void this.router.navigate(['/register'], {
      queryParams: next ? { next } : {},
      replaceUrl: true,
    });
  }

  continueWithGoogle(): void {
    if (this.loading()) return;
    if (!this.googleEnabled) {
      this.error.set('Google sign-in is not configured on this build. Use email and password.');
      return;
    }

    this.loading.set(true);
    this.error.set(null);

    void this.googleIdentity
      .requestAuthorizationCode()
      .then((code) => {
        this.auth.loginWithGoogleCode(code).subscribe({
          next: () => {
            this.loading.set(false);
            void this.router.navigateByUrl(this.returnUrl());
          },
          error: (err: unknown) => {
            this.loading.set(false);
            this.error.set(
              extractErrorMessage(err, 'Google sign-in failed. Try email and password.'),
            );
          },
        });
      })
      .catch((err: unknown) => {
        this.loading.set(false);
        this.error.set(
          err instanceof Error
            ? err.message
            : 'Google sign-in could not start. Try email and password.',
        );
      });
  }

  submit(): void {
    if (this.loading()) return;
    if (this.form.invalid) {
      this.error.set('Enter the email and password for your account.');
      return;
    }

    this.loading.set(true);
    this.error.set(null);

    const { email, password } = this.form.getRawValue();
    this.auth.login(email.trim(), password).subscribe({
      next: () => {
        this.loading.set(false);
        void this.router.navigateByUrl(this.returnUrl());
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.error.set(
          extractErrorMessage(
            err,
            'That email and password do not match. Please try again, or reset your password below.',
          ),
        );
      },
    });
  }
}
