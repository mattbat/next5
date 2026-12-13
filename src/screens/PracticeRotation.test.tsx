/** Rotating stations through the real screens (PR4b). */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { db } from '../data/db';
import { createDemoTeam, createDrill, createPractice, editPractice } from '../data/repo';
import type { Practice } from '../data/types';
import * as practiceSound from '../practiceSound';
import type { TrackControls } from '../practiceSound';
import { paths } from '../router';
import { PracticeRunScreen } from './PracticeRunScreen';

let beep: ReturnType<typeof vi.spyOn>;
let playTrack: ReturnType<typeof vi.spyOn>;
let leaveTrack: ReturnType<typeof vi.spyOn>;
let setTrackControls: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  await Promise.all([db.teams.clear(), db.players.clear(), db.games.clear(), db.drills.clear(), db.practices.clear()]);
  localStorage.clear();
  beep = vi.spyOn(practiceSound, 'beep').mockImplementation(() => {});
  vi.spyOn(practiceSound, 'unlock').mockImplementation(() => {});
  vi.spyOn(practiceSound, 'soundOn').mockReturnValue(true);
  vi.spyOn(practiceSound, 'setSoundOn').mockImplementation(() => {});
  playTrack = vi.spyOn(practiceSound, 'playTrack').mockImplementation(() => {});
  vi.spyOn(practiceSound, 'stopTrack').mockImplementation(() => {});
  leaveTrack = vi.spyOn(practiceSound, 'leaveTrack').mockImplementation(() => {});
  setTrackControls = vi.spyOn(practiceSound, 'setTrackControls').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function goTo(hash: string) {
  await act(async () => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

/** A practice with one 12-minute block of Post work (team A) and Guard work (team B). */
async function setUp(changes: Partial<Practice> = {}) {
  const team = await createDemoTeam();
  const fields = { minutes: 12, court: 'half' as const, tags: [], equipment: [], notes: '' };
  const post = await createDrill({ ...fields, name: 'Post work' });
  const guard = await createDrill({ ...fields, name: 'Guard work' });
  const practice = await createPractice(team);
  await editPractice(practice.id, (p) => ({
    teams: { A: p.attending.slice(0, 5), B: p.attending.slice(5) },
    blocks: [
      {
        id: 'b1',
        minutes: 12,
        skipped: false,
        stations: [
          { drillId: post.id, coach: 'Coach Sam', group: 'A' },
          { drillId: guard.id, coach: 'Coach Lee', group: 'B' },
        ],
      },
    ],
    ...changes,
  }));
  return practice.id;
}

describe('rotating stations (PR4b)', () => {
  it('switches a block between parallel and rotate', async () => {
    const user = userEvent.setup();
    const id = await setUp();
    await goTo(paths.practice(id));
    render(<App />);
    const block = await screen.findByRole('listitem', { name: 'Block 1' });
    const mode = within(block).getByRole('radiogroup', { name: 'How the stations run' });
    expect(within(mode).getByRole('radio', { name: 'Parallel' })).toBeChecked();
    expect(within(block).queryByText(/Groups move to the next station/)).not.toBeInTheDocument();
    await user.click(within(mode).getByRole('radio', { name: 'Rotate' }));
    expect(await within(block).findByText(/Groups move to the next station every 6:00/)).toBeInTheDocument();
    expect(within(block).getByText(/Rotate every 6:00/)).toBeInTheDocument();
    await waitFor(async () => expect((await db.practices.get(id))!.blocks[0]!.rotate).toBe(true));
  });

  it('counts down to each rotation, moves the groups and beeps to rotate', async () => {
    const user = userEvent.setup();
    const id = await setUp({ status: 'live', current: 0, clock: { startedAt: 0, elapsed: 0 } });
    await editPractice(id, (p) => ({ blocks: p.blocks.map((b) => ({ ...b, rotate: true })) }));
    let t = 60_000;
    render(<PracticeRunScreen practiceId={id} now={() => t} />);
    expect(await screen.findByText('Rotation 1 of 2 · rotate in 5:00')).toBeInTheDocument();
    expect(screen.getByText('Coach Sam · Team A · Half court')).toBeInTheDocument();
    expect(beep).not.toHaveBeenCalled();

    // Six minutes in: the groups swap, with two beeps.
    t = 6 * 60_000 + 1000;
    expect(await screen.findByText('Rotation 2 of 2 · last one')).toBeInTheDocument();
    expect(screen.getByText('Coach Sam · Team B · Half court')).toBeInTheDocument();
    expect(screen.getByText('Coach Lee · Team A · Half court')).toBeInTheDocument();
    await waitFor(() => expect(beep).toHaveBeenCalledWith(2));
    expect(beep).toHaveBeenCalledTimes(1);

    // +1 min goes to this rotation only.
    await user.click(screen.getByRole('button', { name: '+1 min' }));
    await waitFor(async () => expect((await db.practices.get(id))!.blocks[0]).toMatchObject({ minutes: 13, added: [0, 1] }));
    await waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent(/^6:5\d$/));
  });

  it('runs parallel stations for the whole block without rotating', async () => {
    const id = await setUp({ status: 'live', current: 0, clock: { startedAt: 0, elapsed: 0 } });
    let t = 0;
    render(<PracticeRunScreen practiceId={id} now={() => t} />);
    expect(await screen.findByText('Coach Sam · Team A · Half court')).toBeInTheDocument();
    t = 6 * 60_000 + 1000;
    await waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('5:59'));
    expect(screen.queryByText(/Rotation/)).not.toBeInTheDocument();
    expect(screen.getByText('Coach Sam · Team A · Half court')).toBeInTheDocument();
    expect(beep).not.toHaveBeenCalled();
  });

  it('hands the rest of the block to the timer track, so it beeps when locked (PR7c)', async () => {
    const user = userEvent.setup();
    const id = await setUp({ status: 'live', current: 0, clock: { startedAt: 0, elapsed: 0 } });
    await editPractice(id, (p) => ({ blocks: p.blocks.map((b) => ({ ...b, rotate: true })) }));
    const t = 60_000;
    const { unmount } = render(<PracticeRunScreen practiceId={id} now={() => t} />);
    await waitFor(() =>
      expect(playTrack).toHaveBeenLastCalledWith([
        { at: 5 * 60_000, count: 2 },
        { at: 10 * 60_000, count: 1 },
        { at: 11 * 60_000, count: 3 },
      ], expect.objectContaining({
        title: 'Post work + Guard work',
        album: 'Block 1 of 1 · rotate every 6:00',
        elapsed: 60,
        length: 12 * 60,
      })),
    );
    // Paused: nothing left to beep. Ticking clock alone doesn't remake it.
    const calls = playTrack.mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'Pause' }));
    await waitFor(() => expect(playTrack).toHaveBeenLastCalledWith([], expect.objectContaining({ elapsed: 60 })));
    expect(playTrack.mock.calls.length).toBe(calls + 1);
    unmount();
    expect(leaveTrack).toHaveBeenCalled();
  });

  it('pauses, resumes and moves on from the lock screen and Apple Watch buttons (PR7c)', async () => {
    const id = await setUp({ status: 'live', current: 0, clock: { startedAt: 0, elapsed: 0 } });
    let t = 60_000;
    render(<PracticeRunScreen practiceId={id} now={() => t} />);
    await screen.findByRole('button', { name: 'Pause' });
    // The screen hands over the buttons once it has rendered.
    await waitFor(() => expect(setTrackControls).toHaveBeenCalled());
    const controls = setTrackControls.mock.calls[0]![0] as TrackControls;

    await act(async () => controls.pause());
    expect(await screen.findByRole('button', { name: 'Resume' })).toBeInTheDocument();
    await waitFor(async () => expect((await db.practices.get(id))!.clock).toEqual({ startedAt: null, elapsed: 60_000 }));
    // Pressing pause again does nothing more.
    await act(async () => controls.pause());
    expect((await db.practices.get(id))!.lastRun?.label).toBe('Pause');

    t = 90_000;
    await act(async () => controls.play());
    expect(await screen.findByRole('button', { name: 'Pause' })).toBeInTheDocument();

    // ⏭ on the last drill finishes, like Next; Undo can bring it back.
    await act(async () => controls.next());
    await waitFor(async () => expect((await db.practices.get(id))!.status).toBe('done'));
  });

  it('shows the whole practice ahead of or behind its target beside the drill (PR7d)', async () => {
    // One 12-minute block for a 15-minute practice: 3 minutes to spare.
    const id = await setUp({ status: 'live', current: 0, clock: { startedAt: 0, elapsed: 0 }, length: 15 });
    let t = 60_000;
    render(<PracticeRunScreen practiceId={id} now={() => t} />);
    const pace = await screen.findByRole('region', { name: 'Practice' });
    expect(pace).toHaveTextContent('3min ahead');
    expect(pace).toHaveClass('ahead');
    // 17 minutes into the 12-minute block: 2 behind.
    t = 17 * 60_000;
    await waitFor(() => expect(pace).toHaveTextContent('2min behind'));
    expect(pace).toHaveClass('behind');
  });

  it('counts paused time against the gym booking (PR7d)', async () => {
    // Booked 6:00 to 6:15 PM; 12 minutes planned; paused 2 minutes in, now 6:08.
    const six = new Date(2026, 11, 1, 18, 0).getTime();
    const id = await setUp({
      status: 'live',
      current: 0,
      date: '2026-12-01',
      time: '18:00',
      length: 15,
      startedAt: six,
      clock: { startedAt: null, elapsed: 2 * 60_000 },
    });
    render(<PracticeRunScreen practiceId={id} now={() => six + 8 * 60_000} />);
    // 6:08 + 10 left = 6:18: three past 6:15.
    const pace = await screen.findByRole('region', { name: 'Practice' });
    expect(pace).toHaveTextContent('3min behind');
    expect(pace).toHaveTextContent('target 6:15 PM');
  });
});
