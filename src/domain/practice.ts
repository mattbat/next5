import { DEFAULT_ALWAYS_BRING } from '../data/starterDrills';
import type { Drill, Player, Practice, PracticeBlock, Station, StationGroup, Team } from '../data/types';
import { formatGameDate } from './game';
import { shortPlayerName } from './playerName';

/**
 * Practice planning (REQUIREMENTS.md PR1–PR11): totals, equipment,
 * scrimmage teams, the run timer, season stats and the shared texts. Pure:
 * screens save the results through src/data/repo.ts.
 */

export type DrillIndex = Map<string, Drill>;

export const indexDrills = (drills: Drill[]): DrillIndex => new Map(drills.map((d) => [d.id, d]));

/** A station's drill name, even if the drill has since been deleted. */
export const drillName = (drills: DrillIndex, id: string): string => drills.get(id)?.name ?? 'Deleted drill';

/** The blocks that will run (or ran): not skipped. */
export const activeBlocks = (practice: Pick<Practice, 'blocks'>): PracticeBlock[] => practice.blocks.filter((b) => !b.skipped);

/** Planned minutes, not counting skipped blocks (PR4). */
export function plannedMinutes(practice: Pick<Practice, 'blocks'>): number {
  return activeBlocks(practice).reduce((sum, b) => sum + b.minutes, 0);
}

/** What the projection reads: the run state, plus the start time and when Start was tapped for time-of-day pace. */
type Timing = Pick<Practice, 'blocks' | 'status' | 'current' | 'clock'> & Partial<Pick<Practice, 'startedAt' | 'date' | 'time'>>;

/** The planned start ("18:00" on the practice's date), in ms, or null if no time is set. */
function plannedStart(practice: Partial<Pick<Practice, 'date' | 'time'>>): number | null {
  const [h, m] = (practice.time ?? '').split(':').map(Number);
  const [y, mo, d] = (practice.date ?? '').split('-').map(Number);
  if (!practice.time || h === undefined || m === undefined || !y || !mo || !d) return null;
  return new Date(y, mo - 1, d, h, m).getTime();
}

/**
 * When the practice's time counts from (ms), for pace by the time of day
 * (PR7d): the planned start time, as a gym booking is, if Start was tapped
 * within an hour of it; otherwise when Start was tapped. Null before Start
 * was ever recorded.
 */
export function practiceStart(practice: Partial<Pick<Practice, 'startedAt' | 'date' | 'time'>>): number | null {
  if (practice.startedAt === undefined) return null;
  const planned = plannedStart(practice);
  return planned !== null && Math.abs(practice.startedAt - planned) <= 60 * 60_000 ? planned : practice.startedAt;
}

/**
 * When each block ends, in minutes from the start of practice; null for a
 * skipped block (PR4a). Before practice it's the plan. While it runs, it goes
 * by the time of day (PR7d): the current block ends now plus whatever is
 * left of it, so paused time and a late start count, and the rest follow as
 * planned. Finished blocks count for how long they really took. (Practices
 * started before the start time was kept go by the clock alone.)
 */
export function blockEnds(practice: Timing, now: number): (number | null)[] {
  const start = practice.status === 'live' ? practiceStart(practice) : null;
  let at = 0;
  return practice.blocks.map((b, i) => {
    if (practice.status !== 'planned' && i < practice.current) {
      if (b.actualSeconds === undefined) return null;
      at += b.actualSeconds / 60;
      return at;
    }
    if (b.skipped) return null;
    const running = practice.status === 'live' && i === practice.current;
    if (running && start !== null) {
      at = (now - start + Math.max(0, remainingMs(practice, now))) / 60_000;
      return at;
    }
    at += running ? Math.max(b.minutes, elapsedMs(practice.clock, now) / 60_000) : b.minutes;
    return at;
  });
}

/**
 * The blocks that won't finish within the practice's target length (PR4a),
 * with how far past it each ends, in whole minutes (at least 1).
 */
