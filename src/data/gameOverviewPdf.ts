import type {
  CourtPoint,
  Game,
  GameFormat,
  LineupPlayCards,
  PlayCardKind,
  Player,
  Position,
  Team,
} from './types';
import type { Lineup, PlayerId } from '../engine';
import { formatGameDate, segmentLabel, sortLineup } from '../domain/game';
import {
  COURT,
  clampPoint,
  computeStackPlan,
  convertStackPositions,
  defaultDefensePositions,
  defaultOffensePositions,
  defaultStackPositions,
  segmentPlayCardKey,
  type ResolvedPlayCards,
} from '../domain/playCards';
import { displayPlayerName } from '../domain/playerName';
import { pdfSafe } from './practicePdf';

/**
 * Printable 8.5 × 11 portrait game overview PDF for a black-and-white laser
 * printer. Top row is Half 1 (Q1 - 1, Q1 - 2, Q2 - 1, Q2 - 2) and bottom row
 * is Half 2 (Q3 - 1, Q3 - 2, Q4 - 1, Q4 - 2), with each quarter's segments
 * joined into a connected quarter pair (shared outer frame and continuous dark
 * header bar with a crisp white center divider).
 *
 * Always prints 2-3 Zone defense, 2-2-1 offense, and Stack (R) while keeping
 * manually dragged player positions (and preserving custom stack order across
 * any saved inbound side). Games with >8 segments paginate cleanly onto
 * additional pages at the same legible card size.
 */

/** US Letter Portrait in points (8.5 × 11 inches). */
export const LETTER_PAGE = { width: 612, height: 792 } as const;

const COLS = 4;
const ROWS = 2;
const SLOTS_PER_PAGE = COLS * ROWS;

const MARGIN = 18;
const HEADER_BOTTOM = 35.5;
const GRID_TOP = 41;
const GRID_BOTTOM = LETTER_PAGE.height - MARGIN;
const PAIR_GAP = 10;
const HALF_GAP = 10;

const USABLE_W = LETTER_PAGE.width - MARGIN * 2;
const PAIR_W = (USABLE_W - PAIR_GAP) / 2;
const SEG_W = PAIR_W / 2;
const ROW_H = (GRID_BOTTOM - GRID_TOP - HALF_GAP) / ROWS;

type Pdf = import('jspdf').jsPDF;

export interface SegmentOverviewData {
  index: number;
  period: string;
  heading: string;
  lineup: Lineup;
  cards: ResolvedPlayCards;
}

export interface PlacedSegment {
  col: number;
  row: number;
  segment: SegmentOverviewData;
}

/** Compact dark-banner heading for a segment, e.g. "Q1 - 1", "H2 - 2", "Q1", "OT1". */
export function segmentHeading(format: GameFormat, index: number): string {
  const l = segmentLabel(format, index);
  return l.of > 1 ? `${l.period} - ${l.part}` : l.period;
}

