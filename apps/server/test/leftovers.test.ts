// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createECDH, randomBytes } from 'node:crypto';
import { DAY_MS, PUSH_DEVICES_MAX, RACE_COUNTDOWN_MS, RACE_TIME_MS, type Me, type PlayersView, type PushSubscriptionInput } from '@ligungi/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Chats, CHAT_KEPT_LINES } from '../src/chat.ts';
import { openDatabase, type Db } from '../src/db.ts';
import { sweepLeftovers } from '../src/leftovers.ts';
import { Moderation } from '../src/moderation.ts';
import { generateVapidKeys, isDeviceKey, Push, vapidKeys } from '../src/push.ts';
import { Racers } from '../src/racer.ts';
import { Users } from '../src/users.ts';
import { emailOf, linkToken, signup, useServer, type Client } from './helpers.ts';

const { start, client } = useServer();
const NOW = Date.UTC(2026, 11, 30);
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const idsOf = (db: Db, table: string, column = 'id') =>
  (db.prepare(`select ${column} as id from ${table} order by 1`).all() as Array<{ id: string }>).map(({ id }) => id);

describe('the sweep of what nothing needs any more', () => {
  it('deletes old aborted games, except the ones something points to', () => {
    const db = openDatabase(':memory:');
    const users = new Users(db, () => NOW);
    const [ana, bia] = [users.create('Ana', 'x')!.id, users.create('Bia', 'x')!.id];
    const insert = db.prepare(
      `insert into games (id, mode, rated, first_player, white_session, white_name, black_session, black_name, status, swiss_id, rematch_id, created_at, ended_at, updated_at)
       values (?, 'intro', 0, 'white', 'w', 'White', 'b', 'Black', ?, ?, ?, 0, ?, 0)`,
    );
    const old = NOW - 31 * DAY_MS;
    insert.run('old', 'aborted', null, null, old);
    insert.run('recent', 'aborted', null, null, NOW - DAY_MS);
    insert.run('ended', 'ended', null, 'rematch', old);
    for (const id of ['rematch', 'saved', 'reported', 'talked', 'planned']) insert.run(id, 'aborted', null, null, old);
    insert.run('round', 'aborted', 'swiss', null, old);
    db.prepare('insert into game_bookmarks (user_id, game_id, created_at, updated_at) values (?, ?, 0, 0)').run(ana, 'saved');
    db.prepare("insert into reports (id, reporter_id, target_id, game_id, reason, details, created_at) values ('r', ?, ?, 'reported', 'x', '', 0)").run(
      ana,
      bia,
    );
    db.prepare("insert into chat_lines (game_id, user_id, text, created_at) values ('talked', ?, 'x', 0)").run(ana);
    db.prepare(
      "insert into scheduled_games (id, creator_id, settings, starts_at, status, game_id, created_at) values ('s', ?, '{}', 0, 'started', 'planned', 0)",
    ).run(ana);
    sweepLeftovers(db, NOW);
    expect(idsOf(db, 'games')).toEqual(['ended', 'planned', 'recent', 'rematch', 'reported', 'round', 'saved', 'talked']);
  });

  it('deletes the scheduled games nobody played, once they no longer count', () => {
    const db = openDatabase(':memory:');
    const users = new Users(db, () => NOW);
    const ana = users.create('Ana', 'x')!.id;
    const insert = db.prepare("insert into scheduled_games (id, creator_id, settings, starts_at, status, created_at) values (?, ?, '{}', ?, ?, 0)");
    for (const status of ['canceled', 'missed', 'started', 'scheduled']) {
      insert.run(`${status}-old`, ana, NOW - 31 * DAY_MS, status);
      insert.run(`${status}-new`, ana, NOW - 29 * DAY_MS, status);
    }
    sweepLeftovers(db, NOW);
    expect(idsOf(db, 'scheduled_games')).toEqual(['canceled-new', 'missed-new', 'scheduled-new', 'scheduled-old', 'started-new', 'started-old']);
  });

  it('deletes the races of guests after a while, and the puzzles nobody has a result on', () => {
    const db = openDatabase(':memory:');
    const users = new Users(db, () => NOW);
    const ana = users.create('Ana', 'x')!.id;
    for (const id of ['guests', 'mixed', 'recent', 'empty']) db.prepare("insert into race_sets values (?, '[]', 1, 0)").run(id);
    const insert = db.prepare("insert into race_results (set_id, user_id, score, points, created_at) values (?, ?, 1, '[]', ?)");
    const old = NOW - 91 * DAY_MS;
    insert.run('guests', null, old);
    insert.run('mixed', null, old);
    insert.run('mixed', ana, old);
    insert.run('recent', null, NOW - DAY_MS);
    sweepLeftovers(db, NOW);
    expect(idsOf(db, 'race_sets')).toEqual(['mixed', 'recent']);
    expect(idsOf(db, 'race_results', 'set_id')).toEqual(['mixed', 'recent']);
  });
});

