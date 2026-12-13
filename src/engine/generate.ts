import { analyzePlan, benchLimit, isAvailable } from './analyze';
import { assignPositions, canCover, canCoverWith, comboSkillPenalty, missingPositions, missingWithLocks, requiredSlots } from './positions';
import { createRandom } from './random';
import {
  COURT_SIZE,
  type EnginePlayer,
  type GenerateInput,
  type GenerateResult,
  type Lineup,
  type Lock,
  type PlayerId,
  type Warning,
} from './types';

/**
 * How the generator works (also explained in the developer README):
 *
 * 1. Validate: enough players and position coverage possible in every segment.
 * 2. Build a plan one segment at a time. For each segment, pick the cheapest
 *    5 players (trying combinations of the most "due" players when positions
 *    or skill balance make the choice depend on the whole lineup):
 *      - players who are behind on playing time are cheaper to pick (R1),
 *      - benching someone past the bench limit is expensive (R2),
 *      - keeping a player from the previous plan is cheaper (fewest changes),
 *      - stacking Rising / Go-To players is a little more expensive (R3),
 *      - combinations that can't cover the required positions are skipped (H1),
 *      - locked-in players are always picked and locked-out players never (G6).
 * 3. Repeat with a little random jitter, score each whole plan with
 *    `analyzePlan`, and keep the best one.
 */

const RUNS = 40;
const POOL_SIZE = 8;
const COST_PLAYED = 100;
const COST_BENCH = 150;
// Larger than JITTER so a reshuffle never moves a player without a reason.
const COST_KEEP = 80;
const COST_SKILL = 40;
const JITTER = 60;

interface SegmentLocks {
  in: Set<PlayerId>;
  out: Set<PlayerId>;
}

/** Locks grouped by segment. A lock-out wins over a lock-in for the same player. */
function locksBySegment(locks: Lock[] | undefined): Map<number, SegmentLocks> {
  const bySegment = new Map<number, SegmentLocks>();
  for (const lock of locks ?? []) {
    let entry = bySegment.get(lock.segment);
    if (!entry) bySegment.set(lock.segment, (entry = { in: new Set(), out: new Set() }));
    entry[lock.kind].add(lock.playerId);
  }
  for (const entry of bySegment.values()) for (const id of entry.out) entry.in.delete(id);
  return bySegment;
}

/**
 * Splits a segment's available players into those locked in and the rest
 * who may be picked. Locked-out players are in neither list.
 */
function splitByLocks(avail: EnginePlayer[], locks: SegmentLocks | undefined) {
  if (!locks) return { pickable: avail, forced: [] as EnginePlayer[], others: avail };
  const pickable = avail.filter((p) => !locks.out.has(p.id));
  const forced = pickable.filter((p) => locks.in.has(p.id));
  const others = pickable.filter((p) => !locks.in.has(p.id));
  return { pickable, forced, others };
}

interface PreparedSegment {
  avail: EnginePlayer[];
  availSet: Set<PlayerId> | null;
  forced: EnginePlayer[];
  others: EnginePlayer[];
  kept: Set<PlayerId> | null;
}

interface State {
  played: Int32Array;
  expected: Float64Array;
  streak: Int32Array;
}

function advanceState(
  state: State,
  lineup: Lineup,
  availCount: number,
  availSet: Set<PlayerId> | null,
  all: EnginePlayer[],
): void {
  const share = availCount > 0 ? COURT_SIZE / availCount : 0;
  for (let i = 0; i < all.length; i++) {
    const pid = all[i]!.id;
    if (availSet && !availSet.has(pid)) {
      state.streak[i] = 0;
      continue;
    }
    state.expected[i]! += share;
    let on = false;
    for (let j = 0; j < lineup.length; j++) {
      if (lineup[j]!.playerId === pid) {
        on = true;
        break;
      }
    }
    if (on) {
      state.played[i]! += 1;
      state.streak[i] = 0;
    } else {
      state.streak[i]! += 1;
    }
  }
}

