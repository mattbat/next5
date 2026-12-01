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
  stations: [
    { drill: 'Post work', who: 'Coach Sam' },
    { drill: 'Guard work with a very long name that will not fit', who: '' },
  ],
  footer: 'Ends 4:40 PM',
  note: 'Next: Layups · 8 min',
};

describe('the lock screen album art (PR7c)', () => {
  it('draws next5, the block, each station and its coach, and when it ends', async () => {
    // jsdom has no images to load, so the icon is left out.
    vi.spyOn(globalThis, 'Image').mockImplementation(function (this: { set src(v: string) }) {
      const img = { onerror: null as null | (() => void), onload: null, set src(_: string) { queueMicrotask(() => img.onerror?.()); } };
      return img as unknown as HTMLImageElement;
    } as unknown as typeof Image);
    const texts = fakeCanvas();
    expect(await drawArt(art)).toBe('data:image/png;base64,ART');
    expect(texts).toEqual(
      expect.arrayContaining(['next5', 'Block 2 of 6', 'Post work', 'Coach Sam', 'Ends 4:40 PM', 'Next: Layups · 8 min']),
    );
    // Too long for the card: cut with "…".
    expect(texts.find((t) => t.startsWith('Guard work'))).toMatch(/^Guard work with a very.*…$/);
  });

  it('says how many more stations there are past four', async () => {
    const texts = fakeCanvas();
    const many = { ...art, stations: Array.from({ length: 6 }, (_, i) => ({ drill: `Drill ${i + 1}`, who: '' })) };
    await drawArt(many);
    expect(texts).toContain('+ 2 more');
    expect(texts).not.toContain('Drill 5');
  });

  it('gives no art where the phone can’t draw', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(await drawArt(art)).toBeUndefined();
  });
});
