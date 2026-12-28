import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';

import { type KidsLanguage, type KidsString, kidsText } from '../../core/kids-i18n';
import type { KidsDashboard } from '../../core/kids.models';
import { kidsInitials, kidsPoints, registerKidsIcons } from '../../core/kids-ui';
import { KidsGrowthWheelComponent } from './kids-growth-wheel.component';

const RING_RADIUS = 26;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

/**
 * One child's progress as diagrams: level bar, streak, weekly goal ring, growth wheel
 * and badges. Every figure is measured against the child's own next step, so several
 * of these side by side never read as a league table.
 */
@Component({
  selector: 'fm-kids-child-card',
  standalone: true,
  imports: [IonIcon, KidsGrowthWheelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let kid = child();
    <section class="hero" [attr.aria-label]="kid.name + ' progress'">
      <span class="stripes" aria-hidden="true"></span>
      <div class="who">
        <span class="avatar" aria-hidden="true">{{ initials() }}</span>
        <div class="names">
          <h2>{{ kid.name }}</h2>
          @if (started()) {
            <span class="level">
              <ion-icon name="ribbon-outline" aria-hidden="true" />
              {{ kid.level.label }} · {{ t('level') }} {{ kid.level_progress.number }}
            </span>
          } @else if (about()) {
            <span class="level">{{ about() }}</span>
          }
        </div>
        @if (started()) {
          <div class="balance">
            <strong>{{ points(kid.balance) }}</strong>
            <span>{{ own() ? t('points') : 'pts to spend' }}</span>
          </div>
        }
      </div>
      @if (started()) {
        <div class="climb">
          <div
            class="bar"
            role="progressbar"
            aria-valuemin="0"
            aria-valuemax="100"
            [attr.aria-valuenow]="levelPercent()"
            [attr.aria-label]="levelLine()"
          >
            @if (levelPercent() > 0) {
              <span [style.width.%]="levelPercent()"></span>
            }
          </div>
          <p>{{ levelLine() }}</p>
        </div>
      }
    </section>

    <div class="body" [class.compact]="compact()">
      @if (started()) {
        <div class="tiles" [class.single]="goalTarget() <= 0">
          <div class="tile fm-card">
            <span class="badge flame"><ion-icon name="flame-outline" aria-hidden="true" /></span>
            <div>
              <strong>{{ kid.streak_days }} {{ t('streak') }}</strong>
              <small>{{ streakLine() }}</small>
            </div>
          </div>
          @if (goalTarget() > 0) {
            <div class="tile fm-card">
              <svg class="ring" viewBox="0 0 64 64" aria-hidden="true">
                <circle class="ring-track" cx="32" cy="32" [attr.r]="ringRadius" />
                @if (goalPercent() > 0) {
                  <circle
                    class="ring-fill"
                    cx="32"
                    cy="32"
                    [attr.r]="ringRadius"
                    transform="rotate(-90 32 32)"
                    [attr.stroke-dasharray]="goalDash()"
                  />
                }
                <text x="32" y="36" text-anchor="middle">{{ goalPercent() }}%</text>
              </svg>
              <div>
                <strong>{{ t('goal') }}</strong>
                <small>{{ goalLine() }}</small>
              </div>
            </div>
          }
        </div>
      }
      @if (!own() && kid.weekly_goal.warning) {
        <p class="warn">{{ kid.weekly_goal.warning }}</p>
      }

      <section class="fm-card block">
        <h3>{{ wheelTitle() }}</h3>
        @if (started()) {
          <fm-kids-growth-wheel
            [slices]="slices()"
            [layout]="compact() ? 'side' : 'stack'"
            [size]="compact() ? 120 : 168"
            [unit]="t('thisWeek')"
          />
        } @else {
          <fm-kids-growth-wheel
            [slices]="slices()"
            [layout]="compact() ? 'side' : 'stack'"
            [size]="compact() ? 112 : 132"
            [unit]="t('thisWeek')"
          />
          <p class="hint">{{ tip() }}</p>
        }
      </section>

      @if (kid.school_track && kid.school_wheel?.length) {
        <section class="fm-card block">
          <h3>{{ t('school') }}@if (kid.school_streak_days) { · {{ kid.school_streak_days }} {{ t('streak') }} }</h3>
          <fm-kids-growth-wheel
            [slices]="kid.school_wheel ?? []"
            [layout]="compact() ? 'side' : 'stack'"
            [size]="compact() ? 120 : 168"
            [unit]="t('thisWeek')"
          />
        </section>
      }

      @if (started() && (kid.badges.length || !compact())) {
        <section class="fm-card block">
          <h3>{{ t('badges') }}</h3>
          @if (kid.badges.length) {
            <ul class="badges">
              @for (badge of kid.badges; track badge.key) {
                <li>
                  <ion-icon [name]="badge.icon || 'medal-outline'" aria-hidden="true" />
                  {{ badge.name }}
                </li>
              }
            </ul>
          } @else {
            <p class="hint plain">{{ t('noBadges') }}</p>
          }
        </section>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }

      .hero {
        position: relative;
        overflow: hidden;
        margin: 12px 16px 0;
        padding: 16px;
        border-radius: var(--fm-radius);
        color: #fff;
        background: var(--fm-gradient);
        box-shadow: var(--fm-shadow);
      }

      .stripes {
        position: absolute;
        inset: 0;
        background: repeating-linear-gradient(
          115deg,
          rgb(255 255 255 / 5%) 0 14px,
          transparent 14px 28px
        );
      }

      .who {
        position: relative;
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .avatar {
        flex: 0 0 auto;
        display: grid;
        place-items: center;
        width: 54px;
        height: 54px;
        border-radius: 50%;
        border: 2px solid rgb(255 255 255 / 85%);
        background: rgb(255 255 255 / 18%);
        font-size: 1.2rem;
        font-weight: 800;

        &.photo {
          object-fit: cover;
          padding: 0;
        }
      }

      .names {
        flex: 1 1 auto;
        min-width: 0;
      }

      h2 {
        margin: 0 0 4px;
        font-size: 1.3rem;
        font-weight: 800;
        letter-spacing: -0.02em;
        overflow-wrap: anywhere;
      }

      .level {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 3px 10px;
        border-radius: 999px;
        background: rgb(255 255 255 / 20%);
        font-size: 0.76rem;
        font-weight: 700;
      }

      .balance {
        flex: 0 0 auto;
        text-align: right;
      }

      .balance strong {
        display: block;
        font-size: 1.5rem;
        font-weight: 800;
        line-height: 1;
        font-variant-numeric: tabular-nums;
      }

      .balance span {
        font-size: 0.68rem;
        opacity: 0.85;
      }

      .climb {
        position: relative;
        margin-top: 14px;
      }

      .bar {
        height: 10px;
        border-radius: 999px;
        background: rgb(255 255 255 / 25%);
        overflow: hidden;
      }

      .bar span {
        display: block;
        height: 100%;
        min-width: 10px;
        border-radius: 999px;
        background: #fff;
        transition: width 0.5s ease-out;
      }

      .climb p {
        margin: 6px 0 0;
        font-size: 0.8rem;
        opacity: 0.92;
      }

      .tiles {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px;
        margin: 12px 16px 0;
      }

      .tiles.single {
        grid-template-columns: minmax(0, 1fr);
      }

      .tiles:empty {
        display: none;
      }

      .warn {
        margin: 8px 16px 0;
        color: var(--ion-color-warning-shade);
        font-size: 0.8rem;
        font-weight: 600;
      }

      .tile {
        margin: 0;
        padding: 12px;
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }

      .tile strong {
        display: block;
        font-size: 0.92rem;
      }

      .tile small {
        color: var(--ion-color-medium);
        font-size: 0.76rem;
      }

      .badge {
        flex: 0 0 auto;
        display: grid;
        place-items: center;
        width: 40px;
        height: 40px;
        border-radius: 12px;
        font-size: 1.3rem;
      }

      .flame {
        color: var(--ion-color-warning-shade);
        background: color-mix(in srgb, var(--ion-color-warning) 18%, transparent);
      }

      .ring {
        flex: 0 0 auto;
        width: 44px;
        height: 44px;
      }

      .ring-track,
      .ring-fill {
        fill: none;
        stroke-width: 7;
      }

      .ring-track {
        stroke: var(--fm-chip-bg);
      }

      .ring-fill {
        stroke: var(--ion-color-primary);
        stroke-linecap: round;
        transition: stroke-dasharray 0.5s ease-out;
      }

      .ring text {
        font-size: 13px;
        font-weight: 800;
        fill: var(--fm-ink);
      }

      .block {
        margin-bottom: 0;
      }

      h3 {
        margin: 0 0 12px;
        font-size: 0.72rem;
        font-weight: 800;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: var(--fm-accent);
      }

      .hint {
        margin: 10px 0 0;
        color: var(--ion-color-medium);
        font-size: 0.86rem;
        text-align: center;
      }

      .hint.plain {
        margin-top: 0;
        text-align: left;
      }

      .badges {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }

      .badges li {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 6px 12px;
        border-radius: 999px;
        background: var(--fm-chip-selected);
        color: var(--fm-ink);
        font-size: 0.82rem;
        font-weight: 600;
      }

      .badges ion-icon {
        color: var(--fm-accent);
      }
    `,
  ],
})
export class KidsChildCardComponent {
  readonly child = input.required<KidsDashboard>();
  /** The child's own screen says "My growth wheel"; a parent's says "Growth wheel". */
  readonly own = input(false);
  /** Tighter layout for the parent's Family tab. */
  readonly compact = input(false);
  readonly language = input<KidsLanguage>('en');

  t(key: KidsString): string {
    return kidsText(this.language(), key);
  }

  readonly ringRadius = RING_RADIUS;

  constructor() {
    registerKidsIcons();
  }

  readonly initials = computed(() => kidsInitials(this.child().name));
  readonly wheelTitle = computed(() => (this.own() ? this.t('myWheel') : 'Growth wheel'));
  /** The level ladder appears once the first points are approved. */
  readonly started = computed(() => Number(this.child().lifetime_points) > 0);

  readonly slices = computed(() => {
    const rows = this.child().growth_wheel;
    if (this.language() === 'en') return rows;
    const known = ['chores', 'education', 'sport', 'character'];
    return rows.map((row) =>
      known.includes(row.key) ? { ...row, label: this.t(row.key as KidsString) } : row,
    );
  });

  readonly about = computed(() => {
    const kid = this.child();
    if (this.language() !== 'en') return '';
    const parts: string[] = [];
    if (kid.age) parts.push(`${kid.age} years`);
    if (kid.grade) parts.push(/^\d+$/.test(kid.grade) ? (kid.grade === '0' ? 'Grade R' : `Grade ${kid.grade}`) : kid.grade);
    return parts.join(' · ');
  });

  readonly tip = computed(() =>
    this.own()
      ? this.t('firstTip')
      : 'Approve the first task to start the wheel and unlock levels.',
  );

  readonly levelPercent = computed(() =>
    Math.round(Math.min(Math.max(this.child().level_progress.progress, 0), 1) * 100),
  );

  readonly levelLine = computed(() => {
    const kid = this.child();
    const next = kid.level_progress.next;
    if (!next) return `${kidsPoints(kid.lifetime_points)} ${this.t('points')} · ${this.t('top')}`;
    return `${kidsPoints(kid.lifetime_points)} / ${kidsPoints(next.min_points)} ${this.t('points')} ${this.t('to')} ${next.label}`;
  });

  readonly streakLine = computed(() => {
    const days = this.child().streak_days;
    if (days <= 0) return this.t('startStreak');
    if (this.child().streak_freeze_used) return this.t('freeze');
    return this.own() ? this.t('keepGoing') : 'Days in a row';
  });

  readonly goalTarget = computed(() => Number(this.child().weekly_goal.target_points) || 0);

  readonly goalPercent = computed(() =>
    this.goalTarget() > 0
      ? Math.round(Math.min(Math.max(this.child().weekly_goal.progress, 0), 1) * 100)
      : 0,
  );

  readonly goalDash = computed(
    () => `${(this.goalPercent() / 100) * RING_LENGTH} ${RING_LENGTH}`,
  );

  readonly goalLine = computed(() => {
    if (this.goalTarget() <= 0) return 'No goal set yet';
    const goal = this.child().weekly_goal;
    return `${kidsPoints(goal.earned_points)} / ${kidsPoints(goal.target_points)} ${this.t('points')} ${this.t('thisWeek')}`;
  });

  points(value: string | number): string {
    return kidsPoints(value);
  }
}
