// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { ModNetworks } from '@ligungi/protocol';
import { loadConfig } from '../src/config.ts';
import { openDatabase, type Db } from '../src/db.ts';
import { DISCORD_PROXY } from '../src/http.ts';
import { AccountNetworks, networkHash, networkOf, SESSION_NETWORK_MS } from '../src/networks.ts';
import { Users } from '../src/users.ts';
import { Client, makeModerator, signup, useServer, type TestServer } from './helpers.ts';

const { start: startServer, client } = useServer();
const KEY = randomBytes(32);
const DAY = 86_400_000;

type Row = { user_id: string; hash: string; first_seen: number; last_seen: number; signup: number; login: number; session: number };

const rows = (db: Db): Row[] => db.prepare('select * from account_networks order by user_id, first_seen').all() as Row[];
const rowsOf = (server: TestServer, name: string): Row[] => {
  const user = new Users(server.app.db, Date.now).findByName(name)!;
  return rows(server.app.db).filter((row) => row.user_id === user.id);
};

/** Every value stored in every table, as text, to look for an address anywhere in the database. */
const everything = (db: Db): string => {
  const tables = db.prepare("select name from sqlite_master where type = 'table'").all() as Array<{ name: string }>;
  return tables.map(({ name }) => JSON.stringify(db.prepare(`select * from "${name}"`).all())).join('\n');
};

/** A client whose requests reach the server from `ip`, as Cloudflare tells it. */
const from = (c: Client, ip: string): Client => {
  c.headers = { 'cf-connecting-ip': ip };
  return c;
};

describe('the network of an address', () => {
  it('is the whole IPv4 address, and the /64 prefix of an IPv6 one, however it is written', () => {
    expect(networkOf('203.0.113.7')).toBe('v4:203.0.113.7');
    expect(networkOf('::ffff:203.0.113.7')).toBe('v4:203.0.113.7');
    expect(networkOf('2001:db8:1:2:aaaa::1')).toBe('v6:2001:db8:1:2::/64');
    expect(networkOf('2001:0DB8:0001:0002:bbbb:cccc:dddd:eeee')).toBe('v6:2001:db8:1:2::/64');
    expect(networkOf('2001:db8:1:2::1.2.3.4')).toBe('v6:2001:db8:1:2::/64');
    expect(networkOf('fe80::1%eth0')).toBe('v6:fe80:0:0:0::/64');
    expect(networkOf('::1')).toBe('v6:0:0:0:0::/64');
    expect(networkOf('2001:db8:1:3::1')).toBe('v6:2001:db8:1:3::/64');
  });

  it('needs a key of at least 32 bytes in base64, and runs without one', () => {
    expect(loadConfig({}).ipHashKey).toBeNull();
    expect(loadConfig({ IP_HASH_KEY: KEY.toString('base64') }).ipHashKey).toEqual(KEY);
    expect(() => loadConfig({ IP_HASH_KEY: randomBytes(16).toString('base64') })).toThrow('IP_HASH_KEY must be at least 32 bytes');
  });

  it('is nothing for the Discord proxy or a missing or malformed address', () => {
    expect(networkOf(DISCORD_PROXY)).toBeNull();
    expect(networkOf('')).toBeNull();
    expect(networkOf('localhost')).toBeNull();
    expect(networkOf('203.0.113.300')).toBeNull();
    expect(networkHash(KEY, DISCORD_PROXY)).toBeNull();
  });

  it('hashes with the key: stable, the same for one IPv6 /64, different under another key, never the address', () => {
    const hash = networkHash(KEY, '203.0.113.7')!;
    expect(hash).toMatch(/^[\w-]{43}$/);
    expect(networkHash(KEY, '203.0.113.7')).toBe(hash);
    expect(networkHash(KEY, '::ffff:203.0.113.7')).toBe(hash);
    expect(networkHash(KEY, '203.0.113.8')).not.toBe(hash);
    expect(networkHash(randomBytes(32), '203.0.113.7')).not.toBe(hash);
    expect(networkHash(KEY, '2001:db8:1:2:aaaa::1')).toBe(networkHash(KEY, '2001:db8:1:2:ffff:1:2:3'));
    expect(networkHash(KEY, '2001:db8:1:2::1')).not.toBe(networkHash(KEY, '2001:db8:1:3::1'));
    expect(hash).not.toContain('203');
  });
});

