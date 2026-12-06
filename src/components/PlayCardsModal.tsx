import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from 'react';
import type {
  CourtPoint,
  DefenseFormation,
  LineupPlayCards,
  OffenseFormation,
  PlayCardKind,
  Player,
  Position,
  StackSide,
} from '../data/types';
import {
  CARD_ORDER,
  DEFAULT_DEFENSE_FORMATION,
  animatedStackPositions,
  computeStackPlan,
  defaultDefensePositions,
  defaultOffenseFormation,
  defaultOffensePositions,
  defaultStackPositions,
  isSidelineStack,
  mirrorPositions,
  resolvePlayCards,
} from '../domain/playCards';
import { BALL_PRESETS, DEFAULT_BALL_POINT, computeZoneDefense } from '../domain/zoneDefense';
import type { Lineup, PlayerId } from '../engine';
import { HalfCourt } from './HalfCourt';

const CARD_TITLES = {
  offense: 'Offense',
  defense: 'Defense',
  stack: 'Inbounding Stack',
} as const;

const OFFENSE_OPTIONS: { value: OffenseFormation; label: string }[] = [
  { value: '1-2-2', label: '1-2-2' },
  { value: '2-2-1', label: '2-2-1' },
];

const DEFENSE_OPTIONS: { value: DefenseFormation; label: string }[] = [
  { value: '2-3', label: '2-3 Zone' },
  { value: '3-2', label: '3-2 Zone' },
  { value: 'box-1', label: 'Box & 1' },
];

const STACK_SIDES: { value: StackSide; label: string }[] = [
  { value: 'left', label: 'Left lane' },
  { value: 'right', label: 'Right lane' },
  { value: 'left-sideline', label: 'Left side' },
  { value: 'right-sideline', label: 'Right side' },
];

export type AnimStage = 0 | 1 | 2 | 3 | 4 | 'all';

interface PlayCardsModalProps {
  lineup: Lineup;
  byId: Map<string, Player>;
  positions: Position[];
  segmentTitle: string;
  saved: LineupPlayCards | undefined;
  readOnly?: boolean;
  /**
   * Optional per-card lineup resolver (used in Practice so generic position
   * circles adapt to each card's active formation, e.g. 2-2-1 vs 1-2-2).
   */
  resolveLineup?: (
    kind: PlayCardKind,
    offenseFormation: OffenseFormation,
    defenseFormation: DefenseFormation,
  ) => { lineup: Lineup; byId: Map<string, Player> };
  /** Optional extra control rendered in the card toolbar (e.g. Players picker in Practice). */
  toolbarAction?: ReactNode;
  /** Pauses modal keyboard/swipe navigation while an overlay sheet is open above it. */
  suspended?: boolean;
  onSave: (updater: (current: LineupPlayCards | undefined) => LineupPlayCards | undefined) => void;
  onClose: () => void;
}

/**
 * Fullscreen play-card deck for a unique 5-player lineup:
 * Offense → Defense → Inbounding Stack. Swipe left/right to step through cards;
 * swiping past the last card returns to the lineup screen.
 */
