import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { initialsFrom } from './football-format';

/** Initials stand in for crests unless LEAGUES_SHOW_LOGOS is on and a URL arrived. */
@Component({
  selector: 'fm-crest',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.on-hero]': 'tone() === "on-hero"' },
  template: `
    @if (logo()) {
      <img [src]="logo()" alt="" />
    } @else {
      {{ mark() }}
    }
  `,
  styles: `
    :host {
      width: 36px;
      height: 36px;
      flex: 0 0 auto;
      display: grid;
      place-items: center;
      overflow: hidden;
      border-radius: 50%;
      background: color-mix(in srgb, var(--ion-color-primary) 16%, var(--fm-surface));
      color: var(--fm-accent);
      font-size: 0.72rem;
      font-weight: 800;
      letter-spacing: 0.02em;
    }
    :host.on-hero {
      background: rgb(255 255 255 / 18%);
      color: #fff;
    }
    img {
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
  `,
})
export class CrestComponent {
  readonly name = input('');
  readonly letters = input('');
  readonly logo = input<string | null>(null);
  readonly tone = input<'plain' | 'on-hero'>('plain');
  readonly mark = computed(() => this.letters() || initialsFrom(this.name()));
}
