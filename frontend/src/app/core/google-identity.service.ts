import { Injectable } from '@angular/core';

import { environment } from '../../environments/environment';

interface GoogleCodeClient {
  requestCode(): void;
}

interface GoogleCodeResponse {
  code?: string;
  error?: string;
  error_description?: string;
}

interface GoogleAccounts {
  accounts: {
    oauth2: {
      initCodeClient(config: {
        client_id: string;
        scope: string;
        ux_mode: 'popup';
        callback: (response: GoogleCodeResponse) => void;
        error_callback?: (error: { type?: string; message?: string }) => void;
      }): GoogleCodeClient;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleAccounts;
  }
}

/**
 * Loads Google Identity Services and opens the account chooser popup.
 * Returns an authorization code for POST /auth/google (backend exchanges it).
 */
@Injectable({ providedIn: 'root' })
export class GoogleIdentityService {
  private scriptPromise: Promise<void> | null = null;

  isConfigured(): boolean {
    return Boolean(environment.googleClientId?.trim());
  }

  async requestAuthorizationCode(): Promise<string> {
    if (!this.isConfigured()) {
      throw new Error('Google sign-in is not configured on this build. Use email and password.');
    }

    await this.loadScript();
    const google = window.google;
    if (!google?.accounts?.oauth2) {
      throw new Error('Google sign-in failed to load. Try email and password.');
    }

    return new Promise<string>((resolve, reject) => {
      const client = google.accounts.oauth2.initCodeClient({
        client_id: environment.googleClientId.trim(),
        scope: 'openid email profile',
        ux_mode: 'popup',
        callback: (response) => {
          if (response.code) {
            resolve(response.code);
            return;
          }
          const detail = response.error_description || response.error;
          reject(
            new Error(
              detail === 'access_denied' || response.error === 'access_denied'
                ? 'Google sign-in was cancelled.'
                : detail || 'Google sign-in could not complete.',
            ),
          );
        },
        error_callback: (error) => {
          if (error?.type === 'popup_closed') {
            reject(new Error('Google sign-in was cancelled.'));
            return;
          }
          reject(new Error(error?.message || 'Google sign-in could not start.'));
        },
      });
      client.requestCode();
    });
  }

  private loadScript(): Promise<void> {
    if (this.scriptPromise) {
      return this.scriptPromise;
    }

    this.scriptPromise = new Promise<void>((resolve, reject) => {
      if (window.google?.accounts?.oauth2) {
        resolve();
        return;
      }

      const existing = document.querySelector<HTMLScriptElement>('script[data-fm-gsi]');
      if (existing) {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener(
          'error',
          () => {
            this.scriptPromise = null;
            reject(new Error('Google sign-in failed to load.'));
          },
          { once: true },
        );
        return;
      }

      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.dataset['fmGsi'] = '1';
      script.onload = () => resolve();
      script.onerror = () => {
        this.scriptPromise = null;
        reject(new Error('Google sign-in failed to load.'));
      };
      document.head.appendChild(script);
    });

    return this.scriptPromise;
  }
}
