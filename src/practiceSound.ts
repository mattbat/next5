/**
 * Sounds for the practice timer (PR7, PR7c).
 *
 * Why it's built this way, from what an iPhone does:
 * - Web Audio follows the ring/silent switch, so a phone on silent never
 *   beeped. Sound now plays through an <audio> element, which plays as media
 *   (like a video) and uses the media volume, whatever the switch says.
 * - An iPhone only lets a page play sound once it has been tapped (a full
 *   tap, not just touching down). `unlock()` runs on taps on the practice
 *   screens and plays a moment of silence; after that the same element may
 *   play again without a tap.
 * - While the phone is locked the app's code doesn't run, so it can't start
 *   a beep. With "Beep when locked" on, the rest of the block is rendered as
 *   one track, silent until each beep, and played from the start. iPhones keep
 *   playing media when locked, so the beeps come on time. It shows on the
 *   lock screen as "Practice timer", and pauses music from other apps.
 * Phones that can vibrate (not iPhones) also vibrate.
 */
import { beepsLength, encodeWav, renderBeeps, SAMPLE_RATE, type BeepEvent, type BeepStyle, type BeepVolume } from './domain/beeps';
import type { NowPlaying } from './domain/nowPlaying';
import { drawArt } from './nowPlayingArt';
import { postNotice, type Notice } from './timerNotice';

export type { NowPlaying };

const SOUND_KEY = 'next5.practiceSound';
const STYLE_KEY = 'next5.beepStyle';
const VOLUME_KEY = 'next5.beepVolume';
const LOCKED_KEY = 'next5.beepWhenLocked';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not remembered; it still applies now.
  }
}

export function soundOn(): boolean {
  return read(SOUND_KEY) !== 'off';
}

export function setSoundOn(on: boolean): void {
  write(SOUND_KEY, on ? 'on' : 'off');
  if (!on) stopTrack();
}

export interface SoundSettings {
  style: BeepStyle;
  volume: BeepVolume;
  /** Play the block as one track, so it beeps with the phone locked. */
  whenLocked: boolean;
}

const STYLES: BeepStyle[] = ['beep', 'whistle', 'chime', 'buzzer'];
const VOLUMES: BeepVolume[] = ['soft', 'medium', 'loud'];

export function soundSettings(): SoundSettings {
  const style = read(STYLE_KEY) as BeepStyle;
  const volume = read(VOLUME_KEY) as BeepVolume;
  return {
    style: STYLES.includes(style) ? style : 'beep',
    volume: VOLUMES.includes(volume) ? volume : 'loud',
    whenLocked: read(LOCKED_KEY) !== 'off',
  };
}

export function setSoundSettings(change: Partial<SoundSettings>): void {
  if (change.style) write(STYLE_KEY, change.style);
  if (change.volume) write(VOLUME_KEY, change.volume);
  if (change.whenLocked !== undefined) write(LOCKED_KEY, change.whenLocked ? 'on' : 'off');
  // A track already playing keeps its old sound; make it again with the new one.
  if (wanted) remake(wanted);
}

/** What happened the last time sound was played, for Diagnostics. */
let lastResult = 'nothing played yet';
export function soundStatus(): string {
  return lastResult;
}

let element: HTMLAudioElement | null = null;
let unlocked = false;
let objectUrl: string | null = null;
/** The track that should be playing, with each beep's time on the clock (ms since 1970). */
let wanted: Wanted | null = null;

interface Wanted {
  /** Each beep's time on the clock (ms since 1970). */
  events: BeepEvent[];
  info?: NowPlaying;
  /** When the track was made (ms since 1970). */
  madeAt: number;
}

/** Makes the wanted track again from now. */
function remake(w: Wanted): void {
  const gone = Date.now() - w.madeAt;
  playTrack(
    w.events.map((e) => ({ ...e, at: e.at - Date.now() })),
    w.info && { ...w.info, elapsed: w.info.elapsed + gone / 1000 },
  );
}
let playingTrack = false;
/** The notification to post when the playing track ends at time up. */
let endNotice: Notice | null = null;
/** The drill whose track ends at time up, to keep on the lock screen while it runs over. */
let overTime: NowPlaying | null = null;
/** The "1 minute left" notification, posted as the track's progress passes it. */
let minuteNotice: Notice | null = null;
/** The element holds the timer track (playing, or about to). */
let currentIsTrack = false;

