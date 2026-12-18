/** Practice planning through the real screens (PR1–PR10). */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { db } from '../data/db';
import { addStarterDrills, createDemoTeam, createDrill, createPractice, editPractice } from '../data/repo';
import { STARTER_DRILLS } from '../data/starterDrills';
import { paths } from '../router';

const shared: string[] = [];

beforeEach(async () => {
  await Promise.all([db.teams.clear(), db.players.clear(), db.games.clear(), db.drills.clear(), db.practices.clear()]);
  localStorage.clear();
  sessionStorage.clear();
  shared.length = 0;
  Object.assign(navigator, {
    share: vi.fn(async ({ text }: { text: string }) => {
      shared.push(text);
    }),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (navigator as { share?: unknown }).share;
});

async function goTo(hash: string) {
  await act(async () => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

function fill(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

describe('drill library (PR2, PR3)', () => {
  it('adds the starter drills, then edits, retires and deletes drills', async () => {
    const user = userEvent.setup();
    await goTo(paths.drills());
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Add starter drills' }));
    expect(await screen.findByRole('status')).toHaveTextContent(`Added ${STARTER_DRILLS.length} starter drills`);
    await user.click(screen.getByRole('button', { name: 'Add starter drills' }));
    expect(await screen.findByRole('status')).toHaveTextContent('You already have every starter drill.');

    // Search and filter.
    const search = screen.getByRole('searchbox', { name: 'Search drills' });
    fill(search, 'mikan');
    expect(screen.getAllByRole('button', { name: /Mikan drill/ })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /Closeouts/ })).not.toBeInTheDocument();
    fill(search, '');
    await user.click(within(screen.getByRole('group', { name: 'Filter by tag' })).getByRole('button', { name: 'Inbounding' }));
    expect(screen.getByRole('button', { name: /Inbounds: box play/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mikan drill/ })).not.toBeInTheDocument();

    // A new drill with a custom tag.
    await user.click(screen.getByRole('button', { name: '+ New drill' }));
    const sheet = screen.getByRole('dialog', { name: 'New drill' });
    fill(within(sheet).getByLabelText('Name'), 'Zone press');
    await user.click(within(sheet).getByRole('button', { name: 'Defense' }));
    fill(within(sheet).getByLabelText('New tag'), 'Press break');
    await user.click(within(sheet).getByRole('button', { name: 'Add' }));
    fill(within(sheet).getByLabelText(/Equipment/), 'Cones\nPinnies');
    await user.click(within(sheet).getByRole('button', { name: 'Add drill' }));
    await waitFor(async () => expect(await db.drills.where('name').equals('Zone press').first()).toMatchObject({
      tags: ['Defense', 'Press break'],
      equipment: ['Cones', 'Pinnies'],
      court: 'half',
    }));

    // Retire it, then bring it back.
    await user.click(within(screen.getByRole('group', { name: 'Filter by tag' })).getByRole('button', { name: 'Inbounding' }));
    await user.click(await screen.findByRole('button', { name: /Zone press/ }));
    await user.click(screen.getByRole('button', { name: 'Retire' }));
    expect(await screen.findByRole('button', { name: /Show retired drills \(1\)/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Zone press/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Show retired drills/ }));
    await user.click(screen.getByRole('button', { name: /Zone press/ }));
    await user.click(screen.getByRole('button', { name: 'Bring back' }));

    // Delete it.
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await user.click(await screen.findByRole('button', { name: /Zone press/ }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(async () => expect(await db.drills.where('name').equals('Zone press').count()).toBe(0));
  });

  it('won’t delete a drill a practice uses, and suggests retiring it', async () => {
    const user = userEvent.setup();
    const team = await createDemoTeam();
    const drill = await createDrill({ name: 'Closeouts', minutes: 8, court: 'half', tags: [], equipment: [], notes: '' });
    const practice = await createPractice(team);
    await editPractice(practice.id, () => ({
      blocks: [{ id: 'b1', minutes: 8, skipped: false, stations: [{ drillId: drill.id, coach: '', group: 'all', rating: 'down', note: 'Too slow' }] }],
    }));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await goTo(paths.drills());
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /Closeouts/ }));
    // Past notes show on the drill (PR8).
    expect(await screen.findByText(/Too slow/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Retire it instead');
    expect(await db.drills.count()).toBe(1);
  });
});

describe('a practice from plan to review (PR1, PR4–PR10)', () => {
  it('plans, shares, runs and reviews a practice, and counts it in season stats', async () => {
    const user = userEvent.setup();
    const team = await createDemoTeam();
    await addStarterDrills();
    await goTo(paths.team(team.id));
    render(<App />);

    // PR1: the Practice tab.
    await user.click(await screen.findByRole('radio', { name: 'Practice' }));
    expect(await screen.findByText(/No practices yet/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '+ New practice' }));
    expect(await screen.findByRole('heading', { name: 'Practice', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Attending (10)' })).toBeInTheDocument();

    // PR4: drills, a station at the same time, lengths and order.
    const addDrill = async (name: string) => {
      await user.click(screen.getByRole('button', { name: '+ Add drill' }));
      await user.click(within(screen.getByRole('dialog', { name: 'Add a drill' })).getByRole('button', { name: `Add ${name}` }));
    };
    await addDrill('Dynamic warm-up');
    await addDrill('Closeouts');
    await addDrill('Scrimmage');
    const block = (n: number) => screen.getByRole('listitem', { name: `Block ${n}` });
    await waitFor(() => expect(block(3)).toBeInTheDocument());
    await user.click(within(block(2)).getByRole('button', { name: '+ Station' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Add a station' })).getByRole('button', { name: 'Add Form shooting' }));
    await waitFor(() => expect(within(block(2)).getByText('Form shooting')).toBeInTheDocument());
    expect(screen.getByText('31 of 75 min')).toBeInTheDocument();
    expect(screen.getByText(/Needs the full court/)).toBeInTheDocument();
    await user.click(within(block(1)).getByRole('button', { name: 'More minutes' }));
    expect(await screen.findByText('32 of 75 min')).toBeInTheDocument();
    // Reorder by the drag handle; its arrow keys move a block one place.
    expect(screen.queryByRole('button', { name: 'Move up' })).not.toBeInTheDocument();
    within(block(3)).getByRole('button', { name: 'Drag Scrimmage to reorder' }).focus();
    await user.keyboard('{ArrowUp}');
    await waitFor(() => expect(within(block(2)).getByText('Scrimmage')).toBeInTheDocument());
    within(block(2)).getByRole('button', { name: 'Drag Scrimmage to reorder' }).focus();
    await user.keyboard('{ArrowDown}');
    await waitFor(() => expect(within(block(3)).getByText('Scrimmage')).toBeInTheDocument());

    // PR4a: a target of 25 minutes leaves the scrimmage (ending at 32) highlighted.
    expect(screen.queryByText(/won’t finish on time/)).not.toBeInTheDocument();
    const createdPractice = (await db.practices.toArray())[0]!;
    await editPractice(createdPractice.id, () => ({ length: 30 }));
    expect(await screen.findByText('32 of 30 min')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Fewer minutes of practice' }));
    expect(await screen.findByText('32 of 25 min')).toBeInTheDocument();
    expect(screen.getByText(/7 min past your 25 min\. Highlighted drills won’t finish on time\./)).toBeInTheDocument();
    expect(block(3)).toHaveClass('late');
    expect(within(block(3)).getByText('ends 7 min past your 25 min')).toBeInTheDocument();
    expect(block(2)).not.toHaveClass('late');

    // Coaches and groups for the stations.
    const coach1 = within(block(2)).getByLabelText('Coach for Closeouts');
    fill(coach1, 'Coach Sam');
    fireEvent.blur(coach1);
    const coach2 = within(block(2)).getByLabelText('Coach for Form shooting');
    fill(coach2, 'Coach Lee');
    fireEvent.blur(coach2);
    await user.click(within(within(block(2)).getByRole('radiogroup', { name: 'Group for Closeouts' })).getByRole('radio', { name: 'A' }));
    await user.click(within(within(block(2)).getByRole('radiogroup', { name: 'Group for Form shooting' })).getByRole('radio', { name: 'B' }));

    // PR5: balanced teams, and moving a player.
    await user.click(screen.getByRole('button', { name: 'Balanced' }));
    expect(await screen.findByRole('heading', { name: 'Team A (5)' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Team B (5)' })).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: /^Move .* to team B$/ })[0]!);
    expect(await screen.findByRole('heading', { name: 'Team A (4)' })).toBeInTheDocument();

    // PR6: equipment from the always-bring list and the drills.
    expect(screen.getByText('Whistle')).toBeInTheDocument();
    expect(screen.getByText('Practice pinnies')).toBeInTheDocument();

    // PR10: sharing.
    expect(screen.queryByRole('button', { name: /Station card/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Coaches’ plan' }));
    await waitFor(() => expect(shared).toHaveLength(1));
    expect(shared[0]).toContain('Closeouts\n  Coach: Coach Sam\n  Players: Team A');
    expect(shared[0]).toContain('Form shooting\n  Coach: Coach Lee\n  Players: Team B');
    await user.click(screen.getByRole('button', { name: 'Parents' }));
    await waitFor(() => expect(shared).toHaveLength(2));
    expect(shared[1]).toContain('What we’ll work on:');
    expect(shared[1]).not.toContain('Coach Sam');

    // PR7: run it.
    await user.click(screen.getByRole('button', { name: 'Start practice' }));
    expect(await screen.findByRole('heading', { name: 'Block 1 of 3', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('timer')).toHaveTextContent(/^(9:00|8:5\d)$/);
    // When Start was tapped is kept, so pace goes by the time of day (PR7d).
    expect((await db.practices.toArray())[0]!.startedAt).toBeGreaterThan(Date.now() - 60_000);
    expect(screen.getByRole('region', { name: 'Practice' })).toHaveTextContent(/target \d+:\d\d [AP]M/);
    expect(screen.getByRole('region', { name: 'Up next' })).toHaveTextContent('Closeouts + Form shooting · 8 min');
    await user.click(screen.getByRole('button', { name: 'Pause' }));
    expect(await screen.findByText('Paused')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Resume' }));
    await user.click(screen.getByRole('button', { name: 'Went well' }));
    expect(screen.getByText(/Won’t finish on time: Scrimmage\./)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('heading', { name: 'Block 2 of 3', level: 1 })).toBeInTheDocument();

    // PR7a: a wrong tap can be undone.
    await user.click(screen.getByRole('button', { name: '↶ Undo Next' }));
    expect(await screen.findByRole('heading', { name: 'Block 1 of 3', level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Undo/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('heading', { name: 'Block 2 of 3', level: 1 })).toBeInTheDocument();
    expect(screen.getByText('Coach Sam · Team A · Half court')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Skip' }));
    expect(await screen.findByRole('heading', { name: 'Block 3 of 3', level: 1 })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Finish practice' }));

    // Finished by mistake: undo from the review goes back to the last drill.
    expect(await screen.findByRole('heading', { name: 'Practice review', level: 1 })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '↶ Undo Finish practice' }));
    expect(await screen.findByRole('heading', { name: 'Block 3 of 3', level: 1 })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Finish practice' }));

    // PR8: review.
    expect(await screen.findByRole('heading', { name: 'Practice review', level: 1 })).toBeInTheDocument();
    const well = screen.getByLabelText('What went well');
    fill(well, 'Great hustle');
    fireEvent.blur(well);
    await waitFor(async () => expect((await db.practices.toArray())[0]!.wentWell).toBe('Great hustle'));
    const practice = (await db.practices.toArray())[0]!;
    expect(practice.status).toBe('done');
    expect(practice.blocks[0]!.stations[0]!.rating).toBe('up');
    expect(practice.blocks[1]!.skipped).toBe(true);

    // PR9: season stats on the Practice tab.
    await goTo(paths.team(team.id));
    expect(await screen.findByRole('table', { name: 'Time by tag' })).toBeInTheDocument();
    const byDrill = screen.getByRole('table', { name: 'Time by drill' });
    expect(within(byDrill).getByText('Dynamic warm-up')).toBeInTheDocument();
    expect(within(byDrill).getByText('Scrimmage')).toBeInTheDocument();
    expect(within(byDrill).queryByText('Closeouts')).not.toBeInTheDocument();
  });

  it('hand-picks players for custom stations, one drill per block (PR4)', async () => {
    const user = userEvent.setup();
    const team = await createDemoTeam();
    await addStarterDrills();
    const practice = await createPractice(team);
    const all = await db.drills.toArray();
    const d1 = all.find((d) => d.name === 'Closeouts')!;
    const d2 = all.find((d) => d.name === 'Form shooting')!;
    await editPractice(practice.id, () => ({
      blocks: [
        {
          id: 'b1',
          minutes: 10,
          skipped: false,
          stations: [
            { drillId: d1.id, coach: '', group: 'all' as const },
            { drillId: d2.id, coach: '', group: 'all' as const },
          ],
        },
      ],
    }));
    await goTo(paths.practice(practice.id));
    render(<App />);

    const group = async (name: string, option: string) =>
      user.click(within(await screen.findByRole('radiogroup', { name: `Group for ${name}` })).getByRole('radio', { name: option }));
    await group('Closeouts', 'Custom');
    const sheet1 = await screen.findByRole('dialog', { name: 'Players for Closeouts' });
    expect(within(sheet1).getAllByRole('checkbox')).toHaveLength(10);
    expect(within(sheet1).getAllByText('G').length).toBeGreaterThan(0);
    const firstName = (await db.players.where('teamId').equals(team.id).sortBy('name'))[0]!.name;
    await user.click(within(sheet1).getByRole('checkbox', { name: `${firstName} in this drill` }));
    await waitFor(async () => expect((await db.practices.get(practice.id))!.blocks[0]!.stations[0]!.players).toHaveLength(1));
    // The other station is for everyone, so nobody is left out yet.
    expect(within(sheet1).queryByText(/Not in a drill yet:/)).not.toBeInTheDocument();
    await user.click(within(sheet1).getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('button', { name: 'Choose players for Closeouts' })).toHaveTextContent(/^1 player: \w+ · Choose$/);

    // The same player in the second station moves out of the first.
    await group('Form shooting', 'Custom');
    const sheet2 = await screen.findByRole('dialog', { name: 'Players for Form shooting' });
    const row = within(sheet2).getByRole('checkbox', { name: `${firstName} in this drill` }).closest('label') as HTMLElement;
    expect(within(row).getByText('In another drill')).toBeInTheDocument();
    await user.click(within(row).getByRole('checkbox'));
    await waitFor(async () => {
      const stations = (await db.practices.get(practice.id))!.blocks[0]!.stations;
      expect(stations[0]!.players).toEqual([]);
      expect(stations[1]!.players).toHaveLength(1);
    });
    expect(await within(sheet2).findByText(/Not in a drill yet:/)).toBeInTheDocument();
    await user.click(within(sheet2).getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('button', { name: 'Choose players for Closeouts' })).toHaveTextContent('Choose players');

    // The run screen lists the picked names.
    await user.click(screen.getByRole('button', { name: 'Start practice' }));
    expect(await screen.findByRole('heading', { name: 'Block 1 of 1', level: 1 })).toBeInTheDocument();
    expect(screen.getByText(firstName)).toBeInTheDocument();
  });

  it('asks to mark attendance before picking players', async () => {
    const user = userEvent.setup();
    const team = await createDemoTeam();
    await addStarterDrills();
    const practice = await createPractice(team);
    const drill = (await db.drills.toArray())[0]!;
    await editPractice(practice.id, () => ({
      attending: [],
      blocks: [{ id: 'b1', minutes: 5, skipped: false, stations: [{ drillId: drill.id, coach: '', group: 'all' as const }] }],
    }));
    await goTo(paths.practice(practice.id));
    render(<App />);
    await user.click(await screen.findByRole('radio', { name: 'Custom' }));
    expect(await screen.findByText(/Nobody is marked as attending/)).toBeInTheDocument();
  });

  it('changes the team’s always-bring list in team Settings (PR6)', async () => {
    const user = userEvent.setup();
    const team = await createDemoTeam();
    await goTo(paths.team(team.id));
    render(<App />);
    await user.click(await screen.findByRole('radio', { name: 'Settings' }));
    const box = screen.getByLabelText('Always bring');
    expect(box).toHaveValue('Basketballs\nBall pump\nWhistle\nPractice pinnies\nWater\nFirst-aid kit');
    fill(box, 'Balls\nCones');
    fireEvent.blur(box);
    await waitFor(async () => expect((await db.teams.get(team.id))!.alwaysBring).toEqual(['Balls', 'Cones']));
  });

  it('shares the coaches’ plan as a PDF file (PR10)', async () => {
    const user = userEvent.setup();
    const team = await createDemoTeam();
    const practice = await createPractice(team);
    const files: File[] = [];
    Object.assign(navigator, {
      canShare: () => true,
      share: vi.fn(async ({ files: f }: { files: File[] }) => {
        files.push(...f);
      }),
    });
    await goTo(paths.practice(practice.id));
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Coaches’ plan (PDF)' }));
    await waitFor(() => expect(files).toHaveLength(1), { timeout: 10_000 });
    expect(files[0]!.name).toBe(`Practice plan ${practice.date}.pdf`);
    expect(files[0]!.type).toBe('application/pdf');
    expect(await screen.findByRole('status')).toHaveTextContent('Plan shared.');
    delete (navigator as { canShare?: unknown }).canShare;
  });

  it('makes web links in coaching points tappable on the timer screen', async () => {
    const team = await createDemoTeam();
    const drill = await createDrill({ name: 'Form shooting', minutes: 8, court: 'half', tags: [], equipment: [], notes: 'Elbow in. Video: https://example.com/form.' });
    const practice = await createPractice(team);
    await editPractice(practice.id, () => ({
      status: 'live' as const,
      current: 0,
      clock: { startedAt: null, elapsed: 0 },
      blocks: [{ id: 'b1', minutes: 8, skipped: false, stations: [{ drillId: drill.id, coach: '', group: 'all' as const }] }],
    }));
    await goTo(paths.practiceRun(practice.id));
    render(<App />);
    const link = await screen.findByRole('link', { name: 'https://example.com/form' });
    expect(link).toHaveAttribute('href', 'https://example.com/form');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('opens a running practice on its timer, and explains one that isn’t running', async () => {
    const team = await createDemoTeam();
    const practice = await createPractice(team);
    await goTo(paths.practiceRun(practice.id));
    render(<App />);
    expect(await screen.findByText('This practice hasn’t started.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See the plan' })).toHaveAttribute('href', paths.practice(practice.id));
  });

  it('keeps the screen awake across the practice plan and timer, and releases it when finished (PR7)', async () => {
    const user = userEvent.setup();
    const release = vi.fn(async () => {});
    const request = vi.fn(async () => ({ release, addEventListener: vi.fn() }));
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
    try {
      const team = await createDemoTeam();
      const drill = await createDrill({ name: 'Closeouts', minutes: 8, court: 'half', tags: [], equipment: [], notes: '' });
      const practice = await createPractice(team);
      await editPractice(practice.id, () => ({
        blocks: [{ id: 'b1', minutes: 8, skipped: false, stations: [{ drillId: drill.id, coach: '', group: 'all' as const }] }],
      }));

      // Planned practice screen acquires wake lock.
      await goTo(paths.practice(practice.id));
      render(<App />);
      await screen.findByRole('button', { name: 'Start practice' });
      await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
      expect(screen.queryByText(/may lock during practice/)).not.toBeInTheDocument();

      // Starting practice acquires wake lock on the timer screen.
      await user.click(screen.getByRole('button', { name: 'Start practice' }));
      await screen.findByRole('heading', { name: 'Block 1 of 1', level: 1 });
      await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
      expect(screen.queryByText(/may lock during practice/)).not.toBeInTheDocument();

      // Going back to the plan while live still keeps the screen awake.
      await user.click(screen.getByRole('link', { name: 'Back' }));
      await screen.findByRole('link', { name: 'Back to practice' });
      await waitFor(() => expect(request).toHaveBeenCalledTimes(3));

      // Returning to the timer and finishing releases the lock on the review screen.
      await user.click(screen.getByRole('link', { name: 'Back to practice' }));
      await screen.findByRole('heading', { name: 'Block 1 of 1', level: 1 });
      await waitFor(() => expect(request).toHaveBeenCalledTimes(4));
      const releasesBeforeFinish = release.mock.calls.length;
      await user.click(screen.getByRole('button', { name: 'Finish practice' }));
      await screen.findByRole('heading', { name: 'Practice review', level: 1 });
      await waitFor(() => expect(release.mock.calls.length).toBeGreaterThan(releasesBeforeFinish));
      expect(request).toHaveBeenCalledTimes(4);
    } finally {
      delete (navigator as { wakeLock?: unknown }).wakeLock;
    }
  });

  it('explains how to disable Auto-Lock when wake lock is unavailable during practice', async () => {
    const team = await createDemoTeam();
    const drill = await createDrill({ name: 'Closeouts', minutes: 8, court: 'half', tags: [], equipment: [], notes: '' });
    const practice = await createPractice(team);
    await editPractice(practice.id, () => ({
      blocks: [{ id: 'b1', minutes: 8, skipped: false, stations: [{ drillId: drill.id, coach: '', group: 'all' as const }] }],
    }));

    // jsdom has no navigator.wakeLock, so both the plan and run screens warn like Game Day.
    await goTo(paths.practice(practice.id));
    render(<App />);
    expect(await screen.findByText(/may lock during practice.*Auto-Lock to Never/)).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Start practice' }));
    await screen.findByRole('heading', { name: 'Block 1 of 1', level: 1 });
    expect(screen.getByText(/may lock during practice.*Auto-Lock to Never/)).toBeInTheDocument();
  });
});
