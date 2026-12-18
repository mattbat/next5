import { useEffect, useRef, useState } from 'react';
import { LinkedText } from '../components/LinkedText';
import { PracticePlayCards } from '../components/PracticePlayCards';
import { Empty, TopBar } from '../components/ui';
import { editPractice } from '../data/repo';
import type { Player, Practice, Team } from '../data/types';
import {
  addMinute,
  drillName,
  elapsedMs,
  finishPractice,
  formatClock,
  groupFrom,
  groupLabel,
  lateBlocks,
  nextBlock,
  pauseClock,
  practicePace,
  remainingMs,
  resumeClock,
  rotationAt,
  rotationEnds,
  rotatingGroupLabel,
  skipBlock,
  stationPlayerNames,
  undoRun,
  withUndo,
  type DrillIndex,
} from '../domain/practice';
import { usePracticeData } from '../hooks/usePracticeData';
import { PRACTICE_SCREEN_MAY_LOCK, useWakeLock } from '../hooks/useWakeLock';
import { beepPlan } from '../domain/beeps';
import { nowPlaying as nowPlayingInfo, timeOfDay } from '../domain/nowPlaying';
import { beep, leaveTrack, playTrack, setSoundOn, setTrackControls, soundOn, stopTrack, unlock } from '../practiceSound';
import { navigate, paths } from '../router';
import { Rating } from './PracticeScreen';

/** Running a practice (PR7): the current block's countdown, its stations and what's next. */
export function PracticeRunScreen({ practiceId, now = () => Date.now() }: { practiceId: string; now?: () => number }) {
  const data = usePracticeData(practiceId);
  const wakeLock = useWakeLock(data.state === 'ready' && data.practice.status === 'live');
  if (data.state === 'loading') return <main className="screen" />;
  if (data.state === 'missing') {
    return (
      <main className="screen">
        <TopBar title="Practice" back={paths.teams()} />
        <Empty>This practice no longer exists.</Empty>
      </main>
    );
  }
  const { practice } = data;
  if (practice.status !== 'live') {
    return (
      <main className="screen">
        <TopBar title="Practice" back={paths.practice(practice.id)} />
        <Empty>{practice.status === 'done' ? 'This practice is over.' : 'This practice hasn’t started.'}</Empty>
        <a className="btn wide" href={paths.practice(practice.id)}>
          {practice.status === 'done' ? 'Review practice' : 'See the plan'}
        </a>
      </main>
    );
  }
  return (
    <Run
      practice={practice}
      team={data.team}
      roster={data.roster}
      drillIndex={data.drillIndex}
      now={now}
      screenMayLock={wakeLock.failed}
    />
  );
}

/** Re-renders a few times a second so the clock moves. */
function useTick(active: boolean) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 250);
    return () => window.clearInterval(id);
  }, [active]);
}

