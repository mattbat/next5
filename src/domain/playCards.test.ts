import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { DefenseFormation, OffenseFormation, StackSide } from '../data/types';
import type { Lineup } from '../engine';
import {
  COURT,
  COURT_BOUNDS,
  STACK_LINE_Y,
  THIRD_HASH_Y,
  animatedStackPositions,
  clampPoint,
  computeStackPlan,
  defaultDefensePositions,
  defaultOffenseFormation,
  defaultOffensePositions,
  defaultStackPositions,
  lineupKey,
  mirrorPositions,
  resolvePlayCards,
  stackLaneX,
} from './playCards';

const lineup2G2F1C: Lineup = [
  { playerId: 'g1', positionId: 'G' },
  { playerId: 'g2', positionId: 'G' },
  { playerId: 'f1', positionId: 'F' },
  { playerId: 'f2', positionId: 'F' },
  { playerId: 'c1', positionId: 'C' },
];

const lineup1G2F2C: Lineup = [
  { playerId: 'g1', positionId: 'G' },
  { playerId: 'f1', positionId: 'F' },
  { playerId: 'f2', positionId: 'F' },
  { playerId: 'c1', positionId: 'C' },
  { playerId: 'c2', positionId: 'C' },
];

describe('lineupKey', () => {
  it('returns the same canonical key regardless of slot order', () => {
    const a = lineupKey(lineup2G2F1C);
    const b = lineupKey([...lineup2G2F1C].reverse());
    expect(a).toBe(b);
    expect(a).toBe('c1|f1|f2|g1|g2');
  });

  it('produces distinct keys when one player changes', () => {
    expect(lineupKey(lineup2G2F1C)).not.toBe(lineupKey(lineup1G2F2C));
  });
});

describe('offense default positions', () => {
  it('auto-selects 1-2-2 for 2-center lineups and 2-2-1 for 1-center lineups', () => {
    expect(defaultOffenseFormation(lineup1G2F2C)).toBe('1-2-2');
    expect(defaultOffenseFormation(lineup2G2F1C)).toBe('2-2-1');
  });

  it('places 1-2-2 with guard at top of key, forwards on wings, centers on low blocks', () => {
    const pos = defaultOffensePositions(lineup1G2F2C, '1-2-2');
    expect(pos.g1).toEqual({ x: 50, y: 66 });
    expect([pos.f1!.x, pos.f2!.x].sort((a, b) => a - b)).toEqual([15, 85]);
    expect(pos.f1!.y).toBe(43);
    expect(pos.f2!.y).toBe(43);
    expect([pos.c1!.x, pos.c2!.x].sort((a, b) => a - b)).toEqual([33, 67]);
    expect(pos.c1!.y).toBe(24);
    expect(pos.c2!.y).toBe(24);
  });

  it('places 2-2-1 with 2 guards up top, 2 forwards on wings, 1 center on low block', () => {
    const pos = defaultOffensePositions(lineup2G2F1C, '2-2-1');
    expect([pos.g1!.x, pos.g2!.x].sort((a, b) => a - b)).toEqual([34, 66]);
    expect(pos.g1!.y).toBe(67);
    expect([pos.f1!.x, pos.f2!.x].sort((a, b) => a - b)).toEqual([15, 85]);
    expect(pos.c1).toEqual({ x: 67, y: 24 });
  });
});

describe('defense default positions', () => {
  it('places 2-3 zone with guards up top, center middle low, forwards tight to the lane and low block', () => {
    const pos = defaultDefensePositions(lineup2G2F1C, '2-3');
    expect([pos.g1!.x, pos.g2!.x].sort((a, b) => a - b)).toEqual([35, 65]);
    expect(pos.g1!.y).toBe(54);
    expect(pos.c1).toEqual({ x: 50, y: 29 });
    expect([pos.f1!.x, pos.f2!.x].sort((a, b) => a - b)).toEqual([28, 72]);
    expect(pos.f1!.y).toBe(30);
  });

  it('places 3-2 zone with guards and forwards up top, centers down low', () => {
    const pos = defaultDefensePositions(lineup1G2F2C, '3-2');
    // Guard + 2 forwards up top (y >= 48), 2 centers down low (y = 26)
    expect(pos.g1!.y).toBeGreaterThanOrEqual(48);
    expect(pos.f1!.y).toBeGreaterThanOrEqual(48);
    expect(pos.f2!.y).toBeGreaterThanOrEqual(48);
    expect([pos.c1!.x, pos.c2!.x].sort((a, b) => a - b)).toEqual([35, 65]);
    expect(pos.c1!.y).toBe(26);
    expect(pos.c2!.y).toBe(26);
  });

  it('places Box & 1 with guard at top of key, forwards at elbows, centers on low blocks', () => {
    const pos = defaultDefensePositions(lineup1G2F2C, 'box-1');
    expect(pos.g1).toEqual({ x: 50, y: 62 });
    expect([pos.f1!.x, pos.f2!.x].sort((a, b) => a - b)).toEqual([36, 64]);
    expect(pos.f1!.y).toBe(46);
    expect([pos.c1!.x, pos.c2!.x].sort((a, b) => a - b)).toEqual([36, 64]);
    expect(pos.c1!.y).toBe(24);
  });
});

