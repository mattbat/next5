import { COURT_SIZE, type EnginePlayer, type Lineup, type PositionId, type PositionRequirement, type SkillLevel } from './types';

/**
 * Expands { G: 2, C: 1 } into the list of required slots [G, G, C]. Each
 * count is capped just past the court size: that's still "too large" for the
 * generator to report, and a huge value can't loop forever.
 */
export function requiredSlots(requirement: PositionRequirement): PositionId[] {
  const slots: PositionId[] = [];
  for (const [positionId, count] of Object.entries(requirement)) {
    for (let i = 0; i < Math.min(count ?? 0, COURT_SIZE + 1); i++) slots.push(positionId);
  }
  return slots;
}

/**
 * Assigns distinct players to the required slots (bipartite matching).
 * Returns slot index -> player index, or null when no assignment exists.
 */
function matchSlots(players: EnginePlayer[], slots: PositionId[]): number[] | null {
  const nSlots = slots.length;
  const slotOwner = new Array<number>(nSlots).fill(-1);
  let seenMask = 0;

  const tryPlayer = (p: number): boolean => {
    const skills = players[p]!.skills;
    for (let s = 0; s < nSlots; s++) {
      const bit = 1 << s;
      if ((seenMask & bit) !== 0 || skills[slots[s]!] === undefined) continue;
      seenMask |= bit;
      if (slotOwner[s] === -1 || tryPlayer(slotOwner[s]!)) {
        slotOwner[s] = p;
        return true;
      }
    }
    return false;
  };

  let matched = 0;
  for (let p = 0; p < players.length && matched < nSlots; p++) {
    seenMask = 0;
    if (tryPlayer(p)) matched++;
  }
  return matched === nSlots ? slotOwner : null;
}

/** True when these players can cover every required slot with distinct players. */
export function canCover(players: EnginePlayer[], slots: PositionId[]): boolean {
  if (slots.length === 0) return true;
  if (players.length < slots.length) return false;
  if (slots.length === 1) {
    const pos = slots[0]!;
    for (let i = 0; i < players.length; i++) {
      if (players[i]!.skills[pos] !== undefined) return true;
    }
    return false;
  }
  return matchSlots(players, slots) !== null;
}

/**
 * True when a full lineup that includes every `forced` player, filled from
 * `others`, can cover the slots (locks, G6). Rosters are at most ~15, so
 * trying every fill is cheap.
 */
export function canCoverWith(forced: EnginePlayer[], others: EnginePlayer[], slots: PositionId[]): boolean {
  if (slots.length === 0) return true;
  const free = COURT_SIZE - forced.length;
  if (free < 0 || others.length < free) return false;
  if (forced.length === 0) return canCover(others, slots);
  if (free === 0) return canCover(forced, slots);

  const combo: EnginePlayer[] = new Array(COURT_SIZE);
  for (let i = 0; i < forced.length; i++) combo[i] = forced[i]!;

  const pick = (start: number, depth: number): boolean => {
    if (depth === free) return canCover(combo, slots);
    const limit = others.length - (free - depth);
    for (let i = start; i <= limit; i++) {
      combo[forced.length + depth] = others[i]!;
      if (pick(i + 1, depth + 1)) return true;
    }
    return false;
  };
  return pick(0, 0);
}

/** Positions that locks make impossible to cover, for error messages. */
export function missingWithLocks(
  forced: EnginePlayer[],
  others: EnginePlayer[],
  requirement: PositionRequirement,
): PositionId[] {
  const missing = Object.keys(requirement).filter(
    (id) => (requirement[id] ?? 0) > 0 && !canCoverWith(forced, others, requiredSlots({ [id]: requirement[id] })),
  );
  return missing.length > 0 ? missing : Object.keys(requirement).filter((id) => (requirement[id] ?? 0) > 0);
}

