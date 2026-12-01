import { useState } from 'react';
import { BEEP_STYLES, BEEP_VOLUMES } from '../domain/beeps';
import { setSoundSettings, soundSettings, type SoundSettings as Settings } from '../practiceSound';
import { paths } from '../router';
import { noticeState, setNotices } from '../timerNotice';
import { Section, Segmented } from './ui';

/** Settings → Practice timer (PR7c): the beep's sound and volume, beeping when locked, and watch taps. */
export function SoundSettings() {
  const [settings, setSettings] = useState(soundSettings);
  const [notices, setNoticeState] = useState(noticeState);
  const change = (c: Partial<Settings>) => {
    setSoundSettings(c);
    setSettings(soundSettings());
  };

  return (
    <Section title="Practice timer">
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
        Beeps play even on silent. When locked, the drill shows on your lock screen and watch, and your music pauses.
        {notices === 'blocked' && ' To tap your watch, allow notifications for next5 in iPhone Settings.'}
        {notices === 'unsupported' && ' To tap your watch, open next5 from its Home Screen icon.'}{' '}
        <a href={paths.diagnostics()}>Test the beep</a>
      </p>
    </Section>
  );
}