describe('inbounding stack defaults, mirroring, annotations and animation', () => {
  it('defaults to a Center inbounding from the baseline and 4 players single-file starting at the 3rd hash mark', () => {
    const pos = defaultStackPositions(lineup2G2F1C, 'right');
    const laneX = stackLaneX('right');
    expect(pos.c1).toEqual({ x: laneX, y: COURT.inbounderY });
    const stackYs = ['g1', 'g2', 'f1', 'f2'].map((id) => pos[id]!.y);
    expect(stackYs).toEqual([...STACK_LINE_Y]);
    expect(stackYs[0]).toBe(THIRD_HASH_Y);
    for (const id of ['g1', 'g2', 'f1', 'f2']) {
      expect(pos[id]!.x).toBe(laneX);
    }
  });

  it('falls back gracefully when no Center is in the lineup', () => {
    const noCenter: Lineup = [
      { playerId: 'g1', positionId: 'G' },
      { playerId: 'g2', positionId: 'G' },
      { playerId: 'f1', positionId: 'F' },
      { playerId: 'f2', positionId: 'F' },
      { playerId: 'g3', positionId: 'G' },
    ];
    const pos = defaultStackPositions(noCenter, 'left');
    expect(pos.f1).toEqual({ x: stackLaneX('left'), y: COURT.inbounderY });
  });

  it('mirrors left and right stack positions across the basket (x = 50)', () => {
    const right = defaultStackPositions(lineup2G2F1C, 'right');
    const mirrored = mirrorPositions(right);
    const left = defaultStackPositions(lineup2G2F1C, 'left');
    expect(mirrored).toEqual(left);
  });

  it('computes the 4 stack movements accurately for both right and left lane', () => {
    for (const side of ['right', 'left'] as StackSide[]) {
      const pos = defaultStackPositions(lineup2G2F1C, side);
      const plan = computeStackPlan(lineup2G2F1C, pos, side);
      expect(plan.inbounderId).toBe('c1');
      expect(plan.moves).toHaveLength(4);
      const [m1, m2, m3, m4] = plan.moves;
      // 1st player: parallel to baseline AWAY from basket (x = 50)
      expect(m1!.step).toBe(1);
      expect(m1!.to.y).toBe(m1!.from.y);
      expect(Math.abs(m1!.to.x - 50)).toBeGreaterThan(Math.abs(m1!.from.x - 50));
      // 2nd player: parallel to baseline TOWARD basket (across lane)
      expect(m2!.step).toBe(2);
      expect(m2!.to.y).toBe(m2!.from.y);
      if (side === 'right') expect(m2!.to.x).toBeLessThan(m2!.from.x);
      else expect(m2!.to.x).toBeGreaterThan(m2!.from.x);
      // 3rd player: comes forward toward inbounder (smaller y)
      expect(m3!.step).toBe(3);
      expect(m3!.to.y).toBeLessThan(m3!.from.y);
      expect(m3!.control).toBeDefined();
      // 4th player: pops back away from inbounder (larger y)
      expect(m4!.step).toBe(4);
      expect(m4!.to.y).toBeGreaterThan(m4!.from.y);
    }
  });

  it('recomputes inbounder and stack order dynamically after dragging players', () => {
    const pos = defaultStackPositions(lineup2G2F1C, 'right');
    // Drag g1 onto the baseline and c1 into the 4th spot at the bottom of the stack.
    const reordered = {
      ...pos,
      g1: { x: 63, y: 5.5 },
      c1: { x: 63, y: 80 },
    };
    const plan = computeStackPlan(lineup2G2F1C, reordered, 'right');
    expect(plan.inbounderId).toBe('g1');
    expect(plan.moves.map((m) => m.playerId)).toEqual(['g2', 'f1', 'f2', 'c1']);
  });

  it('animates players step-by-step (1→4) and all at once', () => {
    const pos = defaultStackPositions(lineup2G2F1C, 'right');
    const plan = computeStackPlan(lineup2G2F1C, pos, 'right');
    expect(animatedStackPositions(pos, plan, 0)).toEqual(pos);

    const step1 = animatedStackPositions(pos, plan, 1);
    expect(step1[plan.moves[0]!.playerId]).toEqual(plan.moves[0]!.to);
    expect(step1[plan.moves[1]!.playerId]).toEqual(plan.moves[1]!.from);

    const step2 = animatedStackPositions(pos, plan, 2);
    expect(step2[plan.moves[0]!.playerId]).toEqual(plan.moves[0]!.to);
    expect(step2[plan.moves[1]!.playerId]).toEqual(plan.moves[1]!.to);
    expect(step2[plan.moves[2]!.playerId]).toEqual(plan.moves[2]!.from);

    const all = animatedStackPositions(pos, plan, 'all');
    for (const move of plan.moves) {
      expect(all[move.playerId]).toEqual(move.to);
    }
    expect(all[plan.inbounderId!]).toEqual(pos[plan.inbounderId!]);
  });

  it('merges saved custom coordinates with defaults and clamps out-of-range coordinates', () => {
    const resolved = resolvePlayCards(lineup2G2F1C, {
      offense: { formation: '1-2-2', positions: { g1: { x: 120, y: 3 } } },
      defense: { formation: 'box-1', positions: { c1: { x: 40, y: 30 } } },
      stack: { side: 'left', positions: { c1: { x: 37, y: 7.5 } } },
    });
    expect(resolved.offense.formation).toBe('1-2-2');
    expect(resolved.offense.positions.g1).toEqual(clampPoint({ x: 120, y: 3 }, false));
    expect(resolved.defense.formation).toBe('box-1');
    expect(resolved.defense.positions.c1).toEqual({ x: 40, y: 30 });
    expect(resolved.stack.side).toBe('left');
    expect(resolved.stack.positions.c1).toEqual({ x: 37, y: 7.5 });
  });
});

