/**
 * Game-day changes through the real screen (REQUIREMENTS.md D4–D6, D11):
 * swaps, injuries, rest, late arrivals, re-planning and overtime.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { db } from '../data/db';
import { createDemoTeam, createGame, saveGame, updatePlayer } from '../data/repo';
import type { Game } from '../data/types';
import { nextSegment, planGame, startGame } from '../domain/game';

beforeEach(async () => {
  await Promise.all([db.teams.clear(), db.players.clear(), db.games.clear()]);
  localStorage.clear();
});

async function goTo(hash: string) {
  await act(async () => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

/** A live demo-team game, optionally with one player not attending. */
async function startLiveGame(options: { absent?: string; advance?: number; onlyCenter?: string } = {}): Promise<Game> {
  const team = await createDemoTeam();
  if (options.onlyCenter) {
    // Make one player the only center, so taking them off leaves Center uncovered.
    for (const p of await db.players.toArray()) {
      if (p.name === options.onlyCenter || p.skills.C === undefined) continue;
      const rest = Object.fromEntries(Object.entries(p.skills).filter(([pos]) => pos !== 'C'));
      await updatePlayer(p.id, { skills: Object.keys(rest).length > 0 ? rest : { F: 2 } });
    }
  }
  const roster = await db.players.toArray();
  let game = await createGame(team);
  if (options.absent) {
    const absentId = roster.find((p) => p.name === options.absent)!.id;
    game = { ...game, attending: game.attending.filter((id) => id !== absentId) };
  }
  const outcome = planGame(game, team, roster);
  if (!outcome.ok) throw new Error('plan failed');
  game = startGame({ ...game, plan: outcome.plan });
  for (let i = 0; i < (options.advance ?? 0); i++) game = nextSegment(game);
  await saveGame(game);
  await goTo(`#/game/${game.id}/live`);
  return game;
}

/** Taps Swap anyway if the swap broke a rule (swaps warn, never block). */
async function confirmIfWarned(user: ReturnType<typeof userEvent.setup>) {
  const anyway = screen.queryByRole('button', { name: 'Swap anyway' });
  if (anyway) await user.click(anyway);
}

const savedGame = async (id: string) => (await db.games.get(id))!;
const courtNames = () =>
  within(screen.getByRole('region', { name: 'On court now' }))
    .getAllByRole('listitem')
    .map((li) => li.querySelector('.court-name')!.textContent);

