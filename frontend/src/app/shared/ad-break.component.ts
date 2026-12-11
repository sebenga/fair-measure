import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnDestroy,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription, interval } from 'rxjs';
import { take } from 'rxjs/operators';

import {
  HOUSE_COMPETITION_AD,
  adDurationSeconds,
  adFollowsMedia,
  formatAdCountdown,
  type AdCreative,
  type AdVideoMedia,
} from '../core/ad-break';

const RING = 94.2;

/** Ignore Skip / Escape briefly so the Discover tap that opened the page cannot dismiss the break. */
export const AD_SKIP_ARM_MS = 600;

function prefersReducedMotion(): boolean {
  if (typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Full-screen pre-roll. Video plays with sound when the browser allows.
 * Skip and Escape exit early; otherwise the break ends when the advert ends.
 */
@Component({
  selector: 'fm-ad-break',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section
      class="shell"
      [class.has-media]="!!media()"
      [class.is-story]="isStory()"
      [attr.data-theme]="creative().theme || 'teal'"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ad-title"
      data-ad-break
      tabindex="-1"
    >
      <div class="bg">
        @if (media(); as item) {
          @if (item.type === 'video') {
            <video
              #player
              [src]="item.src"
              [attr.poster]="item.poster || null"
              [loop]="videoLoops(item)"
              [muted]="videoMuted()"
              autoplay
              playsinline
              aria-hidden="true"
              (loadedmetadata)="onVideoMeta()"
              (durationchange)="onVideoMeta()"
              (timeupdate)="onVideoProgress()"
              (ended)="onVideoEnded()"
            ></video>
          } @else {
            <img [src]="item.src" [alt]="item.alt" />
          }
        } @else {
          <span class="orb one" aria-hidden="true"></span>
          <span class="orb two" aria-hidden="true"></span>
        }
      </div>

      <header class="top">
        <span class="pill">{{ creative().label }}</span>
        <div class="top-actions">
          @if (needsUnmute()) {
            <button type="button" class="sound" (click)="unmute()">Unmute</button>
          }
          <span class="clock" aria-hidden="true">
            <svg viewBox="0 0 36 36" focusable="false">
              <circle class="track" cx="18" cy="18" r="15" />
              <circle class="value" cx="18" cy="18" r="15" [style.strokeDashoffset]="ringOffset()" />
            </svg>
            <strong>{{ clock() }}</strong>
          </span>
        </div>
      </header>

      <div class="copy" [class.sr-only]="isStory()">
        @if (!media()) {
          <div class="brand">
            <span class="mark" aria-hidden="true"><span></span></span>
            <span class="word">{{ creative().sponsor }}</span>
          </div>
        } @else if (!isStory()) {
          <p class="sponsor">{{ creative().sponsor }}</p>
        }
        <h1 id="ad-title">{{ creative().title }}</h1>
        @if (creative().message) {
          <p class="message">{{ creative().message }}</p>
        }
        @if (!media() && creative().highlights?.length) {
          <ul class="highlights">
            @for (item of creative().highlights; track item) {
              <li>{{ item }}</li>
            }
          </ul>
        }
      </div>

      <footer class="dock">
        <div class="meter" aria-hidden="true"><span [style.width.%]="percentLeft()"></span></div>
        <div class="dock-row">
          <p class="status">
            @if (followsMedia() && !durationReady()) {
              Competition opens when the advert ends
            } @else {
              Competition opens in <strong>{{ clock() }}</strong>
            }
          </p>
          <button type="button" class="skip" [disabled]="!skipArmed()" (click)="skip()">
            Skip ad
          </button>
        </div>
        @if (creative().href) {
          <a [href]="creative().href" target="_blank" rel="noopener noreferrer">{{
            creative().ctaLabel || 'Learn more'
          }}</a>
        }
      </footer>

      <p class="sr-only" aria-live="polite">{{ announcement() }}</p>
    </section>
  `,
  styles: [
    `
      :host {
        position: fixed;
        inset: 0;
        z-index: 200000;
        display: block;
        color: #f8fafc;
        background: #061018;
        color-scheme: dark;
        font-family: var(--ion-font-family, system-ui, sans-serif);
      }

      .shell {
        position: relative;
        display: flex;
        flex-direction: column;
        height: 100%;
        padding: max(16px, env(safe-area-inset-top)) 22px max(18px, env(safe-area-inset-bottom));
        overflow: hidden;
        outline: none;
      }

      .bg {
        position: absolute;
        inset: 0;
        pointer-events: none;
        background:
          radial-gradient(circle at 12% 0%, rgb(14 165 233 / 32%), transparent 34%),
          radial-gradient(circle at 100% 88%, rgb(15 118 110 / 42%), transparent 38%),
          linear-gradient(165deg, #07141c, #0c1c24 52%, #071018);
      }

      .shell[data-theme='sky'] .bg {
        background:
          radial-gradient(circle at 18% 8%, rgb(56 189 248 / 36%), transparent 36%),
          radial-gradient(circle at 92% 82%, rgb(37 99 235 / 34%), transparent 40%),
          linear-gradient(165deg, #071525, #0b1f36 54%, #061018);
      }

      .shell[data-theme='forest'] .bg {
        background:
          radial-gradient(circle at 14% 6%, rgb(52 211 153 / 28%), transparent 34%),
          radial-gradient(circle at 100% 86%, rgb(21 128 61 / 40%), transparent 40%),
          linear-gradient(165deg, #071812, #0c2218 52%, #061018);
      }

      .shell[data-theme='charcoal'] .bg {
        background:
          radial-gradient(circle at 16% 4%, rgb(148 163 184 / 22%), transparent 34%),
          radial-gradient(circle at 96% 88%, rgb(71 85 105 / 36%), transparent 42%),
          linear-gradient(165deg, #0b1016, #121820 52%, #070b10);
      }

      .shell[data-theme='amber'] .bg {
        background:
          radial-gradient(circle at 12% 0%, rgb(251 191 36 / 28%), transparent 34%),
          radial-gradient(circle at 100% 88%, rgb(180 83 9 / 34%), transparent 40%),
          linear-gradient(165deg, #161006, #24180a 52%, #0f0b06);
      }

      .bg img,
      .bg video {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: cover;
      }

      /* Vertical story creatives: show the full 9:16 frame, letterboxed. */
      .shell.is-story .bg video,
      .shell.is-story .bg img {
        object-fit: contain;
        object-position: center center;
        background: #061018;
      }

      .shell.has-media .bg::after {
        content: '';
        position: absolute;
        inset: 0;
        background: linear-gradient(180deg, rgb(4 10 16 / 20%), rgb(4 10 16 / 88%) 74%);
      }

      .shell.is-story.has-media .bg::after {
        background: linear-gradient(
          180deg,
          rgb(4 10 16 / 28%) 0%,
          transparent 22%,
          transparent 72%,
          rgb(4 10 16 / 72%) 100%
        );
      }

      .shell.is-story .copy {
        flex: 0 0 auto;
        padding: 0;
      }

      .orb {
        position: absolute;
        border-radius: 50%;
        animation: drift 9s ease-in-out infinite;
      }

      .orb.one {
        width: 240px;
        height: 240px;
        top: -50px;
        left: -40px;
        background: radial-gradient(circle, rgb(14 165 233 / 55%), transparent 68%);
      }

      .orb.two {
        width: 280px;
        height: 280px;
        right: -70px;
        bottom: 8%;
        background: radial-gradient(circle, rgb(15 118 110 / 60%), transparent 68%);
        animation-delay: -4s;
      }

      .shell[data-theme='sky'] .orb.one {
        background: radial-gradient(circle, rgb(56 189 248 / 55%), transparent 68%);
      }

      .shell[data-theme='sky'] .orb.two {
        background: radial-gradient(circle, rgb(37 99 235 / 55%), transparent 68%);
      }

      .shell[data-theme='forest'] .orb.one {
        background: radial-gradient(circle, rgb(52 211 153 / 50%), transparent 68%);
      }

      .shell[data-theme='forest'] .orb.two {
        background: radial-gradient(circle, rgb(22 163 74 / 55%), transparent 68%);
      }

      .shell[data-theme='charcoal'] .orb.one {
        background: radial-gradient(circle, rgb(148 163 184 / 42%), transparent 68%);
      }

      .shell[data-theme='charcoal'] .orb.two {
        background: radial-gradient(circle, rgb(100 116 139 / 48%), transparent 68%);
      }

      .shell[data-theme='amber'] .orb.one {
        background: radial-gradient(circle, rgb(251 191 36 / 48%), transparent 68%);
      }

      .shell[data-theme='amber'] .orb.two {
        background: radial-gradient(circle, rgb(217 119 6 / 52%), transparent 68%);
      }

      .top,
      .copy,
      .dock {
        position: relative;
        z-index: 1;
        width: min(480px, 100%);
        margin-inline: auto;
      }

      .top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }

      .top-actions {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .sound,
      .skip {
        appearance: none;
        border: 0;
        cursor: pointer;
        font: inherit;
        font-weight: 800;
      }

      .skip:disabled {
        cursor: default;
        opacity: 0.45;
      }

      .sound {
        padding: 8px 12px;
        border-radius: 999px;
        background: rgb(255 255 255 / 16%);
        color: #f8fafc;
      }

      .sound:focus-visible,
      .skip:focus-visible {
        outline: 2px solid #5eead4;
        outline-offset: 2px;
      }

      .pill {
        padding: 6px 10px;
        border-radius: 999px;
        background: rgb(255 255 255 / 12%);
        font-size: 0.72rem;
        font-weight: 800;
        letter-spacing: 0.12em;
        text-transform: uppercase;
      }

      .clock {
        position: relative;
        display: grid;
        width: 68px;
        height: 68px;
        place-items: center;
        flex: 0 0 auto;
      }

      .clock svg {
        position: absolute;
        inset: 0;
      }

      .clock circle {
        fill: none;
        stroke-width: 2.4;
      }

      .clock .track {
        stroke: rgb(255 255 255 / 18%);
      }

      .clock .value {
        stroke: #5eead4;
        stroke-linecap: round;
        stroke-dasharray: 94.2;
        transform: rotate(-90deg);
        transform-origin: 50% 50%;
        transition: stroke-dashoffset 1s linear;
      }

      .clock strong {
        font-size: 0.78rem;
        font-variant-numeric: tabular-nums;
        letter-spacing: -0.03em;
      }

      .copy {
        flex: 1 1 auto;
        display: flex;
        flex-direction: column;
        justify-content: center;
        min-height: 0;
        overflow: auto;
        padding: 20px 0;
      }

      .shell.has-media .copy {
        justify-content: flex-end;
      }

      .brand {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-bottom: 18px;
      }

      .mark {
        display: grid;
        width: 54px;
        height: 54px;
        place-items: center;
        border-radius: 16px;
        background: linear-gradient(135deg, #0d6861, #0ea5e9);
        box-shadow: 0 10px 24px rgb(14 116 144 / 28%);
        animation: glow 3.4s ease-in-out infinite;
      }

      .shell[data-theme='sky'] .mark {
        background: linear-gradient(135deg, #1d4ed8, #38bdf8);
        box-shadow: 0 10px 24px rgb(37 99 235 / 28%);
      }

      .shell[data-theme='forest'] .mark {
        background: linear-gradient(135deg, #166534, #34d399);
        box-shadow: 0 10px 24px rgb(22 163 74 / 28%);
      }

      .shell[data-theme='charcoal'] .mark {
        background: linear-gradient(135deg, #334155, #94a3b8);
        box-shadow: 0 10px 24px rgb(71 85 105 / 28%);
      }

      .shell[data-theme='amber'] .mark {
        background: linear-gradient(135deg, #b45309, #fbbf24);
        box-shadow: 0 10px 24px rgb(180 83 9 / 28%);
      }

      .mark span {
        width: 16px;
        height: 16px;
        border: 3px solid #fff;
        border-radius: 50%;
      }

      .word,
      .sponsor {
        margin: 0;
        font-size: 0.95rem;
        font-weight: 800;
        letter-spacing: 0.04em;
        text-transform: uppercase;
      }

      h1 {
        margin: 0;
        max-width: 16ch;
        font-size: clamp(1.85rem, 6vw, 2.7rem);
        font-weight: 750;
        letter-spacing: -0.035em;
        line-height: 1.05;
        text-wrap: balance;
      }

      .message {
        max-width: 38ch;
        margin: 14px 0 0;
        color: rgb(226 232 240 / 88%);
        font-size: 1.02rem;
        line-height: 1.45;
      }

      .highlights {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin: 20px 0 0;
        padding: 0;
        list-style: none;
      }

      .highlights li {
        padding: 7px 12px;
        border-radius: 999px;
        background: rgb(255 255 255 / 10%);
        font-size: 0.85rem;
        font-weight: 700;
        animation: rise 0.55s ease both;
      }

      .highlights li:nth-child(2) {
        animation-delay: 0.08s;
      }

      .highlights li:nth-child(3) {
        animation-delay: 0.16s;
      }

      .dock {
        display: grid;
        gap: 10px;
      }

      .dock-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }

      .skip {
        flex: 0 0 auto;
        padding: 10px 16px;
        border-radius: 999px;
        background: rgb(255 255 255 / 92%);
        color: #0b1220;
      }

      .skip:hover {
        background: #fff;
      }

      .meter {
        height: 4px;
        overflow: hidden;
        border-radius: 99px;
        background: rgb(255 255 255 / 16%);
      }

      .meter span {
        display: block;
        height: 100%;
        background: linear-gradient(90deg, #0f766e, #5eead4);
        transition: width 1s linear;
      }

      .shell[data-theme='sky'] .meter span {
        background: linear-gradient(90deg, #1d4ed8, #7dd3fc);
      }

      .shell[data-theme='sky'] .clock .value {
        stroke: #7dd3fc;
      }

      .shell[data-theme='forest'] .meter span {
        background: linear-gradient(90deg, #166534, #6ee7b7);
      }

      .shell[data-theme='forest'] .clock .value {
        stroke: #6ee7b7;
      }

      .shell[data-theme='charcoal'] .meter span {
        background: linear-gradient(90deg, #475569, #cbd5e1);
      }

      .shell[data-theme='charcoal'] .clock .value {
        stroke: #cbd5e1;
      }

      .shell[data-theme='amber'] .meter span {
        background: linear-gradient(90deg, #b45309, #fcd34d);
      }

      .shell[data-theme='amber'] .clock .value {
        stroke: #fcd34d;
      }

      .shell[data-theme='sky'] a {
        color: #bae6fd;
      }

      .shell[data-theme='forest'] a {
        color: #a7f3d0;
      }

      .shell[data-theme='charcoal'] a {
        color: #e2e8f0;
      }

      .shell[data-theme='amber'] a {
        color: #fde68a;
      }

      .status {
        margin: 0;
        font-size: 0.98rem;
      }

      .status strong {
        font-variant-numeric: tabular-nums;
      }

      a {
        justify-self: start;
        color: #99f6e4;
        font-weight: 800;
        text-underline-offset: 3px;
      }

      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
      }

      @media (min-width: 800px) {
        .shell {
          padding-inline: 32px;
        }
      }

      @media (max-height: 560px) {
        .mark {
          width: 40px;
          height: 40px;
        }

        h1 {
          font-size: 1.45rem;
        }

        .copy {
          padding-block: 8px;
        }
      }

      @media (forced-colors: active) {
        .pill,
        .clock,
        .skip,
        .sound,
        a {
          border: 1px solid CanvasText;
        }
      }

      @keyframes drift {
        50% {
          transform: translate3d(14px, -18px, 0) scale(1.05);
        }
      }

      @keyframes glow {
        50% {
          box-shadow: 0 0 0 8px rgb(94 234 212 / 16%);
        }
      }

      @keyframes rise {
        from {
          opacity: 0;
          transform: translateY(8px);
        }
      }

      @media (prefers-reduced-motion: reduce) {
        :host * {
          animation: none !important;
          transition: none !important;
        }
      }

      :host(.is-reduced-motion) * {
        animation: none !important;
        transition: none !important;
      }
    `,
  ],
  host: {
    '[class.is-reduced-motion]': 'reducedMotion',
  },
})
export class AdBreakComponent implements OnInit, AfterViewInit, OnDestroy {
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly destroyRef = inject(DestroyRef);
  private readonly player = viewChild('player', { read: ElementRef<HTMLVideoElement> });

  readonly creative = input<AdCreative>(HOUSE_COMPETITION_AD);
  readonly finished = output<void>();

  readonly reducedMotion = prefersReducedMotion();
  readonly total = signal(0);
  readonly remaining = signal(0);
  readonly durationReady = signal(false);
  readonly announcement = signal('');
  readonly videoMuted = signal(false);
  readonly needsUnmute = signal(false);
  readonly skipArmed = signal(false);

  readonly media = computed(() => this.creative().media ?? null);
  readonly isStory = computed(() => {
    const item = this.media();
    return item?.type === 'video' && item.format === 'story';
  });
  readonly followsMedia = computed(() => adFollowsMedia(this.creative()));
  readonly clock = computed(() =>
    this.durationReady() ? formatAdCountdown(this.remaining()) : '—',
  );
  readonly percentLeft = computed(() => {
    if (!this.durationReady()) return 100;
    const total = this.total();
    if (total <= 0) return 100;
    return (this.remaining() / total) * 100;
  });
  readonly ringOffset = computed(() => {
    if (!this.durationReady()) return 0;
    const total = this.total();
    const fraction = total <= 0 ? 1 : this.remaining() / total;
    return (1 - fraction) * RING;
  });

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (this.skipArmed()) this.skip();
      return;
    }
    if (event.key !== 'Tab') return;
    const root = this.host.nativeElement as HTMLElement;
    const focusable = Array.from(
      root.querySelectorAll('a[href], button:not([disabled])'),
    ) as HTMLElement[];
    const shell = root.querySelector('.shell') as HTMLElement | null;
    if (focusable.length === 0) {
      event.preventDefault();
      shell?.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    const inside = active instanceof Node && root.contains(active);
    if (!inside) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
      return;
    }
    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  private previousBodyOverflow = '';
  private previousHtmlOverflow = '';
  private ended = false;
  private ticker: Subscription | null = null;
  private armTimer = 0;

  ngOnInit(): void {
    const creative = this.creative();
    const wantsSound = this.wantsSound();
    this.videoMuted.set(!wantsSound);

    const element = this.host.nativeElement;
    if (element.parentNode !== document.body) document.body.appendChild(element);
    this.previousBodyOverflow = document.body.style.overflow;
    this.previousHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    document.addEventListener('keydown', this.onKeyDown, true);
    this.armTimer = window.setTimeout(() => {
      this.skipArmed.set(true);
      (element.querySelector('.skip') as HTMLElement | null)?.focus();
    }, AD_SKIP_ARM_MS);

    if (adFollowsMedia(creative)) {
      this.announcement.set(
        `Advertisement from ${creative.sponsor}. Video with sound. Skip or press Escape to open the competition, or wait for the advert to finish.`,
      );
      return;
    }

    const total = adDurationSeconds(creative);
    this.beginFixedCountdown(total);
    this.announcement.set(
      `Advertisement from ${creative.sponsor}. Skip or press Escape to open the competition, or wait ${total} seconds.`,
    );
  }

  ngAfterViewInit(): void {
    void this.startVideo();
  }

  ngOnDestroy(): void {
    window.clearTimeout(this.armTimer);
    this.stopVideo();
    this.ticker?.unsubscribe();
    document.removeEventListener('keydown', this.onKeyDown, true);
    document.body.style.overflow = this.previousBodyOverflow;
    document.documentElement.style.overflow = this.previousHtmlOverflow;
    this.host.nativeElement.remove();
  }

  videoLoops(item: AdVideoMedia): boolean {
    return item.loop === true;
  }

  onVideoMeta(): void {
    if (!this.followsMedia() || this.ended) return;
    const video = this.videoEl();
    if (!video) return;
    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;
    const total = Math.max(1, Math.ceil(duration));
    this.total.set(total);
    this.remaining.set(Math.max(0, Math.ceil(duration - video.currentTime)));
    this.durationReady.set(true);
  }

  onVideoProgress(): void {
    if (!this.followsMedia() || this.ended) return;
    const video = this.videoEl();
    if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return;
    if (!this.durationReady()) this.onVideoMeta();
    this.remaining.set(Math.max(0, Math.ceil(video.duration - video.currentTime)));
  }

  onVideoEnded(): void {
    if (!this.followsMedia()) return;
    this.remaining.set(0);
    this.finish();
  }

  skip(): void {
    if (!this.skipArmed()) return;
    this.finish();
  }

  unmute(): void {
    const video = this.videoEl();
    this.videoMuted.set(false);
    this.needsUnmute.set(false);
    if (!video) return;
    video.muted = false;
    video.volume = 1;
    void video.play().catch(() => {
      this.videoMuted.set(true);
      this.needsUnmute.set(true);
    });
  }

  private wantsSound(): boolean {
    const media = this.creative().media;
    return media?.type === 'video' ? media.sound !== false : false;
  }

  private videoEl(): HTMLVideoElement | null {
    return this.player()?.nativeElement ?? null;
  }

  private beginFixedCountdown(total: number): void {
    this.total.set(total);
    this.remaining.set(total);
    this.durationReady.set(true);
    this.ticker?.unsubscribe();
    this.ticker = interval(1000)
      .pipe(take(total), takeUntilDestroyed(this.destroyRef))
      .subscribe((tick) => {
        const left = total - tick - 1;
        this.remaining.set(left);
        if (left <= 0) this.finish();
      });
  }

  private async startVideo(): Promise<void> {
    const video = this.videoEl();
    if (!video) return;
    const media = this.creative().media;
    if (media?.type !== 'video') return;

    video.loop = media.loop === true;
    video.playsInline = true;
    const withSound = media.sound !== false;
    video.muted = !withSound;
    this.videoMuted.set(video.muted);

    try {
      await video.play();
      if (withSound && video.muted) {
        // Some browsers force mute even when autoplay starts.
        video.muted = false;
        this.videoMuted.set(false);
        await video.play();
      }
      this.needsUnmute.set(false);
    } catch {
      if (!withSound) return;
      // Autoplay with sound blocked — play muted and offer unmute.
      video.muted = true;
      this.videoMuted.set(true);
      this.needsUnmute.set(true);
      try {
        await video.play();
      } catch {
        /* poster stays visible */
      }
    }
  }

  private stopVideo(): void {
    const video = this.videoEl();
    if (!video || typeof video.pause !== 'function') return;
    video.pause();
    try {
      video.currentTime = 0;
    } catch {
      /* ignore */
    }
  }

  private finish(): void {
    if (this.ended) return;
    this.ended = true;
    this.stopVideo();
    this.finished.emit();
  }
}
