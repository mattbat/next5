import type { CourtPoint, DefenseFormation } from '../data/types';
import type { Lineup, PlayerId } from '../engine';
import { clamp, clampPoint, defaultDefensePositions, roundCoord } from './playCards';

/**
 * Pure geometry and ball-driven shifting logic for Zone Defense play-card
 * overlays (2-3 Zone, 3-2 Zone, and Box & 1).
 *
 * All coordinates live in the same 0..100 × 0..100 half-court space as
 * `playCards.ts` (basket at top: y = 20.5, baseline y = 13.5, half-court y = 97.5).
 */

export type BallPresetId = 'l-corner' | 'l-wing' | 'top' | 'r-wing' | 'r-corner';

/** Includes interior court anchors used when dragging the ball into the middle or paint. */
export type BallAnchorId = BallPresetId | 'high-post' | 'paint';

export interface BallPreset {
  id: BallPresetId;
  label: string;
  point: CourtPoint;
}

/** Spatially ordered left-to-right around the half-court perimeter. */
export const BALL_PRESETS: readonly BallPreset[] = [
  { id: 'l-corner', label: 'L Corner', point: { x: 6, y: 18 } },
  { id: 'l-wing', label: 'L Wing', point: { x: 8, y: 50 } },
  { id: 'top', label: 'Top', point: { x: 50, y: 78 } },
  { id: 'r-wing', label: 'R Wing', point: { x: 92, y: 50 } },
  { id: 'r-corner', label: 'R Corner', point: { x: 94, y: 18 } },
];

/** Interior anchors for smooth collapse when the ball enters the middle or penetrates near the rim. */
export const INTERIOR_BALL_ANCHORS: readonly { id: 'high-post' | 'paint'; point: CourtPoint }[] = [
  { id: 'high-post', point: { x: 50, y: 48 } },
  { id: 'paint', point: { x: 50, y: 33 } },
];

const ALL_BALL_ANCHORS: readonly { id: BallAnchorId; point: CourtPoint }[] = [
  ...BALL_PRESETS,
  ...INTERIOR_BALL_ANCHORS,
];

export const DEFAULT_BALL_POINT: CourtPoint = BALL_PRESETS.find((p) => p.id === 'top')!.point;

/** Bounds for dragging the basketball on the half-court. */
export const BALL_BOUNDS = {
  minX: 5,
  maxX: 95,
  minY: 17,
  maxY: 90,
} as const;

export function clampBallPoint(point: CourtPoint): CourtPoint {
  return {
    x: roundCoord(clamp(point.x, BALL_BOUNDS.minX, BALL_BOUNDS.maxX)),
    y: roundCoord(clamp(point.y, BALL_BOUNDS.minY, BALL_BOUNDS.maxY)),
  };
}

/** Fraction of a defender's shift applied to their shaded zone area. */
export const ZONE_SHIFT_RATIO = 0.52;

export interface ZoneShift {
  dx: number;
  dy: number;
}

export interface ZoneSlotSpec {
  id: string;
  label: string;
  /** Default anchor position for this role (matches `defaultDefensePositions`). */
  anchor: CourtPoint;
  /** CSS color token index (0..4) for zone fill/stroke and player token ring. */
  colorIndex: 0 | 1 | 2 | 3 | 4;
  /** True for the roving "1" defender in Box & 1: no shaded zone and never shifts with the ball. */
  isSpy?: boolean;
  /** Control polygon vertices for the organic rounded zone shape (empty for spy). */
  vertices: readonly CourtPoint[];
  /** Player movement deltas at each ball anchor (top is always 0, 0). */
  shifts: Record<BallAnchorId, ZoneShift>;
}

function mirrorPoint(p: CourtPoint): CourtPoint {
  return { x: roundCoord(100 - p.x), y: p.y };
}

function mirrorVertices(vertices: readonly CourtPoint[]): CourtPoint[] {
  // Reverse winding order so mirrored polygons stay clockwise.
  return [...vertices].reverse().map(mirrorPoint);
}

