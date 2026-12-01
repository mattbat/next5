/**
 * "1 minute left" and "Time's up" notifications for the practice timer
 * (PR7c), so an Apple Watch taps the wrist. A watch only vibrates for
 * notifications, and a web app with no server can't schedule one. But iPhone
 * briefly wakes the app when its timer track ends, just after the time-up
 * beeps, and sends it the track's progress while it plays; the app posts the
 * notifications then. With the phone locked, iPhone sends them to the watch.
 *
 * Needs the Home Screen app (iOS 16.4 or later) and permission, asked for
 * from a tap in Diagnostics.
 */

const NOTIFY_KEY = 'next5.notifyTimeUp';

/** What notifications can do on this phone. */
export type NoticeState = 'unsupported' | 'off' | 'on' | 'blocked';

function supported(): boolean {
  return typeof Notification !== 'undefined' && typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
}

function wanted(): boolean {
  try {
    return localStorage.getItem(NOTIFY_KEY) === 'on';
  } catch {
    return false;
  }
}

function remember(on: boolean): void {
  try {
    localStorage.setItem(NOTIFY_KEY, on ? 'on' : 'off');
  } catch {
    // Not remembered; it still applies now.
  }
}

export function noticeState(): NoticeState {
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return wanted() && Notification.permission === 'granted' ? 'on' : 'off';
}

/** Turns "time's up" notifications on or off; turning on asks permission, so call it from a tap. */
export async function setNotices(on: boolean): Promise<NoticeState> {
  if (!on || !supported()) {
    remember(false);
    return noticeState();
  }
  remember(true);
  try {
    if (Notification.permission === 'default') await Notification.requestPermission();
  } catch {
    // Older Safari: no permission prompt from here.
  }
  return noticeState();
}

const KIND: Record<Notice['kind'], string> = { minute: '1 minute left', timeUp: 'time’s up' };

let lastNotice = 'none yet';
/** What happened to the last notification, for Diagnostics. */
export function noticeStatus(): string {
  return lastNotice;
}

export interface Notice {
  /** "minute" or "timeUp": a new one replaces the last of its kind, not the other. */
  kind: 'minute' | 'timeUp';
  title: string;
  body: string;
  /** When it's due (ms since 1970). */
  at: number;
}

/**
 * Posts `notice`, if notifications are on and it's due now. Late by more than
 * 20 seconds (the phone held the app back until it was unlocked), it's left out.
 */
export async function postNotice(notice: Notice, now = Date.now()): Promise<boolean> {
  if (noticeState() !== 'on') return false;
  if (Math.abs(now - notice.at) > 20_000) {
    lastNotice = `${KIND[notice.kind]} skipped, ${Math.round((now - notice.at) / 1000)} s late`;
    return false;
  }
  try {
    const registration = await navigator.serviceWorker.ready;
    await registration.showNotification(notice.title, {
      body: notice.body,
      tag: `next5-${notice.kind}`,
      icon: `${import.meta.env.BASE_URL}pwa-192x192.png`,
    });
    lastNotice = `${KIND[notice.kind]} sent at ${new Date().toLocaleTimeString()}`;
    return true;
  } catch (e) {
    lastNotice = `${KIND[notice.kind]} failed (${e instanceof Error ? e.message : String(e)})`;
    return false;
  }
}
