import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonSpinner } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowForwardOutline, logoGoogle } from 'ionicons/icons';

import { AuthService } from '../../core/auth.service';
import { extractErrorMessage } from '../../core/error-message';
import { safeReturnUrl } from '../../core/return-url';
import { GoogleIdentityService } from '../../core/google-identity.service';
import { AuthShellComponent } from '../login/auth-shell.component';

@Component({
  selector: 'fm-register',
  standalone: true,
  imports: [ReactiveFormsModule, IonContent, IonIcon, IonSpinner, AuthShellComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ion-page' },
  styleUrl: '../login/login.page.scss',
  template: `
    <ion-content [fullscreen]="true">
      <fm-auth-shell
        eyebrow="Join free"
        title="Start a competition in three minutes."
        subtitle="Free for community leagues. No card, no trial, no team limit."
        [photos]="photos"
      >
        <h2>Sign up free</h2>
        <p class="lede">A minute to start. Use it for a club, a feed, or a workplace league.</p>

        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }

        <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <label class="field">
            Name
            <input
              type="text"
              autocomplete="name"
              formControlName="displayName"
              placeholder="How should we call you?"
            />
          </label>
          <label class="field">
            Email
            <input
              type="email"
              inputmode="email"
              autocomplete="email"
              formControlName="email"
              placeholder="you@example.com"
            />
          </label>
          <label class="field">
            Password
            <input
              type="password"
              autocomplete="new-password"
              formControlName="password"
              placeholder="At least 8 characters"
            />
          </label>

          <p class="hint">Avoid anything too common or too close to your email.</p>

          <button type="submit" class="primary" [disabled]="loading()">
            @if (loading()) {
              <ion-spinner name="crescent" />
            } @else {
              Sign up free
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
          Already have an account?
          <button type="button" class="link" (click)="goLogin()">Sign in</button>
        </p>
      </fm-auth-shell>
    </ion-content>
  `,
})
export class RegisterPage {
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
  readonly googleEnabled = this.googleIdentity.isConfigured();
  readonly photos = [
    'assets/landing/hero.jpg',
    'assets/landing/gov-cleanup.jpg',
    'assets/landing/corp-kpi.jpg',
    'assets/landing/family-poster.jpg',
  ];

  constructor() {
    addIcons({ arrowForwardOutline, logoGoogle });
  }

  readonly form = this.fb.nonNullable.group({
    displayName: ['', [Validators.required, Validators.maxLength(120)]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(8)]],
  });

  goLogin(): void {
    const next = safeReturnUrl(this.route.snapshot.queryParamMap.get('next'));
    void this.router.navigate(['/login'], {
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
            void this.router.navigateByUrl(this.returnUrl(), { replaceUrl: true });
          },
          error: (err: unknown) => {
            this.loading.set(false);
            this.error.set(
              extractErrorMessage(err, 'Google sign-up failed. Try creating an account with email.'),
            );
          },
        });
      })
      .catch((err: unknown) => {
        this.loading.set(false);
        this.error.set(
          err instanceof Error
            ? err.message
            : 'Google sign-up could not start. Try email and password.',
        );
      });
  }

  submit(): void {
    if (this.form.invalid || this.loading()) {
      if (this.form.invalid) {
        this.error.set('Name, email and a password of at least 8 characters are required.');
      }
      return;
    }

    this.loading.set(true);
    this.error.set(null);

    const { email, password, displayName } = this.form.getRawValue();
    this.auth.register(email.trim(), password, displayName.trim()).subscribe({
      next: () => {
        this.loading.set(false);
        void this.router.navigateByUrl(this.returnUrl(), { replaceUrl: true });
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.error.set(extractErrorMessage(err, 'We could not create that account.'));
      },
    });
  }
}
