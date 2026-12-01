import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Drill, Player, Practice, PracticeBlock, Station, Team } from '../data/types';
import {
  addMinute,
  blockEnds,
  lateBlocks,
  practicePace,
  parseEquipment,
  undoRun,
  withUndo,
  blockFor,
  coachesIn,
  drillNotes,
  elapsedMs,
  equipmentList,
  finishPractice,
  formatClock,
  formatTime,
  groupFrom,
  indexDrills,
  rotationAt,
  rotationCount,
  rotationEnds,
  rotationLength,
  inOtherStations,
  notInAnyStation,
  setStationPlayer,
  stationPlayerIds,
  stationPlayerNames,
  moveBlock,
  movePlayer,
  needsFullCourt,
  nextBlock,
  parentText,
  pauseClock,
  plannedMinutes,
  practiceStats,
  remainingMs,
  resumeClock,
  skillOf,
  skipBlock,
  splitTeams,
  startPractice,
  teamSkill,
} from './practice';

const drill = (id: string, fields: Partial<Drill> = {}): Drill => ({
  id,
  createdAt: 0,
  updatedAt: 0,
  name: id,
  minutes: 10,
  court: 'half',
  tags: [],
  equipment: [],
  notes: '',
  retired: false,
  ...fields,
});

const station = (drillId: string, fields: Partial<Station> = {}): Station => ({ drillId, coach: '', group: 'all', ...fields });
const block = (id: string, minutes: number, stations: Station[], fields: Partial<PracticeBlock> = {}): PracticeBlock => ({
  id,
  minutes,
  stations,
  skipped: false,
  ...fields,
});

const practice = (fields: Partial<Practice> = {}): Practice => ({
  id: 'p1',
  createdAt: 0,
  updatedAt: 0,
  teamId: 't1',
  date: '2026-11-10',
  time: '',
  length: 60,
  focus: '',
  parentNote: '',
  attending: [],
  blocks: [],
  teams: { A: [], B: [] },
  status: 'planned',
  current: 0,
  clock: { startedAt: null, elapsed: 0 },
  wentWell: '',
  improve: '',
  ...fields,
});

const team = { id: 't1', name: '9U Comets', alwaysBring: ['Basketballs', 'Whistle'] } as Team;

const player = (id: string, skills: Player['skills'] = {}): Player => ({
  id,
  createdAt: 0,
  updatedAt: 0,
  teamId: 't1',
  name: id,
  number: '',
  skills,
  active: true,
});

const DRILLS = indexDrills([
  drill('warm', { name: 'Warm-up', minutes: 8, court: 'full', tags: ['Warm-up'] }),
  drill('shoot', { name: 'Form shooting', tags: ['Shooting'], equipment: ['basketballs', 'Cones'], notes: 'Elbow in.' }),
  drill('close', { name: 'Closeouts', tags: ['Defense'], equipment: ['Cones'] }),
  drill('water', { name: 'Water break', minutes: 2, tags: ['Break'] }),
]);