describe('play cards properties', () => {
  const posArb = fc.constantFrom<'G' | 'F' | 'C' | null>('G', 'F', 'C', null);
  const lineupArb = fc.tuple(posArb, posArb, posArb, posArb, posArb).map(
    (positions): Lineup => positions.map((positionId, i) => ({ playerId: `p${i + 1}`, positionId })),
  );

  it('always produces 5 distinct in-bounds positions for every formation and valid animation endpoints', () => {
    fc.assert(
      fc.property(
        lineupArb,
        fc.constantFrom<OffenseFormation>('1-2-2', '2-2-1'),
        fc.constantFrom<DefenseFormation>('2-3', '3-2', 'box-1'),
        fc.constantFrom<StackSide>('left', 'right'),
        (lineup, offForm, defForm, side) => {
          const checkMap = (map: Record<string, { x: number; y: number }>, minY: number) => {
            const keys = Object.keys(map);
            expect(keys).toHaveLength(5);
            const seen = new Set<string>();
            for (const pt of Object.values(map)) {
              expect(pt.x).toBeGreaterThanOrEqual(COURT_BOUNDS.minX);
              expect(pt.x).toBeLessThanOrEqual(COURT_BOUNDS.maxX);
              expect(pt.y).toBeGreaterThanOrEqual(minY);
              expect(pt.y).toBeLessThanOrEqual(COURT_BOUNDS.maxY);
              seen.add(`${pt.x},${pt.y}`);
            }
            expect(seen.size).toBe(5);
          };

          checkMap(defaultOffensePositions(lineup, offForm), COURT_BOUNDS.minYInbounds);
          checkMap(defaultDefensePositions(lineup, defForm), COURT_BOUNDS.minYInbounds);
          const stack = defaultStackPositions(lineup, side);
          checkMap(stack, COURT_BOUNDS.minYStack);

          const plan = computeStackPlan(lineup, stack, side);
          expect(plan.inbounderId).not.toBeNull();
          expect(plan.moves).toHaveLength(4);
          for (const move of plan.moves) {
            expect(move.to.x).toBeGreaterThanOrEqual(COURT_BOUNDS.minX);
            expect(move.to.x).toBeLessThanOrEqual(COURT_BOUNDS.maxX);
            expect(move.to.y).toBeGreaterThanOrEqual(COURT_BOUNDS.minYInbounds);
            expect(move.to.y).toBeLessThanOrEqual(COURT_BOUNDS.maxY);
          }
        },
      ),
    );
  });
});
