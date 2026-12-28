import type { KidsWheelSlice } from '../../core/kids.models';
import { kidsCategoryLook, kidsPoints } from '../../core/kids-ui';

export interface ShareCard {
  title: string;
  subtitle: string;
  name: string;
  total: string;
  slices: KidsWheelSlice[];
  lines: string[];
}

function resolve(color: string): string {
  const match = /var\((--[^)]+)\)/.exec(color);
  if (!match) return color;
  return getComputedStyle(document.documentElement).getPropertyValue(match[1]).trim() || '#0e7490';
}

/** Draw one child's report as an image and share or download it. */
export async function shareKidsCard(card: ShareCard): Promise<void> {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const font = (weight: number, size: number) => `${weight} ${size}px system-ui, sans-serif`;

  const bg = ctx.createLinearGradient(0, 0, 1080, 1350);
  bg.addColorStop(0, '#0e7490');
  bg.addColorStop(1, '#134e4a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, 1350);

  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.font = font(700, 40);
  ctx.fillText(card.title, 540, 110);
  ctx.font = font(800, 84);
  ctx.fillText(card.name, 540, 220, 960);
  ctx.font = font(500, 34);
  ctx.fillText(card.subtitle, 540, 280, 960);

  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.roundRect(60, 330, 960, 940, 40);
  ctx.fill();

  const cx = 540;
  const cy = 590;
  const r = 170;
  ctx.lineWidth = 56;
  ctx.strokeStyle = '#eef2f6';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  const share = (Math.PI * 2) / Math.max(card.slices.length, 1);
  card.slices.forEach((slice, index) => {
    const pct = Math.min(Math.max(slice.percent, 0), 100) / 100;
    if (pct <= 0) return;
    const start = -Math.PI / 2 + index * share;
    ctx.strokeStyle = resolve(kidsCategoryLook(slice.key).color);
    ctx.beginPath();
    ctx.arc(cx, cy, r, start, start + Math.max((share - 0.06) * pct, 0.04));
    ctx.stroke();
  });
  ctx.fillStyle = '#0f172a';
  ctx.font = font(800, 80);
  ctx.fillText(kidsPoints(card.total), cx, cy + 20);
  ctx.fillStyle = '#64748b';
  ctx.font = font(700, 28);
  ctx.fillText('POINTS', cx, cy + 64);

  let y = 860;
  ctx.textAlign = 'left';
  card.slices.forEach((slice, index) => {
    const x = index % 2 === 0 ? 120 : 570;
    const row = y + Math.floor(index / 2) * 56;
    ctx.fillStyle = resolve(kidsCategoryLook(slice.key).color);
    ctx.fillRect(x, row - 24, 26, 26);
    ctx.fillStyle = '#0f172a';
    ctx.font = font(600, 32);
    ctx.fillText(`${slice.label} ${slice.percent}%`, x + 42, row, 360);
  });
  y += Math.ceil(card.slices.length / 2) * 56 + 30;
  ctx.fillStyle = '#334155';
  ctx.font = font(500, 30);
  for (const line of card.lines) {
    if (y > 1230) break;
    ctx.fillText(line, 120, y, 840);
    y += 46;
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font = font(700, 28);
  ctx.fillText('Fair Measure', 540, 1320);

  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  if (!blob) return;
  const filename = `${card.name}-${card.title}.png`.toLowerCase().replace(/[^a-z0-9.]+/g, '-');
  const file = new File([blob], filename, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: card.title });
      return;
    } catch (err) {
      if ((err as DOMException).name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
