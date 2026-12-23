// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AccountEmail } from '@ligungi/protocol';
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { useLocation } from '../core/router.ts';
import { accountEmail, loadSession, session } from '../core/session.ts';
import { useStore } from '../core/store.ts';
import { Field, SubmitButton } from '../components/ui.tsx';
import { useT } from '../i18n/index.ts';
import { mailLang } from './account/EmailSettings.tsx';

/**
 * The token of a link sent by email, read once from the address. It then leaves the address bar and the history, so
 * it is not kept, shared with the page or sent on as a referrer.
 */
const useToken = (): string => {
  const { search } = useLocation();
  const [token] = useState(() => new URLSearchParams(search).get('token') ?? '');
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('token')) window.history.replaceState(window.history.state, '', window.location.pathname);
  }, []);
  return token;
};

const Card = ({ title, children }: { title: string; children: ComponentChildren }) => (
  <main class="ligungi-page ligungi-auth ligungi-auth--single">
    <section class="ligungi-card ligungi-auth__card" aria-labelledby="email-page-title">
      <h1 id="email-page-title" class="ligungi-auth__title">
        {title}
      </h1>
      {children}
    </section>
  </main>
);

/** "Forgot password": a link by email, asked by username or email. The answer is the same whether the account exists or not. */
export const ForgotPage = () => {
  const t = useT();
  const e = t.email;
  const [login, setLogin] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: Event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/account/password/forgot', { login: login.trim(), lang: mailLang() });
      setSent(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={e.forgotTitle}>
      {sent ? (
        <p class="ligungi-success" role="status">
          {e.forgotSent}
        </p>
      ) : (
        <form class="form3" onSubmit={submit}>
          <p>{e.forgotText}</p>
          <Field label={e.forgotLogin} htmlFor="forgot-login">
            <input
              id="forgot-login"
              class="form-control"
              autoComplete="username"
              required
              maxLength={254}
              spellcheck={false}
              value={login}
              onInput={(event) => setLogin((event.target as HTMLInputElement).value)}
            />
          </Field>
          {error && <p class="error">{error}</p>}
          <SubmitButton disabled={busy}>{e.forgotSend}</SubmitButton>
        </form>
      )}
      <p class="ligungi-auth__forgot">
        <a href="/login">{t.nav.signIn}</a>
      </p>
    </Card>
  );
};

/** The page a password reset link opens: a new password, once the link is known to work. */
export const ResetPage = () => {
  const t = useT();
  const e = t.email;
  const token = useToken();
  const [valid, setValid] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .post('/api/account/password/reset/check', { token })
      .then(() => setValid(true))
      .catch((err: Error) => {
        setValid(false);
        setError(err.message);
      });
  }, [token]);

  const submit = async (event: Event) => {
    event.preventDefault();
    if (password !== confirm) return setError(t.account.mismatch);
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/account/password/reset', { token, password });
      setDone(true);
      // This browser was signed out too if it was signed in to the account.
      void loadSession().catch(() => undefined);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const passwordInput = (id: string, value: string, set: (value: string) => void) => (
    <input
      id={id}
      type="password"
      class="form-control"
      autoComplete="new-password"
      required
      minLength={8}
      maxLength={200}
      value={value}
      onInput={(event) => set((event.target as HTMLInputElement).value)}
    />
  );

  return (
    <Card title={e.resetTitle}>
      {done ? (
        <>
          <p class="ligungi-success" role="status">
            {e.resetDone}
          </p>
          <a class="button" href="/login">
            {t.nav.signIn}
          </a>
        </>
      ) : valid === null ? (
        <p class="ligungi-notice">{e.checking}</p>
      ) : !valid ? (
        <>
          <p class="error">{error}</p>
          <a class="button" href="/account/forgot">
            {e.resetAgain}
          </a>
        </>
      ) : (
        <form class="form3" onSubmit={submit}>
          <p>{e.resetText}</p>
          <Field label={e.resetPassword} htmlFor="reset-password" help={t.auth.passwordHelp}>
            {passwordInput('reset-password', password, setPassword)}
          </Field>
          <Field label={e.resetConfirm} htmlFor="reset-confirm">
            {passwordInput('reset-confirm', confirm, setConfirm)}
          </Field>
          {error && <p class="error">{error}</p>}
          <SubmitButton disabled={busy}>{e.resetSave}</SubmitButton>
        </form>
      )}
    </Card>
  );
};

/**
 * The page a confirmation link opens: it confirms the address at once. The link may be opened in another browser, signed
 * in or not, which stays as it was; the browser of the account learns it from the answer.
 */
export const VerifyPage = () => {
  const t = useT();
  const e = t.email;
  const token = useToken();
  const { user } = useStore(session);
  const [result, setResult] = useState<{ ok: true } | { ok: false; error: string } | null>(null);

  useEffect(() => {
    api
      .post<{ ok: true; email: AccountEmail | null }>('/api/account/email/verify', { token })
      .then((answer) => {
        if (answer.email) accountEmail.set(answer.email);
        setResult({ ok: true });
      })
      .catch((err: Error) => setResult({ ok: false, error: err.message }));
  }, [token]);

  return (
    <Card title={e.verifyTitle}>
      {result === null ? (
        <p class="ligungi-notice">{e.checking}</p>
      ) : result.ok ? (
        <>
          <p class="ligungi-success" role="status">
            {e.verified}
          </p>
          <a class="button" href="/">
            {e.verifiedHome}
          </a>
        </>
      ) : (
        <>
          <p class="error">{result.error}</p>
          {user && (
            <a class="button" href="/account/security#email">
              {e.verifySettings}
            </a>
          )}
        </>
      )}
    </Card>
  );
};