describe('the plan', () => {
  const plan = practice({
    blocks: [
      block('b1', 8, [station('warm')]),
      block('b2', 12, [station('shoot', { coach: 'Coach Sam', group: 'A' }), station('close', { coach: 'Coach Lee', group: 'B' })]),
      block('b3', 2, [station('water')], { skipped: true }),
    ],
  });

  it('totals the minutes, leaving out skipped blocks', () => {
    expect(plannedMinutes(plan)).toBe(20);
  });

  it('needs a full court only while a full-court drill is in the plan', () => {
    expect(needsFullCourt(plan, DRILLS)).toBe(true);
    expect(needsFullCourt({ blocks: plan.blocks.slice(1) }, DRILLS)).toBe(false);
  });

  it('lists equipment once, always-bring items first, with the drills that need each', () => {
    expect(equipmentList(plan, DRILLS, ['Basketballs', 'Whistle'])).toEqual([
      { item: 'Basketballs', for: ['Form shooting'] },
      { item: 'Whistle', for: [] },
      { item: 'Cones', for: ['Form shooting', 'Closeouts'] },
    ]);
  });

  it('lists the same thing once however each drill words it, with each drill’s amount', () => {
    const drills = indexDrills([
      drill('a', { name: 'Closeouts', equipment: ['3–4 balls', 'Cones'] }),
      drill('b', { name: 'Form shooting', equipment: ['A ball for every two players'] }),
      drill('c', { name: 'Dribbling', equipment: ['A ball for each player', 'cone'] }),
      drill('d', { name: 'Scrimmage', equipment: ['Pinnies', 'A ball'] }),
    ]);
    const blocks = ['a', 'b', 'c', 'd'].map((id) => block(id, 5, [station(id)]));
    expect(equipmentList({ blocks }, drills, ['Basketballs', 'Practice pinnies'])).toEqual([
      {
        item: 'Basketballs',
        for: ['Closeouts (3–4)', 'Form shooting (1 per 2 players)', 'Dribbling (1 per player)', 'Scrimmage (1)'],
      },
      { item: 'Practice pinnies', for: ['Scrimmage'] },
      { item: 'Cones', for: ['Closeouts', 'Dribbling'] },
    ]);
  });

  it('reads what an equipment line is and how many', () => {
    expect(parseEquipment('3–4 balls')).toEqual({ key: 'basketball', name: 'Balls', amount: '3–4' });
    expect(parseEquipment('A ball for each pair')).toEqual({ key: 'basketball', name: 'Ball', amount: '1 per pair' });
    expect(parseEquipment('10 cones')).toEqual({ key: 'cone', name: 'Cones', amount: '10' });
    expect(parseEquipment('Water bottles').key).toBe('water');
    expect(parseEquipment('Bibs').key).toBe('pinnie');
    expect(parseEquipment('Ball pump').key).toBe('ball pump');
    expect(parseEquipment('Agility ladder')).toEqual({ key: 'agility ladder', name: 'Agility ladder', amount: '' });
  });

  it('reads an amount in brackets at the end', () => {
    expect(parseEquipment('Balls (1 per 2 players)')).toEqual({ key: 'basketball', name: 'Balls', amount: '1 per 2 players' });
    expect(parseEquipment('Cones (6)')).toEqual({ key: 'cone', name: 'Cones', amount: '6' });
    expect(parseEquipment('Balls (3–4)')).toEqual({ key: 'basketball', name: 'Balls', amount: '3–4' });
    expect(parseEquipment('Pinnies (one for each player)')).toEqual({ key: 'pinnie', name: 'Pinnies', amount: '1 per player' });
    // Brackets that aren't an amount stay part of the name.
    expect(parseEquipment('Cones (orange)').name).toBe('Cones (orange)');
  });

  it('lists bracketed and written-out amounts as one item', () => {
    const drills = indexDrills([
      drill('d1', { name: 'Partner passing', equipment: ['Balls (1 per 2 players)'] }),
      drill('d2', { name: 'Shooting', equipment: ['3–4 balls'] }),
    ]);
    const plan = { blocks: [block('b1', 10, [station('d1')]), block('b2', 10, [station('d2')])] };
    expect(equipmentList(plan, drills, [])).toEqual([{ item: 'Balls', for: ['Partner passing (1 per 2 players)', 'Shooting (3–4)'] }]);
  });

  it('names each coach once', () => {
    expect(coachesIn(plan)).toEqual(['Coach Sam', 'Coach Lee']);
  });

  it('adds a drill at its default length and moves blocks', () => {
    expect(blockFor(drill('x', { minutes: 7 }), 'b9')).toEqual(block('b9', 7, [station('x')]));
    const ids = (blocks: PracticeBlock[]) => blocks.map((b) => b.id);
    expect(ids(moveBlock(plan.blocks, 0, 1))).toEqual(['b2', 'b1', 'b3']);
    expect(ids(moveBlock(plan.blocks, 0, 2))).toEqual(['b2', 'b3', 'b1']);
    expect(ids(moveBlock(plan.blocks, 2, 0))).toEqual(['b3', 'b1', 'b2']);
    expect(ids(moveBlock(plan.blocks, 0, -1))).toEqual(['b1', 'b2', 'b3']);
    expect(ids(moveBlock(plan.blocks, 2, 3))).toEqual(['b1', 'b2', 'b3']);
  });

  // PR4, property: dragging a block keeps every block exactly once and puts it where it was dropped.
  it('moves any block anywhere without losing one', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 12 }), fc.nat(), fc.nat(), (n, a, b) => {
        const blocks = Array.from({ length: n }, (_, i) => block('b' + i, 5, []));
        const from = a % n;
        const to = b % n;
        const moved = moveBlock(blocks, from, to);
        expect(moved.map((x) => x.id).sort()).toEqual(blocks.map((x) => x.id).sort());
        expect(moved[to]!.id).toBe('b' + from);
      }),
    );
  });
});

describe('running over the target length (PR4a)', () => {
  const plan = practice({
    length: 20,
    blocks: [
      block('b1', 8, [station('warm')]),
      block('b2', 10, [station('shoot')]),
      block('b3', 5, [station('close')]),
      block('b4', 4, [station('water')]),
    ],
  });

  it('marks the drills that end after the target, by how much', () => {
    expect(blockEnds(plan, 0)).toEqual([8, 18, 23, 27]);
    expect([...lateBlocks(plan, 0)]).toEqual([
      ['b3', 3],
      ['b4', 7],
    ]);
    expect(lateBlocks({ ...plan, length: 30 }, 0).size).toBe(0);
    // A skipped drill doesn't count, and doesn't push the others later.
    const skipped = { ...plan, blocks: plan.blocks.map((b) => (b.id === 'b3' ? { ...b, skipped: true } : b)) };
    expect([...lateBlocks(skipped, 0).keys()]).toEqual(['b4']);
  });

  it('uses how long drills really took once practice is running', () => {
    // The warm-up ran 12 minutes, not 8, and the second drill has run 11 of its 10.
    const live = practice({
      ...plan,
      length: 30,
      status: 'live',
      current: 1,
      blocks: [{ ...plan.blocks[0]!, actualSeconds: 720 }, ...plan.blocks.slice(1)],
      clock: { startedAt: 0, elapsed: 0 },
    });
    expect(blockEnds(live, 11 * 60_000)).toEqual([12, 23, 28, 32]);
    expect([...lateBlocks(live, 11 * 60_000)]).toEqual([['b4', 2]]);
    expect(lateBlocks({ ...live, status: 'done' }, 11 * 60_000).size).toBe(0);
  });
});

