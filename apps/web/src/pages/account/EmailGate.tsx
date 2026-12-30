// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { EMAIL_REQUIRED_FROM } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { accountEmail, loadSession, session } from '../../core/session.ts';
import { useStore } from '../../core/store.ts';
import { useSignOut } from '../../layout/useSignOut.ts';
import { useT } from '../../i18n/index.ts';
import { INFO_KINDS } from '../infoKinds.ts';
import { deadlineDate, EmailSettings } from './EmailSettings.tsx';

/**
 * Pages an account that must confirm its email still opens: its data and deletion, the links sent by email, signing in
 * and up, and the site's information pages (terms, privacy and so on). Every other page shows the email screen.
 */
const OPEN_PAGES = new RegExp(`^/(?:account/(?:data|verify|reset|forgot)|login|signup|${INFO_KINDS.join('|')})$`);

export const gatedPath = (path: string): boolean => !OPEN_PAGES.test(path);

/** Whether the signed-in account must confirm its email before using the site. */
export const useEmailGate = (): boolean => {
  const { user } = useStore(session);
  const email = useStore(accountEmail);
  return user !== null && email?.restricted === true;
};

/**
 * In place of a page while the account must confirm its email. The server refuses the actions anyway; this says why,
 * and offers what the account can do: confirm, send the link again, change the address, the data download and the
 * deletion of the account, and signing out.
 */
export const EmailGate = () => {
  const t = useT();
  const e = t.email;
  const state = useStore(accountEmail);
  const [still, setStill] = useState(false);
  const { busy, error, signOut } = useSignOut();

  // The link is often opened on another device or tab: the page asks again when it comes back into view.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') void loadSession().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, []);

  if (!state) return null;
  const check = async () => {
    const me = await loadSession().catch(() => null);
    setStill(me?.email?.restricted ?? true);
  };
  const isNew = state.requiredFrom !== EMAIL_REQUIRED_FROM && state.address !== null;
  return (
    <main class="ligungi-page ligungi-email-gate">
      <section class="ligungi-card ligungi-settings__card" aria-labelledby="email-gate-title">
        <h1 id="email-gate-title">{e.gateTitle}</h1>
        <p class="ligungi-email-gate__lead">{isNew ? e.gateNew(state.address!) : e.gateOld(deadlineDate(t, state.requiredFrom))}</p>
        <div class="ligungi-actions">
          <button type="button" class="button" onClick={() => void check()}>
            {e.gateCheck}
          </button>
        </div>
        <div aria-live="polite">{still && <p class="error">{e.gateStill}</p>}</div>
        <EmailSettings />
        <p class="ligungi-email-gate__meanwhile">{e.gateMeanwhile}</p>
        <div class="ligungi-actions">
          <button type="button" class="button button-empty" disabled={busy} onClick={() => void signOut()}>
            {e.signOut}
          </button>
        </div>
        <div aria-live="polite">{error && <p class="error">{error}</p>}</div>
      </section>
    </main>
  );
};

const INVITE_KEY = 'ligungi.emailInvite';

const dismissedInvite = (): boolean => {
  try {
    return sessionStorage.getItem(INVITE_KEY) === 'later';
  } catch {
    return false;
  }
};

/** The invitation itself, also shown on the design page: to add an email, or to confirm the one added, by `date`. */
export const EmailInviteCard = ({ added, date, onClose }: { added: boolean; date: string; onClose: () => void }) => {
  const e = useT().email;
  return (
    <section class="ligungi-card ligungi-live-strip ligungi-email-invite" aria-labelledby="email-invite-title">
      <span class="ligungi-live-strip__text">
        <strong id="email-invite-title">{added ? e.inviteConfirm(date) : e.inviteAdd(date)}</strong>
        <small class="ligungi-live-strip__deadline">{e.inviteText}</small>
      </span>
      <span class="ligungi-email-invite__actions">
        <a class="button" href="/account/security#email">
          {added ? e.inviteConfirmAction : e.inviteAction}
        </a>
        <button type="button" class="button button-empty" onClick={onClose}>
          {e.inviteClose}
        </button>
      </span>
    </section>
  );
};

/**
 * Before the date accounts must have a confirmed email, an account without one is invited to add it (or confirm the
 * one it added), on the home page and the account pages. Closed, it stays away until the browser's next session.
 */
export const EmailInvite = () => {
  const t = useT();
  const { user } = useStore(session);
  const state = useStore(accountEmail);
  const [hidden, setHidden] = useState(dismissedInvite);
  if (!user || !state || state.verified || state.restricted || hidden) return null;
  const close = () => {
    try {
      sessionStorage.setItem(INVITE_KEY, 'later');
    } catch {}
    setHidden(true);
  };
  return <EmailInviteCard added={state.address !== null} date={deadlineDate(t, state.requiredFrom)} onClose={close} />;
};
