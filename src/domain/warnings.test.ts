import { describe, expect, it } from 'vitest';
import { DEFAULT_POSITIONS, DEFAULT_RULES } from '../data/defaults';
import type { Game, Player, Team } from '../data/types';
import { planGame } from './game';
import { rollupWarnings } from './warnings';

const team: Team = {
  id: 't',
  name: 'Team',
  positions: DEFAULT_POSITIONS,
  requirement: { G: 2 },
  defaultFormat: { periodType: 'quarters', segmentsPerPeriod: 2 },
  defaultRules: { ...DEFAULT_RULES, balanceSkill: true },
  archived: false,
  createdAt: 0,
  updatedAt: 0,
};

function makeRoster(skillsList: Player['skills'][]): Player[] {
  return skillsList.map((skills, i) => ({
    id: `p${i + 1}`,
    teamId: 't',
    name: `Player ${i + 1}`,
    number: String(i + 1),
    skills,
    active: true,
    createdAt: 0,
    updatedAt: 0,
  }));
}

function makeGame(roster: Player[], overrides: Partial<Game> = {}): Game {
  return {
    id: 'g',
    teamId: 't',
    date: '2026-11-07',
    opponent: '',
    attending: roster.map((p) => p.id),
    format: { periodType: 'quarters', segmentsPerPeriod: 2 },
    rules: { ...DEFAULT_RULES, balanceSkill: true },
    plan: [],
    warnings: [],
    seed: 1,
    status: 'planned',
    current: 0,
    played: [],
    subbedOut: [],
    statuses: {},
    events: [],
    locks: [],
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

describe('rollupWarnings', () => {
  it('returns an empty rollup when there are no warnings', () => {
    const roster = makeRoster(Array.from({ length: 8 }, () => ({ G: 2, F: 2 })));
    const game = makeGame(roster);
    expect(rollupWarnings([], game, roster, new Map())).toEqual({ count: 0, headline: '', groups: [] });
  });

  it('rolls up 8 skill-stack warnings from an unbalanced Rising-heavy roster into one unavoidable group', () => {
    // 8 players, 5 always Rising -> only 3 non-Rising exist, so every lineup has 2+ Rising.
    const roster = makeRoster([
      { G: 1 },
      { G: 1 },
      { F: 1 },
      { F: 1 },
      { F: 1 },
      { G: 2 },
      { G: 2 },
      { F: 2 },
    ]);
    const base = makeGame(roster);
    const outcome = planGame(base, team, roster);
    if (!outcome.ok) throw new Error('plan failed');
    const game = { ...base, plan: outcome.plan, warnings: outcome.warnings };
    const names = new Map(roster.map((p) => [p.id, p.name]));

    const rollup = rollupWarnings(game.warnings, game, roster, names);
    expect(rollup.count).toBe(8);
    expect(rollup.headline).toBe('All 8 lineups unbalanced');
    expect(rollup.groups).toHaveLength(1);

    const group = rollup.groups[0]!;
    expect(group.kind).toBe('skill-stack');
    if (group.kind !== 'skill-stack') return;
    expect(group.rosterUnavoidable).toBe(true);
    expect(group.allSegments).toBe(true);
    expect(group.summary).toMatch(/All 8 lineups have an unbalanced skill mix \(2\+ Rising players\)/);
    expect(group.detail).toMatch(/5 of 8 attending players rated Rising/);
    expect(group.detail).toMatch(/every lineup will exceed that target/);
  });

  it('recognizes equal-time unavoidability when some lineups can still be balanced', () => {
    // 8 players, 3 always Rising -> 3 * 5 = 15 Rising spots across 8 segments (unavoidable under equal time).
    const roster = makeRoster([
      { G: 1 },
      { G: 1 },
      { F: 1 },
      { G: 2 },
      { G: 2 },
      { F: 2 },
      { F: 2 },
      { F: 2 },
    ]);
    const base = makeGame(roster);
    const outcome = planGame(base, team, roster);
    if (!outcome.ok) throw new Error('plan failed');
    const game = { ...base, plan: outcome.plan, warnings: outcome.warnings };
    const names = new Map(roster.map((p) => [p.id, p.name]));

    const rollup = rollupWarnings(game.warnings, game, roster, names);
    const group = rollup.groups[0]!;
    expect(group.kind).toBe('skill-stack');
    if (group.kind !== 'skill-stack') return;
    expect(group.rosterUnavoidable).toBe(true);
    expect(group.detail).toMatch(/3 of 8 attending players rated Rising/);
    expect(group.detail).toMatch(/equal playing time makes that unavoidable/);
  });

  it('identifies Go-To heavy rosters as unavoidable', () => {
    // 8 players, 5 always Go-To -> every segment has 3+ Go-To.
    const roster = makeRoster([
      { G: 3 },
      { G: 3 },
      { G: 3 },
      { F: 3 },
      { F: 3 },
      { G: 2 },
      { F: 2 },
      { F: 2 },
    ]);
    const base = makeGame(roster);
    const outcome = planGame(base, team, roster);
    if (!outcome.ok) throw new Error('plan failed');
    const game = { ...base, plan: outcome.plan, warnings: outcome.warnings };
    const names = new Map(roster.map((p) => [p.id, p.name]));

    const rollup = rollupWarnings(game.warnings, game, roster, names);
    const group = rollup.groups[0]!;
    expect(group.kind).toBe('skill-stack');
    if (group.kind !== 'skill-stack') return;
    expect(group.rosterUnavoidable).toBe(true);
    expect(group.summary).toMatch(/3\+ Go-To players/);
    expect(group.detail).toMatch(/5 of 8 attending players rated Go-To/);
  });

  it('identifies lock-caused skill stacking as actionable rather than roster-unavoidable', () => {
    // 10 players, only 2 Rising -> easily balanceable (1 Rising per segment),
    // unless both Rising players are locked into Q1 · 1 of 2.
    const roster = makeRoster([
      { G: 1 },
      { F: 1 },
      { G: 2 },
      { G: 2 },
      { G: 2 },
      { F: 2 },
      { F: 2 },
      { F: 2 },
      { C: 2 },
      { C: 2 },
    ]);
    const base = makeGame(roster, {
      locks: [
        { segment: 0, playerId: 'p1', kind: 'in' },
        { segment: 0, playerId: 'p2', kind: 'in' },
      ],
    });
    const outcome = planGame(base, team, roster);
    if (!outcome.ok) throw new Error('plan failed');
    const game = { ...base, plan: outcome.plan, warnings: outcome.warnings };
    const names = new Map(roster.map((p) => [p.id, p.name]));

    const rollup = rollupWarnings(game.warnings, game, roster, names);
    expect(rollup.headline).toMatch(/unbalanced lineup/);
    const group = rollup.groups[0]!;
    expect(group.kind).toBe('skill-stack');
    if (group.kind !== 'skill-stack') return;
    expect(group.rosterUnavoidable).toBe(false);
    expect(group.lockedSegments).toEqual([{ segment: 0, label: 'Q1 · 1 of 2' }]);
    expect(group.detail).toMatch(/Your locks in Q1 · 1 of 2 may be forcing this/);

    // Single flagged segment names its exact count.
    const single = rollupWarnings([{ kind: 'skill-stack', segment: 0 }], game, roster, names);
    expect(single.headline).toBe('1 unbalanced lineup');
    expect(single.groups[0]!.summary).toBe('Q1 · 1 of 2 has 2 Rising players.');
  });

  it('combines equal-time, bench-streak and skill-stack warnings into one headline and ordered groups', () => {
    const roster = makeRoster(Array.from({ length: 8 }, () => ({ G: 2, F: 2 })));
    const plan = Array.from({ length: 8 }, () =>
      roster.slice(0, 5).map((p) => ({ playerId: p.id, positionId: 'G' })),
    );
    const game = makeGame(roster, {
      plan,
      locks: [{ segment: 2, playerId: 'p1', kind: 'in' }],
    });
    const names = new Map([
      ['p1', 'Ava'],
      ['p2', 'Bo'],
      ['p3', 'Cam'],
    ]);
    const rollup = rollupWarnings(
      [
        { kind: 'equal-time', most: ['p1'], fewest: ['p2'], spread: 2 },
        { kind: 'bench-streak', playerId: 'p2', startSegment: 0, length: 2, limit: 1 },
        { kind: 'bench-streak', playerId: 'p3', startSegment: 3, length: 2, limit: 1 },
        { kind: 'skill-stack', segment: 1 },
      ],
      game,
      roster,
      names,
    );

    expect(rollup.count).toBe(4);
    expect(rollup.headline).toBe('Uneven playing time · 2 long bench stretches · 1 unbalanced lineup');
    expect(rollup.groups.map((g) => g.kind)).toEqual(['equal-time', 'bench-streak', 'skill-stack']);
    const eq = rollup.groups[0]!;
    if (eq.kind === 'equal-time') {
      expect(eq.cause).toBe('locks');
      expect(eq.lockedSegments).toEqual([{ segment: 2, label: 'Q2 · 1 of 2' }]);
    }
    const bench = rollup.groups[1]!;
    if (bench.kind === 'bench-streak') {
      expect(bench.items).toHaveLength(2);
    }
  });
});
