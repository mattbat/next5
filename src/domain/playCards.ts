import type {
  CourtPoint,
  DefenseFormation,
  LineupPlayCards,
  OffenseFormation,
  PlayCardKind,
  Player,
  Position,
  StackSide,
} from '../data/types';
import {
  COURT_SIZE,
  assignPositions,
  requiredSlots,
  type Lineup,
  type PlayerId,
  type PositionId,
  type PositionRequirement,
} from '../engine';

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

const SEGMENT_KEY_PREFIX = 'seg:';
const SEGMENT_KEY_RE = /^seg:(\d+)$/;

/** Storage key for one segment's play cards (`seg:0`, `seg:1`, ...). */
export function segmentPlayCardKey(segmentIndex: number): string {
  return `${SEGMENT_KEY_PREFIX}${segmentIndex}`;
}

/** True when a play-card map key is a per-segment key (`seg:0`, `seg:1`, ...). */
export function isSegmentPlayCardKey(key: string): boolean {
  return SEGMENT_KEY_RE.test(key);
}

/** Parses the 0-based segment index from a segment play-card key, or null. */
export function parseSegmentPlayCardKey(key: string): number | null {
  const match = SEGMENT_KEY_RE.exec(key);
  if (!match) return null;
  return Number(match[1]);
}

/**
 * Legacy canonical key for a unique set of on-court players, independent of
 * display order. Used only when migrating games saved before play cards became
 * per-segment.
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

export function isSidelineStack(side: StackSide): boolean {
  return side === 'left-sideline' || side === 'right-sideline';
}

/** Vertical coordinates of the 4 players in a baseline lane stack, starting at the 3rd hash mark. */
export const STACK_LINE_Y = [THIRD_HASH_Y, THIRD_HASH_Y + 14.5, THIRD_HASH_Y + 29, THIRD_HASH_Y + 43.5] as const;

/**
 * Sideline stack y-coordinate: midway between the top of the 3-point arc
 * (y ≈ 53.55) and the half-court line (y = 97.5).
 */
export const SIDELINE_STACK_Y = 75;

/** Sideline inbounder x-coordinate for left sideline (right sideline mirrors to 100 - x). */
export const SIDELINE_INBOUNDER_X = 10;

/** Horizontal x-coordinates of the 4 stack players from the left sideline inward (right sideline mirrors across x = 50). */
export const SIDELINE_STACK_X = [27, 43.5, 60, 76.5] as const;

export function stackLaneX(side: StackSide): number {
  return side === 'right' ? COURT.laneRightX : COURT.laneLeftX;
}

function placeOrderedStack(
  inbounderId: PlayerId,
  stackIds: readonly PlayerId[],
  side: StackSide,
): Record<PlayerId, CourtPoint> {
  const result: Record<PlayerId, CourtPoint> = {};
  if (isSidelineStack(side)) {
    const isLeft = side === 'left-sideline';
    const mx = (x: number) => (isLeft ? x : roundCoord(100 - x));
    result[inbounderId] = { x: mx(SIDELINE_INBOUNDER_X), y: SIDELINE_STACK_Y };
    stackIds.forEach((id, i) => {
      const baseX = SIDELINE_STACK_X[i] ?? Math.min(COURT_BOUNDS.maxX, SIDELINE_INBOUNDER_X + (i + 1) * 16);
      result[id] = { x: mx(baseX), y: SIDELINE_STACK_Y };
    });
    return result;
  }

  const laneX = stackLaneX(side);
  result[inbounderId] = { x: laneX, y: COURT.inbounderY };
  stackIds.forEach((id, i) => {
    const y = STACK_LINE_Y[i] ?? Math.min(COURT_BOUNDS.maxY, THIRD_HASH_Y + i * 11);
    result[id] = { x: laneX, y };
  });
  return result;
}

/**
 * Defaults to a Center inbounding from the baseline (for lane stacks) or the
 * chosen sideline midway between the top of the 3-point arc and half-court
 * (for sideline stacks), with the other four players in a single-file line.
 */
export function defaultStackPositions(
  lineup: Lineup,
  side: StackSide = DEFAULT_STACK_SIDE,
): Record<PlayerId, CourtPoint> {
  const inbounder =
    lineup.find((s) => s.positionId === 'C') ??
    lineup.find((s) => s.positionId === 'F') ??
    lineup[lineup.length - 1];
  if (!inbounder) return {};
  const lineIds = lineup.filter((s) => s.playerId !== inbounder.playerId).map((s) => s.playerId);
  return placeOrderedStack(inbounder.playerId, lineIds, side);
}

