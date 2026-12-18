/** Peeking at future and past practice blocks while running practice (PR7). */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../data/db';
import { createDemoTeam, createDrill, createPractice, editPractice } from '../data/repo';
import type { Practice } from '../data/types';
import * as practiceSound from '../practiceSound';
import type { TrackControls } from '../practiceSound';
import { PracticeRunScreen } from './PracticeRunScreen';

let beep: ReturnType<typeof vi.spyOn>;
let setTrackControls: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  await Promise.all([db.teams.clear(), db.players.clear(), db.games.clear(), db.drills.clear(), db.practices.clear()]);
  localStorage.clear();
  beep = vi.spyOn(practiceSound, 'beep').mockImplementation(() => {});
  vi.spyOn(practiceSound, 'unlock').mockImplementation(() => {});
  vi.spyOn(practiceSound, 'soundOn').mockReturnValue(true);
  vi.spyOn(practiceSound, 'setSoundOn').mockImplementation(() => {});
  vi.spyOn(practiceSound, 'playTrack').mockImplementation(() => {});
  vi.spyOn(practiceSound, 'stopTrack').mockImplementation(() => {});
  vi.spyOn(practiceSound, 'leaveTrack').mockImplementation(() => {});
  setTrackControls = vi.spyOn(practiceSound, 'setTrackControls').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

const SIX_PM = new Date(2026, 11, 1, 18, 0).getTime();

async function setUpMultiBlock(changes: Partial<Practice> = {}) {
  const team = await createDemoTeam();
  const warmup = await createDrill({
    name: 'Dynamic warm-up',
    minutes: 8,
    court: 'full',
    tags: ['Warm-up'],
    equipment: ['Cones'],
    notes: 'High knees and defensive slides.',
  });
  const closeouts = await createDrill({
    name: 'Closeouts',
    minutes: 10,
    court: 'half',
    tags: ['Defense'],
    equipment: [],
    notes: 'Chop your feet on the catch.',
  });
  const post = await createDrill({
    name: 'Post work',
    minutes: 12,
    court: 'half',
    tags: ['Offense'],
    equipment: ['2 balls'],
    notes: 'Drop step to the middle.',
  });
  const guard = await createDrill({
    name: 'Guard work',
    minutes: 12,
    court: 'half',
    tags: ['Ball handling'],
    equipment: ['Cones'],
    notes: 'Keep eyes up.',
  });
  const scrimmage = await createDrill({
    name: 'Scrimmage',
    minutes: 15,
    court: 'full',
    tags: ['Scrimmage'],
    equipment: ['Practice pinnies'],
    notes: 'No dribble limit.',
  });
  const practice = await createPractice(team);
  await editPractice(practice.id, (p) => ({
    date: '2026-12-01',
    time: '18:00',
    length: 40,
    status: 'live',
    current: 1,
    startedAt: SIX_PM,
    clock: { startedAt: SIX_PM + 8 * 60_000, elapsed: 0 },
    teams: { A: p.attending.slice(0, 5), B: p.attending.slice(5) },
    blocks: [
      {
        id: 'b1',
        minutes: 8,
        actualSeconds: 450,
        skipped: false,
        stations: [{ drillId: warmup.id, coach: '', group: 'all' }],
      },
      {
        id: 'b2',
        minutes: 10,
        skipped: false,
        stations: [{ drillId: closeouts.id, coach: 'Coach Sam', group: 'all' }],
      },
      {
        id: 'b3',
        minutes: 12,
        skipped: false,
        rotate: true,
        stations: [
          { drillId: post.id, coach: 'Coach Sam', group: 'A' },
          { drillId: guard.id, coach: 'Coach Lee', group: 'B' },
        ],
      },
      {
        id: 'b4',
        minutes: 15,
        skipped: false,
        stations: [{ drillId: scrimmage.id, coach: '', group: 'all' }],
      },
    ],
    ...changes,
  }));
  return practice.id;
}

