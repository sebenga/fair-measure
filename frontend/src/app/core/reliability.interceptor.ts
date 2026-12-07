import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { ToastController } from '@ionic/angular/standalone';
import { TimeoutError, timeout, retry, timer, catchError, throwError } from 'rxjs';

import { isApiUrl } from './api-url';
import { ClientErrorsService } from './client-errors.service';
import { describeApiError, isServerRestarting, type ErrorFix } from './error-message';

const TIMEOUT_MS = 15_000;
// A sleeping free Render instance can take close to a minute to answer the first write.
const WRITE_TIMEOUT_MS = 60_000;
const AUTH_TIMEOUT_MS = 45_000;
const QUIET = [
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/auth/google',
  '/healthz',
  '/realtime/events',
  '/invites/open',
];
const AUTH = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/google'];
// Ordinary failures get two quick retries. While the host restarts the server (about
// half a minute, answering with its own HTML page) reads keep trying for that long.
const QUICK_RETRIES = 2;
const RESTART_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 15_000];

export const reliabilityInterceptor: HttpInterceptorFn = (request, next) => {
  const toasts = inject(ToastController);
  const router = inject(Router);
  const reports = inject(ClientErrorsService);
  const isApi = isApiUrl(request.url);
  const quiet = QUIET.some((path) => request.url.includes(path));
  const authCall = AUTH.some((path) => request.url.includes(path));
  const isRead = request.method === 'GET' || request.method === 'HEAD';
  const retried = isRead && isApi && !quiet ? RESTART_DELAYS_MS.length : 0;
  const limit = authCall ? AUTH_TIMEOUT_MS : isRead ? TIMEOUT_MS : WRITE_TIMEOUT_MS;

  return next(request).pipe(
    timeout({ first: limit }),
    retry({
      count: retried,
      delay: (error, retryCount) => {
        // 4xx answers (expired sign-in, not found, validation) will not change on a second try.
        if (error instanceof HttpErrorResponse && error.status >= 400 && error.status < 500) {
          return throwError(() => error);
        }
        if (isServerRestarting(error)) {
          return timer(RESTART_DELAYS_MS[retryCount - 1]);
        }
        if (retryCount > QUICK_RETRIES) {
          return throwError(() => error);
        }
        return timer(400 * 2 ** (retryCount - 1));
      },
    }),
    catchError((error: unknown) => {
      // Auth refresh/login 401/429 and other quiet paths are expected; do not log them as
      // client errors (that looked like the enquiry itself had failed).
      const status = error instanceof HttpErrorResponse ? error.status : undefined;
      const expectedAuth =
        quiet &&
        error instanceof HttpErrorResponse &&
        (status === 401 || status === 429);
      if (isApi && !expectedAuth) reports.request(request.method, request.url, error);
      // Pages show their own "not found" state for a missing record, so a read 404 needs no toast.
      const missing = error instanceof HttpErrorResponse && error.status === 404 && isRead;
      const shown =
        (error instanceof HttpErrorResponse && error.status !== 401 && !missing) ||
        error instanceof TimeoutError;
      if (isApi && !quiet && shown) {
        void showToast(toasts, router, describeApiError(error, 'Something went wrong.', request.url));
      }
      return throwError(() => error);
    }),
  );
};

async function showToast(
  toasts: ToastController,
  router: Router,
  described: { message: string; fix: ErrorFix | null },
): Promise<void> {
  const fix = described.fix?.url ? described.fix : null;
  try {
    const toast = await toasts.create({
      message: described.message,
      duration: fix ? 6500 : 2800,
      color: 'danger',
      buttons: fix
        ? [
            {
              text: fix.label,
              handler: () => {
                void router.navigateByUrl(fix.url);
              },
            },
          ]
        : undefined,
    });
    await toast.present();
  } catch {
    // Ionic is not ready during the first boot request.
  }
}
