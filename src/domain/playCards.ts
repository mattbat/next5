import type {
  CourtPoint,
  DefenseFormation,
  LineupPlayCards,
  OffenseFormation,
  PlayCardKind,
  StackSide,
} from '../data/types';
import type { Lineup, PlayerId } from '../engine';

/**
 * Pure geometry and default positioning for game play cards (Offense, Defense,
 * Inbounding Stack). Coordinates live in a 0..100 × 0..100 half-court space
 * with the basket at the top:
 * - y = 0..10: baseline out-of-bounds strip (inbounder stands at y = 5.5)
 * - y = 10: baseline
 * - y = 96: half-court line
 * - x = 4..96: sidelines; lane runs x = 37..63, y = 10..46
 */

export const CARD_ORDER: readonly PlayCardKind[] = ['offense', 'defense', 'stack'];

export const COURT = {
  baselineY: 13.5,
  halfCourtY: 97.5,
  leftSidelineX: 1.5,
  rightSidelineX: 98.5,
  hoopX: 50,
  hoopY: 20.5,
  backboardY: 17,
  laneLeftX: 37,
  laneRightX: 63,
  freeThrowY: 46,
  /** Three lane hash marks going away from the baseline toward the free-throw line. */
  laneHashesY: [24, 30, 36] as const,
  /** Inbounder rests behind the baseline out-of-bounds with headroom so the icon never clips. */
  inbounderY: 7.5,
} as const;

export const THIRD_HASH_Y = COURT.laneHashesY[2];

/** Bounds when dragging a player token on Offense/Defense vs Stack (which allows out-of-bounds). */
export const COURT_BOUNDS = {
  minX: 8,
  maxX: 92,
  minYInbounds: 18,
  minYStack: 6.5,
  maxY: 92,
} as const;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function roundCoord(value: number): number {
  return Math.round(value * 10) / 10;
}

export function clampPoint(point: CourtPoint, allowBaseline: boolean): CourtPoint {
  return {
    x: roundCoord(clamp(point.x, COURT_BOUNDS.minX, COURT_BOUNDS.maxX)),
    y: roundCoord(clamp(point.y, allowBaseline ? COURT_BOUNDS.minYStack : COURT_BOUNDS.minYInbounds, COURT_BOUNDS.maxY)),
  };
}

/**
 * Canonical key for a unique set of on-court players, independent of display order.
 * Two segments with the same five players share the same play cards.
 */
export function lineupKey(lineup: Lineup): string {
  return [...lineup]
    .map((s) => s.playerId)
    .sort()
    .join('|');
}

type RoleBucket = 'G' | 'F' | 'C' | 'other';

function bucketOf(positionId: string | null): RoleBucket {
  if (positionId === 'G' || positionId === 'F' || positionId === 'C') return positionId;
  return 'other';
}

interface WeightedSlot {
  point: CourtPoint;
  weights: Record<RoleBucket, number>;
}

/**
 * Assigns each player in a lineup (normally 5) to a distinct court slot by
 * maximizing total position-fit weight. Exhaustive search over at most 5! = 120
 * permutations is instant and deterministic.
 */
function assignWeightedSlots(lineup: Lineup, slots: readonly WeightedSlot[]): Record<PlayerId, CourtPoint> {
  const n = Math.min(lineup.length, slots.length);
  const players = lineup.slice(0, n);
  let bestScore = -1;
  let bestOrder: number[] = [];
  const used = new Array<boolean>(n).fill(false);
  const current = new Array<number>(n).fill(0);

  const search = (slotIndex: number, score: number) => {
    if (slotIndex === n) {
      if (score > bestScore) {
        bestScore = score;
        bestOrder = [...current];
      }
      return;
    }
    const slot = slots[slotIndex]!;
    for (let p = 0; p < n; p++) {
      if (used[p]) continue;
      used[p] = true;
      current[slotIndex] = p;
      const bucket = bucketOf(players[p]!.positionId);
      search(slotIndex + 1, score + slot.weights[bucket]);
      used[p] = false;
    }
  };
  search(0, 0);

  const result: Record<PlayerId, CourtPoint> = {};
  for (let s = 0; s < n; s++) {
    const player = players[bestOrder[s]!]!;
    result[player.playerId] = { ...slots[s]!.point };
  }
  // Defensive fallback if a lineup ever had more than 5 entries.
  for (let i = n; i < lineup.length; i++) {
    result[lineup[i]!.playerId] = { x: roundCoord(20 + ((i * 15) % 60)), y: 80 };
  }
  return result;
}

