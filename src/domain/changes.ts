import {
  analyzePlan,
  assignPositions,
  canCover,
  generatePlan,
  requiredSlots,
  type GenerateError,
  type Lineup,
  type Lock,
  type PlayerId,
  type PositionId,
  type Warning,
} from '../engine';
import type { Game, GameEvent, Player, PlayerStatus, Position, Team } from '../data/types';
import { activeLocks, describeError, describeWarning, segmentLabel, toEnginePlayers } from './game';
import { reconcileGamePlayCards } from './playCards';
import { displayPlayerName } from './playerName';

/**
 * Game-day changes (REQUIREMENTS.md D3–D6, D11): swaps, player status,
 * re-planning and overtime. All pure: each takes a game and returns a new one.
 * Segments already played are never changed (D3).
 */

export type ChangeResult = { ok: true; game: Game } | { ok: false; message: string };

/** Whether a player with this status can play in a segment. */
export function availableAt(status: PlayerStatus | undefined, segment: number): boolean {
  if (!status) return true;
  switch (status.kind) {
    case 'out':
      return segment < status.from;
    case 'resting':
      return segment < status.from || segment >= status.until;
    case 'arrived':
      return segment >= status.at;
  }
}

/** Segments each player can't play, for the engine, over the first `count` segments. */
export function unavailableSegments(game: Game, count: number): Partial<Record<PlayerId, number[]>> {
  const result: Partial<Record<PlayerId, number[]>> = {};
  for (const [playerId, status] of Object.entries(game.statuses)) {
    const segments: number[] = [];
    for (let s = 0; s < count; s++) if (!availableAt(status, s)) segments.push(s);
    if (segments.length > 0) result[playerId] = segments;
  }
  return result;
}

/** Attending players who aren't on the court in a segment and are available for it. */
export function benchFor(game: Game, segment: number): PlayerId[] {
  const onCourt = new Set(game.plan[segment]?.map((s) => s.playerId));
  return game.attending.filter((id) => !onCourt.has(id) && availableAt(game.statuses[id], segment));
}

/** Upcoming lineups that include a player who is now unavailable. */
export function planConflicts(game: Game): { playerId: PlayerId; segment: number }[] {
  const conflicts: { playerId: PlayerId; segment: number }[] = [];
  game.plan.forEach((lineup, segment) => {
    if (segment <= game.current) return;
    for (const slot of lineup) {
      if (!availableAt(game.statuses[slot.playerId], segment)) conflicts.push({ playerId: slot.playerId, segment });
    }
  });
  return conflicts;
}

function slotsFor(game: Game, team: Team): string[] {
  return game.rules.positionCoverage ? requiredSlots(team.requirement) : [];
}

function nameOf(roster: Player[], id: PlayerId): string {
  return displayPlayerName(
    roster.find((p) => p.id === id),
    'That player',
  );
}

/** Something a hand-picked swap breaks. Swaps are allowed anyway; the coach is warned first. */
export type SwapWarning = { kind: 'uncovered'; positions: PositionId[] } | { kind: 'rule'; warning: Warning };

export type SwapResult = { ok: true; game: Game; warnings: SwapWarning[] } | { ok: false; message: string };

function bestPositionOf(player: Player | undefined): PositionId | null {
  let best: PositionId | null = null;
  let bestSkill = 0;
  for (const [positionId, skill] of Object.entries(player?.skills ?? {})) {
    if ((skill ?? 0) > bestSkill) {
      best = positionId;
      bestSkill = skill ?? 0;
    }
  }
  return best;
}

/**
 * Replaces one player in a lineup. When the new five can still cover the
 * required positions, positions are reassigned as usual. When they can't, the
 * swap still happens (the coach decides), everyone keeps their position, and
 * the required positions left uncovered are reported.
 */
