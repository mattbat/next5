import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { CourtPoint, Player, Position, StackSide } from '../data/types';
import {
  COURT,
  clampPoint,
  type StackMove,
  type StackPlan,
} from '../domain/playCards';
import type { Lineup, PlayerId } from '../engine';

interface HalfCourtProps {
  lineup: Lineup;
  byId: Map<string, Player>;
  positions: Position[];
  coords: Record<PlayerId, CourtPoint>;
  /** Whether players may be placed behind the baseline (true on the Stack card). */
  allowBaseline: boolean;
  readOnly?: boolean;
  /** Stack card extras: movement arrows, inbounder badge, and step animation state. */
  stackSide?: StackSide;
  stackPlan?: StackPlan;
  showAnnotations?: boolean;
  animStage?: 0 | 1 | 2 | 3 | 4 | 'all';
  onDragStart?: () => void;
  onMove: (playerId: PlayerId, point: CourtPoint) => void;
}

function arrowPath(move: StackMove): string {
  const { from, to, control } = move;
  if (control) return `M ${from.x} ${from.y} Q ${control.x} ${control.y} ${to.x} ${to.y}`;
  return `M ${from.x} ${from.y} L ${to.x} ${to.y}`;
}

/** Label point for the small 1–4 step badge along a movement arrow. */
function badgePoint(move: StackMove): CourtPoint {
  const { from, to, control } = move;
  if (control) {
    // Midpoint of quadratic Bézier at t = 0.5
    return {
      x: 0.25 * from.x + 0.5 * control.x + 0.25 * to.x,
      y: 0.25 * from.y + 0.5 * control.y + 0.25 * to.y,
    };
  }
  return {
    x: from.x + (to.x - from.x) * 0.58,
    y: from.y + (to.y - from.y) * 0.58,
  };
}

/**
 * Interactive half-court diagram with the basket at the top. Players can be
 * freely dragged anywhere inside the court bounds with touch or mouse.
 */