describe('ahead or behind the target length (PR7d)', () => {
  const plan = practice({
    length: 30,
    blocks: [block('b1', 8, [station('warm')]), block('b2', 10, [station('shoot')]), block('b3', 10, [station('close')])],
  });
  const live = (changes: Partial<Practice>) => practice({ ...plan, status: 'live', current: 0, clock: { startedAt: 0, elapsed: 0 }, ...changes });
  const pace = (p: Practice, now: number) => {
    const { state, minutes } = practicePace(p, now);
    return { state, minutes };
  };

  it('is ahead by the spare minutes in the plan', () => {
    expect(practicePace(plan, 0)).toEqual({ state: 'ahead', minutes: 2, deadline: null });
  });

  it('falls behind as a drill runs over, and catches up when one is cut short', () => {
    // 13 minutes into the 8-minute warm-up: the plan now ends at 35.
    expect(pace(live({}), 13 * 60_000)).toEqual({ state: 'behind', minutes: 3 });
    // The warm-up took 6 minutes: 6 + 10 + 10 = 26, four to spare.
    const quick = live({ current: 1, blocks: [{ ...plan.blocks[0]!, actualSeconds: 360 }, ...plan.blocks.slice(1)] });
    expect(pace(quick, 0)).toEqual({ state: 'ahead', minutes: 4 });
  });

  it('rounds the cautious way: behind up, ahead down', () => {
    expect(pace({ ...plan, length: 28 }, 0)).toEqual({ state: 'onTime', minutes: 0 });
    // 20 seconds over is already a minute behind.
    expect(pace(live({ length: 28 }), 8 * 60_000 + 20_000)).toEqual({ state: 'behind', minutes: 1 });
    // 2⅓ minutes over is 3 behind, as the late warning says.
    expect(pace(live({ length: 28 }), 10 * 60_000 + 20_000)).toEqual({ state: 'behind', minutes: 3 });
    // 40 seconds to spare is on time; 1 minute 40 is 1 ahead.
    const p = live({ length: 28, clock: { startedAt: 0, elapsed: 0 }, blocks: [{ ...plan.blocks[0]!, minutes: 7 }, ...plan.blocks.slice(1)] });
    expect(pace(p, 6 * 60_000 + 20_000)).toEqual({ state: 'ahead', minutes: 1 });
    expect(pace(p, 7 * 60_000 + 20_000)).toEqual({ state: 'onTime', minutes: 0 });
  });

  it('counts a skipped drill as time saved', () => {
    const skipped = { ...plan, blocks: plan.blocks.map((b) => (b.id === 'b3' ? { ...b, skipped: true } : b)) };
    expect(pace(skipped, 0)).toEqual({ state: 'ahead', minutes: 12 });
  });

  describe('by the time of day', () => {
    // Planned for 6:00 PM on Dec 1; 30 minutes of gym time, 28 planned.
    const six = new Date(2026, 11, 1, 18, 0).getTime();
    const min = 60_000;
    const booked = (changes: Partial<Practice>) =>
      live({ date: '2026-12-01', time: '18:00', startedAt: six, clock: { startedAt: six, elapsed: 0 }, ...changes });

    it('counts paused time against you', () => {
      // Paused 3 minutes into the warm-up, at 6:03; now 6:09, still paused.
      const paused = booked({ clock: { startedAt: null, elapsed: 3 * min } });
      // Ends at 6:09 + 5 left + 20 = 6:34, four past 6:30.
      expect(practicePace(paused, six + 9 * min)).toEqual({ state: 'behind', minutes: 4, deadline: six + 30 * min });
      // The late warning agrees: the last drill won't fit.
      expect([...lateBlocks(paused, six + 9 * min)]).toEqual([['b3', 4]]);
      // Without the start time (a practice started before it was kept), the pause doesn't count.
      expect(pace({ ...paused, startedAt: undefined }, six + 9 * min)).toEqual({ state: 'ahead', minutes: 2 });
    });

    it('counts a late start against the planned start time', () => {
      // Start tapped at 6:05: 6:05 + 28 = 6:33, three past the 6:30 end of the booking.
      const late = booked({ startedAt: six + 5 * min, clock: { startedAt: six + 5 * min, elapsed: 0 } });
      expect(practicePace(late, six + 5 * min)).toEqual({ state: 'behind', minutes: 3, deadline: six + 30 * min });
    });

    it('counts from when Start was tapped if that’s far from the planned time, or none was set', () => {
      const later = six + 3 * 60 * min;
      const moved = booked({ startedAt: later, clock: { startedAt: later, elapsed: 0 } });
      expect(practicePace(moved, later)).toEqual({ state: 'ahead', minutes: 2, deadline: later + 30 * min });
      expect(practicePace({ ...moved, time: '' }, later).deadline).toBe(later + 30 * min);
    });

    it('treats a drill run over as done now, and grows as time passes', () => {
      // 12 minutes into the 8-minute warm-up at 6:12: 6:12 + 20 = 6:32.
      expect(pace(booked({}), six + 12 * min)).toEqual({ state: 'behind', minutes: 2 });
      expect(pace(booked({}), six + 15 * min)).toEqual({ state: 'behind', minutes: 5 });
    });
  });

  it('is behind exactly when a drill is marked late (property)', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 20 }), { minLength: 1, maxLength: 8 }), fc.integer({ min: 10, max: 120 }), (minutes, length) => {
        const p = practice({ length, blocks: minutes.map((m, i) => block('b' + i, m, [station('warm')])) });
        const result = practicePace(p, 0);
        const total = minutes.reduce((a, b) => a + b, 0);
        expect(result.minutes).toBe(Math.round(Math.abs(length - total)));
        if (result.state === 'behind') expect(lateBlocks(p, 0).size).toBeGreaterThan(0);
        if (lateBlocks(p, 0).size === 0) expect(result.state).not.toBe('behind');
      }),
    );
  });

  it('shows the same minutes behind as the late warning (property)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 20 }), { minLength: 1, maxLength: 6 }),
        fc.integer({ min: 5, max: 90 }),
        fc.integer({ min: 0, max: 60 * 60 }),
        fc.boolean(),
        (minutes, length, seconds, paused) => {
          const six = new Date(2026, 11, 1, 18, 0).getTime();
          const p = practice({
            length,
            status: 'live',
            current: 0,
            date: '2026-12-01',
            time: '18:00',
            startedAt: six,
            clock: paused ? { startedAt: null, elapsed: Math.min(seconds, 300) * 1000 } : { startedAt: six, elapsed: 0 },
            blocks: minutes.map((m, i) => block('b' + i, m, [station('warm')])),
          });
          const now = six + seconds * 1000;
          const result = practicePace(p, now);
          const late = [...lateBlocks(p, now).values()];
          if (late.length === 0) expect(result.state).not.toBe('behind');
          else expect(result).toMatchObject({ state: 'behind', minutes: Math.max(...late) });
        },
      ),
    );
  });

  it('is never ahead after a pause than before it (property)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 40 }), fc.integer({ min: 0, max: 30 }), (ranFor, pausedFor) => {
        const six = new Date(2026, 11, 1, 18, 0).getTime();
        const running = live({ date: '2026-12-01', time: '18:00', startedAt: six, clock: { startedAt: six, elapsed: 0 } });
        const paused = { ...running, clock: { startedAt: null, elapsed: ranFor * 60_000 } };
        const spare = (p: Practice, now: number) => {
          const r = practicePace(p, now);
          return r.state === 'behind' ? -r.minutes : r.minutes;
        };
        expect(spare(paused, six + (ranFor + pausedFor) * 60_000)).toBeLessThanOrEqual(spare(running, six + ranFor * 60_000));
      }),
    );
  });
});

