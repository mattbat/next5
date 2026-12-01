/**
 * The album art for the practice timer track (PR7c): a 512 × 512 card in the
 * app's colors, in type big enough for a watch: the block, when the drill
 * ends, one line per station (coach, then drill), and the rotation times or
 * what's next, with the next5 icon small in a corner.
 */
import type { NowPlayingArt } from './domain/nowPlaying';

const SIZE = 512;
const PAD = 32;
const ICON = 48;
const ACCENT = '#ff9a4a';
const DIM = 'rgba(255,255,255,0.75)';
const BOX = 172;
const PACE = {
  ahead: { fill: '#16a34a', word: 'AHEAD' },
  behind: { fill: '#e11d48', word: 'BEHIND' },
  onTime: { fill: 'rgba(255,255,255,0.22)', word: 'ON TIME' },
} as const;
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
  const line = (text: string, x: number, y: number, size: number, weight: number, color: string, room = width) => {
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.fillStyle = color;
    const fitted = fit(ctx, text, room);
    ctx.fillText(fitted, x, y);
    return ctx.measureText(fitted).width;
  };

  const measure = (text: string, px: number, weight: number) => {
    ctx.font = `${weight} ${px}px ${FONT}`;
    return ctx.measureText(text).width;
  };

  // The court-blue background of the app icon.
  const bg = ctx.createLinearGradient(0, 0, SIZE, SIZE);
  bg.addColorStop(0, '#1f3a80');
  bg.addColorStop(1, '#0b1636');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  // Top: the block, with the next5 icon small in the corner.
  const img = await loadIcon();
  if (img) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(SIZE - PAD - ICON, PAD, ICON, ICON, 10);
    ctx.clip();
    ctx.drawImage(img, SIZE - PAD - ICON, PAD, ICON, ICON);
    ctx.restore();
  }
  line(art.header, PAD, PAD + 34, 36, 700, DIM, width - ICON - 16);

  // The time, big: when it ends, or what's left while paused. Shrunk if it
  // would run into the pace box.
  const timeRoom = SIZE - PAD - BOX - 16 - PAD;
  line(art.label, PAD, 130, 34, 800, DIM, timeRoom);
  const timeSize = Math.min(112, Math.floor((112 * timeRoom) / Math.max(1, measure(art.time, 112, 800))));
  line(art.time, PAD, 238, timeSize, 800, ACCENT, timeRoom);

  // The practice's pace (PR7d): a big coloured box beside the time.
  const tone = PACE[art.pace.state];
  const boxX = SIZE - PAD - BOX;
  ctx.fillStyle = tone.fill;
  ctx.beginPath();
  ctx.roundRect(boxX, 126, BOX, 124, 22);
  ctx.fill();
  ctx.textAlign = 'center';
  // Minutes on top (no + or −: the colour and word say which way), then AHEAD or BEHIND.
  const big = art.pace.state === 'onTime' ? '✓' : art.pace.minutes >= 100 ? '99+' : `${art.pace.minutes}m`;
  // Two digits and the "m" are wider than the box at full size: shrink to fit rather than cut it off.
  const bigSize = Math.min(76, Math.floor((76 * (BOX - 20)) / Math.max(1, measure(big, 76, 900))));
  line(big, boxX + BOX / 2, 204, bigSize, 900, '#ffffff', BOX - 16);
  line(tone.word, boxX + BOX / 2, 240, 30, 900, '#ffffff', BOX - 12);
  ctx.textAlign = 'left';

  // One line per station: coach in bold, then the drill.
  const room = art.note ? 430 : 490;
  const shown = art.stations.slice(0, art.stations.length > 4 ? 3 : 4);
  const size = shown.length <= 1 ? 62 : shown.length <= 3 ? 52 : 44;
  const step = Math.min(size * 1.4, (room - 262) / Math.max(1, shown.length + (shown.length < art.stations.length ? 1 : 0)));
  let y = 262 + size;
  // One station has room to put the coach and the drill on lines of their own.
  const single = art.stations.length === 1 && art.stations[0]!.who !== '';
  if (single) {
    const s = art.stations[0]!;
    line(s.who, PAD, y, size, 800, '#ffffff');
    const px = Math.max(40, Math.min(size, Math.floor((size * width) / measure(s.drill, size, 600))));
    line(s.drill, PAD, y + size * 1.15, px, 600, DIM);
  }
  for (const s of single ? [] : shown) {
    // A long line gets smaller type, down to three quarters, before it's cut.
    const who = s.who ? `${s.who} ` : '';
    const full = measure(who, size, 800) + measure(s.drill, size, s.who ? 500 : 800);
    const px = full > width ? Math.max(Math.round(size * 0.75), Math.floor((size * width) / full)) : size;
    const used = who ? line(who, PAD, y, px, 800, '#ffffff') : 0;
    line(s.drill, PAD + used, y, px, s.who ? 500 : 800, s.who ? DIM : '#ffffff', width - used);
    y += step;
  }
  if (shown.length < art.stations.length) line(`+ ${art.stations.length - shown.length} more`, PAD, y, 36, 600, DIM);

  if (art.note) line(art.note, PAD, SIZE - PAD, 34, 600, DIM);

  try {
    return canvas.toDataURL('image/png');
  } catch {
    return undefined;
  }
}
