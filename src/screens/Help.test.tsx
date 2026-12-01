/**
 * The in-app guide and the first-run intro (H-1, H-3, H-4).
 */
import { existsSync } from 'node:fs';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { db } from '../data/db';
import { createDemoTeam } from '../data/repo';
import { INTRO_KEY, introSeen } from '../help/intro';
import { SHOTS } from '../help/shots';
import { GROUPS, TOPICS } from '../help/topics';
import { helpBack, parseRoute, paths } from '../router';

beforeEach(async () => {
  await Promise.all([db.teams.clear(), db.players.clear(), db.games.clear()]);
  localStorage.clear();
  sessionStorage.clear();
  document.documentElement.dataset.theme = 'dark';
  window.location.hash = '#/';
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function goTo(hash: string) {
  const oldURL = window.location.href;
  await act(async () => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL: window.location.href }));
  });
}

describe('help routes', () => {
  it('parses the help index, a topic and the intro', () => {
    expect(parseRoute('#/help')).toEqual({ name: 'help', topic: null });
    expect(parseRoute('#/help/plan')).toEqual({ name: 'help', topic: 'plan' });
    expect(parseRoute('#/welcome')).toEqual({ name: 'welcome' });
  });

  it('Back returns to the previous page, and Done to the screen help was opened from', async () => {
    const user = userEvent.setup();
    await goTo(paths.settings());
    render(<App />);
    await goTo(paths.help('backup'));
    await goTo(paths.help('rules'));
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    await user.click(screen.getByRole('link', { name: 'Back' }));
    expect(back).toHaveBeenCalledOnce();
    // Two help pages deep: Done goes back past both, to Settings.
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(go).toHaveBeenCalledWith(-2);
  });

  it('works when iPhone Safari carries the previous page’s history state over to the help page', async () => {
    const user = userEvent.setup();
    const team = await createDemoTeam();
    await goTo(paths.teams());
    render(<App />);
    await goTo(paths.team(team.id));
    // Safari: the new entry starts with a copy of the team page's state.
    const copied: unknown = window.history.state;
    await act(async () => {
      window.location.hash = paths.help('roster');
      window.history.replaceState(copied, '');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(screen.getByRole('heading', { name: 'Teams and players' })).toBeInTheDocument();
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    await user.click(screen.getByRole('link', { name: 'Back' }));
    expect(back).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(go).toHaveBeenCalledWith(-1);
  });

  it('without an earlier page, Back goes up to the topics and then the Teams screen', () => {
    expect(helpBack('#/help/plan')).toBe('#/help');
    expect(helpBack('#/help')).toBe('#/');
  });
});

describe('first-run intro (H-3)', () => {
  it('shows on first open, steps through the cards, and starts the demo team', async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Fair subs, one tap at a time' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('heading', { name: 'Set up your roster once' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: SHOTS.player })).toHaveAttribute('src', expect.stringMatching(/help\/player-dark\.webp$/));
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('heading', { name: 'Fair subs, one tap at a time' })).toBeInTheDocument();
    for (let i = 0; i < 5; i++) await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('heading', { name: 'Your team stays on your phone' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Skip' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try the demo team' }));
    await goTo(window.location.hash);
    expect(await screen.findByRole('heading', { name: 'Demo Hoopers' })).toBeInTheDocument();
    expect(introSeen()).toBe(true);
  });

  it('asks about watch taps where the phone can send notifications (PR7c)', async () => {
    let permission: NotificationPermission = 'default';
    const requestPermission = vi.fn(() => {
      permission = 'granted';
      return Promise.resolve(permission);
    });
    vi.stubGlobal('Notification', {
      get permission() {
        return permission;
      },
      requestPermission,
    });
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { ready: new Promise(() => {}) } });
    try {
      const user = userEvent.setup();
      const { unmount } = render(<App />);
      await screen.findByRole('heading', { name: 'Fair subs, one tap at a time' });
      for (let i = 0; i < 5; i++) await user.click(screen.getByRole('button', { name: 'Next' }));
      expect(screen.getByRole('heading', { name: 'Taps on your Apple Watch' })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Allow watch taps' }));
      expect(await screen.findByRole('heading', { name: 'Your team stays on your phone' })).toBeInTheDocument();
      expect(requestPermission).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem('next5.notifyTimeUp')).toBe('on');
      unmount();

      // Not now turns them off, without asking.
      localStorage.clear();
      permission = 'default';
      render(<App />);
      await screen.findByRole('heading', { name: 'Fair subs, one tap at a time' });
      for (let i = 0; i < 5; i++) await user.click(screen.getByRole('button', { name: 'Next' }));
      await user.click(screen.getByRole('button', { name: 'Not now' }));
      expect(await screen.findByRole('heading', { name: 'Your team stays on your phone' })).toBeInTheDocument();
      expect(requestPermission).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem('next5.notifyTimeUp')).toBe('off');
    } finally {
      vi.unstubAllGlobals();
      Reflect.deleteProperty(navigator, 'serviceWorker');
    }
  });

  it('can be skipped, and doesn’t come back', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Skip' }));
    expect(await screen.findByRole('button', { name: 'Load demo team' })).toBeInTheDocument();
    expect(localStorage.getItem(INTRO_KEY)).toBe('1');
    unmount();
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Load demo team' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Skip' })).not.toBeInTheDocument();
  });

  it('swipes between cards and ends with your own team or the guide', async () => {
    const user = userEvent.setup();
    render(<App />);
    const intro = await screen.findByRole('main', { name: 'Welcome to next5' });
    const swipe = (from: number, to: number) => {
      fireEvent.touchStart(intro, { touches: [{ clientX: from }] });
      fireEvent.touchEnd(intro, { changedTouches: [{ clientX: to }] });
    };
    swipe(300, 100);
    expect(screen.getByRole('heading', { name: 'Set up your roster once' })).toBeInTheDocument();
    swipe(100, 300);
    expect(screen.getByRole('heading', { name: 'Fair subs, one tap at a time' })).toBeInTheDocument();
    swipe(100, 120); // too short to count
    expect(screen.getByRole('heading', { name: 'Fair subs, one tap at a time' })).toBeInTheDocument();
    for (let i = 0; i < 6; i++) swipe(300, 100);
    await user.click(screen.getByRole('button', { name: 'Set up my own team' }));
    expect(await screen.findByLabelText('New team name')).toBeInTheDocument();
  });

  it('isn’t shown to a coach who already has teams', async () => {
    await createDemoTeam();
    render(<App />);
    expect(await screen.findByRole('link', { name: /Demo Hoopers/ })).toBeInTheDocument();
    expect(screen.queryByRole('main', { name: 'Welcome to next5' })).not.toBeInTheDocument();
  });

  it('can be replayed from Help, without adding another demo team', async () => {
    const user = userEvent.setup();
    await createDemoTeam();
    await goTo(paths.help());
    render(<App />);
    await user.click(await screen.findByRole('link', { name: 'Replay the intro' }));
    await goTo(window.location.hash);
    for (let i = 0; i < 5; i++) await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.queryByRole('button', { name: 'Try the demo team' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Read the full guide' }));
    expect(window.location.hash).toBe('#/help/start');
  });

  it('skipping a replay returns to Help, whose Done then leaves help', async () => {
    const user = userEvent.setup();
    localStorage.setItem(INTRO_KEY, '1');
    render(<App />);
    await goTo(paths.help());
    await goTo(paths.welcome());
    const back = vi.spyOn(window.history, 'back');
    await user.click(screen.getByRole('button', { name: 'Skip' }));
    expect(back).toHaveBeenCalledOnce();
    expect(await screen.findByRole('link', { name: 'Replay the intro' })).toBeInTheDocument();
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(go).toHaveBeenCalledWith(-1);
  });

  it('Done after a replay’s full guide skips past the intro too', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Skip' }));
    await goTo(paths.help());
    await goTo(paths.welcome());
    for (let i = 0; i < 5; i++) await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Read the full guide' }));
    await goTo(window.location.hash);
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(go).toHaveBeenCalledWith(-3);
  });

  it('closing an intro opened from a link goes to the Teams screen', async () => {
    const user = userEvent.setup();
    localStorage.setItem(INTRO_KEY, '1');
    await goTo(paths.welcome());
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Skip' }));
    expect(window.location.hash).toBe('#/');
  });
});