describe('scrimmage teams', () => {
  const roster = [
    player('a', { G: 3 }),
    player('b', { G: 3, F: 1 }),
    player('c', { F: 2 }),
    player('d', { F: 2 }),
    player('e', { C: 1 }),
    player('f', {}),
    player('g', { C: 2 }),
  ];

  it('rates a player by their best skill, or 1 with none', () => {
    expect(skillOf(player('x', { G: 1, F: 3 }))).toBe(3);
    expect(skillOf(player('x'))).toBe(1);
  });

  it('balances skill and spreads the strongest players', () => {
    const split = splitTeams(roster, 'balanced', () => 0.5);
    expect(split.A.length + split.B.length).toBe(7);
    expect(Math.abs(split.A.length - split.B.length)).toBeLessThanOrEqual(1);
    expect(Math.abs(teamSkill(split.A, roster) - teamSkill(split.B, roster))).toBeLessThanOrEqual(1);
    // The two Go-To guards end up on different teams.
    expect(split.A.includes('a')).not.toBe(split.A.includes('b'));
  });

  it('keeps two strong players at the same position apart, whatever the shuffle', () => {
    // The demo team's four Go-To players: two guards, a forward and a center.
    const strong = [player('Avery', { G: 3 }), player('Casey', { C: 3 }), player('Devon', { F: 3 }), player('Jordan', { G: 3 })];
    for (const r of [0, 0.2, 0.4, 0.6, 0.8, 0.99]) {
      const split = splitTeams(strong, 'balanced', () => r);
      expect(split.A.includes('Avery')).not.toBe(split.A.includes('Jordan'));
    }
  });

  it('deals a random split in turn', () => {
    const split = splitTeams(roster, 'random', () => 0);
    expect(split.A).toHaveLength(4);
    expect(split.B).toHaveLength(3);
  });

  it('moves a player to the other team', () => {
    expect(movePlayer({ A: ['a'], B: ['b'] }, 'a')).toEqual({ A: [], B: ['b', 'a'] });
    expect(movePlayer({ A: ['a'], B: ['b'] }, 'b')).toEqual({ A: ['a', 'b'], B: [] });
    expect(movePlayer({ A: [], B: [] }, 'c')).toEqual({ A: ['c'], B: [] });
  });

  // PR5, property: every player on exactly one team, sizes within one, and
  // a balanced split's skill totals within one Go-To player of each other.
  it('always splits everyone fairly', () => {
    const skill = fc.option(fc.constantFrom<1 | 2 | 3>(1, 2, 3), { nil: undefined });
    const players = fc.array(fc.record({ G: skill, F: skill, C: skill }), { minLength: 0, maxLength: 16 }).map((list) =>
      list.map((s, i) =>
        player(`p${i}`, Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)) as Player['skills']),
      ),
    );
    fc.assert(
      fc.property(players, fc.constantFrom<'balanced' | 'random'>('balanced', 'random'), fc.double({ min: 0, max: 0.999, noNaN: true }), (list, mode, r) => {
        const split = splitTeams(list, mode, () => r);
        const all = [...split.A, ...split.B].sort();
        expect(all).toEqual(list.map((p) => p.id).sort());
        expect(Math.abs(split.A.length - split.B.length)).toBeLessThanOrEqual(1);
        if (mode === 'balanced') {
          expect(Math.abs(teamSkill(split.A, list) - teamSkill(split.B, list))).toBeLessThanOrEqual(3);
        }
      }),
    );
  });
});

