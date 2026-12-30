// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { EMAIL_REQUIRED_FROM, type AccountEmail, type ChallengeView, type Me, type ModEmails } from '@ligungi/protocol';
import { describe, expect, it } from 'vitest';
import { MAIL_IP_LIMITS } from '../src/limits.ts';
import { MemoryTransport } from '../src/mail.ts';
import { casual, emailOf, firstMove, linkToken, makeModerator, register, signup, startGame, useServer, type Client, type TestServer } from './helpers.ts';

const { start, client } = useServer();

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** A server on a clock the test moves. */
const startAt = async (at: number) => {
  const clock = { now: at };
  const server = await start({ now: () => clock.now });
  return { server, clock };
};

/** Turns an account into one from before emails were asked: no address, not held to one until the date. */
const makeOld = (server: TestServer, name: string): void => {
  server.app.db
    .prepare('update users set email = null, email_key = null, email_verified_at = null, email_at_signup = 0 where username_key = ?')
    .run(name.toLowerCase());
};

const me = async (c: Client) => (await c.request<Me>('GET', '/api/me')).data;

/** Signs up without confirming the email the server sends. */
const signupOnly = (c: Client, username: string, email = emailOf(username), lang?: string) =>
  c.request<{ code?: string }>('POST', '/api/signup', { username, password: 'segredo123', birthDate: '1990-01-01', email, ...(lang ? { lang } : {}) });

