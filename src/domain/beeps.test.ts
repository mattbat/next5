import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { PracticeBlock } from '../data/types';
import { BEEP_STYLES, beepPlan, beepsLength, encodeWav, renderBeeps, SAMPLE_RATE, type BeepStyle } from './beeps';

const station = { drillId: 'd1', coach: '', group: 'all' as const };
const block = (minutes: number, extra: Partial<PracticeBlock> = {}): PracticeBlock => ({
  id: 'b1',
  minutes,
  skipped: false,
  stations: [station],
  ...extra,
});
const running = (b: PracticeBlock, elapsed: number, startedAt: number | null = 0) => ({
  blocks: [b],
  current: 0,
  clock: { startedAt, elapsed },
});

describe('beepPlan (PR7c)', () => {
  it('beeps once at one minute left and three times at zero', () => {
    expect(beepPlan(running(block(5), 0), 0)).toEqual([
      { at: 4 * 60_000, count: 1 },
      { at: 5 * 60_000, count: 3 },
    ]);
  });

  it('counts from where the clock is', () => {
    // Started at t=1000 with 30 s already run before a pause: 1.5 min in at t=61000.
    expect(beepPlan(running(block(5), 30_000, 1000), 61_000)).toEqual([
      { at: 150_000, count: 1 },
      { at: 210_000, count: 3 },
    ]);
  });

  it('only beeps at zero once the last minute has started, or for a one-minute block', () => {
    expect(beepPlan(running(block(5), 4.5 * 60_000), 0)).toEqual([{ at: 30_000, count: 3 }]);
    expect(beepPlan(running(block(1), 0), 0)).toEqual([{ at: 60_000, count: 3 }]);
  });

  it('beeps twice at each rotation', () => {
    const rotating = block(12, { rotate: true, stations: [station, station, station] });
    expect(beepPlan(running(rotating, 0), 0)).toEqual([
      { at: 4 * 60_000, count: 2 },
      { at: 8 * 60_000, count: 2 },
      { at: 11 * 60_000, count: 1 },
      { at: 12 * 60_000, count: 3 },
    ]);
    expect(beepPlan(running(rotating, 5 * 60_000), 0).map((e) => e.count)).toEqual([2, 1, 3]);
  });

  it('is silent while paused or over time', () => {
    expect(beepPlan(running(block(5), 60_000, null), 0)).toEqual([]);
    expect(beepPlan(running(block(5), 6 * 60_000), 0)).toEqual([]);
  });

  it('only plans beeps still to come, in order (property)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 30 }),
        fc.integer({ min: 1, max: 4 }),
        fc.boolean(),
        fc.integer({ min: 0, max: 31 * 60_000 }),
        (minutes, stations, rotate, elapsed) => {
          const b = block(minutes, { rotate, stations: Array.from({ length: stations }, () => station) });
          const plan = beepPlan(running(b, elapsed), 0);
          const remaining = minutes * 60_000 - elapsed;
          plan.forEach((e, i) => {
            expect(e.at).toBeGreaterThan(0);
            expect(e.at).toBeLessThanOrEqual(remaining);
            if (i > 0) expect(e.at).toBeGreaterThanOrEqual(plan[i - 1]!.at);
          });
          // Time up is always the last beep, while there's time left.
          expect(plan.at(-1)?.count).toBe(remaining > 0 ? 3 : undefined);
        },
      ),
    );
  });
});

describe('renderBeeps (PR7c)', () => {
  const loudest = (s: Uint8Array, from = 0, to = s.length) => {
    let max = 0;
    for (let i = from; i < to; i++) max = Math.max(max, Math.abs(s[i]! - 128));
    return max;
  };

  it('is silent until each beep, then sounds', () => {
    const samples = renderBeeps([{ at: 2000, count: 1 }], 'beep', 'loud');
    expect(samples.length).toBe(Math.ceil((2 + beepsLength('beep', 1) + 0.5) * SAMPLE_RATE));
    expect(loudest(samples, 0, 2 * SAMPLE_RATE)).toBe(0);
    expect(loudest(samples, 2 * SAMPLE_RATE, 2.3 * SAMPLE_RATE)).toBeGreaterThan(100);
    expect(loudest(samples, Math.ceil(2.3 * SAMPLE_RATE))).toBe(0);
  });

  it.each(BEEP_STYLES.map((s) => s.value))('plays %s at the chosen volume', (style: BeepStyle) => {
    const soft = loudest(renderBeeps([{ at: 0, count: 3 }], style, 'soft'));
    const loud = loudest(renderBeeps([{ at: 0, count: 3 }], style, 'loud'));
    expect(soft).toBeGreaterThan(25);
    expect(soft).toBeLessThan(loud);
    expect(loud).toBeLessThanOrEqual(128);
  });

  it('makes three beeps last longer than one', () => {
    for (const { value } of BEEP_STYLES) expect(beepsLength(value, 3)).toBeGreaterThan(2 * beepsLength(value, 1));
  });
});

describe('encodeWav', () => {
  it('writes an 8-bit mono PCM header', () => {
    const wav = encodeWav(new Uint8Array([128, 200, 50]));
    const view = new DataView(wav.buffer);
    const text = (at: number) => String.fromCharCode(...wav.slice(at, at + 4));
    expect([text(0), text(8), text(12), text(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(view.getUint32(4, true)).toBe(39);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(SAMPLE_RATE);
    expect(view.getUint16(34, true)).toBe(8);
    expect(view.getUint32(40, true)).toBe(3);
    expect([...wav.slice(44)]).toEqual([128, 200, 50]);
  });
});
