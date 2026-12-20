import { COURT_SIZE, slotSkill, type Warning } from '../engine';
import type { Game, Player } from '../data/types';
import { activeLocks, segmentLabel } from './game';

export interface WarningSegmentRef {
  segment: number;
  label: string;
}

export interface BenchStreakItem {
  playerName: string;
  segment: number;
  segmentLabel: string;
  length: number;
  limit: number;
}

export type WarningGroup =
  | {
      kind: 'equal-time';
      summary: string;
      detail: string;
      cause: 'locks' | 'positions' | 'availability';
      lockedSegments: WarningSegmentRef[];
    }
  | {
      kind: 'bench-streak';
      summary: string;
      detail: string;
      items: BenchStreakItem[];
    }
  | {
      kind: 'skill-stack';
      summary: string;
      detail: string;
      /** True when the attending roster's skill ratings make meeting Balance skill unavoidable. */
      rosterUnavoidable: boolean;
      /** Flagged segments (sorted). */
      segments: WarningSegmentRef[];
      /** Flagged segments that currently have locks. */
      lockedSegments: WarningSegmentRef[];
      /** True when every segment in the plan is flagged. */
      allSegments: boolean;
    };

export interface WarningRollup {
  /** Number of raw engine warnings. */
  count: number;
  /** Compact one-line summary for the collapsed toggle bar. */
  headline: string;
  /** Deduplicated, grouped warning details shown when expanded. */
  groups: WarningGroup[];
}

/**
 * Under equal playing time (every attending player plays within 1 segment of
 * everyone else), the minimum combined appearances any `groupSize` players must
 * take across `segmentCount` segments with `attendingCount` players.
 */
function minEqualTimeAppearances(groupSize: number, attendingCount: number, segmentCount: number): number {
  if (groupSize <= 0 || attendingCount <= 0 || segmentCount <= 0) return 0;
  const totalSpots = COURT_SIZE * segmentCount;
  const lo = Math.floor(totalSpots / attendingCount);
  const extra = totalSpots % attendingCount;
  const base = attendingCount - extra;
  return groupSize * lo + Math.max(0, groupSize - base);
}

/**
 * Counts attending players whose skill level is fixed at Rising (all positions 1)
 * or Go-To (all positions 3), regardless of which position they are assigned.
 */
function fixedSkillCounts(attending: Player[]): { alwaysRising: number; alwaysGoTo: number } {
  let alwaysRising = 0;
  let alwaysGoTo = 0;
  for (const p of attending) {
    const levels = Object.values(p.skills).filter((v): v is 1 | 2 | 3 => v !== undefined);
    if (levels.length === 0) continue;
    if (levels.every((v) => v === 1)) alwaysRising++;
    if (levels.every((v) => v === 3)) alwaysGoTo++;
  }
  return { alwaysRising, alwaysGoTo };
}

