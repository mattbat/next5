import { useId, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import type { CourtPoint, Player, Position, StackSide } from '../data/types';
import {
  COURT,
  SIDELINE_STACK_Y,
  clampPoint,
  isGenericPlayerId,
  isSidelineStack,
  type StackMove,
  type StackPlan,
} from '../domain/playCards';
import { shortPlayerName } from '../domain/playerName';
import {
  clampBallPoint,
  smoothClosedPath,
  type ZoneDefenseState,
} from '../domain/zoneDefense';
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
  /** Defense card extras: semi-transparent zone overlays and draggable ball. */
  zoneDefense?: ZoneDefenseState;
  onMoveBall?: (point: CourtPoint) => void;
  onDragStart?: (playerId: PlayerId) => void;
  onMove: (playerId: PlayerId, point: CourtPoint) => void;
}

/**
 * SVG height for a 100-unit-wide half court (100×130) so the court fills the
 * phone screen generously and player discs + names stay large and huddle-readable.
 */
const VIEW_H = 130;
const sy = (y: number) => (y * VIEW_H) / 100;

function arrowPath(move: StackMove): string {
  const { from, to, control } = move;
  const fx = from.x;
  const fy = sy(from.y);
  const tx = to.x;
  const ty = sy(to.y);
  const cx = control ? control.x : tx;
  const cy = control ? sy(control.y) : ty;
  // Pull the start outside the player disc so arrows stay clean and uncluttered.
  const sdx = cx - fx;
  const sdy = cy - fy;
  const slen = Math.hypot(sdx, sdy) || 1;
  const padStart = Math.min(6.2, slen * 0.25);
  const sx = fx + (sdx / slen) * padStart;
  const syStart = fy + (sdy / slen) * padStart;

  if (control) return `M ${sx} ${syStart} Q ${cx} ${cy} ${tx} ${ty}`;
  return `M ${sx} ${syStart} L ${tx} ${ty}`;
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
  zoneDefense,
  onMoveBall,
  onDragStart,
  onMove,
}: HalfCourtProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const markerId = useId();
  const [dragging, setDragging] = useState<{ playerId: PlayerId; point: CourtPoint } | null>(null);
  const draggingRef = useRef<{ playerId: PlayerId; point: CourtPoint; moved: boolean } | null>(null);
  const [draggingBall, setDraggingBall] = useState(false);
  const draggingBallRef = useRef(false);

  const shortPos = (positionId: string | null) =>
    positionId === null ? '' : (positions.find((p) => p.id === positionId)?.short ?? positionId);

  const rawPointFromPointer = (clientX: number, clientY: number): CourtPoint | null => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * 100,
      y: ((clientY - rect.top) / rect.height) * 100,
    };
  };

  const pointFromPointer = (clientX: number, clientY: number): CourtPoint | null => {
    const raw = rawPointFromPointer(clientX, clientY);
    return raw ? clampPoint(raw, allowBaseline) : null;
  };

  const handlePointerDown = (playerId: PlayerId) => (e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (readOnly || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    onDragStart?.(playerId);
    const start = coords[playerId] ?? { x: 50, y: 50 };
    const next = { playerId, point: start, moved: false };
    draggingRef.current = next;
    setDragging({ playerId, point: start });
  };

  const handlePointerMove = (playerId: PlayerId) => (e: PointerEvent<HTMLButtonElement>) => {
    if (!draggingRef.current || draggingRef.current.playerId !== playerId) return;
    e.stopPropagation();
    const point = pointFromPointer(e.clientX, e.clientY);
    if (!point) return;
    const next = { playerId, point, moved: true };
    draggingRef.current = next;
    setDragging({ playerId, point });
  };

  const finishDrag = (playerId: PlayerId, commit: boolean) => {
    const active = draggingRef.current;
    if (!active || active.playerId !== playerId) return;
    draggingRef.current = null;
    setDragging(null);
    if (commit && active.moved) onMove(playerId, active.point);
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
    onDragStart?.(playerId);
    const cur = coords[playerId] ?? { x: 50, y: 50 };
    onMove(playerId, clampPoint({ x: cur.x + dx, y: cur.y + dy }, allowBaseline));
  };

  // Draggable basketball handlers (ephemeral huddle demo; works even in readOnly mode)
  const handleBallPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!onMoveBall || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    draggingBallRef.current = true;
    setDraggingBall(true);
  };

  const handleBallPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (!draggingBallRef.current || !onMoveBall) return;
    e.stopPropagation();
    const raw = rawPointFromPointer(e.clientX, e.clientY);
    if (!raw) return;
    onMoveBall(clampBallPoint(raw));
  };

  const finishBallDrag = () => {
    if (!draggingBallRef.current) return;
    draggingBallRef.current = false;
    setDraggingBall(false);
  };

  const handleBallKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!onMoveBall || !zoneDefense) return;
    const step = e.shiftKey ? 6 : 3;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step;
    else if (e.key === 'ArrowDown') dy = step;
    else return;
    e.preventDefault();
    e.stopPropagation();
    onMoveBall(clampBallPoint({ x: zoneDefense.ball.x + dx, y: zoneDefense.ball.y + dy }));
  };

  const stepByPlayer = new Map<PlayerId, StackMove>();
  if (stackPlan) {
    for (const move of stackPlan.moves) stepByPlayer.set(move.playerId, move);
  }

  const isSideline = stackSide !== undefined && isSidelineStack(stackSide);

  return (
    <div
      ref={stageRef}
      className={`court-stage ${isSideline ? 'sideline-stack' : ''}`}
      data-animating={animStage !== 0 ? 'true' : undefined}
      data-ball-dragging={draggingBall ? 'true' : undefined}
    >
      <svg className="court-svg" viewBox={`0 0 100 ${VIEW_H}`} aria-hidden="true">
        <defs>
          <clipPath id={`${markerId}-floor-clip`}>
            <rect
              x={COURT.leftSidelineX}
              y={sy(COURT.baselineY)}
              width={COURT.rightSidelineX - COURT.leftSidelineX}
              height={sy(COURT.halfCourtY - COURT.baselineY)}
            />
          </clipPath>
          <marker
            id={`${markerId}-arrow`}
            viewBox="0 0 10 10"
            refX="7.5"
            refY="5"
            markerWidth="4.5"
            markerHeight="4.5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1.6 L 8.5 5 L 0 8.4 z" className="court-arrow-head" />
          </marker>
          <marker
            id={`${markerId}-arrow-active`}
            viewBox="0 0 10 10"
            refX="7.5"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1.6 L 8.5 5 L 0 8.4 z" className="court-arrow-head active" />
          </marker>
        </defs>

        {/* Out-of-bounds strip behind the baseline */}
        <rect x="0" y="0" width="100" height={sy(COURT.baselineY)} className="court-oob" />

        {/* Half-court hardwood floor */}
        <rect
          x={COURT.leftSidelineX}
          y={sy(COURT.baselineY)}
          width={COURT.rightSidelineX - COURT.leftSidelineX}
          height={sy(COURT.halfCourtY - COURT.baselineY)}
          className="court-floor"
        />

        {/* Paint / lane */}
        <rect
          x={COURT.laneLeftX}
          y={sy(COURT.baselineY)}
          width={COURT.laneRightX - COURT.laneLeftX}
          height={sy(COURT.freeThrowY - COURT.baselineY)}
          className="court-paint"
        />

        {/* Zone defense shaded areas (clipped to the floor, rendered below court lines) */}
        {zoneDefense && (
          <g className="court-zones" clipPath={`url(#${markerId}-floor-clip)`}>
            {zoneDefense.areas.map((area) => {
              const tx = area.zoneShift.dx;
              const ty = sy(area.zoneShift.dy);
              return (
                <path
                  key={`${zoneDefense.formation}-${area.slotId}`}
                  d={smoothClosedPath(area.vertices, sy)}
                  className={`court-zone-area zone-color-${area.colorIndex}`}
                  data-testid={`zone-area-${area.slotId}`}
                  data-zone-shift={`${area.zoneShift.dx},${area.zoneShift.dy}`}
                  style={{ transform: `translate(${tx}px, ${ty}px)` }}
                />
              );
            })}
          </g>
        )}

        {/* Free-throw circle: solid bottom half, dashed top half */}
        <path
          d={`M ${COURT.laneLeftX} ${sy(COURT.freeThrowY)} A 13 13 0 0 0 ${COURT.laneRightX} ${sy(COURT.freeThrowY)}`}
          className="court-line"
        />
        <path
          d={`M ${COURT.laneLeftX} ${sy(COURT.freeThrowY)} A 13 13 0 0 1 ${COURT.laneRightX} ${sy(COURT.freeThrowY)}`}
          className="court-line dashed"
        />

        {/* 3-point arc */}
        <path
          d={`M 7.5 ${sy(COURT.baselineY)} L 7.5 ${sy(25.5)} A 43 43 0 0 0 92.5 ${sy(25.5)} L 92.5 ${sy(COURT.baselineY)}`}
          className="court-line"
        />

        {/* Outer boundary (baseline, sidelines, half-court line) */}
        <rect
          x={COURT.leftSidelineX}
          y={sy(COURT.baselineY)}
          width={COURT.rightSidelineX - COURT.leftSidelineX}
          height={sy(COURT.halfCourtY - COURT.baselineY)}
          className="court-line outer"
        />

        {/* Lane boundary */}
        <rect
          x={COURT.laneLeftX}
          y={sy(COURT.baselineY)}
          width={COURT.laneRightX - COURT.laneLeftX}
          height={sy(COURT.freeThrowY - COURT.baselineY)}
          className="court-line"
        />

        {/* Lane hash marks (3 marks going up from baseline toward free-throw line) */}
        {COURT.laneHashesY.map((hy, idx) => (
          <g key={hy}>
            <line
              x1={COURT.laneLeftX - 2.4}
              y1={sy(hy)}
              x2={COURT.laneLeftX}
              y2={sy(hy)}
              className={`court-line hash ${idx === 2 && stackSide === 'left' ? 'third-hash' : ''}`}
            />
            <line
              x1={COURT.laneRightX}
              y1={sy(hy)}
              x2={COURT.laneRightX + 2.4}
              y2={sy(hy)}
              className={`court-line hash ${idx === 2 && stackSide === 'right' ? 'third-hash' : ''}`}
            />
          </g>
        ))}

        {/* Restricted area arc */}
        <path d={`M 43 ${sy(COURT.hoopY)} A 7 7 0 0 0 57 ${sy(COURT.hoopY)}`} className="court-line thin" />

        {/* Backboard & hoop */}
        <line x1="43" y1={sy(COURT.backboardY)} x2="57" y2={sy(COURT.backboardY)} className="court-backboard" />
        <line
          x1={COURT.hoopX}
          y1={sy(COURT.backboardY)}
          x2={COURT.hoopX}
          y2={sy(COURT.hoopY) - 2.4}
          className="court-rim"
        />
        <circle cx={COURT.hoopX} cy={sy(COURT.hoopY)} r="2.4" className="court-rim" />

        {/* Center circle top arc at half-court line */}
        <path d={`M 38 ${sy(COURT.halfCourtY)} A 12 12 0 0 1 62 ${sy(COURT.halfCourtY)}`} className="court-line" />

        {/* Sideline inbounding spot mark (midway between top of 3-point arc and half-court) */}
        {stackSide === 'left-sideline' && (
          <line
            x1={COURT.leftSidelineX}
            y1={sy(SIDELINE_STACK_Y)}
            x2={COURT.leftSidelineX + 2.6}
            y2={sy(SIDELINE_STACK_Y)}
            className="court-line hash third-hash"
          />
        )}
        {stackSide === 'right-sideline' && (
          <line
            x1={COURT.rightSidelineX - 2.6}
            y1={sy(SIDELINE_STACK_Y)}
            x2={COURT.rightSidelineX}
            y2={sy(SIDELINE_STACK_Y)}
            className="court-line hash third-hash"
          />
        )}

        {/* Stack movement annotations (simple directional arrows, no extra badges) */}
        {showAnnotations &&
          stackPlan?.moves.map((move) => {
            const isActive = animStage === 'all' || (typeof animStage === 'number' && animStage === move.step);
            const isDimmed = typeof animStage === 'number' && animStage > 0 && animStage !== move.step;
            return (
              <g
                key={move.playerId}
                className={`court-annotation ${isActive ? 'active' : isDimmed ? 'done' : ''}`}
                data-testid={`stack-arrow-${move.step}`}
              >
                <path
                  d={arrowPath(move)}
                  className="court-arrow"
                  markerEnd={`url(#${markerId}-${isActive ? 'arrow-active' : 'arrow'})`}
                />
              </g>
            );
          })}
      </svg>

      {/* Draggable player tokens */}
      {lineup.map((slot) => {
        const player = byId.get(slot.playerId);
        const name = player
          ? isGenericPlayerId(slot.playerId)
            ? player.name
            : shortPlayerName(player.name)
          : 'Unknown';
        const number = player?.number ?? '';
        const pos = shortPos(slot.positionId);
        const isDragging = dragging?.playerId === slot.playerId;
        const point = isDragging ? dragging.point : (coords[slot.playerId] ?? { x: 50, y: 50 });
        const isInbounder = stackPlan?.inbounderId === slot.playerId;
        const move = stepByPlayer.get(slot.playerId);
        const isActiveMover =
          move !== undefined &&
          (animStage === 'all' || (typeof animStage === 'number' && animStage === move.step));
        const zoneRole = zoneDefense?.playerRoles[slot.playerId];
        const isSpy = Boolean(zoneRole?.isSpy);
        const hasZone = Boolean(zoneRole && !zoneRole.isSpy);
        const tokenStyle: CSSProperties & { '--zone-color'?: string } = {
          left: `${point.x}%`,
          top: `${point.y}%`,
          ...(hasZone && zoneRole ? { '--zone-color': `var(--zone-${zoneRole.colorIndex})` } : {}),
        };

        return (
          <button
            key={slot.playerId}
            type="button"
            data-player-token={slot.playerId}
            data-zone-role={zoneRole?.slotId}
            className={`player-token ${isDragging ? 'dragging' : ''} ${isInbounder ? 'inbounder' : ''} ${isActiveMover ? 'moving' : ''} ${hasZone ? 'has-zone' : ''} ${isSpy ? 'is-spy' : ''}`}
            style={tokenStyle}
            aria-label={`${name}${number ? ` #${number}` : ''}${pos ? `, ${pos}` : ''}${isInbounder ? ', inbounder' : ''}${move ? `, stack position ${move.step}` : ''}${zoneRole ? `, ${zoneRole.label}` : ''}. Drag to move.`}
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
              {!stackPlan && number && pos && <span className="token-pos">{pos}</span>}
              {isInbounder && (
                <span className="token-ball" aria-hidden="true" title="Inbounder">
                  🏀
                </span>
              )}
              {isSpy && (
                <span className="token-spy" aria-hidden="true" title="Man-to-man spy">
                  SPY
                </span>
              )}
            </span>
            <span className="token-name">{name}</span>
          </button>
        );
      })}

      {/* Draggable basketball for zone-defense ball shifting */}
      {zoneDefense && onMoveBall && (
        <button
          type="button"
          data-ball-token="true"
          className={`ball-token ${draggingBall ? 'dragging' : ''}`}
          style={{ left: `${zoneDefense.ball.x}%`, top: `${zoneDefense.ball.y}%` }}
          aria-label="Basketball. Drag to shift the zone defense."
          onPointerDown={handleBallPointerDown}
          onPointerMove={handleBallPointerMove}
          onPointerUp={(e) => {
            e.stopPropagation();
            finishBallDrag();
          }}
          onPointerCancel={(e) => {
            e.stopPropagation();
            finishBallDrag();
          }}
          onKeyDown={handleBallKeyDown}
        >
          <span className="ball-disc" aria-hidden="true">
            🏀
          </span>
        </button>
      )}
    </div>
  );
}