/** Filename for the 8.5×11 game overview PDF, sanitized for iOS/macOS/Windows. */
export function gameOverviewPdfName(game: Pick<Game, 'date' | 'opponent'>, team: Pick<Team, 'name'>): string {
  const base = game.opponent ? `${team.name} vs ${game.opponent}` : team.name;
  const clean = pdfSafe(base)
    .replace(/[\\/:*?"<>|]/g, '')
    .trim();
  const stem = clean || 'Game overview';
  return `${stem} ${game.date}.pdf`;
}

function mergePoints(
  lineup: Lineup,
  defaults: Record<PlayerId, CourtPoint>,
  saved: Partial<{ [playerId: PlayerId]: CourtPoint }> | undefined,
  allowBaseline: boolean,
): Record<PlayerId, CourtPoint> {
  const out: Record<PlayerId, CourtPoint> = {};
  for (const slot of lineup) {
    const custom = saved?.[slot.playerId];
    out[slot.playerId] = custom ? clampPoint(custom, allowBaseline) : defaults[slot.playerId]!;
  }
  return out;
}

/**
 * Resolves play cards for the printable overview: always outputs 2-3 Zone
 * defense, 2-2-1 offense, and Stack (R), while preserving every manual drag
 * saved for those formations and preserving custom stack order regardless of
 * which inbound location was saved.
 */
export function resolveOverviewCards(lineup: Lineup, saved?: LineupPlayCards): ResolvedPlayCards {
  const defenseDefaults = defaultDefensePositions(lineup, '2-3');
  const defensePositions =
    saved?.defense?.formation === '2-3'
      ? mergePoints(lineup, defenseDefaults, saved.defense.positions, false)
      : defenseDefaults;

  const offenseDefaults = defaultOffensePositions(lineup, '2-2-1');
  const offensePositions =
    saved?.offense?.formation === '2-2-1'
      ? mergePoints(lineup, offenseDefaults, saved.offense.positions, false)
      : offenseDefaults;

  let stackPositions: Record<PlayerId, CourtPoint>;
  if (saved?.stack) {
    const savedSide = saved.stack.side;
    const savedDefaults = defaultStackPositions(lineup, savedSide);
    const mergedSaved = mergePoints(lineup, savedDefaults, saved.stack.positions, true);
    stackPositions = convertStackPositions(lineup, mergedSaved, savedSide, 'right');
  } else {
    stackPositions = defaultStackPositions(lineup, 'right');
  }

  return {
    defense: { formation: '2-3', positions: defensePositions },
    offense: { formation: '2-2-1', positions: offensePositions },
    stack: { side: 'right', positions: stackPositions },
  };
}

/**
 * Resolves every segment in `game.plan` and lays them out row-major onto pages
 * of up to 4 cols × 2 rows:
 * - Row 0 (top half): Q1 - 1, Q1 - 2, Q2 - 1, Q2 - 2
 * - Row 1 (bottom half): Q3 - 1, Q3 - 2, Q4 - 1, Q4 - 2
 * Any segments beyond 8 spill cleanly onto page 2+ in the same layout.
 */
export function buildGameOverviewPages(game: Game, team: Team, roster: Player[]): PlacedSegment[][] {
  const byId = new Map(roster.map((p) => [p.id, p]));
  const segments: SegmentOverviewData[] = game.plan.map((rawLineup, index) => {
    const lineup = sortLineup(rawLineup, team.positions, byId);
    const saved = game.playCards?.[segmentPlayCardKey(index)];
    const label = segmentLabel(game.format, index);
    return {
      index,
      period: label.period,
      heading: segmentHeading(game.format, index),
      lineup,
      cards: resolveOverviewCards(lineup, saved),
    };
  });

  if (segments.length === 0) return [];

  const pages: PlacedSegment[][] = [];
  for (let start = 0; start < segments.length; start += SLOTS_PER_PAGE) {
    const slice = segments.slice(start, start + SLOTS_PER_PAGE);
    const placed: PlacedSegment[] = slice.map((segment, i) => ({
      col: i % COLS,
      row: Math.floor(i / COLS),
      segment,
    }));
    pages.push(placed);
  }

  return pages;
}

/** Draws an elliptical arc as a smooth polyline so it renders identically in all PDF viewers. */
function drawArc(
  doc: Pdf,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  startDeg: number,
  endDeg: number,
  steps = 24,
): void {
  let prevX = cx + rx * Math.cos((startDeg * Math.PI) / 180);
  let prevY = cy + ry * Math.sin((startDeg * Math.PI) / 180);
  for (let i = 1; i <= steps; i++) {
    const deg = startDeg + ((endDeg - startDeg) * i) / steps;
    const rad = (deg * Math.PI) / 180;
    const x = cx + rx * Math.cos(rad);
    const y = cy + ry * Math.sin(rad);
    doc.line(prevX, prevY, x, y);
    prevX = x;
    prevY = y;
  }
}

/** Truncates text to fit within `maxWidth` points in the current font. */
function fitText(doc: Pdf, text: string, maxWidth: number): string {
  if (doc.getTextWidth(text) <= maxWidth) return text;
  let cut = text.length;
  while (cut > 1 && doc.getTextWidth(`${text.slice(0, cut)}...`) > maxWidth) cut--;
  return `${text.slice(0, Math.max(1, cut))}...`;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

function overlapArea(a: Box, b: Box): number {
  const ox = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const oy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return ox * oy;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

interface TokenRender {
  playerId: PlayerId;
  point: CourtPoint;
  cx: number;
  cy: number;
  r: number;
  badge: string;
  name: string;
  isInbounder: boolean;
}

interface PlacedLabel {
  token: TokenRender;
  box: Box;
  text: string;
  textX: number;
  textY: number;
}

/**
 * Chooses crisp, non-overlapping white-backed label positions for all 5 tokens
 * on a court — handling standard formations, vertical baseline stacks, and
 * arbitrary coach-dragged player positions.
 */
function layoutTokenLabels(doc: Pdf, tokens: TokenRender[], court: Box, kind: PlayCardKind): PlacedLabel[] {
  const fontSize = kind === 'stack' ? 6.3 : 6.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(fontSize);

  const pillH = fontSize + 1.8;
  const padX = 1.6;
  const gap = 1.3;
  const maxLabelW = court.w * 0.44;

  const discBoxes: Box[] = tokens.map((t) => ({
    x: t.cx - t.r - 0.6,
    y: t.cy - t.r - 0.6,
    w: (t.r + 0.6) * 2,
    h: (t.r + 0.6) * 2,
  }));

  const isVerticalStacked = (t: TokenRender) =>
    tokens.some(
      (other) =>
        other.playerId !== t.playerId &&
        Math.abs(other.point.x - t.point.x) < 12 &&
        Math.abs(other.point.y - t.point.y) < 22,
    );

  const placed: PlacedLabel[] = [];
  const placedBoxes: Box[] = [];

  for (const t of tokens) {
    const text = fitText(doc, t.name, maxLabelW);
    const pillW = doc.getTextWidth(text) + padX * 2;
    const minX = court.x + 1.2;
    const maxX = court.x + court.w - pillW - 1.2;
    const minY = court.y + 1.0;
    const maxY = court.y + court.h - pillH - 1.0;

    const makeBox = (rawX: number, rawY: number): Box => ({
      x: clamp(rawX, minX, maxX),
      y: clamp(rawY, minY, maxY),
      w: pillW,
      h: pillH,
    });

    const below = makeBox(t.cx - pillW / 2, t.cy + t.r + gap);
    const above = makeBox(t.cx - pillW / 2, t.cy - t.r - gap - pillH);
    const left = makeBox(t.cx - t.r - gap - pillW, t.cy - pillH / 2);
    const right = makeBox(t.cx + t.r + gap, t.cy - pillH / 2);

    let candidates: Box[];
    if (kind === 'stack' || isVerticalStacked(t)) {
      const preferLeft = t.point.x >= 50;
      candidates = preferLeft ? [left, right, below, above] : [right, left, below, above];
    } else if (t.cy + t.r + gap + pillH > court.y + court.h - 1.0) {
      candidates = [above, left, right, below];
    } else {
      candidates = [below, above, left, right];
    }

    let best = candidates[0]!;
    let bestPenalty = Number.POSITIVE_INFINITY;

    for (let c = 0; c < candidates.length; c++) {
      const cand = candidates[c]!;
      let penalty = c * 0.25;
      for (const disc of discBoxes) {
        penalty += overlapArea(cand, disc) * 4;
      }
      for (const prev of placedBoxes) {
        penalty += overlapArea(cand, prev) * 3;
      }
      if (penalty < bestPenalty) {
        bestPenalty = penalty;
        best = cand;
      }
    }

    placedBoxes.push(best);
    placed.push({
      token: t,
      box: best,
      text,
      textX: best.x + best.w / 2,
      textY: best.y + best.h - 2.0,
    });
  }

  return placed;
}

/** Draws one clean B&W half-court play card with player discs and legible names. */
function drawPlayCard(
  doc: Pdf,
  box: Box,
  kind: PlayCardKind,
  title: string,
  lineup: Lineup,
  coords: Record<PlayerId, CourtPoint>,
  byId: Map<string, Player>,
  positions: Position[],
  inbounderId: PlayerId | null = null,
): void {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.6);
  doc.setTextColor(0, 0, 0);
  doc.text(pdfSafe(title), box.x + box.w / 2, box.y + 6.4, { align: 'center' });

  const court: Box = {
    x: box.x,
    y: box.y + 8.5,
    w: box.w,
    h: box.h - 8.5,
  };

  // Crop unused out-of-bounds strip on Offense/Defense so courts stay as large as possible;
  // keep it on Stack (or if any manually dragged player sits near/behind the baseline).
  const hasBaselinePlayer = Object.values(coords).some((pt) => pt.y < COURT.baselineY + 1);
  const showOob = kind === 'stack' || hasBaselinePlayer;
  const yMin = showOob ? 0 : 12.2;
  const yMax = 99.0;

  const mx = (x: number) => court.x + (x / 100) * court.w;
  const my = (y: number) => court.y + ((y - yMin) / (yMax - yMin)) * court.h;
  const rxScale = court.w / 100;
  const ryScale = court.h / (yMax - yMin);

  const floorLeft = mx(0.8);
  const floorRight = mx(99.2);
  const floorW = floorRight - floorLeft;
  const baseY = my(COURT.baselineY);
  const halfY = my(COURT.halfCourtY);
  const floorH = halfY - baseY;

  if (showOob) {
    doc.setFillColor(242, 242, 242);
    doc.setDrawColor(160, 160, 160);
    doc.setLineWidth(0.45);
    doc.rect(floorLeft, court.y + 0.3, floorW, baseY - (court.y + 0.3), 'FD');
  }

  // White court floor
  doc.setFillColor(255, 255, 255);
  doc.rect(floorLeft, baseY, floorW, floorH, 'F');

  // Subtle light-gray paint/lane
  const laneX = mx(COURT.laneLeftX);
  const laneW = mx(COURT.laneRightX) - laneX;
  const ftY = my(COURT.freeThrowY);
  doc.setFillColor(239, 239, 239);
  doc.rect(laneX, baseY, laneW, ftY - baseY, 'F');

  // Free-throw circle: solid bottom half, dashed top half
  doc.setDrawColor(95, 95, 95);
  doc.setLineWidth(0.55);
  const ftRx = 13 * rxScale;
  const ftRy = Math.min(ftRx * 0.85, 11 * ryScale);
  drawArc(doc, mx(50), ftY, ftRx, ftRy, 0, 180, 20);
  doc.setLineDashPattern([1.8, 1.8], 0);
  drawArc(doc, mx(50), ftY, ftRx, ftRy, 180, 360, 20);
  doc.setLineDashPattern([], 0);

  // 3-point arc
  const threeLeftX = mx(7.5);
  const threeRightX = mx(92.5);
  const threeArcY = my(25.5);
  doc.line(threeLeftX, baseY, threeLeftX, threeArcY);
  doc.line(threeRightX, baseY, threeRightX, threeArcY);
  const threeRx = (threeRightX - threeLeftX) / 2;
  const threeRy = Math.min(threeRx * 0.72, 36 * ryScale);
  drawArc(doc, mx(50), threeArcY, threeRx, threeRy, 0, 180, 32);

  // Lane outline & hash marks
  doc.setDrawColor(75, 75, 75);
  doc.setLineWidth(0.6);
  doc.rect(laneX, baseY, laneW, ftY - baseY, 'S');
  const hashLen = 2.4 * rxScale;
  for (const hy of COURT.laneHashesY) {
    const py = my(hy);
    doc.line(laneX - hashLen, py, laneX, py);
    doc.line(laneX + laneW, py, laneX + laneW + hashLen, py);
  }

  // Restricted area arc
  doc.setDrawColor(110, 110, 110);
  doc.setLineWidth(0.45);
  drawArc(doc, mx(COURT.hoopX), my(COURT.hoopY), 7 * rxScale, 5.5 * ryScale, 0, 180, 14);

  // Half-court center circle arc
  doc.setDrawColor(95, 95, 95);
  doc.setLineWidth(0.55);
  drawArc(doc, mx(50), halfY, 12 * rxScale, 9 * ryScale, 180, 360, 18);

  // Outer boundary
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.9);
  doc.rect(floorLeft, baseY, floorW, floorH, 'S');

  // Backboard & rim
  const hoopX = mx(COURT.hoopX);
  const hoopY = my(COURT.hoopY);
  const boardY = my(COURT.backboardY);
  const rimR = 2.0;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(1.1);
  doc.line(mx(43), boardY, mx(57), boardY);
  doc.setLineWidth(0.8);
  doc.line(hoopX, boardY, hoopX, hoopY - rimR);
  doc.circle(hoopX, hoopY, rimR, 'S');

  const shortPos = (positionId: string | null) =>
    positionId === null ? '' : (positions.find((p) => p.id === positionId)?.short ?? positionId);

  const discR = kind === 'stack' ? 4.8 : 5.3;
  const tokens: TokenRender[] = lineup.map((slot) => {
    const player = byId.get(slot.playerId);
    const point = coords[slot.playerId] ?? { x: 50, y: 50 };
    const cx = clamp(mx(point.x), floorLeft + discR + 0.8, floorRight - discR - 0.8);
    const cy = clamp(my(point.y), court.y + discR + 1.8, halfY - discR - 0.6);
    const badge = pdfSafe(player?.number || shortPos(slot.positionId) || '');
    const name = pdfSafe(displayPlayerName(player));
    return {
      playerId: slot.playerId,
      point,
      cx,
      cy,
      r: discR,
      badge,
      name,
      isInbounder: kind === 'stack' && inbounderId === slot.playerId,
    };
  });

  const placedLabels = layoutTokenLabels(doc, tokens, court, kind);

  // Pass 1: player discs + inbounder dot
  const badgeFontSize = kind === 'stack' ? 5.6 : 6.0;
  for (const t of tokens) {
    if (t.isInbounder) {
      doc.setFillColor(0, 0, 0);
      doc.setDrawColor(0, 0, 0);
    } else {
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(0, 0, 0);
    }
    doc.setLineWidth(1.0);
    doc.circle(t.cx, t.cy, t.r, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(badgeFontSize);
    if (t.isInbounder) doc.setTextColor(255, 255, 255);
    else doc.setTextColor(0, 0, 0);
    doc.text(t.badge, t.cx, t.cy + badgeFontSize * 0.35, { align: 'center' });

    if (t.isInbounder) {
      doc.setFillColor(0, 0, 0);
      doc.setDrawColor(255, 255, 255);
      doc.setLineWidth(0.75);
      doc.circle(t.cx + t.r - 0.5, t.cy - t.r + 0.5, 1.9, 'FD');
    }
  }

  // Pass 2: crisp white-backed player name pills
  const nameFontSize = kind === 'stack' ? 6.3 : 6.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(nameFontSize);
  for (const lbl of placedLabels) {
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(200, 200, 200);
    doc.setLineWidth(0.35);
    doc.roundedRect(lbl.box.x, lbl.box.y, lbl.box.w, lbl.box.h, 1.3, 1.3, 'FD');
    doc.setTextColor(0, 0, 0);
    doc.text(lbl.text, lbl.textX, lbl.textY, { align: 'center' });
  }
}

const BANNER_H = 16;

/** Draws the interior of one segment (header text, 5-player roster, and 3 stacked play cards). */
function drawSegmentInterior(
  doc: Pdf,
  box: Box,
  segment: SegmentOverviewData,
  byId: Map<string, Player>,
  positions: Position[],
): void {
  // Centered white segment heading inside the shared/individual black header bar
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(255, 255, 255);
  doc.text(pdfSafe(segment.heading), box.x + box.w / 2, box.y + 11.4, { align: 'center' });

  // Roster directly beneath the dark header
  const padX = 4;
  const rosterTop = box.y + BANNER_H + 2.5;
  const rowCount = Math.max(segment.lineup.length, 5);
  const rosterAreaH = 56.5;
  const rowStep = rosterAreaH / rowCount;

  const shortPos = (positionId: string | null) =>
    positionId === null ? '' : (positions.find((p) => p.id === positionId)?.short ?? positionId);

  segment.lineup.forEach((slot, idx) => {
    const ry = rosterTop + idx * rowStep;
    const player = byId.get(slot.playerId);
    const pos = shortPos(slot.positionId);

    if (idx > 0) {
      doc.setDrawColor(228, 228, 228);
      doc.setLineWidth(0.35);
      doc.line(box.x + padX, ry, box.x + box.w - padX, ry);
    }

    const badgeW = 12;
    const badgeH = 8.4;
    const badgeX = box.x + padX;
    const badgeY = ry + (rowStep - badgeH) / 2;
    if (pos) {
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.65);
      if (slot.positionId === 'G') {
        doc.setFillColor(0, 0, 0);
        doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 1.2, 1.2, 'FD');
        doc.setTextColor(255, 255, 255);
      } else if (slot.positionId === 'C') {
        doc.setFillColor(217, 217, 217);
        doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 1.2, 1.2, 'FD');
        doc.setTextColor(0, 0, 0);
      } else {
        doc.setFillColor(255, 255, 255);
        doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 1.2, 1.2, 'FD');
        doc.setTextColor(0, 0, 0);
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.1);
      doc.text(pdfSafe(pos), badgeX + badgeW / 2, badgeY + 6.3, { align: 'center' });
    }

    const textY = ry + rowStep * 0.72;
    const num = player?.number ? pdfSafe(`#${player.number}`) : '';
    const numRightX = box.x + padX + badgeW + 17.5;
    if (num) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(65, 65, 65);
      doc.text(num, numRightX, textY, { align: 'right' });
    }

    const nameX = num ? numRightX + 3.5 : box.x + padX + badgeW + 4;
    const nameMaxW = box.x + box.w - padX - nameX;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(0, 0, 0);
    doc.text(fitText(doc, pdfSafe(displayPlayerName(player)), nameMaxW), nameX, textY);
  });

  // Divider between roster and play cards
  const dividerY = rosterTop + rosterAreaH + 2;
  doc.setDrawColor(145, 145, 145);
  doc.setLineWidth(0.75);
  doc.line(box.x + padX, dividerY, box.x + box.w - padX, dividerY);

  // 3 stacked play cards: always 2-3 Zone, Offense (2-2-1), Stack (R)
  const cardsTop = dividerY + 2.5;
  const cardsBottom = box.y + box.h - 3.5;
  const cardGap = 3.5;
  const cardH = (cardsBottom - cardsTop - cardGap * 2) / 3;
  const cardW = box.w - padX * 2;
  const cardX = box.x + padX;

  const { defense, offense, stack } = segment.cards;
  const stackPlan = computeStackPlan(segment.lineup, stack.positions, 'right');

  drawPlayCard(
    doc,
    { x: cardX, y: cardsTop, w: cardW, h: cardH },
    'defense',
    '2-3 ZONE',
    segment.lineup,
    defense.positions,
    byId,
    positions,
  );

  drawPlayCard(
    doc,
    { x: cardX, y: cardsTop + cardH + cardGap, w: cardW, h: cardH },
    'offense',
    'OFFENSE (2-2-1)',
    segment.lineup,
    offense.positions,
    byId,
    positions,
  );

  drawPlayCard(
    doc,
    { x: cardX, y: cardsTop + (cardH + cardGap) * 2, w: cardW, h: cardH },
    'stack',
    'STACK (R)',
    segment.lineup,
    stack.positions,
    byId,
    positions,
    stackPlan.inbounderId,
  );
}