function buildPlan(
  input: GenerateInput,
  slots: string[],
  prepared: PreparedSegment[],
  indexById: Map<PlayerId, number>,
  random: () => number,
  jitter: number,
): Lineup[] {
  const { players, rules } = input;
  const fixed = input.fixed ?? [];
  const n = players.length;
  const state: State = {
    played: new Int32Array(n),
    expected: new Float64Array(n),
    streak: new Int32Array(n),
  };
  const costs = new Float64Array(n);
  const comboBuf: EnginePlayer[] = new Array(COURT_SIZE);

  const plan: Lineup[] = [];
  for (let segment = 0; segment < input.segmentCount; segment++) {
    const seg = prepared[segment]!;
    const { avail, availSet, forced, others, kept } = seg;
    if (segment < fixed.length) {
      plan.push(fixed[segment]!);
      advanceState(state, fixed[segment]!, avail.length, availSet, players);
      continue;
    }

    const limit = benchLimit(avail.length);
    for (let i = 0; i < avail.length; i++) {
      const p = avail[i]!;
      const idx = indexById.get(p.id)!;
      const behind = state.played[idx]! - state.expected[idx]!;
      const noise = jitter === 0 ? 0 : jitter * random();
      const playerCost =
        (rules.equalTime ? COST_PLAYED * behind : 0) -
        state.streak[idx]! +
        noise -
        (kept?.has(p.id) ? COST_KEEP : 0);
      const after = state.streak[idx]! + 1;
      const benchCost = rules.limitBench && after > limit ? COST_BENCH * (after - limit) : 0;
      costs[idx] = playerCost - benchCost;
    }

    const free = COURT_SIZE - forced.length;
    const ranked = [...others].sort((a, b) => costs[indexById.get(a.id)!]! - costs[indexById.get(b.id)!]!);

    let best: EnginePlayer[] | null = null;
    if (slots.length === 0 && !rules.balanceSkill) {
      // Costs are independent per player: the cheapest five are the best lineup.
      best = [...forced, ...ranked.slice(0, free)];
    } else {
      // Positions or skill balance depend on the whole lineup, so search
      // combinations of the most due players, widening the pool if needed.
      let forcedCost = 0;
      for (let i = 0; i < forced.length; i++) {
        comboBuf[i] = forced[i]!;
        forcedCost += costs[indexById.get(forced[i]!.id)!]!;
      }
      const rankedCosts = new Float64Array(ranked.length);
      for (let i = 0; i < ranked.length; i++) {
        rankedCosts[i] = costs[indexById.get(ranked[i]!.id)!]!;
      }

      let bestCost = Infinity;
      const candidatePool: EnginePlayer[] = [...forced];
      for (let size = POOL_SIZE; best === null; size += 2) {
        const poolLen = Math.min(size, ranked.length);
        // Skip searching C(poolLen, free) if the entire pool + forced cannot
        // even cover the required positions (e.g., scarce specialist ranked last).
        if (slots.length > 0 && poolLen < ranked.length) {
          candidatePool.length = forced.length;
          for (let i = 0; i < poolLen; i++) candidatePool.push(ranked[i]!);
          if (!canCover(candidatePool, slots)) continue;
        }
        const search = (start: number, depth: number, runningCost: number) => {
          if (depth === free) {
            if (runningCost >= bestCost) return;
            let total = runningCost;
            if (rules.balanceSkill) {
              // R3 counts each player's skill at the position they'd be shown at,
              // the same way analyzePlan scores and warns. Also checks slot coverage.
              const penalty = comboSkillPenalty(comboBuf, slots);
              if (penalty < 0) return;
              total += COST_SKILL * penalty;
            } else if (slots.length > 0 && !canCover(comboBuf, slots)) {
              return;
            }
            if (total < bestCost) {
              bestCost = total;
              best = comboBuf.slice();
            }
            return;
          }
          const rem = free - depth;
          const maxStart = poolLen - rem;
          for (let i = start; i <= maxStart; i++) {
            // Lower bound: rankedCosts is sorted ascending, so taking the next
            // `rem` items is the cheapest possible completion from `i` onward.
            let minRem = 0;
            for (let r = 0; r < rem; r++) minRem += rankedCosts[i + r]!;
            if (runningCost + minRem >= bestCost) break;
            comboBuf[forced.length + depth] = ranked[i]!;
            search(i + 1, depth + 1, runningCost + rankedCosts[i]!);
          }
        };
        search(0, 0, forcedCost);
        if (size >= ranked.length) break;
      }
    }

    // Validation in generatePlan guarantees a covering combination exists.
    const lineup = assignPositions(best!, slots)!;
    plan.push(lineup);
    advanceState(state, lineup, avail.length, availSet, players);
  }
  return plan;
}