function mirrorShifts(shifts: Record<BallAnchorId, ZoneShift>): Record<BallAnchorId, ZoneShift> {
  const flip = (s: ZoneShift): ZoneShift => ({ dx: -s.dx, dy: s.dy });
  return {
    'l-corner': flip(shifts['r-corner']),
    'l-wing': flip(shifts['r-wing']),
    top: { dx: 0, dy: 0 },
    'r-wing': flip(shifts['l-wing']),
    'r-corner': flip(shifts['l-corner']),
    'high-post': flip(shifts['high-post']),
    paint: flip(shifts.paint),
  };
}

const ZERO_SHIFT: ZoneShift = { dx: 0, dy: 0 };

// 2-3 Zone specification
const Z23_TOP_LEFT_VERTS: readonly CourtPoint[] = [
  { x: 54, y: 42 },
  { x: 54, y: 71 },
  { x: 26, y: 70 },
  { x: 8, y: 56 },
  { x: 13, y: 39 },
  { x: 35, y: 38 },
];

const Z23_LOW_LEFT_VERTS: readonly CourtPoint[] = [
  { x: 3, y: 14 },
  { x: 41, y: 15 },
  { x: 41, y: 36 },
  { x: 28, y: 44 },
  { x: 7, y: 43 },
  { x: 3, y: 27 },
];

const Z23_TOP_LEFT_SHIFTS: Record<BallAnchorId, ZoneShift> = {
  'l-corner': { dx: -10, dy: -9 },
  'l-wing': { dx: -14, dy: -6 },
  top: ZERO_SHIFT,
  'r-wing': { dx: 15, dy: -4 },
  'r-corner': { dx: 16, dy: -9 },
  'high-post': { dx: 5, dy: -3 },
  paint: { dx: 4, dy: -8 },
};

const Z23_LOW_LEFT_SHIFTS: Record<BallAnchorId, ZoneShift> = {
  'l-corner': { dx: -10, dy: -5 },
  'l-wing': { dx: -6, dy: 1 },
  top: ZERO_SHIFT,
  'r-wing': { dx: 14, dy: -1 },
  'r-corner': { dx: 17, dy: -3 },
  'high-post': { dx: 4, dy: 1 },
  paint: { dx: 6, dy: -2 },
};

const ZONES_2_3: readonly ZoneSlotSpec[] = [
  {
    id: 'top-left',
    label: 'Top left',
    anchor: { x: 35, y: 54 },
    colorIndex: 0,
    vertices: Z23_TOP_LEFT_VERTS,
    shifts: Z23_TOP_LEFT_SHIFTS,
  },
  {
    id: 'top-right',
    label: 'Top right',
    anchor: { x: 65, y: 54 },
    colorIndex: 1,
    vertices: mirrorVertices(Z23_TOP_LEFT_VERTS),
    shifts: mirrorShifts(Z23_TOP_LEFT_SHIFTS),
  },
  {
    id: 'center',
    label: 'Middle',
    anchor: { x: 50, y: 29 },
    colorIndex: 2,
    vertices: [
      { x: 34, y: 15 },
      { x: 66, y: 15 },
      { x: 67, y: 37 },
      { x: 62, y: 46 },
      { x: 50, y: 48 },
      { x: 38, y: 46 },
      { x: 33, y: 37 },
    ],
    shifts: {
      'l-corner': { dx: -14, dy: -5 },
      'l-wing': { dx: -9, dy: -1 },
      top: ZERO_SHIFT,
      'r-wing': { dx: 9, dy: -1 },
      'r-corner': { dx: 14, dy: -5 },
      'high-post': { dx: 0, dy: 5 },
      paint: { dx: 0, dy: -7 },
    },
  },
  {
    id: 'low-left',
    label: 'Low left',
    anchor: { x: 28, y: 30 },
    colorIndex: 3,
    vertices: Z23_LOW_LEFT_VERTS,
    shifts: Z23_LOW_LEFT_SHIFTS,
  },
  {
    id: 'low-right',
    label: 'Low right',
    anchor: { x: 72, y: 30 },
    colorIndex: 4,
    vertices: mirrorVertices(Z23_LOW_LEFT_VERTS),
    shifts: mirrorShifts(Z23_LOW_LEFT_SHIFTS),
  },
];

