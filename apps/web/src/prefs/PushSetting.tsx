// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from 'preact/hooks';
import { SettingRow, Toggle } from '../components/ui.tsx';
import { useStore } from '../core/store.ts';
import { session } from '../core/session.ts';
import { useT } from '../i18n/index.ts';
import { disablePush, enablePush, pushState, type PushResult } from '../push.ts';

/** Notifications with the site closed, for this device; hidden while unknown and where the server runs without them. */
export const PushSetting = () => {
  const s = useT().settings;
  const state = useStore(pushState);
  const { user } = useStore(session);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PushResult | null>(null);
  if (state === 'loading' || state === 'unavailable') return null;
  // Brave says so on `navigator.brave`; its push service is the one setting the player can fix.
  const brave = typeof navigator !== 'undefined' && 'brave' in navigator;
  const problem = result === 'noService' ? (brave ? s.pushNoServiceBrave : s.pushNoService) : result === 'failed' ? s.pushFailed : null;
  const help = state === 'unsupported' ? s.pushUnsupported : state === 'denied' ? s.notificationsBlocked : !user ? s.pushSignIn : (problem ?? s.pushHelp);
  return (
    <SettingRow title={s.push} htmlFor="pref-push" help={help}>
      <Toggle
        id="pref-push"
        checked={state === 'on' && Boolean(user)}
        disabled={busy || !user || state === 'unsupported'}
        label={s.push}
        onChange={(on) => {
          setBusy(true);
          setResult(null);
          void (on ? enablePush().then(setResult) : disablePush()).finally(() => setBusy(false));
        }}
      />
    </SettingRow>
  );
};