function swapInLineup(
  lineup: Lineup,
  outId: PlayerId,
  inId: PlayerId,
  game: Game,
  team: Team,
  roster: Player[],
): { lineup: Lineup; uncovered: PositionId[] } {
  const ids = lineup.map((s) => (s.playerId === outId ? inId : s.playerId));
  const players = toEnginePlayers(ids.map((id) => roster.find((p) => p.id === id)).filter((p): p is Player => !!p));
  const slots = slotsFor(game, team);
  const covered = players.length === ids.length && canCover(players, slots) ? assignPositions(players, slots) : null;
  if (covered) return { lineup: covered, uncovered: [] };

  // The incoming player takes the leaving player's position if they can play it.
  const leaving = lineup.find((s) => s.playerId === outId)!;
  const incoming = roster.find((p) => p.id === inId);
  const position =
    leaving.positionId !== null && incoming?.skills[leaving.positionId] !== undefined
      ? leaving.positionId
      : bestPositionOf(incoming);
  const next = lineup.map((s) => (s.playerId === outId ? { playerId: inId, positionId: position } : s));
  const uncovered = Object.entries(team.requirement)
    .filter(([positionId, count]) => next.filter((s) => s.positionId === positionId).length < (count ?? 0))
    .map(([positionId]) => positionId);
  return { lineup: next, uncovered };
}

function withEvent(game: Game, event: GameEvent): Game {
  return { ...game, events: [...game.events, event] };
}

/** Everything played so far, the current segment, and the rest of the plan. */
function timeline(game: Game): Lineup[] {
  return [...game.played, currentAsPlayed(game), ...game.plan.slice(game.current + 1)];
}

/** Identifies a warning so the same problem isn't reported as new. */
export function warningKey(warning: Warning): string {
  switch (warning.kind) {
    case 'equal-time':
      return `equal-time:${warning.spread}`;
    case 'bench-streak':
      return `bench:${warning.playerId}:${warning.startSegment}:${warning.length}`;
    case 'skill-stack':
      return `skill:${warning.segment}`;
  }
}

/** Scheduling rules (R1–R3) that a change breaks and that weren't already broken. */
function newRuleWarnings(before: Game, after: Game, roster: Player[]): Warning[] {
  const analyze = (game: Game) => {
    const lineups = timeline(game);
    return analyzePlan(lineups, {
      players: toEnginePlayers(roster.filter((p) => game.attending.includes(p.id))),
      rules: { ...game.rules, positionCoverage: false },
      unavailable: unavailableSegments(game, lineups.length),
    }).warnings;
  };
  const existing = new Set(analyze(before).map(warningKey));
  return analyze(after).filter((w) => !existing.has(warningKey(w)));
}

function swapWarnings(before: Game, after: Game, roster: Player[], uncovered: PositionId[]): SwapWarning[] {
  return [
    ...(before.rules.positionCoverage && uncovered.length > 0 ? [{ kind: 'uncovered' as const, positions: uncovered }] : []),
    ...newRuleWarnings(before, after, roster).map((warning) => ({ kind: 'rule' as const, warning })),
  ];
}

/**
 * Swap now (D4): replaces a player on the court during the current segment.
 * Only the player who finishes the segment on the court gets credit for it.
 * When `thenOut` is set (injured or leaving), the leaving player is also marked
 * out starting from the current segment so it isn't counted as sat. The swap is
 * returned with any rules it breaks, so the screen can warn before saving.
 */
export function swapNow(
  game: Game,
  team: Team,
  roster: Player[],
  outId: PlayerId,
  inId: PlayerId,
  options?: { thenOut?: boolean },
): SwapResult {
  const lineup = game.plan[game.current];
  if (game.status !== 'live' || !lineup) return { ok: false, message: 'The game is not in progress.' };
  if (!lineup.some((s) => s.playerId === outId)) return { ok: false, message: `${nameOf(roster, outId)} is not on the court.` };
  if (!benchFor(game, game.current).includes(inId)) {
    return { ok: false, message: `${nameOf(roster, inId)} is not available to come in.` };
  }
  const swapped = swapInLineup(lineup, outId, inId, game, team, roster);
  const plan = game.plan.map((l, i) => (i === game.current ? swapped.lineup : l));
  const playCards = reconcileGamePlayCards(game.playCards, game.plan, plan);
  let next = withEvent({ ...game, plan, subbedOut: [], playCards }, { kind: 'swap-now', segment: game.current, out: outId, in: inId });
  if (options?.thenOut) next = setStatus(next, outId, { kind: 'out', fromCurrent: true });
  return { ok: true, game: next, warnings: swapWarnings(game, next, roster, swapped.uncovered) };
}

