/** Full names stay on the Roster screen; every other screen shortens "First Last" to "First L.". */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { db } from '../data/db';
import {
  addPlayer,
  createDrill,
  createGame,
  createPractice,
  createTeam,
  editPractice,
  saveGame,
} from '../data/repo';
import { nextSegment, planGame, startGame } from '../domain/game';
import { splitTeams, startPractice } from '../domain/practice';
import { paths } from '../router';

const FULL_NAMES = [
  { name: 'Avery Brooks', number: '3', skills: { G: 3 as const, F: 1 as const } },
  { name: 'Blake Carter', number: '5', skills: { G: 2 as const } },
  { name: 'Casey Diaz', number: '10', skills: { F: 2 as const, C: 3 as const } },
  { name: 'Devon Ellis', number: '12', skills: { F: 3 as const, C: 1 as const } },
  { name: 'Emery Foster', number: '14', skills: { G: 1 as const, F: 2 as const } },
  { name: 'Finley Grant', number: '20', skills: { G: 2 as const, F: 2 as const } },
];

const SHORT_NAMES = ['Avery B.', 'Blake C.', 'Casey D.', 'Devon E.', 'Emery F.', 'Finley G.'];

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

async function setupTeamWithFullNames() {
  const team = await createTeam('8U Comets');
  const roster = [];
  for (const p of FULL_NAMES) {
    roster.push(await addPlayer(team.id, p));
  }
  return { team, roster };
}

