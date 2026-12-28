import { addIcons } from 'ionicons';
import {
  addOutline,
  compassOutline,
  printOutline,
  linkOutline,
  flagOutline,
  basketOutline,
  bicycleOutline,
  busOutline,
  callOutline,
  closeCircleOutline,
  closeOutline,
  createOutline,
  documentTextOutline,
  easelOutline,
  eyeOutline,
  fastFoodOutline,
  flashOutline,
  handLeftOutline,
  languageOutline,
  lockClosedOutline,
  notificationsOutline,
  pencilOutline,
  phonePortraitOutline,
  schoolOutline,
  shareSocialOutline,
  shirtOutline,
  timeOutline,
  walletOutline,
  waterOutline,
  pawOutline,
  rocketOutline,
  musicalNotesOutline,
  archiveOutline,
  trashOutline,
  bagHandleOutline,
  bedOutline,
  bookOutline,
  calendarOutline,
  cashOutline,
  checkmarkCircle,
  checkmarkCircleOutline,
  copyOutline,
  ellipseOutline,
  exitOutline,
  flameOutline,
  footballOutline,
  gameControllerOutline,
  giftOutline,
  happyOutline,
  heartOutline,
  homeOutline,
  hourglassOutline,
  leafOutline,
  listOutline,
  medalOutline,
  peopleOutline,
  restaurantOutline,
  ribbonOutline,
  shieldCheckmarkOutline,
  sparklesOutline,
  starOutline,
  sunnyOutline,
  trophyOutline,
} from 'ionicons/icons';

/** Colour and icon for each measure group, taken from the app palette. */
export interface KidsCategoryLook {
  label: string;
  icon: string;
  color: string;
}

const CATEGORY_LOOKS: Record<string, KidsCategoryLook> = {
  chores: { label: 'Chores', icon: 'bed-outline', color: 'var(--ion-color-success)' },
  education: { label: 'Education', icon: 'book-outline', color: 'var(--ion-color-secondary)' },
  sport: { label: 'Extra-mural activities', icon: 'football-outline', color: 'var(--ion-color-warning)' },
  character: { label: 'Character', icon: 'heart-outline', color: 'var(--ion-color-tertiary)' },
  learning: { label: 'Learning', icon: 'book-outline', color: '#2563eb' },
  attendance: { label: 'Attendance & readiness', icon: 'time-outline', color: '#0d9488' },
  extra_mural: { label: 'Extra-mural & physical', icon: 'football-outline', color: '#ea580c' },
  leadership: { label: 'Leadership & service', icon: 'people-outline', color: '#7c3aed' },
  social: { label: 'Social & emotional', icon: 'heart-outline', color: '#db2777' },
  life_skills: { label: 'Life skills & future', icon: 'compass-outline', color: '#65a30d' },
};

const OTHER_LOOK: KidsCategoryLook = {
  label: 'Other',
  icon: 'sparkles-outline',
  color: 'var(--ion-color-medium)',
};

function titleizeCategoryKey(key: string): string {
  const cleaned = key.replace(/[-_]+/g, ' ').trim();
  if (!cleaned) return 'Other';
  return cleaned.replace(/\b\w/g, (char) => char.toUpperCase());
}

export function kidsCategoryLook(key: string | null | undefined): KidsCategoryLook {
  const k = key ?? '';
  if (CATEGORY_LOOKS[k]) return CATEGORY_LOOKS[k];
  if (!k || k === 'other') return OTHER_LOOK;
  return {
    label: titleizeCategoryKey(k),
    icon: OTHER_LOOK.icon,
    color: OTHER_LOOK.color,
  };
}

const REWARD_ICONS: Record<string, string> = {
  screen_time: 'game-controller-outline',
  supper: 'restaurant-outline',
  outing: 'sunny-outline',
  rand: 'cash-outline',
};

export function kidsRewardIcon(kind: string | null | undefined): string {
  return REWARD_ICONS[kind ?? ''] ?? 'gift-outline';
}

