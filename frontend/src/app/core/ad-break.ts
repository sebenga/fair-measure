/**
 * Pre-roll shown when someone opens a public competition.
 *
 * The break is a placeholder for a real advertiser. To swap the creatives,
 * edit `HOUSE_COMPETITION_ADS` below:
 * - Video ads last for the clip length (no fixed timer). They play once.
 * - `durationSeconds` is only for image / no-media creatives (fallback length).
 * - Visitors can leave early with Skip or Escape.
 * - `theme` picks accent colours over the video.
 * - `media` should be a video with sound (`assets/...`). Image creatives still work.
 * - `href` is the click-through. It opens in a new tab and does not dismiss
 *   the break.
 *
 * To drive this from the API later, return the same `AdCreative` shape and
 * pass it in: `<fm-ad-break [creative]="ad" />`.
 */

/** Fallback length for image / text creatives when `durationSeconds` is missing. */
export const AD_BREAK_SECONDS = 30;

export type AdHouseTheme = 'teal' | 'sky' | 'forest' | 'charcoal' | 'amber';

export interface AdImageMedia {
  type: 'image';
  src: string;
  alt: string;
}

export interface AdVideoMedia {
  type: 'video';
  src: string;
  poster?: string;
  /** Play with sound when the browser allows. Defaults to true. */
  sound?: boolean;
  /** Loop the clip. Defaults to false — the break ends when the advert ends. */
  loop?: boolean;
}

export interface AdCreative {
  id: string;
  /**
   * Seconds the break stays up for image / no-media creatives.
   * Video creatives ignore this and use the clip's real length.
   */
  durationSeconds?: number;
  /** Small label, usually "Advertisement". */
  label: string;
  sponsor: string;
  title: string;
  message: string;
  highlights?: readonly string[];
  /** Click-through. Opens in a new tab and does not end the break. */
  href?: string;
  ctaLabel?: string;
  /** Accent colour when rendering over house video. */
  theme?: AdHouseTheme;
  media?: AdImageMedia | AdVideoMedia;
}

const HOUSE_HREF = 'https://fair-measure.com/';
const HOUSE_CTA = 'fair-measure.com';
/** Bundled house spot with AAC audio — loops for the break length. */
const HOUSE_VIDEO = 'assets/landing/hero-loop.mp4';
const HOUSE_POSTER = 'assets/landing/hero.jpg';

function houseVideo(poster = HOUSE_POSTER): AdVideoMedia {
  return {
    type: 'video',
    src: HOUSE_VIDEO,
    poster,
    sound: true,
    loop: false,
  };
}

/**
 * Rotating Fair Measure house ads. Each public competition open picks the next
 * one. Swap `media.src` for a real advertiser spot when ready.
 */
export const HOUSE_COMPETITION_ADS: readonly AdCreative[] = [
  {
    id: 'fair-measure-open',
    label: 'Advertisement',
    sponsor: 'Fair Measure',
    theme: 'teal',
    title: 'Every point, counted in the open.',
    message:
      'Custom scoring, live results, league tables and a feed. Build any competition you can describe — then run it.',
    highlights: ['Live results', 'League tables', 'Your own rules'],
    href: HOUSE_HREF,
    ctaLabel: HOUSE_CTA,
    media: houseVideo('assets/landing/hero.jpg'),
  },
  {
    id: 'fair-measure-build',
    label: 'Advertisement',
    sponsor: 'Fair Measure',
    theme: 'sky',
    title: 'Build the league you already run.',
    message:
      'From school derbies to club cups — set the structure once, invite the people who matter, and keep every result in one place.',
    highlights: ['Any format', 'Invite-only or public', 'Mobile ready'],
    href: HOUSE_HREF,
    ctaLabel: HOUSE_CTA,
    media: houseVideo('assets/landing/moment-touchline.jpg'),
  },
  {
    id: 'fair-measure-live',
    label: 'Advertisement',
    sponsor: 'Fair Measure',
    theme: 'forest',
    title: 'Standings that move with the match.',
    message:
      'Scores land. Tables shift. The feed catches up. Spectators and players see the same numbers at the same time.',
    highlights: ['Live tables', 'Match feed', 'Shared truth'],
    href: HOUSE_HREF,
    ctaLabel: HOUSE_CTA,
    media: houseVideo('assets/landing/moment-rugby.jpg'),
  },
  {
    id: 'fair-measure-rules',
    label: 'Advertisement',
    sponsor: 'Fair Measure',
    theme: 'charcoal',
    title: 'Score your way. Keep it fair.',
    message:
      'Named milestones, custom categories, voting when you need it. Your rules stay visible so nobody argues the sheet.',
    highlights: ['Custom points', 'Milestones', 'Clear audit'],
    href: HOUSE_HREF,
    ctaLabel: HOUSE_CTA,
    media: houseVideo('assets/landing/moment-office.jpg'),
  },
  {
    id: 'fair-measure-community',
    label: 'Advertisement',
    sponsor: 'Fair Measure',
    theme: 'amber',
    title: 'One home for every competition.',
    message:
      'Discover public leagues, follow the ones you care about, and bring sponsors into the room without losing the sport.',
    highlights: ['Public comps', 'Sponsors', 'One brand'],
    href: HOUSE_HREF,
    ctaLabel: HOUSE_CTA,
    media: houseVideo('assets/landing/moment-fans.jpg'),
  },
];

