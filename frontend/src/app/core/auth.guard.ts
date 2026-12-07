import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

import { AuthService } from './auth.service';
import { safeReturnUrl } from './return-url';

export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (auth.isAuthenticated()) {
    return true;
  }
  // Remember where they were headed so login can send them back.
  return router.createUrlTree(['/login'], { queryParams: { next: state.url } });
};

export const guestGuard: CanActivateFn = (route) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!auth.isAuthenticated()) return true;
  const next = safeReturnUrl(route.queryParamMap.get('next'));
  return next ? router.parseUrl(next) : router.createUrlTree(['/tabs/competitions']);
};

/** Navigation state that opens the landing page for a signed-in user too. */
export const LANDING_STATE = { landing: true } as const;

export const landingGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!auth.isAuthenticated()) {
    return true;
  }
  // Opening the app goes to leagues. An explicit ask for landing uses Home inside tabs
  // so the bottom bar stays visible and highlighted.
  const asked = router.getCurrentNavigation()?.extras.state?.['landing'] === true;
  return router.createUrlTree([asked ? '/tabs/home' : '/tabs/competitions']);
};
