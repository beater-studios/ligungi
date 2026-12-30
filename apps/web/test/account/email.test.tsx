// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { EMAIL_REQUIRED_FROM } from '@ligungi/protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { click, find, findAll, leave, openSite, pageText, resetSite, server, submit, type } from '../support/site.tsx';
import { accountEmail, ALICE, me } from '../support/fixtures.ts';
import { failure } from '../support/server.ts';

const { accountEmail: emailStore, session } = await import('../../src/core/session.ts');
const { updatePrefs } = await import('../../src/prefs/prefs.ts');
const { loadAllLanguages } = await import('../../src/i18n/messages.ts');

beforeEach(resetSite);

/** A new account, waiting for the confirmation of the address it gave at signup. */
const waiting = accountEmail(ALICE, { verified: false, requiredFrom: Date.UTC(2026, 11, 22), restricted: true });
/** An account from before emails were asked, without one, past the date. */
const without = accountEmail(ALICE, { address: null, verified: false, restricted: true });
/** The same account before the date. */
const invited = accountEmail(ALICE, { address: null, verified: false, restricted: false });

const button = (text: string): HTMLElement => {
  const found = findAll<HTMLElement>('button, a').find((element) => element.textContent?.trim() === text);
  if (!found) throw new Error(`No button "${text}"`);
  return found;
};

describe('the screen asking to confirm the email', () => {
  it('stands in for every page of an account that must confirm its email, but not for its data and the information pages', async () => {
    server.get('/api/account/email', waiting);
    await openSite('/', { account: ALICE, email: waiting });
    expect(find('h1').textContent).toBe('Confirm your email');
    expect(pageText()).toContain('we sent a link to alice@example.com');
    expect(document.querySelector('.ligungi-home')).toBeNull();
    expect(find<HTMLAnchorElement>('.ligungi-email-gate__meanwhile a').getAttribute('href')).toBe('/account/data');

    await openSite('/account/data', { account: ALICE, email: waiting });
    expect(pageText()).toContain('Download');
    await openSite('/privacy', { account: ALICE, email: waiting });
    expect(document.querySelector('.ligungi-email-gate')).toBeNull();
  });

  it('sends the link again in the page language and opens the site once the email is confirmed', async () => {
    server.get('/api/account/email', waiting).post('/api/account/email/resend', waiting);
    await openSite('/', { account: ALICE, email: waiting });
    await click(button('Send the link again'));
    expect(server.callsTo('/api/account/email/resend', 'POST')[0]?.body).toEqual({ lang: 'en' });
    expect(pageText()).toContain('Sent. Check your inbox');

    server.post('/api/account/email/resend', failure(429, 'emailCooldown'));
    await click(button('Send the link again'));
    expect(pageText()).toContain('An email was just sent. Wait two minutes');

    // Not confirmed yet: the screen says so.
    server.get('/api/me', me(ALICE, { email: waiting }));
    await click(button('I confirmed it'));
    expect(pageText()).toContain('Not confirmed yet.');

    server.get('/api/me', me(ALICE, { email: accountEmail(ALICE) }));
    await click(button('I confirmed it'));
    expect(document.querySelector('.ligungi-email-gate')).toBeNull();
    expect(document.querySelector('.ligungi-home')).not.toBeNull();
  });

  it('asks an older account without an email to add one, with the date, and signs out', async () => {
    server.get('/api/account/email', without).post('/api/account/email', { ...without, address: 'alice@example.org', restricted: true });
    await openSite('/arena', { account: ALICE, email: without });
    expect(pageText()).toContain('Since February 1, 2027, accounts need a confirmed email.');
    expect(pageText()).toContain('Your account has no email yet.');
    await type(find<HTMLInputElement>('#email-address'), ' alice@example.org ');
    await type(find<HTMLInputElement>('#email-password'), 'correct horse');
    await submit(find('.ligungi-email form'));
    expect(server.callsTo('/api/account/email', 'POST')[0]?.body).toEqual({ email: 'alice@example.org', password: 'correct horse', lang: 'en' });
    expect(pageText()).toContain('We sent a link to alice@example.org.');

    server.post('/api/logout', { user: null });
    await click(button('Sign out'));
    expect(session.get().user).toBeNull();
    expect(emailStore.get()).toBeNull();
  });

  it('speaks the player language', async () => {
    await loadAllLanguages();
    updatePrefs({ lang: 'pt' });
    server.get('/api/account/email', without);
    await openSite('/', { account: ALICE, email: without });
    expect(find('h1').textContent).toBe('Confirme seu e-mail');
    expect(pageText()).toContain('Desde 1 de fevereiro de 2027');
  });
});

