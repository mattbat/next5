import { describe, expect, it } from 'vitest';
import type { Drill, PracticeBlock, Station } from '../data/types';
import { nowPlaying, timeOfDay } from './nowPlaying';
import { indexDrills } from './practice';

const drill = (id: string, name: string): Drill =>
  ({ id, name, minutes: 10, court: 'half', tags: [], equipment: [], notes: '' }) as unknown as Drill;
const drills = indexDrills([drill('post', 'Post work'), drill('guard', 'Guard work'), drill('lay', 'Layups'), drill('shell', 'Shell drill')]);
const station = (drillId: string, coach = '', group: Station['group'] = 'all'): Station => ({ drillId, coach, group });
const block = (id: string, minutes: number, stations: Station[], extra: Partial<PracticeBlock> = {}): PracticeBlock => ({
  id,
  minutes,
  skipped: false,
  stations,
  ...extra,
});

// 4:30 PM today, local time.
const at430 = new Date(2026, 11, 1, 16, 30).getTime();

describe('timeOfDay', () => {
  it('shows the time to the nearest minute', () => {
    expect(timeOfDay(at430)).toBe('4:30 PM');
    expect(timeOfDay(at430 + 29_000)).toBe('4:30 PM');
    expect(timeOfDay(at430 + 31_000)).toBe('4:31 PM');
  });
});

describe('nowPlaying (PR7c)', () => {
  const blocks = [
    block('b1', 10, [station('post', 'Coach Sam', 'A'), station('guard', '', 'B')]),
    block('b2', 5, [station('lay')], { skipped: true }),
    block('b3', 8, [station('shell', 'Coach Lee')]),
  ];

  it('names the drill, when it ends and what’s next, with each station’s coach for the art', () => {
    // Started at 4:30, 3 minutes in: ends at 4:40.
    const info = nowPlaying({ status: 'live', length: 20, blocks, current: 0, clock: { startedAt: at430, elapsed: 0 } }, drills, at430 + 3 * 60_000);
    expect(info).toEqual({
      title: 'Post work + Guard work',
      artist: 'Ends 4:40 PM · Next: Shell drill',
      upNext: 'Next: Shell drill · 8 min',
      album: 'Block 1 of 2',
      art: {
        header: 'Block 1 of 2',
        label: 'ENDS',
        time: '4:40',
        // 10 + 8 minutes planned (the 5 is skipped) for a 20-minute practice.
        pace: { state: 'ahead', minutes: 2 },
        // "Coach Sam" is just "Sam" on the art; with no coach, the group.
        stations: [
          { drill: 'Post work', who: 'Sam' },
          { drill: 'Guard work', who: 'Team B' },
        ],
        note: 'Next: Shell drill · 8 min',
      },
      elapsed: 180,
      length: 600,
    });
  });

  it('shows the time left while paused, and the last drill', () => {
    const info = nowPlaying({ status: 'live', length: 20, blocks, current: 2, clock: { startedAt: null, elapsed: 5 * 60_000 + 12_000 } }, drills, at430);
    expect(info.artist).toBe('Paused · 2:48 left · Last drill');
    expect(info.upNext).toBe('Last drill');
    expect(info.art).toMatchObject({ label: 'PAUSED · LEFT', time: '2:48' });
    expect(info.art.note).toBe('');
    expect(info.album).toBe('Block 3 of 3');
  });

  it('gives the rotation times for rotating stations', () => {
    const rotating = [block('r', 12, [station('post', 'Coach Sam'), station('guard'), station('lay', '', 'custom')], { rotate: true })];
    const info = nowPlaying({ status: 'live', length: 12, blocks: rotating, current: 0, clock: { startedAt: at430, elapsed: 0 } }, drills, at430 + 60_000);
    expect(info.album).toBe('Block 1 of 1 · rotate every 4:00');
    expect(info.art.pace).toEqual({ state: 'onTime', minutes: 0 });
    expect(info.art.note).toBe('Rotate 4:34 · 4:38');
    // Groups move between stations, so only coaches are named.
    expect(info.art.stations.map((s) => s.who)).toEqual(['Sam', '', '']);
    const paused = nowPlaying({ status: 'live', length: 12, blocks: rotating, current: 0, clock: { startedAt: null, elapsed: 60_000 } }, drills, at430);
    expect(paused.art.note).toBe('Rotate every 4:00');
  });
});
