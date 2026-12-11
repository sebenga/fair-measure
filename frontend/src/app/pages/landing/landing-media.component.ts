import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { pauseOutline, playOutline, volumeHighOutline, volumeMuteOutline } from 'ionicons/icons';

import { AuthService } from '../../core/auth.service';
import type { MarketingPlacement } from '../../core/models';
import { SponsorShowcaseComponent } from './sponsor-showcase.component';

const MEDIA = 'assets/landing';

/** Looping match-day clip behind the hero. Muted until the visitor asks for sound. */
@Component({
  selector: 'fm-hero-media',
  standalone: true,
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (motion()) {
      <video
        #clip
        class="media"
        [poster]="poster()"
        [muted]="true"
        loop
        autoplay
        playsinline
        preload="metadata"
        [attr.aria-hidden]="shade() ? true : null"
        [attr.aria-label]="shade() ? null : 'Preview — open the competition'"
        (click)="onMediaClick($event)"
        (play)="playing.set(true)"
        (pause)="playing.set(false)"
      >
        <source [src]="clipSrc()" type="video/mp4" />
      </video>
    } @else {
      <img
        class="media"
        [src]="poster()"
        alt=""
        width="1280"
        height="720"
        (click)="onMediaClick($event)"
      />
    }
    @if (shade()) {
    <button
      type="button"
      class="shade"
      [attr.aria-label]="
        auth.isAuthenticated() ? 'Open the competition' : 'Sign in to open the competition'
      "
      (click)="engage.emit()"
    ></button>
    }
    @if (motion()) {
      <div class="controls" (click)="$event.stopPropagation()">
        <button type="button" (click)="toggleSound()" [attr.aria-pressed]="!muted()">
          <ion-icon [name]="muted() ? 'volume-mute-outline' : 'volume-high-outline'" aria-hidden="true" />
          {{ muted() ? 'Sound on' : 'Sound off' }}
        </button>
        <button
          type="button"
          class="icon"
          (click)="togglePlay()"
          [attr.aria-label]="playing() ? 'Pause the video' : 'Play the video'"
        >
          <ion-icon [name]="playing() ? 'pause-outline' : 'play-outline'" aria-hidden="true" />
        </button>
      </div>
    }
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      z-index: 0;
      overflow: hidden;
      border-radius: inherit;
      background: #0b1220;
    }
    .media {
      width: 100%;
      height: 100%;
      object-fit: cover;
      /* Keep the upper frame visible on short mobile heroes. */
      object-position: center 22%;
      display: block;
      cursor: pointer;
    }
    .shade {
      position: absolute;
      inset: 0;
      z-index: 1;
      margin: 0;
      padding: 0;
      border: 0;
      border-radius: inherit;
      background:
        linear-gradient(0deg, rgb(4 10 22 / 72%) 0%, transparent 50%),
        linear-gradient(135deg, rgb(13 104 97 / 90%) 0%, rgb(13 104 97 / 62%) 45%, rgb(14 165 233 / 30%) 100%);
      cursor: pointer;
    }
    .controls {
      position: absolute;
      top: max(10px, env(safe-area-inset-top, 0px));
      right: 10px;
      z-index: 2;
      display: flex;
      gap: 8px;
    }
    @media (min-width: 880px) {
      .controls {
        top: 14px;
        right: 14px;
      }
      .media {
        object-position: center center;
      }
    }
    button {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 34px;
      padding: 0 12px;
      border: 1px solid rgb(255 255 255 / 35%);
      border-radius: 999px;
      background: rgb(15 23 42 / 55%);
      color: #fff;
      font: inherit;
      font-size: 0.8rem;
      font-weight: 700;
      backdrop-filter: blur(6px);
      cursor: pointer;
    }
    button.icon {
      width: 34px;
      padding: 0;
      justify-content: center;
    }
    ion-icon {
      font-size: 1.05rem;
    }
  `,
})
export class HeroMediaComponent {
  readonly auth = inject(AuthService);
  readonly engage = output<void>();
  /** Still shown before the clip plays, and when motion is off. */
  readonly poster = input(`${MEDIA}/hero.jpg`);
  readonly clipSrc = input(`${MEDIA}/hero-loop.mp4`);
  /** Overlay that routes image/video taps to sign-in → competition. */
  readonly shade = input(true);
  readonly muted = signal(true);
  readonly playing = signal(false);
  /**
   * Video only on roomy desktop connections. Phones keep the poster still —
   * hero-loop and family-loop are several MB each and dominate first load.
   */
  readonly motion = signal(false);
  private readonly video = viewChild<ElementRef<HTMLVideoElement>>('clip');

  constructor() {
    addIcons({ pauseOutline, playOutline, volumeHighOutline, volumeMuteOutline });
    afterNextRender(() => {
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const connection = (navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string };
      }).connection;
      const saveData = !!connection?.saveData;
      const slowLink = /2g|slow-2g/.test(connection?.effectiveType || '');
      // Phones and small tablets: still poster only (no multi-MB loops).
      const phone =
        window.matchMedia?.('(max-width: 900px)').matches ||
        window.matchMedia?.('(hover: none) and (pointer: coarse)').matches;
      this.motion.set(!reduced && !saveData && !slowLink && !phone);
    });
    // Browsers only autoplay silent video, and the muted attribute alone is not
    // reflected onto the element Angular creates.
    effect(() => {
      const video = this.video()?.nativeElement;
      if (!video) return;
      video.muted = true;
      void video.play().catch(() => undefined);
    });
  }

  /** Image and video taps open the competition; sound/pause stay on the control chips. */
  onMediaClick(event: Event): void {
    if (this.shade()) return;
    event.preventDefault();
    this.engage.emit();
  }

  toggleSound(): void {
    const video = this.video()?.nativeElement;
    if (!video) return;
    const next = !this.muted();
    this.muted.set(next);
    video.muted = next;
    if (!next) {
      video.volume = 0.6;
      void video.play().catch(() => undefined);
    }
  }

  togglePlay(): void {
    const video = this.video()?.nativeElement;
    if (!video) return;
    if (video.paused) {
      void video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }
}

export interface StorySlide {
  image: string;
  /** Where the photo is, so every kind of community sees itself: suburb, township, rural. */
  place: string;
}

export interface Story {
  slides: StorySlide[];
  /** Optional clip with sound; loads only when the visitor taps play. */
  video?: string;
  tag: string;
  title: string;
  body: string;
}

/** Stories omit each page’s hero photo so images are not repeated on the same page. */
export const CORPORATE_STORIES: Story[] = [
  {
    slides: [{ image: `${MEDIA}/moment-office.jpg`, place: 'Branch floor' }],
    tag: 'Custom measures',
    title: 'Your scorecard, not ours',
    body: 'Points per call closed, per audit passed, per safe shift — weights you set, results everyone can see.',
  },
  {
    slides: [{ image: `${MEDIA}/corp-merch.jpg`, place: 'Club and company kit' }],
    tag: 'Staff cups & brand',
    title: 'Kit, naming rights and lobby boards',
    body: 'Jerseys, trophies and a branded standings board for the office cup or inter-branch sport.',
  },
];

export const GOVERNMENT_STORIES: Story[] = [
  {
    slides: [
      { image: `${MEDIA}/moment-rugby.jpg`, place: 'Town · club league' },
      { image: `${MEDIA}/gov-programme.jpg`, place: 'Provincial finals' },
    ],
    tag: 'National · provincial · local',
    title: 'From ward games to provincial finals',
    body: 'Local leagues feed district, provincial and national programmes, with public tables for residents.',
  },
  {
    slides: [{ image: `${MEDIA}/moment-fans.jpg`, place: 'Community day' }],
    tag: 'Public tables',
    title: 'Residents can follow without an account',
    body: 'Fixtures and standings stay open. Officials still control scoring and invites.',
  },
];

export const SPONSOR_STORIES: Story[] = [
  {
    slides: [{ image: `${MEDIA}/moment-fans.jpg`, place: 'Touchline' }],
    tag: 'Boards & feeds',
    title: 'Seen where results land',
    body: 'Logo rails and feature slots sit next to tables, fixtures and the conversation.',
  },
  {
    slides: [{ image: `${MEDIA}/gov-programme.jpg`, place: 'Community finals' }],
    tag: 'Named programmes',
    title: 'Back a cup or a civic challenge',
    body: 'Workplace leagues and school programmes put the brand inside the moment, not only on a fence.',
  },
];

export const KIDS_STORIES: Story[] = [
  {
    slides: [{ image: `${MEDIA}/moment-touchline.jpg`, place: 'After practice' }],
    tag: 'Growth, not ranking',
    title: 'Each child on their own wheel',
    body: 'Levels and a weekly report show progress without turning siblings into rivals.',
  },
];

const FADE_EVERY_MS = 4500;

/** Photo cards that fade between places, and can play a short clip with sound on request. */
@Component({
  selector: 'fm-story-tiles',
  standalone: true,
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (story of stories(); track story.title; let s = $index) {
      <figure
        class="story"
        role="link"
        tabindex="0"
        [attr.aria-label]="story.title + '. Sign in to open the competition'"
        (mouseenter)="hovered.set(s)"
        (mouseleave)="hovered.set(-1)"
        (click)="engage.emit(story)"
        (keydown.enter)="engage.emit(story)"
        (keydown.space)="$event.preventDefault(); engage.emit(story)"
      >
        <div class="frames">
          @for (slide of story.slides; track slide.image; let i = $index) {
            <img
              [src]="slide.image"
              [alt]="i === slideFor(s, story) ? story.title + ' — ' + slide.place : ''"
              [class.on]="i === slideFor(s, story)"
              loading="lazy"
              decoding="async"
              width="900"
              height="675"
            />
          }
          <span class="place">{{ story.slides[slideFor(s, story)].place }}</span>
          @if (story.slides.length > 1) {
            <span class="dots" aria-hidden="true">
              @for (slide of story.slides; track slide.image; let i = $index) {
                <i [class.on]="i === slideFor(s, story)"></i>
              }
            </span>
          }
        </div>
        @if (story.video) {
          <span class="play" aria-hidden="true">
            <ion-icon name="play-outline" aria-hidden="true" />
            Open competition
          </span>
        }
        <figcaption>
          <span class="tag">{{ story.tag }}</span>
          <strong>{{ story.title }}</strong>
          <span>{{ story.body }}</span>
        </figcaption>
      </figure>
    }
  `,
  styles: `
    :host {
      display: grid;
      width: 100%;
      align-items: start;
      gap: 10px;
      margin-top: 8px;
    }
    figure.story {
      position: relative;
      display: grid;
      width: 100%;
      align-content: start;
      margin: 0;
      overflow: hidden;
      border-radius: 14px;
      background: var(--fm-surface, #fff);
      box-shadow: 0 8px 24px rgb(15 23 42 / 8%);
      cursor: pointer;
    }
    figure.story:focus-visible {
      outline: 2px solid var(--fm-accent, #0f766e);
      outline-offset: 3px;
    }
    .frames {
      position: relative;
      width: 100%;
      height: var(--fm-media-height, 260px);
      min-height: var(--fm-media-height, 260px);
      background: #0b1220;
    }
    .frames img {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      opacity: 0;
      transition: opacity 1.1s ease;
    }
    .frames img.on {
      opacity: 1;
    }
    .place {
      position: absolute;
      left: 12px;
      bottom: 12px;
      padding: 4px 10px;
      border-radius: 999px;
      background: rgb(15 23 42 / 62%);
      color: #fff;
      font-size: 0.74rem;
      font-weight: 700;
      backdrop-filter: blur(6px);
    }
    .dots {
      position: absolute;
      right: 12px;
      bottom: 16px;
      display: flex;
      gap: 5px;
    }
    .dots i {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: rgb(255 255 255 / 45%);
      transition: background 0.4s ease;
    }
    .dots i.on {
      background: #fff;
    }
    .play {
      position: absolute;
      top: 12px;
      right: 12px;
      z-index: 1;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 34px;
      padding: 0 12px;
      border: 1px solid rgb(255 255 255 / 40%);
      border-radius: 999px;
      background: rgb(15 23 42 / 60%);
      color: #fff;
      font-size: 0.8rem;
      font-weight: 700;
      backdrop-filter: blur(6px);
      pointer-events: none;
    }
    figcaption {
      display: grid;
      gap: 2px;
      padding: 10px 12px 12px;
    }
    figcaption span:last-child {
      color: var(--ion-color-medium);
      font-size: 0.86rem;
      line-height: 1.45;
    }
    .tag {
      justify-self: start;
      padding: 3px 8px;
      border-radius: 999px;
      background: color-mix(in srgb, #0f766e 16%, transparent);
      color: var(--fm-accent, #0f766e);
      font-size: 0.66rem;
      font-weight: 800;
      letter-spacing: 0.06em;
      text-transform: uppercase;
    }
    @media (prefers-reduced-motion: reduce) {
      .frames img {
        transition: none;
      }
    }
  `,
})
export class StoryTilesComponent {
  private readonly destroyRef = inject(DestroyRef);

