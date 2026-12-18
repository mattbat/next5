import { describe, expect, it } from 'vitest';
import { DEFAULT_POSITIONS, DEFAULT_RULES } from './defaults';
import type { Game, Player, Team } from './types';
import {
  LETTER_PAGE,
  buildGameOverviewPages,
  buildGameOverviewPdf,
  gameOverviewPdfName,
  resolveOverviewCards,
  segmentHeading,
} from './gameOverviewPdf';
import { computeStackPlan, defaultStackPositions, segmentPlayCardKey } from '../domain/playCards';
import type { Lineup } from '../engine';

const asText = async (blob: Blob) => new TextDecoder('latin1').decode(await blob.arrayBuffer());

const TEAM: Team = {
  id: 'team-1',
  name: '9U Comets',
  positions: DEFAULT_POSITIONS,
  requirement: { G: 1, F: 1, C: 1 },
  defaultFormat: { periodType: 'quarters', segmentsPerPeriod: 2 },
  defaultRules: DEFAULT_RULES,
  archived: false,
  createdAt: 1,
  updatedAt: 1,
};

const ROSTER: Player[] = [
  { id: 'p1', teamId: 'team-1', name: 'Avery Miller', number: '3', skills: { G: 3 }, active: true, createdAt: 1, updatedAt: 1 },
  { id: 'p2', teamId: 'team-1', name: 'Liam Kim', number: '7', skills: { G: 2, F: 2 }, active: true, createdAt: 1, updatedAt: 1 },
  { id: 'p3', teamId: 'team-1', name: 'Casey Reed', number: '10', skills: { C: 3 }, active: true, createdAt: 1, updatedAt: 1 },
  { id: 'p4', teamId: 'team-1', name: 'Devon Taylor', number: '12', skills: { F: 3 }, active: true, createdAt: 1, updatedAt: 1 },
  { id: 'p5', teamId: 'team-1', name: 'Maya Santos', number: '14', skills: { G: 3 }, active: true, createdAt: 1, updatedAt: 1 },
  { id: 'p6', teamId: 'team-1', name: 'Noah Brooks', number: '21', skills: { C: 2, F: 2 }, active: true, createdAt: 1, updatedAt: 1 },
  { id: 'p7', teamId: 'team-1', name: 'Jordan Park', number: '23', skills: { G: 2, F: 2 }, active: true, createdAt: 1, updatedAt: 1 },
  { id: 'p8', teamId: 'team-1', name: 'Kai Lopez', number: '30', skills: { F: 3 }, active: true, createdAt: 1, updatedAt: 1 },
];

const LINEUP_A: Lineup = [
  { playerId: 'p1', positionId: 'G' },
  { playerId: 'p5', positionId: 'G' },
  { playerId: 'p4', positionId: 'F' },
  { playerId: 'p8', positionId: 'F' },
  { playerId: 'p3', positionId: 'C' },
];

const LINEUP_B: Lineup = [
  { playerId: 'p2', positionId: 'G' },
  { playerId: 'p7', positionId: 'G' },
  { playerId: 'p4', positionId: 'F' },
  { playerId: 'p8', positionId: 'F' },
  { playerId: 'p6', positionId: 'C' },
];

const LINEUP_TWO_CENTERS: Lineup = [
  { playerId: 'p1', positionId: 'G' },
  { playerId: 'p2', positionId: 'G' },
  { playerId: 'p7', positionId: 'F' },
  { playerId: 'p3', positionId: 'C' },
  { playerId: 'p6', positionId: 'C' },
];

