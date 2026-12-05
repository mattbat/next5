import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawArt } from './nowPlayingArt';

/** A pretend 2D canvas that records the text drawn; every letter is 10 px wide. */
function fakeCanvas() {
  const texts: string[] = [];
  const ctx = new Proxy(
    {
      fillText: (t: string) => texts.push(t),
      measureText: (t: string) => ({ width: t.length * 10 }),
      createLinearGradient: () => ({ addColorStop: () => {} }),
    } as Record<string, unknown>,
    { get: (target, key: string) => target[key] ?? (() => {}), set: () => true },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,ART');
  return texts;
}

afterEach(() => vi.restoreAllMocks());

const art = {
  header: 'Block 2 of 6',
  label: 'ENDS',
  time: '4:40',
  pace: { state: 'behind' as const, minutes: 5 },
  stations: [
    { drill: 'Post work', who: 'Sam' },
    { drill: 'Guard work with a very long name that will not fit', who: '' },
  ],
  note: 'Next: Layups · 8 min',
};

describe('the lock screen album art (PR7c)', () => {
  it('draws the block, when it ends, and each station as coach then drill', async () => {
    // jsdom has no images to load, so the icon is left out.
    vi.spyOn(globalThis, 'Image').mockImplementation(function (this: { set src(v: string) }) {
      const img = { onerror: null as null | (() => void), onload: null, set src(_: string) { queueMicrotask(() => img.onerror?.()); } };
      return img as unknown as HTMLImageElement;
    } as unknown as typeof Image);
    const texts = fakeCanvas();
    expect(await drawArt(art)).toBe('data:image/png;base64,ART');
    expect(texts).toEqual(
      expect.arrayContaining(['Block 2 of 6', 'ENDS', '4:40', 'Sam ', 'Post work', 'Next: Layups · 8 min']),
    );
    // How far behind, without a sign: the box's colour and words say which.
    expect(texts).toEqual(expect.arrayContaining(['5m', 'BEHIND']));
    // Too long for the card: cut with "…".
    expect(texts.find((t) => t.startsWith('Guard work'))).toMatch(/^Guard work with a very.*…$/);
  });

  it('shows three stations and how many more when there are more than four', async () => {
    const texts = fakeCanvas();
    const many = { ...art, stations: Array.from({ length: 6 }, (_, i) => ({ drill: `Drill ${i + 1}`, who: '' })) };
    await drawArt(many);
    expect(texts).toContain('+ 3 more');
    expect(texts).toContain('Drill 3');
    expect(texts).not.toContain('Drill 4');
  });

  it('gives one station’s coach and drill a line each', async () => {
    const texts = fakeCanvas();
    await drawArt({ ...art, stations: [{ drill: 'Dynamic warm-up', who: 'Sam' }] });
    expect(texts).toEqual(expect.arrayContaining(['Sam', 'Dynamic warm-up']));
  });

  it('shows ahead, and on time with a tick', async () => {
    let texts = fakeCanvas();
    await drawArt({ ...art, pace: { state: 'ahead', minutes: 3 } });
    expect(texts).toEqual(expect.arrayContaining(['3m', 'AHEAD']));
    vi.restoreAllMocks();
    texts = fakeCanvas();
    await drawArt({ ...art, pace: { state: 'onTime', minutes: 0 } });
    expect(texts).toEqual(expect.arrayContaining(['✓', 'ON TIME']));
  });

  it('shows two-digit minutes whole, shrinking them rather than cutting them off', async () => {
    // A pretend canvas where text is as wide as its font size, so "40m" at full size is wider than the box.
    const texts: string[] = [];
    let px = 10;
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,ART');
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      new Proxy({} as Record<string, unknown>, {
        get: (_, key: string) =>
          key === 'fillText'
            ? (t: string) => texts.push(t)
            : key === 'measureText'
              ? (t: string) => ({ width: t.length * px })
              : key === 'createLinearGradient'
                ? () => ({ addColorStop: () => {} })
                : () => {},
        set: (_, key: string, value: unknown) => {
          if (key === 'font') px = Number(/(\d+)px/.exec(String(value))?.[1] ?? 10);
          return true;
        },
      }) as unknown as CanvasRenderingContext2D,
    );
    await drawArt({ ...art, pace: { state: 'ahead', minutes: 40 } });
    expect(texts).toContain('40m');
  });

  it('gives no art where the phone can’t draw', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(await drawArt(art)).toBeUndefined();
  });
});