/** Positions whose requirement can't be met by these players, for error messages. */
export function missingPositions(players: EnginePlayer[], requirement: PositionRequirement): PositionId[] {
  const missing: PositionId[] = [];
  for (const [positionId, count] of Object.entries(requirement)) {
    const eligible = players.filter((p) => p.skills[positionId] !== undefined).length;
    if (eligible < (count ?? 0)) missing.push(positionId);
  }
  if (missing.length > 0) return missing;
  // Every position has enough eligible players on its own, but not all at once.
  return Object.keys(requirement).filter((id) => (requirement[id] ?? 0) > 0);
}

function bestPosition(player: EnginePlayer): PositionId | null {
  let best: PositionId | null = null;
  let bestSkill = 0;
  const skills = player.skills;
  for (const positionId in skills) {
    const skill = skills[positionId];
    if (skill !== undefined && skill > bestSkill) {
      best = positionId;
      bestSkill = skill;
    }
  }
  return best;
}

/**
 * Finds the best-scoring slot assignment for a 5-player lineup and writes each
 * player's assigned position into `out` (returns false if slots can't be covered).
 */
function findBestAssignment(players: EnginePlayer[], slots: PositionId[], out: (PositionId | null)[]): boolean {
  const nPlayers = players.length;
  const nSlots = slots.length;
  let bestScore = -1;
  const assignment: (PositionId | null)[] = new Array(nPlayers).fill(null);
  const used = new Uint8Array(nPlayers);

  // Slots are at most 5 and players exactly 5, so exhaustive search is cheap.
  const search = (s: number, score: number) => {
    // Upper bound pruning: remaining slots can add at most 3 skill each.
    if (score + (nSlots - s) * 3 <= bestScore) return;
    if (s === nSlots) {
      bestScore = score;
      for (let i = 0; i < nPlayers; i++) out[i] = assignment[i]!;
      return;
    }
    const pos = slots[s]!;
    for (let p = 0; p < nPlayers; p++) {
      if (used[p]) continue;
      const skill: SkillLevel | undefined = players[p]!.skills[pos];
      if (skill === undefined) continue;
      used[p] = 1;
      assignment[p] = pos;
      search(s + 1, score + skill);
      used[p] = 0;
      assignment[p] = null;
    }
  };
  search(0, 0);
  return bestScore >= 0;
}

/**
 * Gives each player in a 5-player lineup the position they'll be shown at.
 * Required slots are filled first, preferring higher skill (P5); everyone else
 * gets their best position. Returns null if the requirement can't be met.
 */
export function assignPositions(players: EnginePlayer[], slots: PositionId[]): Lineup | null {
  if (slots.length === 0) {
    return players.map((player) => ({ playerId: player.id, positionId: bestPosition(player) }));
  }
  const chosen: (PositionId | null)[] = new Array(players.length).fill(null);
  if (!findBestAssignment(players, slots, chosen)) return null;
  return players.map((player, i) => ({
    playerId: player.id,
    positionId: chosen[i] ?? bestPosition(player),
  }));
}

/**
 * Fast R3 skill-stack penalty for a candidate 5-player combination without
 * allocating a full Lineup array. Returns -1 when required slots can't be covered.
 */
export function comboSkillPenalty(players: EnginePlayer[], slots: PositionId[]): number {
  const n = players.length;
  let chosen: (PositionId | null)[] | null = null;
  if (slots.length > 0) {
    chosen = new Array<PositionId | null>(n).fill(null);
    if (!findBestAssignment(players, slots, chosen)) return -1;
  }
  let rising = 0;
  let goTo = 0;
  for (let i = 0; i < n; i++) {
    const p = players[i]!;
    const pos = chosen ? chosen[i] ?? bestPosition(p) : bestPosition(p);
    let skill: number;
    if (pos !== null && p.skills[pos] !== undefined) {
      skill = p.skills[pos]!;
    } else {
      let top = 0;
      for (const k in p.skills) {
        const v = p.skills[k];
        if (v !== undefined && v > top) top = v;
      }
      skill = top === 0 ? 2 : top;
    }
    if (skill === 1) rising++;
    else if (skill === 3) goTo++;
  }
  return Math.max(0, rising - 1) + Math.max(0, goTo - 2);
}