function summarizeSkillStack(
  skillWarnings: Extract<Warning, { kind: 'skill-stack' }>[],
  game: Game,
  roster: Player[],
): WarningGroup & { kind: 'skill-stack' } {
  const byId = new Map(roster.map((p) => [p.id, p]));
  const total = game.plan.length;
  const uniqueSegments = [...new Set(skillWarnings.map((w) => w.segment))].sort((a, b) => a - b);
  const locks = activeLocks(game, total);
  const lockedSet = new Set(locks.map((l) => l.segment));

  let anyTooManyRising = false;
  let anyTooManyGoTo = false;
  let singleRising = 0;
  let singleGoTo = 0;

  for (const seg of uniqueSegments) {
    const lineup = game.plan[seg];
    if (!lineup) continue;
    let rising = 0;
    let goTo = 0;
    for (const slot of lineup) {
      const skill = slotSkill(byId.get(slot.playerId), slot.positionId);
      if (skill === 1) rising++;
      else if (skill === 3) goTo++;
    }
    if (rising > 1) anyTooManyRising = true;
    if (goTo > 2) anyTooManyGoTo = true;
    if (uniqueSegments.length === 1) {
      singleRising = rising;
      singleGoTo = goTo;
    }
  }

  const attending = roster.filter((p) => game.attending.includes(p.id));
  const n = attending.length;
  const { alwaysRising, alwaysGoTo } = fixedSkillCounts(attending);

  // Check if the attending roster mathematically forces Rising or Go-To stacking.
  // Only apply the equal-time bound when nobody has mid-game status absences
  // (mid-game absences change per-segment availability).
  const hasMidGameStatuses = Object.keys(game.statuses).length > 0;
  const equalTimeBoundApplies = game.rules.equalTime && !hasMidGameStatuses && total > 0;

  const risingImpossible =
    n >= COURT_SIZE &&
    (n - alwaysRising < COURT_SIZE - 1 ||
      (equalTimeBoundApplies && minEqualTimeAppearances(alwaysRising, n, total) > total));
  const goToImpossible =
    n >= COURT_SIZE &&
    (n - alwaysGoTo < COURT_SIZE - 2 ||
      (equalTimeBoundApplies && minEqualTimeAppearances(alwaysGoTo, n, total) > 2 * total));

  const risingByRoster = anyTooManyRising && risingImpossible;
  const goToByRoster = anyTooManyGoTo && goToImpossible;
  const rosterUnavoidable = risingByRoster || goToByRoster;

  const segments: WarningSegmentRef[] = uniqueSegments.map((segment) => ({
    segment,
    label: segmentLabel(game.format, segment).text,
  }));
  const lockedSegments = segments.filter((s) => lockedSet.has(s.segment));
  const allSegments = total > 0 && uniqueSegments.length >= total;

  const reasonTag =
    anyTooManyRising && anyTooManyGoTo
      ? '2+ Rising or 3+ Go-To players'
      : anyTooManyRising
        ? '2+ Rising players'
        : anyTooManyGoTo
          ? '3+ Go-To players'
          : null;

  let summary: string;
  if (segments.length === 1) {
    const segLabel = segments[0]!.label;
    if (singleRising > 1 && singleGoTo > 2) {
      summary = `${segLabel} has ${singleRising} Rising and ${singleGoTo} Go-To players.`;
    } else if (singleRising > 1) {
      summary = `${segLabel} has ${singleRising} Rising players.`;
    } else if (singleGoTo > 2) {
      summary = `${segLabel} has ${singleGoTo} Go-To players.`;
    } else {
      summary = `${segLabel} has an unbalanced mix of skill levels.`;
    }
  } else if (allSegments) {
    summary = `All ${segments.length} lineups have an unbalanced skill mix${reasonTag ? ` (${reasonTag})` : ''}.`;
  } else if (total > 0) {
    summary = `${segments.length} of ${total} lineups have an unbalanced skill mix${reasonTag ? ` (${reasonTag})` : ''}.`;
  } else {
    summary = `${segments.length} lineups have an unbalanced skill mix${reasonTag ? ` (${reasonTag})` : ''}.`;
  }

  const ruleNote = 'Balance skill aims for at most 1 Rising and 2 Go-To players per lineup.';
  let detail: string;
  if (rosterUnavoidable) {
    const rosterFact =
      risingByRoster && goToByRoster
        ? `With ${alwaysRising} Rising and ${alwaysGoTo} Go-To players out of ${n} attending`
        : risingByRoster
          ? `With ${alwaysRising} of ${n} attending players rated Rising`
          : `With ${alwaysGoTo} of ${n} attending players rated Go-To`;
    const constraint =
      (risingByRoster && n - alwaysRising < COURT_SIZE - 1) || (goToByRoster && n - alwaysGoTo < COURT_SIZE - 2)
        ? 'every lineup will exceed that target'
        : 'equal playing time makes that unavoidable';
    detail = `${ruleNote} ${rosterFact}, ${constraint} — next5 already spread them out as evenly as possible. Turn off Balance skill for this game, or adjust ratings relative to this team on the Roster tab.`;
  } else if (lockedSegments.length > 0) {
    const lockedList =
      lockedSegments.length <= 3
        ? lockedSegments.map((s) => s.label).join(', ')
        : `${lockedSegments.length} segments`;
    detail = `${ruleNote} Your locks in ${lockedList} may be forcing this. Tap a segment to unlock or swap a player, or turn off Balance skill.`;
  } else {
    detail = `${ruleNote} Position coverage or equal playing time took priority here. Try Shuffle, tap a segment to swap a player, or turn off Balance skill.`;
  }

  return {
    kind: 'skill-stack',
    summary,
    detail,
    rosterUnavoidable,
    segments,
    lockedSegments,
    allSegments,
  };
}