export function lateBlocks(practice: Timing & Pick<Practice, 'length'>, now: number): Map<string, number> {
  const late = new Map<string, number>();
  if (practice.status === 'done') return late;
  blockEnds(practice, now).forEach((end, i) => {
    if (end !== null && end > practice.length + 0.01 && (practice.status === 'planned' || i >= practice.current)) {
      late.set(practice.blocks[i]!.id, Math.max(1, Math.ceil(end - practice.length - 0.01)));
    }
  });
  return late;
}

/** Whether practice is set to finish before, after or on its target length (PR7d). */
export interface Pace {
  state: 'ahead' | 'behind' | 'onTime';
  /** Whole minutes ahead or behind; 0 when on time. */
  minutes: number;
  /** When practice should end (ms): its start plus its length; null before Start. */
  deadline: number | null;
}

/**
 * How far ahead of or behind its target length practice will finish at this
 * pace (PR7d), from the same projection as the late warning (`blockEnds`),
 * by the time of day: a late start and paused time count. Behind rounds up
 * (so it matches the late warning) and ahead rounds down; on time is less
 * than a minute to spare.
 */
export function practicePace(practice: Timing & Pick<Practice, 'length'>, now: number): Pace {
  const ends = blockEnds(practice, now).filter((e): e is number => e !== null);
  const finish = ends.length > 0 ? Math.max(...ends) : 0;
  const spare = practice.length - finish;
  const start = practice.status === 'live' ? practiceStart(practice) : null;
  const deadline = start === null ? null : start + practice.length * 60_000;
  // Rounded the cautious way, for a gym booked to a set time: behind rounds
  // up, exactly as the late warning does, and ahead rounds down.
  if (spare < -0.01) return { state: 'behind', minutes: Math.max(1, Math.ceil(-spare - 0.01)), deadline };
  const ahead = Math.floor(spare + 0.01);
  return ahead >= 1 ? { state: 'ahead', minutes: ahead, deadline } : { state: 'onTime', minutes: 0, deadline };
}

/** True when any drill still in the plan needs the full court (PR4). */
export function needsFullCourt(practice: Pick<Practice, 'blocks'>, drills: DrillIndex): boolean {
  return activeBlocks(practice).some((b) => b.stations.some((s) => drills.get(s.drillId)?.court === 'full'));
}

/** The team's always-bring list (PR6), or the defaults if it was never set. */
export const alwaysBring = (team: Pick<Team, 'alwaysBring'>): string[] => team.alwaysBring ?? DEFAULT_ALWAYS_BRING;

export interface EquipmentItem {
  item: string;
  /** Drills that need it, with how many if the drill says, e.g. "Closeouts (3–4)"; empty for always-bring items. */
  for: string[];
}

/** Words that name the same thing on a checklist. */
const SAME_ITEM: Record<string, string> = {
  ball: 'basketball',
  bball: 'basketball',
  pinny: 'pinnie',
  bib: 'pinnie',
  'practice pinnie': 'pinnie',
  'practice jersey': 'pinnie',
  'water bottle': 'water',
};

/**
 * Splits an equipment line into what it is and how many (PR6):
 * "3–4 balls" → ball, "3–4"; "A ball for every two players" → ball, "1 per 2 players";
 * "Practice pinnies" → practice pinnie.
 */
