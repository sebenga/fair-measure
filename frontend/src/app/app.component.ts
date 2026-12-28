import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { IonApp, IonRouterOutlet } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { filter } from 'rxjs';

import { BackNavigationService } from './core/back-navigation.service';
import { MarketingNavComponent } from './pages/landing/marketing-nav.component';
import {
  schoolOutline,
  rocketOutline,
  layersOutline,
  briefcaseOutline,
  pawOutline,
  trendingUpOutline,
  notificationsOffOutline,
  listOutline,
  mailOutline,
  cloudUploadOutline,
  cloudDoneOutline,
  qrCodeOutline,
  starOutline,
  notifications,
  notificationsOutline,
  downloadOutline,
  radioOutline,
  timeOutline,
  addOutline,
  alertCircle,
  alertCircleOutline,
  americanFootballOutline,
  baseballOutline,
  basketballOutline,
  bookOutline,
  bulbOutline,
  calendarOutline,
  chatbubbleOutline,
  chatbubblesOutline,
  chevronForwardOutline,
  chevronUpOutline,
  close,
  closeCircleOutline,
  closeOutline,
  constructOutline,
  createOutline,
  diceOutline,
  discOutline,
  ellipse,
  ellipseOutline,
  eyeOffOutline,
  eyeOutline,
  extensionPuzzleOutline,
  ellipsisHorizontal,
  fitnessOutline,
  flagOutline,
  flashOutline,
  footballOutline,
  gitMergeOutline,
  gitNetworkOutline,
  globeOutline,
  golfOutline,
  gridOutline,
  heart,
  heartOutline,
  homeOutline,
  helpCircleOutline,
  leafOutline,
  imageOutline,
  locateOutline,
  lockClosedOutline,
  checkmarkOutline,
  optionsOutline,
  peopleCircleOutline,
  peopleOutline,
  personCircleOutline,
  pinOutline,
  playCircleOutline,
  podiumOutline,
  searchOutline,
  sendOutline,
  sparklesOutline,
  statsChartOutline,
  stopwatchOutline,
  swapVerticalOutline,
  tennisballOutline,
  trashOutline,
  trophyOutline,
  videocam,
  waterOutline,
  businessOutline,
  clipboardOutline,
  personOutline,
  ribbonOutline,
  shieldCheckmarkOutline,
  documentTextOutline,
  printOutline,
  shirtOutline,
  lockOpenOutline,
  refreshOutline,
  removeCircleOutline,
  addCircleOutline,
  checkmarkCircleOutline,
  megaphoneOutline,
  arrowUndoOutline,
  cardOutline,
  videocamOutline,
  textOutline,
  banOutline,
  newspaperOutline,
  menuOutline,
} from 'ionicons/icons';

import { AuthService } from './core/auth.service';
import { BottomNavComponent } from './shared/bottom-nav.component';
import { PushService } from './core/push.service';
import { RealtimeService } from './core/realtime.service';