export function HalfCourt({
  lineup,
  byId,
  positions,
  coords,
  allowBaseline,
  readOnly = false,
  stackSide,
  stackPlan,
  showAnnotations = false,
  animStage = 0,
  onDragStart,
  onMove,
}: HalfCourtProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const markerId = useId();
  const [dragging, setDragging] = useState<{ playerId: PlayerId; point: CourtPoint } | null>(null);
  const draggingRef = useRef<{ playerId: PlayerId; point: CourtPoint } | null>(null);

  const shortPos = (positionId: string | null) =>
    positionId === null ? '' : (positions.find((p) => p.id === positionId)?.short ?? positionId);

  const pointFromPointer = (clientX: number, clientY: number): CourtPoint | null => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return null;
    const x = ((clientX - rect.left) / rect.width) * 100;
    const y = ((clientY - rect.top) / rect.height) * 100;
    return clampPoint({ x, y }, allowBaseline);
  };

  const handlePointerDown = (playerId: PlayerId) => (e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (readOnly || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    onDragStart?.();
    const start = coords[playerId] ?? { x: 50, y: 50 };
    const next = { playerId, point: start };
    draggingRef.current = next;
    setDragging(next);
  };

  const handlePointerMove = (playerId: PlayerId) => (e: PointerEvent<HTMLButtonElement>) => {
    if (!draggingRef.current || draggingRef.current.playerId !== playerId) return;
    e.stopPropagation();
    const point = pointFromPointer(e.clientX, e.clientY);
    if (!point) return;
    const next = { playerId, point };
    draggingRef.current = next;
    setDragging(next);
  };

  const finishDrag = (playerId: PlayerId, commit: boolean) => {
    const active = draggingRef.current;
    if (!active || active.playerId !== playerId) return;
    draggingRef.current = null;
    setDragging(null);
    if (commit) onMove(playerId, active.point);
  };

  const handleKeyDown = (playerId: PlayerId) => (e: KeyboardEvent<HTMLButtonElement>) => {
    if (readOnly) return;
    const step = e.shiftKey ? 5 : 2;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step;
    else if (e.key === 'ArrowDown') dy = step;
    else return;
    e.preventDefault();
    e.stopPropagation();
    onDragStart?.();
    const cur = coords[playerId] ?? { x: 50, y: 50 };
    onMove(playerId, clampPoint({ x: cur.x + dx, y: cur.y + dy }, allowBaseline));
  };

  const stepByPlayer = new Map<PlayerId, StackMove>();
  if (stackPlan) {
    for (const move of stackPlan.moves) stepByPlayer.set(move.playerId, move);
  }

  return (
    <div ref={stageRef} className="court-stage" data-animating={animStage !== 0 ? 'true' : undefined}>
      <svg className="court-svg" viewBox="0 0 100 100" aria-hidden="true">
        <defs>
          <marker
            id={`${markerId}-arrow`}
            viewBox="0 0 10 10"
            refX="7.5"
            refY="5"
            markerWidth="5.5"
            markerHeight="5.5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1.2 L 8.5 5 L 0 8.8 z" className="court-arrow-head" />
          </marker>
          <marker
            id={`${markerId}-arrow-active`}
            viewBox="0 0 10 10"
            refX="7.5"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1.2 L 8.5 5 L 0 8.8 z" className="court-arrow-head active" />
          </marker>
        </defs>

        {/* Out-of-bounds strip behind the baseline */}
        <rect x="0" y="0" width="100" height={COURT.baselineY} className="court-oob" />
        {allowBaseline && (
          <text x="50" y="6.8" textAnchor="middle" className="court-oob-label">
            BASELINE
          </text>
        )}

        {/* Half-court hardwood floor */}
        <rect
          x={COURT.leftSidelineX}
          y={COURT.baselineY}
          width={COURT.rightSidelineX - COURT.leftSidelineX}
          height={COURT.halfCourtY - COURT.baselineY}
          className="court-floor"
        />

        {/* Paint / lane */}
        <rect
          x={COURT.laneLeftX}
          y={COURT.baselineY}
          width={COURT.laneRightX - COURT.laneLeftX}
          height={COURT.freeThrowY - COURT.baselineY}
          className="court-paint"
        />

        {/* Free-throw circle: solid bottom half, dashed top half */}
        <path
          d={`M ${COURT.laneLeftX} ${COURT.freeThrowY} A 13 13 0 0 0 ${COURT.laneRightX} ${COURT.freeThrowY}`}
          className="court-line"
        />
        <path
          d={`M ${COURT.laneLeftX} ${COURT.freeThrowY} A 13 13 0 0 1 ${COURT.laneRightX} ${COURT.freeThrowY}`}
          className="court-line dashed"
        />

        {/* 3-point arc */}
        <path
          d={`M 9 ${COURT.baselineY} L 9 24 A 41.3 41.3 0 0 0 91 24 L 91 ${COURT.baselineY}`}
          className="court-line"
        />

        {/* Outer boundary (baseline, sidelines, half-court line) */}
        <rect
          x={COURT.leftSidelineX}
          y={COURT.baselineY}
          width={COURT.rightSidelineX - COURT.leftSidelineX}
          height={COURT.halfCourtY - COURT.baselineY}
          className="court-line outer"
        />

        {/* Lane boundary */}
        <rect
          x={COURT.laneLeftX}
          y={COURT.baselineY}
          width={COURT.laneRightX - COURT.laneLeftX}
          height={COURT.freeThrowY - COURT.baselineY}
          className="court-line"
        />

        {/* Lane hash marks (3 marks going up from baseline toward free-throw line) */}
        {COURT.laneHashesY.map((hy, idx) => (
          <g key={hy}>
            <line
              x1={COURT.laneLeftX - 2.4}
              y1={hy}
              x2={COURT.laneLeftX}
              y2={hy}
              className={`court-line hash ${idx === 2 && stackSide === 'left' ? 'third-hash' : ''}`}
            />
            <line
              x1={COURT.laneRightX}
              y1={hy}
              x2={COURT.laneRightX + 2.4}
              y2={hy}
              className={`court-line hash ${idx === 2 && stackSide === 'right' ? 'third-hash' : ''}`}
            />
          </g>
        ))}

        {/* Restricted area arc */}
        <path d="M 43 18.5 A 7 7 0 0 0 57 18.5" className="court-line thin" />

        {/* Backboard & hoop */}
        <line x1="43" y1={COURT.backboardY} x2="57" y2={COURT.backboardY} className="court-backboard" />
        <line x1={COURT.hoopX} y1={COURT.backboardY} x2={COURT.hoopX} y2={COURT.hoopY - 2.4} className="court-rim" />
        <circle cx={COURT.hoopX} cy={COURT.hoopY} r="2.4" className="court-rim" />

        {/* Center circle top arc at half-court line */}
        <path d={`M 38 ${COURT.halfCourtY} A 12 12 0 0 1 62 ${COURT.halfCourtY}`} className="court-line" />

        {/* Stack movement annotations */}
        {showAnnotations &&
          stackPlan?.moves.map((move) => {
            const isActive = animStage === 'all' || (typeof animStage === 'number' && animStage === move.step);
            const isDone = typeof animStage === 'number' && animStage > move.step;
            const badge = badgePoint(move);
            return (
              <g
                key={move.playerId}
                className={`court-annotation ${isActive ? 'active' : isDone ? 'done' : ''}`}
                data-testid={`stack-arrow-${move.step}`}
              >
                <path
                  d={arrowPath(move)}
                  className="court-arrow"
                  markerEnd={`url(#${markerId}-${isActive ? 'arrow-active' : 'arrow'})`}
                />
                <circle cx={badge.x} cy={badge.y} r="3" className="court-step-bg" />
                <text x={badge.x} y={badge.y + 1.1} textAnchor="middle" className="court-step-num">
                  {move.step}
                </text>
              </g>
            );
          })}
      </svg>

      {/* Draggable player tokens */}
      {lineup.map((slot) => {
        const player = byId.get(slot.playerId);
        const name = player?.name ?? 'Unknown';
        const number = player?.number ?? '';
        const pos = shortPos(slot.positionId);
        const isDragging = dragging?.playerId === slot.playerId;
        const point = isDragging ? dragging.point : (coords[slot.playerId] ?? { x: 50, y: 50 });
        const isInbounder = stackPlan?.inbounderId === slot.playerId;
        const move = stepByPlayer.get(slot.playerId);
        const isActiveMover =
          move !== undefined &&
          (animStage === 'all' || (typeof animStage === 'number' && animStage === move.step));

        return (
          <button
            key={slot.playerId}
            type="button"
            data-player-token={slot.playerId}
            className={`player-token ${isDragging ? 'dragging' : ''} ${isInbounder ? 'inbounder' : ''} ${isActiveMover ? 'moving' : ''}`}
            style={{ left: `${point.x}%`, top: `${point.y}%` }}
            aria-label={`${name}${number ? ` #${number}` : ''}${pos ? `, ${pos}` : ''}${isInbounder ? ', inbounder' : ''}${move ? `, stack position ${move.step}` : ''}. Drag to move.`}
            onPointerDown={handlePointerDown(slot.playerId)}
            onPointerMove={handlePointerMove(slot.playerId)}
            onPointerUp={(e) => {
              e.stopPropagation();
              finishDrag(slot.playerId, true);
            }}
            onPointerCancel={(e) => {
              e.stopPropagation();
              finishDrag(slot.playerId, false);
            }}
            onKeyDown={handleKeyDown(slot.playerId)}
          >
            <span className="token-disc">
              <span className="token-badge">{number || pos || '•'}</span>
              {number && pos && <span className="token-pos">{pos}</span>}
              {isInbounder && (
                <span className="token-ball" aria-hidden="true" title="Inbounder">
                  🏀
                </span>
              )}
              {showAnnotations && move && (
                <span className="token-step" aria-hidden="true">
                  {move.step}
                </span>
              )}
            </span>
            <span className="token-name">{name}</span>
          </button>
        );
      })}
    </div>
  );
}
