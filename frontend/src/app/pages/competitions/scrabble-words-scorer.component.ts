import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import {
  IonButton,
  IonSpinner,
  ToastController,
} from '@ionic/angular/standalone';

import { ApiService } from '../../core/api.service';
import { extractErrorMessage } from '../../core/error-message';
import type { Participant, ScrabbleWordsEndgame } from '../../core/models';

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
 * bingo (+50), pass / exchange / lost challenge, and add the total to the table.
 */
@Component({
  selector: 'fm-scrabble-words-scorer',
  standalone: true,
  imports: [IonButton, IonSpinner],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="solo">
      <p class="lede">
        Type every word formed on this play (main word plus any cross words). On each letter choose
        DL or TL, mark blanks if needed, then DW or TW for that word. The dictionary
        ({{ dictionary().toUpperCase() }} and online English) checks automatically as you type.
      </p>

      <div class="field">
        <span class="field-label">Player</span>
        <div class="player-cards" role="radiogroup" aria-label="Player">
          @for (row of participants(); track row.id) {
            <button
              type="button"
              class="player-card"
              role="radio"
              [class.on]="participantId() === row.id"
              [attr.aria-checked]="participantId() === row.id"
              (click)="participantId.set(row.id)"
            >
              <span class="player-initial" aria-hidden="true">{{ initial(row.name) }}</span>
              <span class="player-name">{{ row.name }}</span>
            </button>
          }
        </div>
      </div>

      @for (word of words(); track word.key; let first = $first) {
        <div class="word">
          <label>
            {{ first ? 'Word' : 'Cross word' }}
            <input
              type="text"
              maxlength="15"
              autocomplete="off"
              autocapitalize="characters"
              [value]="word.text"
              (input)="setText(word.key, value($event))"
              [placeholder]="first ? 'Type the word' : 'Type a cross word'"
              [disabled]="ended()"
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
                      [disabled]="tile.blank || ended()"
                      (click)="setLetterMult(word.key, tile.id, 1)"
                    >
                      1×
                    </button>
                    <button
                      type="button"
                      class="dl"
                      [class.on]="!tile.blank && tile.letter_mult === 2"
                      [disabled]="tile.blank || ended()"
                      (click)="setLetterMult(word.key, tile.id, 2)"
                    >
                      DL
                    </button>
                    <button
                      type="button"
                      class="tl"
                      [class.on]="!tile.blank && tile.letter_mult === 3"
                      [disabled]="tile.blank || ended()"
                      (click)="setLetterMult(word.key, tile.id, 3)"
                    >
                      TL
                    </button>
                    <button
                      type="button"
                      class="blank-btn"
                      [class.on]="tile.blank"
                      [disabled]="ended()"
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
            <button type="button" [class.on]="word.dw === 0 && word.tw === 0" [disabled]="ended()" (click)="clearWordMult(word.key)">
              None
            </button>
            <button type="button" class="dw" [class.on]="word.dw > 0" [disabled]="ended()" (click)="cycleDw(word.key)">
              DW{{ word.dw > 1 ? '×' + word.dw : '' }}
            </button>
            <button type="button" class="tw" [class.on]="word.tw > 0" [disabled]="ended()" (click)="cycleTw(word.key)">
              TW{{ word.tw > 1 ? '×' + word.tw : '' }}
            </button>
            @if (!first) {
              <button type="button" class="remove-word" [disabled]="ended()" (click)="removeWord(word.key)">
                Remove
              </button>
            }
          </div>
        </div>
      }

      @if (!ended()) {
        <button type="button" class="add-word" (click)="addWord()" [disabled]="busy() !== null">
          Add another word
        </button>
        <div class="bingo-block">
          <label class="bingo">
            <input
              type="checkbox"
              [checked]="bingo()"
              [disabled]="busy() !== null"
              (change)="setBingo($any($event.target).checked)"
            />
            Bingo (+50)
            @if (autoBingo() && !overrodeBingo()) {
              <em>· auto (7 tiles)</em>
            }
          </label>
          <p class="bingo-hint">
            Bingo means you used all 7 tiles from your rack on this turn. That earns a 50-point bonus
            on top of the word score. Turn it on when every tile played came from a full rack.
          </p>
        </div>
      }

      <p class="total" aria-live="polite">
        Total: <strong>{{ displayTotal() }}</strong>
        @if (bingo() && hasWords()) {
          <em class="bingo-tag">+50 bingo</em>
        }
        @if (dictStatus() === 'checking') {
          <small class="dict-status">Checking dictionary…</small>
        } @else if (dictStatus() === 'valid') {
          <small class="dict-status ok">Dictionary OK</small>
        }
      </p>

      @if (serverError()) {
        <p class="err" role="alert">{{ serverError() }}</p>
      }

      @if (!ended()) {
        <div class="actions">
          <ion-button
            expand="block"
            color="primary"
            (click)="submit('play')"
            [disabled]="!canAdd()"
          >
            @if (busy() === 'submit') {
              <ion-spinner name="crescent" />
            } @else if (dictStatus() === 'checking') {
              Checking…
            } @else {
              Add {{ displayTotal() }} to table
            }
          </ion-button>
          <div class="turn-types">
            <ion-button expand="block" fill="outline" (click)="submit('pass')" [disabled]="!canZeroTurn()">
              Pass
            </ion-button>
            <ion-button expand="block" fill="outline" (click)="submit('exchange')" [disabled]="!canZeroTurn()">
              Exchange
            </ion-button>
            <ion-button
              expand="block"
              fill="outline"
              (click)="submit('challenge_lost')"
              [disabled]="!canZeroTurn()"
            >
              Lost challenge
            </ion-button>
          </div>
        </div>
      } @else {
        <p class="ended-note" role="status">
          Game ended.
          @if (endgame()?.stalemate) {
            Stalemate — leftover tiles subtracted, no going-out bonus.
          } @else if (wentOutName(); as name) {
            {{ name }} went out and received the leftover bonus.
          }
        </p>
      }

      <div class="endgame">
        <h3>End game</h3>
        <p class="lede">
          Enter leftover tiles on each rack. Leave a rack empty if that player went out (used all
          tiles). Everyone loses their leftover tile values; the player who went out also gains
          everyone else’s leftover points. For a stalemate (no one can play / everyone passed),
          tick that box so nobody gets the going-out bonus. If totals are still tied after that,
          the higher score before leftovers ranks first.
        </p>
        @for (row of participants(); track row.id) {
          <label class="field">
            {{ row.name }} — leftover tiles
            <input
              type="text"
              maxlength="15"
              autocomplete="off"
              autocapitalize="characters"
              [value]="racks()[row.id] || ''"
              (input)="setRack(row.id, value($event))"
              placeholder="e.g. QST"
              [disabled]="busy() !== null"
            />
          </label>
        }
        <label class="stalemate">
          <input
            type="checkbox"
            [checked]="stalemate()"
            (change)="stalemate.set($any($event.target).checked)"
            [disabled]="busy() !== null"
          />
          Stalemate — nobody went out
        </label>
        <div class="actions">
          <ion-button expand="block" color="primary" (click)="endGame()" [disabled]="busy() || !participants().length">
            @if (busy() === 'end') {
              <ion-spinner name="crescent" />
            } @else {
              {{ ended() ? 'Re-apply end game' : 'End game' }}
            }
          </ion-button>
          @if (ended()) {
            <ion-button expand="block" fill="outline" (click)="undoEndGame()" [disabled]="busy() !== null">
              @if (busy() === 'clear') {
                <ion-spinner name="crescent" />
              } @else {
                Undo end game
              }
            </ion-button>
          }
        </div>
        @if (endgame(); as endedGame) {
          <ul class="end-summary">
            @for (row of endedGame.racks; track row.participant) {
              <li>
                <strong>{{ row.name }}</strong>
                <span>
                  {{ row.letters || 'went out' }}
                  · {{ row.unplayed }} leftover
                  @if (row.tiles_out) {
                    · +{{ row.tiles_out }} going out
                  }
                </span>
              </li>
            }
          </ul>
        }
      </div>
    </section>
  `,
  styles: `
    .solo {
      display: grid;
      gap: 14px;
      padding: 8px 32px 24px;
      color: var(--ion-text-color, var(--fm-ink, #111));
      box-sizing: border-box;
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
    .field-label {
      font-weight: 700;
    }
    .player-cards {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
      gap: 10px;
    }
    .player-card {
      display: grid;
      justify-items: center;
      align-content: center;
      gap: 8px;
      min-height: 96px;
      padding: 14px 12px;
      border: 2px solid var(--fm-line, var(--ion-color-step-200, #d7dde5));
      border-radius: 14px;
      background: var(--ion-item-background, var(--ion-background-color, #fff));
      color: var(--ion-text-color, #111);
      font: inherit;
      text-align: center;
      cursor: pointer;
    }
    .player-card.on {
      border-color: var(--ion-color-primary);
      background: color-mix(in srgb, var(--ion-color-primary) 14%, var(--ion-background-color, #fff));
    }
    .player-initial {
      display: grid;
      place-items: center;
      width: 40px;
      height: 40px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--ion-color-primary) 18%, transparent);
      color: var(--ion-color-primary);
      font-weight: 800;
      font-size: 1rem;
    }
    .player-name {
      font-size: 0.9rem;
      font-weight: 700;
      line-height: 1.3;
      word-break: break-word;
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
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 8px;
    }
    .dict-status {
      font-size: 0.85rem;
      font-weight: 600;
      color: var(--ion-color-medium);
    }
    .dict-status.ok {
      color: var(--ion-color-success, #2dd36f);
    }
    .err {
      margin: 0;
      color: var(--ion-color-danger);
    }
    .actions {
      display: grid;
    }
    .add-word,
    .remove-word {
      min-height: 40px;
      padding: 0 12px;
      border: 1px dashed var(--fm-line, var(--ion-color-step-200, #d7dde5));
      border-radius: 12px;
      background: transparent;
      color: inherit;
      font: inherit;
      font-weight: 700;
      cursor: pointer;
      justify-self: start;
    }
    .remove-word {
      border-style: solid;
      border-radius: 999px;
    }
    .endgame {
      display: grid;
      gap: 12px;
      margin-top: 8px;
      padding-top: 16px;
      border-top: 1px solid var(--fm-line, var(--ion-color-step-200, #d7dde5));
    }
    .endgame h3 {
      margin: 0;
      font-size: 1.05rem;
    }
    .stalemate {
      display: flex;
      align-items: center;
      gap: 8px;
      font-weight: 600;
    }
    .ended-note {
      margin: 0;
      padding: 10px 12px;
      border-radius: 12px;
      background: color-mix(in srgb, var(--ion-color-primary) 12%, transparent);
      line-height: 1.4;
    }
    .end-summary {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 8px;
    }
    .end-summary li {
      display: grid;
      gap: 2px;
      font-size: 0.92rem;
    }
    .end-summary span {
      color: var(--ion-color-medium);
    }
    .bingo-block {
      display: grid;
      gap: 4px;
    }
    .bingo {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0;
      font-weight: 700;
      font-size: 0.95rem;
    }
    .bingo em {
      font-style: normal;
      font-weight: 600;
      color: var(--ion-color-medium);
    }
    .bingo-hint {
      margin: 0;
      font-size: 0.82rem;
      font-weight: 500;
      line-height: 1.4;
      color: var(--ion-color-medium);
    }
    .bingo-tag {
      margin-left: 8px;
      font-style: normal;
      font-weight: 700;
      color: var(--ion-color-primary);
    }
    .turn-types {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
    }
    .turn-types ion-button {
      margin: 0;
    }
  `,
})
export class ScrabbleWordsScorerComponent {
  private readonly api = inject(ApiService);
  private readonly toasts = inject(ToastController);
  private readonly destroyRef = inject(DestroyRef);

  readonly competitionId = input.required<string>();
  readonly participants = input<Participant[]>([]);
  readonly dictionary = input('csw');
  readonly recorded = output<void>();

  readonly words = signal<DraftWord[]>([emptyWord()]);
  readonly participantId = signal('');
  readonly bingo = signal(false);
  readonly busy = signal<'submit' | 'end' | 'clear' | null>(null);
  readonly serverError = signal<string | null>(null);
  readonly endgame = signal<ScrabbleWordsEndgame | null>(null);
  readonly racks = signal<Record<string, string>>({});
  readonly stalemate = signal(false);
  readonly dictStatus = signal<'idle' | 'checking' | 'valid' | 'invalid'>('idle');
  readonly serverTotal = signal<number | null>(null);

  private checkTimer: ReturnType<typeof setTimeout> | null = null;
  private checkSeq = 0;
  private overrode = false;

  readonly hasWords = computed(() => this.words().some((word) => word.text.trim().length > 0));
  readonly autoBingo = computed(() => uniqueNewTiles(this.words()) >= 7);
  readonly localPreview = computed(() => previewDraft(this.words(), ENGLISH_VALUES, this.bingo()));
  readonly displayTotal = computed(() => this.serverTotal() ?? this.localPreview().total);
  readonly canAdd = computed(
    () =>
      this.dictStatus() === 'valid' &&
      !!this.participantId() &&
      this.hasWords() &&
      !this.busy() &&
      !this.ended(),
  );
  readonly canZeroTurn = computed(
    () => !!this.participantId() && !this.busy() && !this.ended(),
  );
  readonly ended = computed(() => !!this.endgame());
  readonly wentOutName = computed(() => {
    const ended = this.endgame();
    if (!ended?.went_out) return null;
    return ended.racks.find((row) => row.participant === ended.went_out)?.name ?? null;
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      if (this.checkTimer) clearTimeout(this.checkTimer);
    });
    effect(() => {
      const rows = this.participants();
      const current = this.participantId();
      if (!rows.length) return;
      if (!current || !rows.some((row) => row.id === current)) {
        this.participantId.set(rows[0].id);
      }
      this.racks.update((currentRacks) => {
        const next = { ...currentRacks };
        for (const row of rows) {
          if (!(row.id in next)) next[row.id] = '';
        }
        return next;
      });
    });
    effect(() => {
      const id = this.competitionId();
      if (!id) return;
      this.api.getScrabbleWordsEndgame(id).subscribe({
        next: (res) => {
          this.endgame.set(res.endgame);
          this.hydrateRacks(res.endgame);
        },
      });
    });
  }

  setRack(participantId: string, letters: string): void {
    this.racks.update((racks) => ({
      ...racks,
      [participantId]: letters.toUpperCase().replace(/[^A-Z?]/g, ''),
    }));
  }

  initial(name: string): string {
    const trimmed = name.trim();
    return trimmed ? trimmed.charAt(0).toUpperCase() : '?';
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
    this.syncBingo();
    this.scheduleDictionaryCheck();
  }

  overrodeBingo(): boolean {
    return this.overrode;
  }

  setBingo(on: boolean): void {
    this.overrode = true;
    this.bingo.set(on);
    if (this.dictStatus() === 'valid') {
      this.scheduleDictionaryCheck({ scoreOnly: true });
    }
  }

  private syncBingo(): void {
    if (this.overrode) return;
    this.bingo.set(this.autoBingo());
  }

  setLetterMult(wordKey: string, tileId: string, mult: number): void {
    this.patchTile(wordKey, tileId, (tile) => {
      if (tile.blank) return tile;
      return { ...tile, letter_mult: mult };
    });
    this.scheduleDictionaryCheck({ scoreOnly: true });
  }

  toggleBlank(wordKey: string, tileId: string): void {
    this.patchTile(wordKey, tileId, (tile) => ({
      ...tile,
      blank: !tile.blank,
      letter_mult: tile.blank ? tile.letter_mult : 1,
    }));
    this.scheduleDictionaryCheck({ scoreOnly: true });
  }

  cycleDw(key: string): void {
    this.words.update((words) =>
      words.map((word) => (word.key === key ? { ...word, dw: word.dw === 2 ? 0 : word.dw + 1, tw: 0 } : word)),
    );
    this.scheduleDictionaryCheck({ scoreOnly: true });
  }

  cycleTw(key: string): void {
    this.words.update((words) =>
      words.map((word) => (word.key === key ? { ...word, tw: word.tw === 2 ? 0 : word.tw + 1, dw: 0 } : word)),
    );
    this.scheduleDictionaryCheck({ scoreOnly: true });
  }

  clearWordMult(key: string): void {
    this.words.update((words) => words.map((word) => (word.key === key ? { ...word, dw: 0, tw: 0 } : word)));
    this.scheduleDictionaryCheck({ scoreOnly: true });
  }

  addWord(): void {
    if (this.ended()) return;
    this.words.update((words) => [...words, emptyWord()]);
    this.syncBingo();
  }

  removeWord(key: string): void {
    this.words.update((words) => {
      const next = words.filter((word) => word.key !== key);
      return next.length ? next : [emptyWord()];
    });
    this.syncBingo();
    this.scheduleDictionaryCheck();
  }

  private scheduleDictionaryCheck(options?: { scoreOnly?: boolean }): void {
    if (this.ended()) return;
    if (this.checkTimer) clearTimeout(this.checkTimer);
    const filled = this.words().filter((word) => word.text.trim());
    if (!filled.length) {
      this.checkSeq += 1;
      this.dictStatus.set('idle');
      this.serverError.set(null);
      this.serverTotal.set(null);
      return;
    }
    // Premium-only edits keep a prior valid dictionary result and refresh the score.
    if (options?.scoreOnly && this.dictStatus() === 'valid') {
      this.serverTotal.set(this.localPreview().total);
      this.checkTimer = setTimeout(() => this.runDictionaryCheck({ keepValid: true }), 350);
      return;
    }
    this.dictStatus.set('checking');
    this.serverError.set(null);
    this.serverTotal.set(null);
    this.checkTimer = setTimeout(() => this.runDictionaryCheck(), 400);
  }

  private runDictionaryCheck(options?: { keepValid?: boolean }): void {
    if (this.ended() || !this.hasWords()) return;
    const seq = ++this.checkSeq;
    if (!options?.keepValid) this.dictStatus.set('checking');
    this.api.previewScrabbleWords(this.competitionId(), this.payload('play')).subscribe({
      next: (preview) => {
        if (seq !== this.checkSeq) return;
        this.dictStatus.set('valid');
        this.serverError.set(null);
        this.serverTotal.set(preview.total);
        if (typeof preview.bingo === 'boolean' && !this.overrode) {
          this.bingo.set(preview.bingo);
        }
      },
      error: (err: unknown) => {
        if (seq !== this.checkSeq) return;
        this.dictStatus.set('invalid');
        this.serverTotal.set(null);
        this.serverError.set(extractErrorMessage(err, 'That word is not valid.'));
      },
    });
  }

  submit(type: 'play' | 'pass' | 'exchange' | 'challenge_lost' = 'play'): void {
    if (type === 'play') {
      if (!this.canAdd()) return;
    } else if (!this.canZeroTurn()) {
      return;
    }
    this.busy.set('submit');
    this.serverError.set(null);
    this.api.submitScrabbleWords(this.competitionId(), this.payload(type)).subscribe({
      next: async (result) => {
        this.busy.set(null);
        this.words.set([emptyWord()]);
        this.bingo.set(false);
        this.overrode = false;
        this.dictStatus.set('idle');
        this.serverTotal.set(null);
        this.serverError.set(null);
        this.recorded.emit();
        const awarded = Number(result.awarded);
        const label =
          type === 'pass'
            ? 'Pass recorded (0 points).'
            : type === 'exchange'
              ? 'Exchange recorded (0 points).'
              : type === 'challenge_lost'
                ? 'Lost challenge recorded (0 points).'
                : `Added ${Number.isFinite(awarded) && awarded === 1 ? '1 point' : `${result.awarded} points`} to the table.`;
        const toast = await this.toasts.create({
          message: label,
          duration: 2400,
          color: 'success',
        });
        await toast.present();
      },
      error: (err: unknown) => {
        this.busy.set(null);
        if (type === 'play') this.dictStatus.set('invalid');
        this.serverError.set(extractErrorMessage(err, 'Could not record that turn.'));
      },
    });
  }

  endGame(): void {
    if (this.busy() || !this.participants().length) return;
    this.busy.set('end');
    this.serverError.set(null);
    const racks = this.participants().map((row) => ({
      participant: row.id,
      letters: this.racks()[row.id] ?? '',
    }));
    this.api
      .endScrabbleWordsGame(this.competitionId(), {
        racks,
        stalemate: this.stalemate(),
      })
      .subscribe({
        next: async (res) => {
          this.busy.set(null);
          this.endgame.set(res.endgame);
          this.hydrateRacks(res.endgame);
          this.recorded.emit();
          const toast = await this.toasts.create({
            message: 'End-game tile adjustments applied to the table.',
            duration: 2600,
            color: 'success',
          });
          await toast.present();
        },
        error: (err: unknown) => {
          this.busy.set(null);
          this.serverError.set(extractErrorMessage(err, 'Could not end the game.'));
        },
      });
  }

  undoEndGame(): void {
    if (this.busy()) return;
    this.busy.set('clear');
    this.serverError.set(null);
    this.api.endScrabbleWordsGame(this.competitionId(), { clear: true }).subscribe({
      next: async () => {
        this.busy.set(null);
        this.endgame.set(null);
        this.recorded.emit();
        const toast = await this.toasts.create({
          message: 'End game cleared. You can record words again.',
          duration: 2400,
          color: 'success',
        });
        await toast.present();
      },
      error: (err: unknown) => {
        this.busy.set(null);
        this.serverError.set(extractErrorMessage(err, 'Could not undo end game.'));
      },
    });
  }

  private hydrateRacks(endgame: ScrabbleWordsEndgame | null): void {
    if (!endgame?.racks?.length) return;
    const next: Record<string, string> = { ...this.racks() };
    for (const row of endgame.racks) {
      next[row.participant] = row.letters || '';
    }
    this.racks.set(next);
    this.stalemate.set(!!endgame.stalemate);
  }

  private payload(type: 'play' | 'pass' | 'exchange' | 'challenge_lost' = 'play'): Record<string, unknown> {
    if (type !== 'play') {
      return {
        type,
        participant: this.participantId(),
        bingo: false,
        words: [],
      };
    }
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

function uniqueNewTiles(words: DraftWord[]): number {
  const seen = new Set<string>();
  for (const word of words) {
    for (const tile of word.tiles) {
      if (tile.new) seen.add(tile.id || `${tile.letter}-${seen.size}`);
    }
  }
  return seen.size;
}

function previewDraft(words: DraftWord[], values: Record<string, number>, bingo: boolean) {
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
  let total = rows.reduce((sum, row) => sum + row.total, 0);
  if (bingo) total += 50;
  return { total, bingo };
}
