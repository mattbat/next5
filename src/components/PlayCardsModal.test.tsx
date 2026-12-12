import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { LineupPlayCards, Player } from '../data/types';
import { DEFAULT_POSITIONS } from '../data/defaults';
import { defaultOffensePositions, defaultStackPositions } from '../domain/playCards';
import type { Lineup } from '../engine';
import { PlayCardsModal } from './PlayCardsModal';

const players: Player[] = [
  { id: 'g1', teamId: 't1', name: 'Avery', number: '3', skills: { G: 3 }, active: true, createdAt: 1, updatedAt: 1 },
  { id: 'g2', teamId: 't1', name: 'Blake', number: '5', skills: { G: 2 }, active: true, createdAt: 1, updatedAt: 1 },
  { id: 'f1', teamId: 't1', name: 'Casey', number: '10', skills: { F: 2 }, active: true, createdAt: 1, updatedAt: 1 },
  { id: 'f2', teamId: 't1', name: 'Devon', number: '12', skills: { F: 3 }, active: true, createdAt: 1, updatedAt: 1 },
  { id: 'c1', teamId: 't1', name: 'Harper', number: '22', skills: { C: 3 }, active: true, createdAt: 1, updatedAt: 1 },
];

const byId = new Map(players.map((p) => [p.id, p]));

const lineup: Lineup = [
  { playerId: 'g1', positionId: 'G' },
  { playerId: 'g2', positionId: 'G' },
  { playerId: 'f1', positionId: 'F' },
  { playerId: 'f2', positionId: 'F' },
  { playerId: 'c1', positionId: 'C' },
];

function Harness({
  initial,
  readOnly = false,
  onClose = vi.fn(),
}: {
  initial?: LineupPlayCards;
  readOnly?: boolean;
  onClose?: () => void;
}) {
  const [saved, setSaved] = useState<LineupPlayCards | undefined>(initial);
  return (
    <PlayCardsModal
      lineup={lineup}
      byId={byId}
      positions={DEFAULT_POSITIONS}
      segmentTitle="Q1 · 1 of 2"
      saved={saved}
      readOnly={readOnly}
      onSave={(updater) => setSaved((cur) => updater(cur))}
      onClose={onClose}
    />
  );
}