describe('the invitation to add an email', () => {
  it('shows on the home page before the date, and waits for the next session once closed', async () => {
    await openSite('/', { account: ALICE, email: invited });
    expect(find('.ligungi-email-invite').textContent).toContain('Add an email to your account by February 1, 2027');
    expect(find<HTMLAnchorElement>('.ligungi-email-invite a').getAttribute('href')).toBe('/account/security#email');
    await click(button('Remind me later'));
    expect(document.querySelector('.ligungi-email-invite')).toBeNull();
    await openSite('/account', { account: ALICE, email: invited });
    expect(document.querySelector('.ligungi-email-invite')).toBeNull();
  });

  it('asks to confirm an address added but not confirmed, on the account page too', async () => {
    await openSite('/account', { account: ALICE, email: { ...invited, address: 'alice@example.com' } });
    expect(find('.ligungi-email-invite').textContent).toContain('Confirm your email by February 1, 2027');
  });

  it('is not shown with a confirmed email, nor without an account', async () => {
    await openSite('/', { account: ALICE });
    expect(document.querySelector('.ligungi-email-invite')).toBeNull();
    await openSite('/');
    expect(document.querySelector('.ligungi-email-invite')).toBeNull();
  });
});

describe('the email settings', () => {
  it('shows the confirmed address and changes it with the password, keeping it until the new one is confirmed', async () => {
    const confirmed = accountEmail(ALICE);
    server.get('/api/account/email', confirmed).post('/api/account/email', { ...confirmed, pending: 'new@example.com' });
    await openSite('/account/security', { account: ALICE });
    const section = find('#email');
    expect(section.textContent).toContain('alice@example.com');
    expect(section.textContent).toContain('Confirmed');
    expect(find('label[for="email-address"]').textContent).toBe('New email');
    await type(find<HTMLInputElement>('#email-address'), 'new@example.com');
    await type(find<HTMLInputElement>('#email-password'), 'correct horse');
    await submit(find('#email form'));
    expect(section.textContent).toContain('Waiting for confirmation: new@example.com.');
    expect(section.textContent).toContain('Sent. Open the link in the email');
    expect(find<HTMLInputElement>('#email-password').value).toBe('');
  });

  it('cancels a change waiting for confirmation', async () => {
    const confirmed = accountEmail(ALICE);
    server.get('/api/account/email', { ...confirmed, pending: 'new@example.com' }).delete('/api/account/email/pending', confirmed);
    await openSite('/account/security', { account: ALICE });
    await click(button('Cancel the change'));
    expect(server.callsTo('/api/account/email/pending', 'DELETE')).toHaveLength(1);
    expect(find('#email').textContent).toContain('The link we sent there no longer works.');
    expect(find('#email').textContent).not.toContain('Waiting for confirmation: new@example.com.');
  });

  it('says what went wrong', async () => {
    server.get('/api/account/email', accountEmail(ALICE)).post('/api/account/email', failure(401, 'wrongPassword'));
    await openSite('/account/security', { account: ALICE });
    await type(find<HTMLInputElement>('#email-address'), 'new@example.com');
    await type(find<HTMLInputElement>('#email-password'), 'wrong');
    await submit(find('#email form'));
    expect(find('#email').textContent).toContain('Current password is incorrect.');
  });

  it('checks the new address by the server rule and suggests a fix for a mistyped domain, as at signup', async () => {
    const confirmed = accountEmail(ALICE);
    server.get('/api/account/email', confirmed).post('/api/account/email', { ...confirmed, pending: 'alice@outlook.com' });
    await openSite('/account/security', { account: ALICE });
    const field = find<HTMLInputElement>('#email-address');
    await type(field, 'alice@outlook');
    await leave(field);
    expect(find('#email-address-error').textContent).toBe('Enter a valid email address.');
    await type(find<HTMLInputElement>('#email-password'), 'correct horse');
    await submit(find('#email form'));
    expect(server.callsTo('/api/account/email', 'POST')).toHaveLength(0);

    await type(field, 'alice@outlok.com');
    expect(document.querySelector('#email-address-error')).toBeNull();
    await leave(field);
    expect(find('#email .ligungi-email-field__fix').textContent).toBe('Did you mean alice@outlook.com?');
    await click(find('#email .ligungi-email-field__fix button'));
    expect(field.value).toBe('alice@outlook.com');
    await submit(find('#email form'));
    expect(server.callsTo('/api/account/email', 'POST')[0]?.body).toMatchObject({ email: 'alice@outlook.com' });
    // The form starts over once sent.
    expect(field.value).toBe('');
    await leave(field);
    expect(document.querySelector('#email-address-error')).toBeNull();
  });

  it("says the server's answer when the domain does not receive emails", async () => {
    server.get('/api/account/email', accountEmail(ALICE)).post('/api/account/email', failure(400, 'emailDomain'));
    await openSite('/account/security', { account: ALICE });
    await type(find<HTMLInputElement>('#email-address'), 'alice@nomail.example');
    await type(find<HTMLInputElement>('#email-password'), 'correct horse');
    await submit(find('#email form'));
    expect(find('#email').textContent).toContain('That email domain does not receive emails. Check the address.');
  });
});

