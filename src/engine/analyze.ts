import { COURT_SIZE, type EnginePlayer, type Lineup, type PlayerId, type RuleSettings, type Warning } from './types';

const EPSILON = 1e-9;

/**
 * Longest allowed bench stretch for this many available players (R2):
 * ceil((players - 5) / 5). 6–10 players → 1, 11–15 → 2.
 */
export function benchLimit(availableCount: number): number {
  return Math.max(1, Math.ceil((availableCount - COURT_SIZE) / COURT_SIZE));
}

export function isAvailable(
  unavailable: Partial<Record<PlayerId, number[]>> | undefined,
  playerId: PlayerId,
  segment: number,
): boolean {
  return !(unavailable?.[playerId]?.includes(segment) ?? false);
}

export interface PlanAnalysis {
  /** Segments on court per player. */
  played: Record<PlayerId, number>;
  /** Segments each player was available for. */
  available: Record<PlayerId, number>;
  warnings: Warning[];
  /** Lower is better. Weighted by rule priority: R1 > R2 > fewest changes > R3. */
  score: number;
}

interface AnalyzeOptions {
  players: EnginePlayer[];
  rules: RuleSettings;
  unavailable?: Partial<Record<PlayerId, number[]>>;
  previous?: Lineup[];
}

const WEIGHT_EQUAL = 1_000_000;
const WEIGHT_BENCH = 1_000;
const WEIGHT_CHANGE = 20;
const WEIGHT_SKILL = 10;

/** Max skill a player has at any position (used when a slot has no position). */
function topSkill(player: EnginePlayer | undefined): number {
  if (!player) return 2;
  const levels = Object.values(player.skills).filter((v): v is 1 | 2 | 3 => v !== undefined);
  return levels.length === 0 ? 2 : Math.max(...levels);
}

/** Skill of a player at the position they're shown at in this slot. */
export function slotSkill(player: EnginePlayer | undefined, positionId: string | null): number {
  if (!player) return 2;
  if (positionId !== null && player.skills[positionId] !== undefined) return player.skills[positionId]!;
  return topSkill(player);
}

/** R3 penalty for one lineup: more than 1 Rising player, or more than 2 Go-To players. */
export function skillStackPenalty(lineup: Lineup, byId: Map<PlayerId, EnginePlayer>): number {
  let rising = 0;
  let goTo = 0;
  for (const slot of lineup) {
    const skill = slotSkill(byId.get(slot.playerId), slot.positionId);
    if (skill === 1) rising++;
    if (skill === 3) goTo++;
  }
  return Math.max(0, rising - 1) + Math.max(0, goTo - 2);
}

/**
 * Checks a whole plan against the rules. Used to score candidate plans and to
 * show the coach which rules were relaxed (REQUIREMENTS.md §5, G5).
 */
export function analyzePlan(plan: Lineup[], options: AnalyzeOptions): PlanAnalysis {
  const { players, rules, unavailable, previous } = options;
  const byId = rules.balanceSkill ? new Map(players.map((p) => [p.id, p])) : null;
  const n = players.length;
  const played: Record<PlayerId, number> = {};
  const available: Record<PlayerId, number> = {};
  const playedArr = new Int32Array(n);
  const availArr = new Int32Array(n);
  const expectedArr = new Float64Array(n);
  const streakArr = new Int32Array(n);
  const streakStartArr = new Int32Array(n);
  const worstStreak = new Map<PlayerId, { start: number; length: number; limit: number }>();

  let benchExcess = 0;
  let skillPenalty = 0;
  let changes = 0;
  const warnings: Warning[] = [];
  const segAvail = new Uint8Array(n);

  for (let segment = 0; segment < plan.length; segment++) {
    const lineup = plan[segment]!;
    let availCount = 0;
    if (unavailable) {
      for (let i = 0; i < n; i++) {
        const ok = isAvailable(unavailable, players[i]!.id, segment) ? 1 : 0;
        segAvail[i] = ok;
        availCount += ok;
      }
    } else {
      availCount = n;
    }
    const limit = benchLimit(availCount);
    const share = availCount > 0 ? COURT_SIZE / availCount : 0;

    for (let i = 0; i < n; i++) {
      if (unavailable && segAvail[i] === 0) {
        streakArr[i] = 0;
        continue;
      }
      availArr[i]! += 1;
      expectedArr[i]! += share;
      const pid = players[i]!.id;
      let on = false;
      for (let j = 0; j < lineup.length; j++) {
        if (lineup[j]!.playerId === pid) {
          on = true;
          break;
        }
      }
      if (on) {
        playedArr[i]! += 1;
        streakArr[i] = 0;
        continue;
      }
      if (streakArr[i] === 0) streakStartArr[i] = segment;
      const nextStreak = streakArr[i]! + 1;
      streakArr[i] = nextStreak;
      if (nextStreak > limit) {
        benchExcess += 1;
        const worst = worstStreak.get(pid);
        if (!worst || nextStreak > worst.length) {
          worstStreak.set(pid, { start: streakStartArr[i]!, length: nextStreak, limit });
        }
      }
    }
    if (byId) {
      const penalty = skillStackPenalty(lineup, byId);
      if (penalty > 0) {
        skillPenalty += penalty;
        warnings.push({ kind: 'skill-stack', segment });
      }
    }
    const before = previous?.[segment];
    if (before) {
      for (let j = 0; j < lineup.length; j++) {
        const pid = lineup[j]!.playerId;
        let wasIn = false;
        for (let k = 0; k < before.length; k++) {
          if (before[k]!.playerId === pid) {
            wasIn = true;
            break;
          }
        }
        if (!wasIn) changes++;
      }
    }
  }

  for (let i = 0; i < n; i++) {
    const pid = players[i]!.id;
    played[pid] = playedArr[i]!;
    available[pid] = availArr[i]!;
  }

  // Equal time: compare each player's segments to their fair share of the
  // segments they were available for. With no absences this is max - min.
  let max = -Infinity;
  let min = Infinity;
  let eligibleCount = 0;
  for (let i = 0; i < n; i++) {
    if (availArr[i]! > 0) {
      eligibleCount++;
      const d = playedArr[i]! - expectedArr[i]!;
      if (d > max) max = d;
      if (d < min) min = d;
    }
  }
  let spread = 0;
  if (eligibleCount > 0) {
    spread = max - min;
    // With no absences the spread is a whole number, so this means "differs by 2+".
    // With absences, fair shares are fractional and we allow a little slack.
    if (rules.equalTime && spread > 1.5) {
      const most: PlayerId[] = [];
      const fewest: PlayerId[] = [];
      for (let i = 0; i < n; i++) {
        if (availArr[i]! === 0) continue;
        const d = playedArr[i]! - expectedArr[i]!;
        if (d > max - EPSILON) most.push(players[i]!.id);
        if (d < min + EPSILON) fewest.push(players[i]!.id);
      }
      warnings.unshift({
        kind: 'equal-time',
        most,
        fewest,
        spread: Math.round(spread),
      });
    }
  }

  if (rules.limitBench) {
    for (const [playerId, worst] of worstStreak) {
      warnings.push({
        kind: 'bench-streak',
        playerId,
        startSegment: worst.start,
        length: worst.length,
        limit: worst.limit,
      });
    }
  }

  const score =
    (rules.equalTime ? WEIGHT_EQUAL * Math.max(0, spread - 1) : 0) +
    (rules.limitBench ? WEIGHT_BENCH * benchExcess : 0) +
    WEIGHT_CHANGE * changes +
    (rules.balanceSkill ? WEIGHT_SKILL * skillPenalty : 0);

  return { played, available, warnings, score };
}