function makeGame(overrides: Partial<Game> = {}): Game {
  return {
    id: 'game-1',
    teamId: 'team-1',
    date: '2026-11-07',
    opponent: 'Hawks',
    attending: ROSTER.map((p) => p.id),
    format: { periodType: 'quarters', segmentsPerPeriod: 2 },
    rules: DEFAULT_RULES,
    plan: [LINEUP_A, LINEUP_B, LINEUP_TWO_CENTERS, LINEUP_B, LINEUP_A, LINEUP_TWO_CENTERS, LINEUP_A, LINEUP_B],
    warnings: [],
    seed: 1,
    status: 'planned',
    current: 0,
    played: [],
    subbedOut: [],
    statuses: {},
    events: [],
    locks: [],
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe('game overview 8.5x11 PDF', () => {
  it('formats uniform segment headings for quarters, halves, single-segment periods, and overtime', () => {
    const q2 = { periodType: 'quarters' as const, segmentsPerPeriod: 2 };
    expect(segmentHeading(q2, 0)).toBe('Q1 - 1');
    expect(segmentHeading(q2, 1)).toBe('Q1 - 2');
    expect(segmentHeading(q2, 7)).toBe('Q4 - 2');
    expect(segmentHeading(q2, 8)).toBe('OT1');

    const h2 = { periodType: 'halves' as const, segmentsPerPeriod: 2 };
    expect(segmentHeading(h2, 0)).toBe('H1 - 1');
    expect(segmentHeading(h2, 3)).toBe('H2 - 2');

    const q1 = { periodType: 'quarters' as const, segmentsPerPeriod: 1 };
    expect(segmentHeading(q1, 0)).toBe('Q1');
    expect(segmentHeading(q1, 3)).toBe('Q4');
  });

  it('names the file with team, optional opponent, and date', () => {
    expect(gameOverviewPdfName({ date: '2026-11-07', opponent: 'Hawks' }, { name: '9U Comets' })).toBe(
      '9U Comets vs Hawks 2026-11-07.pdf',
    );
    expect(gameOverviewPdfName({ date: '2026-11-07', opponent: '' }, { name: '9U Comets' })).toBe(
      '9U Comets 2026-11-07.pdf',
    );
    expect(gameOverviewPdfName({ date: '2026-11-07', opponent: 'A/B:C' }, { name: 'Team?' })).toBe(
      'Team vs ABC 2026-11-07.pdf',
    );
  });

  it('places Half 1 (Q1-1, Q1-2, Q2-1, Q2-2) on the top row and Half 2 (Q3-1, Q3-2, Q4-1, Q4-2) on the bottom row', () => {
    const pages = buildGameOverviewPages(makeGame(), TEAM, ROSTER);
    expect(pages).toHaveLength(1);
    expect(pages[0]!.map((p) => [p.col, p.row, p.segment.period, p.segment.heading])).toEqual([
      [0, 0, 'Q1', 'Q1 - 1'],
      [1, 0, 'Q1', 'Q1 - 2'],
      [2, 0, 'Q2', 'Q2 - 1'],
      [3, 0, 'Q2', 'Q2 - 2'],
      [0, 1, 'Q3', 'Q3 - 1'],
      [1, 1, 'Q3', 'Q3 - 2'],
      [2, 1, 'Q4', 'Q4 - 1'],
      [3, 1, 'Q4', 'Q4 - 2'],
    ]);
  });

  it('always prints 2-3 defense, 2-2-1 offense, and Stack (R), while keeping exact manual drag positions', () => {
    // Even with 2 centers (which defaults to 1-2-2 in the interactive deck), PDF forces 2-2-1
    const twoCenterCards = resolveOverviewCards(LINEUP_TWO_CENTERS);
    expect(twoCenterCards.defense.formation).toBe('2-3');
    expect(twoCenterCards.offense.formation).toBe('2-2-1');
    expect(twoCenterCards.stack.side).toBe('right');

    // Manual drag edits saved on 2-3, 2-2-1, and Stack (R) are kept verbatim
    const customDef = { x: 24.5, y: 61.5 };
    const customOff = { x: 77, y: 39 };
    const customStack = { x: 63, y: 8 };
    const kept = resolveOverviewCards(LINEUP_A, {
      defense: { formation: '2-3', positions: { p1: customDef } },
      offense: { formation: '2-2-1', positions: { p5: customOff } },
      stack: { side: 'right', positions: { p1: customStack, p3: { x: 63, y: 79.5 } } },
    });
    expect(kept.defense.positions.p1).toEqual(customDef);
    expect(kept.offense.positions.p5).toEqual(customOff);
    expect(kept.stack.positions.p1).toEqual(customStack);

    // Other saved defense/offense formations fall back cleanly to 2-3 and 2-2-1 defaults
    const forced = resolveOverviewCards(LINEUP_A, {
      defense: { formation: 'box-1', positions: { p1: { x: 50, y: 62 } } },
      offense: { formation: '1-2-2', positions: { p1: { x: 50, y: 66 } } },
    });
    expect(forced.defense.formation).toBe('2-3');
    expect(forced.offense.formation).toBe('2-2-1');
    expect(forced.defense.positions.p1).not.toEqual({ x: 50, y: 62 });
  });

  it('preserves custom stack order on Stack (R) even when saved on Left lane or Sideline', () => {
    // Reorder on left-sideline so p1 is inbounder and stack order is p8, p4, p5, p3
    const sidelineCustom = {
      p1: { x: 10, y: 75 },
      p8: { x: 27, y: 75 },
      p4: { x: 43.5, y: 75 },
      p5: { x: 60, y: 75 },
      p3: { x: 76.5, y: 75 },
    };
    const fromSideline = resolveOverviewCards(LINEUP_A, {
      stack: { side: 'left-sideline', positions: sidelineCustom },
    });
    expect(fromSideline.stack.side).toBe('right');
    const planFromSide = computeStackPlan(LINEUP_A, fromSideline.stack.positions, 'right');
    expect(planFromSide.inbounderId).toBe('p1');
    expect(planFromSide.moves.map((m) => m.playerId)).toEqual(['p8', 'p4', 'p5', 'p3']);

    // Custom Left lane stack mirrors onto Right lane preserving exact order
    const leftBase = defaultStackPositions(LINEUP_A, 'left');
    const leftCustom = { ...leftBase, p4: { x: 37, y: 7.5 }, p3: { x: 37, y: 84 } };
    const fromLeft = resolveOverviewCards(LINEUP_A, {
      stack: { side: 'left', positions: leftCustom },
    });
    const planFromLeft = computeStackPlan(LINEUP_A, fromLeft.stack.positions, 'right');
    expect(planFromLeft.inbounderId).toBe('p4');
    expect(fromLeft.stack.positions.p4!.x).toBe(63);
    expect(planFromLeft.moves.at(-1)!.playerId).toBe('p3');
  });

  it('generates a single US Letter portrait PDF for 8 segments (4Q x 2)', async () => {
    const blob = await buildGameOverviewPdf(makeGame(), TEAM, ROSTER);
    expect(blob.type).toBe('application/pdf');
    const text = await asText(blob);
    expect(text.startsWith('%PDF-')).toBe(true);
    expect([LETTER_PAGE.width, LETTER_PAGE.height]).toEqual([612, 792]);
    expect(text).toMatch(/\/MediaBox \[0 0 612\.0* 792\.0*\]/);
    expect((text.match(/\/Type \/Page\b/g) ?? []).length).toBe(1);
  });

  it('paginates cleanly onto multiple Letter portrait pages when a game has more than 8 segments', async () => {
    const game = makeGame({
      format: { periodType: 'quarters', segmentsPerPeriod: 3 },
      plan: Array.from({ length: 12 }, (_, i) => (i % 2 === 0 ? LINEUP_A : LINEUP_B)),
    });
    const pages = buildGameOverviewPages(game, TEAM, ROSTER);
    expect(pages).toHaveLength(2);
    expect(pages[0]).toHaveLength(8);
    expect(pages[1]).toHaveLength(4);

    const text = await asText(await buildGameOverviewPdf(game, TEAM, ROSTER));
    expect((text.match(/\/Type \/Page\b/g) ?? []).length).toBe(2);
  });

  it('renders cleanly with independent per-segment edits for identical five-player lineups and without an opponent', async () => {
    const game = makeGame({
      opponent: '',
      playCards: {
        // Segments 0 and 4 both have LINEUP_A, with different custom positions.
        [segmentPlayCardKey(0)]: {
          defense: { formation: '2-3', positions: { p1: { x: 50, y: 88 } } },
          offense: { formation: '2-2-1', positions: { p4: { x: 12, y: 20 } } },
          stack: { side: 'right-sideline', positions: {} },
        },
        [segmentPlayCardKey(4)]: {
          defense: { formation: '2-3', positions: { p1: { x: 25, y: 40 } } },
          offense: { formation: '2-2-1', positions: { p4: { x: 80, y: 60 } } },
        },
        [segmentPlayCardKey(1)]: {
          defense: { formation: 'box-1', positions: {} },
          stack: { side: 'left', positions: { p6: { x: 37, y: 8 } } },
        },
      },
    });
    const pages = buildGameOverviewPages(game, TEAM, ROSTER);
    const seg0 = pages[0]![0]!.segment;
    const seg4 = pages[0]![4]!.segment;
    expect(seg0.cards.defense.positions.p1).toEqual({ x: 50, y: 88 });
    expect(seg4.cards.defense.positions.p1).toEqual({ x: 25, y: 40 });
    expect(seg0.cards.offense.positions.p4).toEqual({ x: 12, y: 20 });
    expect(seg4.cards.offense.positions.p4).toEqual({ x: 80, y: 60 });
    // Segment 6 also has LINEUP_A with no custom edits — gets default spacing, not seg:0's edits.
    const seg6 = pages[0]![6]!.segment;
    expect(seg6.cards.defense.positions.p1).not.toEqual({ x: 50, y: 88 });

    const blob = await buildGameOverviewPdf(game, TEAM, ROSTER);
    expect(blob.size).toBeGreaterThan(2000);
  });
});
