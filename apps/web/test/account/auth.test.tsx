// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it } from 'vitest';
import { find, openSite, resetSite, server, submit, type } from '../support/site.tsx';
import { ALICE, me } from '../support/fixtures.ts';
import { failure, status } from '../support/server.ts';

const { session } = await import('../../src/core/session.ts');

beforeEach(resetSite);

const fillIn = async (username: string, password: string) => {
  await type(find<HTMLInputElement>('#auth-username'), username);
  await type(find<HTMLInputElement>('#auth-password'), password);
};

describe('signing in', () => {
  it('signs in with the name trimmed, then opens the page the player came for', async () => {
    server.post('/api/login', { user: ALICE }).get('/api/me', me(ALICE));
    await openSite('/login?next=/settings');
    await fillIn('  alice ', 'correct horse');
    await submit(find('form'));
    expect(server.callsTo('/api/login', 'POST')[0]?.body).toEqual({ username: 'alice', password: 'correct horse' });
    expect(session.get().user).toEqual(ALICE);
    expect(window.location.pathname).toBe('/settings');
  });

  it('asks for the verification code when the account has one, and sends it with the password again', async () => {
    let attempt = 0;
    server.post('/api/login', () => (++attempt === 1 ? failure(401, 'twoFactorRequired') : { user: ALICE })).get('/api/me', me(ALICE));
    await openSite('/login');
    await fillIn('alice', 'correct horse');
    await submit(find('form'));
    expect(session.get().user).toBeNull();
    await type(find<HTMLInputElement>('#auth-code'), ' 123456 ');
    await submit(find('form'));
    expect(server.callsTo('/api/login', 'POST')[1]?.body).toEqual({ username: 'alice', password: 'correct horse', code: '123456' });
    expect(session.get().user).toEqual(ALICE);
  });

  it('says when the name or the password is wrong', async () => {
    server.post('/api/login', failure(401, 'wrongCredentials'));
    await openSite('/login');
    await fillIn('alice', 'wrong');
    await submit(find('form'));
    expect(find('form').textContent).toContain('Wrong username or password.');
    expect(window.location.pathname).toBe('/login');
  });

  it('says until when and why a suspended account cannot sign in', async () => {
    server.post('/api/login', status(403, { error: 'suspended', code: 'accountSuspended', until: null, reason: 'cheating' }));
    await openSite('/login');
    await fillIn('alice', 'correct horse');
    await submit(find('form'));
    // The moderator's reason is shown as written, ending as a sentence.
    expect(find('form').textContent).toContain('This account was suspended for good. Reason: cheating.');
    expect(find('form').textContent).toContain('To contest it, use the contact page.');

    server.post('/api/login', status(403, { error: 'suspended', code: 'accountSuspended', until: Date.UTC(2026, 11, 20), reason: 'Abuse in chat.' }));
    await submit(find('form'));
    expect(find('form').textContent).toMatch(/This account is suspended until .*2026.*\. Reason: Abuse in chat\./);
  });
});

describe('signing up', () => {
  it('creates the account and opens the home page', async () => {
    server.post('/api/signup', { user: ALICE });
    await openSite('/signup');
    await fillIn('alice', 'correct horse');
    expect(find('label[for="auth-birth-date"]').textContent).toBe('Date of birth');
    await type(find<HTMLInputElement>('#auth-birth-date'), '1990-05-17');
    await submit(find('form'));
    // The date goes with the signup for the server to check the age, and nowhere else.
    expect(server.callsTo('/api/signup', 'POST')[0]?.body).toEqual({ username: 'alice', password: 'correct horse', birthDate: '1990-05-17' });
    expect(session.get().user).toEqual(ALICE);
    expect(window.location.pathname).toBe('/');
  });

  it('says when the name is taken', async () => {
    server.post('/api/signup', failure(409, 'usernameTaken'));
    await openSite('/signup');
    await fillIn('alice', 'correct horse');
    await submit(find('form'));
    expect(find('form').textContent).toContain('That username is already taken.');
  });

  it('tells a player under 16 that they can still play as a guest', async () => {
    server.post('/api/signup', failure(403, 'tooYoungForAccount'));
    await openSite('/signup');
    await fillIn('alice', 'correct horse');
    await type(find<HTMLInputElement>('#auth-birth-date'), '2015-05-17');
    await submit(find('form'));
    expect(find('form').textContent).toContain('You need to be 16 or older to create an account. Without one, you can still play as a guest.');
    expect(session.get().user).toBeNull();
  });

  it('asks for no date of birth to sign in', async () => {
    await openSite('/login');
    expect(document.querySelector('#auth-birth-date')).toBeNull();
  });
});
