// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AccountEmail } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../../core/api.ts';
import { accountEmail } from '../../core/session.ts';
import { useStore } from '../../core/store.ts';
import { EmailField, Field, SubmitButton, useEmailField, type EmailFieldTexts } from '../../components/ui.tsx';
import { useT, type Messages } from '../../i18n/index.ts';
import { prefs, resolveLang } from '../../prefs/prefs.ts';

/** The page's language: the emails the server sends from here are written in it. */
export const mailLang = (): string => resolveLang(prefs.get().lang);

/** What the email fields of the signup and of this form say: the server's own error, and the suggested fix. */
export const emailFieldTexts = (t: Messages): EmailFieldTexts => ({
  invalid: t.errors.invalidEmail,
  didYouMean: t.email.didYouMean,
  use: t.email.useSuggestion,
});

/** The day accounts must have a confirmed email, as the server counts it (in UTC), so it reads the same everywhere. */
export const deadlineDate = (t: Messages, ms: number): string =>
  new Date(ms).toLocaleDateString(t.locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/**
 * The account's email: the address and whether it is confirmed, sending the link again, and adding or changing the
 * address with the current password. On the security page and on the screen that asks to confirm the email.
 */
export const EmailSettings = () => {
  const t = useT();
  const e = t.email;
  const state = useStore(accountEmail);
  const address = useEmailField();
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .get<AccountEmail>('/api/account/email')
      .then((view) => accountEmail.set(view))
      .catch(() => undefined);
  }, []);

  const run = async (action: () => Promise<AccountEmail>, done: string): Promise<boolean> => {
    setBusy(true);
    setMessage(null);
    try {
      accountEmail.set(await action());
      setMessage({ ok: true, text: done });
      return true;
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event: Event) => {
    event.preventDefault();
    if (!address.ready()) return;
    const sent = await run(() => api.post<AccountEmail>('/api/account/email', { email: address.value.trim(), password, lang: mailLang() }), e.changed);
    if (sent) {
      address.reset();
      setPassword('');
    }
  };
  const resend = () => void run(() => api.post<AccountEmail>('/api/account/email/resend', { lang: mailLang() }), e.resent);

  const cancel = () => void run(() => api.delete<AccountEmail>('/api/account/email/pending'), e.changeCanceled);

  if (!state) return null;
  const waiting = state.pending ?? (state.verified ? null : state.address);
  return (
    <div class="ligungi-email">
      <p>{e.text}</p>
      {state.address ? (
        <p class="ligungi-email__current">
          <strong>{state.address}</strong>
          <span class={`ligungi-email__status${state.verified ? ' is-confirmed' : ''}`}>{state.verified ? e.confirmed : e.unconfirmed}</span>
        </p>
      ) : (
        <p class="ligungi-email__current">{e.none}</p>
      )}
      {waiting && (
        <div class="ligungi-email__waiting">
          <p>{state.pending ? e.pending(state.pending) : e.sentTo(waiting)}</p>
          <button type="button" class="button button-empty" disabled={busy} onClick={resend}>
            {e.resend}
          </button>
          {state.pending && (
            <button type="button" class="button button-empty button-red" disabled={busy} onClick={cancel}>
              {e.cancelChange}
            </button>
          )}
        </div>
      )}
      <form class="form3" onSubmit={submit}>
        <EmailField id="email-address" label={state.address ? e.newAddress : e.label} state={address} texts={emailFieldTexts(t)} />
        <Field label={e.password} htmlFor="email-password">
          <input
            id="email-password"
            type="password"
            class="form-control"
            autoComplete="current-password"
            required
            maxLength={200}
            value={password}
            onInput={(event) => setPassword((event.target as HTMLInputElement).value)}
          />
        </Field>
        <div aria-live="polite">{message && <p class={message.ok ? 'ligungi-success' : 'error'}>{message.text}</p>}</div>
        <SubmitButton disabled={busy}>{state.address ? e.change : e.add}</SubmitButton>
      </form>
    </div>
  );
};
