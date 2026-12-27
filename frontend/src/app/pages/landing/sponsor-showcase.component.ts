import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';

import type { MarketingPlacement } from '../../core/models';

const ROTATE_MS = 5000;
const SWIPE_PX = 48;
const TINTS = ['#0f766e', '#ea580c', '#2563eb', '#7c3aed', '#0891b2'];

/** Sponsors and partners, one at a time: photo, name and pitch, cross-fading to the next. */
@Component({
  selector: 'fm-sponsor-showcase',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.compact]': 'compact()',
    '[class.dense]': 'dense()',
  },
  template: `
    <div
      class="stage"
      role="region"
      aria-roledescription="carousel"
      [attr.aria-label]="label()"
      (pointerdown)="onPointerDown($event)"
      (pointerup)="onPointerUp($event)"
      (mouseenter)="hovered.set(true)"
      (mouseleave)="hovered.set(false)"
      (focusin)="hovered.set(true)"
      (focusout)="hovered.set(false)"
    >
      @for (sponsor of sponsors(); track sponsor.id; let i = $index) {
        <article
          class="slide"
          [class.on]="i === index()"
          [attr.aria-hidden]="i !== index()"
          aria-roledescription="slide"
          [attr.aria-label]="(i + 1) + ' of ' + sponsors().length + ': ' + sponsor.name"
          [style.--tint]="tint(i)"
        >
          @if (sponsor.image_url) {
            <img [src]="sponsor.image_url" alt="" [attr.loading]="i === 0 ? 'eager' : 'lazy'" decoding="async" />
          }
          <div class="copy">
            @if (sponsor.logo_url) {
              <img class="logo" [src]="sponsor.logo_url" [alt]="sponsor.name + ' logo'" />
            }
            @if (sponsor.tagline) {
              <span class="tag">{{ sponsor.tagline }}</span>
            }
            <h3>{{ sponsor.name }}</h3>
            @if (sponsor.body) {
              <p>{{ sponsor.body }}</p>
            }
            <button type="button" [tabindex]="i === index() ? 0 : -1" (click)="choose(sponsor)">
              {{ sponsor.cta_label || 'Find out more' }} →
            </button>
          </div>
        </article>
      }
      @if (rotating() && sponsors().length > 1) {
        <span class="progress" aria-hidden="true">
          @for (tick of [index()]; track tick) {
            <span [class.paused]="hovered()"></span>
          }
        </span>
      }
    </div>
    @if (sponsors().length > 1 && compact()) {
      <div class="dots" role="group" [attr.aria-label]="'Choose: ' + label()">
        @for (sponsor of sponsors(); track sponsor.id; let i = $index) {
          <button
            type="button"
            [class.on]="i === index()"
            [attr.aria-label]="'Show ' + sponsor.name"
            [attr.aria-current]="i === index() ? 'true' : null"
            (click)="show(i)"
          ></button>
        }
      </div>
    } @else if (sponsors().length > 1) {
      <div class="picker" role="group" [attr.aria-label]="'Choose: ' + label()">
        @for (sponsor of sponsors(); track sponsor.id; let i = $index) {
          <button
            type="button"
            [class.on]="i === index()"
            [attr.aria-current]="i === index() ? 'true' : null"
            (click)="show(i)"
          >
            {{ sponsor.name }}
          </button>
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      width: 100%;
      margin-top: 10px;
    }
    .stage {
      position: relative;
      overflow: hidden;
      touch-action: pan-y;
      width: 100%;
      height: var(--fm-media-height, 260px);
      min-height: var(--fm-media-height, 260px);
      border-radius: 16px;
      background: #0b1220;
      box-shadow: 0 10px 24px rgb(15 23 42 / 12%);
    }
    .slide {
      position: absolute;
      inset: 0;
      display: grid;
      align-items: end;
      opacity: 0;
      visibility: hidden;
      background: linear-gradient(135deg, var(--tint), #0b1220);
      cursor: pointer;
      transition:
        opacity 0.9s ease,
        visibility 0s linear 0.9s;
    }
    .slide.on {
      opacity: 1;
      visibility: visible;
      transition: opacity 0.9s ease;
    }
    .slide > img {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      transform: scale(1.06);
      transition: transform 6s ease-out;
    }
    .slide.on > img {
      transform: scale(1);
    }
    .slide::after {
      content: '';
      position: absolute;
      inset: 0;
      background: linear-gradient(0deg, rgb(4 10 22 / 88%) 0%, rgb(4 10 22 / 35%) 55%, transparent 100%);
    }
    .copy {
      position: relative;
      z-index: 1;
      display: grid;
      gap: 4px;
      max-width: 560px;
      padding: 14px 16px 16px;
      color: #fff;
      transform: translateY(8px);
      transition: transform 0.9s ease;
    }
    .slide.on .copy {
      transform: none;
    }
    .logo {
      width: auto;
      max-width: 140px;
      max-height: 44px;
      object-fit: contain;
    }
    .tag {
      justify-self: start;
      padding: 3px 9px;
      border-radius: 999px;
      background: var(--tint);
      font-size: 0.68rem;
      font-weight: 800;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
    h3 {
      margin: 0;
      font-size: clamp(1.15rem, 2.8vw, 1.55rem);
      letter-spacing: -0.02em;
    }
    p {
      margin: 0;
      color: rgb(255 255 255 / 85%);
      line-height: 1.4;
      display: -webkit-box;
      overflow: hidden;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
    }
    .copy button {
      justify-self: start;
      margin-top: 6px;
      padding: 8px 14px;
      border: 0;
      border-radius: 999px;
      background: #fff;
      color: #0f172a;
      font: inherit;
      font-weight: 700;
      cursor: pointer;
    }
    .progress {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 2;
      height: 3px;
      background: rgb(255 255 255 / 18%);
    }
    .progress span {
      display: block;
      height: 100%;
      background: #fff;
      transform-origin: left;
      animation: fill ${ROTATE_MS}ms linear forwards;
    }
    .progress span.paused {
      animation-play-state: paused;
    }
    @keyframes fill {
      from {
        transform: scaleX(0);
      }
      to {
        transform: scaleX(1);
      }
    }
    .picker {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 8px;
    }
    .picker button {
      padding: 6px 11px;
      border: 1px solid var(--fm-line, #e2e8f0);
      border-radius: 999px;
      background: var(--fm-surface, #fff);
      color: var(--fm-ink, #0f172a);
      font: inherit;
      font-size: 0.86rem;
      font-weight: 700;
      cursor: pointer;
    }
    .picker button.on {
      border-color: transparent;
      background: var(--fm-gradient);
      color: #fff;
    }
    @media (min-width: 880px) {
      .copy {
        padding: 18px 22px 20px;
      }
    }
    :host(.compact) {
      margin-top: 0;
    }
    :host(.compact) .stage {
      height: var(--fm-media-height, 260px);
      min-height: var(--fm-media-height, 260px);
      border-radius: 14px;
    }
    :host(.compact) .copy {
      gap: 4px;
      padding: 14px 14px 18px;
    }
    :host(.compact) h3 {
      font-size: 1.1rem;
    }
    :host(.compact) p {
      font-size: 0.8rem;
      line-height: 1.4;
    }
    /* Side rails and phone partner strips: card-height, not a hero stage. */
    :host(.dense) .stage {
      height: 132px;
      min-height: 132px;
      border-radius: 16px;
      box-shadow: 0 8px 20px rgb(15 23 42 / 10%);
    }
    :host(.dense) .copy {
      gap: 2px;
      padding: 12px 12px 14px;
    }
    :host(.dense) .logo {
      max-width: 96px;
      max-height: 28px;
    }
    :host(.dense) .tag {
      padding: 2px 7px;
      font-size: 0.62rem;
    }
    :host(.dense) h3 {
      font-size: 0.98rem;
      letter-spacing: -0.01em;
    }
    :host(.dense) p {
      display: -webkit-box;
      overflow: hidden;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      font-size: 0.76rem;
      line-height: 1.35;
    }
    :host(.dense) .copy button {
      margin-top: 4px;
      padding: 5px 11px;
      font-size: 0.78rem;
    }
    :host(.dense) .dots {
      margin-top: 8px;
    }
    .dots {
      display: flex;
      justify-content: center;
      gap: 6px;
      margin-top: 10px;
    }
    .dots button {
      width: 8px;
      height: 8px;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: var(--fm-line, #cbd5e1);
      cursor: pointer;
    }
    .dots button.on {
      width: 20px;
      border-radius: 999px;
      background: var(--fm-gradient);
    }
    @media (min-width: 760px) {
      :host-context(fm-discover .sponsored-rail) .stage {
        height: 280px;
        min-height: 280px;
        border-radius: 18px;
      }
      :host-context(fm-discover .sponsored-rail) .slide::after {
        background: linear-gradient(
          0deg,
          rgb(4 10 22 / 94%) 0%,
          rgb(4 10 22 / 78%) 45%,
          rgb(4 10 22 / 15%) 100%
        );
      }
      :host-context(fm-discover .sponsored-rail) .copy {
        box-sizing: border-box;
        gap: 6px;
        padding: 12px 12px 16px;
        overflow-wrap: anywhere;
      }
      :host-context(fm-discover .sponsored-rail) h3 {
        font-size: 1.05rem;
        line-height: 1.2;
      }
      :host-context(fm-discover .sponsored-rail) p {
        -webkit-line-clamp: 5;
        font-size: 0.78rem;
        line-height: 1.4;
      }
      :host-context(fm-discover .sponsored-rail) .copy button {
        box-sizing: border-box;
        justify-self: stretch;
        max-width: 100%;
        margin-top: 6px;
        padding: 8px 10px;
        border-radius: 10px;
        font-size: 0.75rem;
        line-height: 1.3;
        text-align: center;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .slide,
      .slide.on,
      .slide > img,
      .copy {
        transition: none;
        transform: none;
      }
    }
  `,
})
export class SponsorShowcaseComponent {
  private readonly destroyRef = inject(DestroyRef);