describe('undo while running (PR7a)', () => {
  const plan = practice({ blocks: [block('b1', 5, [station('warm')]), block('b2', 5, [station('shoot')])] });

  it('undoes the last timer button, keeping the clock as it was', () => {
    const live = { ...plan, ...startPractice(plan, 0)! };
    const tapped = { ...live, ...withUndo(live, 'Next', nextBlock(live, 60_000)) };
    expect(tapped).toMatchObject({ current: 1, lastRun: { label: 'Next' } });
    const back = { ...tapped, ...undoRun(tapped) };
    expect(back).toMatchObject({ current: 0, status: 'live', clock: { startedAt: 0, elapsed: 0 }, lastRun: undefined });
    expect(back.blocks[0]!.actualSeconds).toBeUndefined();
    // The warm-up kept running while the wrong drill was showing.
    expect(remainingMs(back, 90_000)).toBe(5 * 60_000 - 90_000);
    expect(undoRun(back)).toBeNull();
    expect(withUndo(live, 'Start', null)).toBeNull();
  });

  it('brings a finished practice back', () => {
    const live = { ...plan, ...startPractice(plan, 0)! };
    const ended = { ...live, ...withUndo(live, 'End practice', finishPractice(live, 30_000)) };
    expect(ended.status).toBe('done');
    expect({ ...ended, ...undoRun(ended) }).toMatchObject({ status: 'live', current: 0 });
  });
});

describe('running a practice', () => {
  const plan = practice({
    blocks: [block('b1', 1, [station('warm')], { skipped: true }), block('b2', 5, [station('shoot')]), block('b3', 10, [station('close')])],
  });

  it('starts on the first block not skipped, and only with one', () => {
    expect(startPractice(plan, 1000)).toMatchObject({ status: 'live', current: 1, clock: { startedAt: 1000, elapsed: 0 } });
    expect(startPractice({ blocks: [] }, 1000)).toBeNull();
  });

  it('counts down, pauses and resumes, and adds a minute', () => {
    const live = { ...plan, ...startPractice(plan, 0)! };
    expect(remainingMs(live, 60_000)).toBe(4 * 60_000);
    const paused = { ...live, ...pauseClock(live, 60_000) };
    expect(elapsedMs(paused.clock, 999_999)).toBe(60_000);
    const resumed = { ...paused, ...resumeClock(paused, 100_000) };
    expect(elapsedMs(resumed.clock, 160_000)).toBe(120_000);
    expect(resumeClock(resumed, 200_000)).toEqual({ clock: resumed.clock });
    expect(remainingMs({ ...resumed, ...addMinute(resumed, 160_000) }, 160_000)).toBe(4 * 60_000);
    expect(remainingMs(resumed, 400_000)).toBe(-60_000);
  });

  it('records how long each block took, and ends after the last', () => {
    const live = { ...plan, ...startPractice(plan, 0)! };
    const second = nextBlock(live, 330_000);
    expect(second.blocks[1]!.actualSeconds).toBe(330);
    expect(second).toMatchObject({ status: 'live', current: 2, clock: { startedAt: 330_000, elapsed: 0 } });
    const done = nextBlock(second, 930_000);
    expect(done.status).toBe('done');
    expect(done.blocks[2]!.actualSeconds).toBe(600);
  });

  it('skips a block without counting it', () => {
    const live = { ...plan, ...startPractice(plan, 0)! };
    const skipped = skipBlock(live, 20_000);
    expect(skipped.blocks[1]).toMatchObject({ skipped: true, actualSeconds: undefined });
    expect(skipped.current).toBe(2);
  });

  it('ends early, marking blocks not reached as skipped', () => {
    const live = { ...plan, ...startPractice(plan, 0)! };
    const done = finishPractice(live, 90_000);
    expect(done.status).toBe('done');
    expect(done.blocks[1]!.actualSeconds).toBe(90);
    expect(done.blocks[2]!.skipped).toBe(true);
  });

  it('formats the clock, including over time', () => {
    expect(formatClock(245_000)).toBe('4:05');
    expect(formatClock(200)).toBe('0:01');
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(-30_000)).toBe('-0:30');
  });
});