describe('the networks kept with each account', () => {
  it('records the network at signup, at sign-in and once an hour while a session is used, never the address', async () => {
    let now = Date.UTC(2026, 11, 1);
    const server = await startServer({ trustProxy: 'cloudflare', ipHashKey: KEY, now: () => now });
    await signup(from(client(), '203.0.113.7'), 'Gon');
    expect(rowsOf(server, 'gon')).toEqual([
      expect.objectContaining({ hash: networkHash(KEY, '203.0.113.7'), first_seen: now, last_seen: now, signup: 1, login: 0, session: 0 }),
    ]);

    // Signing in from a phone's IPv6 network: the requests right after it record nothing more.
    now += 60_000;
    const phone = from(client(), '2001:db8:1:2:aaaa::1');
    expect((await phone.request('POST', '/api/login', { username: 'gon', password: 'segredo123' })).status).toBe(200);
    const signedInAt = now;
    now += 10 * 60_000;
    await phone.request('GET', '/api/me');
    phone.headers = { 'cf-connecting-ip': '2001:db8:1:2:bbbb::9' };
    await phone.request('GET', '/api/me');
    expect(rowsOf(server, 'gon')[1]).toMatchObject({ first_seen: signedInAt, last_seen: signedInAt, login: 1, session: 0 });

    // An hour later the same session records its network again, and a new network at once.
    now += SESSION_NETWORK_MS;
    await phone.request('GET', '/api/me');
    expect(rowsOf(server, 'gon')[1]).toMatchObject({ first_seen: signedInAt, last_seen: now, login: 1, session: 1 });
    now += 60_000;
    from(phone, '198.51.100.20');
    await phone.connect();
    const networks = rowsOf(server, 'gon');
    expect(networks).toHaveLength(3);
    expect(networks[2]).toMatchObject({ hash: networkHash(KEY, '198.51.100.20'), first_seen: now, signup: 0, login: 0, session: 1 });

    const stored = everything(server.app.db);
    for (const address of ['203.0.113.7', '2001:db8', '198.51.100.20']) expect(stored).not.toContain(address);
  });

  it("records nothing from Discord's proxy, nor without the key", async () => {
    let server = await startServer({ trustProxy: 'cloudflare', ipHashKey: KEY });
    const activity = client();
    activity.headers = { 'cf-connecting-ip': '2a06:98c0:3600::103', 'cf-worker': 'discordsays.com' };
    await signup(activity, 'Killua');
    await activity.request('GET', '/api/me');
    expect(rows(server.app.db)).toEqual([]);
    await server.close();

    server = await startServer({ trustProxy: 'cloudflare' });
    const player = from(client(), '203.0.113.7');
    await signup(player, 'Alluka');
    await player.request('POST', '/api/logout');
    await player.request('POST', '/api/login', { username: 'alluka', password: 'segredo123' });
    expect(rows(server.app.db)).toEqual([]);
  });

  it('keeps each network 30 days from the last time it was seen, and forgets idle sessions', () => {
    let now = Date.UTC(2026, 11, 1);
    const db = openDatabase(':memory:');
    const users = new Users(db, () => now);
    const gon = users.create('Gon', 'x')!;
    const networks = new AccountNetworks(db, KEY, () => now);
    networks.record(gon.id, '203.0.113.7', 'signup');
    networks.sessionUsed('s1', gon.id, '198.51.100.20');
    now += 20 * DAY;
    networks.sessionUsed('s1', gon.id, '198.51.100.20');
    now += 10 * DAY + 1;
    networks.sweep();
    expect(rows(db)).toEqual([expect.objectContaining({ hash: networkHash(KEY, '198.51.100.20'), session: 1 })]);
    now += 30 * DAY;
    networks.sweep();
    expect(rows(db)).toEqual([]);
    // The session's memory was swept too: its next use records again at once.
    networks.sessionUsed('s1', gon.id, '198.51.100.20');
    expect(rows(db)).toHaveLength(1);
  });

  it('goes with the account and is in its data download', async () => {
    let now = Date.UTC(2026, 11, 1);
    const server = await startServer({ trustProxy: 'cloudflare', ipHashKey: KEY, now: () => now });
    const gon = from(client(), '203.0.113.7');
    await signup(gon, 'Gon');
    now += SESSION_NETWORK_MS;
    await gon.request('GET', '/api/me');
    now += 60_000;
    // Signing out is still a use of the signed-in session, from the new network.
    from(gon, '198.51.100.20');
    await gon.request('POST', '/api/logout');
    await gon.request('POST', '/api/login', { username: 'gon', password: 'segredo123' });
    const res = await gon.request<{ networks: unknown[] }>('GET', '/api/account/export');
    expect(res.data.networks).toEqual([
      {
        fingerprint: networkHash(KEY, '198.51.100.20'),
        firstSeen: new Date(now).toISOString(),
        lastSeen: new Date(now).toISOString(),
        seen: ['login', 'session'],
      },
      {
        fingerprint: networkHash(KEY, '203.0.113.7'),
        firstSeen: '2026-12-01T00:00:00.000Z',
        lastSeen: new Date(now - 60_000).toISOString(),
        seen: ['signup', 'session'],
      },
    ]);
    expect(JSON.stringify(res.data)).not.toContain('203.0.113.7');

    expect((await gon.request('POST', '/api/account/delete', { password: 'segredo123' })).status).toBe(200);
    expect(rows(server.app.db)).toEqual([]);
  });
});

