import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonContent, IonSpinner } from '@ionic/angular/standalone';

import { AuthService } from '../../core/auth.service';
import { extractErrorMessage } from '../../core/error-message';
import { AuthShellComponent } from './auth-shell.component';

@Component({
  selector: 'fm-reset-password',
  standalone: true,
  imports: [ReactiveFormsModule, IonContent, IonSpinner, AuthShellComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ion-page' },
  styleUrl: './login.page.scss',
  template: `
    <ion-content [fullscreen]="true">
      <fm-auth-shell
        eyebrow="Account help"
        title="Choose a new password."
        subtitle="Use at least eight characters. Avoid anything too common."
      >
        <h2>New password</h2>

        @if (!uid || !token) {
          <p class="error" role="alert">
            This reset link is missing details. Request a fresh link from the sign-in page.
          </p>
          <p class="switch">
            <a routerLink="/forgot-password">Request a new link</a>
          </p>
        } @else if (done()) {
          <p class="hint" role="status">Your password is updated. You can sign in now.</p>
          <button type="button" class="primary" (click)="goLogin()">Sign in</button>
        } @else {
          @if (error()) {
            <p class="error" role="alert">{{ error() }}</p>
          }
          <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
            <label class="field">
              New password
              <input
                type="password"
                autocomplete="new-password"
                formControlName="password"
                placeholder="At least 8 characters"
              />
            </label>
            <label class="field">
              Confirm password
              <input
                type="password"
                autocomplete="new-password"
                formControlName="confirm"
                placeholder="Repeat the password"
              />
            </label>
            <button type="submit" class="primary" [disabled]="loading()">
              @if (loading()) {
                <ion-spinner name="crescent" />
              } @else {
                Save new password
              }
            </button>
          </form>
        }
      </fm-auth-shell>
    </ion-content>
  `,
})
export class ResetPasswordPage {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly uid = (this.route.snapshot.queryParamMap.get('uid') || '').trim();
  readonly token = (this.route.snapshot.queryParamMap.get('token') || '').trim();

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly done = signal(false);

  readonly form = this.fb.nonNullable.group({
    password: ['', [Validators.required, Validators.minLength(8)]],
    confirm: ['', [Validators.required]],
  });

  goLogin(): void {
    void this.router.navigateByUrl('/login', { replaceUrl: true });
  }

  submit(): void {
    if (this.loading() || !this.uid || !this.token) return;
    const { password, confirm } = this.form.getRawValue();
    if (this.form.invalid) {
      this.error.set('Enter a password of at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      this.error.set('Those passwords do not match.');
      return;
    }

    this.loading.set(true);
    this.error.set(null);
    this.auth.confirmPasswordReset(this.uid, this.token, password).subscribe({
      next: () => {
        this.loading.set(false);
        this.done.set(true);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.error.set(
          extractErrorMessage(
            err,
            'That reset link is invalid or has expired. Request a new one.',
          ),
        );
      },
    });
  }
}
