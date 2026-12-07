/** A table card sized so the type stays readable after WhatsApp recompresses it. */

export interface TableCardRow {
  position: number;
  name: string;
  played: number;
  points: string;
}

export interface TableCardInput {
  name: string;
  sport: string;
  round: string;
  rows: TableCardRow[];
  url: string;
  logo: CanvasImageSource | null;
  qr: CanvasImageSource | null;
}

const WIDTH = 1080;

export function publicTableUrl(id: string): string {
  return `${location.origin}/competitions/${id}/table`;
}

export async function renderTableCard(input: TableCardInput): Promise<Blob> {
  const rows = input.rows.slice(0, 8);
  // Header, one band per row, then a footer that starts clear of the last row.
  const height = 360 + Math.max(rows.length, 1) * 88 + 360;
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not draw the table.');

  ctx.fillStyle = '#f7f6f2';
  ctx.fillRect(0, 0, WIDTH, height);

  ctx.fillStyle = '#12382c';
  ctx.fillRect(0, 0, WIDTH, 228);

  ctx.fillStyle = '#d7efe4';
  ctx.font = '700 28px sans-serif';
  ctx.fillText('FAIR MEASURE', 56, 64);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 54px sans-serif';
  const title = wrap(ctx, input.name || 'Competition', input.logo ? 760 : 960, 2);
  title.forEach((line, index) => ctx.fillText(line, 56, 128 + index * 62));

  if (input.logo) {
    drawCover(ctx, input.logo, WIDTH - 56 - 120, 54, 120);
  }

  ctx.fillStyle = '#1c1917';
  ctx.font = '600 34px sans-serif';
  const meta = [input.sport, input.round].filter(Boolean).join('  ·  ');
  ctx.fillText(meta || 'Table', 56, 292);

  const tableTop = 340;
  ctx.font = '700 26px sans-serif';
  ctx.fillStyle = '#57534e';
  ctx.fillText('#', 56, tableTop);
  ctx.fillText('Team', 140, tableTop);
  ctx.textAlign = 'right';
  ctx.fillText('P', 820, tableTop);
  ctx.fillText('Pts', WIDTH - 56, tableTop);
  ctx.textAlign = 'left';

  if (!rows.length) {
    ctx.fillStyle = '#1c1917';
    ctx.font = '600 36px sans-serif';
    ctx.fillText('No results yet', 56, tableTop + 78);
  }

  rows.forEach((row, index) => {
    const y = tableTop + 28 + index * 88;
    ctx.fillStyle = index % 2 === 0 ? '#ffffff' : '#e7f2ec';
    roundRect(ctx, 40, y, WIDTH - 80, 76, 16);
    ctx.fill();

    const baseline = y + 50;
    ctx.fillStyle = '#12382c';
    ctx.font = '700 34px sans-serif';
    ctx.fillText(String(row.position), 56, baseline);

    ctx.fillStyle = '#1c1917';
    ctx.font = '600 34px sans-serif';
    ctx.fillText(ellipsize(ctx, row.name, 620), 140, baseline);

    ctx.textAlign = 'right';
    ctx.font = '600 32px sans-serif';
    ctx.fillText(String(row.played), 820, baseline);
    ctx.font = '700 36px sans-serif';
    ctx.fillStyle = '#12382c';
    ctx.fillText(row.points, WIDTH - 56, baseline);
    ctx.textAlign = 'left';
  });

  const footer = height - 300;
  ctx.fillStyle = '#12382c';
  ctx.fillRect(0, footer, WIDTH, height - footer);

  if (input.qr) {
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, 56, footer + 36, 220, 220, 16);
    ctx.fill();
    ctx.drawImage(input.qr, 68, footer + 48, 196, 196);
  }

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 32px sans-serif';
  const captionX = input.qr ? 304 : 56;
  ctx.fillText('Scan for the live table', captionX, footer + 88);
  ctx.font = '500 26px sans-serif';
  const link = wrap(ctx, input.url, WIDTH - captionX - 56, 4);
  link.forEach((line, index) => ctx.fillText(line, captionX, footer + 136 + index * 34));

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
  if (!blob) throw new Error('Could not draw the table.');
  return blob;
}

export async function presentTableCard(
  blob: Blob,
  title: string,
  url: string,
): Promise<'shared' | 'saved' | 'cancelled'> {
  const file = new File([blob], 'fair-measure-table.jpg', { type: 'image/jpeg' });
  const payload: ShareData = { files: [file], title, text: `${title} table`, url };
  const nav = navigator as Navigator & {
    canShare?: (data?: ShareData) => boolean;
    share?: (data: ShareData) => Promise<void>;
  };
  const canFile =
    typeof nav.share === 'function' && (typeof nav.canShare !== 'function' || nav.canShare({ files: [file] }));
  if (canFile && nav.share) {
    try {
      await nav.share(payload);
      return 'shared';
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = 'fair-measure-table.jpg';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    /* The caller still tells the person the link. */
  }
  return 'saved';
}

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean).flatMap((word) => splitWord(ctx, word, max));
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (ctx.measureText(next).width <= max) {
      current = next;
      continue;
    }
    if (current) lines.push(current);
    current = word;
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && current) lines.push(ellipsize(ctx, current, max));
  return lines.slice(0, maxLines);
}

function splitWord(ctx: CanvasRenderingContext2D, word: string, max: number): string[] {
  if (ctx.measureText(word).width <= max) return [word];
  const parts: string[] = [];
  let current = '';
  for (const ch of word) {
    if (current && ctx.measureText(current + ch).width > max) {
      parts.push(current);
      current = ch;
    } else {
      current += ch;
    }
  }
  if (current) parts.push(current);
  return parts;
}

function ellipsize(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let kept = text;
  while (kept.length > 1 && ctx.measureText(`${kept}…`).width > max) kept = kept.slice(0, -1);
  return `${kept}…`;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  x: number,
  y: number,
  size: number,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, 24);
  ctx.clip();
  ctx.drawImage(image, x, y, size, size);
  ctx.restore();
}