/** Default house ad (first in the rotating pool). */
export const HOUSE_COMPETITION_AD: AdCreative = HOUSE_COMPETITION_ADS[0];

let nextHouseAdIndex = 0;

/** The creative played on public competition pages — next Fair Measure placeholder in rotation. */
export function competitionAdCreative(): AdCreative {
  const pool = HOUSE_COMPETITION_ADS;
  if (pool.length === 0) return HOUSE_COMPETITION_AD;
  const creative = pool[nextHouseAdIndex % pool.length];
  nextHouseAdIndex += 1;
  return creative;
}

/** Test helper: put the rotator back on the first creative. */
export function resetCompetitionAdRotation(): void {
  nextHouseAdIndex = 0;
}

/**
 * Usable duration for image / text creatives.
 * Video breaks use the clip length in the player instead.
 */
export function adDurationSeconds(creative: AdCreative): number {
  const value = Number(creative.durationSeconds);
  if (!Number.isFinite(value) || value < 1) return AD_BREAK_SECONDS;
  return Math.round(value);
}

/** True when the break should follow the video clip instead of a fixed timer. */
export function adFollowsMedia(creative: AdCreative): boolean {
  return creative.media?.type === 'video';
}

/** `90` → `1:30`. The clock never goes negative. */
export function formatAdCountdown(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(safe / 60);
  const rest = safe % 60;
  return `${minutes}:${rest.toString().padStart(2, '0')}`;
}

/**
 * One pre-roll per opening of a competition page.
 *
 * `start` marks the opening created with the route (ngOnInit). The first
 * `enter` (Ionic's ionViewWillEnter) is that same opening. Each later `enter`
 * is a new opening, so coming back plays the ad again. Refreshes call
 * `consider` again and do not restart a break that already started or finished.
 * Private competitions skip the break for that opening.
 */
export class AdBreakGate {
  private visit = 0;
  private decidedFor = -1;
  private ionicEntries = 0;
  private phase: 'waiting' | 'playing' | 'clear' = 'waiting';

  /** Id of the current opening. Changes when the visitor opens the page again. */
  get opening(): number {
    return this.visit;
  }

  get show(): boolean {
    return this.phase === 'playing';
  }

  start(): void {
    this.activate(1);
  }

  enter(): void {
    this.ionicEntries += 1;
    if (this.ionicEntries === 1) {
      if (this.visit === 0) this.activate(1);
      return;
    }
    this.activate(this.visit + 1);
  }

  leave(): void {
    if (this.phase === 'playing') this.phase = 'waiting';
  }

  /** `isPublic` is false for a private competition, which never plays the ad. */
  consider(isPublic: boolean): void {
    if (this.visit === 0 || this.decidedFor === this.visit) return;
    this.decidedFor = this.visit;
    this.phase = isPublic ? 'playing' : 'clear';
  }

  complete(): void {
    if (this.phase === 'playing') this.phase = 'clear';
  }

  private activate(visit: number): void {
    this.visit = visit;
    this.phase = 'waiting';
  }
}