function Run({
  practice,
  team,
  roster,
  drillIndex,
  now,
  screenMayLock,
}: {
  practice: Practice;
  team: Team;
  roster: Player[];
  drillIndex: DrillIndex;
  now: () => number;
  /** The phone couldn't keep the screen on (PR7). */
  screenMayLock: boolean;
}) {
  const running = practice.clock.startedAt !== null;
  useTick(running);
  const [sound, setSound] = useState(soundOn);
  const [playCardsDrill, setPlayCardsDrill] = useState<string | null>(null);
  const block = practice.blocks[practice.current]!;
  const remaining = remainingMs(practice, now());
  const elapsed = elapsedMs(practice.clock, now());
  // When the groups rotate through the stations (PR4b).
  const rotation = rotationAt(block, elapsed);
  const rotating = rotation.count > 1;
  const upcoming = practice.blocks.slice(practice.current + 1).filter((b) => !b.skipped);
  // Blocks done or skipped so far count, so skipping one doesn't renumber the rest.
  const active = practice.blocks.filter((b, i) => i <= practice.current || !b.skipped);
  const position = practice.current + 1;
  // Drills that won't finish within the target length at this pace (PR4a).
  const late = lateBlocks(practice, now());
  // Ahead of or behind the practice's target length (PR7d).
  const pace = practicePace(practice, now());
  const lateNames = practice.blocks
    .filter((b) => late.has(b.id))
    .map((b) => b.stations.map((s) => drillName(drillIndex, s.drillId)).join(' + '));

  // Beep once at one minute left and three times at zero, once per block;
  // twice at each rotation.
  const beeped = useRef<{ block: string; at: Set<string> }>({ block: block.id, at: new Set() });
  useEffect(() => {
    if (beeped.current.block !== block.id) beeped.current = { block: block.id, at: new Set() };
    const marks = beeped.current.at;
    if (block.minutes > 1 && remaining <= 60_000 && remaining > 55_000 && !marks.has('minute')) {
      marks.add('minute');
      beep(1);
    }
    rotationEnds(block)
      .slice(0, -1)
      .forEach((end, i) => {
        if (elapsed >= end && elapsed < end + 5_000 && !marks.has(`rotate${i}`)) {
          marks.add(`rotate${i}`);
          beep(2);
        }
      });
    if (remaining <= 0 && remaining > -5_000 && !marks.has('zero')) {
      marks.add('zero');
      beep(3);
    }
  });

  // With "Beep when locked" on, the rest of the block plays as one track with
  // the beeps on it, so they come even when the phone is locked (PR7c). It is
  // made again whenever the clock or the block changes.
  const nowPlaying = nowPlayingInfo(practice, drillIndex, now());
  const trackKey = JSON.stringify([
    sound,
    block.id,
    block.minutes,
    block.added,
    block.rotate,
    block.stations.length,
    practice.clock,
    nowPlaying.title,
    nowPlaying.artist,
    nowPlaying.album,
    nowPlaying.art,
  ]);
  useEffect(() => {
    if (sound) playTrack(beepPlan(practice, now()), nowPlaying);
    else stopTrack();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- trackKey covers what the plan reads.
  }, [trackKey]);
  useEffect(() => leaveTrack, []);

  // Every timer button can be undone, in case of a wrong tap (PR7a).
  const act = (label: string, change: (p: Practice) => Partial<Practice> | null, then?: () => void) =>
    void editPractice(practice.id, (p) => withUndo(p, label, change(p))).then(then);
  const toReview = () => navigate(paths.practice(practice.id));
  const last = upcoming.length === 0;
  const end = () => {
    if (!window.confirm('End practice now? Drills not reached are marked skipped.')) return;
    act('End practice', (p) => finishPractice(p, now()), toReview);
  };
  const next = () => act(last ? 'Finish practice' : 'Next', (p) => nextBlock(p, now()), last ? toReview : undefined);
  const skip = () => act('Skip', (p) => skipBlock(p, now()), last ? toReview : undefined);
  const pauseOrResume = (pause: boolean) => act(pause ? 'Pause' : 'Resume', (p) => (pause ? pauseClock(p, now()) : resumeClock(p, now())));

  // The lock screen and Apple Watch buttons (PR7c): ⏯ pauses and resumes the
  // clock, ⏭ is Next. Each can be undone here like a tap on the screen.
  const controls = useRef({ running, next, pauseOrResume });
  useEffect(() => {
    controls.current = { running, next, pauseOrResume };
  });
  useEffect(() => {
    setTrackControls({
      play: () => {
        if (!controls.current.running) controls.current.pauseOrResume(false);
      },
      pause: () => {
        if (controls.current.running) controls.current.pauseOrResume(true);
      },
      next: () => controls.current.next(),
    });
  }, []);

  return (
    <main className="screen with-footer practice-run" onClick={unlock} onTouchEnd={unlock}>
      <TopBar
        title={`Block ${position} of ${active.length}`}
        back={paths.practice(practice.id)}
        action={
          <button type="button" className="link" onClick={end}>
            End
          </button>
        }
      />
      {screenMayLock && <p className="hint">{PRACTICE_SCREEN_MAY_LOCK}</p>}

      {/* This drill's countdown beside the whole practice's pace (PR7d). */}
      <div className="run-duo">
        <section className={`run-box run-clock ${remaining < 0 ? 'over' : remaining <= 60_000 ? 'soon' : ''}`} aria-label="Time left">
          <span className="run-box-label">Drill</span>
          <span className="run-time" role="timer" aria-live="off">
            {formatClock(remaining)}
          </span>
          <span className="run-sub">{running ? (remaining < 0 ? 'Over time' : 'left') : 'Paused'}</span>
        </section>
        <section className={`run-box run-pace ${pace.state}`} aria-label="Practice">
          <span className="run-box-label">Practice</span>
          <span className="run-time">{pace.state === 'onTime' ? '✓' : pace.minutes}</span>
          <span className="run-sub">{pace.state === 'onTime' ? 'on time' : `min ${pace.state}`}</span>
          {pace.deadline !== null && <span className="run-deadline">target {timeOfDay(pace.deadline)}</span>}
        </section>
      </div>
      {rotating && (
        <p className={`run-rotation ${rotation.index < rotation.count - 1 && rotation.remaining <= 30_000 ? 'soon' : ''}`}>
          Rotation {rotation.index + 1} of {rotation.count}
          {rotation.index < rotation.count - 1 ? ` · rotate in ${formatClock(rotation.remaining)}` : ' · last one'}
        </p>
      )}

      <div className="run-controls">
        <button type="button" className="btn secondary" onClick={() => pauseOrResume(running)}>
          {running ? 'Pause' : 'Resume'}
        </button>
        <button type="button" className="btn secondary" onClick={() => act('+1 min', (p) => addMinute(p, now()))}>
          +1 min
        </button>
        <button type="button" className="btn secondary" onClick={skip}>
          Skip
        </button>
      </div>
      {practice.lastRun && (
        <button type="button" className="btn small secondary run-undo" onClick={() => void editPractice(practice.id, undoRun)}>
          ↶ Undo {practice.lastRun.label}
        </button>
      )}

      {late.size > 0 && (
        <p className="late-note" role="status">
          {Math.max(...late.values())} min past your {practice.length} min at this pace. Won’t finish on time: {lateNames.join(', ')}.
        </p>
      )}

      <ul className="run-stations">
        {block.stations.map((s, i) => {
          const drill = drillIndex.get(s.drillId);
          const name = drillName(drillIndex, s.drillId);
          // When the groups rotate, this station has the group that started at another (PR4b).
          const from = groupFrom(block, i, rotation.index);
          const players = stationPlayerNames(practice, from, roster);
          return (
            <li key={i} className="run-station">
              <div className="run-station-head">
                <h2>{name}</h2>
                <button
                  type="button"
                  className="play-open-btn"
                  aria-label={`Play cards for ${name}`}
                  onClick={() => setPlayCardsDrill(name)}
                >
                  Play cards
                </button>
              </div>
              <p className="station-meta">
                {[s.coach, rotating ? rotatingGroupLabel(from, drillIndex) : groupLabel(from.group), drill?.court === 'full' ? 'Full court' : 'Half court'].filter(Boolean).join(' · ')}
              </p>
              {players && <p className="hint">{players}</p>}
              {drill?.notes.trim() && (
                <p className="run-notes">
                  <LinkedText text={drill.notes.trim()} />
                </p>
              )}
              {drill && drill.equipment.length > 0 && <p className="hint">Needs: {drill.equipment.join(', ')}</p>}
              <Rating practiceId={practice.id} blockId={block.id} index={i} station={s} />
            </li>
          );
        })}
      </ul>

      {upcoming.length > 0 && (
        <section className="run-next" aria-label="Up next">
          <h3 className="sheet-sub">Up next</h3>
          <p>
            {upcoming[0]!.stations.map((s) => drillName(drillIndex, s.drillId)).join(' + ')} · {upcoming[0]!.minutes} min
          </p>
        </section>
      )}

      <label className="toggle-label run-sound">
        <span>{rotating ? 'Beep to rotate, at 1 minute and at 0' : 'Beep at 1 minute and at 0'}</span>
        <input
          type="checkbox"
          role="switch"
          checked={sound}
          onChange={(e) => {
            setSoundOn(e.target.checked);
            setSound(e.target.checked);
          }}
        />
        <span className="switch" aria-hidden />
      </label>

      <footer className="footer">
        <button type="button" className="btn wide big" onClick={next}>
          {upcoming.length === 0 ? 'Finish practice' : 'Next'}
        </button>
      </footer>

      {playCardsDrill !== null && (
        <PracticePlayCards
          practice={practice}
          team={team}
          roster={roster}
          drillTitle={playCardsDrill}
          onClose={() => setPlayCardsDrill(null)}
        />
      )}
    </main>
  );
}