// Offense formations

const OFFENSE_1_2_2: readonly WeightedSlot[] = [
  // 1 guard at top of the key
  { point: { x: 50, y: 66 }, weights: { G: 30, F: 14, C: 1, other: 10 } },
  // 2 forwards on wings
  { point: { x: 15, y: 43 }, weights: { G: 18, F: 30, C: 5, other: 10 } },
  { point: { x: 85, y: 43 }, weights: { G: 18, F: 30, C: 5, other: 10 } },
  // 2 centers on low blocks
  { point: { x: 33, y: 24 }, weights: { G: 1, F: 18, C: 30, other: 10 } },
  { point: { x: 67, y: 24 }, weights: { G: 1, F: 18, C: 30, other: 10 } },
];

const OFFENSE_2_2_1: readonly WeightedSlot[] = [
  // 2 guards up top
  { point: { x: 34, y: 67 }, weights: { G: 30, F: 16, C: 1, other: 10 } },
  { point: { x: 66, y: 67 }, weights: { G: 30, F: 16, C: 1, other: 10 } },
  // 2 forwards on wings
  { point: { x: 15, y: 43 }, weights: { G: 18, F: 30, C: 5, other: 10 } },
  { point: { x: 85, y: 43 }, weights: { G: 18, F: 30, C: 5, other: 10 } },
  // 1 center on low block
  { point: { x: 67, y: 24 }, weights: { G: 1, F: 18, C: 30, other: 10 } },
];

/**
 * Picks 1-2-2 (1 guard, 2 forwards, 2 centers) when the lineup has 2+ centers;
 * otherwise 2-2-1 (2 guards, 2 forwards, 1 center).
 */
export function defaultOffenseFormation(lineup: Lineup): OffenseFormation {
  const centers = lineup.filter((s) => s.positionId === 'C').length;
  return centers >= 2 ? '1-2-2' : '2-2-1';
}

export function defaultOffensePositions(lineup: Lineup, formation: OffenseFormation): Record<PlayerId, CourtPoint> {
  return assignWeightedSlots(lineup, formation === '1-2-2' ? OFFENSE_1_2_2 : OFFENSE_2_2_1);
}

// Defense formations

const DEFENSE_2_3: readonly WeightedSlot[] = [
  // 2 guards up top
  { point: { x: 35, y: 54 }, weights: { G: 30, F: 18, C: 1, other: 10 } },
  { point: { x: 65, y: 54 }, weights: { G: 30, F: 18, C: 1, other: 10 } },
  // 1 center middle low
  { point: { x: 50, y: 29 }, weights: { G: 1, F: 15, C: 30, other: 10 } },
  // 2 forwards low outside, tight to the lane and low block
  { point: { x: 28, y: 30 }, weights: { G: 5, F: 30, C: 20, other: 10 } },
  { point: { x: 72, y: 30 }, weights: { G: 5, F: 30, C: 20, other: 10 } },
];

const DEFENSE_3_2: readonly WeightedSlot[] = [
  // 3 up top: guards and forwards
  { point: { x: 50, y: 59 }, weights: { G: 30, F: 15, C: 1, other: 10 } },
  { point: { x: 22, y: 48 }, weights: { G: 26, F: 28, C: 1, other: 10 } },
  { point: { x: 78, y: 48 }, weights: { G: 26, F: 28, C: 1, other: 10 } },
  // 2 down low: centers
  { point: { x: 35, y: 26 }, weights: { G: 1, F: 18, C: 30, other: 10 } },
  { point: { x: 65, y: 26 }, weights: { G: 1, F: 18, C: 30, other: 10 } },
];

const DEFENSE_BOX_1: readonly WeightedSlot[] = [
  // Guard at top of the key (the "1")
  { point: { x: 50, y: 62 }, weights: { G: 30, F: 10, C: 1, other: 10 } },
  // Forwards at elbows
  { point: { x: 36, y: 46 }, weights: { G: 20, F: 30, C: 5, other: 10 } },
  { point: { x: 64, y: 46 }, weights: { G: 20, F: 30, C: 5, other: 10 } },
  // Centers on low blocks
  { point: { x: 36, y: 24 }, weights: { G: 1, F: 20, C: 30, other: 10 } },
  { point: { x: 64, y: 24 }, weights: { G: 1, F: 20, C: 30, other: 10 } },
];