export function parseEquipment(text: string): { key: string; name: string; amount: string } {
  let name = text.trim();
  let amount = '';
  // An amount in brackets at the end: "Balls (1 per 2 players)", "Cones (6)".
  // Rewritten as "1 Balls per 2 players" and "6 Cones", which the rules below read.
  const bracket = /\s*\(\s*(a|an|one|\d+(?:\s*[–-]\s*\d+)?)(\s+[^)]*?)?\s*\)$/i.exec(name);
  if (bracket) name = `${bracket[1]} ${name.slice(0, bracket.index)}${bracket[2] ?? ''}`;
  const count = /^(a|an|one|\d+(?:\s*[–-]\s*\d+)?)\s+/i.exec(name);
  if (count) {
    const n = count[1]!.toLowerCase();
    amount = n === 'a' || n === 'an' || n === 'one' ? '1' : count[1]!.replace(/\s/g, '');
    name = name.slice(count[0].length);
  }
  const per = /\s+(?:for each|for every|per)\s+(.+)$/i.exec(name);
  if (per) {
    const who = per[1]!.replace(/^(?:one|1)\s+/i, '').replace(/^two\s+/i, '2 ');
    amount = `${amount || '1'} per ${who}`;
    name = name.slice(0, per.index);
  }
  const singular = (word: string) =>
    /ies$/i.test(word) ? word.slice(0, -3) + (/pinnies$/i.test(word) ? 'ie' : 'y') : /[^s]s$/i.test(word) && word.length > 3 ? word.slice(0, -1) : word;
  const words = name.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length > 0) words[words.length - 1] = singular(words[words.length - 1]!);
  const base = words.join(' ');
  const last = words[words.length - 1] ?? '';
  const key = SAME_ITEM[base] ?? (SAME_ITEM[last] ? [...words.slice(0, -1), SAME_ITEM[last]].join(' ') : base);
  return { key, name: name.charAt(0).toUpperCase() + name.slice(1), amount };
}

/**
 * One checklist for a practice (PR6): the team's always-bring items, then
 * what the drills still in the plan need. The same thing is listed once
 * however it's written ("Basketballs", "3–4 balls", "A ball for each
 * player"), with each drill's amount next to its name.
 */
export function equipmentList(practice: Pick<Practice, 'blocks'>, drills: DrillIndex, always: string[]): EquipmentItem[] {
  const items = new Map<string, EquipmentItem>();
  const add = (item: string, drill?: string) => {
    if (!item.trim()) return;
    const { key, name, amount } = parseEquipment(item);
    const entry = items.get(key) ?? { item: name, for: [] };
    if (drill) {
      const label = amount ? `${drill} (${amount})` : drill;
      if (!entry.for.includes(label)) entry.for.push(label);
    }
    items.set(key, entry);
  };
  for (const item of always) add(item);
  for (const block of activeBlocks(practice)) {
    for (const station of block.stations) {
      const drill = drills.get(station.drillId);
      for (const item of drill?.equipment ?? []) add(item, drill!.name);
    }
  }
  return [...items.values()];
}

// Scrimmage teams (PR5)

export type Split = { A: string[]; B: string[] };

/** A player's rating for balancing: their best skill level (P3), or 1 with none. */
export function skillOf(player: Pick<Player, 'skills'>): number {
  const levels = Object.values(player.skills).filter((v): v is 1 | 2 | 3 => v !== undefined);
  return levels.length > 0 ? Math.max(...levels) : 1;
}

