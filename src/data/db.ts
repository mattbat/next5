import Dexie, { type EntityTable } from 'dexie';
import { isSegmentPlayCardKey, lineupKey, segmentPlayCardKey } from '../domain/playCards';
import type { Lineup } from '../engine';
import type { Drill, Game, LineupPlayCards, Player, Practice, Team } from './types';

/**
 * IndexedDB schema (REQUIREMENTS.md T6, T7). To change it, add a new
 * `version(n)` with an `upgrade()` migration; never edit an existing version.
 */
export class Next5Db extends Dexie {
  teams!: EntityTable<Team, 'id'>;
  players!: EntityTable<Player, 'id'>;
  games!: EntityTable<Game, 'id'>;
  drills!: EntityTable<Drill, 'id'>;
  practices!: EntityTable<Practice, 'id'>;

  constructor(name = 'next5') {
    super(name);
    this.version(1).stores({
      teams: 'id, name, archived',
      players: 'id, teamId',
      games: 'id, teamId, date, status',
    });
    // v2: game-day changes. Games gain subbedOut, statuses and events.
    this.version(2)
      .stores({})
      .upgrade((tx) =>
        tx
          .table('games')
          .toCollection()
          .modify((game: Partial<Game>) => upgradeGameV2(game)),
      );
    // v3: planning locks (G6).
    this.version(3)
      .stores({})
      .upgrade((tx) =>
        tx
          .table('games')
          .toCollection()
          .modify((game: Partial<Game>) => upgradeGameV3(game)),
      );
    // v4: practice planning (PR1–PR11). New tables only; existing data is unchanged.
    this.version(4).stores({
      drills: 'id, name',
      practices: 'id, teamId, date, status',
    });
    // v5: per-segment game play cards (PC1). Copies legacy lineupKey entries to matching segment keys.
    this.version(5)
      .stores({})
      .upgrade((tx) =>
        tx
          .table('games')
          .toCollection()
          .modify((game: Partial<Game>) => upgradeGameV5(game)),
      );
  }
}

/** Fills in the fields added in schema v2. Exported for tests. */
export function upgradeGameV2(game: Partial<Game>): void {
  game.subbedOut ??= [];
  game.statuses ??= {};
  game.events ??= [];
}

/** Fills in the fields added in schema v3. Exported for tests. */
export function upgradeGameV3(game: Partial<Game>): void {
  game.locks ??= [];
}

function migratePlayCardsMap(
  saved: Partial<{ [key: string]: LineupPlayCards }> | undefined,
  plan: Lineup[],
  played: Lineup[] = [],
): Partial<{ [key: string]: LineupPlayCards }> | undefined {
  if (!saved) return undefined;
  const entries = Object.entries(saved);
  if (entries.length === 0) return undefined;
  const hasLegacy = entries.some(([key]) => !isSegmentPlayCardKey(key));
  if (!hasLegacy) return saved;

  const next: Partial<{ [key: string]: LineupPlayCards }> = {};
  for (const [key, cards] of entries) {
    if (isSegmentPlayCardKey(key) && cards) next[key] = cards;
  }

  const safePlan = Array.isArray(plan) ? plan : [];
  const safePlayed = Array.isArray(played) ? played : [];
  const count = Math.max(safePlan.length, safePlayed.length);
  for (let i = 0; i < count; i++) {
    const segKey = segmentPlayCardKey(i);
    if (next[segKey]) continue;
    const playedLineup = safePlayed[i];
    const planLineup = safePlan[i];
    const match =
      (Array.isArray(playedLineup) && saved[lineupKey(playedLineup)]) ||
      (Array.isArray(planLineup) && saved[lineupKey(planLineup)]);
    if (match) next[segKey] = structuredClone(match);
  }

  return Object.keys(next).length > 0 ? next : undefined;
}

/**
 * Migrates legacy lineupKey-keyed playCards (e.g. "p1|p2|p3|p4|p5") to
 * per-segment keys ("seg:0", "seg:1", ...). Idempotent for already-migrated games.
 */
export function upgradeGameV5(game: Partial<Game>): void {
  if (game.playCards !== undefined) {
    const migrated = migratePlayCardsMap(game.playCards, game.plan ?? [], game.played ?? []);
    if (migrated) game.playCards = migrated;
    else delete game.playCards;
  }
  if (game.lastChange?.before?.playCards !== undefined) {
    const migrated = migratePlayCardsMap(game.lastChange.before.playCards, game.lastChange.before.plan ?? []);
    if (migrated) game.lastChange.before.playCards = migrated;
    else delete game.lastChange.before.playCards;
  }
}

export const db = new Next5Db();

/** Asks the browser not to evict our data under storage pressure (T6). */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
