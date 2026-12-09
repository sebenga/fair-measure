import { addIcons } from 'ionicons';
import {
  archiveOutline,
  bagHandleOutline,
  bedOutline,
  bookOutline,
  cashOutline,
  checkmarkCircle,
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
  sport: { label: 'Sport', icon: 'football-outline', color: 'var(--ion-color-warning)' },
  character: { label: 'Character', icon: 'heart-outline', color: 'var(--ion-color-tertiary)' },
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

let registered = false;

/** Icons the Kids screens use that the app shell does not already register. */
export function registerKidsIcons(): void {
  if (registered) return;
  registered = true;
  addIcons({
    archiveOutline,
    bagHandleOutline,
    bedOutline,
    bookOutline,
    cashOutline,
    checkmarkCircle,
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
    restaurantOutline,
    ribbonOutline,
    shieldCheckmarkOutline,
    sparklesOutline,
    starOutline,
    sunnyOutline,
    trophyOutline,
  });
}
