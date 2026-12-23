// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { EMAIL_MAX_LENGTH } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { ApiError } from '../core/api.ts';
import { Field, SubmitButton } from '../components/ui.tsx';
import { asSentence, formatDate, useT } from '../i18n/index.ts';
import { prefs, resolveLang, updatePrefs } from '../prefs/prefs.ts';
import { navigate, useLocation } from '../core/router.ts';
import { login } from '../core/session.ts';
import { inActivity } from '../discord/activity.ts';
import { offerTour } from '../tour/tour.ts';
import { useStore } from '../core/store.ts';

/**
 * Where to go after signing in, from `?next=`: only a path on this site, never another origin (`//host`). A server
 * route (the Discord link) is loaded by the browser, the rest by the router.
 */
const nextPath = (search: string): string | null => {
  const next = new URLSearchParams(search).get('next');
  return next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : null;
};

export const AuthPage = ({ signup }: { signup: boolean }) => {
  const t = useT();
  const { search } = useLocation();
  const next = nextPath(search);
  const keep = next ? `?next=${encodeURIComponent(next)}` : '';
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [email, setEmail] = useState('');
  // Asked only after the password, for accounts with two-step verification on.
  const [needCode, setNeedCode] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { screenReader, lang } = useStore(prefs);

  // Switching between signing in and signing up keeps what was typed but not the other form's error.
  useEffect(() => setError(null), [signup]);

  const submit = async (event: Event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(
        username.trim(),
        password,
        signup,
        needCode && !signup ? code.trim() : undefined,
        signup ? { birthDate, email: email.trim(), lang: resolveLang(lang) } : undefined,
      );
      if (next?.startsWith('/api/') && !signup) window.location.assign(next);
      else {
        navigate(next && !next.startsWith('/api/') ? next : '/');
        // A new account is offered the tour of the site, unless it came from a link to something it wanted to do. It
        // shows once the email is confirmed, as nothing else does before.
        if (signup && !next && !inActivity) offerTour();
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'twoFactorRequired') setNeedCode(true);
      else if (err instanceof ApiError && err.code === 'accountSuspended') {
        // The server says until when and why, so the player knows what happened and that it can be contested.
        const until = typeof err.data.until === 'number' ? formatDate(t, err.data.until) : null;
        const reason = asSentence(typeof err.data.reason === 'string' ? err.data.reason : '');
        setError(`${until ? t.auth.suspended(until, reason) : t.auth.suspendedForever(reason)} ${t.auth.contest}`);
      } else setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const pitch = (
    <section class="ligungi-auth__pitch">
      <h1>{t.auth.pitchTitle}</h1>
      <p>{t.auth.pitchIntro}</p>
      <ul>
        {t.auth.pitchItems.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <p class="ligungi-auth__note">{t.auth.pitchNote}</p>
      <a href="/">{t.auth.playAnonymous}</a>
    </section>
  );

  return (
    <main class={`ligungi-page ligungi-auth${signup ? ' ligungi-auth--signup' : ''}`}>
      {/* First on the page, where a screen reader meets it before anything else, as on lichess. */}
      <p class="ligungi-auth__a11y">
        {screenReader ? t.blind.isOn : t.blind.authPrompt}{' '}
        <button type="button" class="ligungi-link-button" onClick={() => updatePrefs({ screenReader: !screenReader })}>
          {screenReader ? t.blind.turnOff : t.blind.turnOn}
        </button>
      </p>
      {pitch}
      <section class="ligungi-card ligungi-auth__card">
        <nav class="ligungi-segmented ligungi-auth__tabs" aria-label={t.auth.tabs}>
          <a href={`/login${keep}`} class={signup ? '' : 'active'} aria-current={signup ? undefined : 'page'}>
            {t.nav.signIn}
          </a>
          <a href={`/signup${keep}`} class={signup ? 'active' : ''} aria-current={signup ? 'page' : undefined}>
            {t.nav.signUp}
          </a>
        </nav>
        <form class="form3" onSubmit={submit}>
          <Field label={t.auth.username} htmlFor="auth-username" {...(signup ? { help: t.auth.usernameHelp } : {})}>
            <input
              id="auth-username"
              class="form-control"
              autoComplete="username"
              required
              minLength={3}
              maxLength={20}
              value={username}
              onInput={(e) => {
                setUsername((e.target as HTMLInputElement).value);
                setNeedCode(false);
                setCode('');
              }}
            />
          </Field>
          <Field label={t.auth.password} htmlFor="auth-password" {...(signup ? { help: t.auth.passwordHelp } : {})}>
            <input
              id="auth-password"
              type="password"
              class="form-control"
              autoComplete={signup ? 'new-password' : 'current-password'}
              required
              minLength={signup ? 8 : 1}
              value={password}
              onInput={(e) => setPassword((e.target as HTMLInputElement).value)}
            />
          </Field>
          {signup && (
            <Field label={t.auth.birthDate} htmlFor="auth-birth-date" help={t.auth.birthDateHelp}>
              <input
                id="auth-birth-date"
                type="date"
                class="form-control"
                autoComplete="bday"
                required
                min="1900-01-01"
                max={new Date().toISOString().slice(0, 10)}
                value={birthDate}
                onInput={(e) => setBirthDate((e.target as HTMLInputElement).value)}
              />
            </Field>
          )}
          {signup && (
            <Field label={t.email.label} htmlFor="auth-email" help={t.email.signupHelp}>
              <input
                id="auth-email"
                type="email"
                class="form-control"
                autoComplete="email"
                required
                maxLength={EMAIL_MAX_LENGTH}
                spellcheck={false}
                value={email}
                onInput={(e) => setEmail((e.target as HTMLInputElement).value)}
              />
            </Field>
          )}
          {needCode && !signup && (
            <Field label={t.auth.code} htmlFor="auth-code" help={t.auth.codeHelp}>
              <input
                id="auth-code"
                class="form-control ligungi-code-input"
                autoComplete="one-time-code"
                autoFocus
                required
                maxLength={16}
                spellcheck={false}
                value={code}
                onInput={(e) => setCode((e.target as HTMLInputElement).value)}
              />
            </Field>
          )}
          {error && <p class="error">{error}</p>}
          <SubmitButton disabled={busy}>{signup ? t.nav.signUp : t.nav.signIn}</SubmitButton>
        </form>
        {!signup && (
          <p class="ligungi-auth__forgot">
            <a href="/account/forgot">{t.email.forgot}</a>
          </p>
        )}
      </section>
    </main>
  );
};