describe('PlayCardsModal', () => {
  it('renders all 5 players and navigates Offense → Defense → Inbounding Stack → closes', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);

    expect(screen.getByRole('heading', { name: 'Offense' })).toBeInTheDocument();
    for (const p of players) expect(screen.getByText(p.name)).toBeInTheDocument();

    // Advance via Next button
    await user.click(screen.getByRole('button', { name: 'Next ›' }));
    expect(screen.getByRole('heading', { name: 'Defense' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next ›' }));
    expect(screen.getByRole('heading', { name: 'Inbounding Stack' })).toBeInTheDocument();

    // Go back one card
    await user.click(screen.getByRole('button', { name: '‹ Back' }));
    expect(screen.getByRole('heading', { name: 'Defense' })).toBeInTheDocument();

    // Jump via tab dot to Stack, then click footer Done (last card)
    await user.click(screen.getByRole('tab', { name: 'Inbounding Stack' }));
    const doneButtons = screen.getAllByRole('button', { name: 'Done' });
    await user.click(doneButtons.at(-1)!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('swipes left/right through the 3 cards and returns to the lineup screen after swiping past the last card', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    const dialog = screen.getByRole('dialog');

    const swipe = (startX: number, endX: number) => {
      fireEvent.touchStart(dialog, { touches: [{ clientX: startX, clientY: 200 }] });
      fireEvent.touchEnd(dialog, { changedTouches: [{ clientX: endX, clientY: 205 }] });
    };

    expect(screen.getByRole('heading', { name: 'Offense' })).toBeInTheDocument();
    swipe(300, 150);
    expect(screen.getByRole('heading', { name: 'Defense' })).toBeInTheDocument();
    swipe(150, 300);
    expect(screen.getByRole('heading', { name: 'Offense' })).toBeInTheDocument();
    swipe(300, 150);
    swipe(300, 150);
    expect(screen.getByRole('heading', { name: 'Inbounding Stack' })).toBeInTheDocument();
    // Swiping left past the last card returns to the lineup screen.
    swipe(300, 150);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('supports switching Offense (1-2-2 / 2-2-1) and Defense (2-3 / 3-2 / Box & 1) formations and Reset', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    // Offense starts on 2-2-1 for 2G/2F/1C
    expect(screen.getByRole('radio', { name: '2-2-1' })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: '1-2-2' }));
    expect(screen.getByRole('radio', { name: '1-2-2' })).toBeChecked();

    // Drag/nudge a player with keyboard then snap back with Reset
    const avery = screen.getByRole('button', { name: /Avery/ });
    const beforeLeft = avery.style.left;
    fireEvent.keyDown(avery, { key: 'ArrowRight', shiftKey: true });
    expect(avery.style.left).not.toBe(beforeLeft);

    await user.click(screen.getByRole('button', { name: '↺ Reset' }));
    const resetDefaults = defaultOffensePositions(lineup, '1-2-2');
    expect(avery.style.left).toBe(`${resetDefaults.g1!.x}%`);
    expect(avery.style.top).toBe(`${resetDefaults.g1!.y}%`);

    // Switch to Defense and test all 3 formations + Reset
    await user.click(screen.getByRole('button', { name: 'Next ›' }));
    expect(screen.getByRole('radio', { name: '2-3 Zone' })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: '3-2 Zone' }));
    expect(screen.getByRole('radio', { name: '3-2 Zone' })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: 'Box & 1' }));
    expect(screen.getByRole('radio', { name: 'Box & 1' })).toBeChecked();
    // Guard should be at top of key (50, 62)
    expect(screen.getByRole('button', { name: /Avery/ }).style.left).toBe('50%');
    expect(screen.getByRole('button', { name: /Avery/ }).style.top).toBe('62%');

    fireEvent.keyDown(screen.getByRole('button', { name: /Avery/ }), { key: 'ArrowLeft', shiftKey: true });
    expect(screen.getByRole('button', { name: /Avery/ }).style.left).toBe('45%');
    await user.click(screen.getByRole('button', { name: '↺ Reset' }));
    expect(screen.getByRole('button', { name: /Avery/ }).style.left).toBe('50%');
  });

  it('drags a player freely using pointer events', () => {
    render(<Harness />);
    const stage = document.querySelector('.court-stage') as HTMLElement;
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 400,
      height: 400,
      right: 400,
      bottom: 400,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const harper = screen.getByRole('button', { name: /Harper/ });
    fireEvent.pointerDown(harper, { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 200 });
    fireEvent.pointerMove(harper, { pointerId: 1, pointerType: 'touch', clientX: 120, clientY: 280 });
    fireEvent.pointerUp(harper, { pointerId: 1, pointerType: 'touch', clientX: 120, clientY: 280 });

    expect(harper.style.left).toBe('30%');
    expect(harper.style.top).toBe('70%');
  });

  it('supports Stack Left/Right toggle, Arrows toggle, Play all, Step 1→4, and Reset', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole('tab', { name: 'Inbounding Stack' }));
    expect(screen.getByRole('heading', { name: 'Inbounding Stack' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Right lane' })).toBeChecked();
    // Arrows default to off for a clean court; toggle on and back off.
    expect(screen.queryByTestId('stack-arrow-1')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Arrows: Off' }));
    expect(screen.getByTestId('stack-arrow-1')).toBeInTheDocument();
    expect(screen.getByTestId('stack-arrow-4')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Arrows: On' }));
    expect(screen.queryByTestId('stack-arrow-1')).not.toBeInTheDocument();

    // Toggle Left lane mirrors coordinates
    const harper = screen.getByRole('button', { name: /Harper/ });
    expect(harper.style.left).toBe('63%');
    await user.click(screen.getByRole('radio', { name: 'Left lane' }));
    expect(harper.style.left).toBe('37%');

    // Step 1→4 moves one player at a time without rendering step caption text
    const avery = screen.getByRole('button', { name: /Avery/ });
    const blake = screen.getByRole('button', { name: /Blake/ });
    const startX = avery.style.left;
    const blakeStartX = blake.style.left;
    await user.click(screen.getByRole('button', { name: 'Step 1→4' }));
    expect(avery.style.left).not.toBe(startX);
    expect(screen.getByRole('button', { name: 'Step 1/4 →' })).toBeInTheDocument();
    expect(screen.queryByText(/Away from basket/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Step 1\/4/ }));
    expect(blake.style.left).not.toBe(blakeStartX);
    expect(screen.getByRole('button', { name: 'Step 2/4 →' })).toBeInTheDocument();

    // Play all moves everyone, Stop resets back to stack
    await user.click(screen.getByRole('button', { name: '▶ Play all' }));
    expect(screen.getByRole('button', { name: '↺ Stack' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    expect(avery.style.left).toBe(startX);

    // Drag/nudge then Reset snaps back to default Left stack
    fireEvent.keyDown(avery, { key: 'ArrowRight', shiftKey: true });
    expect(avery.style.left).not.toBe(startX);
    await user.click(screen.getByRole('button', { name: '↺ Reset' }));
    const leftDefaults = defaultStackPositions(lineup, 'left');
    expect(avery.style.left).toBe(`${leftDefaults.g1!.x}%`);

    // Switch to Left side and Right side sideline stacks
    await user.click(screen.getByRole('radio', { name: 'Left side' }));
    const leftSideDefaults = defaultStackPositions(lineup, 'left-sideline');
    expect(harper.style.left).toBe(`${leftSideDefaults.c1!.x}%`);
    expect(harper.style.top).toBe(`${leftSideDefaults.c1!.y}%`);

    // Step 1 on sideline moves Avery vertically away from basket (+y)
    const sideStartY = avery.style.top;
    await user.click(screen.getByRole('button', { name: 'Step 1→4' }));
    expect(parseFloat(avery.style.top)).toBeGreaterThan(parseFloat(sideStartY));

    // Mirror to Right side
    await user.click(screen.getByRole('radio', { name: 'Right side' }));
    const rightSideDefaults = defaultStackPositions(lineup, 'right-sideline');
    expect(harper.style.left).toBe(`${rightSideDefaults.c1!.x}%`);
  });

  it('keeps custom stack player order when switching between baseline and sideline stacks', async () => {
    const user = userEvent.setup();
    render(
      <Harness
        initial={{
          stack: {
            side: 'right',
            positions: {
              // Avery (g1) as custom inbounder, Harper (c1) at 4th spot
              g1: { x: 63, y: 7.5 },
              f2: { x: 63, y: 36 },
              f1: { x: 63, y: 50.5 },
              g2: { x: 63, y: 65 },
              c1: { x: 63, y: 79.5 },
            },
          },
        }}
      />,
    );

    await user.click(screen.getByRole('tab', { name: 'Inbounding Stack' }));
    expect(screen.getByRole('button', { name: /Avery.*inbounder/ })).toBeInTheDocument();

    // Switch baseline → Left side sideline → Right side sideline → Left lane: Avery stays inbounder, Devon stays #1, Harper stays #4
    await user.click(screen.getByRole('radio', { name: 'Left side' }));
    expect(screen.getByRole('button', { name: /Avery.*inbounder/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Devon.*stack position 1/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Harper.*stack position 4/ })).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Right side' }));
    expect(screen.getByRole('button', { name: /Avery.*inbounder/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Devon.*stack position 1/ })).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Left lane' }));
    expect(screen.getByRole('button', { name: /Avery.*inbounder/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Devon.*stack position 1/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Harper.*stack position 4/ })).toBeInTheDocument();
  });

  it('toggles Defense zone overlays, shifts players and zones with ball presets and drag, and keeps Box & 1 spy stationary', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole('tab', { name: 'Defense' }));
    expect(screen.getByRole('heading', { name: 'Defense' })).toBeInTheDocument();

    // Zones default to Off with no shaded zones or basketball rendered.
    const zonesBtn = screen.getByRole('button', { name: 'Zones: Off' });
    expect(zonesBtn).toHaveAttribute('aria-pressed', 'false');
    expect(document.querySelectorAll('[data-testid^="zone-area-"]')).toHaveLength(0);
    expect(document.querySelector('[data-ball-token]')).not.toBeInTheDocument();

    // Toggle Zones: On for 2-3 Zone → 5 shaded zones, draggable ball, and 5 ball preset buttons.
    await user.click(zonesBtn);
    expect(screen.getByRole('button', { name: 'Zones: On' })).toHaveAttribute('aria-pressed', 'true');
    expect(document.querySelectorAll('[data-testid^="zone-area-"]')).toHaveLength(5);
    const ball = screen.getByRole('button', { name: /Basketball/ });
    expect(screen.getByRole('button', { name: 'Top' })).toHaveAttribute('aria-pressed', 'true');

    // Record base positions of Center (Harper) and Low-Left forward (Casey) in 2-3.
    const harper = screen.getByRole('button', { name: /Harper/ });
    const casey = screen.getByRole('button', { name: /Casey/ });
    const harperBaseLeft = harper.style.left;
    const caseyBaseLeft = casey.style.left;

    // Tap L Corner → players shift left AND zone shifts subtly, without altering saved positions.
    await user.click(screen.getByRole('button', { name: 'L Corner' }));
    expect(screen.getByRole('button', { name: 'L Corner' })).toHaveAttribute('aria-pressed', 'true');
    expect(parseFloat(harper.style.left)).toBeLessThan(parseFloat(harperBaseLeft));
    expect(parseFloat(casey.style.left)).toBeLessThan(parseFloat(caseyBaseLeft));
    const lowLeftZone = screen.getByTestId('zone-area-low-left');
    expect(lowLeftZone.getAttribute('data-zone-shift')).not.toBe('0,0');

    // Drag the basketball freely with pointer events and nudge with keyboard arrows (without switching cards).
    const stage = document.querySelector('.court-stage') as HTMLElement;
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 400,
      height: 400,
      right: 400,
      bottom: 400,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    fireEvent.pointerDown(ball, { pointerId: 2, pointerType: 'touch', clientX: 24, clientY: 80 });
    fireEvent.pointerMove(ball, { pointerId: 2, pointerType: 'touch', clientX: 368, clientY: 200 });
    fireEvent.pointerUp(ball, { pointerId: 2, pointerType: 'touch', clientX: 368, clientY: 200 });
    expect(ball.style.left).toBe('92%');
    expect(parseFloat(harper.style.left)).toBeGreaterThan(parseFloat(harperBaseLeft));

    fireEvent.keyDown(ball, { key: 'ArrowLeft', shiftKey: true });
    expect(screen.getByRole('heading', { name: 'Defense' })).toBeInTheDocument();
    expect(ball.style.left).toBe('86%');

    // Toggling Zones: Off restores the exact saved positions (ball shifts are ephemeral).
    await user.click(screen.getByRole('button', { name: 'Zones: On' }));
    expect(document.querySelectorAll('[data-testid^="zone-area-"]')).toHaveLength(0);
    expect(harper.style.left).toBe(harperBaseLeft);
    expect(casey.style.left).toBe(caseyBaseLeft);

    // Switch to Box & 1 and turn Zones back On → 4 box zones + 1 unshaded spy that stays put on ball shift.
    await user.click(screen.getByRole('radio', { name: 'Box & 1' }));
    await user.click(screen.getByRole('button', { name: 'Zones: Off' }));
    expect(document.querySelectorAll('[data-testid^="zone-area-"]')).toHaveLength(4);
    const spy = screen.getByRole('button', { name: /Spy/ });
    expect(spy).toHaveClass('is-spy');
    expect(spy.textContent).toContain('SPY');
    const spyBaseLeft = spy.style.left;
    const spyBaseTop = spy.style.top;
    const boxPlayer = screen.getByRole('button', { name: /Casey/ });
    const boxBaseLeft = boxPlayer.style.left;

    await user.click(screen.getByRole('button', { name: 'R Corner' }));
    expect(spy.style.left).toBe(spyBaseLeft);
    expect(spy.style.top).toBe(spyBaseTop);
    expect(parseFloat(boxPlayer.style.left)).toBeGreaterThan(parseFloat(boxBaseLeft));

    // Reset snaps the ball back to Top as well.
    await user.click(screen.getByRole('button', { name: '↺ Reset' }));
    expect(screen.getByRole('button', { name: 'Top' })).toHaveAttribute('aria-pressed', 'true');
  });
});
