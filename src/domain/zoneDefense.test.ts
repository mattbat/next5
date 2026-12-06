import { describe, expect, it } from 'vitest';
import type { DefenseFormation } from '../data/types';
import type { Lineup } from '../engine';
import { defaultDefensePositions } from './playCards';
import {
  BALL_BOUNDS,
  BALL_PRESETS,
  DEFAULT_BALL_POINT,
  ZONE_SHIFT_RATIO,
  activeBallPreset,
  assignPlayersToZoneSlots,
  clampBallPoint,
  computeZoneDefense,
  smoothClosedPath,
  zoneSpecsForFormation,
} from './zoneDefense';

const lineup: Lineup = [
  { playerId: 'g1', positionId: 'G' },
  { playerId: 'g2', positionId: 'G' },
  { playerId: 'f1', positionId: 'F' },
  { playerId: 'f2', positionId: 'F' },
  { playerId: 'c1', positionId: 'C' },
];

const presetPoint = (id: (typeof BALL_PRESETS)[number]['id']) =>
  BALL_PRESETS.find((p) => p.id === id)!.point;

describe('zoneDefense', () => {
  it('defines 5 shaded zones for 2-3 and 3-2, and 4 box zones plus 1 unshaded spy for Box & 1', () => {
    const base23 = defaultDefensePositions(lineup, '2-3');
    const state23 = computeZoneDefense(lineup, base23, '2-3');
    expect(state23.areas).toHaveLength(5);
    expect(Object.values(state23.playerRoles).filter((r) => r.isSpy)).toHaveLength(0);

    const base32 = defaultDefensePositions(lineup, '3-2');
    const state32 = computeZoneDefense(lineup, base32, '3-2');
    expect(state32.areas).toHaveLength(5);
    expect(Object.values(state32.playerRoles).filter((r) => r.isSpy)).toHaveLength(0);

    const baseBox1 = defaultDefensePositions(lineup, 'box-1');
    const stateBox1 = computeZoneDefense(lineup, baseBox1, 'box-1');
    expect(stateBox1.areas).toHaveLength(4);
    const spies = Object.values(stateBox1.playerRoles).filter((r) => r.isSpy);
    expect(spies).toHaveLength(1);
    expect(spies[0]!.slotId).toBe('spy');
  });

  it('produces zero player or zone shift at the default Top ball position', () => {
    for (const formation of ['2-3', '3-2', 'box-1'] as DefenseFormation[]) {
      const base = defaultDefensePositions(lineup, formation);
      const state = computeZoneDefense(lineup, base, formation, DEFAULT_BALL_POINT);
      expect(state.preset).toBe('top');
      for (const slot of lineup) {
        expect(state.shiftedPositions[slot.playerId]).toEqual(base[slot.playerId]);
        expect(state.playerRoles[slot.playerId]!.shifted).toBe(false);
      }
      for (const area of state.areas) {
        expect(area.zoneShift).toEqual({ dx: 0, dy: 0 });
      }
    }
  });

  it('shifts 2-3 defenders and subtly leans zones toward the corner when the ball goes to L Corner', () => {
    const base = defaultDefensePositions(lineup, '2-3');
    const state = computeZoneDefense(lineup, base, '2-3', presetPoint('l-corner'));
    expect(state.preset).toBe('l-corner');

    const bySlot = new Map(
      Object.entries(state.playerRoles).map(([playerId, role]) => [role.slotId, playerId]),
    );
    const lowLeft = bySlot.get('low-left')!;
    const center = bySlot.get('center')!;
    const lowRight = bySlot.get('low-right')!;

    // Low-left closes out to the corner, center shifts to ball-side block, low-right cheats toward middle.
    expect(state.shiftedPositions[lowLeft]!.x).toBeLessThanOrEqual(base[lowLeft]!.x - 10);
    expect(state.shiftedPositions[lowLeft]!.y).toBeLessThan(base[lowLeft]!.y);
    expect(state.shiftedPositions[center]!.x).toBeLessThan(base[center]!.x - 10);
    expect(state.shiftedPositions[lowRight]!.x).toBeLessThan(base[lowRight]!.x - 12);

    // Zone areas lean subtly (~ZONE_SHIFT_RATIO) in the same direction as the players.
    const lowLeftArea = state.areas.find((a) => a.slotId === 'low-left')!;
    expect(lowLeftArea.zoneShift.dx).toBeLessThan(0);
    expect(Math.abs(lowLeftArea.zoneShift.dx)).toBeLessThan(
      Math.abs(state.shiftedPositions[lowLeft]!.x - base[lowLeft]!.x),
    );
    expect(lowLeftArea.zoneShift.dx).toBeCloseTo(-10 * ZONE_SHIFT_RATIO, 1);
  });

  it('mirrors left and right ball presets symmetrically across x = 50 for every formation', () => {
    for (const formation of ['2-3', '3-2', 'box-1'] as DefenseFormation[]) {
      const base = defaultDefensePositions(lineup, formation);
      const leftCorner = computeZoneDefense(lineup, base, formation, presetPoint('l-corner'));
      const rightCorner = computeZoneDefense(lineup, base, formation, presetPoint('r-corner'));

      const leftXs = Object.values(leftCorner.shiftedPositions)
        .map((p) => Math.round((100 - p.x) * 10) / 10)
        .sort((a, b) => a - b);
      const rightXs = Object.values(rightCorner.shiftedPositions)
        .map((p) => Math.round(p.x * 10) / 10)
        .sort((a, b) => a - b);
      expect(leftXs).toEqual(rightXs);
    }
  });

  it('interpolates smoothly for arbitrary dragged ball coordinates between presets', () => {
    const base = defaultDefensePositions(lineup, '2-3');
    const midBall = { x: 26, y: 64 };
    const state = computeZoneDefense(lineup, base, '2-3', midBall);
    const wingState = computeZoneDefense(lineup, base, '2-3', presetPoint('l-wing'));

    expect(state.preset).toBeNull();
    expect(activeBallPreset(midBall)).toBeNull();

    const topLeftId = Object.entries(state.playerRoles).find(([, r]) => r.slotId === 'top-left')![0];
    // Intermediate ball shifts top-left guard partway between base and full L Wing closeout.
    expect(state.shiftedPositions[topLeftId]!.x).toBeLessThan(base[topLeftId]!.x);
    expect(state.shiftedPositions[topLeftId]!.x).toBeGreaterThan(wingState.shiftedPositions[topLeftId]!.x);
  });

  it('keeps the Box & 1 spy stationary wherever placed while shifting the 4 box defenders', () => {
    const base = defaultDefensePositions(lineup, 'box-1');
    const spyId = Object.entries(computeZoneDefense(lineup, base, 'box-1').playerRoles).find(
      ([, r]) => r.isSpy,
    )![0];

    // Move the spy to a custom spot (shadowing a shooter on the right wing).
    const customBase = { ...base, [spyId]: { x: 80, y: 58 } };
    const cornerState = computeZoneDefense(lineup, customBase, 'box-1', presetPoint('l-corner'));

    expect(cornerState.playerRoles[spyId]!.isSpy).toBe(true);
    expect(cornerState.playerRoles[spyId]!.shifted).toBe(false);
    expect(cornerState.shiftedPositions[spyId]).toEqual({ x: 80, y: 58 });

    // Meanwhile the 4 box defenders shift toward the left corner.
    const boxIds = Object.entries(cornerState.playerRoles)
      .filter(([, r]) => !r.isSpy)
      .map(([id]) => id);
    expect(boxIds).toHaveLength(4);
    for (const id of boxIds) {
      expect(cornerState.playerRoles[id]!.shifted).toBe(true);
      expect(cornerState.shiftedPositions[id]!.x).toBeLessThan(customBase[id]!.x);
    }
  });

  it('reassigns zone roles cleanly when two players are swapped on the court', () => {
    const base = defaultDefensePositions(lineup, '2-3');
    const before = assignPlayersToZoneSlots(lineup, base, '2-3');
    const g1SlotBefore = before.get('g1')!.id;
    const f1SlotBefore = before.get('f1')!.id;
    expect(g1SlotBefore).not.toBe(f1SlotBefore);

    const swapped = {
      ...base,
      g1: { ...base.f1! },
      f1: { ...base.g1! },
    };
    const after = assignPlayersToZoneSlots(lineup, swapped, '2-3');
    expect(after.get('g1')!.id).toBe(f1SlotBefore);
    expect(after.get('f1')!.id).toBe(g1SlotBefore);
  });

  it('clamps ball coordinates and generates valid smooth closed SVG paths', () => {
    expect(clampBallPoint({ x: -10, y: 120 })).toEqual({
      x: BALL_BOUNDS.minX,
      y: BALL_BOUNDS.maxY,
    });
    expect(clampBallPoint({ x: 110, y: 0 })).toEqual({
      x: BALL_BOUNDS.maxX,
      y: BALL_BOUNDS.minY,
    });

    expect(smoothClosedPath([], (y) => y)).toBe('');
    expect(smoothClosedPath([{ x: 10, y: 10 }, { x: 20, y: 20 }], (y) => y)).toBe('');

    const specs = zoneSpecsForFormation('3-2');
    for (const spec of specs) {
      const path = smoothClosedPath(spec.vertices, (y) => y * 1.3);
      expect(path.startsWith('M ')).toBe(true);
      expect(path.includes(' Q ')).toBe(true);
      expect(path.endsWith(' Z')).toBe(true);
    }
  });
});