describe('the accounts on the same network, for the moderators', () => {
  it('lists only the accounts sharing a network, with how many and when, never the network itself', async () => {
    let now = Date.UTC(2026, 11, 1);
    const server = await startServer({ trustProxy: 'cloudflare', ipHashKey: KEY, now: () => now });
    const mod = from(client(), '192.0.2.1');
    await signup(mod, 'Netero');
    makeModerator(server, 'netero');
    const gon = from(client(), '203.0.113.7');
    await signup(gon, 'Gon');
    now += DAY;
    await signup(from(client(), '203.0.113.7'), 'Killua');
    const killuaAt = now;
    now += DAY;
    await signup(from(client(), '198.51.100.20'), 'Leorio');
    // Gon also plays from Leorio's network and from his phone, which Killua shares too.
    from(gon, '198.51.100.20');
    await gon.request('GET', '/api/me');
    const leorioAt = now;
    now += DAY;
    const phone = from(client(), '2001:db8:1:2::1');
    await phone.request('POST', '/api/login', { username: 'killua', password: 'segredo123' });
    from(gon, '2001:db8:1:2:aaaa::7');
    await gon.request('GET', '/api/me');

    const view = (await mod.request<ModNetworks>('GET', '/api/mod/users/gon/networks')).data;
    expect(view).toEqual({
      configured: true,
      networks: 3,
      accounts: [
        { user: { id: expect.any(String), name: 'Killua' }, networks: 2, firstShared: killuaAt, lastShared: now },
        { user: { id: expect.any(String), name: 'Leorio' }, networks: 1, firstShared: leorioAt, lastShared: leorioAt },
      ],
    });
    const text = JSON.stringify(view);
    for (const row of rows(server.app.db)) expect(text).not.toContain(row.hash);
    expect((await mod.request<ModNetworks>('GET', '/api/mod/users/netero/networks')).data).toEqual({ configured: true, networks: 1, accounts: [] });

    // Only within the last 30 days.
    now += 29 * DAY + 1;
    expect((await mod.request<ModNetworks>('GET', '/api/mod/users/leorio/networks')).data.accounts).toEqual([]);

    expect((await gon.request('GET', '/api/mod/users/killua/networks')).data).toMatchObject({ code: 'notModerator' });
    expect((await client().request('GET', '/api/mod/users/killua/networks')).status).toBe(401);
    expect((await mod.request('GET', '/api/mod/users/nobody/networks')).data).toMatchObject({ code: 'userNotFound' });
  });

  it('says when the server records no networks', async () => {
    const server = await startServer();
    const mod = client();
    await signup(mod, 'Netero');
    makeModerator(server, 'netero');
    expect((await mod.request<ModNetworks>('GET', '/api/mod/users/netero/networks')).data).toEqual({ configured: false, networks: 0, accounts: [] });
  });
});