function audio(): HTMLAudioElement | null {
  if (element) return element;
  if (typeof Audio === 'undefined') return null;
  element = new Audio();
  element.preload = 'auto';
  // iOS stops the track for a phone call or another app's sound, or from the lock screen controls.
  element.addEventListener('pause', () => {
    if (element?.paused) playingTrack = false;
  });
  element.addEventListener('ended', () => {
    const wasTrack = currentIsTrack;
    if (currentIsTrack) wanted = null;
    playingTrack = false;
    // The track ends just after the time-up beeps: tell the watch.
    if (endNotice) void postNotice(endNotice);
    endNotice = null;
    const over = overTime;
    overTime = null;
    if (wasTrack && over) playOverTime(over);
  });
  // A playing track reports its progress a few times a second, which wakes the
  // app even with the phone locked, so "1 minute left" can go out on time.
  element.addEventListener('timeupdate', () => {
    if (minuteNotice && Date.now() >= minuteNotice.at) {
      void postNotice(minuteNotice);
      minuteNotice = null;
    }
  });
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') resumeTrack();
    });
  }
  return element;
}

/** Play sound as media (Safari 17+), so the silent switch doesn't mute it. */
function asMedia(): void {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (session && session.type !== 'playback') {
    try {
      session.type = 'playback';
    } catch {
      // Older iOS: the <audio> element already plays as media.
    }
  }
}

function load(bytes: Uint8Array<ArrayBuffer>): string | null {
  if (typeof URL.createObjectURL !== 'function') return null;
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
  return objectUrl;
}

function start(bytes: Uint8Array<ArrayBuffer>, what: string, track: boolean): void {
  const a = audio();
  const url = load(bytes);
  if (!a || !url) {
    lastResult = `${what}: this browser can’t play sound`;
    return;
  }
  asMedia();
  a.src = url;
  a.loop = false;
  playingTrack = false;
  overTime = null;
  endNotice = null;
  minuteNotice = null;
  currentIsTrack = track;
  try {
    const played = a.play() as Promise<void> | undefined;
    unlocked = true;
    played
      ?.then(() => {
        playingTrack = track && currentIsTrack;
        lastResult = `${what}: played at ${new Date().toLocaleTimeString()}`;
      })
      .catch((e: unknown) => {
        lastResult = `${what}: blocked (${e instanceof Error ? e.name : String(e)}). Tap the screen and try again.`;
      });
  } catch (e) {
    lastResult = `${what}: failed (${e instanceof Error ? e.message : String(e)})`;
  }
}

const SILENCE = () => encodeWav(new Uint8Array(800).fill(128));

/**
 * After time up, loops a few seconds of silence until Next or Pause. With
 * nothing playing, iPhone suspends the app, and the watch's ⏭ and ⏯ would
 * reach nothing; while this plays they still work.
 */
function playOverTime(info: NowPlaying): void {
  start(encodeWav(new Uint8Array(5 * SAMPLE_RATE).fill(128)), 'Over time', true);
  if (element) element.loop = true;
  showNowPlaying({
    ...info,
    artist: `Time’s up · ${info.upNext}`,
    art: { ...info.art, label: 'TIME’S UP' },
    elapsed: info.length,
  });
}

/**
 * Lets this page play sound from now on; call it from a tap. It also
 * restarts the timer track if the phone stopped it.
 */
export function unlock(): void {
  asMedia();
  if (wanted && !playingTrack) {
    resumeTrack();
    return;
  }
  if (unlocked || playingTrack) return;
  start(SILENCE(), 'Getting sound ready', false);
}

/** True while the block's track is playing, so the beeps are already on it. */
export function trackPlaying(): boolean {
  return playingTrack;
}

/**
 * Plays `events` (ms from now) as one track, when "Beep when locked" is on,
 * with `info` on the lock screen and watch.
 */
export function playTrack(events: BeepEvent[], info?: NowPlaying): void {
  const { whenLocked, style, volume } = soundSettings();
  const ahead = events.filter((e) => e.at > 0);
  if (!soundOn() || !whenLocked || ahead.length === 0) {
    stopTrack();
    // Paused or over time: the lock screen keeps the drill, now marked paused.
    if (soundOn() && whenLocked && info) showNowPlaying(info);
    return;
  }
  wanted = { events: ahead.map((e) => ({ ...e, at: Date.now() + e.at })), info, madeAt: Date.now() };
  start(encodeWav(renderBeeps(ahead, style, volume)), 'Practice timer', true);
  const timeUp = ahead.at(-1)!;
  if (info && timeUp.count === 3) overTime = info;
  if (info && timeUp.count === 3) endNotice = { kind: 'timeUp', title: `Time’s up: ${info.title}`, body: info.upNext, at: Date.now() + timeUp.at };
  const minute = ahead.find((e) => e.count === 1);
  if (info && minute) minuteNotice = { kind: 'minute', title: `1 minute left: ${info.title}`, body: info.upNext, at: Date.now() + minute.at };
  showNowPlaying(info);
}

