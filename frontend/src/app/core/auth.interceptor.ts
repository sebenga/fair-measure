import {
  HttpErrorResponse,
  HttpEvent,
  HttpHandlerFn,
  HttpRequest,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { BehaviorSubject, Observable, throwError } from 'rxjs';
import { catchError, filter, switchMap, take } from 'rxjs/operators';

import { isApiUrl } from './api-url';
import { AuthService } from './auth.service';

// Shared across concurrent requests so a burst of 401s triggers one refresh
// rather than one per request.
let refreshing = false;
// null while a refresh is in flight, false when it failed, otherwise the new access token.
const refreshed = new BehaviorSubject<string | null | false>(null);

const PUBLIC_PATHS = ['/auth/login', '/auth/register', '/auth/google', '/auth/refresh'];

export function authInterceptor(
  request: HttpRequest<unknown>,
  next: HttpHandlerFn,
): Observable<HttpEvent<unknown>> {
  const auth = inject(AuthService);

  const isOurApi = isApiUrl(request.url);
  const isPublic = PUBLIC_PATHS.some((path) => request.url.includes(path));

  // A child session authenticates on its own; never mix in or refresh the parent's.
  if (isOurApi && request.headers.has('X-Child-Token')) return next(request);
  if (isOurApi && request.url.includes('/witness/')) return next(request);

  const token = auth.getAccessToken();
  const authorised =
    isOurApi && !isPublic && token ? withToken(request, token) : request;

  return next(authorised).pipe(
    catchError((error: unknown) => {
      const shouldRefresh =
        error instanceof HttpErrorResponse &&
        error.status === 401 &&
        isOurApi &&
        !isPublic &&
        auth.getRefreshToken() !== null;

      if (!shouldRefresh) {
        const deadSession =
          error instanceof HttpErrorResponse &&
          error.status === 401 &&
          isOurApi &&
          !isPublic &&
          !!token;
        if (deadSession) {
          // Access token rejected and no refresh token to try: drop the session.
          auth.logout(false);
          return retryAnonymously(request, next);
        }
        return throwError(() => error);
      }
      return retryWithFreshToken(request, next, auth);
    }),
  );
}

function withToken(request: HttpRequest<unknown>, token: string): HttpRequest<unknown> {
  return request.clone({ setHeaders: { Authorization: `Bearer ${token}` } });
}

function retryWithFreshToken(
  request: HttpRequest<unknown>,
  next: HttpHandlerFn,
  auth: AuthService,
): Observable<HttpEvent<unknown>> {
  if (refreshing) {
    // Wait for the in-flight refresh instead of starting another one.
    return refreshed.pipe(
      filter((token): token is string | false => token !== null),
      take(1),
      switchMap((token) =>
        token
          ? next(withToken(request, token))
          : retryAnonymously(request, next),
      ),
    );
  }

  refreshing = true;
  refreshed.next(null);

  return auth.refresh().pipe(
    switchMap((response) => {
      refreshing = false;
      refreshed.next(response.access);
      return next(withToken(request, response.access));
    }),
    catchError(() => {
      refreshing = false;
      refreshed.next(false);
      // The refresh token is expired or revoked; there is nothing left to try.
      // Always surface 401 (never a refresh 500) so Discover can recover cleanly.
      auth.logout(false);
      return retryAnonymously(request, next);
    }),
  );
}

/**
 * A dead session must not break public pages. Reads (Discover, landing, league
 * pages) are retried without a token; anything else surfaces a clean 401.
 */
function retryAnonymously(
  request: HttpRequest<unknown>,
  next: HttpHandlerFn,
): Observable<HttpEvent<unknown>> {
  if (request.method === 'GET' || request.method === 'HEAD') {
    return next(request);
  }
  return throwError(
    () =>
      new HttpErrorResponse({
        status: 401,
        statusText: 'Unauthorized',
        url: request.url,
        error: { error: { code: 'token_not_valid', message: 'Please sign in again.' } },
      }),
  );
}
