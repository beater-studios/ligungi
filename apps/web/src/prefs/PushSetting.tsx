import { useState } from 'preact/hooks';
import { SettingRow, Toggle } from '../components/ui.tsx';
import { useStore } from '../core/store.ts';
import { session } from '../core/session.ts';
import { useT } from '../i18n/index.ts';
import { disablePush, enablePush, pushState } from '../push.ts';

/** Notifications with the site closed, for this device; hidden while unknown and where the server runs without them. */
export const PushSetting = () => {
  const s = useT().settings;
  const state = useStore(pushState);
  const { user } = useStore(session);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (state === 'loading' || state === 'unavailable') return null;
  const help = state === 'unsupported' ? s.pushUnsupported : state === 'denied' ? s.notificationsBlocked : !user ? s.pushSignIn : failed ? s.pushFailed : s.pushHelp;
  return (
    <SettingRow title={s.push} htmlFor="pref-push" help={help}>
      <Toggle
        id="pref-push"
        checked={state === 'on' && Boolean(user)}
        disabled={busy || !user || state === 'unsupported'}
        label={s.push}
        onChange={(on) => {
          setBusy(true);
          setFailed(false);
          void (on ? enablePush().then((done) => setFailed(!done && pushState.get() !== 'denied')) : disablePush()).finally(() => setBusy(false));
        }}
      />
    </SettingRow>
  );
};
