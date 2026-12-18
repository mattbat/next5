import { useState } from 'react';
import { PlayCardsModal } from '../components/PlayCardsModal';
import { Empty, Jersey, PositionChip, PositionCounts, Section, TopBar } from '../components/ui';
import { slug } from '../data/backup';
import { saveGame, sharedAway, updateGamePlayCards } from '../data/repo';
import { shareCsv } from '../data/share';
import type { Game, GameEvent, Player, Team } from '../data/types';
import { segmentPlayCardKey } from '../domain/playCards';
import { displayPlayerName, shortPlayerName } from '../domain/playerName';
import {
  addSegments,
  benchFor,
  describeSwapWarning,
  markArrived,
  planConflicts,
  replan,
  setStatus,
  statusLabel,
  swapNext,
  swapNow,
  type ReplanResult,
  type SwapResult,
} from '../domain/changes';
import {
  endedEarly,
  endGameEarly,
  nextSegment,
  segmentLabel,
  sortLineup,
  undoLabel,
  undoLast,
  undoSegment,
  withUndo,
} from '../domain/game';
import { gameStats, gameStatsCsv } from '../domain/stats';
import { substitutions, type Lineup } from '../engine';
import { useGameData } from '../hooks/useGameData';
import { useWakeLock } from '../hooks/useWakeLock';
import { HelpLink } from '../help/parts';
import { ShareGameSheet } from './ShareGameSheet';
import { confirmTakeBack, sharedAt } from './shareText';
import { paths } from '../router';
import {
  ChoosePlayerSheet,
  GameMenuSheet,
  PlayerActionsSheet,
  ReplanSheet,
  type PendingSwap,
  type PlayerAction,
} from './GameChanges';

/** Game day: who's on, who comes in and out next, and one big Next button (§9). */
export function GameDayScreen({ gameId }: { gameId: string }) {
  const data = useGameData(gameId);
  const wakeLock = useWakeLock(data.state === 'ready' && data.game.status === 'live');
  if (data.state === 'loading') return <main className="screen" />;
  if (data.state === 'missing') {
    return (
      <main className="screen">
        <TopBar title="Game" back={paths.teams()} />
        <Empty>This game no longer exists.</Empty>
      </main>
    );
  }
  const { game, team, roster, byId } = data;
  if (game.status === 'final') return <Summary game={game} team={team} byId={byId} />;
  if (game.status === 'planned' || game.plan.length === 0) {
    return (
      <main className="screen">
        <TopBar title="Game" back={paths.team(team.id)} />
        <Empty>
          This game hasn't started. <a href={paths.gamePlan(game.id)}>Open the plan</a> and tap Start game.
        </Empty>
      </main>
    );
  }
  if (sharedAway(game)) return <SharedLive game={game} team={team} byId={byId} />;
  return <Live game={game} team={team} roster={roster} byId={byId} screenMayLock={wakeLock.failed} />;
}

/**
 * A live game this phone shared: the other phone runs it now, so nothing here
 * can change it until Take back control (SH5). Shows who's on the court as
 * of the share.
 */
function SharedLive({ game, team, byId }: { game: Game; team: Team; byId: Map<string, Player> }) {
  const label = segmentLabel(game.format, game.current);
  const current = sortLineup(game.plan[game.current]!, team.positions, byId);
  return (
    <main className="screen">
      <TopBar title={<span className="period-title">{label.text}</span>} back={paths.team(team.id)} />
      <aside className="callout" aria-label="Shared with the other phone">
        <strong>The other phone is running this game</strong>
        <p>
          Shared {sharedAt(game.handoff?.sentAt)} during {label.text}. When it’s shared back, open it here and carry on.
        </p>
      </aside>
      <Section title="On court when shared">
        <ul className="list">
          {current.map((slot) => (
            <li key={slot.playerId} className="list-item static">
              <Jersey number={byId.get(slot.playerId)?.number ?? ''} />
              <span className="list-title">{displayPlayerName(byId.get(slot.playerId))}</span>
              <PositionChip id={slot.positionId} positions={team.positions} />
            </li>
          ))}
        </ul>
      </Section>
      <footer className="footer static">
        <div className="actions">
          <button type="button" className="btn wide big" onClick={() => void confirmTakeBack(game.id)}>
            Take back control
          </button>
          <p className="hint">Only if the other phone has stopped running the game.</p>
        </div>
      </footer>
    </main>
  );
}