/** The position a player is best at, for spreading positions across teams. */
function mainPosition(player: Pick<Player, 'skills'>): string | null {
  let best: string | null = null;
  let level = 0;
  for (const [position, skill] of Object.entries(player.skills)) {
    if (skill !== undefined && skill > level) {
      best = position;
      level = skill;
    }
  }
  return best;
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

/**
 * Splits players into teams A and B (PR5) whose sizes differ by at most one.
 * - balanced: strongest first, each to the team with the lower total skill;
 *   on a tie, to the team with fewer players at their main position. Within
 *   a skill level, players are grouped by position, so two Go-To guards land
 *   on different teams. Otherwise the order is shuffled, so splitting again
 *   can give new teams.
 * - random: a shuffle, dealt out in turn.
 */
export function splitTeams(players: Pick<Player, 'id' | 'skills'>[], mode: 'balanced' | 'random', random = Math.random): Split {
  const shuffled = shuffle(players, random);
  const split: Split = { A: [], B: [] };
  if (mode === 'random') {
    shuffled.forEach((p, i) => (i % 2 === 0 ? split.A : split.B).push(p.id));
    return split;
  }
  const cap = Math.ceil(players.length / 2);
  const total = { A: 0, B: 0 };
  const positions = { A: new Map<string, number>(), B: new Map<string, number>() };
  const order = [...shuffled].sort(
    (a, b) => skillOf(b) - skillOf(a) || (mainPosition(a) ?? '~').localeCompare(mainPosition(b) ?? '~'),
  );
  for (const player of order) {
    const position = mainPosition(player);
    const atPosition = (team: 'A' | 'B') => (position ? (positions[team].get(position) ?? 0) : 0);
    let team: 'A' | 'B';
    if (split.A.length >= cap) team = 'B';
    else if (split.B.length >= cap) team = 'A';
    else if (total.A !== total.B) team = total.A < total.B ? 'A' : 'B';
    else if (atPosition('A') !== atPosition('B')) team = atPosition('A') < atPosition('B') ? 'A' : 'B';
    else team = split.A.length <= split.B.length ? 'A' : 'B';
    split[team].push(player.id);
    total[team] += skillOf(player);
    if (position) positions[team].set(position, atPosition(team) + 1);
  }
  return split;
}

/** Moves a player to the other team, or onto team A if they weren't on one. */
export function movePlayer(split: Split, playerId: string): Split {
  if (split.A.includes(playerId)) return { A: split.A.filter((id) => id !== playerId), B: [...split.B, playerId] };
  if (split.B.includes(playerId)) return { A: [...split.A, playerId], B: split.B.filter((id) => id !== playerId) };
  return { A: [...split.A, playerId], B: split.B };
}

/** Total skill of a team, to show how even the split is. */
export function teamSkill(ids: string[], players: Pick<Player, 'id' | 'skills'>[]): number {
  const byId = new Map(players.map((p) => [p.id, p]));
  return ids.reduce((sum, id) => sum + (byId.has(id) ? skillOf(byId.get(id)!) : 0), 0);
}

// Running a practice (PR7)

/** Milliseconds on the current block's clock. */
export function elapsedMs(clock: Practice['clock'], now: number): number {
  return clock.elapsed + (clock.startedAt === null ? 0 : Math.max(0, now - clock.startedAt));
}

/** Milliseconds left on the current block; negative once it runs over. */
export function remainingMs(practice: Pick<Practice, 'blocks' | 'current' | 'clock'>, now: number): number {
  const block = practice.blocks[practice.current];
  return (block?.minutes ?? 0) * 60_000 - elapsedMs(practice.clock, now);
}

/** "4:05", or "-0:30" once over time. */
export function formatClock(ms: number): string {
  const over = ms < 0;
  const seconds = over ? Math.ceil(-ms / 1000) : Math.ceil(ms / 1000);
  const text = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return over ? `-${text}` : text;
}

const nextActive = (blocks: PracticeBlock[], after: number) => blocks.findIndex((b, i) => i > after && !b.skipped);

type RunState = Pick<Practice, 'blocks' | 'current' | 'clock' | 'status'>;

/** Starts the practice on its first block that isn't skipped, or null if every block is. */
export function startPractice(practice: Pick<Practice, 'blocks'>, now: number): (RunState & Pick<Practice, 'startedAt'>) | null {
  const first = nextActive(practice.blocks, -1);
  if (first === -1) return null;
  return { blocks: practice.blocks, status: 'live', current: first, clock: { startedAt: now, elapsed: 0 }, startedAt: now };
}

export function pauseClock(practice: Pick<Practice, 'clock'>, now: number): Pick<Practice, 'clock'> {
  return { clock: { startedAt: null, elapsed: elapsedMs(practice.clock, now) } };
}

export function resumeClock(practice: Pick<Practice, 'clock'>, now: number): Pick<Practice, 'clock'> {
  return practice.clock.startedAt === null ? { clock: { startedAt: now, elapsed: practice.clock.elapsed } } : { clock: practice.clock };
}

// Rotating stations (PR4b)

/** How many rotations a block has: one per station when the groups rotate, else 1. */
export const rotationCount = (block: Pick<PracticeBlock, 'stations' | 'rotate'>): number =>
  block.rotate && block.stations.length > 1 ? block.stations.length : 1;

/**
 * When each rotation ends, in ms from the start of the block. The planned
 * time is split evenly, to the second; a minute added with +1 min goes only
 * to the rotation it was added in. The last one ends with the block.
 */
export function rotationEnds(block: Pick<PracticeBlock, 'minutes' | 'stations' | 'rotate' | 'added'>): number[] {
  const count = rotationCount(block);
  const added = Array.from({ length: count }, (_, i) => (count > 1 ? (block.added?.[i] ?? 0) : 0));
  const extra = added.reduce((sum, m) => sum + m, 0);
  const share = (Math.max(0, block.minutes - extra) * 60) / count;
  const ends: number[] = [];
  let addedSoFar = 0;
  for (let i = 0; i < count; i++) {
    addedSoFar += added[i]!;
    ends.push(i === count - 1 ? block.minutes * 60_000 : (Math.round(share * (i + 1)) + addedSoFar * 60) * 1000);
  }
  return ends;
}

export interface RotationNow {
  /** 0-based; stays on the last rotation once the block runs over. */
  index: number;
  count: number;
  /** Ms until this rotation ends; negative once the block runs over. */
  remaining: number;
}

/** Which rotation is running `elapsed` ms into the block. */
export function rotationAt(block: Pick<PracticeBlock, 'minutes' | 'stations' | 'rotate' | 'added'>, elapsed: number): RotationNow {
  const ends = rotationEnds(block);
  const found = ends.findIndex((end) => elapsed < end);
  const index = found === -1 ? ends.length - 1 : found;
  return { index, count: ends.length, remaining: ends[index]! - elapsed };
}

/**
 * The station whose group is at `station` during rotation `rotation`. The
 * groups as planned are where everyone starts; at each rotation every group
 * (its team or hand-picked players) moves on to the next station, and from
 * the last back to the first.
 */
export function groupFrom(block: Pick<PracticeBlock, 'stations' | 'rotate'>, station: number, rotation: number): Station {
  const count = rotationCount(block);
  const from = count > 1 ? (((station - rotation) % count) + count) % count : station;
  return block.stations[from]!;
}

/** "4:00", "3:20": one rotation's length. */
export function rotationLength(block: Pick<PracticeBlock, 'minutes' | 'stations' | 'rotate'>): string {
  return formatClock(rotationEnds({ ...block, added: undefined })[0]!);
}

/**
 * Adds a minute to the current block. When its groups rotate, the minute
 * goes to the rotation running now; the others keep their time.
 */
export function addMinute(practice: Pick<Practice, 'blocks' | 'current' | 'clock'>, now: number): Pick<Practice, 'blocks'> {
  return {
    blocks: practice.blocks.map((b, i) => {
      if (i !== practice.current) return b;
      const count = rotationCount(b);
      if (count === 1) return { ...b, minutes: b.minutes + 1 };
      const { index } = rotationAt(b, elapsedMs(practice.clock, now));
      const added = Array.from({ length: count }, (_, k) => (b.added?.[k] ?? 0) + (k === index ? 1 : 0));
      return { ...b, minutes: b.minutes + 1, added };
    }),
  };
}

/** Moves on from the current block, which is recorded as run or skipped; ends after the last. */
function advance(practice: RunState, now: number, skip: boolean): RunState {
  const seconds = Math.round(elapsedMs(practice.clock, now) / 1000);
  const blocks = practice.blocks.map((b, i) =>
    i !== practice.current ? b : skip ? { ...b, skipped: true, actualSeconds: undefined } : { ...b, actualSeconds: seconds },
  );
  const next = nextActive(blocks, practice.current);
  if (next === -1) return { blocks, status: 'done', current: practice.current, clock: { startedAt: null, elapsed: 0 } };
  return { blocks, status: 'live', current: next, clock: { startedAt: now, elapsed: 0 } };
}

/** Next: records how long the current block took and starts the next one. */
export const nextBlock = (practice: RunState, now: number): RunState => advance(practice, now, false);

/** Skip: the current block didn't happen; start the next one. */
export const skipBlock = (practice: RunState, now: number): RunState => advance(practice, now, true);

/**
 * Ends the practice now: the current block counts for the time it ran (if
 * any), and blocks not reached are marked skipped so stats leave them out.
 */
export function finishPractice(practice: RunState, now: number): RunState {
  const seconds = Math.round(elapsedMs(practice.clock, now) / 1000);
  const blocks = practice.blocks.map((b, i) => {
    if (i < practice.current || b.skipped) return b;
    if (i === practice.current && seconds > 0) return { ...b, actualSeconds: seconds };
    return { ...b, skipped: true };
  });
  return { blocks, status: 'done', current: practice.current, clock: { startedAt: null, elapsed: 0 } };
}

/**
 * A timer button's changes plus what to restore if it was a mistake
 * (PR7a). Only the last one can be undone.
 */
export function withUndo(practice: Practice, label: string, changes: Partial<Practice> | null): Partial<Practice> | null {
  if (!changes) return null;
  const { blocks, current, clock, status } = practice;
  return { ...changes, lastRun: { label, before: { blocks, current, clock, status } } };
}

/**
 * Puts the practice back as it was before the last timer button. The clock
 * comes back as it was too: if it was running, the time since still counts,
 * because the drill kept going.
 */
export function undoRun(practice: Practice): Partial<Practice> | null {
  if (!practice.lastRun) return null;
  return { ...practice.lastRun.before, lastRun: undefined };
}

// Season stats (PR9)

export interface TagStat {
  tag: string;
  minutes: number;
  /** Share of practice time, 0–100. Can add up to more than 100: drills have several tags, and stations can run side by side. */
  percent: number;
}

export interface DrillStat {
  drillId: string;
  name: string;
  uses: number;
  minutes: number;
  lastDate: string;
  up: number;
  down: number;
}

export interface PracticeStats {
  practices: number;
  /** Practice time, counting each block once. */
  minutes: number;
  tags: TagStat[];
  drills: DrillStat[];
}

/** A block's minutes for stats: how long it really ran if known, else the plan. */
const blockMinutes = (b: PracticeBlock) => (b.actualSeconds !== undefined ? b.actualSeconds / 60 : b.minutes);

export function practiceStats(practices: Practice[], drills: DrillIndex): PracticeStats {
  const done = practices.filter((p) => p.status === 'done');
  const tagMinutes = new Map<string, number>();
  const byDrill = new Map<string, DrillStat>();
  let total = 0;
  for (const practice of done) {
    for (const block of activeBlocks(practice)) {
      const minutes = blockMinutes(block);
      total += minutes;
      // When the groups rotate, each drill gets its share of the block (PR4b).
      const share = minutes / rotationCount(block);
      for (const station of block.stations) {
        const drill = drills.get(station.drillId);
        const stat = byDrill.get(station.drillId) ?? {
          drillId: station.drillId,
          name: drillName(drills, station.drillId),
          uses: 0,
          minutes: 0,
          lastDate: '',
          up: 0,
          down: 0,
        };
        stat.uses++;
        stat.minutes += share;
        if (practice.date > stat.lastDate) stat.lastDate = practice.date;
        if (station.rating === 'up') stat.up++;
        if (station.rating === 'down') stat.down++;
        byDrill.set(station.drillId, stat);
        const tags = drill && drill.tags.length > 0 ? drill.tags : ['Untagged'];
        for (const tag of tags) tagMinutes.set(tag, (tagMinutes.get(tag) ?? 0) + share);
      }
    }
  }
  const round = (n: number) => Math.round(n);
  return {
    practices: done.length,
    minutes: round(total),
    tags: [...tagMinutes]
      .map(([tag, minutes]) => ({ tag, minutes: round(minutes), percent: total > 0 ? Math.round((minutes / total) * 100) : 0 }))
      .sort((a, b) => b.minutes - a.minutes || a.tag.localeCompare(b.tag)),
    drills: [...byDrill.values()]
      .map((s) => ({ ...s, minutes: round(s.minutes) }))
      .sort((a, b) => b.minutes - a.minutes || b.uses - a.uses || a.name.localeCompare(b.name)),
  };
}

export interface DrillNote {
  practiceId: string;
  date: string;
  rating?: 'up' | 'down';
  note: string;
}

/** How a drill went in past practices (PR8), newest first. */
export function drillNotes(drillId: string, practices: Practice[]): DrillNote[] {
  const notes: DrillNote[] = [];
  for (const practice of practices) {
    for (const block of practice.blocks) {
      for (const s of block.stations) {
        if (s.drillId === drillId && (s.rating || s.note?.trim())) {
          notes.push({ practiceId: practice.id, date: practice.date, rating: s.rating, note: s.note?.trim() ?? '' });
        }
      }
    }
  }
  return notes.sort((a, b) => b.date.localeCompare(a.date));
}

// Shared texts (PR10)

/** "18:30" → "6:30 PM". */
export function formatTime(time: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!match) return time;
  const hours = Number(match[1]);
  return `${hours % 12 === 0 ? 12 : hours % 12}:${match[2]} ${hours < 12 ? 'AM' : 'PM'}`;
}