describe('signing up with an email', () => {
  it('asks for a valid address, sends a confirmation link in the page language and holds the account until it is opened', async () => {
    const server = await start();
    const { outbox } = server;
    const c = client();
    // Each try counts with the signups of the IP (10 a minute).
    for (const email of [undefined, 'gon', '@x.com', 'gon@x', 'gon @x.com', 'gon@x.c0m', `${'a'.repeat(65)}@x.com`, 'gon@x.com\r\nBcc: a@b.co']) {
      const res = await c.request<{ code: string }>('POST', '/api/signup', { username: 'Gon', password: 'segredo123', birthDate: '1990-01-01', email });
      expect([res.status, res.data.code], String(email)).toEqual([400, 'invalidEmail']);
    }
    expect(outbox).toHaveLength(0);

    expect((await signupOnly(c, 'Gon', ' Gon.Freecss@Example.com ', 'pt')).status).toBe(200);
    expect(outbox).toHaveLength(1);
    const [mail] = outbox;
    expect(mail!.to).toBe('Gon.Freecss@Example.com');
    expect(mail!.subject).toBe('Confirme seu e-mail no ligungi');
    expect(mail!.text).toContain('Olá, Gon.');
    expect(mail!.text).toMatch(/https:\/\/ligungi\.test\/account\/verify\?token=[\w-]{43}\n/);
    expect(mail!.html).toContain('<html lang="pt">');

    const before = await me(c);
    expect(before.email).toMatchObject({ address: 'Gon.Freecss@Example.com', verified: false, pending: null, restricted: true });
    expect(before.email!.requiredFrom).toBeLessThanOrEqual(Date.now());

    // Only the hash of the token is kept.
    const token = linkToken(outbox, 'Gon.Freecss@Example.com');
    expect(JSON.stringify(server.app.db.prepare('select * from email_tokens').all())).not.toContain(token);

    // Confirming works from any browser, signed in or not, and once.
    const other = client();
    expect((await other.request<{ email: AccountEmail | null }>('POST', '/api/account/email/verify', { token })).data).toEqual({ ok: true, email: null });
    expect((await other.request<{ code: string }>('POST', '/api/account/email/verify', { token })).data.code).toBe('invalidToken');
    expect((await me(c)).email).toMatchObject({ verified: true, restricted: false });
  });

  it('keeps one confirmed account per address, whatever the case, and frees an address nobody confirmed', async () => {
    const { outbox } = await start();
    const first = client();
    const second = client();
    expect((await signupOnly(first, 'Killua', 'zoldyck@example.com')).status).toBe(200);
    const late = linkToken(outbox, 'zoldyck@example.com');
    // Not confirmed yet: another account may still give it, and whoever confirms first keeps it.
    expect((await signupOnly(second, 'Kalluto', 'Zoldyck@Example.com')).status).toBe(200);
    expect((await second.request('POST', '/api/account/email/verify', { token: linkToken(outbox, 'Zoldyck@Example.com') })).status).toBe(200);
    expect(outbox.filter((mail) => mail.to === 'zoldyck@example.com')).toHaveLength(1);
    const taken = await first.request<{ code: string }>('POST', '/api/account/email/verify', { token: late });
    expect([taken.status, taken.data.code]).toEqual([409, 'emailTaken']);
    expect((await me(first)).email?.verified).toBe(false);

    // The one who types an address in use is told nothing; its owner hears of it, with the name of the account they have.
    const alluka = client();
    const third = await signupOnly(alluka, 'Alluka', ' ZOLDYCK@example.com', 'pt');
    expect([third.status, third.data.code]).toEqual([200, undefined]);
    expect((await me(alluka)).email).toMatchObject({ verified: false, restricted: true });
    const notice = outbox.at(-1)!;
    expect(notice).toMatchObject({ to: 'ZOLDYCK@example.com', subject: 'Este e-mail já tem uma conta no ligungi' });
    expect(notice.text).toContain('Kalluto');
    expect(notice.text + notice.html).not.toMatch(/Alluka|token=/);
  });

  it('sends the link again after two minutes, and whichever arrives works, once', async () => {
    const { server, clock } = await startAt(Date.UTC(2026, 11, 22, 12));
    const c = client();
    await signupOnly(c, 'Leorio');
    const first = linkToken(server.outbox, emailOf('Leorio'));
    const resend = () => c.request<{ code?: string }>('POST', '/api/account/email/resend', { lang: 'es' });
    expect((await resend()).status).toBe(200);
    expect(server.outbox.at(-1)!.subject).toBe('Confirma tu correo en ligungi');
    const cooled = await resend();
    expect([cooled.status, cooled.data.code]).toEqual([429, 'emailCooldown']);
    clock.now += 2 * 60_000 + 1;
    expect((await resend()).status).toBe(200);
    expect((await c.request('POST', '/api/account/email/verify', { token: first })).status).toBe(200);
    const later = await c.request<{ code: string }>('POST', '/api/account/email/verify', { token: linkToken(server.outbox, emailOf('Leorio')) });
    expect(later.data.code).toBe('invalidToken');
    expect((await resend()).data.code).toBe('nothingToConfirm');
  });

  it('lets a confirmation link expire after 3 days', async () => {
    const { server, clock } = await startAt(Date.UTC(2026, 11, 22, 12));
    const c = client();
    await signupOnly(c, 'Pariston');
    clock.now += 3 * DAY + 1;
    const res = await c.request<{ code: string }>('POST', '/api/account/email/verify', { token: linkToken(server.outbox, emailOf('Pariston')) });
    expect([res.status, res.data.code]).toEqual([400, 'invalidToken']);
  });
});