  readonly sponsors = input.required<MarketingPlacement[]>();
  readonly label = input('Sponsors and partners');
  /** The slide to open on, so neighbouring carousels of the same partners differ. */
  readonly start = input(0);
  /** Narrow sidebars: a shorter stage and dots instead of name chips. */
  readonly compact = input(false, { transform: (value: boolean | string) => value !== false });
  /** Card-height marketing for rails and phone strips (pairs with compact). */
  readonly dense = input(false, { transform: (value: boolean | string) => value !== false });
  readonly open = output<MarketingPlacement>();

  private readonly position = signal(0);
  readonly hovered = signal(false);
  /** Off for visitors who ask for reduced motion; the picker still works. */
  readonly rotating = signal(false);
  readonly index = computed(() => {
    const count = this.sponsors().length;
    return count ? this.position() % count : 0;
  });

  private startX = 0;
  private swipedAt = 0;

  constructor() {
    effect(() => {
      const start = this.start();
      untracked(() => this.position.set(start));
    });
    afterNextRender(() => {
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      this.rotating.set(true);
      // Count real time, not ticks: browsers slow timers down on busy or background pages.
      let elapsed = 0;
      let previous = performance.now();
      const timer = setInterval(() => {
        const now = performance.now();
        const delta = now - previous;
        previous = now;
        if (this.hovered() || document.hidden || this.sponsors().length < 2) return;
        elapsed += Math.min(delta, ROTATE_MS);
        if (elapsed >= ROTATE_MS) {
          elapsed = 0;
          this.position.update((value) => value + 1);
        }
      }, 250);
      this.restart = () => (elapsed = 0);
      this.destroyRef.onDestroy(() => clearInterval(timer));
    });
  }

  private restart = () => undefined as unknown;

  tint(index: number): string {
    return TINTS[index % TINTS.length];
  }

  show(index: number): void {
    this.position.set(index);
    this.restart();
  }

  onPointerDown(event: PointerEvent): void {
    this.startX = event.clientX;
  }

  onPointerUp(event: PointerEvent): void {
    const count = this.sponsors().length;
    const distance = event.clientX - this.startX;
    if (count > 1 && Math.abs(distance) >= SWIPE_PX) {
      this.swipedAt = Date.now();
      this.show((this.index() + (distance < 0 ? 1 : -1) + count) % count);
      return;
    }
    // Tap the photo or copy (not a control) opens the current slide.
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, input, textarea, select')) return;
    const sponsor = this.sponsors()[this.index()];
    if (sponsor) this.choose(sponsor);
  }

  /** A swipe can end on the slide's button; that must not open it. */
  choose(sponsor: MarketingPlacement): void {
    if (Date.now() - this.swipedAt < 500) return;
    this.open.emit(sponsor);
  }
}
