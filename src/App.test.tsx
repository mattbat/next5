/**
 * Integration tests for the screens, run against an in-memory IndexedDB.
 * They walk the main workflow the way the coach would.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { db } from './data/db';
import { logError } from './errorLog';
import { markIntroSeen } from './help/intro';
import { createDemoTeam, createGame, saveGame } from './data/repo';
import { planGame, startGame } from './domain/game';
import { parseRoute } from './router';

beforeEach(async () => {
  await Promise.all([db.teams.clear(), db.players.clear(), db.games.clear()]);
  window.location.hash = '#/';
  localStorage.clear();
  sessionStorage.clear();
  // The first-run intro has its own tests (Help.test.tsx).
  markIntroSeen();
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

function fill(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

describe('router', () => {
  it('parses every route and falls back to the teams list', () => {
    expect(parseRoute('')).toEqual({ name: 'teams' });
    expect(parseRoute('#/team/abc')).toEqual({ name: 'team', teamId: 'abc' });
    expect(parseRoute('#/game/g1')).toEqual({ name: 'game-setup', gameId: 'g1' });
    expect(parseRoute('#/game/g1/plan')).toEqual({ name: 'game-plan', gameId: 'g1' });
    expect(parseRoute('#/game/g1/live')).toEqual({ name: 'game-live', gameId: 'g1' });
    expect(parseRoute('#/nope')).toEqual({ name: 'teams' });
    expect(parseRoute('#/diagnostics')).toEqual({ name: 'diagnostics' });
    expect(parseRoute('#/receive/zAbC')).toEqual({ name: 'receive', data: 'zAbC' });
  });
});

describe('diagnostics', () => {
  it('shows the last unexpected error and whether it was shown', async () => {
    logError({ message: 'Script error.', source: 'unknown', shown: false });
    await goTo('#/diagnostics');
    render(<App />);
    expect(await screen.findByText(/Script error\. \(from unknown, not shown/)).toBeInTheDocument();
  });

  it('shows the last timer sound and notification (PR7c)', async () => {
    await goTo('#/diagnostics');
    render(<App />);
    expect(await screen.findByText('Last sound')).toBeInTheDocument();
    expect(screen.getByText('Watch notifications')).toBeInTheDocument();
    // The tests are in Settings, where coaches will look.
    expect(screen.queryByRole('button', { name: 'Test beep' })).not.toBeInTheDocument();
  });
});

describe('settings', () => {
  it('picks the practice timer sound and whether it beeps when locked, and tests it (PR7c)', async () => {
    const user = userEvent.setup();
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
    await goTo('#/settings');
    render(<App />);
    const section = (await screen.findByRole('heading', { name: 'Practice timer' })).closest('section')!;
    await user.click(within(section).getByRole('radio', { name: 'Whistle' }));
    await user.click(within(section).getByRole('switch', { name: 'Beep when the phone is locked' }));
    expect(localStorage.getItem('next5.beepStyle')).toBe('whistle');
    expect(localStorage.getItem('next5.beepWhenLocked')).toBe('off');
    // No volume choice: the phone's volume sets it.
    expect(within(section).queryByRole('radiogroup', { name: 'Volume' })).not.toBeInTheDocument();
    // No notifications here (not the Home Screen app), so no watch switch, and how to get it.
    expect(within(section).queryByRole('switch', { name: /Apple Watch/ })).not.toBeInTheDocument();
    expect(section).toHaveTextContent('open next5 from its Home Screen icon');

    await user.click(within(section).getByRole('button', { name: 'Test beep' }));
    expect(play).toHaveBeenCalled();
    await user.click(within(section).getByRole('button', { name: 'Test locked' }));
    expect(within(section).getByRole('status')).toHaveTextContent(/Lock your phone now/);
  });
});

describe('teams', () => {
  it('archives a team from its Settings tab, keeps it under Show archived, and unarchives it (M1)', async () => {
    const user = userEvent.setup();
    const team = await createDemoTeam();
    await createGame(team);
    await goTo(`#/team/${team.id}`);
    render(<App />);
    await user.click(await screen.findByRole('radio', { name: 'Settings' }));
    await user.click(screen.getByRole('button', { name: 'Archive team' }));
    await goTo(window.location.hash);

    // Back on the teams list: the team is hidden, and listed under archived teams.
    expect(await screen.findByText(/All your teams are archived/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Demo Hoopers/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load demo team' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show archived teams (1)' }));
    await user.click(within(screen.getByRole('list', { name: 'Archived teams' })).getByRole('link', { name: /Demo Hoopers/ }));
    await goTo(window.location.hash);

    // Its games are kept, but new games wait until it's unarchived.
    expect(await screen.findByRole('complementary', { name: 'Archived team' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Game/ })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: '+ New game' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Unarchive' }));
    expect(await screen.findByRole('button', { name: '+ New game' })).toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Archived team' })).not.toBeInTheDocument();
    expect((await db.teams.get(team.id))?.archived).toBe(false);
  });

  it('reopens a team on the tab you left, e.g. after reading help from the Roster tab', async () => {
    const user = userEvent.setup();
    const team = await createDemoTeam();
    await goTo(`#/team/${team.id}`);
    render(<App />);
    await user.click(await screen.findByRole('radio', { name: /Roster/ }));
    await user.click(screen.getByRole('link', { name: /Positions and skill levels/ }));
    await goTo(window.location.hash);
    expect(await screen.findByRole('heading', { name: 'Teams and players' })).toBeInTheDocument();
    await goTo(`#/team/${team.id}`);
    expect(await screen.findByRole('radio', { name: /Roster/ })).toHaveAttribute('aria-checked', 'true');
  });

  it('shows the install hint and an empty state, and can dismiss the hint', async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText(/No teams yet/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.queryByText(/Add next5 to your Home Screen/)).not.toBeInTheDocument();
  });

  it('adds a team and opens it', async () => {
    const user = userEvent.setup();
    render(<App />);
    fill(await screen.findByLabelText('New team name'), '8U Thunder');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await goTo(window.location.hash);
    expect(await screen.findByRole('heading', { name: '8U Thunder' })).toBeInTheDocument();
    expect(screen.getByText(/No players yet. Add your roster on the Roster tab/)).toBeInTheDocument();
  });
});

describe('roster', () => {
  it('adds a player with positions and skill levels', async () => {
    const user = userEvent.setup();
    const team = await createDemoTeam();
    await goTo(`#/team/${team.id}`);
    render(<App />);
    await user.click(await screen.findByRole('radio', { name: /^Roster/ }));
    await user.click(await screen.findByRole('button', { name: '+ Add' }));
    const sheet = screen.getByRole('dialog', { name: 'New player' });
    fill(within(sheet).getByPlaceholderText('First name'), 'Maya');
    fill(within(sheet).getByLabelText('#'), '7');
    const guard = within(sheet).getByRole('radiogroup', { name: 'Guard skill' });
    await user.click(within(guard).getByRole('radio', { name: 'Go-To' }));
    await user.click(within(sheet).getByRole('button', { name: 'Add player' }));
    expect(await screen.findByText('Maya')).toBeInTheDocument();
    const maya = await db.players.filter((p) => p.name === 'Maya').first();
    expect(maya).toMatchObject({ number: '7', skills: { G: 3 } });
  });

  it('warns when a new player has the same name as someone on the roster (B5)', async () => {
    const user = userEvent.setup();
    const team = await createDemoTeam();
    await goTo(`#/team/${team.id}`);
    render(<App />);
    await user.click(await screen.findByRole('radio', { name: /^Roster/ }));
    await user.click(await screen.findByRole('button', { name: '+ Add' }));
    const sheet = screen.getByRole('dialog', { name: 'New player' });
    const nameInput = within(sheet).getByPlaceholderText('First name');
    fill(nameInput, 'avery ');
    expect(within(sheet).getByText(/Another player is already called avery/)).toBeInTheDocument();
    fill(nameInput, 'avery B.');
    expect(within(sheet).queryByText(/Another player is already called/)).not.toBeInTheDocument();
  });

  it('edits a player, removes a position, and marks them inactive', async () => {
    const user = userEvent.setup();
    const team = await createDemoTeam();
    await goTo(`#/team/${team.id}`);
    render(<App />);
    await user.click(await screen.findByRole('radio', { name: /^Roster/ }));
    await user.click(await screen.findByText('Avery'));
    const sheet = screen.getByRole('dialog', { name: 'Edit player' });
    await user.click(within(within(sheet).getByRole('radiogroup', { name: 'Forward skill' })).getByRole('radio', { name: '—' }));
    await user.click(within(sheet).getByRole('switch'));
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(async () => {
      const avery = await db.players.filter((p) => p.name === 'Avery').first();
      expect(avery).toMatchObject({ skills: { G: 3 }, active: false });
    });
    expect(await screen.findByRole('heading', { name: 'Players (9)' })).toBeInTheDocument();
  });

  it('removes a player after confirming', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const team = await createDemoTeam();
    await goTo(`#/team/${team.id}`);
    render(<App />);
    await user.click(await screen.findByRole('radio', { name: /^Roster/ }));
    await user.click(await screen.findByText('Kai'));
    await user.click(screen.getByRole('button', { name: 'Remove player' }));
    await waitFor(() => expect(screen.queryByText('Kai')).not.toBeInTheDocument());
  });
});

describe('team settings', () => {
  it('changes the requirement, format and rules, and explains a rule', async () => {
    const user = userEvent.setup();
    const team = await createDemoTeam();
    await goTo(`#/team/${team.id}`);
    render(<App />);
    await user.click(await screen.findByRole('radio', { name: 'Settings' }));
    await user.click(screen.getByRole('button', { name: 'More Forward required' }));
    await user.click(screen.getByRole('radio', { name: 'Halves' }));
    await user.click(screen.getByRole('switch', { name: 'Balance skill' }));
    await user.click(screen.getByRole('button', { name: "About Don't sit too long" }));
    expect(screen.getByText(/nobody sits twice in a row/)).toBeInTheDocument();
    await waitFor(async () => {
      const saved = await db.teams.get(team.id);
      expect(saved?.requirement).toEqual({ G: 2, C: 1, F: 1 });
      expect(saved?.defaultFormat).toEqual({ periodType: 'halves', segmentsPerPeriod: 4 });
      expect(saved?.defaultRules.balanceSkill).toBe(true);
    });
  });

  it('renames and deletes a team', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const team = await createDemoTeam();
    await goTo(`#/team/${team.id}`);
    render(<App />);
    await user.click(await screen.findByRole('radio', { name: 'Settings' }));
    const name = screen.getByDisplayValue('Demo Hoopers');
    fill(name, 'Rockets');
    fireEvent.blur(name);
    await waitFor(async () => expect((await db.teams.get(team.id))?.name).toBe('Rockets'));
    await user.click(screen.getByRole('button', { name: 'Delete team' }));
    await waitFor(async () => expect(await db.teams.count()).toBe(0));
  });
});

describe('game workflow', () => {
  it('sets up a game, generates a plan, and runs it to the end', async () => {
    const user = userEvent.setup();
    const team = await createDemoTeam();
    await goTo(`#/team/${team.id}`);
    render(<App />);

    await user.click(await screen.findByRole('radio', { name: 'Games' }));
    expect(screen.getByText(/No games yet/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '+ New game' }));
    await goTo(window.location.hash);

    fill(await screen.findByLabelText('Opponent'), 'Rockets');
    await user.click(screen.getByLabelText('Kai attending'));
    await user.click(screen.getByRole('button', { name: 'More segments per period' }));
    expect(await screen.findByText('12 lineups in this game.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Fewer segments per period' }));
    await user.click(screen.getByRole('button', { name: 'Generate plan' }));
    await goTo(window.location.hash);

    expect(await screen.findByRole('heading', { name: 'vs Rockets' })).toBeInTheDocument();
    // The plan opens one segment at a time; the grid shows it all.
    expect(screen.getByRole('heading', { name: 'Q1 · 1 of 2' })).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'On court' })).getAllByRole('listitem')).toHaveLength(5);
    await user.click(screen.getByRole('radio', { name: 'Grid' }));
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.queryByText('Kai')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '↻ Shuffle' }));
    await user.click(screen.getByRole('button', { name: 'Start game' }));
    await goTo(window.location.hash);

    expect(await screen.findByRole('heading', { name: 'Q1 · 1 of 2' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '↶ Undo' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('heading', { name: 'Q1 · 2 of 2' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '↶ Undo' }));
    expect(await screen.findByRole('heading', { name: 'Q1 · 1 of 2' })).toBeInTheDocument();

    for (let i = 0; i < 7; i++) await user.click(await screen.findByRole('button', { name: 'Next' }));
    expect(await screen.findByText(/This is the final lineup/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'End game' }));
    expect(await screen.findByRole('heading', { name: 'Final' })).toBeInTheDocument();
    expect(screen.getByText(/^Segments played out of 8./)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '↶ Undo end of game' }));
    expect(await screen.findByRole('button', { name: 'End game' })).toBeInTheDocument();
  });

  it('explains why a plan cannot be generated', async () => {
    const user = userEvent.setup();
    const team = await createDemoTeam();
    const game = await createGame(team);
    await saveGame({ ...game, attending: game.attending.slice(0, 3) });
    await goTo(`#/game/${game.id}`);
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Generate plan' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Only 3 players are available');
  });

  it('shows plan warnings collapsed by default and expands to plain language on tap', async () => {
    const user = userEvent.setup();
    const team = await createDemoTeam();
    const game = await createGame(team);
    await saveGame({ ...game, plan: [], warnings: [{ kind: 'skill-stack', segment: 0 }] });
    const saved = (await db.games.get(game.id))!;
    const outcome = planGame(saved, team, await db.players.toArray());
    if (!outcome.ok) throw new Error('plan failed');
    await saveGame({ ...saved, plan: outcome.plan, warnings: [{ kind: 'skill-stack', segment: 0 }] });
    await goTo(`#/game/${game.id}/plan`);
    render(<App />);
    const toggle = await screen.findByRole('button', { name: /1 unbalanced lineup/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(/Q1 · 1 of 2 has/)).not.toBeInTheDocument();
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/Q1 · 1 of 2 has/)).toBeInTheDocument();
  });

  it('lists games by status and opens a live game from the team', async () => {
    const team = await createDemoTeam();
    const game = await createGame(team);
    const outcome = planGame(game, team, await db.players.toArray());
    if (!outcome.ok) throw new Error('plan failed');
    await saveGame(startGame({ ...game, opponent: 'Hawks', plan: outcome.plan }));
    await goTo(`#/team/${team.id}`);
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('radio', { name: 'Games' }));
    const link = await screen.findByRole('link', { name: /vs Hawks/ });
    expect(link).toHaveAttribute('href', `#/game/${game.id}/live`);
    expect(within(link).getByText('In progress')).toBeInTheDocument();

    // Setup is read-only once the game has started.
    await goTo(`#/game/${game.id}`);
    expect(await screen.findByRole('link', { name: 'Back to game' })).toBeInTheDocument();
    await goTo(`#/game/${game.id}/plan`);
    expect(await screen.findByRole('link', { name: 'Back to game' })).toBeInTheDocument();
  });

  it('shows a helpful message for a game that has not started or does not exist', async () => {
    const team = await createDemoTeam();
    const game = await createGame(team);
    await goTo(`#/game/${game.id}/live`);
    render(<App />);
    expect(await screen.findByText(/This game hasn't started/)).toBeInTheDocument();
    await goTo(`#/game/${game.id}/plan`);
    expect(await screen.findByText(/No plan yet/)).toBeInTheDocument();
    for (const hash of ['#/game/missing', '#/game/missing/plan', '#/game/missing/live', '#/team/missing']) {
      await goTo(hash);
      expect(await screen.findByText(/no longer exists/)).toBeInTheDocument();
    }
  });

  it('edits the opponent and deletes a game that has started', async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const team = await createDemoTeam();
    const roster = await db.players.toArray();
    const created = await createGame(team);
    const outcome = planGame(created, team, roster);
    if (!outcome.ok) throw new Error('plan failed');
    await saveGame(startGame({ ...created, plan: outcome.plan, warnings: outcome.warnings }));
    await goTo(`#/game/${created.id}/live`);
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('link', { name: 'Game setup' }));
    expect(await screen.findByRole('heading', { name: 'Game setup' })).toBeInTheDocument();
    // Attendance, format and rules can't change once the game has started, so they're not shown.
    expect(screen.queryByRole('heading', { name: /^Attending/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Rules for this game' })).not.toBeInTheDocument();
    const opponent = screen.getByLabelText('Opponent');
    fill(opponent, 'Comets');
    fireEvent.blur(opponent);
    await waitFor(async () => expect((await db.games.get(created.id))!.opponent).toBe('Comets'));
    await user.click(screen.getByRole('button', { name: 'Delete game' }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('everything played'));
    await waitFor(async () => expect(await db.games.count()).toBe(0));
  });

  it('deletes a game that has not started', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const team = await createDemoTeam();
    const game = await createGame(team);
    await goTo(`#/game/${game.id}`);
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Delete game' }));
    await waitFor(async () => expect(await db.games.count()).toBe(0));
  });
});
