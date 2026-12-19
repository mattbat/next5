import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { DefenseFormation, OffenseFormation, PlayCardKind, Player, StackSide } from '../data/types';
import { DEFAULT_POSITIONS } from '../data/defaults';
import type { Lineup } from '../engine';
import {
  COURT,
  COURT_BOUNDS,
  SIDELINE_INBOUNDER_X,
  SIDELINE_STACK_X,
  SIDELINE_STACK_Y,
  STACK_LINE_Y,
  THIRD_HASH_Y,
  animatedStackPositions,
  clampPoint,
  computeStackPlan,
  convertStackPositions,
  defaultDefensePositions,
  defaultOffenseFormation,
  defaultOffensePositions,
  defaultStackPositions,
  formationRoles,
  isGenericPlayerId,
  isSegmentPlayCardKey,
  isSidelineStack,
  keepPlayCardFormations,
  lineupKey,
  mirrorPositions,
  parseSegmentPlayCardKey,
  practiceBaseLineup,
  practiceCardLineup,
  reconcileGamePlayCards,
  resolvePlayCards,
  segmentPlayCardKey,
  stackLaneX,
  swapPlayerInPlayCards,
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

describe('segment play card keys', () => {
  it('formats, recognizes, and parses per-segment keys cleanly', () => {
    expect(segmentPlayCardKey(0)).toBe('seg:0');
    expect(segmentPlayCardKey(7)).toBe('seg:7');
    expect(isSegmentPlayCardKey('seg:0')).toBe(true);
    expect(isSegmentPlayCardKey('seg:12')).toBe(true);
    expect(isSegmentPlayCardKey('c1|f1|f2|g1|g2')).toBe(false);
    expect(isSegmentPlayCardKey('seg:-1')).toBe(false);
    expect(parseSegmentPlayCardKey('seg:3')).toBe(3);
    expect(parseSegmentPlayCardKey('c1|f1|f2|g1|g2')).toBeNull();
  });
});

describe('play card reconciliation on lineup changes', () => {
  it('keeps formations and stack side while clearing custom coordinates', () => {
    const kept = keepPlayCardFormations({
      offense: { formation: '1-2-2', positions: { g1: { x: 20, y: 80 } } },
      defense: { formation: 'box-1', positions: { c1: { x: 50, y: 30 } } },
      stack: { side: 'left-sideline', positions: { f1: { x: 10, y: 75 } } },
    });
    expect(kept).toEqual({
      offense: { formation: '1-2-2', positions: {} },
      defense: { formation: 'box-1', positions: {} },
      stack: { side: 'left-sideline', positions: {} },
    });
    expect(keepPlayCardFormations(undefined)).toBeUndefined();
    expect(keepPlayCardFormations({})).toBeUndefined();
  });

  it('transfers the leaving player spot to the incoming player on a single-player swap', () => {
    const saved = {
      offense: {
        formation: '1-2-2' as const,
        positions: {
          g1: { x: 48, y: 70 },
          g2: { x: 22, y: 45 },
          f1: { x: 80, y: 44 },
          f2: { x: 35, y: 26 },
          c1: { x: 66, y: 25 },
        },
      },
      defense: { formation: '3-2' as const, positions: {} },
      stack: {
        side: 'left' as const,
        positions: { c1: { x: 37, y: 7.5 }, g1: { x: 37, y: 36 } },
      },
    };
    const swapped = swapPlayerInPlayCards(lineup2G2F1C, saved, 'g2', 'c2');
    expect(swapped?.offense?.formation).toBe('1-2-2');
    expect(swapped?.offense?.positions).toEqual({
      g1: { x: 48, y: 70 },
      f1: { x: 80, y: 44 },
      f2: { x: 35, y: 26 },
      c1: { x: 66, y: 25 },
      c2: { x: 22, y: 45 },
    });
    expect(swapped?.offense?.positions.g2).toBeUndefined();
    // Formation-only card stays empty so defaults apply to the new lineup.
    expect(swapped?.defense).toEqual({ formation: '3-2', positions: {} });
    // Partial stack card keeps custom spots and puts c2 into g2's resolved stack spot without collisions.
    expect(swapped?.stack?.side).toBe('left');
    expect(swapped?.stack?.positions.c1).toEqual({ x: 37, y: 7.5 });
    expect(swapped?.stack?.positions.g1).toEqual({ x: 37, y: 36 });
    expect(swapped?.stack?.positions.g2).toBeUndefined();
    expect(swapped?.stack?.positions.c2).toBeDefined();
  });

  it('reconciles unchanged, single-swapped, multi-changed, cleared, and truncated segments', () => {
    const altLineup: Lineup = [
      { playerId: 'a1', positionId: 'G' },
      { playerId: 'a2', positionId: 'G' },
      { playerId: 'a3', positionId: 'F' },
      { playerId: 'a4', positionId: 'F' },
      { playerId: 'a5', positionId: 'C' },
    ];
    const beforePlan = [lineup2G2F1C, lineup2G2F1C, lineup2G2F1C, lineup2G2F1C];
    const afterPlan = [
      lineup2G2F1C, // seg:0 unchanged
      lineup1G2F2C, // seg:1 single swap: g2 -> c2
      altLineup, // seg:2 all 5 changed
    ]; // seg:3 truncated

    const cardWithPos = {
      offense: { formation: '1-2-2' as const, positions: { g2: { x: 18, y: 55 }, g1: { x: 50, y: 66 } } },
      defense: { formation: 'box-1' as const, positions: { c1: { x: 50, y: 30 } } },
    };
    const playCards = {
      [segmentPlayCardKey(0)]: cardWithPos,
      [segmentPlayCardKey(1)]: cardWithPos,
      [segmentPlayCardKey(2)]: cardWithPos,
      [segmentPlayCardKey(3)]: cardWithPos,
    };

    const reconciled = reconcileGamePlayCards(playCards, beforePlan, afterPlan)!;
    // seg:0 kept verbatim
    expect(reconciled[segmentPlayCardKey(0)]).toBe(cardWithPos);
    // seg:1 single swap transferred g2's spot to c2
    expect(reconciled[segmentPlayCardKey(1)]?.offense?.formation).toBe('1-2-2');
    expect(reconciled[segmentPlayCardKey(1)]?.offense?.positions.c2).toEqual({ x: 18, y: 55 });
    expect(reconciled[segmentPlayCardKey(1)]?.offense?.positions.g2).toBeUndefined();
    // seg:2 multi-change kept formations and cleared dragged positions
    expect(reconciled[segmentPlayCardKey(2)]).toEqual({
      offense: { formation: '1-2-2', positions: {} },
      defense: { formation: 'box-1', positions: {} },
    });
    // seg:3 dropped because new plan has 3 segments
    expect(reconciled[segmentPlayCardKey(3)]).toBeUndefined();

    // Clearing the plan keeps formations for all existing segments with empty positions
    const cleared = reconcileGamePlayCards(playCards, beforePlan, [])!;
    expect(cleared[segmentPlayCardKey(0)]).toEqual({
      offense: { formation: '1-2-2', positions: {} },
      defense: { formation: 'box-1', positions: {} },
    });
    expect(cleared[segmentPlayCardKey(3)]).toEqual({
      offense: { formation: '1-2-2', positions: {} },
      defense: { formation: 'box-1', positions: {} },
    });
  });
});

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

    const leftSide = defaultStackPositions(lineup2G2F1C, 'left-sideline');
    const rightSide = defaultStackPositions(lineup2G2F1C, 'right-sideline');
    expect(mirrorPositions(leftSide)).toEqual(rightSide);
  });

  it('places sideline stack midway between 3-point arc and half-court with 4 oriented cuts', () => {
    expect(isSidelineStack('left-sideline')).toBe(true);
    expect(isSidelineStack('right-sideline')).toBe(true);
    expect(isSidelineStack('left')).toBe(false);

    for (const side of ['left-sideline', 'right-sideline'] as StackSide[]) {
      const pos = defaultStackPositions(lineup2G2F1C, side);
      const expectedInboundX = side === 'left-sideline' ? SIDELINE_INBOUNDER_X : 100 - SIDELINE_INBOUNDER_X;
      expect(pos.c1).toEqual({ x: expectedInboundX, y: SIDELINE_STACK_Y });
      const stackXs = ['g1', 'g2', 'f1', 'f2'].map((id) => pos[id]!.x);
      expect(stackXs).toEqual(
        SIDELINE_STACK_X.map((x) => (side === 'left-sideline' ? x : 100 - x)),
      );
      for (const id of ['g1', 'g2', 'f1', 'f2']) {
        expect(pos[id]!.y).toBe(SIDELINE_STACK_Y);
      }

      const plan = computeStackPlan(lineup2G2F1C, pos, side);
      expect(plan.inbounderId).toBe('c1');
      expect(plan.moves).toHaveLength(4);
      const [m1, m2, m3, m4] = plan.moves;
      // 1st player: parallel to sideline AWAY from basket (+y toward half-court)
      expect(m1!.to.x).toBe(m1!.from.x);
      expect(m1!.to.y).toBeGreaterThan(m1!.from.y);
      // 2nd player: parallel to sideline TOWARD basket (-y toward hoop)
      expect(m2!.to.x).toBe(m2!.from.x);
      expect(m2!.to.y).toBeLessThan(m2!.from.y);
      // 3rd player: forward TOWARD inbounder with curved control point
      expect(m3!.control).toBeDefined();
      if (side === 'left-sideline') expect(m3!.to.x).toBeLessThan(m3!.from.x);
      else expect(m3!.to.x).toBeGreaterThan(m3!.from.x);
      // 4th player: pops back AWAY from inbounder
      if (side === 'left-sideline') expect(m4!.to.x).toBeGreaterThan(m4!.from.x);
      else expect(m4!.to.x).toBeLessThan(m4!.from.x);
    }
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

  it('preserves custom stack order when switching across all 4 inbound locations (baseline ↔ sideline)', () => {
    // Start on Right lane with a custom order: f2 inbounder, then f1, c1, g2, g1
    const customRight = {
      f2: { x: 63, y: 7.5 },
      f1: { x: 63, y: STACK_LINE_Y[0] },
      c1: { x: 63, y: STACK_LINE_Y[1] },
      g2: { x: 63, y: STACK_LINE_Y[2] },
      g1: { x: 63, y: STACK_LINE_Y[3] },
    };
    const expectedOrder = ['f1', 'c1', 'g2', 'g1'];

    const leftSide = convertStackPositions(lineup2G2F1C, customRight, 'right', 'left-sideline');
    const p1 = computeStackPlan(lineup2G2F1C, leftSide, 'left-sideline');
    expect(p1.inbounderId).toBe('f2');
    expect(p1.moves.map((m) => m.playerId)).toEqual(expectedOrder);

    const rightSide = convertStackPositions(lineup2G2F1C, leftSide, 'left-sideline', 'right-sideline');
    const p2 = computeStackPlan(lineup2G2F1C, rightSide, 'right-sideline');
    expect(p2.inbounderId).toBe('f2');
    expect(p2.moves.map((m) => m.playerId)).toEqual(expectedOrder);

    const leftLane = convertStackPositions(lineup2G2F1C, rightSide, 'right-sideline', 'left');
    const p3 = computeStackPlan(lineup2G2F1C, leftLane, 'left');
    expect(p3.inbounderId).toBe('f2');
    expect(p3.moves.map((m) => m.playerId)).toEqual(expectedOrder);

    const backRight = convertStackPositions(lineup2G2F1C, leftLane, 'left', 'right');
    const p4 = computeStackPlan(lineup2G2F1C, backRight, 'right');
    expect(p4.inbounderId).toBe('f2');
    expect(p4.moves.map((m) => m.playerId)).toEqual(expectedOrder);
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
        fc.constantFrom<StackSide>('left', 'right', 'left-sideline', 'right-sideline'),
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

describe('practice play cards (generic positions and player selection)', () => {
  const makePlayer = (id: string, name: string, number: string, skills: Player['skills']): Player => ({
    id,
    teamId: 't1',
    name,
    number,
    skills,
    active: true,
    createdAt: 1,
    updatedAt: 1,
  });

  const roster: Player[] = [
    makePlayer('g1', 'Avery', '3', { G: 3 }),
    makePlayer('g2', 'Blake', '5', { G: 2 }),
    makePlayer('g3', 'Jordan', '23', { G: 3 }),
    makePlayer('f1', 'Casey', '10', { F: 2, C: 3 }),
    makePlayer('f2', 'Devon', '12', { F: 3 }),
    makePlayer('c1', 'Harper', '22', { C: 3 }),
    makePlayer('c2', 'Logan', '33', { C: 2 }),
  ];
  const byId = new Map(roster.map((p) => [p.id, p]));
  const req = { G: 2, F: 2, C: 1 };

  it('adapts generic position circles to the active formation when no players are chosen', () => {
    expect(formationRoles('offense', '2-2-1', '2-3')).toEqual(['G', 'G', 'F', 'F', 'C']);
    expect(formationRoles('offense', '1-2-2', '2-3')).toEqual(['G', 'F', 'F', 'C', 'C']);
    expect(formationRoles('defense', '2-2-1', '2-3')).toEqual(['G', 'G', 'F', 'F', 'C']);
    expect(formationRoles('defense', '2-2-1', '3-2')).toEqual(['G', 'F', 'F', 'C', 'C']);
    expect(formationRoles('defense', '2-2-1', 'box-1')).toEqual(['G', 'F', 'F', 'C', 'C']);
    expect(formationRoles('stack', '1-2-2', 'box-1')).toEqual(['G', 'G', 'F', 'F', 'C']);

    const off221 = practiceCardLineup([], byId, DEFAULT_POSITIONS, req, 'offense', '2-2-1', '2-3');
    expect(off221.lineup.map((s) => s.positionId)).toEqual(['G', 'G', 'F', 'F', 'C']);
    expect(off221.lineup.every((s) => isGenericPlayerId(s.playerId))).toBe(true);
    expect(off221.lineup.map((s) => off221.byId.get(s.playerId)?.name)).toEqual([
      'Guard',
      'Guard',
      'Forward',
      'Forward',
      'Center',
    ]);
    expect(off221.lineup.every((s) => off221.byId.get(s.playerId)?.number === '')).toBe(true);

    const off122 = practiceCardLineup([], byId, DEFAULT_POSITIONS, req, 'offense', '1-2-2', '2-3');
    expect(off122.lineup.map((s) => s.positionId)).toEqual(['G', 'F', 'F', 'C', 'C']);
    expect(off122.lineup.map((s) => off122.byId.get(s.playerId)?.name)).toEqual([
      'Guard',
      'Forward',
      'Forward',
      'Center',
      'Center',
    ]);

    const defBox = practiceCardLineup([], byId, DEFAULT_POSITIONS, req, 'defense', '2-2-1', 'box-1');
    expect(defBox.lineup.map((s) => s.positionId)).toEqual(['G', 'F', 'F', 'C', 'C']);
  });

  it('places partial player selections in matching roles and fills open spots generically', () => {
    const view = practiceCardLineup(['g1', 'c1'], byId, DEFAULT_POSITIONS, req, 'offense', '1-2-2', '2-3');
    expect(view.lineup).toHaveLength(5);
    expect(view.lineup.find((s) => s.playerId === 'g1')?.positionId).toBe('G');
    expect(view.lineup.find((s) => s.playerId === 'c1')?.positionId).toBe('C');
    const generics = view.lineup.filter((s) => isGenericPlayerId(s.playerId));
    expect(generics.map((s) => s.positionId)).toEqual(['F', 'F', 'C']);

    // Two centers on 2-2-1: second center takes a Forward slot rather than a Guard slot.
    const twoCenters = practiceCardLineup(['c1', 'c2'], byId, DEFAULT_POSITIONS, req, 'offense', '2-2-1', '2-3');
    const remainingRoles = twoCenters.lineup.filter((s) => isGenericPlayerId(s.playerId)).map((s) => s.positionId);
    expect(remainingRoles).toEqual(['G', 'G', 'F']);
  });

  it('assigns all 5 chosen players via team requirements and falls back cleanly when uncovered', () => {
    // 5 players covering { G: 2, F: 2, C: 1 } (Casey covers F while Harper covers C).
    const full = practiceCardLineup(
      ['g1', 'g2', 'f1', 'f2', 'c1'],
      byId,
      DEFAULT_POSITIONS,
      req,
      'offense',
      '2-2-1',
      '2-3',
    );
    expect(full.lineup.every((s) => !isGenericPlayerId(s.playerId))).toBe(true);
    expect(full.lineup.find((s) => s.playerId === 'f1')?.positionId).toBe('F');
    expect(full.lineup.find((s) => s.playerId === 'c1')?.positionId).toBe('C');

    // 5 players with no Center still succeed using each player's best skill position.
    const noCenter = practiceCardLineup(
      ['g1', 'g2', 'g3', 'f2', 'g1'],
      byId,
      DEFAULT_POSITIONS,
      req,
      'offense',
      '2-2-1',
      '2-3',
    );
    // Duplicate g1 is ignored, leaving 4 real players + 1 generic Center.
    expect(noCenter.lineup.filter((s) => !isGenericPlayerId(s.playerId))).toHaveLength(4);
    expect(noCenter.lineup.filter((s) => isGenericPlayerId(s.playerId)).map((s) => s.positionId)).toEqual(['C']);

    // 2 centers infer 1-2-2 default offense formation.
    const base = practiceBaseLineup(['g1', 'f2', 'f1', 'c1', 'c2'], byId, { G: 1, F: 1, C: 2 });
    expect(defaultOffenseFormation(base)).toBe('1-2-2');
  });

  it('always builds 5 distinct tokens with valid court positions for any selection size 0..5', () => {
    fc.assert(
      fc.property(
        fc.subarray(roster.map((p) => p.id), { minLength: 0, maxLength: 5 }),
        fc.constantFrom<PlayCardKind>('offense', 'defense', 'stack'),
        fc.constantFrom<OffenseFormation>('1-2-2', '2-2-1'),
        fc.constantFrom<DefenseFormation>('2-3', '3-2', 'box-1'),
        (selected, card, offForm, defForm) => {
          const view = practiceCardLineup(selected, byId, DEFAULT_POSITIONS, req, card, offForm, defForm);
          expect(view.lineup).toHaveLength(5);
          const ids = new Set(view.lineup.map((s) => s.playerId));
          expect(ids.size).toBe(5);
          for (const slot of view.lineup) {
            expect(view.byId.has(slot.playerId)).toBe(true);
          }
          const resolved = resolvePlayCards(view.lineup, {
            offense: { formation: offForm, positions: {} },
            defense: { formation: defForm, positions: {} },
          });
          expect(Object.keys(resolved.offense.positions)).toHaveLength(5);
          expect(Object.keys(resolved.defense.positions)).toHaveLength(5);
          expect(Object.keys(resolved.stack.positions)).toHaveLength(5);
        },
      ),
    );
  });
});
