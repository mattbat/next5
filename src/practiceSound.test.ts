import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
  it('defaults to a loud beep that plays when locked, and remembers changes', () => {
    expect(sound.soundSettings()).toEqual({ style: 'beep', volume: 'loud', whenLocked: true });
    sound.setSoundSettings({ style: 'whistle', volume: 'soft', whenLocked: false });
    expect(sound.soundSettings()).toEqual({ style: 'whistle', volume: 'soft', whenLocked: false });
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

  it('shows the drill, the next one and the time left on the lock screen and watch', async () => {
    const setPositionState = vi.fn();
    const mediaSession = { metadata: null as unknown, setPositionState };
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { mediaSession }));
    vi.stubGlobal(
      'MediaMetadata',
      class {
        constructor(public init: object) {}
      },
    );
    const info = { title: 'Layups', artist: 'Next: Shell drill · 8 min', album: 'Block 2 of 5', elapsed: 90, length: 600 };
    sound.playTrack(plan, info);
    await flush();
    expect((mediaSession.metadata as { init: object }).init).toEqual({ title: 'Layups', artist: 'Next: Shell drill · 8 min', album: 'Block 2 of 5' });
    expect(setPositionState).toHaveBeenLastCalledWith({ duration: 600, position: 90, playbackRate: 1 });

    // Made again later (a new sound): the bar picks up where the block is now.
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 30_000);
    sound.setSoundSettings({ style: 'whistle' });
    expect(setPositionState).toHaveBeenLastCalledWith({ duration: 600, position: expect.closeTo(120, 0) as number, playbackRate: 1 });
  });
});