/**
 * Draws a connected group of 1..2+ segments sharing the same quarter/period
 * inside a single outer black frame with a continuous dark top bar (separated
 * by a crisp white vertical divider in the header and a subtle vertical rule
 * between the segment bodies).
 */
function drawConnectedGroup(
  doc: Pdf,
  groupBox: Box,
  segments: SegmentOverviewData[],
  byId: Map<string, Player>,
  positions: Position[],
): void {
  const segW = groupBox.w / segments.length;

  // White background fill for the whole group
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(groupBox.x, groupBox.y, groupBox.w, groupBox.h, 2.5, 2.5, 'F');

  // Continuous black top header bar spanning the whole quarter group
  doc.setFillColor(0, 0, 0);
  doc.roundedRect(groupBox.x, groupBox.y, groupBox.w, BANNER_H, 2.5, 2.5, 'F');
  doc.rect(groupBox.x, groupBox.y + BANNER_H - 3, groupBox.w, 3, 'F');

  // Draw each segment's interior + clean internal dividers between paired segments
  for (let i = 0; i < segments.length; i++) {
    const segX = groupBox.x + i * segW;
    if (i > 0) {
      // Crisp white vertical split in the dark header bar
      doc.setDrawColor(255, 255, 255);
      doc.setLineWidth(1.1);
      doc.line(segX, groupBox.y + 0.5, segX, groupBox.y + BANNER_H);

      // Subtle vertical hairline separating the segment bodies
      doc.setDrawColor(140, 140, 140);
      doc.setLineWidth(0.75);
      doc.line(segX, groupBox.y + BANNER_H, segX, groupBox.y + groupBox.h);
    }
    drawSegmentInterior(doc, { x: segX, y: groupBox.y, w: segW, h: groupBox.h }, segments[i]!, byId, positions);
  }

  // Crisp unified outer black frame drawn last so corners stay sharp
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(1.25);
  doc.roundedRect(groupBox.x, groupBox.y, groupBox.w, groupBox.h, 2.5, 2.5, 'S');
}