describe('a forgotten password', () => {
  it('is linked from the sign-in form and asks for the link by username or email', async () => {
    await openSite('/login');
    expect(find<HTMLAnchorElement>('.ligungi-auth__forgot a').getAttribute('href')).toBe('/account/forgot');
    server.post('/api/account/password/forgot', { ok: true });
    await openSite('/account/forgot');
    expect(find('h1').textContent).toBe('Reset your password');
    await type(find<HTMLInputElement>('#forgot-login'), ' alice ');
    await submit(find('form'));
    expect(server.callsTo('/api/account/password/forgot', 'POST')[0]?.body).toEqual({ login: 'alice', lang: 'en' });
    expect(pageText()).toContain('If an account with a confirmed email matches, the link is on its way');
  });

  it('takes a new password from the link, then sends the player to sign in', async () => {
    const token = 'a'.repeat(43);
    server.post('/api/account/password/reset/check', { ok: true }).post('/api/account/password/reset', { ok: true });
    await openSite(`/account/reset?token=${token}`);
    // The token leaves the address bar at once.
    expect(window.location.search).toBe('');
    await type(find<HTMLInputElement>('#reset-password'), 'new horse 1');
    await type(find<HTMLInputElement>('#reset-confirm'), 'new horse 2');
    await submit(find('form'));
    expect(pageText()).toContain('The new passwords do not match.');
    await type(find<HTMLInputElement>('#reset-confirm'), 'new horse 1');
    await submit(find('form'));
    expect(server.callsTo('/api/account/password/reset', 'POST')[0]?.body).toEqual({ token, password: 'new horse 1' });
    expect(pageText()).toContain('Password changed. Sign in with the new one.');
  });

  it('says when the link no longer works, and offers a new one', async () => {
    server.post('/api/account/password/reset/check', failure(400, 'invalidToken'));
    await openSite('/account/reset?token=expired');
    expect(pageText()).toContain('This link is invalid, expired or was already used.');
    expect(button('Ask for a new link').getAttribute('href')).toBe('/account/forgot');
    expect(document.querySelector('#reset-password')).toBeNull();
  });
});

describe('the confirmation link', () => {
  it('confirms the email as soon as it opens, also in a browser signed out', async () => {
    const token = 'b'.repeat(43);
    server.post('/api/account/email/verify', { ok: true, email: null });
    await openSite(`/account/verify?token=${token}`);
    expect(server.callsTo('/api/account/email/verify', 'POST')[0]?.body).toEqual({ token });
    expect(pageText()).toContain('Your email is confirmed.');
  });

  it('lets the account play at once in its own browser', async () => {
    server.post('/api/account/email/verify', { ok: true, email: accountEmail(ALICE) });
    await openSite(`/account/verify?token=${'c'.repeat(43)}`, { account: ALICE, email: waiting });
    expect(emailStore.get()?.restricted).toBe(false);
    await click(button('Go to the home page'));
    expect(document.querySelector('.ligungi-email-gate')).toBeNull();
  });

  it('says when the link is wrong', async () => {
    server.post('/api/account/email/verify', failure(400, 'invalidToken'));
    await openSite('/account/verify?token=nope', { account: ALICE, email: waiting });
    expect(pageText()).toContain('This link is invalid, expired or was already used.');
    expect(button('Open the email settings').getAttribute('href')).toBe('/account/security#email');
  });
});

it('takes the token out of the address as the site loads, before any page is shown', async () => {
  const back = window.location.pathname;
  try {
    window.history.replaceState(null, '', '/account/reset?token=secret');
    vi.resetModules();
    const { takeLinkToken } = await import('../../src/core/linkToken.ts');
    expect(window.location.pathname + window.location.search).toBe('/account/reset');
    expect(takeLinkToken()).toBe('secret');
    expect(takeLinkToken()).toBe('');

    // Another page's own query is not a link's.
    window.history.replaceState(null, '', '/analysis?token=other');
    expect(takeLinkToken()).toBe('');
    expect(window.location.search).toBe('?token=other');
  } finally {
    window.history.replaceState(null, '', back);
  }
});

it('keeps the deadline in the protocol', () => {
  expect(new Date(EMAIL_REQUIRED_FROM).toISOString()).toBe('2027-02-01T00:00:00.000Z');
});