// 3-2 Zone specification
const Z32_WING_LEFT_VERTS: readonly CourtPoint[] = [
  { x: 3, y: 25 },
  { x: 22, y: 27 },
  { x: 36, y: 42 },
  { x: 35, y: 62 },
  { x: 16, y: 65 },
  { x: 3, y: 48 },
];

const Z32_LOW_LEFT_VERTS: readonly CourtPoint[] = [
  { x: 10, y: 14 },
  { x: 54, y: 15 },
  { x: 54, y: 41 },
  { x: 36, y: 45 },
  { x: 18, y: 35 },
  { x: 8, y: 23 },
];

const Z32_WING_LEFT_SHIFTS: Record<BallAnchorId, ZoneShift> = {
  'l-corner': { dx: 0, dy: -7 },
  'l-wing': { dx: -3, dy: 0 },
  top: ZERO_SHIFT,
  'r-wing': { dx: 16, dy: -2 },
  'r-corner': { dx: 18, dy: -12 },
  'high-post': { dx: 7, dy: -2 },
  paint: { dx: 9, dy: -6 },
};

const Z32_LOW_LEFT_SHIFTS: Record<BallAnchorId, ZoneShift> = {
  'l-corner': { dx: -16, dy: -2 },
  'l-wing': { dx: -6, dy: 0 },
  top: ZERO_SHIFT,
  'r-wing': { dx: 13, dy: 0 },
  'r-corner': { dx: 20, dy: -2 },
  'high-post': { dx: 3, dy: 1 },
  paint: { dx: 4, dy: -2 },
};

const ZONES_3_2: readonly ZoneSlotSpec[] = [
  {
    id: 'top-mid',
    label: 'Top',
    anchor: { x: 50, y: 59 },
    colorIndex: 0,
    vertices: [
      { x: 34, y: 44 },
      { x: 66, y: 44 },
      { x: 72, y: 59 },
      { x: 64, y: 73 },
      { x: 36, y: 73 },
      { x: 28, y: 59 },
    ],
    shifts: {
      'l-corner': { dx: -8, dy: -12 },
      'l-wing': { dx: -12, dy: -6 },
      top: ZERO_SHIFT,
      'r-wing': { dx: 12, dy: -6 },
      'r-corner': { dx: 8, dy: -12 },
      'high-post': { dx: 0, dy: -21 },
      paint: { dx: 0, dy: -20 },
    },
  },
  {
    id: 'wing-left',
    label: 'Left wing',
    anchor: { x: 22, y: 48 },
    colorIndex: 1,
    vertices: Z32_WING_LEFT_VERTS,
    shifts: Z32_WING_LEFT_SHIFTS,
  },
  {
    id: 'wing-right',
    label: 'Right wing',
    anchor: { x: 78, y: 48 },
    colorIndex: 2,
    vertices: mirrorVertices(Z32_WING_LEFT_VERTS),
    shifts: mirrorShifts(Z32_WING_LEFT_SHIFTS),
  },
  {
    id: 'low-left',
    label: 'Low left',
    anchor: { x: 35, y: 26 },
    colorIndex: 3,
    vertices: Z32_LOW_LEFT_VERTS,
    shifts: Z32_LOW_LEFT_SHIFTS,
  },
  {
    id: 'low-right',
    label: 'Low right',
    anchor: { x: 65, y: 26 },
    colorIndex: 4,
    vertices: mirrorVertices(Z32_LOW_LEFT_VERTS),
    shifts: mirrorShifts(Z32_LOW_LEFT_SHIFTS),
  },
];