describe('help guide', () => {
  it('lists every topic under its group, opened from the Teams screen and Settings', async () => {
    localStorage.setItem(INTRO_KEY, '1');
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('link', { name: 'Help' }));
    expect(window.location.hash).toBe('#/help');
    await goTo(window.location.hash);
    for (const group of GROUPS) expect(screen.getByRole('heading', { name: group })).toBeInTheDocument();
    for (const topic of TOPICS) {
      const link = screen.getByText(topic.summary).closest('a');
      expect(link).toHaveAttribute('href', paths.help(topic.id));
      expect(link).toHaveTextContent(topic.title);
    }
    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '#/');

    await goTo(paths.settings());
    expect(screen.getByRole('link', { name: 'Help and guide' })).toHaveAttribute('href', '#/help');
  });

  it('renders every topic, with working links between topics and pictures for each theme', async () => {
    render(<App />);
    const ids = new Set(TOPICS.map((t) => t.id));
    for (const [i, topic] of TOPICS.entries()) {
      await goTo(paths.help(topic.id));
      const page = screen.getByRole('article');
      expect(within(page).getByRole('heading', { level: 1, name: topic.title })).toBeInTheDocument();
      // Links inside a topic point at topics that exist.
      for (const link of within(page).queryAllByRole('link')) {
        const target = parseRoute(link.getAttribute('href') ?? '');
        expect(target.name).toBe('help');
        if (target.name === 'help') expect(ids.has(target.topic ?? '')).toBe(true);
      }
      const pager = screen.getByRole('navigation', { name: 'More help' });
      if (i > 0) expect(within(pager).getByRole('link', { name: new RegExp(TOPICS[i - 1]!.title) })).toBeInTheDocument();
      if (i < TOPICS.length - 1) expect(within(pager).getByRole('link', { name: new RegExp(TOPICS[i + 1]!.title) })).toBeInTheDocument();
    }
  });

  it('uses only screenshots that exist, in both themes', async () => {
    render(<App />);
    const used = new Set<string>();
    for (const theme of ['dark', 'light'] as const) {
      document.documentElement.dataset.theme = theme;
      for (const topic of TOPICS) {
        await goTo(paths.help(topic.id));
        for (const img of within(screen.getByRole('article')).queryAllByRole('img')) {
          const src = img.getAttribute('src')!;
          expect(src).toMatch(new RegExp(`-${theme}\\.webp$`));
          used.add(src);
        }
      }
    }
    expect(used.size).toBeGreaterThan(10);
    for (const name of Object.keys(SHOTS)) {
      for (const theme of ['dark', 'light']) expect(existsSync(`public/help/${name}-${theme}.webp`), `${name}-${theme}`).toBe(true);
    }
  });

  it('shows a picture larger when tapped', async () => {
    const user = userEvent.setup();
    await goTo(paths.help('plan'));
    render(<App />);
    const [first] = screen.getAllByRole('button', { name: 'Show larger' });
    await user.click(first!);
    expect(screen.getByRole('button', { name: 'Show smaller' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('explains a help page that doesn’t exist', async () => {
    await goTo(paths.help('nope'));
    render(<App />);
    expect(screen.getByText(/That help page doesn’t exist/)).toBeInTheDocument();
  });
});
