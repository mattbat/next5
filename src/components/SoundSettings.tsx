import { useState } from 'react';
import { BEEP_STYLES } from '../domain/beeps';
import { setSoundSettings, soundSettings, testBeep, testLockedBeep, type SoundSettings as Settings } from '../practiceSound';
import { noticeState, setNotices } from '../timerNotice';
import { Section, Segmented } from './ui';

/**
 * Settings → Practice timer (PR7c): the beep's sound, beeping when locked,
 * watch taps, and tests so a coach can check it all works on their phone.
 * How loud is the phone's own volume.
 */
export function SoundSettings() {
  const [settings, setSettings] = useState(soundSettings);
  const [notices, setNoticeState] = useState(noticeState);
  const [note, setNote] = useState<string | null>(null);
  const change = (c: Partial<Settings>) => {
    setSoundSettings(c);
    setSettings(soundSettings());
  };

  return (
    <Section title="Practice timer">
      <div className="sound-check">
        <Segmented label="Sound" value={settings.style} onChange={(style) => change({ style })} options={BEEP_STYLES} />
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
            checked={notices === 'on' || notices === 'ask'}
            disabled={notices === 'blocked'}
            onChange={(e) => void setNotices(e.target.checked).then(setNoticeState)}
          />
          <span className="switch" aria-hidden />
        </label>
      )}
      <p className="hint">
        Beeps play even on silent, as loud as your phone’s volume. When locked, the drill shows on your lock screen and
        watch, and your music pauses.
        {notices === 'ask' && ' next5 will ask to send notifications when you start a practice.'}
        {notices === 'blocked' && ' To tap your watch, allow notifications for next5 in iPhone Settings.'}
        {notices === 'unsupported' && ' To tap your watch, open next5 from its Home Screen icon.'}
      </p>
      <div className="sound-check-buttons">
        <button
          type="button"
          className="btn secondary"
          onClick={() => {
            testBeep(3);
            setNote(null);
          }}
        >
          Test beep
        </button>
        <button
          type="button"
          className="btn secondary"
          onClick={() => {
            testLockedBeep(10);
            setNote(
              `Lock your phone now. One beep in 10 seconds, then three more 5 seconds later${notices === 'on' ? ', each with a tap on your watch' : ''}.`,
            );
          }}
        >
          Test locked
        </button>
      </div>
      {note && (
        <p className="notice" role="status">
          {note}
        </p>
      )}
    </Section>
  );
}