/** The clock time `minutes` after a start time, "18:00" + 75 → "19:15". */
export function addTime(time: string, minutes: number): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!match) return time;
  const total = (Number(match[1]) * 60 + Number(match[2]) + minutes) % (24 * 60);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** When each block starts, as minutes from the start; skipped blocks have none. */
export function blockStarts(practice: Pick<Practice, 'blocks'>): (number | null)[] {
  let at = 0;
  return practice.blocks.map((b) => {
    if (b.skipped) return null;
    const start = at;
    at += b.minutes;
    return start;
  });
}

/** "6:08 PM" with a start time, else "0:08" into practice. */
export function startLabel(practice: Pick<Practice, 'time'>, minutes: number): string {
  if (practice.time) return formatTime(addTime(practice.time, minutes));
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

/** Every coach named on a station, in order of first appearance. */
export function coachesIn(practice: Pick<Practice, 'blocks'>): string[] {
  const names: string[] = [];
  for (const block of activeBlocks(practice)) {
    for (const s of block.stations) {
      const name = s.coach.trim();
      if (name && !names.some((n) => n.toLowerCase() === name.toLowerCase())) names.push(name);
    }
  }
  return names;
}

type Attendance = Pick<Practice, 'attending' | 'teams'>;

/**
 * Who a station is for (PR4): 'all' is everyone attending, A and B are the
 * scrimmage teams, and custom is the hand-picked players who are still
 * attending.
 */
export function stationPlayerIds(practice: Attendance, station: Pick<Station, 'group' | 'players'>): string[] {
  if (station.group === 'all') return practice.attending;
  if (station.group === 'custom') return (station.players ?? []).filter((id) => practice.attending.includes(id));
  return practice.teams[station.group];
}

/** The names of a station's players, sorted; empty for everyone (no need to list them). */
export function stationPlayerNames(practice: Attendance, station: Pick<Station, 'group' | 'players'>, roster: Player[]): string {
  return station.group === 'all' ? '' : names(stationPlayerIds(practice, station), roster);
}

/**
 * Picks a player for (or takes them off) a custom station (PR4). A player
 * can be in only one drill at a time in a block, so picking removes them
 * from the block's other custom stations. Other blocks are untouched.
 */
export function setStationPlayer(blocks: PracticeBlock[], blockId: string, stationIndex: number, playerId: string, picked: boolean): PracticeBlock[] {
  return blocks.map((b) =>
    b.id !== blockId
      ? b
      : {
          ...b,
          stations: b.stations.map((s, i) => {
            const has = (s.players ?? []).includes(playerId);
            if (i === stationIndex) {
              if (picked) return has ? s : { ...s, players: [...(s.players ?? []), playerId] };
              return has ? { ...s, players: (s.players ?? []).filter((id) => id !== playerId) } : s;
            }
            // Also clears picks kept on a station switched to All/A/B, so switching it back can't double-book anyone.
            return picked && has ? { ...s, players: (s.players ?? []).filter((id) => id !== playerId) } : s;
          }),
        },
  );
}

/** Attending players already in another station of this block: another custom, team A/B or everyone station. */
export function inOtherStations(practice: Attendance, block: Pick<PracticeBlock, 'stations'>, stationIndex: number): Set<string> {
  const ids = new Set<string>();
  block.stations.forEach((s, i) => {
    if (i === stationIndex) return;
    for (const id of stationPlayerIds(practice, s)) if (practice.attending.includes(id)) ids.add(id);
  });
  return ids;
}

/** Attending players in none of the block's stations. */
export function notInAnyStation(practice: Attendance, block: Pick<PracticeBlock, 'stations'>): string[] {
  const inDrill = new Set(block.stations.flatMap((s) => stationPlayerIds(practice, s)));
  return practice.attending.filter((id) => !inDrill.has(id));
}

const GROUP_LABEL: Record<StationGroup, string> = { all: 'Everyone', A: 'Team A', B: 'Team B', custom: 'Custom' };
export const groupLabel = (group: StationGroup) => GROUP_LABEL[group];

/** A group as it rotates (PR4b): "Team A", or "Post work group" for players picked for that drill. */
export function rotatingGroupLabel(from: Pick<Station, 'group' | 'drillId'>, drills: DrillIndex): string {
  return from.group === 'custom' ? `${drillName(drills, from.drillId)} group` : GROUP_LABEL[from.group];
}

/** "Sat, Nov 28, 6:00 PM": the date, and the start time if set. */
export const whenLabel = (practice: Pick<Practice, 'date' | 'time'>): string =>
  [formatGameDate(practice.date), practice.time ? formatTime(practice.time) : ''].filter(Boolean).join(', ');

export function heading(practice: Practice, team: Team): string {
  return `${team.name} practice · ${whenLabel(practice)} · ${plannedMinutes(practice)} min`;
}

export function names(ids: string[], roster: Player[]): string {
  const byId = new Map(roster.map((p) => [p.id, p]));
  return ids
    .map((id) => byId.get(id))
    .filter((p): p is Player => !!p)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => shortPlayerName(p.name))
    .join(', ');
}