describe('what a race keeps', () => {
  it('stores nothing without a score, nor of guests in a private race, and no puzzles of a private one', () => {
    const db = openDatabase(':memory:');
    let now = NOW;
    const users = new Users(db, () => now);
    const line = ['e6e5', 'i1h1', 'e5c3x'];
    const racers = new Racers(db, {
      now: () => now,
      random: () => 0.99,
      sequence: () => Array.from({ length: 80 }, () => '1e6fd35f'),
      onChange: () => {},
      schedule: () => undefined,
    });
    const guest = { sessionId: 'g', userId: null, name: 'Anonymous' };
    const ana = { sessionId: 'a', userId: users.create('Ana', 'x')!.id, name: 'Ana' };
    const race = (scorers: ReadonlyArray<typeof guest | typeof ana>) => {
      const id = racers.create(guest, 'friends')!;
      racers.join(id, ana);
      racers.start(id, guest);
      now += RACE_COUNTDOWN_MS;
      for (const player of scorers) expect(racers.move(id, player, 0, line[0]!)).toBe(true);
      now += RACE_TIME_MS + 1_000;
      expect(racers.view(id, guest)!.status).toBe('finished');
    };
    race([]);
    race([guest]);
    expect(idsOf(db, 'race_sets')).toEqual([]);
    race([guest, ana]);
    expect(db.prepare('select puzzles, public from race_sets').all()).toEqual([{ puzzles: '[]', public: 0 }]);
    expect(db.prepare('select user_id, score from race_results').all()).toEqual([{ user_id: ana.userId, score: 1 }]);
    expect(racers.records(ana.userId).best).toBe(1);
  });
});

describe('the messages of a game', () => {
  it('stop at a limit, the oldest first, unless a report holds them', () => {
    const db = openDatabase(':memory:');
    const users = new Users(db, () => NOW);
    const [ana, bia] = [users.create('Ana', 'x')!.id, users.create('Bia', 'x')!.id];
    const chats = new Chats(db, users, new Moderation(db, () => NOW), () => NOW);
    const room = { id: 'long', seats: { white: { userId: ana }, black: { userId: bia } } } as unknown as Parameters<Chats['add']>[0];
    const other = { ...room, id: 'other' } as typeof room;
    const lines = (id: string) => (db.prepare('select count(*) as n from chat_lines where game_id = ?').get(id) as { n: number }).n;
    chats.add(other, 'white', { text: 'kept' });
    for (let i = 0; i < CHAT_KEPT_LINES + 5; i++) chats.add(room, 'white', { text: `${i}` });
    expect(lines('long')).toBe(CHAT_KEPT_LINES);
    expect(db.prepare("select text from chat_lines where game_id = 'long' order by id limit 1").get()).toEqual({ text: '5' });
    expect(lines('other')).toBe(1);

    db.prepare("insert into reports (id, reporter_id, target_id, game_id, reason, details, created_at, chat) values ('r', ?, ?, 'long', 'chat', '', 0, 1)").run(
      bia,
      ana,
    );
    chats.add(room, 'white', { text: 'held' });
    expect(lines('long')).toBe(CHAT_KEPT_LINES + 1);
    db.exec("update reports set status = 'closed'");
    chats.add(room, 'white', { text: 'last' });
    expect(lines('long')).toBe(CHAT_KEPT_LINES);
  });
});