export const DEFAULT_DEFENSE_FORMATION: DefenseFormation = '2-3';

export function defaultDefensePositions(
  lineup: Lineup,
  formation: DefenseFormation = DEFAULT_DEFENSE_FORMATION,
): Record<PlayerId, CourtPoint> {
  const slots =
    formation === '3-2' ? DEFENSE_3_2 : formation === 'box-1' ? DEFENSE_BOX_1 : DEFENSE_2_3;
  return assignWeightedSlots(lineup, slots);
}

// Inbounding stack

export const DEFAULT_STACK_SIDE: StackSide = 'right';

/** Vertical coordinates of the 4 players in the stack, starting at the 3rd hash mark with generous spacing so names never overlap. */
export const STACK_LINE_Y = [THIRD_HASH_Y, THIRD_HASH_Y + 14.5, THIRD_HASH_Y + 29, THIRD_HASH_Y + 43.5] as const;

export function stackLaneX(side: StackSide): number {
  return side === 'right' ? COURT.laneRightX : COURT.laneLeftX;
}

/**
 * Defaults to a Center inbounding from the baseline, and the other four players
 * in a single-file line along the chosen side of the lane starting at the 3rd
 * hash mark up from the baseline.
 */
export function defaultStackPositions(
  lineup: Lineup,
  side: StackSide = DEFAULT_STACK_SIDE,
): Record<PlayerId, CourtPoint> {
  const laneX = stackLaneX(side);
  const inbounder =
    lineup.find((s) => s.positionId === 'C') ??
    lineup.find((s) => s.positionId === 'F') ??
    lineup[lineup.length - 1];
  const result: Record<PlayerId, CourtPoint> = {};
  if (!inbounder) return result;
  result[inbounder.playerId] = { x: laneX, y: COURT.inbounderY };
  const line = lineup.filter((s) => s.playerId !== inbounder.playerId);
  line.forEach((slot, i) => {
    const y = STACK_LINE_Y[i] ?? Math.min(COURT_BOUNDS.maxY, THIRD_HASH_Y + i * 11);
    result[slot.playerId] = { x: laneX, y };
  });
  return result;
}

/** Mirrors all player x-coordinates horizontally across the basket (x = 50). */
export function mirrorPositions(positions: Record<PlayerId, CourtPoint>): Record<PlayerId, CourtPoint> {
  const mirrored: Record<PlayerId, CourtPoint> = {};
  for (const [id, pt] of Object.entries(positions)) {
    mirrored[id] = { x: roundCoord(100 - pt.x), y: pt.y };
  }
  return mirrored;
}

export interface ResolvedPlayCards {
  offense: {
    formation: OffenseFormation;
    positions: Record<PlayerId, CourtPoint>;
  };
  defense: {
    formation: DefenseFormation;
    positions: Record<PlayerId, CourtPoint>;
  };
  stack: {
    side: StackSide;
    positions: Record<PlayerId, CourtPoint>;
  };
}

function mergePositions(
  lineup: Lineup,
  defaults: Record<PlayerId, CourtPoint>,
  saved: Partial<{ [playerId: PlayerId]: CourtPoint }> | undefined,
  allowBaseline: boolean,
): Record<PlayerId, CourtPoint> {
  const out: Record<PlayerId, CourtPoint> = {};
  for (const slot of lineup) {
    const custom = saved?.[slot.playerId];
    out[slot.playerId] = custom ? clampPoint(custom, allowBaseline) : defaults[slot.playerId]!;
  }
  return out;
}