describe('shortened player names outside Roster', () => {
  it('shows full names on Roster and PlayerSheet, but shortened names on Game Setup, Plan, Game Day, Play Cards, Final, and Season Stats', async () => {
    const user = userEvent.setup();
    const { team, roster } = await setupTeamWithFullNames();

    // 1. Roster tab shows full names, and PlayerSheet edits the full name.
    await goTo(paths.team(team.id));
    render(<App />);
    await user.click(await screen.findByRole('radio', { name: 'Roster' }));
    for (const p of FULL_NAMES) {
      expect(screen.getByText(p.name)).toBeInTheDocument();
    }
    await user.click(screen.getByRole('button', { name: /Avery Brooks/ }));
    const editSheet = screen.getByRole('dialog', { name: 'Edit player' });
    expect(within(editSheet).getByDisplayValue('Avery Brooks')).toBeInTheDocument();
    await user.click(within(editSheet).getByRole('button', { name: 'Save' }));

    // 2. Game Setup shows shortened names.
    const game = await createGame(team);
    await goTo(paths.gameSetup(game.id));
    expect(await screen.findByRole('heading', { name: 'Game setup' })).toBeInTheDocument();
    for (const short of SHORT_NAMES) {
      expect(screen.getByText(short)).toBeInTheDocument();
      expect(screen.getByRole('checkbox', { name: `${short} attending` })).toBeInTheDocument();
    }
    for (const p of FULL_NAMES) {
      expect(screen.queryByText(p.name)).not.toBeInTheDocument();
    }

    // 3. Plan screen (Segments, PlanPlayerSheet, Play Cards, Grid) shows shortened names.
    const outcome = planGame(game, team, roster);
    if (!outcome.ok) throw new Error('plan failed');
    const planned = { ...game, plan: outcome.plan, warnings: outcome.warnings };
    await saveGame(planned);
    await goTo(paths.gamePlan(game.id));
    expect(await screen.findByRole('list', { name: 'On court' })).toBeInTheDocument();
    for (const short of SHORT_NAMES) {
      expect(screen.getByText(short)).toBeInTheDocument();
    }
    for (const p of FULL_NAMES) {
      expect(screen.queryByText(p.name)).not.toBeInTheDocument();
    }

    // PlanPlayerSheet title uses shortened name.
    const firstOnCourt = within(screen.getByRole('list', { name: 'On court' })).getAllByRole('button')[0]!;
    const firstShort = firstOnCourt.querySelector('.court-name')!.textContent!;
    await user.click(firstOnCourt);
    const planSheet = screen.getByRole('dialog', { name: firstShort });
    expect(planSheet).toBeInTheDocument();
    await user.click(within(planSheet).getByRole('button', { name: 'Done' }));

    // Play Cards tokens use shortened names.
    await user.click(screen.getByRole('button', { name: 'Play cards' }));
    const modal = screen.getByRole('dialog', { name: 'Play cards: Offense' });
    const tokenNames = [...modal.querySelectorAll('.token-name')].map((el) => el.textContent);
    expect(tokenNames).toHaveLength(5);
    for (const tn of tokenNames) expect(SHORT_NAMES).toContain(tn);
    await user.click(within(modal).getByRole('button', { name: 'Done' }));

    // Grid view uses shortened names.
    await user.click(screen.getByRole('radio', { name: 'Grid' }));
    const grid = screen.getByRole('table');
    for (const short of SHORT_NAMES) {
      expect(within(grid).getByText(short)).toBeInTheDocument();
    }

    // 4. Game Day screen (On court, Next subs, PlayerActionsSheet, Edit menu) uses shortened names.
    let live = startGame(planned);
    await saveGame(live);
    await goTo(paths.gameLive(game.id));
    expect(await screen.findByRole('region', { name: 'On court now' })).toBeInTheDocument();
    for (const p of FULL_NAMES) {
      expect(screen.queryByText(p.name)).not.toBeInTheDocument();
    }
    const courtNames = [...screen.getByRole('region', { name: 'On court now' }).querySelectorAll('.court-name')].map(
      (el) => el.textContent,
    );
    expect(courtNames).toHaveLength(5);
    for (const cn of courtNames) expect(SHORT_NAMES).toContain(cn);

    // Edit menu lists players with shortened names.
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const menu = screen.getByRole('dialog', { name: 'Game changes' });
    for (const short of SHORT_NAMES) {
      expect(within(menu).getByText(short)).toBeInTheDocument();
    }
    await user.click(within(menu).getByRole('button', { name: 'Done' }));

    // 5. Final screen stats table uses shortened names.
    while (live.status === 'live') live = nextSegment(live);
    await saveGame(live);
    await goTo(paths.gameLive(game.id));
    expect(await screen.findByRole('heading', { name: 'Final' })).toBeInTheDocument();
    for (const short of SHORT_NAMES) {
      expect(screen.getByRole('rowheader', { name: short })).toBeInTheDocument();
    }
    for (const p of FULL_NAMES) {
      expect(screen.queryByText(p.name)).not.toBeInTheDocument();
    }

    // 6. Season Stats tab uses shortened names.
    await goTo(paths.team(team.id));
    await user.click(await screen.findByRole('radio', { name: 'Stats' }));
    for (const short of SHORT_NAMES) {
      expect(screen.getByRole('rowheader', { name: short })).toBeInTheDocument();
    }
    for (const p of FULL_NAMES) {
      expect(screen.queryByText(p.name)).not.toBeInTheDocument();
    }
  });

  it('shortens player names on Practice plan, Practice run, and Practice Play Cards', async () => {
    const user = userEvent.setup();
    const { team, roster } = await setupTeamWithFullNames();
    const drill = await createDrill({ name: 'Shell drill', minutes: 10, court: 'half', tags: ['Defense'], equipment: [], notes: '' });
    const practice = await createPractice(team);
    const teams = splitTeams(roster, 'balanced');
    await editPractice(practice.id, (p) => ({
      ...p,
      teams,
      blocks: [{ id: 'b1', minutes: 10, skipped: false, stations: [{ drillId: drill.id, coach: '', group: 'A' as const }] }],
    }));

    // Practice planning screen: Attendance & Scrimmage teams show shortened names.
    await goTo(paths.practice(practice.id));
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Practice' })).toBeInTheDocument();
    for (const short of SHORT_NAMES) {
      expect(screen.getByText(short)).toBeInTheDocument();
    }
    for (const p of FULL_NAMES) {
      expect(screen.queryByText(p.name)).not.toBeInTheDocument();
    }

    // Open Attendance section and verify shortened names.
    await user.click(screen.getByRole('button', { name: 'Change' }));
    for (const short of SHORT_NAMES) {
      expect(screen.getByRole('checkbox', { name: `${short} attending` })).toBeInTheDocument();
    }

    // Practice run screen: station player names and Play Cards picker use shortened names.
    await editPractice(practice.id, (p) => startPractice(p, Date.now()));
    await goTo(paths.practiceRun(practice.id));
    expect(await screen.findByRole('button', { name: 'Play cards for Shell drill' })).toBeInTheDocument();
    for (const p of FULL_NAMES) {
      expect(screen.queryByText(p.name)).not.toBeInTheDocument();
    }

    await user.click(screen.getByRole('button', { name: 'Play cards for Shell drill' }));
    const modal = screen.getByRole('dialog', { name: 'Play cards: Offense' });
    await user.click(within(modal).getByRole('button', { name: 'Players' }));
    const picker = screen.getByRole('dialog', { name: 'Players on play cards' });
    for (const short of SHORT_NAMES) {
      expect(within(picker).getByRole('checkbox', { name: `${short} on play cards` })).toBeInTheDocument();
    }
    for (const p of FULL_NAMES) {
      expect(within(picker).queryByText(p.name)).not.toBeInTheDocument();
    }
  });
});
