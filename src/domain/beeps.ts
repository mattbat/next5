/**
 * Practice timer sounds (PR7c), as plain numbers: when the next beeps are due
 * and the audio samples for them. No browser APIs here, so it can be tested.
 *
 * The sound is rendered ahead of time as one audio track that is silent until
 * each beep. An iPhone keeps playing a track while the phone is locked, but
 * stops running the app's code, so this is the only way to beep when locked.
 */
import type { Practice } from '../data/types';
import { elapsedMs, remainingMs, rotationEnds } from './practice';

export type BeepStyle = 'beep' | 'whistle' | 'chime' | 'buzzer';
export type BeepVolume = 'soft' | 'medium' | 'loud';

export const BEEP_STYLES: { value: BeepStyle; label: string }[] = [
  { value: 'beep', label: 'Beep' },
  { value: 'whistle', label: 'Whistle' },
  { value: 'chime', label: 'Chime' },
  { value: 'buzzer', label: 'Buzzer' },
];

export const BEEP_VOLUMES: { value: BeepVolume; label: string }[] = [
  { value: 'soft', label: 'Soft' },
  { value: 'medium', label: 'Medium' },
  { value: 'loud', label: 'Loud' },
];

/** 8,000 samples a second, 8 bits: plenty for a beep, and a 20-minute track is under 10 MB. */
export const SAMPLE_RATE = 8000;

/** A beep (or several) due `at` ms from the start of the track. */
export interface BeepEvent {
  at: number;
  /** 1 at one minute left, 2 to rotate, 3 at time up. */
  count: number;
}

/**
 * The beeps still to come in the current block, in ms from `now`: one minute
 * left, each rotation, and time up. None while the clock is paused or over.
 */
export function beepPlan(practice: Pick<Practice, 'blocks' | 'current' | 'clock'>, now: number): BeepEvent[] {
  const block = practice.blocks[practice.current];
  if (!block || practice.clock.startedAt === null) return [];
  const remaining = remainingMs(practice, now);
  const elapsed = elapsedMs(practice.clock, now);
  const events: BeepEvent[] = [];
  if (block.minutes > 1 && remaining > 60_000) events.push({ at: remaining - 60_000, count: 1 });
  for (const end of rotationEnds(block).slice(0, -1)) {
    if (end > elapsed) events.push({ at: end - elapsed, count: 2 });
  }
  if (remaining > 0) events.push({ at: remaining, count: 3 });
  return events.sort((a, b) => a.at - b.at);
}

interface Voice {
  /** Seconds one beep lasts. */
  length: number;
  /** Seconds of quiet between beeps. */
  gap: number;
  /** The wave, -1 to 1, `t` seconds into beep `index` of `count`. */
  wave: (t: number, index: number, count: number) => number;
}

const TAU = 2 * Math.PI;
/** Fades in and out over `edge` seconds so the beep doesn't click. */
const envelope = (t: number, length: number, edge = 0.01) => Math.min(1, t / edge, (length - t) / edge);

const VOICES: Record<BeepStyle, Voice> = {
  // A plain tone; the last of several is higher, so "time up" stands out.
  beep: {
    length: 0.22,
    gap: 0.08,
    wave: (t, i, n) => Math.sin(TAU * (i === n - 1 && n > 1 ? 1320 : 880) * t) * envelope(t, 0.22),
  },
  // A referee's trill: a high note warbling 25 times a second.
  whistle: {
    length: 0.4,
    gap: 0.12,
    wave: (t) => Math.sin(TAU * 2400 * t + (150 / 25) * Math.sin(TAU * 25 * t)) * envelope(t, 0.4, 0.02),
  },
  // A bell: two notes that ring and fade.
  chime: {
    length: 0.6,
    gap: 0.05,
    wave: (t, i, n) => {
      const f = i === n - 1 && n > 1 ? 880 : 660;
      return (0.6 * Math.sin(TAU * f * t) + 0.4 * Math.sin(TAU * f * 2.01 * t)) * Math.exp(-5 * t) * envelope(t, 0.6, 0.005);
    },
  },
  // A scoreboard horn: a low, buzzy note (odd harmonics, kept under the 4 kHz limit).
  buzzer: {
    length: 0.45,
    gap: 0.1,
    wave: (t) => {
      let sum = 0;
      for (let h = 1; h * 310 < SAMPLE_RATE / 2; h += 2) sum += Math.sin(TAU * 310 * h * t) / h;
      return sum * envelope(t, 0.45);
    },
  },
};

const LOUDNESS: Record<BeepVolume, number> = { soft: 0.3, medium: 0.6, loud: 0.95 };

/** Seconds `count` beeps of this style take. */
export function beepsLength(style: BeepStyle, count: number): number {
  const v = VOICES[style];
  return count * v.length + (count - 1) * v.gap;
}

/**
 * The samples (8-bit, 128 is silence) for `events`, followed by half a
 * second of quiet. Beeps that overlap add up and are clipped.
 */
export function renderBeeps(events: BeepEvent[], style: BeepStyle, volume: BeepVolume, rate = SAMPLE_RATE): Uint8Array {
  const voice = VOICES[style];
  const peak = LOUDNESS[volume];
  const end = Math.max(0, ...events.map((e) => e.at / 1000 + beepsLength(style, e.count))) + 0.5;
  const mix = new Float32Array(Math.ceil(end * rate));
  const perBeep = Math.round(voice.length * rate);
  // Each style's wave is the same every time, so work it out once per beep of a group.
  for (const e of events) {
    for (let i = 0; i < e.count; i++) {
      const start = Math.round((e.at / 1000 + i * (voice.length + voice.gap)) * rate);
      for (let s = 0; s < perBeep && start + s < mix.length; s++) {
        mix[start + s]! += voice.wave(s / rate, i, e.count);
      }
    }
  }
  const out = new Uint8Array(mix.length);
  // Normalise each voice to its loudest point so every style plays at the same volume.
  let max = 0;
  for (let s = 0; s < perBeep; s++) max = Math.max(max, Math.abs(voice.wave(s / rate, 0, 1)));
  const scale = (peak * 127) / (max || 1);
  for (let s = 0; s < mix.length; s++) {
    out[s] = 128 + Math.max(-128, Math.min(127, Math.round(mix[s]! * scale)));
  }
  return out;
}

/** A WAV file (8-bit mono PCM) holding `samples`. */
export function encodeWav(samples: Uint8Array, rate = SAMPLE_RATE): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(44 + samples.length);
  const view = new DataView(out.buffer);
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true); // bytes per second
  view.setUint16(32, 1, true); // bytes per sample
  view.setUint16(34, 8, true); // bits per sample
  text(36, 'data');
  view.setUint32(40, samples.length, true);
  out.set(samples, 44);
  return out;
}