/** Which sheet is open on the game day screen. */
type Sheet =
  | { kind: 'menu' }
  | { kind: 'share' }
  | { kind: 'play-cards'; segment: number }
  | { kind: 'player'; playerId: string }
  | { kind: 'choose-now'; outId: string; thenOut: boolean }
  | { kind: 'choose-next'; outId: string }
  | { kind: 'replan'; preview: ReplanResult };

function Live({
  game,
  team,
  roster,
  byId,
  screenMayLock,
}: {
  game: Game;
  team: Team;
  roster: Player[];
  byId: Map<string, Player>;
  /** The phone wouldn't keep the screen on (D7). */
  screenMayLock: boolean;
}) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Segment index being peeked (read-only); null means showing the live segment.
  const [peekSegment, setPeekSegment] = useState<number | null>(null);
  // A swap that breaks a rule, shown as a warning until the coach confirms it.
  const [pending, setPending] = useState<(PendingSwap & { apply: () => void }) | null>(null);

  const activePeek =
    peekSegment !== null && peekSegment >= 0 && peekSegment < game.plan.length && peekSegment !== game.current
      ? peekSegment
      : null;
  const isPeeking = activePeek !== null;
  const viewIndex = activePeek ?? game.current;

  const lineupAt = (index: number): Lineup | undefined => {
    const raw = index < game.current ? (game.played[index] ?? game.plan[index]) : game.plan[index];
    return raw ? sortLineup(raw, team.positions, byId) : undefined;
  };

  // Shown in a fixed order (Guards, Forwards, Centers; then by name) so the
  // same players don't reshuffle between segments.
  const current = lineupAt(game.current)!;
  const viewed = lineupAt(viewIndex)!;
  const nextIndex = viewIndex + 1 < game.plan.length ? viewIndex + 1 : null;
  const next: Lineup | undefined = nextIndex !== null ? lineupAt(nextIndex) : undefined;
  const liveLabel = segmentLabel(game.format, game.current);
  const label = segmentLabel(game.format, viewIndex);
  const nextLabel = nextIndex !== null ? segmentLabel(game.format, nextIndex) : null;
  const change = next ? substitutions(viewed, next) : null;
  const outToSub = new Map(change?.subs.map((s) => [s.out, s]) ?? []);
  const stayById = new Map(change?.stays.map((s) => [s.playerId, s]) ?? []);
  const goingOut = new Set(change?.subs.map((s) => s.out) ?? []);
  const conflicts = planConflicts(game);

  // Align Up next rows to match the top section slot-for-slot: Row N replaces Row N.
  const alignedNext = next
    ? viewed.map((slot) => {
        const sub = outToSub.get(slot.playerId);
        if (sub) {
          return {
            kind: 'in' as const,
            playerId: sub.in,
            positionId: sub.positionId,
            replacesId: slot.playerId,
          };
        }
        const stay = stayById.get(slot.playerId);
        return {
          kind: 'stay' as const,
          playerId: slot.playerId,
          from: stay?.from ?? slot.positionId,
          to: stay?.to ?? slot.positionId,
        };
      })
    : [];

  // Segments grouped by period for the interactive quarter scrubber (Q1 [1 2], Q2 [1 2]…).
  const periods: { label: string; segments: { index: number; part: number; of: number }[] }[] = [];
  game.plan.forEach((_, i) => {
    const seg = segmentLabel(game.format, i);
    if (seg.part === 1) periods.push({ label: seg.period, segments: [] });
    periods.at(-1)!.segments.push({ index: i, part: seg.part, of: seg.of });
  });

  // Full position names for VoiceOver labels; the screen shows G / F / C chips.
  const position = (id: string | null) => (id === null ? '' : (team.positions.find((p) => p.id === id)?.name ?? id));
  const shortPosition = (id: string | null) =>
    id === null ? '•' : (team.positions.find((p) => p.id === id)?.short ?? id);
  const player = (id: string) => byId.get(id);
  const name = (id: string) => displayPlayerName(player(id));
  const jersey = (id: string) => (player(id)?.number ? ` #${player(id)!.number}` : '');

  const close = () => {
    setSheet(null);
    setError(null);
    setPending(null);
  };

  const names = new Map(roster.map((p) => [p.id, shortPlayerName(p.name)]));

  /** Applies a swap now, or first warns about the rules it breaks (never blocks). */
  const confirmOrApply = (inId: string, result: SwapResult, apply: (changed: Game) => void) => {
    if (!result.ok) return setError(result.message);
    const run = () => apply(result.game);
    if (result.warnings.length === 0) return run();
    setPending({
      playerId: inId,
      warnings: result.warnings.map((w) => describeSwapWarning(w, result.game, team.positions, names)),
      apply: run,
    });
  };

  /** Saves a change, then offers to re-plan the rest of the game around it. */
  const saveAndOfferReplan = async (changed: Game) => {
    await saveGame(changed);
    if (changed.current + 1 >= changed.plan.length) return close();
    setError(null);
    setSheet({ kind: 'replan', preview: replan(changed, team, roster) });
  };

  const onPlayerAction = (playerId: string, action: PlayerAction) => {
    switch (action.kind) {
      case 'sub-now':
        return setSheet({ kind: 'choose-now', outId: playerId, thenOut: false });
      case 'injured':
        if (current.some((s) => s.playerId === playerId)) {
          return setSheet({ kind: 'choose-now', outId: playerId, thenOut: true });
        }
        return void saveAndOfferReplan(withUndo(game, setStatus(game, playerId, { kind: 'out' }), 'Injured'));
      case 'rest':
        return void saveAndOfferReplan(
          withUndo(game, setStatus(game, playerId, { kind: 'resting', segments: action.segments }), 'Rest'),
        );
      case 'available':
        return void saveAndOfferReplan(withUndo(game, setStatus(game, playerId, null), 'Available again'));
      case 'arrived':
        return void saveAndOfferReplan(withUndo(game, markArrived(game, playerId), 'Arrived'));
    }
  };

  const pickNow = (outId: string, inId: string, thenOut: boolean) =>
    confirmOrApply(inId, swapNow(game, team, roster, outId, inId, { thenOut }), (changed) => {
      setPending(null);
      if (thenOut) return void saveAndOfferReplan(withUndo(game, changed, 'Injured'));
      void saveGame(withUndo(game, changed, 'Sub out now'));
      close();
    });

  const pickNext = (outId: string, inId: string) =>
    confirmOrApply(inId, swapNext(game, team, roster, outId, inId), (changed) => {
      void saveGame(withUndo(game, changed, 'Change to the next sub'));
      close();
    });

  const overtime = () => {
    const result = addSegments(game, team, roster);
    if (!result.ok) return setError(result.message);
    setPeekSegment(null);
    void saveGame(withUndo(game, result.game, 'Overtime'));
    close();
  };

  /** End game now (D9): for when time runs out before the plan does. */
  const endNow = () => {
    const from = segmentLabel(game.format, game.current + 1).text;
    const to = segmentLabel(game.format, game.plan.length - 1).text;
    const rest = from === to ? from : `${from} to ${to}`;
    const question = `End the game now, during ${liveLabel.text}? The rest of the plan (${rest}) won’t be counted. You can undo this on the Final screen.`;
    if (!window.confirm(question)) return;
    setPeekSegment(null);
    void saveGame(endGameEarly(game));
    close();
  };

  const playCardsLineup = sheet?.kind === 'play-cards' ? lineupAt(sheet.segment) : undefined;
  const playCardsTitle = sheet?.kind === 'play-cards' ? segmentLabel(game.format, sheet.segment).text : '';

  return (
    <main className="screen game-day">
      <TopBar
        title={<span className="period-title">{label.text}</span>}
        back={paths.team(team.id)}
        action={
          <button type="button" className="link" onClick={() => setSheet({ kind: 'menu' })}>
            Edit
          </button>
        }
      />
      <nav className="scrubber" aria-label={`Segments (${game.current + 1} of ${game.plan.length})`}>
        {periods.map((period) => (
          <div key={period.label} className="scrubber-q">
            <span className="scrubber-qlabel" aria-hidden>
              {period.label}
            </span>
            <div className="scrubber-pills">
              {period.segments.map((seg) => {
                const segText = segmentLabel(game.format, seg.index).text;
                const pillState =
                  isPeeking && seg.index === viewIndex
                    ? 'peeking'
                    : seg.index === game.current
                      ? 'live'
                      : seg.index < game.current
                        ? 'done'
                        : '';
                const statusSuffix =
                  seg.index === game.current ? ' (live)' : seg.index < game.current ? ' (played)' : '';
                return (
                  <button
                    key={seg.index}
                    type="button"
                    className={`scrubber-pill ${pillState}`}
                    aria-label={`${segText}${statusSuffix}`}
                    aria-pressed={seg.index === viewIndex}
                    onClick={() => setPeekSegment(seg.index === game.current ? null : seg.index)}
                  >
                    {seg.of === 1 ? '•' : seg.part}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {isPeeking && (
        <div className="peek-banner" role="status">
          <span>
            {viewIndex < game.current ? 'Played' : 'Peeking'} · {label.text}
          </span>
          <button type="button" onClick={() => setPeekSegment(null)}>
            Live
          </button>
        </div>
      )}

      {!isPeeking && conflicts.length > 0 && (
        <button type="button" className="conflict" onClick={() => void saveAndOfferReplan(game)}>
          <span>
            {[...new Set(conflicts.map((c) => name(c.playerId)))].join(', ')} can't play but{' '}
            {new Set(conflicts.map((c) => c.playerId)).size === 1 ? 'is' : 'are'} still in the plan.
          </span>
          <b>Re-plan</b>
        </button>
      )}

      <section className={`court gd-card ${isPeeking ? 'is-peek' : 'is-active'}`} aria-label="On court now">
        <div className="court-head">
          <h2>
            <span className={isPeeking ? 'peek-dot' : 'live-dot'} aria-hidden />
            {isPeeking ? (viewIndex < game.current ? `Played · ${label.text}` : `Lineup · ${label.text}`) : 'On court'}
          </h2>
          <button
            type="button"
            className={`play-open-btn${isPeeking ? ' peek' : ''}`}
            aria-label={`Play cards for ${label.text}`}
            onClick={() => setSheet({ kind: 'play-cards', segment: viewIndex })}
          >
            Play cards
          </button>
        </div>
        <ul>
          {viewed.map((slot) => {
            const content = (
              <>
                <Jersey number={player(slot.playerId)?.number ?? ''} />
                <span className="court-name">{name(slot.playerId)}</span>
                <PositionChip id={slot.positionId} positions={team.positions} />
                {goingOut.has(slot.playerId) && <span className="badge out">OUT</span>}
              </>
            );
            return (
              <li key={slot.playerId} className={goingOut.has(slot.playerId) ? 'leaving' : ''}>
                {isPeeking ? (
                  <div className="row-btn static">{content}</div>
                ) : (
                  <button
                    type="button"
                    className="row-btn"
                    aria-label={`${name(slot.playerId)}, ${position(slot.positionId)}: change`}
                    onClick={() => setSheet({ kind: 'player', playerId: slot.playerId })}
                  >
                    {content}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="changes gd-card is-next" aria-label="Next change">
        <div className="court-head">
          <h2>{nextLabel ? `Up next · ${nextLabel.text}` : 'Last segment'}</h2>
          {nextIndex !== null && nextLabel && (
            <button
              type="button"
              className="play-open-btn next"
              aria-label={`Play cards for ${nextLabel.text}`}
              onClick={() => setSheet({ kind: 'play-cards', segment: nextIndex })}
            >
              Play cards
            </button>
          )}
        </div>
        {!next && <p className="no-change">This is the final lineup. Tap End game when the game is over.</p>}
        {next && (
          <ul>
            {alignedNext.map((row) => {
              if (row.kind === 'in') {
                const replacesName = name(row.replacesId);
                const content = (
                  <>
                    <Jersey number={player(row.playerId)?.number ?? ''} />
                    <span className="court-name">{name(row.playerId)}</span>
                    <span className="badge replaces-out">
                      <span className="for-word">for</span> <span className="rep-name">{replacesName}</span>
                    </span>
                    <PositionChip id={row.positionId} positions={team.positions} tone="in" />
                  </>
                );
                return (
                  <li key={row.playerId} className="next-row incoming">
                    {isPeeking ? (
                      <div className="row-btn static">{content}</div>
                    ) : (
                      <button
                        type="button"
                        className="row-btn"
                        aria-label={`In: ${name(row.playerId)}${jersey(row.playerId)}, ${position(row.positionId)}, for ${replacesName}. Tap to send in someone else`}
                        onClick={() => setSheet({ kind: 'choose-next', outId: row.playerId })}
                      >
                        {content}
                      </button>
                    )}
                  </li>
                );
              }
              const switched = row.from !== row.to;
              const content = (
                <>
                  <Jersey number={player(row.playerId)?.number ?? ''} />
                  <span className="court-name">{name(row.playerId)}</span>
                  <span className="badge stay">STAY</span>
                  {switched ? (
                    <span
                      className="chip pos switch-pos"
                      aria-label={`moves from ${position(row.from)} to ${position(row.to)}`}
                    >
                      {shortPosition(row.from)}→{shortPosition(row.to)}
                    </span>
                  ) : (
                    <PositionChip id={row.to} positions={team.positions} />
                  )}
                </>
              );
              return (
                <li key={row.playerId} className="next-row staying">
                  {isPeeking ? (
                    <div className="row-btn static">{content}</div>
                  ) : (
                    <button
                      type="button"
                      className="row-btn"
                      aria-label={`Staying: ${name(row.playerId)}${jersey(row.playerId)}, ${position(row.to)}. Tap to send in someone else`}
                      onClick={() => setSheet({ kind: 'choose-next', outId: row.playerId })}
                    >
                      {content}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <footer className="game-footer">
        <button
          type="button"
          className="btn secondary undo"
          disabled={isPeeking || undoLabel(game) === null}
          title={!isPeeking && undoLabel(game) ? `Undo: ${undoLabel(game)}` : undefined}
          onClick={() => {
            setPeekSegment(null);
            void saveGame(undoLast(game));
          }}
        >
          ↶ Undo
        </button>
        {!isPeeking && !next && (
          <button type="button" className="btn secondary undo" onClick={overtime}>
            + OT
          </button>
        )}
        {isPeeking ? (
          <button type="button" className="btn big next return-live" onClick={() => setPeekSegment(null)}>
            Return to live ({liveLabel.text})
          </button>
        ) : (
          <button
            type="button"
            className="btn big next"
            onClick={() => {
              setPeekSegment(null);
              void saveGame(nextSegment(game));
            }}
          >
            {next ? 'Next' : 'End game'}
          </button>
        )}
      </footer>

      {sheet?.kind === 'menu' && (
        <GameMenuSheet
          game={game}
          roster={roster}
          screenMayLock={screenMayLock}
          onPlayer={(playerId) => setSheet({ kind: 'player', playerId })}
          onReplan={() => setSheet({ kind: 'replan', preview: replan(game, team, roster) })}
          onOvertime={overtime}
          onEndGame={endNow}
          onShare={() => setSheet({ kind: 'share' })}
          onClose={close}
        />
      )}
      {sheet?.kind === 'share' && (
        <ShareGameSheet game={game} team={team} roster={roster} onSent={close} onClose={close} />
      )}
      {sheet?.kind === 'play-cards' && playCardsLineup && (
        <PlayCardsModal
          lineup={playCardsLineup}
          byId={byId}
          positions={team.positions}
          segmentTitle={playCardsTitle}
          saved={game.playCards?.[segmentPlayCardKey(sheet.segment)]}
          onSave={(updater) => void updateGamePlayCards(game.id, segmentPlayCardKey(sheet.segment), updater)}
          onClose={close}
        />
      )}
      {sheet?.kind === 'player' && player(sheet.playerId) && (
        <PlayerActionsSheet
          game={game}
          player={player(sheet.playerId)!}
          positions={team.positions}
          onAction={(action) => onPlayerAction(sheet.playerId, action)}
          onClose={close}
        />
      )}
      {sheet?.kind === 'choose-now' && (
        <ChoosePlayerSheet
          title={`Who replaces ${name(sheet.outId)}?`}
          hint={
            sheet.thenOut
              ? `${name(sheet.outId)} will be out for the rest of the game.`
              : 'Only the player who finishes the segment gets credit.'
          }
          candidates={benchFor(game, game.current)}
          byId={byId}
          positions={team.positions}
          spotPosition={current.find((s) => s.playerId === sheet.outId)?.positionId ?? null}
          error={error}
          pending={pending}
          onPick={(inId) => pickNow(sheet.outId, inId, sheet.thenOut)}
          onConfirm={() => pending?.apply()}
          onCancelPending={() => setPending(null)}
          onClose={close}
        />
      )}
      {sheet?.kind === 'choose-next' && (
        <ChoosePlayerSheet
          title={`Send in someone instead of ${name(sheet.outId)}?`}
          hint={`Changes the ${segmentLabel(game.format, game.current + 1).text} lineup only.`}
          candidates={benchFor(game, game.current + 1)}
          byId={byId}
          positions={team.positions}
          spotPosition={lineupAt(game.current + 1)?.find((s) => s.playerId === sheet.outId)?.positionId ?? null}
          error={error}
          pending={pending}
          onPick={(inId) => pickNext(sheet.outId, inId)}
          onConfirm={() => pending?.apply()}
          onCancelPending={() => setPending(null)}
          onClose={close}
        />
      )}
      {sheet?.kind === 'replan' && (
        <ReplanSheet
          game={game}
          preview={sheet.preview}
          byId={byId}
          positions={team.positions}
          onAccept={(planned) => void saveGame(withUndo(game, planned, 'Re-plan')).then(close)}
          onClose={close}
        />
      )}
      {error && !sheet && (
        <p className="error floating" role="alert">
          {error}
        </p>
      )}
    </main>
  );
}

function describeEvent(event: GameEvent, game: Game, byId: Map<string, Player>): string {
  const name = (id: string) => displayPlayerName(byId.get(id));
  const when = segmentLabel(game.format, event.segment).text;
  switch (event.kind) {
    case 'swap-now':
      return `${when}: ${name(event.in)} replaced ${name(event.out)}`;
    case 'swap-next':
      return `${when}: ${name(event.in)} went in instead of ${name(event.out)}`;
    case 'status':
      return `${when}: ${name(event.playerId)} — ${
        event.status ? (statusLabel(event.status, { ...game, current: event.segment }) ?? 'status changed') : 'available again'
      }`;
    case 'replan':
      return `${when}: re-planned (${event.changes} lineup${event.changes === 1 ? '' : 's'} changed)`;
    case 'overtime':
      return `${when}: added ${event.added} overtime segment${event.added === 1 ? '' : 's'}`;
    case 'ended-early':
      return `${when}: game ended early`;
  }
}

/** The finished game: per-player stats (S3), changes from the plan, and CSV export (S5). */
function Summary({ game, team, byId }: { game: Game; team: Team; byId: Map<string, Player> }) {
  const [message, setMessage] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const name = (id: string) => displayPlayerName(byId.get(id));
  const sortName = (id: string) => byId.get(id)?.name ?? 'Unknown';
  const stats = gameStats(game).sort((a, b) => sortName(a.playerId).localeCompare(sortName(b.playerId)));

  const exportCsv = async () => {
    const file = `next5-${slug(team.name) || 'team'}-${game.date}${game.opponent ? `-vs-${slug(game.opponent)}` : ''}.csv`;
    setMessage(await shareCsv(file, gameStatsCsv(game, [...byId.values()], team.positions)));
  };

  return (
    <main className="screen">
      <TopBar title="Final" back={paths.team(team.id)} />
      <Section title={`Playing time${game.opponent ? ` vs ${game.opponent}` : ''}`}>
        <p className="hint">
          Segments played out of {game.played.length}. Plan is the plan when the game started; Sat counts only segments
          the player was available for.
          {endedEarly(game) &&
            ` The game ended early, after ${segmentLabel(game.format, game.played.length - 1).text}, so Plan counts only up to there.`}{' '}
          <HelpLink topic="final">Reading this table</HelpLink>
        </p>
        <div className="grid-scroll">
          <table className="stats-table">
            <thead>
              <tr>
                <th className="name-col">Player</th>
                <th>Plan</th>
                <th>Played</th>
                <th>Sat</th>
                <th className="pos-col">Positions</th>
              </tr>
            </thead>
            <tbody>
              {stats.map((s) => (
                <tr key={s.playerId}>
                  <th className="name-col" scope="row">
                    {name(s.playerId)}
                  </th>
                  <td>{s.planned}</td>
                  <td className={s.played < s.planned ? 'short' : ''}>{s.played}</td>
                  <td>{s.sat}</td>
                  <td className="pos-col">
                    <PositionCounts byPosition={s.byPosition} positions={team.positions} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      {game.events.length > 0 && (
        <Section title="Changes from the plan">
          <ul className="list">
            {game.events.map((event, i) => (
              <li key={i} className="list-item static">
                <span className="list-title event">{describeEvent(event, game, byId)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <footer className="footer static">
        <div className="actions">
          <button type="button" className="btn secondary wide" onClick={() => setSharing(true)}>
            Share game
          </button>
          <button type="button" className="btn secondary wide" onClick={() => void exportCsv()}>
            Export stats (CSV)
          </button>
          {message && (
            <p className="notice" role="status">
              {message}
            </p>
          )}
          <button type="button" className="btn secondary wide" onClick={() => void saveGame(undoSegment(game))}>
            ↶ Undo end of game
          </button>
          <a className="btn secondary wide" href={paths.gameSetup(game.id)}>
            Game setup
          </a>
          <a className="btn wide big" href={paths.team(team.id)}>
            Done
          </a>
        </div>
      </footer>
      {sharing && (
        <ShareGameSheet
          game={game}
          team={team}
          roster={[...byId.values()]}
          onSent={(text) => {
            setMessage(text);
            setSharing(false);
          }}
          onClose={() => setSharing(false)}
        />
      )}
    </main>
  );
}