/** Up to two initials for a child's avatar. */
export function kidsInitials(name: string): string {
  return (name || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

/** Whole numbers stay whole: "23" rather than "23.00". */
export function kidsPoints(value: string | number | null | undefined): string {
  const number = Number(value ?? 0);
  if (!Number.isFinite(number)) return '0';
  return Number.isInteger(number) ? String(number) : number.toFixed(1);
}

export const KIDS_BANDS = [
  { key: 'sprout', label: 'Sprout', ages: '4–6' },
  { key: 'explorer', label: 'Explorer', ages: '7–10' },
  { key: 'trailblazer', label: 'Trailblazer', ages: '11–13' },
  { key: 'senior', label: 'Senior', ages: '14–17' },
];

export const KIDS_FREQUENCIES: Record<string, string> = {
  daily: 'Daily',
  school_days: 'School days',
  weekends: 'Weekends',
  term_time: 'Term time',
  weekly: 'Weekly',
  each: 'Each time',
  once: 'Once',
  holidays: 'School holidays',
};

export const KIDS_TIERS = [
  { key: 'quick', label: 'Quick', min: 1, max: 2, effort: 'Under 5 minutes' },
  { key: 'small', label: 'Small', min: 3, max: 5, effort: '5 to 15 minutes' },
  { key: 'medium', label: 'Medium', min: 6, max: 8, effort: '15 to 30 minutes' },
  { key: 'big', label: 'Big', min: 9, max: 15, effort: '30 minutes or more' },
  { key: 'outcome', label: 'Outcome', min: 10, max: 15, effort: 'Test, project or report' },
];

/** Picture PIN: each picture stands for one digit. */
export const KIDS_PICTURES = [
  { digit: '1', icon: 'paw-outline', label: 'Paw' },
  { digit: '2', icon: 'sunny-outline', label: 'Sun' },
  { digit: '3', icon: 'heart-outline', label: 'Heart' },
  { digit: '4', icon: 'star-outline', label: 'Star' },
  { digit: '5', icon: 'football-outline', label: 'Ball' },
  { digit: '6', icon: 'leaf-outline', label: 'Leaf' },
  { digit: '7', icon: 'rocket-outline', label: 'Rocket' },
  { digit: '8', icon: 'musical-notes-outline', label: 'Music' },
  { digit: '9', icon: 'happy-outline', label: 'Smile' },
];

export function kidsChildLabel(name: string, label?: string | null): string {
  const words = (label || name || '').trim().split(/\s+/);
  if (words.length <= 3) return words.join(' ');
  const short = words.slice(0, 3);
  const dangling = new Set(['a', 'an', 'the', 'to', 'for', 'of', 'with', 'and', 'or', 'your', 'my', 'in', 'on']);
  while (short.length > 1 && dangling.has(short[short.length - 1].toLowerCase())) short.pop();
  return short.join(' ');
}

/** "about 2 weeks of points" for a reward priced against a weekly income. */
export function kidsWeeksLine(cost: string | number, income: string | number | undefined): string {
  const weekly = Number(income || 0);
  const price = Number(cost || 0);
  if (weekly <= 0 || price <= 0) return '';
  const weeks = price / weekly;
  if (weeks < 0.75) {
    const days = Math.max(1, Math.round(weeks * 7));
    return `about ${days} day${days === 1 ? '' : 's'} of points`;
  }
  const rounded = Math.max(1, Math.round(weeks));
  return `about ${rounded} week${rounded === 1 ? '' : 's'} of points`;
}

export function kidsTimeAgo(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

export function kidsOrdinal(n: number): string {
  const suffix = n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th';
  return `${n}${suffix}`;
}

/** Field-level messages from the API's error envelope. */
export function kidsFieldErrors(error: unknown): Record<string, string> {
  const detail = (error as { error?: { error?: { detail?: unknown } } })?.error?.error?.detail;
  const out: Record<string, string> = {};
  if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return out;
  for (const [key, value] of Object.entries(detail as Record<string, unknown>)) {
    const text = Array.isArray(value) ? value[0] : value;
    if (typeof text === 'string') out[key] = text;
  }
  return out;
}

let registered = false;

/** Icons the Kids screens use that the app shell does not already register. */
export function registerKidsIcons(): void {
  if (registered) return;
  registered = true;
  addIcons({
    addOutline,
    compassOutline,
    printOutline,
    linkOutline,
    flagOutline,
    basketOutline,
    bicycleOutline,
    busOutline,
    callOutline,
    closeCircleOutline,
    closeOutline,
    createOutline,
    documentTextOutline,
    easelOutline,
    eyeOutline,
    fastFoodOutline,
    flashOutline,
    handLeftOutline,
    languageOutline,
    lockClosedOutline,
    notificationsOutline,
    pencilOutline,
    phonePortraitOutline,
    schoolOutline,
    shareSocialOutline,
    shirtOutline,
    timeOutline,
    walletOutline,
    waterOutline,
    pawOutline,
    rocketOutline,
    musicalNotesOutline,
    archiveOutline,
  trashOutline,
    bagHandleOutline,
    bedOutline,
    bookOutline,
    calendarOutline,
    cashOutline,
    checkmarkCircle,
    checkmarkCircleOutline,
    copyOutline,
    ellipseOutline,
    exitOutline,
    flameOutline,
    footballOutline,
    gameControllerOutline,
    giftOutline,
    happyOutline,
    heartOutline,
    homeOutline,
    hourglassOutline,
    leafOutline,
    listOutline,
    medalOutline,
    peopleOutline,
    restaurantOutline,
    ribbonOutline,
    shieldCheckmarkOutline,
    sparklesOutline,
    starOutline,
    sunnyOutline,
    trophyOutline,
  });
}
