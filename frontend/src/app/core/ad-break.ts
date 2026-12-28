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
  /**
   * `story` = vertical 9:16 clip (contain + letterbox). Default landscape uses cover.
   */
  format?: 'landscape' | 'story';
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

/** Matches the print poster CTA — free to browse, free to start. */
const HOUSE_HREF = 'https://fair-measure.com/login';
const HOUSE_CTA = 'Scan to sign in';
/**
 * Fair Measure house spot for competition ad breaks and other advert areas.
 * Bundled under assets/marketing — plays once with sound when the browser allows.
 */
const HOUSE_VIDEO = 'assets/marketing/fair-measure-video-ad.mp4';
/** Vertical story-format house spots (9:16). */
const HOUSE_STORY_VIDEO = 'assets/marketing/fair-measure-story-ad.mp4';
const HOUSE_STORY_VIDEO_3 = 'assets/marketing/fair-measure-story-ad3.mp4';
const HOUSE_POSTER = 'assets/landing/hero.jpg';
/** Print / share poster art — used as the video poster frame. */
const MARKETING_POSTER = 'assets/marketing/fair-measure-poster.jpg';
/** Home scene with family audio — used only on Kids boards. */
const FAMILY_VIDEO = 'assets/landing/family-loop.mp4';
const FAMILY_POSTER = 'assets/landing/family-poster.jpg';

function houseVideo(poster = HOUSE_POSTER): AdVideoMedia {
  return {
    type: 'video',
    src: HOUSE_VIDEO,
    poster,
    sound: true,
    loop: false,
  };
}

function houseStoryVideo(
  src = HOUSE_STORY_VIDEO_3,
  poster = MARKETING_POSTER,
): AdVideoMedia {
  return {
    type: 'video',
    src,
    poster,
    sound: true,
    loop: false,
    format: 'story',
  };
}

function familyVideo(): AdVideoMedia {
  return {
    type: 'video',
    src: FAMILY_VIDEO,
    poster: FAMILY_POSTER,
    sound: true,
    loop: false,
  };
}

/**
 * Rotating Fair Measure house ads — copy and CTAs match the marketing poster.
 * Each public competition open picks the next one.
 */
export const HOUSE_COMPETITION_ADS: readonly AdCreative[] = [
  {
    id: 'fair-measure-story-3',
    label: 'Advertisement',
    sponsor: 'Fair Measure',
    theme: 'teal',
    title: 'Fair Measure',
    message: 'Build any competition you can describe — then run it.',
    href: HOUSE_HREF,
    ctaLabel: HOUSE_CTA,
    media: houseStoryVideo(HOUSE_STORY_VIDEO_3),
  },
  {
    id: 'fair-measure-story',
    label: 'Advertisement',
    sponsor: 'Fair Measure',
    theme: 'sky',
    title: 'Fair Measure',
    message: 'Custom scoring, live results, league tables and a feed to share every moment.',
    href: HOUSE_HREF,
    ctaLabel: HOUSE_CTA,
    media: houseStoryVideo(HOUSE_STORY_VIDEO),
  },
  {
    id: 'fair-measure-open',
    label: 'Advertisement',
    sponsor: 'Fair Measure',
    theme: 'teal',
    title: 'Build any competition you can describe — then run it.',
    message:
      'Custom scoring, live results, league tables and a feed to share every moment. Free to browse. Free to start.',
    highlights: ['Your rules', 'Live results', 'Share the feed'],
    href: HOUSE_HREF,
    ctaLabel: HOUSE_CTA,
    media: houseVideo(MARKETING_POSTER),
  },
  {
    id: 'fair-measure-competitions',
    label: 'Advertisement',
    sponsor: 'Fair Measure',
    theme: 'sky',
    title: 'Run your own competitions.',
    message:
      'Leagues, cups and points boards with the scoring rules you choose. Free for community leagues.',
    highlights: ['Leagues & cups', 'Custom scoring', 'Community free'],
    href: HOUSE_HREF,
    ctaLabel: HOUSE_CTA,
    media: houseVideo('assets/landing/moment-touchline.jpg'),
  },
  {
    id: 'fair-measure-workplace',
    label: 'Advertisement',
    sponsor: 'Fair Measure',
    theme: 'charcoal',
    title: 'Workplace KPI challenges.',
    message:
      'Staff KPI scoring and the Clean & Proud challenge, with points, milestones and badges to aim for.',
    highlights: ['Staff KPIs', 'Clean & Proud', 'Milestones'],
    href: HOUSE_HREF,
    ctaLabel: HOUSE_CTA,
    media: houseVideo('assets/landing/moment-office.jpg'),
  },
  {
    id: 'fair-measure-scouting',
    label: 'Advertisement',
    sponsor: 'Fair Measure',
    theme: 'forest',
    title: 'Scouting profiles.',
    message:
      'Talent profiles, ratings, shortlists and scout requests, with guardian consent for players under 18.',
    highlights: ['Profiles', 'Shortlists', 'Guardian consent'],
    href: HOUSE_HREF,
    ctaLabel: HOUSE_CTA,
    media: houseVideo('assets/landing/moment-rugby.jpg'),
  },
  {
    id: 'fair-measure-football',
    label: 'Advertisement',
    sponsor: 'Fair Measure',
    theme: 'amber',
    title: 'Football updates.',
    message:
      'Betway Premiership, Premier League and leagues across Africa and the world: fixtures, scores and tables.',
    highlights: ['Fixtures', 'Live scores', 'Tables'],
    href: HOUSE_HREF,
    ctaLabel: HOUSE_CTA,
    media: houseVideo('assets/landing/moment-fans.jpg'),
  },
  {
    id: 'fair-measure-live',
    label: 'Advertisement',
    sponsor: 'Fair Measure',
    theme: 'teal',
    title: 'Live results & feed.',
    message:
      'Follow leagues and clubs for kick-off, goal and full-time updates, plus photos and the conversation.',
    highlights: ['Kick-off', 'Goals', 'Full-time feed'],
    href: HOUSE_HREF,
    ctaLabel: HOUSE_CTA,
    media: houseVideo(HOUSE_POSTER),
  },
];