export function PlayCardsModal({
  lineup,
  byId,
  positions,
  segmentTitle,
  saved,
  readOnly = false,
  resolveLineup,
  toolbarAction,
  suspended = false,
  onSave,
  onClose,
}: PlayCardsModalProps) {
  const [cardIndex, setCardIndex] = useState(0);
  const [showAnnotations, setShowAnnotations] = useState(false);
  const [showZones, setShowZones] = useState(false);
  const [ballPoint, setBallPoint] = useState<CourtPoint>(DEFAULT_BALL_POINT);
  const [animStage, setAnimStage] = useState<AnimStage>(0);
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  const kind = CARD_ORDER[cardIndex]!;
  const offenseFormation = saved?.offense?.formation ?? defaultOffenseFormation(lineup);
  const defenseFormation = saved?.defense?.formation ?? DEFAULT_DEFENSE_FORMATION;
  const active = resolveLineup ? resolveLineup(kind, offenseFormation, defenseFormation) : { lineup, byId };
  const resolved = resolvePlayCards(active.lineup, saved);
  const stackPlan = computeStackPlan(active.lineup, resolved.stack.positions, resolved.stack.side);
  const zoneState =
    kind === 'defense' && showZones
      ? computeZoneDefense(active.lineup, resolved.defense.positions, resolved.defense.formation, ballPoint)
      : undefined;

  const goCard = (next: number) => {
    setAnimStage(0);
    setBallPoint(DEFAULT_BALL_POINT);
    if (next >= CARD_ORDER.length) {
      onClose();
      return;
    }
    setCardIndex(Math.max(0, next));
  };

  // Keyboard navigation: Left/Right switches cards, Escape closes.
  useEffect(() => {
    if (suspended) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const onToken = target?.closest('[data-player-token]') || target?.closest('[data-ball-token]');
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight' && !onToken) {
        goCard(cardIndex + 1);
      } else if (e.key === 'ArrowLeft' && !onToken) {
        if (cardIndex > 0) goCard(cardIndex - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (suspended) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-player-token]') || target?.closest('[data-ball-token]') || target?.closest('button')) {
      touchStart.current = null;
      return;
    }
    const t = e.touches[0];
    touchStart.current = t ? { x: t.clientX, y: t.clientY } : null;
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    if (suspended) return;
    const start = touchStart.current;
    touchStart.current = null;
    const t = e.changedTouches[0];
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.15) return;
    if (dx < 0) goCard(cardIndex + 1);
    else if (cardIndex > 0) goCard(cardIndex - 1);
  };

  // Persistence helpers

  const movePlayer = (playerId: PlayerId, point: CourtPoint) => {
    if (readOnly) return;
    if (kind === 'offense') {
      const formation = resolved.offense.formation;
      const nextPositions = { ...resolved.offense.positions, [playerId]: point };
      onSave((cur) => ({ ...cur, offense: { formation, positions: nextPositions } }));
    } else if (kind === 'defense') {
      const formation = resolved.defense.formation;
      const nextPositions = { ...resolved.defense.positions, [playerId]: point };
      onSave((cur) => ({ ...cur, defense: { formation, positions: nextPositions } }));
    } else {
      const side = resolved.stack.side;
      const nextPositions = { ...resolved.stack.positions, [playerId]: point };
      onSave((cur) => ({ ...cur, stack: { side, positions: nextPositions } }));
    }
  };

  const setOffenseFormation = (formation: OffenseFormation) => {
    if (readOnly) return;
    const nextLineup = resolveLineup ? resolveLineup('offense', formation, defenseFormation).lineup : lineup;
    const defaults = defaultOffensePositions(nextLineup, formation);
    onSave((cur) => ({ ...cur, offense: { formation, positions: defaults } }));
  };

  const setDefenseFormation = (formation: DefenseFormation) => {
    if (readOnly) return;
    setBallPoint(DEFAULT_BALL_POINT);
    const nextLineup = resolveLineup ? resolveLineup('defense', offenseFormation, formation).lineup : lineup;
    const defaults = defaultDefensePositions(nextLineup, formation);
    onSave((cur) => ({ ...cur, defense: { formation, positions: defaults } }));
  };

  const setStackSide = (side: StackSide) => {
    if (readOnly || side === resolved.stack.side) return;
    setAnimStage(0);
    const sameOrientation = isSidelineStack(side) === isSidelineStack(resolved.stack.side);
    const nextPositions = sameOrientation
      ? mirrorPositions(resolved.stack.positions)
      : defaultStackPositions(active.lineup, side);
    onSave((cur) => ({ ...cur, stack: { side, positions: nextPositions } }));
  };

  const resetCurrentCard = () => {
    setAnimStage(0);
    if (kind === 'defense') setBallPoint(DEFAULT_BALL_POINT);
    if (readOnly) return;
    if (kind === 'offense') {
      const formation = resolved.offense.formation;
      onSave((cur) => ({ ...cur, offense: { formation, positions: defaultOffensePositions(active.lineup, formation) } }));
    } else if (kind === 'defense') {
      const formation = resolved.defense.formation;
      onSave((cur) => ({ ...cur, defense: { formation, positions: defaultDefensePositions(active.lineup, formation) } }));
    } else {
      const side = resolved.stack.side;
      onSave((cur) => ({ ...cur, stack: { side, positions: defaultStackPositions(active.lineup, side) } }));
    }
  };

  // Stack animation handlers
  const togglePlayAll = () => {
    setAnimStage((cur) => (cur === 'all' ? 0 : 'all'));
  };

  const stepNext = () => {
    const maxStep = stackPlan.moves.length;
    setAnimStage((cur) => {
      if (cur === 'all') return 1;
      if (cur >= maxStep) return 0;
      return (cur + 1) as AnimStage;
    });
  };

  const displayedCoords =
    kind === 'offense'
      ? resolved.offense.positions
      : kind === 'defense'
        ? (zoneState ? zoneState.shiftedPositions : resolved.defense.positions)
        : animatedStackPositions(resolved.stack.positions, stackPlan, animStage);

  return (
    <div
      className="play-cards"
      role="dialog"
      aria-modal="true"
      aria-label={`Play cards: ${CARD_TITLES[kind]}`}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <header className="play-cards-head">
        <div className="play-cards-meta">
          <span className="play-cards-seg">{segmentTitle}</span>
          <h2 className="play-cards-title">{CARD_TITLES[kind]}</h2>
        </div>
        <button type="button" className="btn secondary play-cards-close" onClick={onClose}>
          Done
        </button>
      </header>

      <div className="play-cards-controls">
        {kind === 'offense' && (
          <div className="play-cards-bar">
            <div className="play-pills" role="radiogroup" aria-label="Offense formation">
              {OFFENSE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={resolved.offense.formation === opt.value}
                  className={resolved.offense.formation === opt.value ? 'on' : ''}
                  disabled={readOnly}
                  onClick={() => setOffenseFormation(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {!readOnly && (
              <button type="button" className="play-chip" onClick={resetCurrentCard}>
                ↺ Reset
              </button>
            )}
            {toolbarAction}
          </div>
        )}

        {kind === 'defense' && (
          <>
            <div className="play-cards-bar">
              <div className="play-pills" role="radiogroup" aria-label="Defense formation">
                {DEFENSE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={resolved.defense.formation === opt.value}
                    className={resolved.defense.formation === opt.value ? 'on' : ''}
                    disabled={readOnly}
                    onClick={() => setDefenseFormation(opt.value)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="play-cards-bar">
              <button
                type="button"
                aria-pressed={showZones}
                className={`play-chip ${showZones ? 'on' : ''}`}
                onClick={() => {
                  setShowZones((v) => {
                    if (v) setBallPoint(DEFAULT_BALL_POINT);
                    return !v;
                  });
                }}
              >
                {showZones ? 'Zones: On' : 'Zones: Off'}
              </button>
              {!readOnly && (
                <button type="button" className="play-chip" onClick={resetCurrentCard}>
                  ↺ Reset
                </button>
              )}
              {toolbarAction}
            </div>
            {showZones && zoneState && (
              <div className="play-cards-bar zone-ball-bar">
                <span className="ball-bar-label" aria-hidden="true">
                  🏀
                </span>
                <div className="play-pills ball-pills" role="group" aria-label="Ball position">
                  {BALL_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={zoneState.preset === preset.id}
                      className={zoneState.preset === preset.id ? 'on' : ''}
                      onClick={() => setBallPoint(preset.point)}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {kind === 'stack' && (
          <>
            <div className="play-cards-bar">
              <div className="play-pills stack-pills" role="radiogroup" aria-label="Stack side">
                {STACK_SIDES.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={resolved.stack.side === opt.value}
                    className={resolved.stack.side === opt.value ? 'on' : ''}
                    disabled={readOnly}
                    onClick={() => setStackSide(opt.value)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="play-cards-bar">
              <button
                type="button"
                aria-pressed={showAnnotations}
                className={`play-chip ${showAnnotations ? 'on' : ''}`}
                onClick={() => setShowAnnotations((v) => !v)}
              >
                {showAnnotations ? 'Arrows: On' : 'Arrows: Off'}
              </button>
              {!readOnly && (
                <button type="button" className="play-chip" onClick={resetCurrentCard}>
                  ↺ Reset
                </button>
              )}
              {toolbarAction}
            </div>
            <div className="play-cards-bar stack-anim">
              <button
                type="button"
                className={`play-chip ${animStage === 'all' ? 'on' : ''}`}
                onClick={togglePlayAll}
              >
                {animStage === 'all' ? '↺ Stack' : '▶ Play all'}
              </button>
              <button
                type="button"
                className={`play-chip ${typeof animStage === 'number' && animStage > 0 ? 'on' : ''}`}
                onClick={stepNext}
              >
                {typeof animStage === 'number' && animStage > 0
                  ? animStage >= stackPlan.moves.length
                    ? `Step ${animStage}/${stackPlan.moves.length} · ↺`
                    : `Step ${animStage}/${stackPlan.moves.length} →`
                  : 'Step 1→4'}
              </button>
              {animStage !== 0 && (
                <button type="button" className="play-chip" onClick={() => setAnimStage(0)}>
                  Stop
                </button>
              )}
            </div>
          </>
        )}
      </div>

      <div className="play-cards-body">
        <HalfCourt
          lineup={active.lineup}
          byId={active.byId}
          positions={positions}
          coords={displayedCoords}
          allowBaseline={kind === 'stack'}
          readOnly={readOnly}
          stackSide={kind === 'stack' ? resolved.stack.side : undefined}
          stackPlan={kind === 'stack' ? stackPlan : undefined}
          showAnnotations={kind === 'stack' && showAnnotations}
          animStage={kind === 'stack' ? animStage : 0}
          zoneDefense={zoneState}
          onMoveBall={zoneState ? setBallPoint : undefined}
          onDragStart={(playerId) => {
            if (animStage !== 0) setAnimStage(0);
            if (kind === 'defense' && zoneState?.playerRoles[playerId]?.shifted) {
              setBallPoint(DEFAULT_BALL_POINT);
            }
          }}
          onMove={movePlayer}
        />
      </div>

      <footer className="play-cards-foot">
        <button
          type="button"
          className="btn secondary play-nav-btn"
          disabled={cardIndex === 0}
          onClick={() => goCard(cardIndex - 1)}
        >
          ‹ Back
        </button>
        <div className="play-dots" role="tablist" aria-label="Play cards">
          {CARD_ORDER.map((card, i) => (
            <button
              key={card}
              type="button"
              role="tab"
              aria-selected={i === cardIndex}
              aria-label={CARD_TITLES[card]}
              className={`play-dot ${i === cardIndex ? 'on' : ''}`}
              onClick={() => goCard(i)}
            />
          ))}
        </div>
        <button type="button" className="btn play-nav-btn" onClick={() => goCard(cardIndex + 1)}>
          {cardIndex === CARD_ORDER.length - 1 ? 'Done' : 'Next ›'}
        </button>
      </footer>
    </div>
  );
}
