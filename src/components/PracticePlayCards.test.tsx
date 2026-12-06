/** Practice Play Cards on the Live Practice screen: generic positions, player picking, shared state across drills. */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { db } from '../data/db';
import { createDemoTeam, createDrill, createPractice, editPractice } from '../data/repo';
import { startPractice, splitTeams } from '../domain/practice';
import { paths } from '../router';

beforeEach(async () => {
  await Promise.all([db.teams.clear(), db.players.clear(), db.games.clear(), db.drills.clear(), db.practices.clear()]);
  localStorage.clear();
  sessionStorage.clear();
});

async function goTo(hash: string) {
  await act(async () => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

async function setupLivePractice({ withTeams = true }: { withTeams?: boolean } = {}) {
  const team = await createDemoTeam();
  const roster = await db.players.where('teamId').equals(team.id).sortBy('name');
  const d1 = await createDrill({ name: 'Shell drill', minutes: 10, court: 'half', tags: ['Defense'], equipment: [], notes: '' });
  const d2 = await createDrill({ name: 'Form shooting', minutes: 10, court: 'half', tags: ['Shooting'], equipment: [], notes: '' });
  const d3 = await createDrill({ name: 'Scrimmage', minutes: 12, court: 'full', tags: ['Offense'], equipment: [], notes: '' });
  const practice = await createPractice(team);
  const teams = withTeams ? splitTeams(roster, 'balanced') : { A: [], B: [] };
  await editPractice(practice.id, (p) => {
    const planned = {
      ...p,
      teams,
      blocks: [
        {
          id: 'b1',
          minutes: 10,
          skipped: false,
          stations: [
            { drillId: d1.id, coach: 'Coach Sam', group: 'A' as const },
            { drillId: d2.id, coach: '', group: 'B' as const },
          ],
        },
        {
          id: 'b2',
          minutes: 12,
          skipped: false,
          stations: [{ drillId: d3.id, coach: '', group: 'all' as const }],
        },
      ],
    };
    return { ...planned, ...startPractice(planned, Date.now()) };
  });
  return { team, roster, practice };
}

describe('PracticePlayCards on PracticeRunScreen', () => {
  it('defaults to generic formation-adapted circles and lets the coach pick, quick-fill, and clear players across drills', async () => {
    const user = userEvent.setup();
    const { practice } = await setupLivePractice({ withTeams: true });
    await goTo(paths.practiceRun(practice.id));
    render(<App />);

    // Every drill/station card has its own Play cards button.
    const shellBtn = await screen.findByRole('button', { name: 'Play cards for Shell drill' });
    expect(screen.getByRole('button', { name: 'Play cards for Form shooting' })).toBeInTheDocument();

    await user.click(shellBtn);
    const modal = screen.getByRole('dialog', { name: 'Play cards: Offense' });
    expect(within(modal).getByText('Shell drill')).toBeInTheDocument();

    // Defaults to generic Guard / Forward / Center in 2-2-1 (2G, 2F, 1C).
    expect(within(modal).getByRole('radio', { name: '2-2-1' })).toBeChecked();
    expect(within(modal).getAllByText('Guard')).toHaveLength(2);
    expect(within(modal).getAllByText('Forward')).toHaveLength(2);
    expect(within(modal).getAllByText('Center')).toHaveLength(1);

    // Switching Offense to 1-2-2 adapts generic circles to 1G, 2F, 2C.
    await user.click(within(modal).getByRole('radio', { name: '1-2-2' }));
    await waitFor(() => {
      expect(within(modal).getAllByText('Guard')).toHaveLength(1);
      expect(within(modal).getAllByText('Forward')).toHaveLength(2);
      expect(within(modal).getAllByText('Center')).toHaveLength(2);
    });

    // Defense defaults to 2-3 (2G, 2F, 1C) and adapts on Box & 1 to 1G, 2F, 2C.
    await user.click(within(modal).getByRole('button', { name: 'Next ›' }));
    expect(within(modal).getByRole('heading', { name: 'Defense' })).toBeInTheDocument();
    expect(within(modal).getAllByText('Guard')).toHaveLength(2);
    expect(within(modal).getAllByText('Center')).toHaveLength(1);

    await user.click(within(modal).getByRole('radio', { name: 'Box & 1' }));
    await waitFor(() => {
      expect(within(modal).getAllByText('Guard')).toHaveLength(1);
      expect(within(modal).getAllByText('Center')).toHaveLength(2);
    });

    // Nudge a circle and snap back with Reset.
    const guardBtn = within(modal).getByRole('button', { name: /Guard, G/ });
    const startLeft = guardBtn.style.left;
    fireEvent.keyDown(guardBtn, { key: 'ArrowRight', shiftKey: true });
    await waitFor(() => expect(guardBtn.style.left).not.toBe(startLeft));
    await user.click(within(modal).getByRole('button', { name: '↺ Reset' }));
    await waitFor(() => expect(guardBtn.style.left).toBe(startLeft));

    // Open Players sheet, test Escape closes only the sheet, then pick Team A.
    await user.click(within(modal).getByRole('button', { name: 'Players' }));
    expect(screen.getByRole('dialog', { name: 'Players on play cards' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Players on play cards' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Play cards: Defense' })).toBeInTheDocument();

    // Open Players sheet again and quick-fill Team A (5 players), disabling the rest.
    await user.click(within(modal).getByRole('button', { name: 'Players' }));
    const picker = screen.getByRole('dialog', { name: 'Players on play cards' });
    await user.click(within(picker).getByRole('button', { name: 'Team A' }));
    await waitFor(() => {
      const checked = within(picker).getAllByRole('checkbox', { checked: true });
      expect(checked).toHaveLength(5);
      const unchecked = within(picker).getAllByRole('checkbox', { checked: false });
      expect(unchecked.every((el) => (el as HTMLInputElement).disabled)).toBe(true);
    });
    expect(within(picker).getByText(/5 of 5 chosen/)).toBeInTheDocument();
    await user.click(within(picker).getByRole('button', { name: 'Done' }));

    // Real player names now appear on the court, with no generic labels.
    expect(within(modal).getByRole('button', { name: 'Players (5/5)' })).toBeInTheDocument();
    expect(within(modal).queryByText('Guard')).not.toBeInTheDocument();

    // Stack card animates with real players and supports Left/Right sideline options without caption text.
    await user.click(within(modal).getByRole('button', { name: 'Next ›' }));
    expect(within(modal).getByRole('heading', { name: 'Inbounding Stack' })).toBeInTheDocument();
    await user.click(within(modal).getByRole('radio', { name: 'Left side' }));
    await waitFor(() => expect(within(modal).getByRole('radio', { name: 'Left side' })).toBeChecked());
    await user.click(within(modal).getByRole('button', { name: 'Step 1→4' }));
    expect(within(modal).getByRole('button', { name: 'Step 1/4 →' })).toBeInTheDocument();
    expect(within(modal).queryByText(/Away from basket/)).not.toBeInTheDocument();

    // Close Play cards, advance to the next drill block, and reopen: same players & formations persist!
    await user.click(within(modal).getAllByRole('button', { name: 'Done' }).at(-1)!);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    const scrimmageBtn = await screen.findByRole('button', { name: 'Play cards for Scrimmage' });
    await user.click(scrimmageBtn);

    const modal2 = screen.getByRole('dialog', { name: 'Play cards: Offense' });
    expect(within(modal2).getByText('Scrimmage')).toBeInTheDocument();
    expect(within(modal2).getByRole('radio', { name: '1-2-2' })).toBeChecked();
    expect(within(modal2).getByRole('button', { name: 'Players (5/5)' })).toBeInTheDocument();

    // Clear back to generic positions via "Use positions".
    await user.click(within(modal2).getByRole('button', { name: 'Players (5/5)' }));
    const picker2 = screen.getByRole('dialog', { name: 'Players on play cards' });
    await user.click(within(picker2).getByRole('button', { name: 'Use positions' }));
    await waitFor(() => expect(within(picker2).queryAllByRole('checkbox', { checked: true })).toHaveLength(0));
    await user.click(within(picker2).getByRole('button', { name: 'Done' }));

    expect(within(modal2).getByRole('button', { name: 'Players' })).toBeInTheDocument();
    expect(within(modal2).getAllByText('Center')).toHaveLength(2);
  });

  it('supports partial player selection and handles empty attendance cleanly', async () => {
    const user = userEvent.setup();
    const { practice } = await setupLivePractice({ withTeams: false });
    await goTo(paths.practiceRun(practice.id));
    render(<App />);

    await user.click(await screen.findByRole('button', { name: 'Play cards for Shell drill' }));
    const modal = screen.getByRole('dialog', { name: 'Play cards: Offense' });
    await user.click(within(modal).getByRole('button', { name: 'Players' }));
    const picker = screen.getByRole('dialog', { name: 'Players on play cards' });

    // No Team A/B buttons when scrimmage teams aren't split.
    expect(within(picker).queryByRole('button', { name: 'Team A' })).not.toBeInTheDocument();

    // Pick 2 players -> shows 2/5 and leaves 3 generic position spots.
    await user.click(within(picker).getByRole('checkbox', { name: 'Avery on play cards' }));
    await user.click(within(picker).getByRole('checkbox', { name: 'Harper on play cards' }));
    await waitFor(() => expect(within(picker).getByText(/2 of 5 chosen/)).toBeInTheDocument());
    await user.click(within(picker).getByRole('button', { name: 'Done' }));

    expect(within(modal).getByRole('button', { name: 'Players (2/5)' })).toBeInTheDocument();
    expect(within(modal).getByText('Avery')).toBeInTheDocument();
    expect(within(modal).getByText('Harper')).toBeInTheDocument();
    expect(within(modal).getAllByText('Guard')).toHaveLength(1);
    expect(within(modal).getAllByText('Forward')).toHaveLength(2);

    // Unchecking a player works cleanly too.
    await user.click(within(modal).getByRole('button', { name: 'Players (2/5)' }));
    const pickerAgain = screen.getByRole('dialog', { name: 'Players on play cards' });
    await user.click(within(pickerAgain).getByRole('checkbox', { name: 'Avery on play cards' }));
    await waitFor(() => expect(within(pickerAgain).getByText(/1 of 5 chosen/)).toBeInTheDocument());
  });
});