/**
 * Changes who comes in at the next substitution (D4), with any rules it
 * breaks. Like a swap in the plan (G9), it is kept as locks, so a later
 * re-plan keeps the coach's pick (D6).
 */
export function swapNext(game: Game, team: Team, roster: Player[], outId: PlayerId, inId: PlayerId): SwapResult {
  const segment = game.current + 1;
  const lineup = game.plan[segment];
  if (game.status !== 'live' || !lineup) return { ok: false, message: 'There is no next lineup to change.' };
  if (!lineup.some((s) => s.playerId === outId)) {
    return { ok: false, message: `${nameOf(roster, outId)} is not in the next lineup.` };
  }
  if (!benchFor(game, segment).includes(inId)) {
    return { ok: false, message: `${nameOf(roster, inId)} is not available for the next lineup.` };
  }
  const swapped = swapInLineup(lineup, outId, inId, game, team, roster);
  const plan = game.plan.map((l, i) => (i === segment ? swapped.lineup : l));
  const playCards = reconcileGamePlayCards(game.playCards, game.plan, plan);
  const locks: Lock[] = [
    ...game.locks.filter((l) => !(l.segment === segment && (l.playerId === outId || l.playerId === inId))),
    { segment, playerId: inId, kind: 'in' },
    { segment, playerId: outId, kind: 'out' },
  ];
  const next = withEvent({ ...game, plan, locks, playCards }, { kind: 'swap-next', segment, out: outId, in: inId });
  return { ok: true, game: next, warnings: swapWarnings(game, next, roster, swapped.uncovered) };
}

/**
 * Sets or clears a player's status (D5). By default this takes effect from the
 * next segment; pass `fromCurrent: true` when an on-court player is subbed out
 * for injury/leaving so the current segment isn't counted as sat.
 */
export function setStatus(
  game: Game,
  playerId: PlayerId,
  change: { kind: 'out'; fromCurrent?: boolean } | { kind: 'resting'; segments: number } | null,
): Game {
  const from = change?.kind === 'out' && change.fromCurrent ? game.current : game.current + 1;
  const statuses = { ...game.statuses };
  let status: PlayerStatus | null = null;
  if (change === null) delete statuses[playerId];
  else {
    status = change.kind === 'out' ? { kind: 'out', from } : { kind: 'resting', from, until: from + change.segments };
    statuses[playerId] = status;
  }
  return withEvent({ ...game, statuses }, { kind: 'status', segment: game.current, playerId, status });
}

/** A player who wasn't marked attending arrives; they can play from the next segment (D5). */
export function markArrived(game: Game, playerId: PlayerId): Game {
  if (game.attending.includes(playerId)) return game;
  const status: PlayerStatus = { kind: 'arrived', at: game.current + 1 };
  return withEvent(
    { ...game, attending: [...game.attending, playerId], statuses: { ...game.statuses, [playerId]: status } },
    { kind: 'status', segment: game.current, playerId, status },
  );
}

/** Segments from `from` on whose players differ between two plans. */
export function changedSegments(before: Lineup[], after: Lineup[], from: number): number[] {
  const changed: number[] = [];
  for (let s = from; s < after.length; s++) {
    const a = new Set(before[s]?.map((x) => x.playerId));
    if (after[s]!.length !== a.size || after[s]!.some((x) => !a.has(x.playerId))) changed.push(s);
  }
  return changed;
}

export type ReplanResult =
  | {
      ok: true;
      game: Game;
      changed: number[];
      warnings: Warning[];
      /** Segments whose locks couldn't be kept, so they were dropped. */
      dropped: number[];
    }
  | { ok: false; message: string };

type LockError = Extract<GenerateError, { kind: 'too-many-locked-out' | 'too-many-locked-in' | 'locks-uncoverable' }>;

const isLockError = (error: GenerateError): error is LockError =>
  error.kind === 'too-many-locked-out' || error.kind === 'too-many-locked-in' || error.kind === 'locks-uncoverable';