/**
 * The one-pager for parents (PR10): when, how long, what the team will work
 * on and the coach's note. No skill levels, groups or coaching notes.
 */
export function parentText(practice: Practice, team: Team, drills: DrillIndex): string {
  const lines = [heading(practice, team)];
  if (practice.focus.trim()) lines.push(`Focus: ${practice.focus.trim()}`);
  const workingOn: string[] = [];
  for (const block of activeBlocks(practice)) {
    for (const s of block.stations) {
      const drill = drills.get(s.drillId);
      if (drill?.tags.includes('Break')) continue;
      const name = drillName(drills, s.drillId);
      if (!workingOn.includes(name)) workingOn.push(name);
    }
  }
  if (workingOn.length > 0) lines.push('', 'What we’ll work on:', ...workingOn.map((n) => `• ${n}`));
  if (practice.parentNote.trim()) lines.push('', practice.parentNote.trim());
  return lines.join('\n') + '\n';
}

// Editing the plan (PR4)

/** A new block running one drill, at its default length. */
export function blockFor(drill: Pick<Drill, 'id' | 'minutes'>, id: string): PracticeBlock {
  return { id, minutes: drill.minutes, stations: [{ drillId: drill.id, coach: '', group: 'all' }], skipped: false };
}

/** Moves the block at `from` to position `to` (PR4: drag and drop). Out-of-range moves change nothing. */
export function moveBlock(blocks: PracticeBlock[], from: number, to: number): PracticeBlock[] {
  if (from === to || from < 0 || to < 0 || from >= blocks.length || to >= blocks.length) return blocks;
  const copy = [...blocks];
  const [moved] = copy.splice(from, 1);
  copy.splice(to, 0, moved!);
  return copy;
}