/** Default house ad (first in the rotating pool). */
export const HOUSE_COMPETITION_AD: AdCreative = HOUSE_COMPETITION_ADS[0];

let nextHouseAdIndex = 0;

/** Age bands for Kids house ads — matches `kids_ad_bands` from the API. */
export type KidsAdBand = 'early' | 'middle' | 'teen' | 'general';

const KIDS_BAND_ORDER: readonly KidsAdBand[] = ['early', 'middle', 'teen'];

/**
 * Kids house ads by age band. A public family board picks a band at random among
 * those present on the board, then rotates within that band's pool.
 */
export const HOUSE_KIDS_ADS: Readonly<Record<KidsAdBand, readonly AdCreative[]>> = {
  early: [
    {
      id: 'kids-early-grow',
      label: 'Advertisement',
      sponsor: 'Fair Measure Kids',
      theme: 'forest',
      title: 'Little steps, counted kindly.',
      message:
        'Fair Measure Kids turns everyday effort into stars — make the bed, share a story, grow at your own pace.',
      highlights: ['Own pace', 'Kind rewards', 'Family board'],
      href: HOUSE_HREF,
      ctaLabel: HOUSE_CTA,
      media: familyVideo(),
    },
    {
      id: 'kids-early-outdoor',
      label: 'Advertisement',
      sponsor: 'Fair Measure Kids',
      theme: 'amber',
      title: 'Sunshine, stories and small wins.',
      message:
        'Tick outdoor play and reading together. Points become rewards parents approve — never a race between siblings.',
      highlights: ['Play outside', 'Read together', 'Parent approve'],
      href: HOUSE_HREF,
      ctaLabel: HOUSE_CTA,
      media: familyVideo(),
    },
  ],
  middle: [
    {
      id: 'kids-middle-balance',
      label: 'Advertisement',
      sponsor: 'Fair Measure Kids',
      theme: 'teal',
      title: 'Chores, school and character — your own wheel.',
      message:
        'Fair Measure Kids shows how each child grows across chores, education, extra-mural activities and character. One wheel, no rankings.',
      highlights: ['Growth wheel', 'Weekly goals', 'Badges'],
      href: HOUSE_HREF,
      ctaLabel: HOUSE_CTA,
      media: familyVideo(),
    },
    {
      id: 'kids-middle-effort',
      label: 'Advertisement',
      sponsor: 'Fair Measure Kids',
      theme: 'sky',
      title: 'Effort that adds up at home.',
      message:
        'Homework done, practice finished, kindness noticed. Tick measures, earn points, redeem rewards your family chose.',
      highlights: ['Tasks', 'Points', 'Rewards shop'],
      href: HOUSE_HREF,
      ctaLabel: HOUSE_CTA,
      media: familyVideo(),
    },
  ],
  teen: [
    {
      id: 'kids-teen-own-pace',
      label: 'Advertisement',
      sponsor: 'Fair Measure Kids',
      theme: 'charcoal',
      title: 'Your goals. Your level. Your rewards.',
      message:
        'Fair Measure Kids keeps teens moving toward their own next level — exams, practice, character — without ranking siblings.',
      highlights: ['Levels', 'Exam bands', 'Own next step'],
      href: HOUSE_HREF,
      ctaLabel: HOUSE_CTA,
      media: familyVideo(),
    },
    {
      id: 'kids-teen-character',
      label: 'Advertisement',
      sponsor: 'Fair Measure Kids',
      theme: 'teal',
      title: 'Character counts as much as marks.',
      message:
        'Ubuntu moments, honesty and respect earn points alongside school and sport. Spend them on rewards the family trusts.',
      highlights: ['Character', 'School', 'Trusted rewards'],
      href: HOUSE_HREF,
      ctaLabel: HOUSE_CTA,
      media: familyVideo(),
    },
  ],
  general: [
    {
      id: 'kids-general-family',
      label: 'Advertisement',
      sponsor: 'Fair Measure Kids',
      theme: 'forest',
      title: 'Fair Measure Kids.',
      message:
        'Family boards for chores, school, extra-mural activities and character. Kids tick, parents approve, points become rewards.',
      highlights: ['Family boards', 'Parent approve', 'Rewards'],
      href: HOUSE_HREF,
      ctaLabel: HOUSE_CTA,
      media: familyVideo(),
    },
  ],
};

