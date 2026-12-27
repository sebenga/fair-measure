import { ChangeDetectionStrategy, Component, booleanAttribute, input, output } from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';

@Component({
  selector: 'fm-promo-slot',
  host: { '[class.social]': 'social()' },
  standalone: true,
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (social()) {
      <button type="button" class="social-slot" [attr.data-kind]="kind()" (click)="open.emit()">
        <span class="social-head">
          <span class="social-logo">
            @if (logo()) {
              <img [src]="logo()" alt="" />
            } @else if (icon()) {
              <ion-icon [name]="icon()" aria-hidden="true" />
            } @else {
              <ion-icon name="megaphone-outline" aria-hidden="true" />
            }
          </span>
          <span class="social-who">
            <strong>{{ title() }}</strong>
            <small>{{ eyebrow() }}</small>
          </span>
        </span>
        @if (body() && body() !== eyebrow()) {
          <span class="social-body">{{ body() }}</span>
        }
        @if (image()) {
          <img class="social-image" [src]="image()" alt="" loading="lazy" decoding="async" />
        }
        <span class="social-footer">
          <span class="social-footer-copy">
            <small>{{ eyebrow() }}</small>
            <strong>{{ title() }}</strong>
          </span>
          @if (action()) {
            <span class="social-action">{{ action() }}</span>
          }
        </span>
      </button>
    } @else {
    <button type="button" class="slot" [class.photo]="!!image()" [attr.data-kind]="kind()" (click)="open.emit()">
      @if (image()) {
        <img class="bg" [src]="image()" alt="" loading="lazy" decoding="async" />
      }
      <span class="eyebrow">{{ eyebrow() }}</span>
      <span class="row">
        @if (logo()) {
          <img class="logo" [src]="logo()" alt="" />
        } @else if (icon()) {
          <ion-icon [name]="icon()" aria-hidden="true" />
        }
        <span class="copy">
          <strong>{{ title() }}</strong>
          <small>{{ body() }}</small>
        </span>
        <ion-icon name="chevron-forward-outline" aria-hidden="true" />
      </span>
      @if (action()) {
        <span class="cta">{{ action() }}</span>
      }
    </button>
    }
  `,
  styles: [
    `
      :host {
        display: block;
        margin: 12px 16px 0;
      }

      :host-context(.sponsored-rail) {
        margin: 0 0 12px;
      }

      :host-context(.sponsored-rail) .slot {
        padding: 12px 10px 10px;
      }

      :host-context(.sponsored-rail) .row {
        flex-wrap: wrap;
      }

      :host-context(.sponsored-rail) ion-icon[name='chevron-forward-outline'] {
        display: none;
      }

      :host-context(.market-slide) {
        margin: 0;
        width: 100%;
      }

      .slot {
        display: grid;
        gap: 8px;
        width: 100%;
        padding: 14px 14px 12px;
        border: 0;
        border-radius: 16px;
        background: var(--ion-card-background, #fff);
        box-shadow: var(--fm-shadow);
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;
      }

      .slot[data-kind='banner'] {
        color: var(--fm-on-fill);
        background: linear-gradient(135deg, var(--ion-color-primary-shade), #1d4ed8);
      }

      .slot[data-kind='sponsored'] {
        box-shadow:
          var(--fm-shadow),
          inset 3px 0 0 var(--ion-color-warning);
      }

      .slot[data-kind='corporate'] {
        color: var(--fm-on-light);
        background: linear-gradient(160deg, #ccfbf1, #ffffff 58%);
        box-shadow:
          var(--fm-shadow),
          inset 3px 0 0 #0f766e;
      }

      .slot[data-kind='government'] {
        color: var(--fm-on-fill);
        background: linear-gradient(160deg, #1e3a5f, #0f172a);
      }

      .slot[data-kind='competition'] {
        color: var(--fm-on-light);
        box-shadow:
          var(--fm-shadow),
          inset 3px 0 0 #ea580c;
        background: linear-gradient(160deg, #fff7ed, #ffffff 62%);
      }

      .logo {
        width: 36px;
        height: 36px;
        border-radius: 10px;
        object-fit: cover;
        flex: 0 0 auto;
        background: #fff;
      }

      .eyebrow {
        font-size: 0.68rem;
        font-weight: 800;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        opacity: 0.75;
      }

      .row {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .copy {
        flex: 1 1 auto;
        display: grid;
        gap: 2px;
        min-width: 0;
      }

      small {
        opacity: 0.82;
        line-height: 1.4;
      }

      ion-icon {
        font-size: 1.35rem;
        flex: 0 0 auto;
      }

      .cta {
        font-size: 0.8rem;
        font-weight: 700;
      }

      /* Photo cards: the landing page treatment, a picture under a teal-to-dark wash. */
      .slot.photo {
        position: relative;
        isolation: isolate;
        overflow: hidden;
        align-content: end;
        min-height: 128px;
        padding: 12px 14px;
        border-radius: 16px;
        background: #0b1220;
        color: #fff;
        box-shadow: 0 8px 20px rgb(15 23 42 / 12%);
      }

      .slot.photo .bg {
        position: absolute;
        inset: 0;
        z-index: -2;
        width: 100%;
        height: 100%;
        object-fit: cover;
        transition: transform 0.6s ease;
      }

      .slot.photo::after {
        content: '';
        position: absolute;
        inset: 0;
        z-index: -1;
        background: linear-gradient(0deg, rgb(4 10 22 / 90%) 0%, rgb(4 10 22 / 45%) 55%, rgb(15 118 110 / 35%) 100%);
      }

      .slot.photo[data-kind='government']::after {
        background: linear-gradient(0deg, rgb(4 10 22 / 92%) 0%, rgb(15 30 60 / 55%) 55%, rgb(30 58 95 / 40%) 100%);
      }

      .slot.photo[data-kind='competition']::after {
        background: linear-gradient(0deg, rgb(4 10 22 / 90%) 0%, rgb(4 10 22 / 45%) 55%, rgb(234 88 12 / 30%) 100%);
      }

      @media (hover: hover) {
        .slot.photo:hover .bg {
          transform: scale(1.04);
        }
      }

      .slot.photo .eyebrow {
        justify-self: start;
        padding: 3px 9px;
        border-radius: 999px;
        background: rgb(15 118 110 / 92%);
        opacity: 1;
        letter-spacing: 0.08em;
      }

      .slot.photo[data-kind='government'] .eyebrow {
        background: rgb(37 99 235 / 88%);
      }

      .slot.photo[data-kind='competition'] .eyebrow {
        background: rgb(234 88 12 / 92%);
      }

      .slot.photo strong {
        font-size: 1.05rem;
        line-height: 1.25;
      }

      .slot.photo small {
        opacity: 0.86;
      }

      .slot.photo .cta {
        justify-self: start;
        margin-top: 2px;
        padding: 7px 13px;
        border-radius: 999px;
        background: #fff;
        color: #0f172a;
      }

      :host(.social) {
        margin: 0;
      }

      .social-slot {
        --social-bg: #fff;
        --social-text: #050505;
        --social-secondary: #65676b;
        --social-line: #ced0d4;
        --social-muted: #f0f2f5;
        display: block;
        box-sizing: border-box;
        width: 100%;
        margin: 0;
        padding: 0;
        overflow: hidden;
        border: 0;
        border-radius: 8px;
        background: var(--social-bg);
        color: var(--social-text);
        box-shadow: 0 1px 2px rgb(0 0 0 / 20%);
        font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
        font-size: 15px;
        line-height: 20px;
        text-align: left;
        cursor: pointer;
      }

      .social-head {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 12px 16px 8px;
      }

      .social-logo {
        display: grid;
        place-items: center;
        flex: 0 0 40px;
        width: 40px;
        height: 40px;
        overflow: hidden;
        border-radius: 50%;
        background: var(--social-muted);
        color: var(--social-secondary);
      }

      .social-logo img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }

      .social-logo ion-icon {
        font-size: 22px;
      }

      .social-who,
      .social-footer-copy {
        display: grid;
        flex: 1;
        min-width: 0;
        gap: 0;
        overflow-wrap: anywhere;
      }

      .social-slot strong {
        font-size: 15px;
        font-weight: 600;
        line-height: 20px;
      }

      .social-slot small {
        color: var(--social-secondary);
        font-size: 13px;
        line-height: 16px;
        opacity: 1;
      }

      .social-body {
        display: block;
        padding: 0 16px 12px;
        overflow-wrap: anywhere;
      }

      .social-image {
        display: block;
        width: 100%;
        aspect-ratio: 1.91 / 1;
        object-fit: cover;
      }

      .social-footer {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 10px 16px;
        background: var(--social-muted);
        border-top: 1px solid var(--social-line);
      }

      .social-footer-copy strong {
        font-size: 16px;
      }

      @media (prefers-color-scheme: dark) {
        .social-action {
          background: #4e4f50;
        }
      }

      .social-action {
        flex: none;
        max-width: 45%;
        padding: 6px 12px;
        border-radius: 6px;
        background: color-mix(in srgb, var(--social-text) 10%, var(--social-bg));
        font-size: 14px;
        font-weight: 600;
        text-align: center;
      }

      .social-slot:hover .social-footer {
        background: color-mix(in srgb, var(--social-text) 4%, var(--social-muted));
      }

      @media (prefers-color-scheme: dark) {
        .social-slot {
          --social-bg: #242526;
          --social-text: #e4e6eb;
          --social-secondary: #b0b3b8;
          --social-line: #3e4042;
          --social-muted: #3a3b3c;
        }
      }

      @media (max-width: 599px) {
        .social-slot {
          border-radius: 0;
          box-shadow: none;
        }
        .social-head,
        .social-body,
        .social-footer {
          padding-left: 12px;
          padding-right: 12px;
        }
      }

      .social-slot[data-kind='suggested'] {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        border: 1px solid var(--fm-line);
        border-radius: 18px;
        background: var(--ion-card-background, #fff);
        color: var(--fm-ink);
        box-shadow: 0 8px 24px rgb(15 23 42 / 7%);
      }

      .social-slot[data-kind='suggested'] .social-head {
        grid-column: 1 / -1;
        padding: 18px;
        background: linear-gradient(120deg, #073f3b, #0f766e);
        color: #fff;
        gap: 12px;
      }

      .social-slot[data-kind='suggested'] .social-logo {
        width: 44px;
        height: 44px;
        flex-basis: 44px;
        border-radius: 14px 14px 14px 4px;
        background: rgb(255 255 255 / 15%);
        color: #fff;
      }

      .social-slot[data-kind='suggested'] .social-who strong {
        font-size: 18px;
        font-weight: 800;
        letter-spacing: -0.02em;
      }

      .social-slot[data-kind='suggested'] .social-who small {
        color: #a7f3d0;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        font-size: 11px;
        font-weight: 700;
      }

      .social-slot[data-kind='suggested'] .social-body {
        grid-column: 1;
        grid-row: 3;
        padding: 14px 18px;
        color: var(--fm-ink);
      }

      .social-slot[data-kind='suggested'] .social-image {
        grid-column: 1 / -1;
        grid-row: 2;
      }

      .social-slot[data-kind='suggested'] .social-footer {
        grid-column: 2;
        grid-row: 3;
        padding: 10px 18px 14px;
        border: 0;
        background: transparent;
      }

      .social-slot[data-kind='suggested'] .social-footer-copy {
        display: none;
      }

      .social-slot[data-kind='suggested'] .social-action {
        margin-left: auto;
        max-width: 100%;
        padding: 8px 14px;
        border-radius: 10px;
        background: #073f3b;
        color: #fff;
      }

      .social-slot[data-kind='suggested']:hover .social-footer {
        background: transparent;
      }
    `,
  ],
})
export class PromoSlotComponent {
  readonly kind = input<'banner' | 'sponsored' | 'suggested' | 'corporate' | 'government' | 'competition'>(
    'suggested',
  );
  readonly eyebrow = input('Suggested');
  readonly title = input.required<string>();
  readonly body = input('');
  readonly action = input('');
  readonly icon = input('');
  readonly logo = input('');
  /** Optional photo; turns the card into a landing-style picture card. */
  readonly image = input('');
  readonly social = input(false, { transform: booleanAttribute });
  readonly open = output<void>();
}