describe('an account that must confirm its email', () => {
  it('may only confirm it, sign out, download its data and delete itself, over HTTP and the socket', async () => {
    const server = await start();
    const owner = client();
    const opponent = client();
    await signup(opponent, 'Bisky');
    const challenge = await opponent.request<ChallengeView>('POST', '/api/challenges', casual);
    await signupOnly(owner, 'Wing');

    const refused = async (method: string, path: string, body?: unknown) => {
      const res = await owner.request<{ code: string }>(method, path, body);
      expect([res.status, res.data.code], `${method} ${path}`).toEqual([403, 'emailUnverified']);
    };
    await refused('POST', '/api/seeks', casual);
    await refused('POST', '/api/challenges', casual);
    await refused('POST', `/api/challenges/${challenge.data.id}/accept`);
    await refused('POST', '/api/users/Bisky/follow');
    await refused('POST', '/api/account/profile', { bio: 'hi', country: null, links: {} });
    await refused('POST', '/api/account/settings', { chat: false });
    await refused('POST', '/api/account/password', { current: 'segredo123', next: 'outrasenha' });
    await refused('POST', '/api/studies', { title: 'x', visibility: 'public' });
    await refused('POST', '/api/racer/public');
    await refused('POST', '/api/reports', { username: 'Bisky', reason: 'other', details: 'x' });
    await refused('POST', '/api/arena/abcdefgh/join');
    await refused('GET', '/api/mod/log');
    // Linking Discord is a page visit: it goes back to the site, which shows why.
    const link = await fetch(`${server.base}/api/discord/link`, { headers: { cookie: owner.cookie }, redirect: 'manual' });
    expect([link.status, link.headers.get('location')]).toEqual([302, '/']);

    // Reading stays open, the data download too.
    expect((await owner.request('GET', '/api/users/Bisky')).status).toBe(200);
    const exported = await owner.request<{ email: unknown }>('GET', '/api/account/export');
    expect(exported.status).toBe(200);
    expect(exported.data.email).toEqual({ address: emailOf('Wing'), confirmed: false, waitingForConfirmation: null });

    // The socket follows pages but acts on nothing.
    await owner.connect();
    owner.send({ t: 'sub', topic: 'lobby' });
    await owner.waitFor((m) => m.t === 'lobby');
    owner.send({ t: 'raceSkip', race: 'abcdefgh', puzzle: 0 });
    const error = await owner.waitFor((m) => m.t === 'error');
    expect(error).toMatchObject({ code: 'emailUnverified' });

    // Signing out and in again stays possible.
    expect((await owner.request('POST', '/api/logout')).status).toBe(200);
    expect((await owner.request('POST', '/api/login', { username: 'Wing', password: 'segredo123' })).status).toBe(200);
    // And deleting the account, which frees the address.
    expect((await owner.request('POST', '/api/account/delete', { password: 'segredo123' })).status).toBe(200);
    expect(server.app.db.prepare('select count(*) as n from email_tokens where user_id not in (select id from users)').get()).toEqual({ n: 0 });
    expect(server.app.db.prepare('select count(*) as n from users where email_key = ?').get(emailOf('Wing'))).toEqual({ n: 0 });
  });
});

describe('accounts from before emails were asked', () => {
  it('play as before until the date, then can do nothing else until they confirm one, moves of games under way included', async () => {
    const { server, clock } = await startAt(EMAIL_REQUIRED_FROM - 10 * 60_000);
    const old = client();
    const other = client();
    await signup(old, 'Netero');
    await signup(other, 'Zeno');
    makeOld(server, 'Netero');
    expect((await me(old)).email).toEqual({ address: null, verified: false, pending: null, requiredFrom: EMAIL_REQUIRED_FROM, restricted: false });

    // Before the date: everything works, and a game starts.
    const { id, view } = await startGame(old, other);
    const seek = await old.request<{ seekId: string }>('POST', '/api/seeks', { ...casual, timeControl: null, daysPerMove: 3 });
    expect(seek.status).toBe(200);
    old.send({ t: 'move', game: id, move: firstMove(view), ply: 0 });
    const moved = await other.waitGame(id, (game) => game.moves.length === 1);

    // From the date: the move of the game under way is refused, and so is starting anything new.
    clock.now = EMAIL_REQUIRED_FROM;
    expect((await me(old)).email?.restricted).toBe(true);
    other.send({ t: 'move', game: id, move: firstMove(moved), ply: 1 });
    const second = await old.waitGame(id, (game) => game.moves.length === 2);
    old.send({ t: 'move', game: id, move: firstMove(second), ply: 2 });
    expect(await old.waitFor((m) => m.t === 'error')).toMatchObject({ code: 'emailUnverified' });
    old.send({ t: 'resign', game: id });
    expect(await old.waitFor((m) => m.t === 'error')).toMatchObject({ code: 'emailUnverified' });
    expect((await old.request<{ code: string }>('POST', '/api/seeks', casual)).data.code).toBe('emailUnverified');
    // Its correspondence seek from before is out of the lobby and cannot be accepted.
    expect((await other.request<{ code: string }>('POST', `/api/seeks/${seek.data.seekId}/accept`)).data.code).toBe('seekUnavailable');

    // Adding an email asks for the password, then confirming it opens everything again.
    expect((await old.request<{ code: string }>('POST', '/api/account/email', { email: 'netero@example.com', password: 'wrong' })).data.code).toBe(
      'wrongPassword',
    );
    const added = await old.request<AccountEmail>('POST', '/api/account/email', { email: 'netero@example.com', password: 'segredo123' });
    expect(added.data).toMatchObject({ address: 'netero@example.com', verified: false, restricted: true });
    expect((await old.request('POST', '/api/account/email/verify', { token: linkToken(server.outbox, 'netero@example.com') })).status).toBe(200);
    old.send({ t: 'move', game: id, move: firstMove(second), ply: 2 });
    await other.waitGame(id, (game) => game.moves.length === 3);
  });

  it('leaves guests alone', async () => {
    await startAt(EMAIL_REQUIRED_FROM + DAY);
    const guest = client();
    expect((await guest.request('POST', '/api/seeks', casual)).status).not.toBe(403);
    expect((await me(guest)).email).toBeNull();
  });
});

