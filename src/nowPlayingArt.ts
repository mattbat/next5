/**
 * The album art for the practice timer track (PR7c): a 512 × 512 card in the
 * app's colors with the next5 icon, the block, each station with its coach,
 * and when the drill ends. Shown on the lock screen and Apple Watch.
 */
import type { NowPlayingArt } from './domain/nowPlaying';

const SIZE = 512;
const PAD = 36;
const ACCENT = '#ff9a4a';
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

let icon: Promise<HTMLImageElement | null> | null = null;

function loadIcon(): Promise<HTMLImageElement | null> {
  icon ??= new Promise((resolve) => {
    if (typeof Image === 'undefined') return resolve(null);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = `${import.meta.env.BASE_URL}pwa-192x192.png`;
  });
  return icon;
}

/** Cuts `text` with "…" so it fits `width`. */
function fit(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

/** The card as a PNG data URL, or undefined where drawing isn't possible. */
export async function drawArt(art: NowPlayingArt): Promise<string | undefined> {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    // No canvas.
  }
  if (!ctx) return undefined;
  const width = SIZE - 2 * PAD;

  // The court-blue background of the app icon.
  const bg = ctx.createLinearGradient(0, 0, SIZE, SIZE);
  bg.addColorStop(0, '#1f3a80');
  bg.addColorStop(1, '#0b1636');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, SIZE, SIZE);

  // Header: icon, "next5", and the block.
  const img = await loadIcon();
  let x = PAD;
  if (img) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(PAD, PAD, 56, 56, 12);
    ctx.clip();
    ctx.drawImage(img, PAD, PAD, 56, 56);
    ctx.restore();
    x += 68;
  }
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 34px ${FONT}`;
  ctx.fillText('next5', x, PAD + 28);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = `600 26px ${FONT}`;
  ctx.fillText(art.header, SIZE - PAD, PAD + 28);
  ctx.textAlign = 'left';

  // Stations: drill, then who's coaching it. Fewer stations get bigger type.
  const shown = art.stations.slice(0, 4);
  const big = shown.length === 1 ? 48 : shown.length === 2 ? 38 : 30;
  const small = Math.round(big * 0.7);
  const rowGap = shown.length === 1 ? 0 : 18;
  const rowHeight = big + (shown.some((s) => s.who) ? small + 8 : 0);
  const top = 130;
  const room = 360 - top;
  let y = top + Math.max(0, (room - shown.length * rowHeight - (shown.length - 1) * rowGap) / 2);
  ctx.textBaseline = 'top';
  for (const s of shown) {
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${big}px ${FONT}`;
    ctx.fillText(fit(ctx, s.drill, width), PAD, y);
    if (s.who) {
      ctx.fillStyle = 'rgba(255,255,255,0.72)';
      ctx.font = `500 ${small}px ${FONT}`;
      ctx.fillText(fit(ctx, s.who, width), PAD, y + big + 8);
    }
    y += rowHeight + rowGap;
  }
  if (art.stations.length > shown.length) {
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.font = `500 22px ${FONT}`;
    ctx.fillText(`+ ${art.stations.length - shown.length} more`, PAD, Math.min(y, 360));
  }

  // Footer: when it ends, and the rotations or what's next.
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(PAD, 380, width, 2);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = ACCENT;
  ctx.font = `800 44px ${FONT}`;
  ctx.fillText(fit(ctx, art.footer, width), PAD, 438);
  if (art.note) {
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.font = `500 24px ${FONT}`;
    ctx.fillText(fit(ctx, art.note, width), PAD, 478);
  }

  try {
    return canvas.toDataURL('image/png');
  } catch {
    return undefined;
  }
}
