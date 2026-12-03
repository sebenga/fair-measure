import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import type { CleanupSite } from '../../core/cleanup.models';

/**
 * Pins cleaned sites on a simple map. No tile library: the pins are placed
 * from their GPS spread, so it works offline and needs no API key.
 */
@Component({
  selector: 'fm-cleanup-map',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!pinned().length) {
      <p class="empty">Sites appear here once a team pins a before photo.</p>
    } @else {
      <svg viewBox="0 0 320 180" role="img" [attr.aria-label]="pinned().length + ' sites'">
        <rect width="320" height="180" rx="16" />
        @for (pin of pinned(); track pin.id) {
          <g [attr.transform]="'translate(' + pin.x + ' ' + pin.y + ')'">
            <circle r="7" [class.cleaned]="pin.cleaned" />
            <text y="18">{{ pin.name }}</text>
          </g>
        }
      </svg>
      <ul>
        @for (pin of pinned(); track pin.id) {
          <li>{{ pin.name }} · {{ pin.team_name }}{{ pin.cleaned ? ' · cleaned' : '' }}</li>
        }
      </ul>
    }
  `,
  styles: `
    :host { display: block; margin: 0 16px 8px; }
    .empty { margin: 0; color: var(--ion-color-medium); font-size: 0.9rem; }
    svg { width: 100%; height: auto; background: #e7f2ea; border-radius: 16px; }
    rect { fill: #d7ebdd; }
    circle { fill: #8a5a44; }
    circle.cleaned { fill: #1f7a4d; }
    text { fill: #1c2b22; font-size: 8px; text-anchor: middle; }
    ul { margin: 8px 0 0; padding: 0; list-style: none; color: var(--ion-color-medium); font-size: 0.82rem; }
    li + li { margin-top: 4px; }
  `,
})
export class CleanupMapComponent {
  readonly sites = input<CleanupSite[]>([]);

  readonly pinned = computed(() => {
    const located = this.sites().filter((site) => site.latitude != null && site.longitude != null);
    if (!located.length) return [];
    const lats = located.map((site) => site.latitude as number);
    const lngs = located.map((site) => site.longitude as number);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const latSpan = maxLat - minLat || 0.01;
    const lngSpan = maxLng - minLng || 0.01;
    return located.map((site) => ({
      ...site,
      x: 28 + ((site.longitude as number) - minLng) / lngSpan * 264,
      y: 28 + (1 - ((site.latitude as number) - minLat) / latSpan) * 120,
    }));
  });
}
