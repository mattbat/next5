import { useEffect, useRef, useState } from 'react';
import { LinkedText } from '../components/LinkedText';
import { PracticePlayCards } from '../components/PracticePlayCards';
import { Empty, TopBar } from '../components/ui';
import { editPractice } from '../data/repo';
import type { Player, Practice, Team } from '../data/types';
import {
  addMinute,
  blockEnds,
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
  practiceStart,
  remainingMs,
  resumeClock,
  rotationAt,
  rotationCount,
  rotationEnds,
  rotationLength,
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

/** "6:20–6:30 PM" (or "11:55 AM–12:05 PM" across noon). */
function timeRange(fromMs: number, toMs: number): string {
  const from = timeOfDay(fromMs);
  const to = timeOfDay(toMs);
  return from.slice(-2) === to.slice(-2) ? `${from.slice(0, -3)}–${to}` : `${from}–${to}`;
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
  // Block index being peeked (read-only); null means showing the live block.
  const [peekIndex, setPeekIndex] = useState<number | null>(null);

  const nowMs = now();
  const block = practice.blocks[practice.current]!;
  const remaining = remainingMs(practice, nowMs);
  const elapsed = elapsedMs(practice.clock, nowMs);
  // When the groups rotate through the stations (PR4b).
  const rotation = rotationAt(block, elapsed);
  const rotating = rotation.count > 1;
  const upcoming = practice.blocks.slice(practice.current + 1).filter((b) => !b.skipped);
  // Blocks done or skipped so far count, so skipping one doesn't renumber the rest.
  const visibleBlocks = practice.blocks
    .map((b, index) => ({ block: b, index }))
    .filter(({ block: b, index }) => index <= practice.current || !b.skipped);
  const livePosition = practice.current + 1;

  const peekEntry =
    peekIndex !== null && peekIndex !== practice.current
      ? (visibleBlocks.find((entry) => entry.index === peekIndex) ?? null)
      : null;
  const isPeeking = peekEntry !== null;
  const viewIndex = peekEntry?.index ?? practice.current;
  const viewedBlock = peekEntry?.block ?? block;
  const viewPosition = visibleBlocks.findIndex((entry) => entry.index === viewIndex) + 1;
  const viewedRotations = rotationCount(viewedBlock);
  const nextAfterViewed = visibleBlocks.find((entry) => entry.index > viewIndex) ?? null;

  // Drills that won't finish within the target length at this pace (PR4a).
  const late = lateBlocks(practice, nowMs);
  // Ahead of or behind the practice's target length (PR7d).
  const pace = practicePace(practice, nowMs);
  const lateNames = practice.blocks
    .filter((b) => late.has(b.id))
    .map((b) => b.stations.map((s) => drillName(drillIndex, s.drillId)).join(' + '));
  const ends = isPeeking ? blockEnds(practice, nowMs) : null;
  const startMs = isPeeking ? practiceStart(practice) : null;
  const viewedEndMin = ends?.[viewIndex] ?? null;
  const projectedRange =
    isPeeking && viewIndex > practice.current && startMs !== null && viewedEndMin !== null
      ? timeRange(startMs + (viewedEndMin - viewedBlock.minutes) * 60_000, startMs + viewedEndMin * 60_000)
      : null;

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
  const nowPlaying = nowPlayingInfo(practice, drillIndex, nowMs);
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
    setPeekIndex(null);
    act('End practice', (p) => finishPractice(p, now()), toReview);
  };
  const next = () => {
    setPeekIndex(null);
    act(last ? 'Finish practice' : 'Next', (p) => nextBlock(p, now()), last ? toReview : undefined);
  };
  const skip = () => {
    setPeekIndex(null);
    act('Skip', (p) => skipBlock(p, now()), last ? toReview : undefined);
  };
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

  const blockTitle = (b: Practice['blocks'][number]) => b.stations.map((s) => drillName(drillIndex, s.drillId)).join(' + ');
  const peekStatus = viewedBlock.skipped ? 'Skipped' : viewIndex < practice.current ? 'Done' : 'Peeking';

  return (
    <main className="screen with-footer practice-run" onClick={unlock} onTouchEnd={unlock}>
      <TopBar
        title={`Block ${viewPosition} of ${visibleBlocks.length}`}
        back={paths.practice(practice.id)}
        action={
          <button type="button" className="link" onClick={end}>
            End
          </button>
        }
      />
      {visibleBlocks.length > 1 && (
        <nav className="scrubber practice-scrubber" aria-label={`Blocks (${livePosition} of ${visibleBlocks.length})`}>
          {visibleBlocks.map((entry, idx) => {
            const pos = idx + 1;
            const summary = blockTitle(entry.block);
            const pillState =
              isPeeking && entry.index === viewIndex
                ? 'peeking'
                : entry.index === practice.current
                  ? 'live'
                  : entry.block.skipped
                    ? 'done skipped'
                    : entry.index < practice.current
                      ? 'done'
                      : '';
            const statusSuffix =
              entry.index === practice.current
                ? ' (live)'
                : entry.block.skipped
                  ? ' (skipped)'
                  : entry.index < practice.current
                    ? ' (done)'
                    : '';
            return (
              <button
                key={entry.block.id}
                type="button"
                className={`scrubber-pill ${pillState}`}
                aria-label={`Block ${pos}: ${summary}${statusSuffix}`}
                aria-pressed={entry.index === viewIndex}
                onClick={() => setPeekIndex(entry.index === practice.current ? null : entry.index)}
              >
                {pos}
              </button>
            );
          })}
        </nav>
      )}

      {isPeeking && (
        <div className="peek-banner practice-peek-banner" role="status">
          <span className="peek-banner-label">
            <span className="peek-dot" aria-hidden />
            {peekStatus} · Block {viewPosition} of {visibleBlocks.length}
          </span>
          <span className="peek-banner-right">
            <span
              className={`peek-live-clock ${remaining < 0 ? 'over' : remaining <= 60_000 ? 'soon' : ''}`}
              aria-label={`Live block ${livePosition} time left`}
            >
              {running ? formatClock(remaining) : `${formatClock(remaining)} paused`}
            </span>
            <button type="button" onClick={() => setPeekIndex(null)}>
              Live
            </button>
          </span>
        </div>
      )}

      {screenMayLock && <p className="hint">{PRACTICE_SCREEN_MAY_LOCK}</p>}

      {isPeeking ? (
        <>
          <section className="run-peek-summary is-peek" aria-label="Peeked block timing">
            <p className="run-peek-time">
              {viewedBlock.skipped
                ? `Skipped · ${viewedBlock.minutes} min planned`
                : viewIndex < practice.current
                  ? `${viewedBlock.actualSeconds !== undefined ? `Ran ${formatClock(viewedBlock.actualSeconds * 1000)}` : 'Done'} · ${viewedBlock.minutes} min planned`
                  : `${viewedBlock.minutes} min planned${projectedRange ? ` · ~${projectedRange}` : ''}`}
            </p>
            {viewedRotations > 1 && (
              <p className="hint">
                {viewedRotations} stations · rotate every {rotationLength(viewedBlock)} (starting groups shown)
              </p>
            )}
          </section>
          {late.has(viewedBlock.id) && (
            <p className="late-note" role="status">
              Ends {late.get(viewedBlock.id)} min past your {practice.length} min at this pace.
            </p>
          )}
        </>
      ) : (
        <>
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
            <button
              type="button"
              className="btn small secondary run-undo"
              onClick={() => {
                setPeekIndex(null);
                void editPractice(practice.id, undoRun);
              }}
            >
              ↶ Undo {practice.lastRun.label}
            </button>
          )}

          {late.size > 0 && (
            <p className="late-note" role="status">
              {Math.max(...late.values())} min past your {practice.length} min at this pace. Won’t finish on time: {lateNames.join(', ')}.
            </p>
          )}
        </>
      )}

      <ul className="run-stations">
        {viewedBlock.stations.map((s, i) => {
          const drill = drillIndex.get(s.drillId);
          const name = drillName(drillIndex, s.drillId);
          // When live and rotating, this station has the group that started at another (PR4b).
          // When peeking a rotating block, show where each group starts.
          const from = !isPeeking ? groupFrom(viewedBlock, i, rotation.index) : s;
          const players = stationPlayerNames(practice, from, roster);
          const groupText = !isPeeking && rotating ? rotatingGroupLabel(from, drillIndex) : groupLabel(from.group);
          return (
            <li key={i} className={`run-station${isPeeking ? ' is-peek' : ''}`}>
              <div className="run-station-head">
                <h2>{name}</h2>
                <button
                  type="button"
                  className={`play-open-btn${isPeeking ? ' peek' : ''}`}
                  aria-label={`Play cards for ${name}`}
                  onClick={() => setPlayCardsDrill(name)}
                >
                  Play cards
                </button>
              </div>
              <p className="station-meta">
                {[s.coach, groupText, drill?.court === 'full' ? 'Full court' : 'Half court'].filter(Boolean).join(' · ')}
              </p>
              {players && <p className="hint">{players}</p>}
              {drill?.notes.trim() && (
                <p className="run-notes">
                  <LinkedText text={drill.notes.trim()} />
                </p>
              )}
              {drill && drill.equipment.length > 0 && <p className="hint">Needs: {drill.equipment.join(', ')}</p>}
              {!isPeeking && <Rating practiceId={practice.id} blockId={viewedBlock.id} index={i} station={s} />}
            </li>
          );
        })}
      </ul>

      {nextAfterViewed && (
        <section className="run-next" aria-label="Up next">
          <h3 className="sheet-sub">Up next</h3>
          <button
            type="button"
            className="run-next-btn"
            onClick={() => setPeekIndex(nextAfterViewed.index === practice.current ? null : nextAfterViewed.index)}
          >
            <span className="run-next-text">
              {blockTitle(nextAfterViewed.block)} · {nextAfterViewed.block.minutes} min
            </span>
            <span className="run-next-action" aria-hidden>
              {nextAfterViewed.index === practice.current ? 'Live ›' : 'Peek ›'}
            </span>
          </button>
        </section>
      )}

      {!isPeeking && (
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
      )}

      <footer className="footer">
        {isPeeking ? (
          <button type="button" className="btn wide big return-live" onClick={() => setPeekIndex(null)}>
            Return to live (Block {livePosition})
          </button>
        ) : (
          <button type="button" className="btn wide big" onClick={next}>
            {upcoming.length === 0 ? 'Finish practice' : 'Next'}
          </button>
        )}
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