describe('a forgotten password', () => {
  it('answers the same for every name and address, and mails a link only to a confirmed address', async () => {
    const { server, clock } = await startAt(Date.UTC(2026, 11, 22, 12));
    const laptop = client();
    const phone = client();
    await signup(laptop, 'Kurapika');
    expect((await phone.request('POST', '/api/login', { username: 'kurapika', password: 'segredo123' })).status).toBe(200);
    await signupOnly(client(), 'Pakunoda');
    const sent = server.outbox.length;
    const forgot = (login: string) => client().request<{ ok?: boolean }>('POST', '/api/account/password/forgot', { login, lang: 'en' });

    for (const login of ['nobody', 'nobody@example.com', 'Pakunoda', emailOf('Pakunoda')]) expect((await forgot(login)).data).toEqual({ ok: true });
    expect(server.outbox).toHaveLength(sent);

    expect((await forgot(' KURAPIKA@example.com ')).data).toEqual({ ok: true });
    expect(server.outbox.at(-1)).toMatchObject({ to: emailOf('Kurapika'), subject: 'Reset your ligungi password' });
    expect(server.outbox.at(-1)!.text).toMatch(/https:\/\/ligungi\.test\/account\/reset\?token=[\w-]{43}\n/);
    const expired = linkToken(server.outbox, emailOf('Kurapika'));
    clock.now += HOUR + 1;
    const late = await client().request<{ code: string }>('POST', '/api/account/password/reset', { token: expired, password: 'chains1234' });
    expect([late.status, late.data.code]).toEqual([400, 'invalidToken']);

    await forgot('kurapika');
    const token = linkToken(server.outbox, emailOf('Kurapika'));
    const stranger = client();
    expect((await stranger.request('POST', '/api/account/password/reset/check', { token })).status).toBe(200);
    expect((await stranger.request<{ code: string }>('POST', '/api/account/password/reset', { token, password: 'short' })).data.code).toBe('invalidPassword');
    expect((await stranger.request('POST', '/api/account/password/reset', { token, password: 'chains1234' })).status).toBe(200);
    expect((await stranger.request<{ code: string }>('POST', '/api/account/password/reset', { token, password: 'chains5678' })).data.code).toBe('invalidToken');
    // Every session of the account ended, and the link signed no one in.
    for (const c of [laptop, phone, stranger]) expect((await me(c)).user).toBeNull();
    expect((await laptop.request('POST', '/api/login', { username: 'Kurapika', password: 'segredo123' })).status).toBe(401);
    expect((await laptop.request('POST', '/api/login', { username: 'Kurapika', password: 'chains1234' })).status).toBe(200);
  });

  it('limits the requests per IP, the emails per account and the wrong links', async () => {
    const server = await start();
    await signup(client(), 'Biscuit');
    const before = server.outbox.length;
    const c = client();
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await c.request('POST', '/api/account/password/forgot', { login: 'biscuit' })).status);
    expect(codes.slice(0, 5).every((code) => code === 200)).toBe(true);
    expect(codes[5]).toBe(429);
    // Three resets an hour go out for an account, however many one address asked.
    expect(server.outbox.length - before).toBe(3);

    const guesses: number[] = [];
    for (let i = 0; i < 11; i++) guesses.push((await c.request('POST', '/api/account/email/verify', { token: 'x'.repeat(43) })).status);
    expect(guesses.slice(0, 10).every((code) => code === 400)).toBe(true);
    expect(guesses[10]).toBe(429);
  });

  it("leaves the owner their own resets and email changes, and the link they have, after someone else's requests", async () => {
    const clock = { now: Date.UTC(2026, 11, 22, 12) };
    const server = await start({ trustProxy: 'cloudflare', now: () => clock.now });
    const owner = client();
    await signup(owner, 'Biscuit');
    const sent = () => server.outbox.filter((mail) => mail.subject === 'Reset your ligungi password').length;
    const forgot = async (ip: string) => {
      const res = await fetch(`${server.base}/api/account/password/forgot`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: server.base, 'cf-connecting-ip': ip },
        body: JSON.stringify({ login: 'biscuit', lang: 'en' }),
      });
      return res.status;
    };
    expect(await forgot('192.0.2.1')).toBe(200);
    const own = linkToken(server.outbox, emailOf('Biscuit'));
    for (let hour = 0; hour < 4; hour++) {
      for (let i = 0; i < 4; i++) await forgot('192.0.2.66');
      // The link the owner already has still opens.
      if (hour === 0) expect((await client().request('POST', '/api/account/password/reset/check', { token: own })).status).toBe(200);
      clock.now += HOUR + 1;
    }
    expect(sent()).toBe(6);
    expect(await forgot('192.0.2.66')).toBe(429);
    expect(await forgot('192.0.2.1')).toBe(200);
    expect(sent()).toBe(7);
    expect((await owner.request('POST', '/api/account/email', { email: 'bisky@example.com', password: 'segredo123' })).status).toBe(200);
  });

  it('lets one IP sign up 5 accounts an hour, each of which sends an email', async () => {
    await start({ mailIpLimits: MAIL_IP_LIMITS });
    const statuses: number[] = [];
    for (const name of ['Ikalgo', 'Welfin', 'Cheadle', 'Mizaistom', 'Botobai', 'Ginta']) statuses.push((await signupOnly(client(), name)).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it('stops sending past the daily cap, saying so, but keeps a reserve for forgotten passwords', async () => {
    // A cap of 3, the last one kept for password resets: two confirmations, then only a reset.
    const server = await start({ mailDailyCap: 3, mailResetReserve: 1 });
    await signup(client(), 'Kite');
    await signup(client(), 'Kurapika');
    const before = server.outbox.length;
    const late = await signupOnly(client(), 'Leorio');
    expect([late.status, late.data.code]).toEqual([503, 'mailUnavailable']);
    const forgot = () => client().request('POST', '/api/account/password/forgot', { login: 'kite' });
    expect((await forgot()).status).toBe(200);
    expect(server.outbox.slice(before).map((mail) => mail.subject)).toEqual(['Reset your ligungi password']);
    // Past the whole cap, "forgot password" answers the same and sends nothing, which tells nothing about the account.
    expect((await forgot()).status).toBe(200);
    expect(server.outbox.length).toBe(before + 1);
  });
});

describe('a mailbox per flow', () => {
  /** A server whose flows each send from their own mailbox, all into one outbox. */
  const startSplit = (cap: number) => {
    const transport = new MemoryTransport();
    const route = (mailbox: string) => ({ mailbox, transport });
    return start({
      mailPlan: 'free',
      mailDailyCap: cap,
      mailResetReserve: 10,
      mail: { signup: route('noreply-signup@ligungi.test'), password: route('noreply-password@ligungi.test'), email: route('noreply-email@ligungi.test') },
    });
  };

  it('stops only the flow whose mailbox is full: password resets and email changes still go out', async () => {
    const server = await startSplit(2);
    const c = client();
    await signup(c, 'Biscuit');
    await signup(client(), 'Wing');
    const late = await signupOnly(client(), 'Zushi');
    expect([late.status, late.data.code]).toEqual([503, 'mailUnavailable']);
    const before = server.outbox.length;
    expect((await client().request('POST', '/api/account/password/forgot', { login: 'wing' })).status).toBe(200);
    // A change sends two emails, the link and the notice to the old address, which fill the email mailbox.
    expect((await c.request('POST', '/api/account/email', { email: 'bisky@example.com', password: 'segredo123' })).status).toBe(200);
    expect(server.outbox.slice(before).map((mail) => mail.to)).toEqual([emailOf('Wing'), 'bisky@example.com', emailOf('Biscuit')]);
    // No reserve in a mailbox of its own: the password flow has its whole cap.
    expect((await client().request('POST', '/api/account/password/forgot', { login: 'biscuit' })).status).toBe(200);
    expect(server.outbox.length).toBe(before + 4);
    const resend = await c.request<{ code?: string }>('POST', '/api/account/email/resend', {});
    expect([resend.status, resend.data.code]).toEqual([503, 'mailUnavailable']);
  });

  it("shows the moderators each mailbox's sends against its cap, and nothing about whom they went to", async () => {
    const server = await startSplit(95);
    const mod = client();
    await signup(mod, 'Netero');
    makeModerator(server, 'netero');
    const player = client();
    await signup(player, 'Beyond');
    expect((await player.request<{ code: string }>('GET', '/api/mod/emails')).data.code).toBe('notModerator');
    expect((await client().request<{ code: string }>('GET', '/api/mod/emails')).status).toBe(401);
    const view = (await mod.request<ModEmails>('GET', '/api/mod/emails')).data;
    expect(view.plan).toBe('free');
    expect(view.mailboxes.map(({ address, flows, cap, reserve, sent }) => ({ address, flows, cap, reserve, sent }))).toEqual([
      { address: 'noreply-signup@ligungi.test', flows: ['signup'], cap: 95, reserve: 0, sent: 2 },
      { address: 'noreply-password@ligungi.test', flows: ['password'], cap: 95, reserve: 0, sent: 0 },
      { address: 'noreply-email@ligungi.test', flows: ['email'], cap: 95, reserve: 0, sent: 0 },
    ]);
    expect(view.mailboxes[0]!.days.at(-1)).toEqual({ day: new Date().toISOString().slice(0, 10), sent: 2 });
    expect(JSON.stringify(view)).not.toMatch(/netero@|beyond@|example\.com/i);
  });
});

describe('changing the email', () => {
  it('needs the password, confirms the new address by a link, tells the old one and keeps it until then', async () => {
    const server = await start();
    const c = client();
    await signup(c, 'Knuckle');
    await signup(client(), 'Shoot');
    const change = (email: string, password = 'segredo123') =>
      c.request<AccountEmail & { code?: string }>('POST', '/api/account/email', { email, password, lang: 'en' });

    expect((await change('knuckle@new.example', 'wrong')).data.code).toBe('wrongPassword');
    expect((await change('not an address')).data.code).toBe('invalidEmail');
    expect((await change(' KNUCKLE@example.com ')).data.code).toBe('emailUnchanged');
    // Another account's address gets the same answer as any other, and only a notice.
    expect((await change(emailOf('Shoot'))).data).toMatchObject({ address: emailOf('Knuckle'), pending: emailOf('Shoot') });
    const [told] = server.outbox.slice(-2);
    expect(told).toMatchObject({ to: emailOf('Shoot'), subject: 'This email already has a ligungi account' });
    expect(told!.text).not.toMatch(/Knuckle|token=/);

    const sent = server.outbox.length;
    const pending = await change('knuckle@new.example');
    expect(pending.data).toMatchObject({ address: emailOf('Knuckle'), verified: true, pending: 'knuckle@new.example', restricted: false });
    const [confirm, notice] = server.outbox.slice(sent);
    expect(confirm).toMatchObject({ to: 'knuckle@new.example', subject: 'Confirm your new email on ligungi' });
    expect(notice).toMatchObject({ to: emailOf('Knuckle'), subject: 'Your ligungi email is being changed' });
    expect(notice!.text).not.toContain('token=');
    // Until confirmed, the old address still recovers the account.
    await c.request('POST', '/api/account/password/forgot', { login: emailOf('Knuckle') });
    expect(server.outbox.at(-1)!.to).toBe(emailOf('Knuckle'));

    expect((await c.request('POST', '/api/account/email/verify', { token: linkToken(server.outbox, 'knuckle@new.example') })).status).toBe(200);
    expect((await me(c)).email).toMatchObject({ address: 'knuckle@new.example', verified: true, pending: null });
    const count = server.outbox.length;
    await client().request('POST', '/api/account/password/forgot', { login: emailOf('Knuckle') });
    expect(server.outbox).toHaveLength(count);
    // The old address is free again.
    expect((await register(client(), 'Morel', { email: emailOf('Knuckle') })).status).toBe(200);
  });

  it('can be cancelled, and the link sent to the new address stops working', async () => {
    const server = await start();
    const c = client();
    await signup(c, 'Knov');
    const cancel = () => c.request<AccountEmail & { code?: string }>('DELETE', '/api/account/email/pending');
    expect((await cancel()).data.code).toBe('nothingToConfirm');
    await c.request('POST', '/api/account/email', { email: 'knov@typo.example', password: 'segredo123' });
    expect((await cancel()).data).toMatchObject({ address: emailOf('Knov'), verified: true, pending: null });
    const late = await client().request<{ code: string }>('POST', '/api/account/email/verify', { token: linkToken(server.outbox, 'knov@typo.example') });
    expect([late.status, late.data.code]).toEqual([400, 'invalidToken']);
    expect((await client().request<{ code: string }>('DELETE', '/api/account/email/pending')).data.code).toBe('loginRequired');
  });

  it('ends with a new password, set on the account page or from a reset link', async () => {
    const server = await start();
    const c = client();
    await signup(c, 'Morel');
    const change = async (email: string, password: string) => {
      expect((await c.request('POST', '/api/account/email', { email, password })).status).toBe(200);
      return linkToken(server.outbox, email);
    };
    const refused = async (token: string) =>
      expect((await client().request<{ code: string }>('POST', '/api/account/email/verify', { token })).data.code).toBe('invalidToken');

    const first = await change('first@else.example', 'segredo123');
    expect((await c.request('POST', '/api/account/password', { current: 'segredo123', next: 'fumaca1234' })).status).toBe(200);
    await refused(first);
    expect((await me(c)).email).toMatchObject({ address: emailOf('Morel'), pending: null });

    const second = await change('second@else.example', 'fumaca1234');
    await client().request('POST', '/api/account/password/forgot', { login: 'morel' });
    const token = linkToken(server.outbox, emailOf('Morel'));
    expect((await client().request('POST', '/api/account/password/reset', { token, password: 'cachimbo12' })).status).toBe(200);
    await refused(second);
  });

  it('ends the password reset links sent to the earlier address', async () => {
    const server = await start();
    const c = client();
    await signup(c, 'Shoot');
    await client().request('POST', '/api/account/password/forgot', { login: 'shoot' });
    const reset = linkToken(server.outbox, emailOf('Shoot'));
    await c.request('POST', '/api/account/email', { email: 'shoot@new.example', password: 'segredo123' });
    expect((await client().request('POST', '/api/account/password/reset/check', { token: reset })).status).toBe(200);
    expect((await client().request('POST', '/api/account/email/verify', { token: linkToken(server.outbox, 'shoot@new.example') })).status).toBe(200);
    for (const path of ['/api/account/password/reset/check', '/api/account/password/reset']) {
      const res = await client().request<{ code: string }>('POST', path, { token: reset, password: 'outrasenha' });
      expect([res.status, res.data.code], path).toEqual([400, 'invalidToken']);
    }
  });

  it('never shows the address to moderators or other players', async () => {
    const server = await start();
    const mod = client();
    await signup(mod, 'Cheadle');
    makeModerator(server, 'Cheadle');
    await signup(client(), 'Ging');
    for (const path of ['/api/mod/users/Ging', '/api/users/Ging', '/api/players']) {
      const res = await mod.request('GET', path);
      expect(res.status, path).toBe(200);
      expect(JSON.stringify(res.data), path).not.toContain('@example.com');
    }
  });
});

describe('the domain of a new address', () => {
  it('must receive mail: an MX record, or an A or AAAA record without one, and never a null MX', async () => {
    const server = await start();
    server.dns
      .set('hosts.example', { a: ['8.8.4.4'] })
      .set('six.example', { mx: 'ENOTFOUND', aaaa: ['2606:4700::1111'] })
      .set('inside.example', { a: ['127.0.0.1', '10.0.0.4'], aaaa: ['::1', 'fd00::1'] })
      .set('nullmx.example', { mx: [{ exchange: '', priority: 0 }], a: ['192.0.2.1'] })
      .set('nothing.example', { mx: 'ENOTFOUND', a: 'ENOTFOUND', aaaa: 'ENOTFOUND' })
      .set('parked.example', {});
    const c = client();
    for (const domain of ['nullmx.example', 'nothing.example', 'parked.example', 'inside.example']) {
      const res = await signupOnly(c, 'Leorio', `leorio@${domain}`);
      expect([res.status, res.data.code], domain).toEqual([400, 'emailDomain']);
    }
    expect(server.outbox).toHaveLength(0);
    expect((await signupOnly(client(), 'Leorio', 'leorio@hosts.example')).status).toBe(200);
    expect((await signupOnly(client(), 'Pokkle', 'pokkle@six.example')).status).toBe(200);
    expect(server.outbox.map((mail) => mail.to)).toEqual(['leorio@hosts.example', 'pokkle@six.example']);
  });

  it('lets the address through when the DNS times out or fails, so an outage never stops signups', async () => {
    const server = await start();
    server.dns
      .set('slow.example', { mx: 'ETIMEOUT' })
      .set('broken.example', { mx: 'ESERVFAIL' })
      .set('half.example', { mx: 'ENODATA', a: 'ENODATA', aaaa: 'ECONNREFUSED' });
    for (const [name, domain] of [
      ['Tonpa', 'slow.example'],
      ['Bodoro', 'broken.example'],
      ['Hanzo', 'half.example'],
    ] as const) {
      expect((await signupOnly(client(), name, `${name.toLowerCase()}@${domain}`)).status, domain).toBe(200);
    }
  });

  it('remembers each answer, so the same domain is looked up once', async () => {
    const server = await start();
    server.dns.set('nomail.example', {});
    for (const name of ['Netero', 'Beyond']) await signupOnly(client(), name, `${name.toLowerCase()}@Shared.Example`);
    for (const name of ['Zeno', 'Silva']) expect((await signupOnly(client(), name, `${name.toLowerCase()}@nomail.example`)).data.code).toBe('emailDomain');
    expect(server.dns.lookups).toEqual(['mx shared.example', 'mx nomail.example', 'a nomail.example', 'aaaa nomail.example']);
  });

  it('is checked when the email is added or changed, and never for a forgotten password', async () => {
    const server = await start();
    server.dns.set('nomail.example', {});
    const c = client();
    await signup(c, 'Kite');
    const sent = server.outbox.length;
    const change = await c.request<{ code?: string }>('POST', '/api/account/email', { email: 'kite@nomail.example', password: 'segredo123' });
    expect([change.status, change.data.code]).toEqual([400, 'emailDomain']);
    expect(server.outbox).toHaveLength(sent);
    expect((await me(c)).email).toMatchObject({ address: emailOf('Kite'), pending: null });

    const lookups = server.dns.lookups.length;
    for (const login of ['kite', 'kite@nomail.example', 'someone@unknown.example']) {
      expect((await client().request('POST', '/api/account/password/forgot', { login })).data).toEqual({ ok: true });
    }
    expect(server.dns.lookups).toHaveLength(lookups);
  });
});