/** Generates a rotation that follows the enabled rules (REQUIREMENTS.md §5, G4, G7, G8, D6). */
export function generatePlan(input: GenerateInput): GenerateResult {
  const { players, rules, unavailable, previous } = input;
  const slots = rules.positionCoverage ? requiredSlots(input.requirement) : [];
  if (slots.length > COURT_SIZE) {
    return { ok: false, error: { kind: 'requirement-too-large', total: slots.length } };
  }

  const fixedCount = Math.min(input.fixed?.length ?? 0, input.segmentCount);
  const locks = locksBySegment(input.locks);
  const prepared: PreparedSegment[] = new Array(input.segmentCount);
  for (let segment = 0; segment < input.segmentCount; segment++) {
    const avail = unavailable ? players.filter((p) => isAvailable(unavailable, p.id, segment)) : players;
    const availSet = unavailable ? new Set(avail.map((p) => p.id)) : null;
    const { pickable, forced, others } = splitByLocks(avail, locks.get(segment));
    if (segment >= fixedCount) {
      if (avail.length < COURT_SIZE) {
        return { ok: false, error: { kind: 'not-enough-players', segment, available: avail.length } };
      }
      if (!canCover(avail, slots)) {
        return {
          ok: false,
          error: { kind: 'positions-uncoverable', segment, missing: missingPositions(avail, input.requirement) },
        };
      }
      if (pickable.length < COURT_SIZE) {
        return { ok: false, error: { kind: 'too-many-locked-out', segment, available: pickable.length } };
      }
      if (forced.length > COURT_SIZE) {
        return { ok: false, error: { kind: 'too-many-locked-in', segment, count: forced.length } };
      }
      if (!canCoverWith(forced, others, slots)) {
        return {
          ok: false,
          error: { kind: 'locks-uncoverable', segment, missing: missingWithLocks(forced, others, input.requirement) },
        };
      }
    }
    const prev = previous?.[segment];
    prepared[segment] = { avail, availSet, forced, others, kept: prev ? new Set(prev.map((s) => s.playerId)) : null };
  }

  const indexById = new Map<PlayerId, number>();
  for (let i = 0; i < players.length; i++) {
    indexById.set(players[i]!.id, i);
  }

  const random = createRandom(input.seed ?? 1);
  let bestPlan: Lineup[] = [];
  let bestScore = Infinity;
  let bestWarnings: Warning[] = [];
  for (let run = 0; run < RUNS; run++) {
    // Without a seed the first run has no jitter, giving the "textbook"
    // rotation. With a seed (Regenerate / shuffle) every run is jittered so
    // different seeds give different plans of equal quality.
    const plan = buildPlan(input, slots, prepared, indexById, random, run === 0 && input.seed === undefined ? 0 : JITTER);
    const analysis = analyzePlan(plan, input);
    if (analysis.score < bestScore) {
      bestScore = analysis.score;
      bestPlan = plan;
      bestWarnings = analysis.warnings;
      // Score is a sum of non-negative rule penalties; 0 cannot be beaten.
      if (bestScore === 0) break;
    }
  }

  return { ok: true, plan: bestPlan, warnings: bestWarnings };
}