/** Computes horizontal x position for column 0..3 using tight quarter pairs (0|1) and (2|3). */
function colX(col: number, usePairGutters: boolean): number {
  if (usePairGutters) {
    return col < 2 ? MARGIN + col * SEG_W : MARGIN + PAIR_W + PAIR_GAP + (col - 2) * SEG_W;
  }
  const gap = 6;
  const w = (USABLE_W - gap * (COLS - 1)) / COLS;
  return MARGIN + col * (w + gap);
}

/** Builds the printable 8.5×11 B&W game overview PDF and returns it as a Blob. */
export async function buildGameOverviewPdf(game: Game, team: Team, roster: Player[]): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const doc: Pdf = new jsPDF({
    unit: 'pt',
    format: [LETTER_PAGE.width, LETTER_PAGE.height],
    orientation: 'portrait',
    compress: true,
  });

  const heading = pdfSafe(game.opponent ? `${team.name} vs ${game.opponent}` : team.name);
  const dateText = pdfSafe(formatGameDate(game.date));
  doc.setProperties({ title: heading });

  const byId = new Map(roster.map((p) => [p.id, p]));
  const pages = buildGameOverviewPages(game, team, roster);
  const totalPages = Math.max(1, pages.length);

  for (let p = 0; p < totalPages; p++) {
    if (p > 0) doc.addPage([LETTER_PAGE.width, LETTER_PAGE.height], 'portrait');

    // Minimal zero-fluff page header: Team (vs Opponent) left, Date (+ page indicator if multi-page) right
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(0, 0, 0);
    doc.text(fitText(doc, heading, USABLE_W - 140), MARGIN, MARGIN + 12);

    const rightText = totalPages > 1 ? `${dateText} · Page ${p + 1}/${totalPages}` : dateText;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text(rightText, LETTER_PAGE.width - MARGIN, MARGIN + 12, { align: 'right' });

    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(1.4);
    doc.line(MARGIN, HEADER_BOTTOM, LETTER_PAGE.width - MARGIN, HEADER_BOTTOM);

    const slots = pages[p] ?? [];

    // Draw each row (Half 1 on row 0, Half 2 on row 1), fusing adjacent same-period segments into Connected Quarter Pairs
    for (let row = 0; row < ROWS; row++) {
      const rowSlots = slots.filter((s) => s.row === row).sort((a, b) => a.col - b.col);
      if (rowSlots.length === 0) continue;
      const rowY = GRID_TOP + row * (ROW_H + HALF_GAP);

      // Pair-aligned gutters when a row breaks cleanly at the quarter boundary (cols 0-1 and cols 2-3)
      const splitMid =
        rowSlots.length <= 2 ||
        rowSlots.every((s, idx) => {
          const next = rowSlots[idx + 1];
          return !(s.col === 1 && next && next.col === 2 && s.segment.period === next.segment.period);
        });

      const evenGap = 6;
      const evenW = (USABLE_W - evenGap * (COLS - 1)) / COLS;

      let i = 0;
      while (i < rowSlots.length) {
        const start = rowSlots[i]!;
        const group: PlacedSegment[] = [start];
        while (
          i + 1 < rowSlots.length &&
          rowSlots[i + 1]!.col === rowSlots[i]!.col + 1 &&
          rowSlots[i + 1]!.segment.period === start.segment.period &&
          !(splitMid && rowSlots[i]!.col === 1)
        ) {
          i++;
          group.push(rowSlots[i]!);
        }

        const firstCol = group[0]!.col;
        const lastCol = group[group.length - 1]!.col;
        const x = colX(firstCol, splitMid);
        const rightEdge = splitMid
          ? colX(lastCol, true) + SEG_W
          : colX(lastCol, false) + evenW;

        drawConnectedGroup(
          doc,
          { x, y: rowY, w: rightEdge - x, h: ROW_H },
          group.map((g) => g.segment),
          byId,
          team.positions,
        );
        i++;
      }
    }
  }

  return doc.output('blob');
}
