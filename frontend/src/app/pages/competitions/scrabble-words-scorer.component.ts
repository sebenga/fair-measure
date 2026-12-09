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
 * No bingo bonus.
 */
@Component({
  selector: 'fm-scrabble-words-scorer',
  standalone: true,
  imports: [IonButton, IonSelect, IonSelectOption, IonSpinner],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="solo">
      <p class="lede">
        Type a word. On each letter choose DL or TL to double or triple that letter’s value, mark a
        blank if needed, then choose DW or TW for the whole word. Words are checked against
        {{ dictionary().toUpperCase() }} and an online English dictionary.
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

          @if (word.tiles.length) {
            <ul class="tile-list" aria-label="Letter premiums">
              @for (tile of word.tiles; track tile.id) {
                <li class="tile-row" [class.blank]="tile.blank" [class.dl]="tile.letter_mult === 2 && !tile.blank" [class.tl]="tile.letter_mult === 3 && !tile.blank">
                  <div class="face">
                    <strong>{{ tile.letter }}</strong>
                    <small>{{ tile.blank ? 0 : tileValue(tile) }}</small>
                  </div>
                  <div class="letter-mults" role="group" [attr.aria-label]="'Premium for ' + tile.letter">
                    <button
                      type="button"
                      [class.on]="!tile.blank && tile.letter_mult === 1"
                      [disabled]="tile.blank"
                      (click)="setLetterMult(word.key, tile.id, 1)"
                    >
                      1×
                    </button>
                    <button
                      type="button"
                      class="dl"
                      [class.on]="!tile.blank && tile.letter_mult === 2"
                      [disabled]="tile.blank"
                      (click)="setLetterMult(word.key, tile.id, 2)"
                    >
                      DL
                    </button>
                    <button
                      type="button"
                      class="tl"
                      [class.on]="!tile.blank && tile.letter_mult === 3"
                      [disabled]="tile.blank"
                      (click)="setLetterMult(word.key, tile.id, 3)"
                    >
                      TL
                    </button>
                    <button
                      type="button"
                      class="blank-btn"
                      [class.on]="tile.blank"
                      (click)="toggleBlank(word.key, tile.id)"
                    >
                      Blank
                    </button>
                  </div>
                </li>
              }
            </ul>
          }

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

      <p class="total" aria-live="polite">
        Local total: <strong>{{ localPreview().total }}</strong>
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
      color: var(--ion-text-color, var(--fm-ink, #111));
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
      color: var(--ion-text-color, inherit);
    }
    input {
      min-height: 44px;
      padding: 8px 12px;
      border: 1px solid var(--fm-line, var(--ion-color-step-200, #d7dde5));
      border-radius: 12px;
      background: var(--ion-item-background, var(--ion-background-color, #fff));
      color: var(--ion-text-color, #111);
      caret-color: var(--ion-text-color, #111);
      font: inherit;
      font-weight: 600;
      text-transform: uppercase;
    }
    input::placeholder {
      color: var(--ion-color-medium);
      opacity: 0.85;
    }
    .tile-list {
      list-style: none;
      margin: 10px 0 0;
      padding: 0;
      display: grid;
      gap: 8px;
    }
    .tile-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      padding: 8px 10px;
      border: 1px solid var(--fm-line, var(--ion-color-step-200, #d7dde5));
      border-radius: 12px;
      background: var(--ion-color-step-50, var(--fm-surface, #f8fafc));
      color: var(--ion-text-color, #111);
    }
    .tile-row.dl {
      border-color: #60a5fa;
      background: color-mix(in srgb, #2563eb 22%, var(--ion-background-color, #fff));
    }
    .tile-row.tl {
      border-color: #c4b5fd;
      background: color-mix(in srgb, #7c3aed 24%, var(--ion-background-color, #fff));
    }
    .tile-row.blank {
      border-style: dashed;
      border-color: #fb923c;
      background: color-mix(in srgb, #ea580c 18%, var(--ion-background-color, #fff));
    }
    .face {
      display: grid;
      place-items: center;
      width: 44px;
      height: 48px;
      border-radius: 8px;
      background: var(--ion-item-background, var(--ion-background-color, #fff));
      border: 1px solid var(--fm-line, var(--ion-color-step-200, #d7dde5));
      color: var(--ion-text-color, #111);
    }
    .face strong {
      font-size: 1.15rem;
      color: inherit;
    }
    .face small {
      color: var(--ion-color-medium);
      font-size: 0.7rem;
    }
    .letter-mults,
    .mults,
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .letter-mults button,
    .mults button {
      min-height: 36px;
      padding: 0 10px;
      border: 1px solid var(--fm-line, var(--ion-color-step-200, #d7dde5));
      border-radius: 999px;
      background: var(--ion-item-background, var(--ion-background-color, #fff));
      color: var(--ion-text-color, #111);
      font: inherit;
      font-weight: 700;
      cursor: pointer;
    }
    .letter-mults button:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .letter-mults button.on,
    .mults button.on {
      border-color: var(--ion-color-primary);
      background: color-mix(in srgb, var(--ion-color-primary) 28%, var(--ion-background-color, #fff));
      color: var(--ion-text-color, #111);
    }
    .letter-mults .dl.on {
      border-color: #60a5fa;
      background: color-mix(in srgb, #2563eb 30%, var(--ion-background-color, #fff));
    }
    .letter-mults .tl.on {
      border-color: #c4b5fd;
      background: color-mix(in srgb, #7c3aed 30%, var(--ion-background-color, #fff));
    }
    .letter-mults .blank-btn.on {
      border-color: #fb923c;
      background: color-mix(in srgb, #ea580c 28%, var(--ion-background-color, #fff));
    }
    .mults .dw.on {
      border-color: #2dd4bf;
    }
    .mults .tw.on {
      border-color: #fbbf24;
    }
    .total {
      margin: 0;
      font-size: 1.05rem;
      color: var(--ion-text-color, inherit);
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
  readonly participantId = signal('');
  readonly busy = signal<'preview' | 'submit' | null>(null);
  readonly serverError = signal<string | null>(null);

  readonly mainWord = computed(() => (this.words()[0]?.text.trim().length ?? 0) > 0);
  readonly localPreview = computed(() => previewDraft(this.words(), ENGLISH_VALUES));

  ngOnInit(): void {
    const first = this.participants()[0];
    if (first) this.participantId.set(first.id);
  }

  value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  tileValue(tile: DraftTile): number {
    if (tile.blank) return 0;
    return ENGLISH_VALUES[tile.letter] ?? 0;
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
    this.serverError.set(null);
  }

  setLetterMult(wordKey: string, tileId: string, mult: number): void {
    this.patchTile(wordKey, tileId, (tile) => {
      if (tile.blank) return tile;
      return { ...tile, letter_mult: mult };
    });
  }

  toggleBlank(wordKey: string, tileId: string): void {
    this.patchTile(wordKey, tileId, (tile) => ({
      ...tile,
      blank: !tile.blank,
      letter_mult: tile.blank ? tile.letter_mult : 1,
    }));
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

  check(): void {
    if (!this.mainWord() || this.busy()) return;
    this.busy.set('preview');
    this.serverError.set(null);
    this.api.previewScrabbleWords(this.competitionId(), this.payload()).subscribe({
      next: async (preview) => {
        this.busy.set(null);
        const toast = await this.toasts.create({
          message: `Valid · ${preview.total} points.`,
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
      bingo: false,
      words: this.words()
        .filter((word) => word.text)
        .map((word) => ({
          text: word.text,
          word_mult: wordMult(word),
          tiles: word.tiles.map((tile) => ({
            letter: tile.letter,
            blank: tile.blank,
            letter_mult: tile.letter_mult,
            new: true,
            id: tile.id,
          })),
        })),
    };
  }

  private patchTile(wordKey: string, tileId: string, update: (tile: DraftTile) => DraftTile): void {
    this.words.update((words) =>
      words.map((word) =>
        word.key === wordKey
          ? { ...word, tiles: word.tiles.map((tile) => (tile.id === tileId ? update(tile) : tile)) }
          : word,
      ),
    );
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

function previewDraft(words: DraftWord[], values: Record<string, number>) {
  const rows = words
    .filter((word) => word.text)
    .map((word) => {
      let letterSum = 0;
      for (const tile of word.tiles) {
        const value = tile.blank ? 0 : (values[tile.letter] ?? 0);
        const mult = tile.blank ? 1 : tile.letter_mult;
        letterSum += value * mult;
      }
      return { total: letterSum * wordMult(word) };
    });
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  return { total };
}