// Box & 1 specification: 4 box defenders + 1 roaming man-to-man spy
const BOX1_ELBOW_LEFT_VERTS: readonly CourtPoint[] = [
  { x: 54, y: 34 },
  { x: 54, y: 65 },
  { x: 24, y: 64 },
  { x: 8, y: 50 },
  { x: 12, y: 35 },
  { x: 35, y: 34 },
];

const BOX1_LOW_LEFT_VERTS: readonly CourtPoint[] = [
  { x: 4, y: 14 },
  { x: 54, y: 15 },
  { x: 54, y: 39 },
  { x: 34, y: 40 },
  { x: 10, y: 38 },
  { x: 4, y: 26 },
];

const BOX1_ELBOW_LEFT_SHIFTS: Record<BallAnchorId, ZoneShift> = {
  'l-corner': { dx: -11, dy: -5 },
  'l-wing': { dx: -15, dy: 2 },
  top: ZERO_SHIFT,
  'r-wing': { dx: 14, dy: 0 },
  'r-corner': { dx: 15, dy: -3 },
  'high-post': { dx: 4, dy: -4 },
  paint: { dx: 4, dy: -7 },
};

const BOX1_LOW_LEFT_SHIFTS: Record<BallAnchorId, ZoneShift> = {
  'l-corner': { dx: -17, dy: 0 },
  'l-wing': { dx: -9, dy: 1 },
  top: ZERO_SHIFT,
  'r-wing': { dx: 14, dy: 1 },
  'r-corner': { dx: 19, dy: 0 },
  'high-post': { dx: 3, dy: 1 },
  paint: { dx: 4, dy: -1 },
};

const ZONES_BOX_1: readonly ZoneSlotSpec[] = [
  {
    id: 'spy',
    label: 'Spy (man-to-man)',
    anchor: { x: 50, y: 62 },
    colorIndex: 2,
    isSpy: true,
    vertices: [],
    shifts: {
      'l-corner': ZERO_SHIFT,
      'l-wing': ZERO_SHIFT,
      top: ZERO_SHIFT,
      'r-wing': ZERO_SHIFT,
      'r-corner': ZERO_SHIFT,
      'high-post': ZERO_SHIFT,
      paint: ZERO_SHIFT,
    },
  },
  {
    id: 'elbow-left',
    label: 'Left elbow',
    anchor: { x: 36, y: 46 },
    colorIndex: 0,
    vertices: BOX1_ELBOW_LEFT_VERTS,
    shifts: BOX1_ELBOW_LEFT_SHIFTS,
  },
  {
    id: 'elbow-right',
    label: 'Right elbow',
    anchor: { x: 64, y: 46 },
    colorIndex: 1,
    vertices: mirrorVertices(BOX1_ELBOW_LEFT_VERTS),
    shifts: mirrorShifts(BOX1_ELBOW_LEFT_SHIFTS),
  },
  {
    id: 'low-left',
    label: 'Low left',
    anchor: { x: 36, y: 24 },
    colorIndex: 3,
    vertices: BOX1_LOW_LEFT_VERTS,
    shifts: BOX1_LOW_LEFT_SHIFTS,
  },
  {
    id: 'low-right',
    label: 'Low right',
    anchor: { x: 64, y: 24 },
    colorIndex: 4,
    vertices: mirrorVertices(BOX1_LOW_LEFT_VERTS),
    shifts: mirrorShifts(BOX1_LOW_LEFT_SHIFTS),
  },
];

export function zoneSpecsForFormation(formation: DefenseFormation): readonly ZoneSlotSpec[] {
  if (formation === '3-2') return ZONES_3_2;
  if (formation === 'box-1') return ZONES_BOX_1;
  return ZONES_2_3;
}

/**
 * Returns the matching preset id if `ball` is close to one of the 5 named
 * perimeter presets (within 2.5 court units), otherwise `null`.
 */
