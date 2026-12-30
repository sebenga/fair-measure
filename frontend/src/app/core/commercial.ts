/**
 * What running a competition costs and earns on Fair Measure, for organisers.
 *
 * These are the proposed commercial terms. The rand amounts are starting points
 * that have not been tested, so the page presents them as proposed and nothing
 * here drives billing. Change the figures in this file only.
 */

export const COMMERCIAL = {
  lastUpdated: '30 December 2026',
  /** The share of a sponsorship Fair Measure keeps, live from the first day. */
  sponsorshipCommission: 35,
  /** What the organiser keeps from paid streams and from fan tips. */
  organiserStreamShare: 60,
  organiserTipShare: 60,
  /** What the organiser keeps from ad income on a competition's pages. */
  organiserAdShare: 50,
  /**
   * Paystack test amounts for visibility upgrades (ZAR cents).
   * Server settings can override; keep these in sync as the SPA fallback copy.
   */
  payments: {
    gateway: 'paystack' as const,
    currency: 'ZAR',
    privateCents: 9900,
    landingCents: 14900,
  },
};

export function randAmount(cents: number): string {
  return `R${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;
}

/** Whole rands with a thousands separator, as the public pages write them. */
export function randWhole(amount: number): string {
  return `R${Math.round(amount).toLocaleString('en-ZA').replace(/\u00a0/g, ',')}`;
}

export interface CommercialPoint {
  title: string;
  text: string;
}

const SPONSOR_KEEP = 100 - COMMERCIAL.sponsorshipCommission;

/** The three things an organiser should know before creating a competition. */
export const COMMERCIAL_KEY_POINTS: CommercialPoint[] = [
  {
    title: 'Free until you earn',
    text: 'A competition stays free to create and run until it starts making revenue.',
  },
  {
    title: 'Sponsorship carries a commission now',
    text: `The marketing marketplace is live. You keep ${SPONSOR_KEEP}% of every sponsorship arranged through it, and Fair Measure keeps ${COMMERCIAL.sponsorshipCommission}%.`,
  },
  {
    title: 'Notice before paid plans',
    text: 'You get 2–3 months’ notice before platform plans change, and a season already running finishes on its old terms.',
  },
];

export interface CommercialPlan {
  name: string;
  price: string;
}

export const COMMERCIAL_FREE_TIER = {
  name: 'Free',
  price: 'R0',
  detail: 'One small competition for everyone: up to 8 teams and 40 players. Profiles stay free forever.',
};

export const COMMERCIAL_PLANS: CommercialPlan[] = [
  { name: 'Tournament pass', price: 'R199, R349 or R499' },
  { name: 'Community', price: 'R79 a month' },
  { name: 'Club', price: 'R249 a month' },
  { name: 'School', price: 'R3,500 a year, or R875 a term' },
  { name: 'Province', price: 'From R25,000 a year' },
  { name: 'Corporate', price: 'R25,000 a year' },
  { name: 'Government', price: 'R25,000 a year' },
];

export interface CommercialSplit {
  source: string;
  organiser: string;
  fairMeasure: string;
}

export const COMMERCIAL_SPLITS: CommercialSplit[] = [
  {
    source: 'Sponsorships',
    organiser: `${SPONSOR_KEEP}%`,
    fairMeasure: `${COMMERCIAL.sponsorshipCommission}%`,
  },
  { source: 'Entry fees and tickets', organiser: 'The rest', fairMeasure: '5% + R3' },
  {
    source: 'Ad income on a competition’s pages',
    organiser: `${COMMERCIAL.organiserAdShare}%`,
    fairMeasure: `${100 - COMMERCIAL.organiserAdShare}%`,
  },
  {
    source: 'Paid streams',
    organiser: `${COMMERCIAL.organiserStreamShare}%`,
    fairMeasure: `${100 - COMMERCIAL.organiserStreamShare}%`,
  },
  {
    source: 'Fan tips',
    organiser: `${COMMERCIAL.organiserTipShare}%`,
    fairMeasure: `${100 - COMMERCIAL.organiserTipShare}%`,
  },
];

export interface CommercialLine {
  label: string;
  amount: string;
  total?: boolean;
}

const SCHOOL_SPONSORS = 11500;
const SCHOOL_PLAN = 3500;
const SCHOOL_COMMISSION = Math.round((SCHOOL_SPONSORS * COMMERCIAL.sponsorshipCommission) / 100);
const SCHOOL_KEEPS = SCHOOL_SPONSORS - SCHOOL_COMMISSION - SCHOOL_PLAN;

/** A school whose sponsors cover its plan, at the live sponsorship commission. */
export const COMMERCIAL_EXAMPLE: CommercialLine[] = [
  { label: 'Sponsors pay', amount: randWhole(SCHOOL_SPONSORS) },
  {
    label: `Fair Measure commission (${COMMERCIAL.sponsorshipCommission}%)`,
    amount: `− ${randWhole(SCHOOL_COMMISSION)}`,
  },
  { label: 'School plan for the year', amount: `− ${randWhole(SCHOOL_PLAN)}` },
  { label: 'The school keeps', amount: randWhole(SCHOOL_KEEPS), total: true },
];

/** Home-page cards: what the organiser keeps from each way a competition earns. */
export const COMMERCIAL_HOME_WAYS: Array<{ figure: string; title: string; text: string }> = [
  {
    figure: `${SPONSOR_KEEP}%`,
    title: 'Sponsors',
    text: `You keep ${SPONSOR_KEEP}% of every sponsorship arranged through the marketplace. Fair Measure keeps ${COMMERCIAL.sponsorshipCommission}%.`,
  },
  {
    figure: 'R92',
    title: 'Entry fees and tickets',
    text: 'On a R100 ticket you keep R92. Fair Measure keeps 5% plus R3 on each sale, and the rest is yours.',
  },
  {
    figure: `${COMMERCIAL.organiserStreamShare}%`,
    title: 'Fans',
    text: `You keep ${COMMERCIAL.organiserStreamShare}% of paid live streams and of fan tips. Ad income on your pages is shared ${COMMERCIAL.organiserAdShare}/${100 - COMMERCIAL.organiserAdShare}.`,
  },
];

export const COMMERCIAL_MOVING: CommercialPoint[] = [
  { title: 'Notice', text: '2–3 months before paid plans begin.' },
  { title: 'Running seasons', text: 'A season already under way stays on the old terms until it ends.' },
  { title: 'Founding members', text: '50% off for the first 12 paid months.' },
];

export const COMMERCIAL_PAYOUTS: CommercialPoint[] = [
  { title: 'How often', text: 'Every 14 days.' },
  { title: 'Minimum payout', text: 'R250.' },
  { title: 'Before the first payout', text: 'A FICA identity check on the organiser.' },
];
