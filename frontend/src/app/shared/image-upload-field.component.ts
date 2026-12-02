import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  ViewChild,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { IonIcon, IonSpinner } from '@ionic/angular/standalone';

import { extractErrorMessage } from '../core/error-message';
import { UploadService } from '../core/upload.service';

/** Pick a photo, upload it, and emit the public URL when ready. */
@Component({
  selector: 'fm-image-upload-field',
  standalone: true,
  imports: [IonIcon, IonSpinner],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="field" [class.wide]="wide()" [class.has-image]="!!displayUrl()">
      <div
        class="preview"
        [style.background-image]="displayUrl() ? 'url(' + displayUrl() + ')' : null"
      >
        @if (!displayUrl()) {
          <ion-icon [name]="icon()" aria-hidden="true" />
        }
      </div>
      <div class="copy">
        <strong>{{ label() }}</strong>
        @if (hint()) {
          <small>{{ hint() }}</small>
        }
        <div class="actions">
          <button
            type="button"
            class="btn"
            [disabled]="busy() || disabled()"
            (click)="openPicker()"
          >
            @if (busy()) {
              <ion-spinner name="crescent" />
              Uploading…
            } @else {
              {{ displayUrl() ? 'Replace photo' : 'Upload photo' }}
            }
          </button>
          <!-- Keep the file input always enabled: disabling it after one pick
               breaks the next open on Safari / iOS until a full refresh. -->
          <input
            #fileInput
            type="file"
            accept="image/*"
            tabindex="-1"
            aria-hidden="true"
            class="file"
            (change)="pick($event)"
          />
          @if (displayUrl() && !busy() && !disabled()) {
            <button type="button" class="clear" (click)="clear()">Remove</button>
          }
        </div>
        @if (error()) {
          <p class="err" role="alert">{{ error() }}</p>
        }
      </div>
    </div>
  `,
  styles: `
    .field {
      display: grid;
      grid-template-columns: 72px 1fr;
      gap: 12px;
      align-items: center;
      padding: 12px 14px;
      border: 1px solid var(--fm-line, #e2e8f0);
      border-radius: 16px;
      background: var(--fm-surface, #fff);
    }
    .field.wide {
      grid-template-columns: 1fr;
    }
    .preview {
      display: grid;
      place-items: center;
      width: 72px;
      height: 72px;
      border-radius: 16px;
      background: var(--ion-color-step-100, #eceff3) center / cover no-repeat;
      color: var(--ion-color-medium);
      overflow: hidden;
    }
    .field.wide .preview {
      width: 100%;
      height: 120px;
      border-radius: 12px;
    }
    .preview ion-icon {
      font-size: 1.6rem;
    }
    .copy {
      display: grid;
      gap: 4px;
      min-width: 0;
    }
    .copy strong {
      font-size: 0.95rem;
    }
    .copy small {
      color: var(--ion-color-medium);
      line-height: 1.35;
    }
    .actions {
      position: relative;
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 4px;
    }
    .file {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 34px;
      padding: 0 12px;
      border: 0;
      border-radius: 999px;
      background: var(--fm-gradient, linear-gradient(135deg, #0f766e, #0ea5e9));
      color: #fff;
      font: inherit;
      font-size: 0.82rem;
      font-weight: 700;
      cursor: pointer;
    }
    .btn:disabled {
      opacity: 0.65;
      cursor: wait;
    }
    .clear {
      min-height: 34px;
      padding: 0 12px;
      border: 1px solid var(--fm-line, #e2e8f0);
      border-radius: 999px;
      background: transparent;
      color: var(--ion-color-medium);
      font: inherit;
      font-size: 0.82rem;
      font-weight: 700;
      cursor: pointer;
    }
    .err {
      margin: 2px 0 0;
      color: var(--ion-color-danger);
      font-size: 0.8rem;
    }
  `,
})
export class ImageUploadFieldComponent {
  private readonly uploads = inject(UploadService);

  @ViewChild('fileInput') private fileInput?: ElementRef<HTMLInputElement>;

  readonly label = input.required<string>();
  readonly hint = input('');
  readonly icon = input('image-outline');
  readonly url = input<string | null | undefined>('');
  readonly wide = input(false);
  readonly disabled = input(false);
  readonly competitionId = input<string | undefined>(undefined);
  readonly changed = output<string>();

  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  /** Keeps the preview current while the parent persists the URL. */
  private readonly localUrl = signal<string | null>(null);

  readonly displayUrl = computed(() => this.localUrl() ?? this.url() ?? '');

  openPicker(): void {
    if (this.busy() || this.disabled()) return;
    this.error.set(null);
    const input = this.fileInput?.nativeElement;
    if (!input) return;
    input.value = '';
    input.click();
  }

  pick(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.busy() || this.disabled()) return;
    if (!file.type.startsWith('image/')) {
      this.error.set('Choose a photo (JPG, PNG or similar).');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.uploads.upload({ file, competitionId: this.competitionId() }).subscribe({
      next: (asset) => {
        this.busy.set(false);
        const next = asset.url || asset.thumbnail_url || '';
        if (!next) {
          this.error.set('Upload finished but no image URL came back.');
          return;
        }
        this.localUrl.set(next);
        this.changed.emit(next);
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.error.set(extractErrorMessage(err, 'Could not upload that photo.'));
      },
    });
  }

  clear(): void {
    this.error.set(null);
    this.localUrl.set('');
    this.changed.emit('');
  }
}