/** The engine input shared by re-planning and overtime. */
function engineInput(game: Game, team: Team, roster: Player[], segmentCount: number) {
  const attending = roster.filter((p) => game.attending.includes(p.id));
  return {
    players: toEnginePlayers(attending),
    requirement: team.requirement,
    rules: game.rules,
    segmentCount,
    unavailable: unavailableSegments(game, segmentCount),
    locks: activeLocks(game, segmentCount),
  };
}

/** The current segment as it will be recorded: the 5 players on the court. */
function currentAsPlayed(game: Game): Lineup {
  return game.plan[game.current]!;
}

/**
 * Re-plan from here (D6): rebuilds every segment after the current one around
 * the current statuses, keeping played segments and the current lineup, and
 * changing as little as possible. Returns a preview; nothing is saved.
 *
 * Locks can't be changed on game day, so a segment whose locks no longer work
 * (say the player swapped in is now injured) has its locks dropped rather
 * than blocking the re-plan. The preview says which segments.
 */
export function replan(game: Game, team: Team, roster: Player[], seed?: number): ReplanResult {
  if (game.status !== 'live') return { ok: false, message: 'The game is not in progress.' };
  const input = {
    ...engineInput(game, team, roster, game.plan.length),
    fixed: [...game.played, currentAsPlayed(game)],
    previous: game.plan,
    seed,
  };
  const dropped: number[] = [];
  let result = generatePlan(input);
  while (!result.ok && isLockError(result.error) && !dropped.includes(result.error.segment)) {
    dropped.push(result.error.segment);
    result = generatePlan({ ...input, locks: input.locks.filter((l) => !dropped.includes(l.segment)) });
  }
  if (!result.ok) return { ok: false, message: describeError(result.error, game, team.positions) };

  // Keep the stored lineups for played and current segments exactly as they were.
  const plan = [...game.plan.slice(0, game.current + 1), ...result.plan.slice(game.current + 1)];
  const changed = changedSegments(game.plan, plan, game.current + 1);
  const locks = game.locks.filter((l) => !dropped.includes(l.segment));
  const playCards = reconcileGamePlayCards(game.playCards, game.plan, plan);
  const next = withEvent({ ...game, plan, locks, warnings: result.warnings, playCards }, {
    kind: 'replan',
    segment: game.current,
    changes: changed.length,
  });
  return { ok: true, game: next, changed, warnings: result.warnings, dropped };
}

/** Overtime / extra segments (D11): adds segments at the end, planned with the same rules. */
export function addSegments(game: Game, team: Team, roster: Player[], count = 1): ChangeResult {
  if (game.status !== 'live') return { ok: false, message: 'The game is not in progress.' };
  const result = generatePlan({
    ...engineInput(game, team, roster, game.plan.length + count),
    fixed: [...game.played, currentAsPlayed(game), ...game.plan.slice(game.current + 1)],
  });
  if (!result.ok) return { ok: false, message: describeError(result.error, game, team.positions) };
  const plan = [...game.plan, ...result.plan.slice(game.plan.length)];
  return {
    ok: true,
    game: withEvent({ ...game, plan, warnings: result.warnings }, { kind: 'overtime', segment: game.current, added: count }),
  };
}

/** Short description of a player's status for lists (D5); null when it no longer applies. */
export function statusLabel(status: PlayerStatus | undefined, game: Game): string | null {
  if (!status) return null;
  switch (status.kind) {
    case 'out':
      return 'Out for the game';
    case 'resting':
      return status.until > game.current
        ? `Resting until ${segmentLabel(game.format, status.until).text}`
        : null;
    case 'arrived':
      return status.at > game.current ? `Arrived, plays from ${segmentLabel(game.format, status.at).text}` : null;
  }
}

/** Plain-language text for a rule a swap breaks. */
export function describeSwapWarning(
  warning: SwapWarning,
  game: Game,
  positions: Position[],
  names: Map<string, string>,
): string {
  if (warning.kind === 'rule') return describeWarning(warning.warning, game, names);
  const list = warning.positions.map((id) => positions.find((p) => p.id === id)?.name ?? id).join(' and ');
  return `Nobody on the court is covering ${list}.`;
}