/** Makes the track again from now, if one should be playing and isn't. */
function resumeTrack(): void {
  if (!wanted || playingTrack) return;
  remake(wanted);
}

/** Stops the timer track: paused, over time, or off the run screen. */
export function stopTrack(): void {
  wanted = null;
  endNotice = null;
  overTime = null;
  minuteNotice = null;
  playingTrack = false;
  if (!currentIsTrack) return;
  currentIsTrack = false;
  element?.pause();
}

/** The art drawn last, by what it shows, so remaking the track doesn't redraw it. */
let art: { key: string; url: Promise<string | undefined> } | null = null;
/** Counts lock screen updates, so a slow drawing doesn't overwrite a newer one. */
let shown = 0;

function showNowPlaying(info: NowPlaying | undefined): void {
  if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
  const session = navigator.mediaSession;
  const turn = ++shown;
  const set = (artwork?: string) => {
    try {
      session.metadata = new MediaMetadata(
        info
          ? {
              title: info.title,
              artist: info.artist,
              album: info.album,
              artwork: artwork ? [{ src: artwork, sizes: '512x512', type: 'image/png' }] : [],
            }
          : { title: 'Practice timer', artist: 'next5' },
      );
    } catch {
      // No lock screen details.
    }
  };
  set();
  if (!info) return;
  try {
    // The bar (the ring on a watch) runs the length of the block.
    if (info.length > 0) {
      session.setPositionState?.({ duration: info.length, position: Math.min(info.elapsed, info.length), playbackRate: 1 });
    }
  } catch {
    // No progress bar.
  }
  const key = JSON.stringify(info.art);
  if (art?.key !== key) art = { key, url: drawArt(info.art).catch(() => undefined) };
  void art.url.then((url) => {
    if (url && turn === shown) set(url);
  });
}

/** What the lock screen, watch and headphone buttons do while the track plays. */
export interface TrackControls {
  play: () => void;
  pause: () => void;
  /** The watch's ⏭ button: on to the next drill. */
  next: () => void;
}

/** Hands the play, pause and next-track buttons to the run screen (null: let go of them). */
export function setTrackControls(controls: TrackControls | null): void {
  if (!('mediaSession' in navigator)) return;
  const handle = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
    try {
      navigator.mediaSession.setActionHandler(action, handler);
    } catch {
      // This phone doesn't offer that button.
    }
  };
  handle('play', controls && (() => controls.play()));
  handle(
    'pause',
    controls &&
      (() => {
        // Stop the sound at once; the clock pauses as soon as the app saves it.
        element?.pause();
        controls.pause();
      }),
  );
  handle('nexttrack', controls && (() => controls.next()));
}

/** Leaving the run screen: stop the track and clear the lock screen and its buttons. */
export function leaveTrack(): void {
  stopTrack();
  setTrackControls(null);
  try {
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
  } catch {
    // Nothing to clear.
  }
}

/**
 * One beep, or `count` of them: 2 to rotate stations, 3 at time up. Skipped
 * while the block's track is playing, since its beeps are already on it.
 */
export function beep(count = 1): void {
  if (!soundOn() || playingTrack) return;
  try {
    navigator.vibrate?.(count === 1 ? 200 : count === 2 ? [200, 120, 400] : [200, 120, 200, 120, 400]);
  } catch {
    // No vibration.
  }
  const { style, volume } = soundSettings();
  start(encodeWav(renderBeeps([{ at: 0, count }], style, volume)), `${count} beep${count === 1 ? '' : 's'}`, false);
}

/** Diagnostics: plays the chosen sound now, whether or not sound is switched on. */
export function testBeep(count = 1): void {
  const { style, volume } = soundSettings();
  stopTrack();
  start(encodeWav(renderBeeps([{ at: 0, count }], style, volume)), 'Test beep', false);
}

/**
 * Diagnostics: a track that beeps once after `seconds` and three times after
 * 5 more, as at one minute left and time up, to try with the phone locked.
 */
export function testLockedBeep(seconds = 10): void {
  const { style, volume } = soundSettings();
  stopTrack();
  const events = [
    { at: seconds * 1000, count: 1 },
    { at: (seconds + 5) * 1000 + beepsLength(style, 1) * 1000, count: 3 },
  ];
  start(encodeWav(renderBeeps(events, style, volume)), 'Locked test', false);
  minuteNotice = { kind: 'minute', title: 'Test: 1 minute left', body: 'This is how next5 warns you a drill is nearly over.', at: Date.now() + events[0]!.at };
  endNotice = { kind: 'timeUp', title: 'Test: time’s up', body: 'This is how next5 taps your watch.', at: Date.now() + events[1]!.at };
}
