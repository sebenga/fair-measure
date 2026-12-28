import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';

import { KIDS_PICTURES, registerKidsIcons } from '../../core/kids-ui';

export interface PinResult {
  pin: string;
  kind: 'digits' | 'picture';
}

/** Four-digit or four-picture PIN entry. */
@Component({
  selector: 'fm-kids-pin-pad',
  standalone: true,
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown)': 'onKey($event)' },
  template: `
    <div class="overlay" (click)="cancel.emit()">
      <section class="pad" role="dialog" aria-modal="true" [attr.aria-label]="title()"
        (click)="$event.stopPropagation()">
        <h2>{{ title() }}</h2>
        <p>{{ message() }}</p>
        @if (choosable()) {
          <div class="kinds" role="radiogroup" aria-label="PIN type">
            <button type="button" role="radio" [attr.aria-checked]="mode() === 'digits'"
              [class.on]="mode() === 'digits'" (click)="setMode('digits')">Numbers</button>
            <button type="button" role="radio" [attr.aria-checked]="mode() === 'picture'"
              [class.on]="mode() === 'picture'" (click)="setMode('picture')">Pictures</button>
          </div>
        }
        <div class="dots" [attr.aria-label]="value().length + ' of 4 entered'">
          @for (slot of slots; track slot) {
            <span [class.filled]="value().length > slot"></span>
          }
        </div>
        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }
        <div class="keys">
          @for (key of keys(); track key.digit) {
            <button type="button" [attr.aria-label]="key.label" (click)="press(key.digit)">
              @if (key.icon) {
                <ion-icon [name]="key.icon" aria-hidden="true" />
              } @else {
                {{ key.digit }}
              }
            </button>
          }
          <button type="button" class="soft" (click)="cancel.emit()">Cancel</button>
          @if (mode() === 'digits') {
            <button type="button" (click)="press('0')">0</button>
          } @else {
            <span></span>
          }
          <button type="button" class="soft" (click)="back()">Undo</button>
        </div>
      </section>
    </div>
  `,
  styles: `
    .overlay {
      position: fixed;
      inset: 0;
      z-index: 1100;
      display: grid;
      place-items: center;
      padding: 16px;
      background: rgb(15 23 42 / 45%);
    }
    .pad {
      width: min(100%, 340px);
      max-height: 94vh;
      overflow: auto;
      display: grid;
      gap: 12px;
      padding: 20px;
      border-radius: 24px;
      background: var(--fm-surface);
      color: var(--fm-ink);
      text-align: center;
    }
    h2 {
      margin: 0;
      font-size: 1.2rem;
      font-weight: 800;
    }
    p {
      margin: 0;
      color: var(--ion-color-medium);
      font-size: 0.9rem;
    }
    .error {
      color: var(--ion-color-danger);
      font-weight: 600;
    }
    .kinds {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
    }
    .kinds button {
      min-height: 40px;
      border: 0;
      border-radius: 12px;
      background: var(--fm-chip-bg);
      color: var(--fm-ink);
      font: inherit;
      font-weight: 700;
      cursor: pointer;
    }
    .kinds button.on {
      background: var(--fm-gradient);
      color: var(--fm-on-fill, #fff);
    }
    .dots {
      display: flex;
      justify-content: center;
      gap: 14px;
    }
    .dots span {
      width: 16px;
      height: 16px;
      border-radius: 50%;
      border: 2px solid var(--ion-color-primary);
    }
    .dots span.filled {
      background: var(--ion-color-primary);
    }
    .keys {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
    }
    .keys button {
      min-height: 64px;
      border: 0;
      border-radius: 16px;
      background: var(--fm-chip-bg);
      color: var(--fm-ink);
      font: inherit;
      font-size: 1.4rem;
      font-weight: 700;
      cursor: pointer;
    }
    .keys ion-icon {
      font-size: 2rem;
      color: var(--fm-accent);
    }
    .keys .soft {
      font-size: 0.85rem;
      background: none;
    }
  `,
})
export class KidsPinPadComponent {
  readonly title = input('PIN');
  readonly message = input('');
  readonly kind = input<string>('digits');
  readonly choosable = input(false);
  readonly error = input('');
  readonly done = output<PinResult>();
  readonly cancel = output<void>();

  readonly slots = [0, 1, 2, 3];
  readonly value = signal('');
  private readonly chosen = signal<'digits' | 'picture' | null>(null);
  readonly mode = computed(() => this.chosen() ?? (this.kind() === 'picture' ? 'picture' : 'digits'));
  readonly keys = computed(() =>
    this.mode() === 'picture'
      ? KIDS_PICTURES
      : ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => ({ digit, icon: '', label: digit })),
  );

  constructor() {
    registerKidsIcons();
  }

  setMode(mode: 'digits' | 'picture'): void {
    this.chosen.set(mode);
    this.value.set('');
  }

  press(digit: string): void {
    if (this.value().length >= 4) return;
    const next = this.value() + digit;
    this.value.set(next);
    if (next.length === 4) {
      this.done.emit({ pin: next, kind: this.mode() });
      this.value.set('');
    }
  }

  back(): void {
    this.value.update((value) => value.slice(0, -1));
  }

  onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') this.cancel.emit();
    else if (event.key === 'Backspace') this.back();
    else if (this.mode() === 'digits' && /^[0-9]$/.test(event.key)) this.press(event.key);
  }
}