/**
 * Rolls up raw plan warnings into a compact headline + grouped, actionable
 * explanations so coaches aren't buried under stacked per-segment alerts.
 */
export function rollupWarnings(
  warnings: Warning[],
  game: Game,
  roster: Player[],
  names: Map<string, string>,
): WarningRollup {
  if (warnings.length === 0) return { count: 0, headline: '', groups: [] };

  const name = (id: string) => names.get(id) ?? 'Unknown player';
  const list = (ids: string[]) => ids.map(name).join(', ');

  const groups: WarningGroup[] = [];
  const headlineParts: string[] = [];

  const equalTime = warnings.find((w): w is Extract<Warning, { kind: 'equal-time' }> => w.kind === 'equal-time');
  if (equalTime) {
    const locks = activeLocks(game, game.plan.length);
    const lockedSegmentIds = [...new Set(locks.map((l) => l.segment))].sort((a, b) => a - b);
    const lockedSegments = lockedSegmentIds.map((segment) => ({
      segment,
      label: segmentLabel(game.format, segment).text,
    }));
    const cause: 'locks' | 'positions' | 'availability' =
      locks.length > 0 ? 'locks' : game.rules.positionCoverage ? 'positions' : 'availability';
    const detail =
      cause === 'locks'
        ? 'Your locks may be keeping it uneven. Unlock a player in a locked segment, or clear locks to rebalance.'
        : cause === 'positions'
          ? 'Only a few attending players cover a required position. Add position eligibility on the Roster tab, or lower the requirement in Team Settings.'
          : 'Players being out, resting or arriving late left fewer segments for some players.';
    groups.push({
      kind: 'equal-time',
      summary: `Playing time isn’t equal: ${list(equalTime.most)} play${equalTime.most.length === 1 ? 's' : ''} ${equalTime.spread} more segment${equalTime.spread === 1 ? '' : 's'} than ${list(equalTime.fewest)}.`,
      detail,
      cause,
      lockedSegments,
    });
    headlineParts.push('Uneven playing time');
  }

  const benchStreaks = warnings.filter(
    (w): w is Extract<Warning, { kind: 'bench-streak' }> => w.kind === 'bench-streak',
  );
  if (benchStreaks.length > 0) {
    const items: BenchStreakItem[] = benchStreaks.map((w) => ({
      playerName: name(w.playerId),
      segment: w.startSegment,
      segmentLabel: segmentLabel(game.format, w.startSegment).text,
      length: w.length,
      limit: w.limit,
    }));
    const hasLocks = activeLocks(game, game.plan.length).length > 0;
    const summary =
      items.length === 1
        ? `${items[0]!.playerName} sits ${items[0]!.length} segments in a row starting ${items[0]!.segmentLabel} (limit is ${items[0]!.limit}).`
        : `${items.length} players sit longer than the bench limit in a row.`;
    const detail = hasLocks
      ? 'Locks or position requirements may be holding players on the bench. Tap a segment to swap or unlock, or try Shuffle.'
      : 'Position coverage or equal playing time took priority here. Tap a segment to swap, or try Shuffle.';
    groups.push({ kind: 'bench-streak', summary, detail, items });
    headlineParts.push(items.length === 1 ? '1 long bench stretch' : `${items.length} long bench stretches`);
  }

  const skillStacks = warnings.filter(
    (w): w is Extract<Warning, { kind: 'skill-stack' }> => w.kind === 'skill-stack',
  );
  if (skillStacks.length > 0) {
    const group = summarizeSkillStack(skillStacks, game, roster);
    groups.push(group);
    headlineParts.push(
      group.segments.length === 1
        ? '1 unbalanced lineup'
        : group.allSegments
          ? `All ${group.segments.length} lineups unbalanced`
          : `${group.segments.length} unbalanced lineups`,
    );
  }

  return {
    count: warnings.length,
    headline: headlineParts.join(' · '),
    groups,
  };
}
