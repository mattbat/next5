import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real drawing needs a canvas, which the tests don't have (nowPlayingArt.test.ts covers it).
vi.mock('./timerNotice', () => ({ postNotice: vi.fn(() => Promise.resolve(true)) }));
vi.mock('./nowPlayingArt', () => ({ drawArt: (art: { stations: { drill: string }[] }) => Promise.resolve(`data:art/${art.stations[0]!.drill}`) }));

/** Minimal in-memory Storage so this suite runs in Node without booting jsdom. */
function makeStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => [...store.keys()][i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
  };
}
const memStorage = makeStorage();

/** A stand-in for the <audio> element: plays at once, or refuses like an iPhone without a tap. */
class FakeAudio extends EventTarget {
  static all: FakeAudio[] = [];
  static refuse = false;
  src = '';
  loop = false;
  preload = '';
  paused = true;
  plays: string[] = [];
  constructor() {
    super();
    FakeAudio.all.push(this);
  }
  play() {
    if (FakeAudio.refuse) return Promise.reject(Object.assign(new Error('no tap'), { name: 'NotAllowedError' }));
    this.paused = false;
    this.plays.push(this.src);
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
    this.dispatchEvent(new Event('pause'));
  }
}

let sound: typeof import('./practiceSound');
let urls = 0;
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(async () => {
  vi.stubGlobal('localStorage', memStorage);
  localStorage.clear();
  FakeAudio.all = [];
  FakeAudio.refuse = false;
  vi.stubGlobal('Audio', FakeAudio);
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${++urls}`);
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.resetModules();
  sound = await import('./practiceSound');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const element = () => FakeAudio.all[0]!;

describe('practice sound settings (PR7c)', () => {
  it('defaults to a beep that plays when locked, and remembers changes', () => {
    expect(sound.soundSettings()).toEqual({ style: 'beep', whenLocked: true });
    sound.setSoundSettings({ style: 'whistle', whenLocked: false });
    expect(sound.soundSettings()).toEqual({ style: 'whistle', whenLocked: false });
  });

  it('ignores a value it doesn’t know', () => {
    localStorage.setItem('next5.beepStyle', 'kazoo');
    expect(sound.soundSettings().style).toBe('beep');
  });
});

describe('beeps (PR7)', () => {
  it('plays through an audio element, so the silent switch doesn’t mute it', async () => {
    sound.beep(3);
    await flush();
    expect(element().plays).toHaveLength(1);
    expect(sound.soundStatus()).toMatch(/^3 beeps: played/);
  });

  it('stays quiet when switched off', async () => {
    sound.setSoundOn(false);
    sound.beep(1);
    await flush();
    expect(FakeAudio.all).toHaveLength(0);
  });

  it('says when the phone blocked the sound', async () => {
    FakeAudio.refuse = true;
    sound.testBeep(1);
    await flush();
    expect(sound.soundStatus()).toMatch(/Test beep: blocked \(NotAllowedError\)/);
  });

  it('readies sound on the first tap only', async () => {
    sound.unlock();
    sound.unlock();
    await flush();
    expect(element().plays).toHaveLength(1);
  });
});

describe('the timer track, to beep when locked (PR7c)', () => {
  const plan = [
    { at: 60_000, count: 1 },
    { at: 120_000, count: 3 },
  ];

  it('plays the rest of the block as one track, and the live beeps step aside', async () => {
    sound.playTrack(plan);
    await flush();
    expect(sound.trackPlaying()).toBe(true);
    sound.beep(1);
    await flush();
    expect(element().plays).toHaveLength(1);
  });

  it('isn’t used with "Beep when locked" off, or with nothing left to beep', async () => {
    sound.setSoundSettings({ whenLocked: false });
    sound.playTrack(plan);
    sound.setSoundSettings({ whenLocked: true });
    sound.playTrack([]);
    await flush();
    expect(sound.trackPlaying()).toBe(false);
  });

  it('stops when the screen is left, and live beeps come back', async () => {
    sound.playTrack(plan);
    await flush();
    sound.stopTrack();
    expect(element().paused).toBe(true);
    expect(sound.trackPlaying()).toBe(false);
    sound.beep(1);
    await flush();
    expect(element().plays).toHaveLength(2);
  });

  it('starts again on a tap if the phone stopped it', async () => {
    sound.playTrack(plan);
    await flush();
    element().pause(); // e.g. a phone call
    expect(sound.trackPlaying()).toBe(false);
    sound.unlock();
    await flush();
    expect(sound.trackPlaying()).toBe(true);
    expect(element().plays).toHaveLength(2);
  });

  it('is made again with a new sound', async () => {
    sound.playTrack(plan);
    await flush();
    sound.setSoundSettings({ style: 'chime' });
    await flush();
    expect(element().plays).toEqual(['blob:' + (urls - 1), 'blob:' + urls]);
  });

  it('turning sound off stops it', async () => {
    sound.playTrack(plan);
    await flush();
    sound.setSoundOn(false);
    expect(element().paused).toBe(true);
  });

  it('has a locked test for Diagnostics', async () => {
    sound.testLockedBeep(10);
    await flush();
    expect(sound.soundStatus()).toMatch(/^Locked test: played/);
  });

  describe('lock screen and Apple Watch', () => {
    const setPositionState = vi.fn();
    const handlers = new Map<string, (() => void) | null>();
    const mediaSession = {
      metadata: null as unknown,
      setPositionState,
      setActionHandler: (action: string, h: (() => void) | null) => handlers.set(action, h),
    };
    const shown = () => (mediaSession.metadata as { init: Record<string, unknown> } | null)?.init;
    const art = { header: 'Block 2 of 5', label: 'ENDS', time: '4:40', pace: { state: 'onTime' as const, minutes: 0 }, stations: [{ drill: 'Layups', who: 'Sam' }], note: '' };
    const info = {
      title: 'Layups',
      artist: 'Ends 4:40 PM · Next: Shell drill',
      upNext: 'Next: Shell drill · 8 min',
      album: 'Block 2 of 5',
      art,
      elapsed: 90,
      length: 600,
    };

    beforeEach(() => {
      handlers.clear();
      setPositionState.mockClear();
      mediaSession.metadata = null;
      vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { mediaSession }));
      vi.stubGlobal(
        'MediaMetadata',
        class {
          constructor(public init: object) {}
        },
      );
    });

    it('shows the drill, when it ends and what’s next, with the stations as album art', async () => {
      sound.playTrack(plan, info);
      expect(shown()).toEqual({ title: 'Layups', artist: 'Ends 4:40 PM · Next: Shell drill', album: 'Block 2 of 5', artwork: [] });
      expect(setPositionState).toHaveBeenLastCalledWith({ duration: 600, position: 90, playbackRate: 1 });
      await vi.waitFor(() => expect(shown()?.artwork).toEqual([{ src: 'data:art/Layups', sizes: '512x512', type: 'image/png' }]));

      // Made again later (a new sound): the bar picks up where the block is now.
      vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 30_000);
      sound.setSoundSettings({ style: 'whistle' });
      expect(setPositionState).toHaveBeenLastCalledWith({ duration: 600, position: expect.closeTo(120, 0) as number, playbackRate: 1 });
    });

    it('keeps the drill on the lock screen while paused', () => {
      sound.playTrack(plan, info);
      sound.playTrack([], { ...info, artist: 'Paused · 8:30 left · Next: Shell drill' });
      expect(sound.trackPlaying()).toBe(false);
      expect(shown()?.artist).toBe('Paused · 8:30 left · Next: Shell drill');
    });

    it('hands the play, pause and next buttons to the run screen, and lets go when it’s left', async () => {
      const controls = { play: vi.fn(), pause: vi.fn(), next: vi.fn() };
      sound.setTrackControls(controls);
      sound.playTrack(plan, info);
      await flush();
      handlers.get('pause')!();
      expect(element().paused).toBe(true);
      expect(controls.pause).toHaveBeenCalled();
      handlers.get('play')!();
      handlers.get('nexttrack')!();
      expect(controls.play).toHaveBeenCalled();
      expect(controls.next).toHaveBeenCalled();

      sound.leaveTrack();
      expect(handlers.get('nexttrack')).toBeNull();
      expect(mediaSession.metadata).toBeNull();
    });
  });

  describe('time’s up notification for the watch', () => {
    const notices = async () => vi.mocked((await import('./timerNotice')).postNotice);

    it('is posted when the track ends after the time-up beeps', async () => {
      const post = await notices();
      post.mockClear();
      const info = { title: 'Layups', artist: '', upNext: 'Next: Shell drill · 8 min', album: '', elapsed: 0, length: 120 };
      sound.playTrack(plan, { ...info, art: { header: '', label: '', time: '', pace: { state: 'onTime' as const, minutes: 0 }, stations: [], note: '' } });
      await flush();
      element().dispatchEvent(new Event('ended'));
      expect(post).toHaveBeenCalledWith({
        kind: 'timeUp',
        title: 'Time’s up: Layups',
        body: 'Next: Shell drill · 8 min',
        at: expect.any(Number) as number,
      });
      // Only once.
      element().dispatchEvent(new Event('ended'));
      expect(post).toHaveBeenCalledTimes(1);
    });

    it('keeps the app awake after time up, so the watch’s ⏭ still works', async () => {
      const info = { title: 'Layups', artist: 'Ends 4:40 PM · Next: Shell drill', upNext: 'Next: Shell drill · 8 min', album: '', elapsed: 0, length: 120 };
      sound.playTrack(plan, { ...info, art: { header: '', label: 'ENDS', time: '4:40', pace: { state: 'onTime' as const, minutes: 0 }, stations: [], note: '' } });
      await flush();
      element().dispatchEvent(new Event('ended'));
      await flush();
      // A silent loop plays on, with the drill shown as over.
      expect(element().loop).toBe(true);
      expect(element().plays).toHaveLength(2);
      expect(sound.trackPlaying()).toBe(true);
      expect(sound.soundStatus()).toMatch(/^Over time: played/);
      // Next or Pause stops it.
      sound.stopTrack();
      expect(element().paused).toBe(true);
    });

    it('doesn’t loop after a track that wasn’t the block’s time up', async () => {
      sound.playTrack([{ at: 60_000, count: 2 }]);
      await flush();
      element().dispatchEvent(new Event('ended'));
      await flush();
      expect(element().plays).toHaveLength(1);
    });

    it('posts "1 minute left" as the playing track passes the 1-minute beep', async () => {
      const post = await notices();
      post.mockClear();
      const info = { title: 'Layups', artist: '', upNext: 'Last drill', album: '', elapsed: 0, length: 120 };
      const start = 1_700_000_000_000;
      const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(start);
      sound.playTrack(plan, { ...info, art: { header: '', label: '', time: '', pace: { state: 'onTime' as const, minutes: 0 }, stations: [], note: '' } });
      await flush();
      // Progress before the mark: nothing yet.
      nowSpy.mockReturnValue(start + 59_000);
      element().dispatchEvent(new Event('timeupdate'));
      expect(post).not.toHaveBeenCalled();
      nowSpy.mockReturnValue(start + 60_100);
      element().dispatchEvent(new Event('timeupdate'));
      element().dispatchEvent(new Event('timeupdate'));
      expect(post).toHaveBeenCalledTimes(1);
      expect(post).toHaveBeenCalledWith(expect.objectContaining({ kind: 'minute', title: '1 minute left: Layups', body: 'Last drill' }));
    });

    it('isn’t posted for a track stopped early, and the locked test posts its own', async () => {
      const post = await notices();
      post.mockClear();
      sound.playTrack(plan);
      sound.stopTrack();
      element().dispatchEvent(new Event('ended'));
      expect(post).not.toHaveBeenCalled();
      sound.testLockedBeep(10);
      element().dispatchEvent(new Event('ended'));
      expect(post).toHaveBeenCalledWith(expect.objectContaining({ title: 'Test: time’s up' }));
      sound.testLockedBeep(10);
      // Ten seconds on, as the first beep plays.
      vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10_500);
      element().dispatchEvent(new Event('timeupdate'));
      expect(post).toHaveBeenCalledWith(expect.objectContaining({ title: 'Test: 1 minute left' }));
    });
  });
});