@Component({
  selector: 'fm-root',
  standalone: true,
  imports: [IonApp, IonRouterOutlet, MarketingNavComponent, BottomNavComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-app>
      <div id="fm-runtime-error" hidden>
        <span>Something went wrong on this screen.</span>
        <span id="fm-runtime-error-detail"></span>
        <button type="button" (click)="reload()">Reload</button>
      </div>
      <div class="app-chrome">
        @if (!childDevice()) {
          <div class="app-nav">
            <fm-marketing-nav [homeMode]="homeMode()" [showDemoCta]="showDemoCta()" />
          </div>
        }
        <div class="app-main">
          <ion-router-outlet />
        </div>
        @if (auth.isAuthenticated() && !childDevice()) {
          <fm-bottom-nav [global]="true" />
        }
      </div>
    </ion-app>
  `,
  styles: [
    `
      .app-chrome {
        display: flex;
        flex-direction: column;
        position: absolute;
        inset: 0;
        min-height: 0;
      }
      .app-nav {
        flex: 0 0 auto;
        position: relative;
        z-index: 200;
        padding: 10px 12px 8px;
        background: var(--ion-background-color, #f6f7f8);
      }
      @media (min-width: 880px) {
        .app-nav {
          padding: 12px 28px 8px;
        }
      }
      @media (min-width: 1280px) {
        .app-nav {
          padding: 14px 36px 8px;
        }
      }
      .app-main {
        position: relative;
        flex: 1 1 auto;
        min-height: 0;
        overflow: hidden;
      }
      .app-main > ion-router-outlet {
        position: absolute;
        inset: 0;
        overflow: hidden;
      }
      #fm-runtime-error {
        position: sticky;
        top: 0;
        z-index: 1000;
        display: flex;
        gap: 12px;
        align-items: center;
        justify-content: center;
        padding: 10px 16px;
        background: #b45309;
        color: #fff;
        font-size: 0.9rem;
      }
      #fm-runtime-error[hidden] {
        display: none;
      }
      #fm-runtime-error button {
        border: 0;
        border-radius: 8px;
        padding: 6px 10px;
        background: #fff;
        color: #9a3412;
        font: inherit;
        font-weight: 600;
      }
    `,
  ],
})
export class AppComponent {
  readonly auth = inject(AuthService);
  private readonly realtime = inject(RealtimeService);
  private readonly push = inject(PushService);
  private readonly router = inject(Router);
  /** Eagerly track prior routes so back returns to the exact previous screen. */
  private readonly backNav = inject(BackNavigationService);
  private readonly currentUrl = signal(this.router.url);

  readonly childDevice = computed(() =>
    /^(\/family\/[^/]+\/child|\/witness(\/|$))/.test(this.currentUrl().split('?')[0]),
  );

  readonly homeMode = computed(() => {
    const path = this.currentUrl().split('?')[0].split('#')[0];
    return path === '/' || path === '/tabs/home' || path === '/tabs/home/';
  });

  readonly showDemoCta = computed(() => {
    const path = this.currentUrl().split('?')[0].split('#')[0];
    return !['/login', '/register', '/forgot-password', '/reset-password'].includes(path);
  });

  constructor() {
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe((event) => this.currentUrl.set(event.urlAfterRedirects));

    addIcons({
      schoolOutline,
      rocketOutline,
      layersOutline,
      briefcaseOutline,
      pawOutline,
      trendingUpOutline,
      notificationsOffOutline,
      listOutline,
      mailOutline,
      cloudUploadOutline,
      cloudDoneOutline,
      qrCodeOutline,
      starOutline,
      notifications,
      notificationsOutline,
      downloadOutline,
      radioOutline,
      timeOutline,
      businessOutline,
      clipboardOutline,
      personOutline,
      ribbonOutline,
      shieldCheckmarkOutline,
      addOutline,
      alertCircle,
      alertCircleOutline,
      americanFootballOutline,
      baseballOutline,
      basketballOutline,
      bookOutline,
      bulbOutline,
      calendarOutline,
      chatbubbleOutline,
      chatbubblesOutline,
      chevronForwardOutline,
      chevronUpOutline,
      close,
      closeCircleOutline,
      closeOutline,
      constructOutline,
      createOutline,
      diceOutline,
      discOutline,
      ellipse,
      ellipseOutline,
      eyeOffOutline,
      eyeOutline,
      extensionPuzzleOutline,
      ellipsisHorizontal,
      fitnessOutline,
      flagOutline,
      flashOutline,
      footballOutline,
      gitMergeOutline,
  gitNetworkOutline,
      globeOutline,
      golfOutline,
      gridOutline,
      heart,
      heartOutline,
      homeOutline,
      helpCircleOutline,
      leafOutline,
      imageOutline,
      locateOutline,
      lockClosedOutline,
      checkmarkOutline,
      checkmarkCircleOutline,
      optionsOutline,
      peopleCircleOutline,
      peopleOutline,
      personCircleOutline,
      pinOutline,
      playCircleOutline,
      podiumOutline,
      searchOutline,
      sendOutline,
      sparklesOutline,
      statsChartOutline,
      stopwatchOutline,
      swapVerticalOutline,
      tennisballOutline,
      trashOutline,
      trophyOutline,
      documentTextOutline,
      printOutline,
      cardOutline,
      videocamOutline,
      shirtOutline,
      lockOpenOutline,
      refreshOutline,
      removeCircleOutline,
      addCircleOutline,
      megaphoneOutline,
      arrowUndoOutline,
      videocam,
      waterOutline,
      textOutline,
      banOutline,
      menuOutline,
    });

    // Hold one socket for the whole session, tied to being signed in.
    effect(() => {
      if (this.auth.isAuthenticated()) {
        this.realtime.connect();
        void this.push.syncOnStartup();
      } else {
        this.realtime.disconnect();
      }
    });
  }

  reload(): void {
    window.location.reload();
  }
}