export function activeBallPreset(ball: CourtPoint): BallPresetId | null {
  for (const preset of BALL_PRESETS) {
    if (Math.hypot(ball.x - preset.point.x, ball.y - preset.point.y) <= 2.5) {
      return preset.id;
    }
  }
  return null;
}

/**
 * Computes smooth inverse-distance interpolation weights across the perimeter
 * presets and interior middle/paint anchors for any arbitrary ball coordinate.
 * Guarantees exact anchor shifts when `ball` matches an anchor point and smooth
 * left/right symmetry along x = 50.
 */
export function interpolateSlotShift(slot: ZoneSlotSpec, ball: CourtPoint): ZoneShift {
  if (slot.isSpy) return ZERO_SHIFT;

  let weightSum = 0;
  let dx = 0;
  let dy = 0;

  for (const anchor of ALL_BALL_ANCHORS) {
    const dist = Math.hypot(ball.x - anchor.point.x, ball.y - anchor.point.y);
    if (dist < 0.05) {
      return slot.shifts[anchor.id];
    }
    const w = 1 / Math.pow(dist, 2.6);
    weightSum += w;
    dx += w * slot.shifts[anchor.id].dx;
    dy += w * slot.shifts[anchor.id].dy;
  }

  return {
    dx: roundCoord(dx / weightSum),
    dy: roundCoord(dy / weightSum),
  };
}

/**
 * Assigns each player in the lineup to a unique zone slot by minimizing total
 * squared distance from their current base positions to the formation's zone
 * anchors. Exhaustive search over at most 5! = 120 permutations is instant and
 * ensures dragging two players to swap spots swaps their zone roles cleanly.
 */
export function assignPlayersToZoneSlots(
  lineup: Lineup,
  basePositions: Record<PlayerId, CourtPoint>,
  formation: DefenseFormation,
): Map<PlayerId, ZoneSlotSpec> {
  const specs = zoneSpecsForFormation(formation);
  const fallback = defaultDefensePositions(lineup, formation);
  const n = Math.min(lineup.length, specs.length);
  const players = lineup.slice(0, n);

  let bestCost = Number.POSITIVE_INFINITY;
  let bestOrder: number[] = [];
  const used = new Array<boolean>(n).fill(false);
  const current = new Array<number>(n).fill(0);

  const search = (slotIdx: number, cost: number) => {
    if (cost >= bestCost) return;
    if (slotIdx === n) {
      bestCost = cost;
      bestOrder = [...current];
      return;
    }
    const spec = specs[slotIdx]!;
    const anchor = spec.anchor;
    // The Box & 1 spy can roam anywhere on the court without stealing a box slot;
    // keep only a tiny tie-breaker toward the top-of-key default anchor.
    const weight = spec.isSpy ? 0.001 : 1;
    for (let p = 0; p < n; p++) {
      if (used[p]) continue;
      const id = players[p]!.playerId;
      const pt = basePositions[id] ?? fallback[id] ?? anchor;
      const d2 = (pt.x - anchor.x) ** 2 + (pt.y - anchor.y) ** 2;
      used[p] = true;
      current[slotIdx] = p;
      search(slotIdx + 1, cost + d2 * weight);
      used[p] = false;
    }
  };
  search(0, 0);

  const out = new Map<PlayerId, ZoneSlotSpec>();
  for (let s = 0; s < n; s++) {
    const player = players[bestOrder[s]!]!;
    out.set(player.playerId, specs[s]!);
  }
  return out;
}

/**
 * Converts a closed ring of control vertices into a smooth, organic closed SVG
 * path using quadratic Bézier curves between edge midpoints.
 */
