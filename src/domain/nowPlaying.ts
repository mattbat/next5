/**
 * What the lock screen and an Apple Watch show while the practice timer
 * track plays (PR7c): its "song" is the drill. Plain data, so it can be tested.
 *
 * The phone runs none of the app's code while locked, so nothing here can
 * count down. Times are shown as the time of day a drill ends ("Ends 4:35 PM"),
 * which stays right without updating; the watch's ring shows the progress.
 */
import type { Practice } from '../data/types';
import {
  drillName,
  elapsedMs,
  formatClock,
  formatTime,
  groupLabel,
  remainingMs,
  rotationCount,
  rotationEnds,
  practicePace,
  rotationLength,
  type DrillIndex,
  type Pace,
} from './practice';

export interface NowPlayingStation {
  drill: string;
  /** The coach without "Coach" ("Sam"), or the group when no coach is set; may be empty. */
  who: string;
}

/**
 * The album art: big type so it reads on a watch. The time first, then one
 * line per station, coach then drill.
 */
export interface NowPlayingArt {
  /** "Block 2 of 6". */
  header: string;
  /** Above the time: "ENDS", or "PAUSED · LEFT". */
  label: string;
  /** "4:35" (when it ends), or "3:12" (left, while paused). */
  time: string;
  stations: NowPlayingStation[];
  /** Ahead of or behind the practice's target length (PR7d). */
  pace: Omit<Pace, 'deadline'>;
  /** "Rotate 4:31 · 4:35" for rotating stations, else "Next: Layups · 8 min"; may be empty. */
  note: string;
}

export interface NowPlaying {
  /** Line 1: the drill, e.g. "Post work + Guard work". */
  title: string;
  /** Line 2: e.g. "Ends 4:35 PM · Next: Layups". */
  artist: string;
  /** e.g. "Block 2 of 6 · rotate every 4:00". Not shown on the watch. */
  album: string;
  art: NowPlayingArt;
  /** "Next: Layups · 8 min", or "Last drill": for the time's up notification. */
  upNext: string;
  /** Seconds the block has run. */
  elapsed: number;
  /** The block's length in seconds. */
  length: number;
}

/** "4:35 PM": the time of day at `ms`, to the nearest minute. */
export function timeOfDay(ms: number): string {
  const d = new Date(Math.round(ms / 60_000) * 60_000);
  return formatTime(`${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`);
}

/** "4:35": the time of day without AM or PM, for the art. */
const shortTime = (ms: number) => timeOfDay(ms).replace(/\s*[AP]M$/, '');

/** "Sam" from "Coach Sam". */
const shortCoach = (coach: string) => coach.trim().replace(/^coach\s+/i, '');

/** The lock screen and watch details for the block running now. */
export function nowPlaying(
  practice: Pick<Practice, 'blocks' | 'current' | 'clock' | 'status' | 'length'> & Partial<Pick<Practice, 'startedAt' | 'date' | 'time'>>,
  drills: DrillIndex,
  now: number,
): NowPlaying {
  const block = practice.blocks[practice.current]!;
  const names = (b: typeof block) => b.stations.map((s) => drillName(drills, s.drillId)).join(' + ');
  const running = practice.clock.startedAt !== null;
  const remaining = remainingMs(practice, now);
  const elapsed = elapsedMs(practice.clock, now);
  const upcoming = practice.blocks.slice(practice.current + 1).filter((b) => !b.skipped);
  const active = practice.blocks.filter((b, i) => i <= practice.current || !b.skipped);
  const rotating = rotationCount(block) > 1;
  const pace = practicePace(practice, now);

  const when = running ? `Ends ${timeOfDay(now + remaining)}` : `Paused · ${formatClock(remaining)} left`;
  const next = upcoming.length > 0 ? `Next: ${names(upcoming[0]!)}` : 'Last drill';
  const header = `Block ${practice.current + 1} of ${active.length}`;
  const rotations = running
    ? rotationEnds(block)
        .slice(0, -1)
        .filter((end) => end > elapsed)
        .map((end) => now + end - elapsed)
    : [];

  return {
    title: names(block),
    artist: `${when} · ${next}`,
    upNext: upcoming.length > 0 ? `${next} · ${upcoming[0]!.minutes} min` : next,
    album: rotating ? `${header} · rotate every ${rotationLength(block)}` : header,
    art: {
      header,
      pace: { state: pace.state, minutes: pace.minutes },
      label: running ? 'ENDS' : 'PAUSED · LEFT',
      time: running ? shortTime(now + remaining) : formatClock(remaining),
      stations: block.stations.map((s) => ({
        drill: drillName(drills, s.drillId),
        who: shortCoach(s.coach) || (rotating || s.group === 'custom' ? '' : groupLabel(s.group)),
      })),
      note: rotating
        ? rotations.length > 0
          ? `Rotate ${rotations.map(shortTime).join(' · ')}`
          : `Rotate every ${rotationLength(block)}`
        : upcoming.length > 0
          ? `${next} · ${upcoming[0]!.minutes} min`
          : '',
    },
    elapsed: elapsed / 1000,
    length: block.minutes * 60,
  };
}