describe('season stats', () => {
  const done = (id: string, date: string, blocks: PracticeBlock[]) => practice({ id, date, status: 'done', blocks });
  const practices = [
    done('p1', '2026-11-03', [
      block('b1', 10, [station('shoot', { rating: 'up' })], { actualSeconds: 720 }),
      block('b2', 10, [station('close'), station('shoot')]),
      block('b3', 5, [station('warm')], { skipped: true }),
    ]),
    done('p2', '2026-11-10', [block('b1', 10, [station('close', { rating: 'down', note: 'Too long' })]), block('b2', 5, [station('gone')])]),
    practice({ id: 'p3', blocks: [block('b1', 30, [station('warm')])] }),
  ];

  it('counts minutes and uses by drill and by tag, from finished practices only', () => {
    const stats = practiceStats(practices, DRILLS);
    expect(stats.practices).toBe(2);
    expect(stats.minutes).toBe(37);
    expect(stats.drills).toEqual([
      { drillId: 'shoot', name: 'Form shooting', uses: 2, minutes: 22, lastDate: '2026-11-03', up: 1, down: 0 },
      { drillId: 'close', name: 'Closeouts', uses: 2, minutes: 20, lastDate: '2026-11-10', up: 0, down: 1 },
      { drillId: 'gone', name: 'Deleted drill', uses: 1, minutes: 5, lastDate: '2026-11-10', up: 0, down: 0 },
    ]);
    expect(stats.tags).toEqual([
      { tag: 'Shooting', minutes: 22, percent: 59 },
      { tag: 'Defense', minutes: 20, percent: 54 },
      { tag: 'Untagged', minutes: 5, percent: 14 },
    ]);
  });

  it('collects a drill’s notes, newest first', () => {
    expect(drillNotes('close', practices)).toEqual([{ practiceId: 'p2', date: '2026-11-10', rating: 'down', note: 'Too long' }]);
    expect(drillNotes('shoot', practices)).toEqual([{ practiceId: 'p1', date: '2026-11-03', rating: 'up', note: '' }]);
  });
});

describe('shared texts', () => {
  const plan = practice({
    time: '18:00',
    focus: 'Defense',
    parentNote: 'Bring a water bottle.',
    teams: { A: ['Blake', 'Avery'], B: ['Casey'] },
    blocks: [
      block('b1', 8, [station('warm')]),
      block('b2', 12, [station('shoot', { coach: 'Coach Sam', group: 'A' }), station('close', { coach: 'Coach Lee', group: 'B' })]),
      block('b3', 2, [station('water')]),
      block('b4', 5, [station('shoot')], { skipped: true }),
    ],
  });

  it('formats times', () => {
    expect(formatTime('18:05')).toBe('6:05 PM');
    expect(formatTime('0:30')).toBe('12:30 AM');
    expect(formatTime('12:00')).toBe('12:00 PM');
  });

  it('writes the parent one-pager without groups, breaks or coaching notes', () => {
    const text = parentText(plan, team, DRILLS);
    expect(text).toContain('What we’ll work on:\n• Warm-up\n• Form shooting\n• Closeouts\n\nBring a water bottle.');
    expect(text).not.toMatch(/Water break|Team A|Elbow|Coach Sam/);
  });

});