describe('devices with notifications on', () => {
  const setup = () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const db = openDatabase(':memory:');
    const clock = { now: NOW };
    const users = new Users(db, () => clock.now);
    const ana = users.create('Ana', 'x')!.id;
    db.prepare("insert into sessions (id, user_id, created_at, seen_at) values ('s', ?, 0, 0)").run(ana);
    const answer = { status: 201 };
    const keys = generateVapidKeys();
    const push = new Push(db, {
      config: { ...vapidKeys(keys.publicKey, keys.privateKey), subject: 'mailto:test@example.com' },
      fetch: async () => new Response(null, { status: answer.status }),
      now: () => clock.now,
    });
    const device = (name: string): PushSubscriptionInput => {
      const ecdh = createECDH('prime256v1');
      return {
        endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
        p256dh: ecdh.generateKeys().toString('base64url'),
        auth: randomBytes(16).toString('base64url'),
      };
    };
    const send = () => push.send(ana, { kind: 'turn' } as never, { ttlSeconds: 60, urgency: 'normal', topic: 't' });
    const devices = () => idsOf(db, 'push_subscriptions', 'endpoint').map((endpoint) => endpoint.split('/').at(-1));
    return { db, clock, ana, answer, push, device, send, devices };
  };

  it('are forgotten after refusing ten deliveries in a row, not after a few', async () => {
    const { ana, answer, push, device, send, devices } = setup();
    const phone = device('phone');
    push.subscribe(ana, 's', phone);
    answer.status = 403;
    for (let i = 0; i < 9; i++) await send();
    expect(devices()).toEqual(['phone']);
    // One that arrives starts the count again; a service that is down counts for nothing.
    answer.status = 201;
    await send();
    answer.status = 503;
    for (let i = 0; i < 12; i++) await send();
    answer.status = 403;
    for (let i = 0; i < 9; i++) await send();
    // The page saves the same device on each visit, which changes nothing about it.
    push.subscribe(ana, 's', phone);
    expect(devices()).toEqual(['phone']);
    await send();
    expect(devices()).toEqual([]);
  });

  it('are forgotten at once when nothing can be encrypted for them', async () => {
    const { ana, push, device, send, devices } = setup();
    const broken = { ...device('broken'), p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString('base64url') };
    expect(isDeviceKey(broken.p256dh)).toBe(false);
    expect(isDeviceKey(device('x').p256dh)).toBe(true);
    push.subscribe(ana, 's', broken);
    push.subscribe(ana, 's', device('phone'));
    await send();
    expect(devices()).toEqual(['phone']);
  });

  it('leave by the time they were last seen, not first turned on', () => {
    const { clock, ana, push, device, devices } = setup();
    const all = Array.from({ length: PUSH_DEVICES_MAX }, (_, i) => device(`d${i}`));
    for (const one of all) {
      clock.now += 1000;
      push.subscribe(ana, 's', one);
    }
    clock.now += 1000;
    push.subscribe(ana, 's', all[0]!);
    clock.now += 1000;
    push.subscribe(ana, 's', device('new'));
    expect(devices()).toHaveLength(PUSH_DEVICES_MAX);
    expect(devices()).toContain('d0');
    expect(devices()).not.toContain('d1');
  });
});

describe('accounts whose email is never confirmed', () => {
  const signupOnly = (c: Client, username: string) =>
    c.request('POST', '/api/signup', { username, password: 'segredo123', birthDate: '1990-01-01', email: emailOf(username) });

  it('do not count as players, and are deleted after a week', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const clock = { now: NOW };
    const { app, outbox } = await start({ now: () => clock.now });
    const [gon, squatter, late] = [client(), client(), client()];
    await signup(gon, 'Gon');
    expect((await signupOnly(squatter, 'Hisoka')).status).toBe(200);
    expect((await signupOnly(late, 'Killua')).status).toBe(200);
    const names = () => idsOf(app.db, 'users', 'username');
    const sweep = () => vi.advanceTimersByTime(6 * 3_600_000);
    const { counts, recent } = (await gon.request<PlayersView>('GET', '/api/players')).data;
    expect([counts.players, recent.players.map(({ user }) => user.name)]).toEqual([1, ['Gon']]);

    clock.now += 6 * DAY_MS;
    sweep();
    expect(names()).toEqual(['Gon', 'Hisoka', 'Killua']);
    // Killua asks for another link, which is good for three days more.
    expect((await late.request('POST', '/api/account/email/resend')).status).toBe(200);
    clock.now += 2 * DAY_MS;
    sweep();
    expect(names()).toEqual(['Gon', 'Killua']);
    expect((await squatter.request<Me>('GET', '/api/me')).data.user).toBeNull();
    expect((await late.request('POST', '/api/account/email/verify', { token: linkToken(outbox, emailOf('Killua')) })).status).toBe(200);
    clock.now += 30 * DAY_MS;
    sweep();
    expect(names()).toEqual(['Gon', 'Killua']);
  });

  it('are left out of the newest players, and stay when they brought games played as a guest', () => {
    const db = openDatabase(':memory:');
    const users = new Users(db, () => NOW);
    for (const name of ['Old', 'Waiting', 'Guest']) users.create(name, 'x');
    db.exec("update users set email = 'x@example.com', email_at_signup = 1 where username != 'Old'");
    const guest = users.findByName('Guest')!.id;
    db.prepare(
      `insert into games (id, mode, rated, first_player, white_session, white_name, black_session, black_name, black_user, status, created_at, updated_at)
       values ('g', 'intro', 0, 'white', 'w', 'White', 'b', 'Guest', ?, 'ended', 0, 0)`,
    ).run(guest);
    expect(users.newest(10).map(({ user }) => user.name)).toEqual(['Old']);
    expect(users.count()).toBe(1);
    expect(users.unconfirmed(NOW + 1, NOW)).toEqual([users.findByName('Waiting')!.id]);
    expect(users.unconfirmed(NOW, NOW)).toEqual([]);
  });
});
