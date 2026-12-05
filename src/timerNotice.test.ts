import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askForNotices, noticeState, noticeStatus, postNotice, setNotices } from './timerNotice';

const showNotification = vi.fn(() => Promise.resolve());
let permission: NotificationPermission = 'default';

beforeEach(() => {
  localStorage.clear();
  permission = 'default';
  showNotification.mockClear();
  vi.stubGlobal('Notification', {
    get permission() {
      return permission;
    },
    requestPermission: vi.fn(() => {
      permission = 'granted';
      return Promise.resolve(permission);
    }),
  });
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { ready: Promise.resolve({ showNotification }) } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('time’s up notifications (PR7c)', () => {
  it('asks permission when turned on, and remembers', async () => {
    await setNotices(false);
    expect(noticeState()).toBe('off');
    expect(await askForNotices()).toBe('off');
    expect(Notification.requestPermission).not.toHaveBeenCalled();
    expect(await setNotices(true)).toBe('on');
    expect(localStorage.getItem('next5.notifyTimeUp')).toBe('on');
    expect(await setNotices(false)).toBe('off');
    expect(localStorage.getItem('next5.notifyTimeUp')).toBe('off');
  });

  it('is on by default, asking permission on the next tap', async () => {
    expect(noticeState()).toBe('ask');
    expect(await postNotice({ kind: 'minute', title: 'x', body: '', at: 0 }, 0)).toBe(false);
    expect(await askForNotices()).toBe('on');
    expect(Notification.requestPermission).toHaveBeenCalledTimes(1);
    expect(await askForNotices()).toBe('on');
    expect(Notification.requestPermission).toHaveBeenCalledTimes(1);
  });

  it('stays on by default if the phone won’t remember settings', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('private');
    });
    expect(noticeState()).toBe('ask');
    vi.restoreAllMocks();
  });

  it('says when iPhone Settings block them, or the browser can’t', async () => {
    permission = 'denied';
    expect(await setNotices(true)).toBe('blocked');
    vi.stubGlobal('Notification', undefined);
    expect(noticeState()).toBe('unsupported');
  });

  it('posts a notification that’s due, and skips one that’s late', async () => {
    await setNotices(true);
    const notice = { kind: 'timeUp' as const, title: 'Time’s up: Layups', body: 'Next: Shell drill · 8 min', at: 100_000 };
    expect(await postNotice(notice, 101_000)).toBe(true);
    expect(showNotification).toHaveBeenCalledWith('Time’s up: Layups', expect.objectContaining({ body: 'Next: Shell drill · 8 min', tag: 'next5-timeUp' }));
    expect(noticeStatus()).toMatch(/^time’s up sent at/);
    // The phone held the app back until it was unlocked a minute later.
    expect(await postNotice(notice, 160_000)).toBe(false);
    expect(noticeStatus()).toBe('time’s up skipped, 60 s late');
  });

  it('posts nothing while off', async () => {
    await setNotices(false);
    expect(await postNotice({ kind: 'minute', title: 'x', body: '', at: 0 }, 0)).toBe(false);
    expect(showNotification).not.toHaveBeenCalled();
  });

  it('says when posting fails', async () => {
    await setNotices(true);
    showNotification.mockImplementationOnce(() => Promise.reject(new Error('no')));
    expect(await postNotice({ kind: 'minute', title: 'x', body: '', at: 0 }, 0)).toBe(false);
    expect(noticeStatus()).toBe('1 minute left failed (no)');
  });
});