describe('rotating stations (PR4b)', () => {
  const two = [station('post', { group: 'A' }), station('guard', { group: 'B' })];
  const three = [station('a', { group: 'A' }), station('b', { group: 'B' }), station('c')];

  it('runs stations in parallel unless they rotate', () => {
    expect(rotationCount(block('b', 12, two))).toBe(1);
    expect(rotationEnds(block('b', 12, two))).toEqual([12 * 60_000]);
    expect(rotationCount(block('b', 12, [station('x')], { rotate: true }))).toBe(1);
    expect(groupFrom(block('b', 12, two), 1, 0).group).toBe('B');
  });

  it('splits the block evenly, to the second', () => {
    expect(rotationEnds(block('b', 12, two, { rotate: true }))).toEqual([6 * 60_000, 12 * 60_000]);
    expect(rotationEnds(block('b', 12, three, { rotate: true }))).toEqual([4 * 60_000, 8 * 60_000, 12 * 60_000]);
    expect(rotationEnds(block('b', 10, three, { rotate: true }))).toEqual([200_000, 400_000, 600_000]);
    expect(rotationLength(block('b', 10, three, { rotate: true }))).toBe('3:20');
  });

  it('knows the rotation running now', () => {
    const b = block('b', 12, three, { rotate: true });
    expect(rotationAt(b, 0)).toEqual({ index: 0, count: 3, remaining: 4 * 60_000 });
    expect(rotationAt(b, 4 * 60_000)).toEqual({ index: 1, count: 3, remaining: 4 * 60_000 });
    expect(rotationAt(b, 13 * 60_000)).toEqual({ index: 2, count: 3, remaining: -60_000 });
  });

  it('moves each group on to the next station at each rotation', () => {
    const b = block('b', 12, three, { rotate: true });
    expect([0, 1, 2].map((s) => groupFrom(b, s, 0).group)).toEqual(['A', 'B', 'all']);
    expect([0, 1, 2].map((s) => groupFrom(b, s, 1).group)).toEqual(['all', 'A', 'B']);
    expect([0, 1, 2].map((s) => groupFrom(b, s, 2).group)).toEqual(['B', 'all', 'A']);
  });

  it('adds +1 min to the rotation running now only', () => {
    const live = {
      blocks: [block('b', 12, three, { rotate: true })],
      current: 0,
      clock: { startedAt: 0, elapsed: 0 },
    };
    const added = addMinute(live, 5 * 60_000).blocks[0]!;
    expect(added).toMatchObject({ minutes: 13, added: [0, 1, 0] });
    expect(rotationEnds(added)).toEqual([4 * 60_000, 9 * 60_000, 13 * 60_000]);
    // A parallel block just gets longer.
    expect(addMinute({ ...live, blocks: [block('b', 12, three)] }, 0).blocks[0]).toEqual(block('b', 12 + 1, three));
  });

  it('always ends the last rotation with the block, in order, each a fair share', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 90 }),
        fc.integer({ min: 2, max: 6 }),
        fc.array(fc.nat({ max: 30 }), { maxLength: 6 }),
        fc.nat(),
        (minutes, n, taps, at) => {
          let live = {
            blocks: [block('b', minutes, Array.from({ length: n }, (_, i) => station(`d${i}`)), { rotate: true })],
            current: 0,
            clock: { startedAt: 0, elapsed: 0 },
          };
          for (const tap of taps) live = { ...live, ...addMinute(live, (tap * 60_000 + at) % (minutes * 60_000 + 1)) };
          const b = live.blocks[0]!;
          const ends = rotationEnds(b);
          expect(ends).toHaveLength(n);
          expect(ends[n - 1]).toBe(b.minutes * 60_000);
          expect(b.minutes).toBe(minutes + taps.length);
          ends.forEach((end, i) => {
            expect(end % 1000).toBe(0);
            const length = end - (i === 0 ? 0 : ends[i - 1]!);
            // Each rotation gets the even share of the planned time (within a second), plus its own added minutes.
            const share = (minutes * 60_000) / n + (b.added?.[i] ?? 0) * 60_000;
            expect(Math.abs(length - share)).toBeLessThanOrEqual(1000);
          });
        },
      ),
    );
  });

  it('counts each rotating drill’s share in stats', () => {
    const drills = indexDrills([drill('post', { tags: ['Post'] }), drill('guard', { tags: ['Guard'] })]);
    const done = practice({
      status: 'done',
      blocks: [block('b', 12, [station('post', { group: 'A', coach: 'Coach Sam' }), station('guard', { group: 'B' })], { rotate: true, actualSeconds: 720 })],
    });
    const stats = practiceStats([done], drills);
    expect(stats.minutes).toBe(12);
    expect(stats.drills.map((d) => d.minutes)).toEqual([6, 6]);
  });

  it('moves hand-picked players with their group', () => {
    const plan = practice({
      attending: ['Ann', 'Bea'],
      blocks: [
        block('b', 12, [station('post', { group: 'custom', players: ['Ann'] }), station('guard', { group: 'custom', players: ['Bea'], coach: 'Coach Lee' })], {
          rotate: true,
        }),
      ],
    });
    const b = plan.blocks[0]!;
    expect(groupFrom(b, 1, 1).players).toEqual(['Ann']);
  });
});