const nextKidsAdIndexByBand: Record<KidsAdBand, number> = {
  early: 0,
  middle: 0,
  teen: 0,
  general: 0,
};

/** The creative played on public competition pages — next Fair Measure placeholder in rotation. */
export function competitionAdCreative(): AdCreative {
  const pool = HOUSE_COMPETITION_ADS;
  if (pool.length === 0) return HOUSE_COMPETITION_AD;
  const creative = pool[nextHouseAdIndex % pool.length];
  nextHouseAdIndex += 1;
  return creative;
}

/**
 * Creative for a public Kids board. Picks one of the age bands present at random,
 * then the next creative in that band's pool. With no usable bands, uses `general`.
 */
export function kidsCompetitionAdCreative(
  bands: readonly string[],
  random: () => number = Math.random,
): AdCreative {
  const present = KIDS_BAND_ORDER.filter((band) => bands.includes(band));
  const band: KidsAdBand =
    present.length > 0 ? present[Math.floor(random() * present.length) % present.length] : 'general';
  const pool = HOUSE_KIDS_ADS[band];
  if (!pool.length) return HOUSE_KIDS_ADS.general[0];
  const index = nextKidsAdIndexByBand[band] % pool.length;
  nextKidsAdIndexByBand[band] = index + 1;
  return pool[index];
}

/** Test helper: put the rotator back on the first creative. */
export function resetCompetitionAdRotation(): void {
  nextHouseAdIndex = 0;
  nextKidsAdIndexByBand.early = 0;
  nextKidsAdIndexByBand.middle = 0;
  nextKidsAdIndexByBand.teen = 0;
  nextKidsAdIndexByBand.general = 0;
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
 * Pass false (or call `dismiss`) for private boards and for anyone who already
 * belongs to the competition — owners and members never see the pre-roll.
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

  /**
   * `play` is true only for a public competition opened by someone who is not
   * a member. Private boards and member visits stay clear.
   */
  consider(play: boolean): void {
    if (this.visit === 0 || this.decidedFor === this.visit) return;
    this.decidedFor = this.visit;
    this.phase = play ? 'playing' : 'clear';
  }

  /** Drop a break that started before membership was known. Clears timers via unmount. */
  dismiss(): void {
    if (this.visit === 0) return;
    this.decidedFor = this.visit;
    this.phase = 'clear';
  }

  complete(): void {
    if (this.phase === 'playing') this.phase = 'clear';
  }

  private activate(visit: number): void {
    this.visit = visit;
    this.phase = 'waiting';
  }
}
