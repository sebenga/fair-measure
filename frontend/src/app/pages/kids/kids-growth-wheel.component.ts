import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';

import type { KidsWheelSlice } from '../../core/kids.models';
import { kidsCategoryLook, kidsPoints, registerKidsIcons } from '../../core/kids-ui';

const RADIUS = 44;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
/** Breathing room between two slices, in the same units as the circumference. */
const GAP = 3;

interface Arc {
  key: string;
  color: string;
  dash: string;
  offset: number;
}

/**
 * A child's growth wheel: each area fills towards that child's own target for it,
 * so it never ranks siblings.
 */
@Component({
  selector: 'fm-kids-growth-wheel',
  standalone: true,
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="wheel" [class.side]="layout() === 'side'">
      <svg
        viewBox="0 0 120 120"
        role="img"
        [attr.aria-label]="summary()"
        [style.width.px]="size()"
        [style.height.px]="size()"
      >
        <circle class="track" cx="60" cy="60" [attr.r]="radius" />
        <g transform="rotate(-90 60 60)">
          @for (arc of arcs(); track arc.key) {
            <circle
              class="arc"
              cx="60"
              cy="60"
              [attr.r]="radius"
              [style.stroke]="arc.color"
              [attr.stroke-dasharray]="arc.dash"
              [attr.stroke-dashoffset]="arc.offset"
            />
          }
        </g>
        <text class="total" x="60" y="59" text-anchor="middle">{{ total() }}</text>
        <text class="unit" x="60" y="75" text-anchor="middle">{{ unit() }}</text>
      </svg>

      <ul class="legend">
        @for (slice of slices(); track slice.key) {
          <li [class.empty]="!slice.percent">
            <span class="swatch" [style.background]="look(slice.key).color">
              <ion-icon [name]="look(slice.key).icon" aria-hidden="true" />
            </span>
            <span class="name">{{ slice.label }}</span>
            <strong [attr.title]="slice.target ? slice.points + ' of ' + slice.target : null">{{ slice.percent }}%</strong>
          </li>
        }
      </ul>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }

      .wheel {
        display: grid;
        justify-items: center;
        gap: 14px;
      }

      .wheel.side {
        grid-template-columns: auto minmax(0, 1fr);
        align-items: center;
        justify-items: stretch;
        gap: 16px;
      }

      svg {
        display: block;
        max-width: 100%;
      }

      .track,
      .arc {
        fill: none;
        stroke-width: 15;
      }

      .track {
        stroke: var(--fm-chip-bg);
      }

      .arc {
        transition: stroke-dasharray 0.5s ease-out;
      }

      .total {
        font-size: 24px;
        font-weight: 800;
        letter-spacing: -0.03em;
        fill: var(--fm-ink);
      }

      .unit {
        font-size: 9px;
        font-weight: 700;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        fill: var(--ion-color-medium);
      }

      .legend {
        list-style: none;
        margin: 0;
        padding: 0;
        width: 100%;
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px 14px;
      }

      .side .legend {
        grid-template-columns: minmax(0, 1fr);
      }

      .legend li {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        font-size: 0.86rem;
        color: var(--fm-ink);
      }

      .legend li.empty {
        opacity: 0.55;
      }

      .swatch {
        flex: 0 0 auto;
        display: grid;
        place-items: center;
        width: 24px;
        height: 24px;
        border-radius: 8px;
        color: #fff;
        font-size: 0.85rem;
      }

      .name {
        flex: 1 1 auto;
        min-width: 0;
        line-height: 1.2;
        overflow-wrap: anywhere;
      }

      .legend strong {
        font-variant-numeric: tabular-nums;
      }
    `,
  ],
})
export class KidsGrowthWheelComponent {
  readonly slices = input<KidsWheelSlice[]>([]);
  readonly size = input(168);
  /** `side` puts the legend next to the wheel, for narrow cards in a list. */
  readonly layout = input<'stack' | 'side'>('stack');
  readonly unit = input('points');

  readonly radius = RADIUS;

  constructor() {
    registerKidsIcons();
  }

  private readonly sum = computed(() =>
    this.slices().reduce((total, slice) => total + Math.max(Number(slice.points) || 0, 0), 0),
  );

  readonly total = computed(() => kidsPoints(this.sum()));

  /** Each spoke owns an equal share of the ring and fills towards its own target. */
  readonly arcs = computed<Arc[]>(() => {
    const slices = this.slices();
    if (!slices.length) return [];
    const share = CIRCUMFERENCE / slices.length;
    return slices.flatMap((slice, index) => {
      const percent = Math.min(Math.max(Number(slice.percent) || 0, 0), 100);
      if (percent <= 0) return [];
      const length = Math.max(((share - GAP) * percent) / 100, 1.5);
      return [
        {
          key: slice.key,
          color: kidsCategoryLook(slice.key).color,
          dash: `${length} ${CIRCUMFERENCE}`,
          offset: -(index * share),
        },
      ];
    });
  });

  readonly summary = computed(() => {
    const parts = this.slices()
      .filter((slice) => slice.percent > 0)
      .map((slice) => `${slice.label} ${slice.percent}%`);
    return parts.length
      ? `Growth wheel: ${this.total()} points. ${parts.join(', ')}.`
      : 'Growth wheel: no points yet.';
  });

  look(key: string) {
    return kidsCategoryLook(key);
  }
}