/** Resolves all three play cards for a lineup by combining saved customizations with defaults. */
export function resolvePlayCards(lineup: Lineup, saved?: LineupPlayCards): ResolvedPlayCards {
  const offenseFormation = saved?.offense?.formation ?? defaultOffenseFormation(lineup);
  const defenseFormation = saved?.defense?.formation ?? DEFAULT_DEFENSE_FORMATION;
  const stackSide = saved?.stack?.side ?? DEFAULT_STACK_SIDE;

  const offenseDefaults = defaultOffensePositions(lineup, offenseFormation);
  const defenseDefaults = defaultDefensePositions(lineup, defenseFormation);
  const stackDefaults = defaultStackPositions(lineup, stackSide);

  return {
    offense: {
      formation: offenseFormation,
      positions: mergePositions(lineup, offenseDefaults, saved?.offense?.positions, false),
    },
    defense: {
      formation: defenseFormation,
      positions: mergePositions(lineup, defenseDefaults, saved?.defense?.positions, false),
    },
    stack: {
      side: stackSide,
      positions: mergePositions(lineup, stackDefaults, saved?.stack?.positions, true),
    },
  };
}

// Stack movement annotations & animation

export interface StackMove {
  playerId: PlayerId;
  /** 1 = closest to inbounder, 2 = second, 3 = third, 4 = fourth (furthest from inbounder). */
  step: 1 | 2 | 3 | 4;
  from: CourtPoint;
  to: CourtPoint;
  /** Optional quadratic Bézier control point so #3's forward cut curves cleanly around the stack. */
  control?: CourtPoint;
  label: string;
}

export interface StackPlan {
  inbounderId: PlayerId | null;
  moves: StackMove[];
}

/**
 * Derives the inbounder and ordered 1st–4th stack cuts dynamically from the
 * players' current coordinates (ordered by distance from the baseline):
 * - Closest to baseline: Inbounder
 * - 1st player: parallel to baseline AWAY from the basket
 * - 2nd player: parallel to baseline TOWARD the basket
 * - 3rd player: forward TOWARD the inbounder
 * - 4th player: pops back AWAY from the inbounder
 */
export function computeStackPlan(
  lineup: Lineup,
  positions: Record<PlayerId, CourtPoint>,
  side: StackSide,
): StackPlan {
  const ordered = [...lineup]
    .filter((s) => positions[s.playerId] !== undefined)
    .sort((a, b) => {
      const pa = positions[a.playerId]!;
      const pb = positions[b.playerId]!;
      return pa.y - pb.y || pa.x - pb.x || a.playerId.localeCompare(b.playerId);
    });

  if (ordered.length === 0) return { inbounderId: null, moves: [] };

  const inbounderId = ordered[0]!.playerId;
  const stackPlayers = ordered.slice(1, 5);
  // Direction away from the basket (x = 50): right side moves +x, left side moves -x.
  const awayDir = side === 'right' ? 1 : -1;

  const moves: StackMove[] = stackPlayers.map((slot, index) => {
    const step = (index + 1) as 1 | 2 | 3 | 4;
    const from = positions[slot.playerId]!;
    if (step === 1) {
      const to = clampPoint({ x: from.x + awayDir * 24, y: from.y }, false);
      return { playerId: slot.playerId, step, from, to, label: 'Away from basket' };
    }
    if (step === 2) {
      const to = clampPoint({ x: from.x - awayDir * 28, y: from.y }, false);
      return { playerId: slot.playerId, step, from, to, label: 'Toward basket' };
    }
    if (step === 3) {
      const to = clampPoint({ x: from.x, y: Math.max(23, from.y - 40) }, false);
      // Gentle arc outside the stack so the arrow stays clear of stacked players.
      const control = clampPoint(
        { x: from.x + awayDir * 11, y: (from.y + to.y) / 2 },
        false,
      );
      return { playerId: slot.playerId, step, from, to, control, label: 'Forward to inbounder' };
    }
    const to = clampPoint({ x: from.x, y: from.y + 13 }, false);
    return { playerId: slot.playerId, step, from, to, label: 'Pop back' };
  });

  return { inbounderId, moves };
}

/**
 * Computes displayed player coordinates for a given Stack animation state:
 * - step 0: everyone at starting stack positions
 * - step 1..4: players with move.step <= step are at their destination
 * - 'all': all 4 stack players are at their destination
 */
export function animatedStackPositions(
  positions: Record<PlayerId, CourtPoint>,
  plan: StackPlan,
  stage: 0 | 1 | 2 | 3 | 4 | 'all',
): Record<PlayerId, CourtPoint> {
  if (stage === 0) return positions;
  const out: Record<PlayerId, CourtPoint> = { ...positions };
  for (const move of plan.moves) {
    if (stage === 'all' || move.step <= stage) {
      out[move.playerId] = move.to;
    }
  }
  return out;
}