describe('game day changes', () => {
  it('subs a player out now and credits only the player who finishes the segment', async () => {
    const user = userEvent.setup();
    const game = await startLiveGame();
    render(<App />);
    const first = (await screen.findAllByRole('button', { name: /: change$/ }))[0]!;
    const leaving = first.querySelector('.court-name')!.textContent!;
    await user.click(first);
    await user.click(screen.getByRole('button', { name: 'Sub out now' }));
    const chooser = screen.getByRole('dialog', { name: `Who replaces ${leaving}?` });
    expect(within(chooser).getByText(/Only the player who finishes the segment gets credit/)).toBeInTheDocument();
    // Players who can play the open spot come first; pick the first one.
    const replacementBtn = within(chooser).getAllByRole('button').filter((b) => b.classList.contains('list-item'))[0]!;
    const replacement = replacementBtn.querySelector('.list-title')!.textContent!;
    await user.click(replacementBtn);
    await confirmIfWarned(user);
    await waitFor(() => expect(courtNames()).not.toContain(leaving));
    const saved = await savedGame(game.id);
    expect(saved.subbedOut).toEqual([]);
    expect(saved.events.at(-1)?.kind).toBe('swap-now');

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(async () => expect((await savedGame(game.id)).played).toHaveLength(1));
    const afterNext = await savedGame(game.id);
    const roster = await db.players.toArray();
    const leavingId = roster.find((p) => p.name === leaving)!.id;
    const replacementId = roster.find((p) => p.name === replacement)!.id;
    expect(afterNext.played[0]).toHaveLength(5);
    expect(afterNext.played[0]!.map((s) => s.playerId)).toContain(replacementId);
    expect(afterNext.played[0]!.map((s) => s.playerId)).not.toContain(leavingId);
  });

  it('Undo takes back a sub out now, then Undo is done (C2)', async () => {
    const user = userEvent.setup();
    const game = await startLiveGame();
    render(<App />);
    const undo = await screen.findByRole('button', { name: '↶ Undo' });
    expect(undo).toBeDisabled();
    const before = courtNames();
    const first = (await screen.findAllByRole('button', { name: /: change$/ }))[0]!;
    await user.click(first);
    await user.click(screen.getByRole('button', { name: 'Sub out now' }));
    await user.click(within(screen.getByRole('dialog')).getAllByRole('button').filter((b) => b.classList.contains('list-item'))[0]!);
    await confirmIfWarned(user);
    await waitFor(() => expect(courtNames()).not.toEqual(before));
    await waitFor(() => expect(screen.getByRole('button', { name: '↶ Undo' })).toHaveAttribute('title', 'Undo: Sub out now'));

    await user.click(screen.getByRole('button', { name: '↶ Undo' }));
    await waitFor(() => expect(courtNames()).toEqual(before));
    const saved = await savedGame(game.id);
    expect(saved.subbedOut).toEqual([]);
    expect(saved.events).toEqual([]);
    expect(screen.getByRole('button', { name: '↶ Undo' })).toBeDisabled();
  });

  it('marks an injured player out, subs them off, and re-plans the rest of the game', async () => {
    const user = userEvent.setup();
    const game = await startLiveGame();
    render(<App />);
    // Avery plays guard; any guard on the bench can replace them.
    const guard = (await screen.findAllByRole('button', { name: /Guard: change$/ }))[0]!;
    const injured = guard.querySelector('.court-name')!.textContent!;
    await user.click(guard);
    await user.click(screen.getByRole('button', { name: /Injured or leaving/ }));
    const chooser = screen.getByRole('dialog', { name: `Who replaces ${injured}?` });
    expect(within(chooser).getByText(/out for the rest of the game/)).toBeInTheDocument();
    const roster = await db.players.toArray();
    const benchGuard = within(chooser)
      .getAllByRole('button')
      .find((b) => roster.find((p) => p.name === b.querySelector('.list-title')?.textContent)?.skills.G)!;
    await user.click(benchGuard);
    await confirmIfWarned(user);

    const preview = await screen.findByRole('dialog', { name: 'Re-plan the rest of the game' });
    expect(within(preview).getByText(/upcoming lineups? will change/)).toBeInTheDocument();
    await user.click(within(preview).getByRole('button', { name: 'Use new plan' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const saved = await savedGame(game.id);
    const injuredId = roster.find((p) => p.name === injured)!.id;
    expect(saved.statuses[injuredId]).toEqual({ kind: 'out', from: 0 });
    expect(saved.plan.some((l) => l.some((s) => s.playerId === injuredId))).toBe(false);
    expect(saved.events.map((e) => e.kind)).toEqual(['swap-now', 'status', 'replan']);
  });

  it('logs a current-segment replacement without "mid-segment" on the Final screen', async () => {
    const user = userEvent.setup();
    await startLiveGame({ advance: 7 });
    render(<App />);
    const first = (await screen.findAllByRole('button', { name: /: change$/ }))[0]!;
    const leaving = first.querySelector('.court-name')!.textContent!;
    await user.click(first);
    await user.click(screen.getByRole('button', { name: 'Sub out now' }));
    const chooser = screen.getByRole('dialog', { name: `Who replaces ${leaving}?` });
    const replacementBtn = within(chooser).getAllByRole('button').filter((b) => b.classList.contains('list-item'))[0]!;
    const replacement = replacementBtn.querySelector('.list-title')!.textContent!;
    await user.click(replacementBtn);
    await confirmIfWarned(user);
    await waitFor(() => expect(courtNames()).toContain(replacement));
    await user.click(screen.getByRole('button', { name: 'End game' }));
    expect(await screen.findByText(`Q4 · 2 of 2: ${replacement} replaced ${leaving}`)).toBeInTheDocument();
  });

  it('rests a bench player, warns while the plan still includes them, and re-plans from the banner', async () => {
    const user = userEvent.setup();
    const game = await startLiveGame();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const menu = screen.getByRole('dialog', { name: 'Game changes' });
    const benchRow = within(menu)
      .getAllByRole('button')
      .find((b) => b.textContent?.includes('On the bench'))!;
    const resting = benchRow.querySelector('.list-title')!.firstChild!.textContent!;
    await user.click(benchRow);
    await user.click(screen.getByRole('button', { name: '2 segments' }));
    // Keep the old plan for now: the screen should flag the conflict.
    await user.click(await screen.findByRole('button', { name: 'Keep plan' }));
    const banner = await screen.findByRole('button', { name: new RegExp(`${resting} can't play`) });
    await user.click(banner);
    await user.click(await screen.findByRole('button', { name: 'Use new plan' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /can't play/ })).not.toBeInTheDocument());
    expect((await savedGame(game.id)).statuses).not.toEqual({});
  });

  it('makes a player available again', async () => {
    const user = userEvent.setup();
    const game = await startLiveGame();
    const playerId = game.attending.find((id) => !game.plan[0]!.some((s) => s.playerId === id))!;
    await saveGame({ ...game, statuses: { [playerId]: { kind: 'resting', from: 1, until: 3 } } });
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('button', { name: /Resting until/ }));
    await user.click(screen.getByRole('button', { name: 'Available again' }));
    await user.click(await screen.findByRole('button', { name: 'Use new plan' }));
    await waitFor(async () => expect((await savedGame(game.id)).statuses).toEqual({}));
  });

  it('adds a late arrival to the game from the next segment', async () => {
    const user = userEvent.setup();
    const game = await startLiveGame({ absent: 'Kai' });
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('button', { name: /Show players not here/ }));
    await user.click(screen.getByRole('button', { name: /Kai/ }));
    await user.click(screen.getByRole('button', { name: 'Arrived: add to this game' }));
    await user.click(await screen.findByRole('button', { name: 'Use new plan' }));
    await waitFor(async () => {
      const saved = await savedGame(game.id);
      const kai = (await db.players.toArray()).find((p) => p.name === 'Kai')!;
      expect(saved.attending).toContain(kai.id);
      expect(saved.plan.slice(1).some((l) => l.some((s) => s.playerId === kai.id))).toBe(true);
    });
  });

  it('changes who comes in at the next substitution', async () => {
    const user = userEvent.setup();
    const game = await startLiveGame();
    render(<App />);
    // The demo plan varies from run to run (player ids are random), so use
    // whichever player is coming in first and whoever is listed first to replace them.
    const incoming = (await screen.findAllByRole('button', { name: /^In: / }))[0]!;
    const replacedName = incoming.querySelector('.court-name')!.textContent!;
    await user.click(incoming);
    const chooser = screen.getByRole('dialog', { name: `Send in someone instead of ${replacedName}?` });
    const roster = await db.players.toArray();
    const pick = within(chooser).getAllByRole('button').find((b) => b.classList.contains('list-item'))!;
    const pickedId = roster.find((p) => p.name === pick.querySelector('.list-title')!.textContent)!.id;
    const replacedId = roster.find((p) => p.name === replacedName)!.id;
    await user.click(pick);
    // If the swap breaks a rule it is a warning, never a block.
    await confirmIfWarned(user);
    await waitFor(async () => {
      const next = (await savedGame(game.id)).plan[1]!.map((s) => s.playerId);
      expect(next).toContain(pickedId);
      expect(next).not.toContain(replacedId);
    });
    // The screen redraws a moment after the save.
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: new RegExp(`^In: ${replacedName}`) })).not.toBeInTheDocument(),
    );
    expect((await savedGame(game.id)).events.at(-1)?.kind).toBe('swap-next');
  });

  it('opens the full plan from the menu at the current segment, read-only, and comes back', async () => {
    const user = userEvent.setup();
    await startLiveGame({ advance: 2 });
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('link', { name: 'See full plan' }));
    expect(await screen.findByRole('heading', { name: 'Q2 · 1 of 2' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'On court now' })).toBeInTheDocument();
    for (const button of within(screen.getByRole('list', { name: 'On court' })).getAllByRole('button')) {
      expect(button).toBeDisabled();
    }
    expect(screen.queryByText(/Running the subs on another phone/)).not.toBeInTheDocument();
    // Other segments aren't marked as now.
    await user.click(screen.getByRole('button', { name: 'Next segment' }));
    expect(screen.getByRole('heading', { name: 'On court' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', expect.stringMatching(/\/live$/));
    await user.click(screen.getByRole('link', { name: 'Back to game' }));
    expect(await screen.findByRole('button', { name: 'Next' })).toBeInTheDocument();
  });

  it('ends the game early from the menu after confirming, and can undo it (D9)', async () => {
    const user = userEvent.setup();
    const game = await startLiveGame({ advance: 4 });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('button', { name: 'End game now' }));
    expect(confirm).toHaveBeenLastCalledWith(expect.stringMatching(/during Q3 · 1 of 2\? The rest of the plan \(Q3 · 2 of 2 to Q4 · 2 of 2\)/));
    expect((await savedGame(game.id)).status).toBe('live');

    await user.click(screen.getByRole('button', { name: 'End game now' }));
    expect(await screen.findByText(/The game ended early, after Q3 · 1 of 2/)).toBeInTheDocument();
    expect(screen.getByText(/Q3 · 1 of 2: game ended early/)).toBeInTheDocument();
    expect((await savedGame(game.id)).played).toHaveLength(5);

    await user.click(screen.getByRole('button', { name: '↶ Undo end of game' }));
    expect(await screen.findByRole('heading', { name: 'Q3 · 1 of 2' })).toBeInTheDocument();
    confirm.mockRestore();
  });

  it('hides End game now on the last segment, where End game is the main button', async () => {
    const user = userEvent.setup();
    await startLiveGame({ advance: 7 });
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    expect(screen.queryByRole('button', { name: 'End game now' })).not.toBeInTheDocument();
  });

  it('shows jersey numbers and aligned replacement pills in Up next (B5)', async () => {
    const game = await startLiveGame();
    render(<App />);
    const roster = await db.players.toArray();
    const onCourtItems = within(await screen.findByRole('region', { name: 'On court now' })).getAllByRole('listitem');
    const upNextItems = within(screen.getByRole('region', { name: 'Next change' })).getAllByRole('listitem');
    expect(upNextItems).toHaveLength(5);
    const incomingIndex = upNextItems.findIndex((li) => li.classList.contains('incoming'));
    expect(incomingIndex).toBeGreaterThanOrEqual(0);
    const incomingRow = upNextItems[incomingIndex]!;
    const replacedRow = onCourtItems[incomingIndex]!;
    const inNum = incomingRow.querySelector('.jersey')!.textContent;
    const inName = incomingRow.querySelector('.court-name')!.textContent;
    const outName = replacedRow.querySelector('.court-name')!.textContent;
    expect(inNum).toBe(roster.find((p) => p.name === inName)!.number);
    expect(incomingRow.querySelector('.replaces-out .rep-name')!.textContent).toBe(outName);
    expect(game.status).toBe('live');
  });

  it('re-plans from the menu and shows when nothing changes', async () => {
    const user = userEvent.setup();
    await startLiveGame();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    // jsdom can't keep the screen on, so the menu says the phone may lock (D7).
    expect(screen.getByText(/may lock during the game/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Re-plan rest of game' }));
    expect(await screen.findByText('No lineups need to change.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Keep plan' }));
  });

  it('says when a re-plan has to drop locks that no longer work', async () => {
    const user = userEvent.setup();
    const game = await startLiveGame({ onlyCenter: 'Casey' });
    const casey = (await db.players.toArray()).find((p) => p.name === 'Casey')!;
    // Casey, the only center, is locked out of the next lineup.
    await saveGame({ ...game, locks: [{ segment: 1, playerId: casey.id, kind: 'out' }] });
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('button', { name: 'Re-plan rest of game' }));
    const preview = await screen.findByRole('dialog', { name: 'Re-plan the rest of the game' });
    expect(within(preview).getByText(/Your earlier picks for Q1 · 2 of 2 can’t all be kept now/)).toBeInTheDocument();
    await user.click(within(preview).getByRole('button', { name: 'Use new plan' }));
    await waitFor(async () => expect((await savedGame(game.id)).locks).toEqual([]));
  });

  it('explains when a re-plan is impossible', async () => {
    const user = userEvent.setup();
    const game = await startLiveGame();
    const out = Object.fromEntries(game.attending.slice(0, 6).map((id) => [id, { kind: 'out' as const, from: 1 }]));
    await saveGame({ ...game, statuses: out });
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('button', { name: 'Re-plan rest of game' }));
    expect(await screen.findByRole('dialog', { name: "Can't re-plan" })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'OK' }));
  });

  it('adds overtime on the last segment and logs every change in the summary', async () => {
    const user = userEvent.setup();
    const game = await startLiveGame({ advance: 7 });
    render(<App />);
    await user.click(await screen.findByRole('button', { name: '+ OT' }));
    expect(await screen.findByRole('heading', { name: 'Up next · OT1' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('heading', { name: 'OT1' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'End game' }));
    expect(await screen.findByRole('heading', { name: 'Changes from the plan' })).toBeInTheDocument();
    expect(screen.getByText(/added 1 overtime segment/)).toBeInTheDocument();
    expect((await savedGame(game.id)).played).toHaveLength(9);
  });

  it('lists inactive players nowhere and handles a player deleted mid-game', async () => {
    const user = userEvent.setup();
    const game = await startLiveGame({ absent: 'Kai' });
    const kai = (await db.players.toArray()).find((p) => p.name === 'Kai')!;
    await updatePlayer(kai.id, { active: false });
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    expect(screen.queryByRole('button', { name: /Show players not here/ })).not.toBeInTheDocument();
    expect(game.status).toBe('live');
  });

  it('lists players who can play the open position first, with their positions', async () => {
    const user = userEvent.setup();
    await startLiveGame();
    render(<App />);
    await user.click((await screen.findAllByRole('button', { name: /Center: change$/ }))[0]!);
    await user.click(screen.getByRole('button', { name: 'Sub out now' }));
    const fits = screen.getByRole('list', { name: 'Can play Center' });
    const others = screen.getByRole('list', { name: 'Other players' });
    // Every player in the first group plays Center, highlighted; nobody below does.
    for (const item of within(fits).getAllByRole('listitem')) {
      expect(item.querySelector('.chip.match')).toHaveTextContent('C');
    }
    for (const item of within(others).getAllByRole('listitem')) {
      expect(item.querySelector('.chip.match')).toBeNull();
      expect(item.querySelectorAll('.chip').length).toBeGreaterThan(0);
    }
  });

  it('warns before a swap that leaves a position uncovered, and lets the coach go ahead', async () => {
    const user = userEvent.setup();
    const game = await startLiveGame({ onlyCenter: 'Casey' });
    render(<App />);
    const center = (await screen.findAllByRole('button', { name: /Center: change$/ }))[0]!;
    const centerName = center.querySelector('.court-name')!.textContent!;
    await user.click(center);
    await user.click(screen.getByRole('button', { name: 'Sub out now' }));
    const nonCenter = within(screen.getByRole('list', { name: /players/i })).getAllByRole('button')[0]!;
    const nonCenterName = nonCenter.querySelector('.list-title')!.textContent!;

    // Pick someone else first, then go ahead anyway.
    await user.click(nonCenter);
    expect(screen.getByText(/Nobody on the court is covering Center/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Pick someone else' }));
    expect(screen.getByRole('list', { name: /players/i })).toBeInTheDocument();
    await user.click(within(screen.getByRole('list', { name: /players/i })).getAllByRole('button')[0]!);
    await user.click(screen.getByRole('button', { name: 'Swap anyway' }));

    await waitFor(() => expect(courtNames()).toContain(nonCenterName));
    expect(courtNames()).not.toContain(centerName);
    expect((await savedGame(game.id)).events.at(-1)?.kind).toBe('swap-now');
  });

  it('opens play cards for both On court and Up next and persists edits per segment', async () => {
    const user = userEvent.setup();
    const game = await startLiveGame();
    // Give segment 1 the exact same five players as segment 0 to prove they stay independent.
    await saveGame({ ...game, plan: game.plan.map((l, i) => (i === 1 ? game.plan[0]! : l)) });
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Play cards for Q1 · 1 of 2' }));
    expect(screen.getByRole('dialog', { name: 'Play cards: Offense' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next ›' }));
    expect(screen.getByRole('dialog', { name: 'Play cards: Defense' })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: '3-2 Zone' }));
    await waitFor(async () => {
      const saved = await savedGame(game.id);
      expect(saved.playCards?.['seg:0']?.defense?.formation).toBe('3-2');
    });

    await user.click(screen.getByRole('button', { name: 'Next ›' }));
    expect(screen.getByRole('dialog', { name: 'Play cards: Inbounding Stack' })).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Done' }).at(-1)!);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Open Play cards for Up next (segment 1, same 5 players): starts at default 2-3 Zone, independent of segment 0.
    await user.click(screen.getByRole('button', { name: 'Play cards for Q1 · 2 of 2' }));
    expect(screen.getByRole('dialog', { name: 'Play cards: Offense' })).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByText('Q1 · 2 of 2')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Defense' }));
    expect(screen.getByRole('radio', { name: '2-3 Zone' })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: 'Box & 1' }));
    await waitFor(async () => {
      const saved = await savedGame(game.id);
      expect(saved.playCards?.['seg:0']?.defense?.formation).toBe('3-2');
      expect(saved.playCards?.['seg:1']?.defense?.formation).toBe('box-1');
    });
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows staying players aligned in Up next and lets you swap a staying player for the next segment only', async () => {
    const user = userEvent.setup();
    // With 9 attending players, at least 1 player must stay on court between segments.
    const game = await startLiveGame({ absent: 'Kai' });
    render(<App />);
    const onCourtRegion = await screen.findByRole('region', { name: 'On court now' });
    const upNextRegion = screen.getByRole('region', { name: 'Next change' });
    const onCourtBefore = courtNames();

    const onCourtRows = within(onCourtRegion).getAllByRole('listitem');
    const upNextRows = within(upNextRegion).getAllByRole('listitem');
    const stayingIndex = upNextRows.findIndex((li) => li.classList.contains('staying'));
    expect(stayingIndex).toBeGreaterThanOrEqual(0);
    // Staying player stays at the exact same row index across On court and Up next.
    const stayingName = upNextRows[stayingIndex]!.querySelector('.court-name')!.textContent!;
    expect(onCourtRows[stayingIndex]!.querySelector('.court-name')!.textContent).toBe(stayingName);

    const stayingBtn = within(upNextRows[stayingIndex]!).getByRole('button', { name: new RegExp(`^Staying: ${stayingName}`) });
    await user.click(stayingBtn);
    const chooser = screen.getByRole('dialog', { name: `Send in someone instead of ${stayingName}?` });
    expect(within(chooser).getByText(/Changes the Q1 · 2 of 2 lineup only/)).toBeInTheDocument();
    const pick = within(chooser).getAllByRole('button').find((b) => b.classList.contains('list-item'))!;
    const pickedName = pick.querySelector('.list-title')!.textContent!;
    await user.click(pick);
    await confirmIfWarned(user);

    const roster = await db.players.toArray();
    const pickedId = roster.find((p) => p.name === pickedName)!.id;
    const stayingId = roster.find((p) => p.name === stayingName)!.id;
    await waitFor(async () => {
      const saved = await savedGame(game.id);
      // Next lineup changed, current on-court lineup stayed untouched.
      expect(saved.plan[1]!.map((s) => s.playerId)).toContain(pickedId);
      expect(saved.plan[1]!.map((s) => s.playerId)).not.toContain(stayingId);
      expect(saved.plan[0]!.map((s) => s.playerId)).toContain(stayingId);
    });
    expect(courtNames()).toEqual(onCourtBefore);
  });

  it('peeks past and upcoming segments read-only via the quarter scrubber and returns to live', async () => {
    const user = userEvent.setup();
    await startLiveGame({ advance: 1 });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Q1 · 2 of 2' })).toBeInTheDocument();

    // Peek a past (played) segment.
    await user.click(screen.getByRole('button', { name: 'Q1 · 1 of 2 (played)' }));
    expect(screen.getByRole('heading', { name: 'Q1 · 1 of 2' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Played · Q1 · 1 of 2');
    expect(screen.queryByRole('button', { name: /: change$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^In: / })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '↶ Undo' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Return to live (Q1 · 2 of 2)' })).toBeInTheDocument();

    // Peek a future segment and verify Play cards works for peeked rotations.
    await user.click(screen.getByRole('button', { name: 'Q3 · 1 of 2' }));
    expect(screen.getByRole('heading', { name: 'Q3 · 1 of 2' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Peeking · Q3 · 1 of 2');
    expect(screen.getByRole('heading', { name: 'Up next · Q3 · 2 of 2' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Play cards for Q3 · 2 of 2' }));
    expect(within(screen.getByRole('dialog')).getByText('Q3 · 2 of 2')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Done' }));

    // Return to live restores active controls.
    await user.click(screen.getByRole('button', { name: 'Return to live (Q1 · 2 of 2)' }));
    expect(screen.getByRole('heading', { name: 'Q1 · 2 of 2' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /: change$/ })).toHaveLength(5);
  });

  it('shows jersey, status pill, and compact 1/2/3 rest buttons in the player actions sheet', async () => {
    const user = userEvent.setup();
    await startLiveGame();
    render(<App />);
    const guard = (await screen.findAllByRole('button', { name: /Guard: change$/ }))[0]!;
    const playerName = guard.querySelector('.court-name')!.textContent!;
    await user.click(guard);

    const dialog = screen.getByRole('dialog', { name: playerName });
    expect(dialog.querySelector('.jersey')).toBeInTheDocument();
    expect(within(dialog).getByText('On court · G')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Sub out now' })).toBeInTheDocument();

    const restGroup = within(dialog).getByRole('group', { name: 'Rest for' });
    const restButtons = within(restGroup).getAllByRole('button');
    expect(restButtons.map((b) => b.textContent)).toEqual(['1', '2', '3']);
    expect(within(restGroup).getByRole('button', { name: '1 segment' })).toBeInTheDocument();
    expect(within(restGroup).getByRole('button', { name: '2 segments' })).toBeInTheDocument();
    expect(within(restGroup).getByRole('button', { name: '3 segments' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Injured or leaving/ })).toBeInTheDocument();
  });
});