/** Mirrors all player x-coordinates horizontally across the basket (x = 50). */
export function mirrorPositions(positions: Record<PlayerId, CourtPoint>): Record<PlayerId, CourtPoint> {
  const mirrored: Record<PlayerId, CourtPoint> = {};
  for (const [id, pt] of Object.entries(positions)) {
    mirrored[id] = { x: roundCoord(100 - pt.x), y: pt.y };
  }
  return mirrored;
}

/**
 * Converts stack coordinates from `fromSide` to `toSide` while preserving the
 * coach's custom player order (inbounder + 1st–4th stack spots):
 * - Same side: returns a shallow copy unchanged.
 * - Same orientation (left↔right lane or left↔right sideline): mirrors exact
 *   dragged coordinates horizontally across x = 50.
 * - Cross orientation (baseline↔sideline): extracts the current inbounder and
 *   stack order by distance from the `fromSide` boundary and lays those players
 *   out along `toSide` in the exact same order.
 */
export function convertStackPositions(
  lineup: Lineup,
  positions: Record<PlayerId, CourtPoint>,
  fromSide: StackSide,
  toSide: StackSide,
): Record<PlayerId, CourtPoint> {
  if (fromSide === toSide) return { ...positions };
  if (isSidelineStack(fromSide) === isSidelineStack(toSide)) {
    return mirrorPositions(positions);
  }
  const ordered = [...lineup]
    .filter((s) => positions[s.playerId] !== undefined)
    .sort((a, b) => {
      const pa = positions[a.playerId]!;
      const pb = positions[b.playerId]!;
      if (fromSide === 'left-sideline') return pa.x - pb.x || pa.y - pb.y || a.playerId.localeCompare(b.playerId);
      if (fromSide === 'right-sideline') return pb.x - pa.x || pa.y - pb.y || a.playerId.localeCompare(b.playerId);
      return pa.y - pb.y || pa.x - pb.x || a.playerId.localeCompare(b.playerId);
    });
  if (ordered.length === 0) return defaultStackPositions(lineup, toSide);
  const [inbounder, ...rest] = ordered;
  return placeOrderedStack(
    inbounder!.playerId,
    rest.map((s) => s.playerId),
    toSide,
  );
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

/**
 * Keeps saved offense/defense formations and stack side while clearing custom
 * player coordinates so a new lineup starts cleanly spaced in those formations.
 */
export function keepPlayCardFormations(saved: LineupPlayCards | undefined): LineupPlayCards | undefined {
  if (!saved) return undefined;
  const next: LineupPlayCards = {
    ...(saved.offense ? { offense: { formation: saved.offense.formation, positions: {} } } : {}),
    ...(saved.defense ? { defense: { formation: saved.defense.formation, positions: {} } } : {}),
    ...(saved.stack ? { stack: { side: saved.stack.side, positions: {} } } : {}),
  };
  return next.offense || next.defense || next.stack ? next : undefined;
}

function replacePlayerInPositions(
  savedPositions: Partial<{ [playerId: PlayerId]: CourtPoint }>,
  resolvedBefore: Record<PlayerId, CourtPoint>,
  outId: PlayerId,
  inId: PlayerId,
): Partial<{ [playerId: PlayerId]: CourtPoint }> {
  if (Object.keys(savedPositions).length === 0) return {};
  const next: Partial<{ [playerId: PlayerId]: CourtPoint }> = {};
  for (const [id, pt] of Object.entries(resolvedBefore)) {
    if (id === outId) continue;
    next[id] = { ...pt };
  }
  const leavingSpot = resolvedBefore[outId] ?? savedPositions[outId];
  if (leavingSpot) next[inId] = { ...leavingSpot };
  return next;
}

/**
 * Updates one segment's play cards after a single-player swap (`outId` -> `inId`):
 * preserves formations/stack side and the other 4 players' positions, placing
 * the incoming player directly into the outgoing player's court spot.
 */
export function swapPlayerInPlayCards(
  beforeLineup: Lineup,
  saved: LineupPlayCards | undefined,
  outId: PlayerId,
  inId: PlayerId,
): LineupPlayCards | undefined {
  if (!saved) return undefined;
  const resolved = resolvePlayCards(beforeLineup, saved);
  const next: LineupPlayCards = {
    ...(saved.offense
      ? {
          offense: {
            formation: saved.offense.formation,
            positions: replacePlayerInPositions(saved.offense.positions, resolved.offense.positions, outId, inId),
          },
        }
      : {}),
    ...(saved.defense
      ? {
          defense: {
            formation: saved.defense.formation,
            positions: replacePlayerInPositions(saved.defense.positions, resolved.defense.positions, outId, inId),
          },
        }
      : {}),
    ...(saved.stack
      ? {
          stack: {
            side: saved.stack.side,
            positions: replacePlayerInPositions(saved.stack.positions, resolved.stack.positions, outId, inId),
          },
        }
      : {}),
  };
  return next.offense || next.defense || next.stack ? next : undefined;
}

/**
 * Reconciles per-segment play cards when a game's plan changes:
 * - Unchanged 5-player segment: kept verbatim (formations + custom positions).
 * - Single-player swap (4 stay, 1 out, 1 in): keeps formations and the 4 staying
 *   players' spots, placing the incoming player into the leaving player's spot.
 * - Multi-player change (shuffle / regenerate / re-plan) or cleared plan: keeps
 *   chosen formations and stack side while clearing dragged coordinates so the
 *   new players start cleanly spaced.
 * - Segments beyond the new non-empty plan length are dropped.
 */
export function reconcileGamePlayCards(
  playCards: Partial<{ [segmentKey: string]: LineupPlayCards }> | undefined,
  beforePlan: Lineup[],
  afterPlan: Lineup[],
): Partial<{ [segmentKey: string]: LineupPlayCards }> | undefined {
  if (!playCards) return undefined;
  const next: Partial<{ [segmentKey: string]: LineupPlayCards }> = {};

  for (const [key, saved] of Object.entries(playCards)) {
    if (!saved) continue;
    const index = parseSegmentPlayCardKey(key);
    if (index === null) continue;
    if (afterPlan.length === 0) {
      const kept = keepPlayCardFormations(saved);
      if (kept) next[key] = kept;
      continue;
    }
    if (index >= afterPlan.length) continue;

    const before = beforePlan[index];
    const after = afterPlan[index]!;
    if (!before) {
      const kept = keepPlayCardFormations(saved);
      if (kept) next[key] = kept;
      continue;
    }

    const beforeIds = new Set(before.map((s) => s.playerId));
    const afterIds = new Set(after.map((s) => s.playerId));
    const removed = [...beforeIds].filter((id) => !afterIds.has(id));
    const added = [...afterIds].filter((id) => !beforeIds.has(id));

    if (removed.length === 0 && added.length === 0) {
      next[key] = saved;
    } else if (removed.length === 1 && added.length === 1) {
      const swapped = swapPlayerInPlayCards(before, saved, removed[0]!, added[0]!);
      if (swapped) next[key] = swapped;
    } else {
      const kept = keepPlayCardFormations(saved);
      if (kept) next[key] = kept;
    }
  }

  return Object.keys(next).length > 0 ? next : undefined;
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
 * players' current coordinates (ordered by distance from the inbounding boundary:
 * baseline for lane stacks, or the chosen sideline for sideline stacks):
 * - Closest to boundary: Inbounder
 * - 1st player: parallel to boundary AWAY from the basket
 * - 2nd player: parallel to boundary TOWARD the basket
 * - 3rd player: forward TOWARD the inbounder (curving around the stack)
 * - 4th player: pops back AWAY from the inbounder
 */
export function computeStackPlan(
  lineup: Lineup,
  positions: Record<PlayerId, CourtPoint>,
  side: StackSide,
): StackPlan {
  const sideline = isSidelineStack(side);
  const ordered = [...lineup]
    .filter((s) => positions[s.playerId] !== undefined)
    .sort((a, b) => {
      const pa = positions[a.playerId]!;
      const pb = positions[b.playerId]!;
      if (side === 'left-sideline') return pa.x - pb.x || pa.y - pb.y || a.playerId.localeCompare(b.playerId);
      if (side === 'right-sideline') return pb.x - pa.x || pa.y - pb.y || a.playerId.localeCompare(b.playerId);
      return pa.y - pb.y || pa.x - pb.x || a.playerId.localeCompare(b.playerId);
    });

  if (ordered.length === 0) return { inbounderId: null, moves: [] };

  const inbounderId = ordered[0]!.playerId;
  const stackPlayers = ordered.slice(1, 5);

  if (sideline) {
    // Direction moving inward away from the inbounding sideline: +1 from left, -1 from right.
    const inwardDir = side === 'left-sideline' ? 1 : -1;
    const moves: StackMove[] = stackPlayers.map((slot, index) => {
      const step = (index + 1) as 1 | 2 | 3 | 4;
      const from = positions[slot.playerId]!;
      if (step === 1) {
        // Parallel to sideline AWAY from the basket (toward half-court, +y).
        const to = clampPoint({ x: from.x, y: from.y + 15.5 }, false);
        return { playerId: slot.playerId, step, from, to, label: 'Away from basket' };
      }
      if (step === 2) {
        // Parallel to sideline TOWARD the basket (-y).
        const to = clampPoint({ x: from.x, y: from.y - 22 }, false);
        return { playerId: slot.playerId, step, from, to, label: 'Toward basket' };
      }
      if (step === 3) {
        // Forward toward the inbounder, arcing cleanly around the away-from-basket side of the stack.
        const targetX = side === 'left-sideline' ? Math.max(20, from.x - 39) : Math.min(80, from.x + 39);
        const to = clampPoint({ x: targetX, y: from.y }, false);
        const control = clampPoint({ x: (from.x + to.x) / 2, y: from.y + 11 }, false);
        return { playerId: slot.playerId, step, from, to, control, label: 'Forward to inbounder' };
      }
      // 4th player pops back straight away from the inbounder.
      const to = clampPoint({ x: from.x + inwardDir * 14, y: from.y }, false);
      return { playerId: slot.playerId, step, from, to, label: 'Pop back' };
    });
    return { inbounderId, moves };
  }

  // Baseline lane stack: direction away from the basket (x = 50): right side moves +x, left side moves -x.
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

// Practice play cards (optional player selection + formation-adapted generic circles)

export type GenericRole = 'G' | 'F' | 'C';

const GENERIC_PREFIX = '__generic:';

const FALLBACK_ROLE_NAME: Record<GenericRole, string> = {
  G: 'Guard',
  F: 'Forward',
  C: 'Center',
};

const OFFENSE_ROLES: Record<OffenseFormation, readonly GenericRole[]> = {
  '2-2-1': ['G', 'G', 'F', 'F', 'C'],
  '1-2-2': ['G', 'F', 'F', 'C', 'C'],
};

const DEFENSE_ROLES: Record<DefenseFormation, readonly GenericRole[]> = {
  '2-3': ['G', 'G', 'F', 'F', 'C'],
  '3-2': ['G', 'F', 'F', 'C', 'C'],
  'box-1': ['G', 'F', 'F', 'C', 'C'],
};

const STACK_ROLES: readonly GenericRole[] = ['G', 'G', 'F', 'F', 'C'];

export function isGenericPlayerId(id: PlayerId): boolean {
  return id.startsWith(GENERIC_PREFIX);
}

/** The 5 position roles for a given play card & formation when filling generic circles. */
export function formationRoles(
  card: PlayCardKind,
  offenseFormation: OffenseFormation,
  defenseFormation: DefenseFormation,
): readonly GenericRole[] {
  if (card === 'offense') return OFFENSE_ROLES[offenseFormation];
  if (card === 'defense') return DEFENSE_ROLES[defenseFormation];
  return STACK_ROLES;
}

function bestPlayerPosition(player: Player): PositionId | null {
  let best: PositionId | null = null;
  let bestSkill = 0;
  for (const [positionId, skill] of Object.entries(player.skills)) {
    if ((skill ?? 0) > bestSkill) {
      best = positionId;
      bestSkill = skill ?? 0;
    }
  }
  return best;
}

function dedupeSelectedPlayers(selectedIds: readonly PlayerId[], byId: Map<string, Player>): Player[] {
  const seen = new Set<PlayerId>();
  const out: Player[] = [];
  for (const id of selectedIds) {
    if (seen.has(id)) continue;
    const player = byId.get(id);
    if (!player) continue;
    seen.add(id);
    out.push(player);
    if (out.length >= COURT_SIZE) break;
  }
  return out;
}

/**
 * Base lineup for the chosen practice players (0..5), used to infer the default
 * offense formation (1-2-2 if 2+ centers, otherwise 2-2-1) when none is saved.
 */
export function practiceBaseLineup(
  selectedIds: readonly PlayerId[],
  byId: Map<string, Player>,
  requirement: PositionRequirement,
): Lineup {
  const picked = dedupeSelectedPlayers(selectedIds, byId);
  if (picked.length === COURT_SIZE) {
    const assigned = assignPositions(picked, requiredSlots(requirement));
    if (assigned) return assigned;
  }
  return picked.map((p) => ({ playerId: p.id, positionId: bestPlayerPosition(p) }));
}

export interface PracticeCardView {
  lineup: Lineup;
  byId: Map<string, Player>;
}

function fallbackRoleAffinity(best: PositionId | null, role: GenericRole): number {
  if (best === 'C') return role === 'F' ? 2 : 0;
  if (best === 'G') return role === 'F' ? 2 : 0;
  if (best === 'F') return 1;
  return 0;
}

/**
 * Builds the 5-token lineup and player map for one practice play card.
 * - With 5 players chosen, assigns positions just like games (falling back to best skill).
 * - With 0–4 players chosen, places the chosen players in their best matching
 *   formation slots and fills remaining spots with generic Guard/Forward/Center circles
 *   that adapt to the active formation.
 */
export function practiceCardLineup(
  selectedIds: readonly PlayerId[],
  byId: Map<string, Player>,
  positions: Position[],
  requirement: PositionRequirement,
  card: PlayCardKind,
  offenseFormation: OffenseFormation,
  defenseFormation: DefenseFormation,
): PracticeCardView {
  const picked = dedupeSelectedPlayers(selectedIds, byId);
  if (picked.length === COURT_SIZE) {
    return { lineup: practiceBaseLineup(selectedIds, byId, requirement), byId };
  }

  const roles = formationRoles(card, offenseFormation, defenseFormation);
  const k = picked.length;
  const bestPos = picked.map(bestPlayerPosition);

  // Assign the k chosen players to distinct target slots maximizing skill fit.
  let bestScore = -1;
  let bestSlots: number[] = [];
  const used = new Array<boolean>(roles.length).fill(false);
  const current = new Array<number>(k).fill(0);

  const search = (p: number, score: number) => {
    if (p === k) {
      if (score > bestScore) {
        bestScore = score;
        bestSlots = [...current];
      }
      return;
    }
    const player = picked[p]!;
    for (let s = 0; s < roles.length; s++) {
      if (used[s]) continue;
      used[s] = true;
      current[p] = s;
      const role = roles[s]!;
      const skill = player.skills[role];
      const delta =
        skill !== undefined
          ? 10 + skill * 3 + (bestPos[p] === role ? 2 : 0)
          : fallbackRoleAffinity(bestPos[p]!, role);
      search(p + 1, score + delta);
      used[s] = false;
    }
  };
  search(0, 0);

  const ownerBySlot = new Map<number, number>();
  for (let p = 0; p < k; p++) ownerBySlot.set(bestSlots[p]!, p);

  const mergedById = new Map(byId);
  const roleCounts: Record<GenericRole, number> = { G: 0, F: 0, C: 0 };
  const lineup: Lineup = [];

  for (let s = 0; s < roles.length; s++) {
    const role = roles[s]!;
    const owner = ownerBySlot.get(s);
    if (owner !== undefined) {
      const player = picked[owner]!;
      const positionId = player.skills[role] !== undefined ? role : bestPos[owner]!;
      lineup.push({ playerId: player.id, positionId });
    } else {
      roleCounts[role] += 1;
      const id = `${GENERIC_PREFIX}${role}:${roleCounts[role]}`;
      const name = positions.find((pos) => pos.id === role)?.name ?? FALLBACK_ROLE_NAME[role];
      mergedById.set(id, {
        id,
        teamId: '',
        name,
        number: '',
        skills: { [role]: 2 },
        active: true,
        createdAt: 0,
        updatedAt: 0,
      });
      lineup.push({ playerId: id, positionId: role });
    }
  }

  return { lineup, byId: mergedById };
}