export function smoothClosedPath(vertices: readonly CourtPoint[], scaleY: (y: number) => number): string {
  const n = vertices.length;
  if (n < 3) return '';
  const mid = (a: CourtPoint, b: CourtPoint) => ({
    x: roundCoord((a.x + b.x) / 2),
    y: roundCoord((scaleY(a.y) + scaleY(b.y)) / 2),
  });
  const start = mid(vertices[n - 1]!, vertices[0]!);
  const parts: string[] = [`M ${start.x} ${start.y}`];
  for (let i = 0; i < n; i++) {
    const cur = vertices[i]!;
    const next = vertices[(i + 1) % n]!;
    const m = mid(cur, next);
    parts.push(`Q ${roundCoord(cur.x)} ${roundCoord(scaleY(cur.y))} ${m.x} ${m.y}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

export interface RenderedZoneArea {
  slotId: string;
  label: string;
  playerId: PlayerId | null;
  colorIndex: 0 | 1 | 2 | 3 | 4;
  vertices: readonly CourtPoint[];
  /** Subtle zone translation in 0..100 court coordinates (applied via CSS transform). */
  zoneShift: ZoneShift;
}

export interface ZoneDefenseState {
  formation: DefenseFormation;
  ball: CourtPoint;
  preset: BallPresetId | null;
  /** Shifted defender coordinates for display (ephemeral; does not mutate saved positions). */
  shiftedPositions: Record<PlayerId, CourtPoint>;
  /** Per-player visual metadata (zone color or spy role, and whether they shifted). */
  playerRoles: Record<
    PlayerId,
    {
      slotId: string;
      label: string;
      colorIndex: 0 | 1 | 2 | 3 | 4;
      isSpy: boolean;
      shifted: boolean;
    }
  >;
  /** Shaded zones to draw on the court (5 for 2-3 and 3-2; 4 box zones for Box & 1). */
  areas: RenderedZoneArea[];
}

/**
 * Computes the complete zone defense overlay state for a lineup, formation,
 * saved base positions, and current ball location.
 */
export function computeZoneDefense(
  lineup: Lineup,
  basePositions: Record<PlayerId, CourtPoint>,
  formation: DefenseFormation,
  ball: CourtPoint = DEFAULT_BALL_POINT,
): ZoneDefenseState {
  const clampedBall = clampBallPoint(ball);
  const assignment = assignPlayersToZoneSlots(lineup, basePositions, formation);
  const playerBySlot = new Map<string, PlayerId>();
  for (const [playerId, spec] of assignment.entries()) {
    playerBySlot.set(spec.id, playerId);
  }

  const shiftedPositions: Record<PlayerId, CourtPoint> = { ...basePositions };
  const playerRoles: ZoneDefenseState['playerRoles'] = {};

  for (const slot of lineup) {
    const spec = assignment.get(slot.playerId);
    const base = basePositions[slot.playerId];
    if (!spec || !base) continue;
    const shift = interpolateSlotShift(spec, clampedBall);
    const shifted = Math.abs(shift.dx) > 0.1 || Math.abs(shift.dy) > 0.1;
    shiftedPositions[slot.playerId] = shifted
      ? clampPoint({ x: base.x + shift.dx, y: base.y + shift.dy }, false)
      : base;
    playerRoles[slot.playerId] = {
      slotId: spec.id,
      label: spec.label,
      colorIndex: spec.colorIndex,
      isSpy: Boolean(spec.isSpy),
      shifted,
    };
  }

  const specs = zoneSpecsForFormation(formation);
  const areas: RenderedZoneArea[] = specs
    .filter((spec) => !spec.isSpy && spec.vertices.length >= 3)
    .map((spec) => {
      const playerShift = interpolateSlotShift(spec, clampedBall);
      return {
        slotId: spec.id,
        label: spec.label,
        playerId: playerBySlot.get(spec.id) ?? null,
        colorIndex: spec.colorIndex,
        vertices: spec.vertices,
        zoneShift: {
          dx: roundCoord(playerShift.dx * ZONE_SHIFT_RATIO),
          dy: roundCoord(playerShift.dy * ZONE_SHIFT_RATIO),
        },
      };
    });

  return {
    formation,
    ball: clampedBall,
    preset: activeBallPreset(clampedBall),
    shiftedPositions,
    playerRoles,
    areas,
  };
}
