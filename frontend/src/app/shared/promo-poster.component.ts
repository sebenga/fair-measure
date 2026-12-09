import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { IonIcon, ToastController } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { downloadOutline, printOutline, shareSocialOutline } from 'ionicons/icons';

const POSTER_JPG = 'assets/marketing/fair-measure-poster.jpg';
const POSTER_PDF = 'assets/marketing/fair-measure-poster.pdf';

/**
 * Fair Measure marketing poster: preview, download PDF/JPG, print, and share.
 */
@Component({
  selector: 'fm-promo-poster',
  standalone: true,
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="promo" [class.compact]="compact()">
      <div class="copy">
        <p class="eyebrow">{{ eyebrow() }}</p>
        <h2>{{ heading() }}</h2>
        <p class="lede">
          {{
            lede() ||
              'Print it for the clubhouse, WhatsApp it to organisers, or download the PDF for partners.'
          }}
        </p>
        <div class="actions">
          <a class="primary" [href]="pdfHref" download="fair-measure-poster.pdf">
            <ion-icon name="download-outline" aria-hidden="true" />
            Download PDF
          </a>
          <a class="ghost" [href]="jpgHref" download="fair-measure-poster.jpg">
            <ion-icon name="download-outline" aria-hidden="true" />
            Download image
          </a>
          <button type="button" class="ghost" (click)="printPoster()" [disabled]="busy()">
            <ion-icon name="print-outline" aria-hidden="true" />
            Print
          </button>
          <button type="button" class="ghost" (click)="sharePoster()" [disabled]="busy()">
            <ion-icon name="share-social-outline" aria-hidden="true" />
            {{ busy() ? 'Preparing…' : 'Share' }}
          </button>
        </div>
      </div>
      <figure>
        <img
          [src]="jpgHref"
          width="900"
          height="1273"
          alt="Fair Measure poster: build any competition, then run it"
          loading="lazy"
        />
      </figure>
    </section>
  `,
  styles: `
    .promo {
      display: grid;
      gap: 20px;
      align-items: start;
    }

    @media (min-width: 820px) {
      .promo:not(.compact) {
        grid-template-columns: minmax(0, 1.05fr) minmax(240px, 0.85fr);
        gap: 28px;
        align-items: center;
      }
    }

    .eyebrow {
      margin: 0 0 6px;
      color: var(--ion-color-primary, #0f766e);
      font-size: 0.78rem;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
    }

    h2 {
      margin: 0 0 8px;
      font-size: clamp(1.35rem, 2.4vw, 1.85rem);
      line-height: 1.15;
    }

    .lede {
      margin: 0 0 16px;
      color: var(--ion-color-medium, #5b6572);
      line-height: 1.45;
      max-width: 42ch;
    }

    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }

    .actions a,
    .actions button {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-height: 42px;
      padding: 0 14px;
      border-radius: 12px;
      border: 1px solid transparent;
      font: inherit;
      font-weight: 700;
      text-decoration: none;
      cursor: pointer;
    }

    .actions .primary {
      background: var(--ion-color-primary, #0f766e);
      color: #fff;
    }

    .actions .ghost {
      background: color-mix(in srgb, var(--ion-color-primary, #0f766e) 10%, transparent);
      border-color: color-mix(in srgb, var(--ion-color-primary, #0f766e) 28%, transparent);
      color: inherit;
    }

    .actions button:disabled {
      opacity: 0.7;
      cursor: wait;
    }

    figure {
      margin: 0;
      border-radius: 16px;
      overflow: hidden;
      box-shadow: 0 18px 40px rgba(11, 18, 32, 0.14);
      background: #0b1220;
    }

    figure img {
      display: block;
      width: 100%;
      height: auto;
    }

    .compact figure {
      max-width: 360px;
    }
  `,
})
export class PromoPosterComponent {
  private readonly toasts = inject(ToastController);

  readonly eyebrow = input('Marketing');
  readonly heading = input('Fair Measure poster');
  readonly lede = input('');
  readonly compact = input(false);

  readonly jpgHref = POSTER_JPG;
  readonly pdfHref = POSTER_PDF;
  readonly busy = signal(false);

  constructor() {
    addIcons({ downloadOutline, printOutline, shareSocialOutline });
  }

  async printPoster(): Promise<void> {
    const win = window.open('', '_blank', 'noopener,noreferrer,width=720,height=960');
    if (!win) {
      const toast = await this.toasts.create({
        message: 'Allow pop-ups to print the poster.',
        duration: 2800,
      });
      await toast.present();
      return;
    }
    win.document.write(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Fair Measure poster</title>
  <style>
    @page { margin: 0; }
    html, body { margin: 0; background: #fff; }
    img { display: block; width: 100%; height: auto; }
    @media print {
      img { width: 100%; max-height: 100vh; object-fit: contain; }
    }
  </style>
</head>
<body>
  <img src="${POSTER_JPG}" alt="Fair Measure poster" />
  <script>
    const img = document.querySelector('img');
    const go = () => { window.focus(); window.print(); };
    if (img.complete) go();
    else img.addEventListener('load', go);
    img.addEventListener('error', go);
  </script>
</body>
</html>`);
    win.document.close();
  }

  async sharePoster(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    const text =
      'Fair Measure — build any competition you can describe, then run it.\n' +
      'https://fair-measure.com/login';
    try {
      const file = await this.posterFile();
      if (file && typeof navigator.share === 'function') {
        const payload: ShareData = {
          title: 'Fair Measure',
          text,
          files: [file],
        };
        if (!navigator.canShare || navigator.canShare(payload)) {
          await navigator.share(payload);
          return;
        }
      }
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: 'Fair Measure', text, url: 'https://fair-measure.com/login' });
        return;
      }
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    } finally {
      this.busy.set(false);
    }
  }

  private async posterFile(): Promise<File | null> {
    try {
      const response = await fetch(POSTER_JPG);
      if (!response.ok) return null;
      const blob = await response.blob();
      return new File([blob], 'fair-measure-poster.jpg', { type: blob.type || 'image/jpeg' });
    } catch {
      return null;
    }
  }
}
