import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import {
  IonButton,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  ToastController,
} from '@ionic/angular/standalone';

import { ApiService } from '../../core/api.service';
import { extractErrorMessage } from '../../core/error-message';
import type { Participant } from '../../core/models';

/** Official English Scrabble face values (blank = 0). */
const ENGLISH_VALUES: Record<string, number> = {
  A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8, K: 5, L: 1, M: 3,
  N: 1, O: 1, P: 3, Q: 10, R: 1, S: 1, T: 1, U: 1, V: 4, W: 4, X: 8, Y: 4, Z: 10,
};

interface DraftTile {
  id: string;
  letter: string;
  blank: boolean;
  letter_mult: number;
  new: boolean;
}

interface DraftWord {
  key: string;
  text: string;
  tiles: DraftTile[];
  dw: number;
  tw: number;
}

/**
 * Solo Scrabble word challenge: enter a word, mark blanks / DL / TL / DW / TW,
 * validate against CSW or TWL, and add the total to the league table.
 */
@Component({
  selector: 'fm-scrabble-words-scorer',
  standalone: true,
  imports: [IonButton, IonSelect, IonSelectOption, IonSpinner],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="solo">
      <p class="lede">
        Type a word. Tap a tile for DL/TL, long-press for a blank. Choose DW or TW, then submit to
        the league table. Dictionary: {{ dictionary().toUpperCase() }}.
      </p>

      <label class="field">
        Player
        <ion-select
          interface="popover"
          [value]="participantId()"
          (ionChange)="participantId.set($any($event.detail.value))"
        >
          @for (row of participants(); track row.id) {
            <ion-select-option [value]="row.id">{{ row.name }}</ion-select-option>
          }
        </ion-select>
      </label>

      @for (word of words(); track word.key) {
        <div class="word">
          <label>
            Word
            <input
              type="text"
              maxlength="15"
              autocomplete="off"
              autocapitalize="characters"
              [value]="word.text"
              (input)="setText(word.key, value($event))"
              placeholder="Type the word"
            />
          </label>
          <div class="tiles" role="group" aria-label="Letter premiums">
            @for (tile of word.tiles; track tile.id) {
              <button
                type="button"
                class="tile"
                [class.dl]="tile.letter_mult === 2 && !tile.blank"
                [class.tl]="tile.letter_mult === 3 && !tile.blank"
                [class.blank]="tile.blank"
                [attr.aria-label]="tileHint(tile)"
                (pointerdown)="pressStart(word.key, tile.id, $event)"
                (pointerup)="pressEnd(word.key, tile.id)"
                (pointercancel)="cancelPress()"
                (pointerleave)="cancelPress()"
              >
                <strong>{{ tile.letter }}</strong>
                <small>{{ tile.blank ? 0 : tileValue(tile) }}</small>
              </button>
            }
          </div>
          <div class="mults" role="group" aria-label="Word premium">
            <button type="button" [class.on]="word.dw === 0 && word.tw === 0" (click)="clearWordMult(word.key)">
              None
            </button>
            <button type="button" class="dw" [class.on]="word.dw > 0" (click)="cycleDw(word.key)">
              DW{{ word.dw > 1 ? '×' + word.dw : '' }}
            </button>
            <button type="button" class="tw" [class.on]="word.tw > 0" (click)="cycleTw(word.key)">
              TW{{ word.tw > 1 ? '×' + word.tw : '' }}
            </button>
          </div>
        </div>
      }

      <label class="bingo">
        <input type="checkbox" [checked]="bingo()" (change)="setBingo($any($event.target).checked)" />
        Bingo (+50 for 7 tiles)
        @if (autoBingo() && !overrodeBingo()) {
          <em>auto</em>
        }
      </label>

      <p class="total" aria-live="polite">
        Local total: <strong>{{ localPreview().total }}</strong>
        @if (localPreview().bingo) {
          <em>includes bingo</em>
        }
      </p>

      @if (serverError()) {
        <p class="err" role="alert">{{ serverError() }}</p>
      }

      <div class="actions">
        <ion-button expand="block" (click)="check()" [disabled]="busy() || !mainWord()">
          @if (busy() === 'preview') {
            <ion-spinner name="crescent" />
          } @else {
            Check dictionary
          }
        </ion-button>
        <ion-button expand="block" color="primary" (click)="submit()" [disabled]="busy() || !mainWord() || !participantId()">
          @if (busy() === 'submit') {
            <ion-spinner name="crescent" />
          } @else {
            Add {{ localPreview().total }} to table
          }
        </ion-button>
      </div>
    </section>
  `,
  styles: `
    .solo {
      display: grid;
      gap: 14px;
      padding: 8px 0 24px;
    }
    .lede {
      margin: 0;
      color: var(--ion-color-medium);
      line-height: 1.45;
    }
    .field,
    .word label {
      display: grid;
      gap: 6px;
      font-weight: 700;
    }
    input {
      min-height: 44px;
      padding: 8px 12px;
      border: 1px solid var(--fm-line, #d7dde5);
      border-radius: 12px;
      background: var(--ion-background-color, #fff);
      color: inherit;
      font: inherit;
      font-weight: 600;
      text-transform: uppercase;
    }
    .tiles {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 10px;
    }
    .tile {
      display: grid;
      place-items: center;
      width: 48px;
      height: 56px;
      border: 1px solid var(--fm-line, #d7dde5);
      border-radius: 10px;
      background: #f8fafc;
      color: inherit;
      font: inherit;
      cursor: pointer;
    }
    .tile strong {
      font-size: 1.15rem;
    }
    .tile small {
      color: var(--ion-color-medium);
      font-size: 0.7rem;
    }
    .tile.dl {
      border-color: #2563eb;
      background: color-mix(in srgb, #2563eb 14%, #fff);
    }
    .tile.tl {
      border-color: #7c3aed;
      background: color-mix(in srgb, #7c3aed 16%, #fff);
    }
    .tile.blank {
      border-style: dashed;
      background: #fff7ed;
    }
    .mults,
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .mults button {
      min-height: 36px;
      padding: 0 12px;
      border: 1px solid var(--fm-line, #d7dde5);
      border-radius: 999px;
      background: #fff;
      color: inherit;
      font: inherit;
      font-weight: 700;
      cursor: pointer;
    }
    .mults button.on {
      border-color: var(--ion-color-primary);
      background: color-mix(in srgb, var(--ion-color-primary) 14%, #fff);
    }
    .mults .dw.on {
      border-color: #0f766e;
    }
    .mults .tw.on {
      border-color: #b45309;
    }
    .bingo {
      display: flex;
      align-items: center;
      gap: 8px;
      font-weight: 700;
    }
    .bingo em {
      color: var(--ion-color-medium);
      font-style: normal;
      font-weight: 600;
    }
    .total {
      margin: 0;
      font-size: 1.05rem;
    }
    .err {
      margin: 0;
      color: var(--ion-color-danger);
    }
    .actions {
      display: grid;
    }
  `,
})
export class ScrabbleWordsScorerComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toasts = inject(ToastController);

  readonly competitionId = input.required<string>();
  readonly participants = input<Participant[]>([]);
  readonly dictionary = input('csw');
  readonly recorded = output<void>();

  readonly words = signal<DraftWord[]>([emptyWord()]);
  readonly bingo = signal(false);
  readonly participantId = signal('');
  readonly busy = signal<'preview' | 'submit' | null>(null);
  readonly serverError = signal<string | null>(null);
  private overrode = false;
  private press: ReturnType<typeof setTimeout> | null = null;
  private pressed = false;

  readonly autoBingo = computed(() => uniqueNew(this.words()) >= 7);
  readonly mainWord = computed(() => (this.words()[0]?.text.trim().length ?? 0) > 0);
  readonly localPreview = computed(() => previewDraft(this.words(), this.bingo(), ENGLISH_VALUES));

  ngOnInit(): void {
    const first = this.participants()[0];
    if (first) this.participantId.set(first.id);
  }

  value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  overrodeBingo(): boolean {
    return this.overrode;
  }

  tileValue(tile: DraftTile): number {
    if (tile.blank) return 0;
    return ENGLISH_VALUES[tile.letter] ?? 0;
  }

  tileHint(tile: DraftTile): string {
    if (tile.blank) return 'Blank · long-press to restore';
    if (tile.letter_mult === 3) return 'Triple letter';
    if (tile.letter_mult === 2) return 'Double letter';
    return 'Tap for DL/TL · long-press for blank';
  }

  setText(key: string, text: string): void {
    const clean = text.toUpperCase().replace(/[^A-Z]/g, '');
    this.words.update((words) =>
      words.map((word) => {
        if (word.key !== key) return word;
        const tiles = [...clean].map((letter, index) => {
          const previous = word.tiles[index];
          return previous && previous.letter === letter
            ? previous
            : { id: `${key}-${index}-${letter}`, letter, blank: false, letter_mult: 1, new: true };
        });
        return { ...word, text: clean, tiles };
      }),
    );
    this.syncBingo();
    this.serverError.set(null);
  }

  pressStart(wordKey: string, tileId: string, event: PointerEvent): void {
    event.preventDefault();
    this.pressed = false;
    this.cancelPress();
    this.press = setTimeout(() => {
      this.pressed = true;
      this.toggleBlank(wordKey, tileId);
    }, 480);
  }

  pressEnd(wordKey: string, tileId: string): void {
    this.cancelPress();
    if (!this.pressed) this.cyclePremium(wordKey, tileId);
  }

  cancelPress(): void {
    if (this.press) clearTimeout(this.press);
    this.press = null;
  }

  cyclePremium(wordKey: string, tileId: string): void {
    this.patchTile(wordKey, tileId, (tile) => {
      if (tile.blank) return tile;
      const next = tile.letter_mult === 1 ? 2 : tile.letter_mult === 2 ? 3 : 1;
      return { ...tile, letter_mult: next };
    });
  }

  toggleBlank(wordKey: string, tileId: string): void {
    this.patchTile(wordKey, tileId, (tile) => ({ ...tile, blank: !tile.blank, letter_mult: 1 }));
  }

  cycleDw(key: string): void {
    this.words.update((words) =>
      words.map((word) => (word.key === key ? { ...word, dw: word.dw === 2 ? 0 : word.dw + 1, tw: 0 } : word)),
    );
  }

  cycleTw(key: string): void {
    this.words.update((words) =>
      words.map((word) => (word.key === key ? { ...word, tw: word.tw === 2 ? 0 : word.tw + 1, dw: 0 } : word)),
    );
  }

  clearWordMult(key: string): void {
    this.words.update((words) => words.map((word) => (word.key === key ? { ...word, dw: 0, tw: 0 } : word)));
  }

  setBingo(on: boolean): void {
    this.overrode = true;
    this.bingo.set(on);
  }

  check(): void {
    if (!this.mainWord() || this.busy()) return;
    this.busy.set('preview');
    this.serverError.set(null);
    this.api.previewScrabbleWords(this.competitionId(), this.payload()).subscribe({
      next: async (preview) => {
        this.busy.set(null);
        const toast = await this.toasts.create({
          message: `Valid · ${preview.total} points${preview.bingo ? ' (bingo)' : ''}.`,
          duration: 2200,
          color: 'success',
        });
        await toast.present();
      },
      error: (err: unknown) => {
        this.busy.set(null);
        this.serverError.set(extractErrorMessage(err, 'That word is not valid.'));
      },
    });
  }

  submit(): void {
    if (!this.mainWord() || !this.participantId() || this.busy()) return;
    this.busy.set('submit');
    this.serverError.set(null);
    this.api.submitScrabbleWords(this.competitionId(), this.payload()).subscribe({
      next: async (result) => {
        this.busy.set(null);
        this.words.set([emptyWord()]);
        this.bingo.set(false);
        this.overrode = false;
        this.recorded.emit();
        const toast = await this.toasts.create({
          message: `Added ${result.awarded} points to the table.`,
          duration: 2400,
          color: 'success',
        });
        await toast.present();
      },
      error: (err: unknown) => {
        this.busy.set(null);
        this.serverError.set(extractErrorMessage(err, 'Could not add that word.'));
      },
    });
  }

  private payload(): Record<string, unknown> {
    return {
      type: 'play',
      participant: this.participantId(),
      bingo: this.bingo(),
      words: this.words()
        .filter((word) => word.text)
        .map((word) => ({
          text: word.text,
          word_mult: wordMult(word),
          tiles: word.tiles.map((tile) => ({
            letter: tile.letter,
            blank: tile.blank,
            letter_mult: tile.letter_mult,
            new: tile.new,
            id: tile.id,
          })),
        })),
    };
  }

  private syncBingo(): void {
    if (!this.overrode) this.bingo.set(uniqueNew(this.words()) >= 7);
  }

  private patchTile(wordKey: string, tileId: string, update: (tile: DraftTile) => DraftTile): void {
    this.words.update((words) =>
      words.map((word) =>
        word.key === wordKey
          ? { ...word, tiles: word.tiles.map((tile) => (tile.id === tileId ? update(tile) : tile)) }
          : word,
      ),
    );
    this.syncBingo();
  }
}

let wordSeq = 0;

function emptyWord(): DraftWord {
  wordSeq += 1;
  return { key: `w${wordSeq}`, text: '', tiles: [], dw: 0, tw: 0 };
}

function wordMult(word: DraftWord): number {
  if (word.dw) return 2 ** word.dw;
  if (word.tw) return 3 ** word.tw;
  return 1;
}

function uniqueNew(words: DraftWord[]): number {
  const ids = new Set<string>();
  for (const word of words) {
    for (const tile of word.tiles) {
      if (tile.new) ids.add(tile.id);
    }
  }
  return ids.size;
}

function previewDraft(words: DraftWord[], bingo: boolean, values: Record<string, number>) {
  const rows = words
    .filter((word) => word.text)
    .map((word) => {
      let letterSum = 0;
      for (const tile of word.tiles) {
        const value = tile.blank ? 0 : (values[tile.letter] ?? 0);
        const mult = tile.blank || !tile.new ? 1 : tile.letter_mult;
        letterSum += value * mult;
      }
      const mult = word.tiles.some((tile) => tile.new) ? wordMult(word) : 1;
      return { total: letterSum * mult };
    });
  const subtotal = rows.reduce((sum, row) => sum + row.total, 0);
  return { bingo, total: subtotal + (bingo ? 50 : 0) };
}