describe('custom station groups (PR4)', () => {
  const roster = ['Ann', 'Bea', 'Cy', 'Di'].map((id) => player(id));
  const plan = practice({
    attending: ['Ann', 'Bea', 'Cy', 'Di'],
    teams: { A: ['Cy'], B: ['Di'] },
    blocks: [
      block('b1', 10, [
        station('shoot', { coach: 'Coach Sam', group: 'custom', players: ['Bea', 'Ann'] }),
        station('close', { group: 'custom', players: [] }),
      ]),
      block('b2', 10, [station('warm', { group: 'custom', players: ['Ann'] }), station('water', { group: 'custom' })]),
    ],
  });

  it('says who each kind of station is for', () => {
    const p = practice({ attending: ['Ann', 'Bea'], teams: { A: ['Cy'], B: [] } });
    expect(stationPlayerIds(p, { group: 'all' })).toEqual(['Ann', 'Bea']);
    expect(stationPlayerIds(p, { group: 'A' })).toEqual(['Cy']);
    expect(stationPlayerIds(p, { group: 'custom', players: ['Bea', 'Zed'] })).toEqual(['Bea']);
    expect(stationPlayerIds(p, { group: 'custom' })).toEqual([]);
    expect(stationPlayerNames(p, { group: 'custom', players: ['Bea', 'Ann'] }, roster)).toBe('Ann, Bea');
    expect(stationPlayerNames(p, { group: 'all' }, roster)).toBe('');
  });

  it('picking a player moves them out of the block’s other custom stations only', () => {
    const blocks = setStationPlayer(plan.blocks, 'b1', 1, 'Ann', true);
    expect(blocks[0]!.stations[0]!.players).toEqual(['Bea']);
    expect(blocks[0]!.stations[1]!.players).toEqual(['Ann']);
    expect(blocks[1]).toBe(plan.blocks[1]);
  });

  it('unpicking removes a player from that station only, and picking twice changes nothing', () => {
    const off = setStationPlayer(plan.blocks, 'b1', 0, 'Ann', false);
    expect(off[0]!.stations[0]!.players).toEqual(['Bea']);
    expect(setStationPlayer(plan.blocks, 'b1', 0, 'Ann', true)[0]!.stations[0]!.players).toEqual(['Bea', 'Ann']);
  });

  it('keeps picked players when the group changes away from custom', () => {
    const s = { ...plan.blocks[0]!.stations[0]!, group: 'A' as const };
    expect(s.players).toEqual(['Bea', 'Ann']);
    expect(stationPlayerIds(plan, s)).toEqual(['Cy']);
    expect(stationPlayerIds(plan, { ...s, group: 'custom' })).toEqual(['Bea', 'Ann']);
  });

  it('picking a player clears them from kept picks on a station switched away from custom', () => {
    const switched = plan.blocks.map((b, i) =>
      i === 0 ? { ...b, stations: b.stations.map((s, k) => (k === 0 ? { ...s, group: 'A' as const } : s)) } : b,
    );
    const blocks = setStationPlayer(switched, 'b1', 1, 'Ann', true);
    expect(blocks[0]!.stations[0]!.players).toEqual(['Bea']);
    expect(blocks[0]!.stations[1]!.players).toEqual(['Ann']);
  });

  it('knows who is already in another drill, and who is in none', () => {
    const b = plan.blocks[0]!;
    expect([...inOtherStations(plan, b, 1)].sort()).toEqual(['Ann', 'Bea']);
    expect([...inOtherStations(plan, b, 0)]).toEqual([]);
    expect(notInAnyStation(plan, b)).toEqual(['Cy', 'Di']);
    const mixed = block('b3', 5, [station('shoot', { group: 'A' }), station('close', { group: 'custom' })]);
    expect([...inOtherStations(plan, mixed, 1)]).toEqual(['Cy']);
    const everyone = block('b4', 5, [station('shoot'), station('close', { group: 'custom' })]);
    expect(inOtherStations(plan, everyone, 1).size).toBe(4);
  });

  it('never puts a player in two custom stations of one block (property)', () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const op = fc.record({
      block: fc.integer({ min: 0, max: 1 }),
      station: fc.integer({ min: 0, max: 2 }),
      player: fc.constantFrom(...ids),
      picked: fc.boolean(),
    });
    fc.assert(
      fc.property(fc.array(op, { maxLength: 40 }), (ops) => {
        const make = (id: string) =>
          block(id, 5, [station('shoot', { group: 'custom' }), station('close', { group: 'custom' }), station('warm', { group: 'custom' })]);
        let blocks = [make('x'), make('y')];
        for (const o of ops) blocks = setStationPlayer(blocks, blocks[o.block]!.id, o.station, o.player, o.picked);
        for (const b of blocks) {
          const all = b.stations.flatMap((s) => s.players ?? []);
          expect(new Set(all).size).toBe(all.length);
        }
      }),
    );
  });
});
