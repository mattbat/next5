import { useEffect, useState } from 'react';

/** True when this browser can keep the screen on (needs https, D7). */
export function wakeLockSupported(): boolean {
  return 'wakeLock' in navigator && window.isSecureContext !== false;
}

/** Shown when the phone can't or won't keep the screen on during practice (PR7). */
export const PRACTICE_SCREEN_MAY_LOCK =
  'This phone won’t let next5 keep the screen on, so it may lock during practice. To stop that, set Settings → Display & Brightness → Auto-Lock to Never.';

/** Last wake lock state, for Diagnostics. */
let lastStatus = 'not requested yet';
export function wakeLockStatus(): string {
  return lastStatus;
}

export interface WakeLockState {
  /** The screen is being kept on. */
  held: boolean;
  /** Keeping the screen on was wanted but isn't possible, so the phone may lock (B6). */
  failed: boolean;
}

/**
 * Keeps the screen on while `active` (D7, PR7). iOS releases the lock when the
 * app is hidden and can also drop it on notifications, system dialogs or audio
 * interruptions, so it re-acquires on visibility, focus, pageshow, unexpected
 * release while visible, and the next tap if it was dropped or refused.
 */
export function useWakeLock(active: boolean): WakeLockState {
  const [held, setHeld] = useState(false);
  const [refused, setRefused] = useState(false);
  const supported = wakeLockSupported();

  useEffect(() => {
    if (!active) return;
    if (!supported) {
      lastStatus = 'not available';
      return;
    }
    let sentinel: WakeLockSentinel | null = null;
    let inFlight = false;
    let cancelled = false;
    let acquiredAt = 0;

    const acquire = async () => {
      if (cancelled || inFlight || document.visibilityState !== 'visible') return;
      inFlight = true;
      try {
        const lock = await navigator.wakeLock.request('screen');
        if (cancelled) {
          void lock.release();
          return;
        }
        const prev = sentinel;
        sentinel = lock;
        if (prev && prev !== lock) void prev.release();
        acquiredAt = Date.now();
        lastStatus = `active (since ${new Date().toLocaleTimeString()})`;
        setHeld(true);
        setRefused(false);
        lock.addEventListener(
          'release',
          () => {
            if (sentinel === lock) sentinel = null;
            if (cancelled) return;
            setHeld(false);
            lastStatus = `released at ${new Date().toLocaleTimeString()}`;
            // Re-acquire once if the OS dropped the lock while visible (e.g. a
            // notification banner or audio change), unless it dropped at once.
            if (document.visibilityState === 'visible' && Date.now() - acquiredAt > 1000) {
              void acquire();
            }
          },
          { once: true },
        );
      } catch (e: unknown) {
        if (cancelled) return;
        setHeld(false);
        setRefused(true);
        const detail = e instanceof Error ? `${e.name}${e.message ? `: ${e.message}` : ''}` : String(e);
        lastStatus = `failed (${detail})`;
      } finally {
        inFlight = false;
      }
    };

    const onVisible = () => {
      if (document.visibilityState === 'visible') void acquire();
    };
    const ensureHeld = () => {
      if (!sentinel && document.visibilityState === 'visible') void acquire();
    };

    void acquire();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', ensureHeld);
    window.addEventListener('focus', ensureHeld);
    document.addEventListener('click', ensureHeld, { passive: true, capture: true });
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', ensureHeld);
      window.removeEventListener('focus', ensureHeld);
      document.removeEventListener('click', ensureHeld, { capture: true });
      const current = sentinel;
      sentinel = null;
      if (current) {
        lastStatus = 'released';
        void current.release();
      }
    };
  }, [active, supported]);

  return { held: active && held, failed: active && (!supported || refused) };
}
