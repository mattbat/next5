import { useEffect, useState } from 'react';
import { BETA } from '../beta';
import { Section, Segmented, TopBar } from '../components/ui';
import { BEEP_STYLES, BEEP_VOLUMES } from '../domain/beeps';
import { lastError } from '../errorLog';
import { setSoundSettings, soundSettings, soundStatus, testBeep, testLockedBeep, type SoundSettings } from '../practiceSound';
import { paths } from '../router';
import { noticeState, noticeStatus, setNotices, type NoticeState } from '../timerNotice';
import { appHeight, isStandalone } from '../viewport';

function safeAreaInsets() {
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.appendChild(probe);
  const s = getComputedStyle(probe);
  const insets = `${s.paddingTop} / ${s.paddingRight} / ${s.paddingBottom} / ${s.paddingLeft}`;
  probe.remove();
  return insets;
}

function measure(css: string): number {
  const probe = document.createElement('div');
  probe.style.cssText = `position:fixed;visibility:hidden;width:1px;${css}`;
  document.body.appendChild(probe);
  const height = Math.round(probe.getBoundingClientRect().height);
  probe.remove();
  return height;
}

/** The last unexpected error, and whether the error banner showed it. */
function describeLastError(): string {
  const e = lastError();
  if (!e) return 'none';
  const when = new Date(e.at).toLocaleString();
  return `${e.message} (from ${e.source}, ${e.shown ? 'shown' : 'not shown'}, ${when})`;
}

const NOTICE_LABEL: Record<NoticeState, string> = {
  unsupported: 'not available (needs the Home Screen app, iOS 16.4+)',
  off: 'off',
  on: 'on',
  blocked: 'blocked in iPhone Settings',
};

function audioSession(): string {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  return session ? `available, ${session.type}` : 'not available (sound still plays as media)';
}

/** Practice timer sound (PR7c): which sound, how loud, whether it plays when locked, and a test. */
function SoundCheck({ onPlayed }: { onPlayed: () => void }) {
  const [settings, setSettings] = useState(soundSettings);
  const [note, setNote] = useState<string | null>(null);
  const [notices, setNoticeState] = useState(noticeState);
  const change = (c: Partial<SoundSettings>) => {
    setSoundSettings(c);
    setSettings(soundSettings());
  };
  // The result of play() comes a moment later.
  const played = () => window.setTimeout(onPlayed, 500);

  return (
    <Section title="Practice timer sound">
      <div className="sound-check">
        <Segmented label="Sound" value={settings.style} onChange={(style) => change({ style })} options={BEEP_STYLES} />
        <Segmented label="Volume" value={settings.volume} onChange={(volume) => change({ volume })} options={BEEP_VOLUMES} />
      </div>
      <label className="toggle-label">
        <span>Beep when the phone is locked</span>
        <input type="checkbox" role="switch" checked={settings.whenLocked} onChange={(e) => change({ whenLocked: e.target.checked })} />
        <span className="switch" aria-hidden />
      </label>
      {notices !== 'unsupported' && (
        <label className="toggle-label">
          <span>Tap my Apple Watch at 1 minute left and time’s up</span>
          <input
            type="checkbox"
            role="switch"
            checked={notices === 'on'}
            disabled={notices === 'blocked'}
            onChange={(e) => void setNotices(e.target.checked).then(setNoticeState)}
          />
          <span className="switch" aria-hidden />
        </label>
      )}
      <p className="hint">
        {notices === 'blocked'
          ? 'Notifications for next5 are off in iPhone Settings → Notifications. Turn them on there to tap your watch. '
          : notices === 'unsupported'
            ? 'To tap your Apple Watch at 1 minute left and time’s up, open next5 from its Home Screen icon (iOS 16.4 or later). '
            : 'A watch only taps for notifications, so with this on, next5 sends one with the 1-minute beep and one when the time-up beeps finish. They reach the watch while the phone is locked. '}
        Plays through the phone’s media volume, so it beeps even with the silent switch on. To beep when locked, the
        practice screen plays the drill as one silent track with the beeps in it: it shows on the lock screen as
        “Practice timer” and pauses music from other apps. Turn it off to keep your music playing; it then beeps only
        while next5 is open.
      </p>
      <div className="sound-check-buttons">
        <button
          type="button"
          className="btn secondary"
          onClick={() => {
            testBeep(1);
            setNote(null);
            played();
          }}
        >
          Play 1 beep
        </button>
        <button
          type="button"
          className="btn secondary"
          onClick={() => {
            testBeep(3);
            setNote(null);
            played();
          }}
        >
          Play 3 beeps
        </button>
      </div>
      <button
        type="button"
        className="btn secondary wide"
        onClick={() => {
          testLockedBeep(10);
          setNote(
            `Lock the phone now. One beep in 10 seconds, then three beeps 5 seconds later${notices === 'on' ? ', each with a notification on your watch' : ''}.`,
          );
          played();
        }}
      >
        Test with the phone locked
      </button>
      {note && (
        <p className="notice" role="status">
          {note}
        </p>
      )}
    </Section>
  );
}

function readings(): [string, string][] {
  return [
    ['Version', `${__APP_VERSION__} (${__COMMIT__})`],
    ['Build', __BUILD_TIME__],
    ['Channel', BETA ? `beta, from ${BETA.branch}` : 'release'],
    ['Last error', describeLastError()],
    ['Running as app (Home Screen)', isStandalone() ? 'yes' : 'no'],
    ['Secure page (https)', window.isSecureContext ? 'yes' : 'no'],
    ['Screen size', `${window.screen.width} × ${window.screen.height}`],
    ['Window size (inner)', `${window.innerWidth} × ${window.innerHeight}`],
    ['Visual viewport height', String(Math.round(window.visualViewport?.height ?? 0))],
    ['100vh / 100dvh / 100svh / 100lvh', ['100vh', '100dvh', '100svh', '100lvh'].map((u) => measure(`height:${u}`)).join(' / ')],
    ['Fixed inset 0 height', String(measure('top:0;bottom:0'))],
    ['App height used', `${appHeight()}`],
    ['Safe areas (top / right / bottom / left)', safeAreaInsets()],
    ['Device pixel ratio', String(window.devicePixelRatio)],
    ['Screen wake lock available', 'wakeLock' in navigator ? 'yes' : 'no'],
    ['Audio session (plays on silent)', audioSession()],
    ['Last sound', soundStatus()],
    ['Watch notifications', `${NOTICE_LABEL[noticeState()]}; last: ${noticeStatus()}`],
    ['User agent', navigator.userAgent],
  ];
}

/** Hidden page (#/diagnostics): the timer sound and its test (PR7c), and what the phone reports, for troubleshooting. */
export function DiagnosticsScreen() {
  const [rows, setRows] = useState(readings);
  useEffect(() => {
    const update = () => setRows(readings());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  return (
    <main className="screen">
      <TopBar title="Diagnostics" back={paths.settings()} />
      <SoundCheck onPlayed={() => setRows(readings())} />
      <Section title="This device">
        <ul className="list">
          {rows.map(([label, value]) => (
            <li key={label} className="list-item static diag">
              <span className="list-title">{label}</span>
              <span className="list-meta">{value}</span>
            </li>
          ))}
        </ul>
      </Section>
    </main>
  );
}