  readonly stories = input.required<Story[]>();
  readonly engage = output<Story>();
  readonly hovered = signal(-1);
  /** One shared clock; each card's position is staggered so they do not change in step. */
  private readonly ticks = signal(0);

  constructor() {
    afterNextRender(() => {
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      const timer = setInterval(() => {
        if (!document.hidden) this.ticks.update((value) => value + 1);
      }, FADE_EVERY_MS);
      this.destroyRef.onDestroy(() => clearInterval(timer));
    });
  }

  slideFor(index: number, story: Story): number {
    const count = story.slides.length;
    if (count < 2) return 0;
    const held = this.frozen[index];
    if (this.hovered() === index && held !== undefined) return held;
    const position = (this.ticks() + index) % count;
    this.frozen[index] = position;
    return position;
  }

  private readonly frozen: Record<number, number> = {};
}

interface Moment {
  image: string;
  tag: string;
  title: string;
  body: string;
}

/** Photo strip: the social side of match day. */
@Component({
  selector: 'fm-landing-moments',
  standalone: true,
  imports: [SponsorShowcaseComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p class="eyebrow">Match day, shared</p>
    <h2>Every result is a moment worth sharing</h2>
    <p class="lede">
      Score from the touchline, post the full-time photo, rate the players and argue about it in
      the feed — with your team, your office or the whole town.
    </p>
    <fm-sponsor-showcase
      class="grid compact"
      label="Match day photos"
      [sponsors]="slides"
      (open)="engage.emit($event)"
    />
  `,
  styles: `
    :host {
      display: block;
      margin-top: 14px;
    }
    .eyebrow {
      margin: 0 0 4px;
      color: var(--fm-accent, #0f766e);
      font-size: 0.72rem;
      font-weight: 800;
      letter-spacing: 0.12em;
      text-transform: uppercase;
    }
    h2 {
      margin: 0;
      color: var(--fm-ink);
    }
    .lede {
      margin: 4px 0 0;
      max-width: 60ch;
      color: var(--ion-color-medium);
      line-height: 1.45;
    }
    .grid {
      display: block;
      margin-top: 8px;
    }
  `,
})
export class LandingMomentsComponent {
  readonly engage = output<MarketingPlacement>();
  readonly moments: Moment[] = [
    {
      image: `${MEDIA}/moment-fans.jpg`,
      tag: 'The feed',
      title: 'Follow it together',
      body: 'Live scores, tables and reactions land in one feed your friends already check.',
    },
    {
      image: `${MEDIA}/moment-touchline.jpg`,
      tag: 'Live scoring',
      title: 'Score from the touchline',
      body: 'Tap a player for a goal or a card. The table updates for everyone.',
    },
    {
      image: `${MEDIA}/moment-office.jpg`,
      tag: 'Workplace',
      title: 'Office five-a-side',
      body: 'Run the after-work league with fixtures, ratings and bragging rights.',
    },
    {
      image: `${MEDIA}/moment-rugby.jpg`,
      tag: 'Clubs',
      title: 'Celebrate the result',
      body: 'Post the full-time photo and let the club rate the performance.',
    },
    {
      image: `${MEDIA}/gov-cleanup.jpg`,
      tag: 'Community',
      title: 'More than sport',
      body: 'Clean-ups, reading races and school challenges, scored your way.',
    },
  ];

  readonly slides: MarketingPlacement[] = this.moments.map((moment, index) => ({
    id: `moment-${index}`,
    audience: 'general',
    slot: 'feature',
    name: moment.title,
    tagline: moment.tag,
    body: moment.body,
    cta_label: 'Sign in to join in',
    cta_url: '',
    logo_url: '',
    image_url: moment.image,
    display_order: index,
  }));
}