describe('peeking practice blocks while running (PR7)', () => {
  it('peeks future and past blocks read-only via the scrubber and Up next, supports Play cards, and returns to live', async () => {
    const user = userEvent.setup();
    const id = await setUpMultiBlock();
    // 2 minutes into Block 2 (Closeouts): 8:00 left on the live clock.
    const now = SIX_PM + 10 * 60_000;
    render(<PracticeRunScreen practiceId={id} now={() => now} />);

    expect(await screen.findByRole('heading', { name: 'Block 2 of 4', level: 1 })).toBeInTheDocument();
    const scrubber = screen.getByRole('navigation', { name: 'Blocks (2 of 4)' });
    expect(within(scrubber).getByRole('button', { name: 'Block 1: Dynamic warm-up (done)' })).toBeInTheDocument();
    expect(within(scrubber).getByRole('button', { name: 'Block 2: Closeouts (live)' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(scrubber).getByRole('button', { name: 'Block 3: Post work + Guard work' })).toBeInTheDocument();
    expect(within(scrubber).getByRole('button', { name: 'Block 4: Scrimmage' })).toBeInTheDocument();

    // Tap Up next to peek Block 3 (rotating stations).
    await user.click(within(screen.getByRole('region', { name: 'Up next' })).getByRole('button'));
    expect(screen.getByRole('heading', { name: 'Block 3 of 4', level: 1 })).toBeInTheDocument();
    const status = screen.getAllByRole('status')[0]!;
    expect(status).toHaveTextContent('Peeking · Block 3 of 4');
    expect(status).toHaveTextContent('8:00');
    expect(screen.getByRole('region', { name: 'Peeked block timing' })).toHaveTextContent('12 min planned · ~6:18–6:30 PM');
    expect(screen.getByText('2 stations · rotate every 6:00 (starting groups shown)')).toBeInTheDocument();
    expect(screen.getByText('Coach Sam · Team A · Half court')).toBeInTheDocument();
    expect(screen.getByText('Coach Lee · Team B · Half court')).toBeInTheDocument();
    expect(screen.getByText('Drop step to the middle.')).toBeInTheDocument();
    expect(screen.getByText('Needs: 2 balls')).toBeInTheDocument();

    // Read-only while peeking: timer controls, ratings, and sound switch are hidden.
    expect(screen.queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+1 min' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Skip' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Went well' })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Return to live (Block 2)' })).toBeInTheDocument();

    // Play cards works while peeking.
    await user.click(screen.getByRole('button', { name: 'Play cards for Post work' }));
    expect(within(screen.getByRole('dialog')).getByText('Post work')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Done' }));

    // Step forward via Up next to Block 4 (projected late: ends 6:45 vs 6:40 target = 5 min past).
    await user.click(within(screen.getByRole('region', { name: 'Up next' })).getByRole('button'));
    expect(screen.getByRole('heading', { name: 'Block 4 of 4', level: 1 })).toBeInTheDocument();
    expect(screen.getByText('Ends 5 min past your 40 min at this pace.')).toBeInTheDocument();
    expect(screen.getByText('Needs: Practice pinnies')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Up next' })).not.toBeInTheDocument();

    // Peek past Block 1 (done).
    await user.click(within(scrubber).getByRole('button', { name: 'Block 1: Dynamic warm-up (done)' }));
    expect(screen.getByRole('heading', { name: 'Block 1 of 4', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Done · Block 1 of 4');
    expect(screen.getByRole('region', { name: 'Peeked block timing' })).toHaveTextContent('Ran 7:30 · 8 min planned');

    // Return to live via the footer button.
    await user.click(screen.getByRole('button', { name: 'Return to live (Block 2)' }));
    expect(screen.getByRole('heading', { name: 'Block 2 of 4', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Went well' })).toBeInTheDocument();

    // Peek again and return via the banner's Live button.
    await user.click(within(scrubber).getByRole('button', { name: 'Block 4: Scrimmage' }));
    expect(screen.getByRole('heading', { name: 'Block 4 of 4', level: 1 })).toBeInTheDocument();
    await user.click(within(screen.getAllByRole('status')[0]!).getByRole('button', { name: 'Live' }));
    expect(screen.getByRole('heading', { name: 'Block 2 of 4', level: 1 })).toBeInTheDocument();

    // Peek Block 1 and return via Up next (which points to the live Block 2).
    await user.click(within(scrubber).getByRole('button', { name: 'Block 1: Dynamic warm-up (done)' }));
    await user.click(within(screen.getByRole('region', { name: 'Up next' })).getByRole('button'));
    expect(screen.getByRole('heading', { name: 'Block 2 of 4', level: 1 })).toBeInTheDocument();
  });

  it('shows skipped past blocks as skipped and omits pre-skipped future blocks from the scrubber', async () => {
    const user = userEvent.setup();
    const id = await setUpMultiBlock();
    await editPractice(id, (p) => ({
      blocks: p.blocks.map((b, i) =>
        i === 0 ? { ...b, skipped: true, actualSeconds: undefined } : i === 2 ? { ...b, skipped: true } : b,
      ),
    }));
    render(<PracticeRunScreen practiceId={id} now={() => SIX_PM + 10 * 60_000} />);

    expect(await screen.findByRole('heading', { name: 'Block 2 of 3', level: 1 })).toBeInTheDocument();
    const scrubber = screen.getByRole('navigation', { name: 'Blocks (2 of 3)' });
    const skippedPill = within(scrubber).getByRole('button', { name: 'Block 1: Dynamic warm-up (skipped)' });
    expect(skippedPill).toHaveClass('skipped');
    expect(within(scrubber).queryByRole('button', { name: /Post work/ })).not.toBeInTheDocument();
    expect(within(scrubber).getByRole('button', { name: 'Block 3: Scrimmage' })).toBeInTheDocument();

    await user.click(skippedPill);
    expect(screen.getByRole('status')).toHaveTextContent('Skipped · Block 1 of 3');
    expect(screen.getByRole('region', { name: 'Peeked block timing' })).toHaveTextContent('Skipped · 8 min planned');
  });

  it('keeps the live clock and beeps running while peeking, and exits peek when the watch advances', async () => {
    const user = userEvent.setup();
    const id = await setUpMultiBlock();
    let t = SIX_PM + 10 * 60_000; // 2 min into Block 2 (8:00 left)
    render(<PracticeRunScreen practiceId={id} now={() => t} />);

    const scrubber = await screen.findByRole('navigation', { name: 'Blocks (2 of 4)' });
    await waitFor(() => expect(setTrackControls).toHaveBeenCalled());
    const controls = setTrackControls.mock.calls[0]![0] as TrackControls;

    // Peek Block 4 while Block 2 runs.
    await user.click(within(scrubber).getByRole('button', { name: 'Block 4: Scrimmage' }));
    expect(screen.getByRole('heading', { name: 'Block 4 of 4', level: 1 })).toBeInTheDocument();
    expect(screen.getByLabelText('Live block 2 time left')).toHaveTextContent('8:00');

    // Advance live clock to 59s left on Block 2 -> live countdown updates and 1-minute beep still fires!
    t = SIX_PM + 17 * 60_000 + 1_000;
    await waitFor(() => expect(screen.getByLabelText('Live block 2 time left')).toHaveTextContent('0:59'));
    await waitFor(() => expect(beep).toHaveBeenCalledWith(1));

    // Watch Next (⏭) advances practice to Block 3 and returns the screen to live.
    await act(async () => controls.next());
    expect(await screen.findByRole('heading', { name: 'Block 3 of 4', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
  });

  it('hides the scrubber for a single-block practice', async () => {
    const id = await setUpMultiBlock();
    await editPractice(id, (p) => ({
      current: 0,
      blocks: [p.blocks[1]!],
    }));
    render(<PracticeRunScreen practiceId={id} now={() => SIX_PM + 10 * 60_000} />);
    expect(await screen.findByRole('heading', { name: 'Block 1 of 1', level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: /Blocks/ })).not.toBeInTheDocument();
  });
});
