// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { randomBytes } from 'node:crypto';
import type { DiscordLinkView, Me, ScheduledGameView, ServerMessage } from '@ligungi/protocol';
import { describe, expect, it } from 'vitest';
import type { DiscordConfig } from '../src/config.ts';
import { SEEK_GRACE_MS } from '../src/lobby.ts';
import { POST_INTERVAL_MS, POST_KEPT_MS } from '../src/matchmaking.ts';
import { casual, useServer, type Client, type TestServer, register } from './helpers.ts';

const { start, client } = useServer();
const HOUR = 3_600_000;

const discordConfig = (matchmaking = true): DiscordConfig => ({
  clientId: 'app',
  clientSecret: 'secret',
  redirectUri: 'https://ligungi.test/api/discord/callback',
  tokenKey: randomBytes(32),
  bot: null,
  matchmaking: matchmaking ? { token: 'bot-token', channelId: 'mm' } : null,
});

interface Embed {
  readonly author: { readonly name: string };
  readonly title: string;
  readonly description: string;
  readonly url?: string;
  readonly fields?: readonly { readonly name: string; readonly value: string }[];
}

/** The matchmaking channel as the bot sees it: each message with its latest embed, and every call made. */
class Channel {
  /** Deletes Discord refuses, as when it limits the rate. */
  refuseDeletes = 0;
  refusePosts = 0;
  readonly calls: { method: string; path: string; body: { embeds?: Embed[]; allowed_mentions?: unknown } | null }[] = [];
  readonly messages = new Map<string, Embed>();
  #next = 0;

  readonly fetch: typeof fetch = async (input, init) => {
    const path = new URL(String(input)).pathname.replace('/api/v10', '');
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
    this.calls.push({ method, path, body });
    const message = path.match(/^\/channels\/mm\/messages(?:\/([^/]+))?$/);
    if (!message) return new Response(JSON.stringify({ code: 0 }), { status: 404 });
    if (method === 'POST' && this.refusePosts > 0) {
      this.refusePosts--;
      return new Response(JSON.stringify({ code: 0 }), { status: 500 });
    }
    if (method === 'POST') {
      const id = `m${++this.#next}`;
      this.messages.set(id, body.embeds[0]);
      return new Response(JSON.stringify({ id }), { status: 200 });
    }
    if (method === 'DELETE' && this.refuseDeletes > 0) {
      this.refuseDeletes--;
      return new Response(JSON.stringify({ code: 0 }), { status: 429 });
    }
    if (method === 'PATCH') this.messages.set(message[1]!, body.embeds[0]);
    if (method === 'DELETE') this.messages.delete(message[1]!);
    return new Response(method === 'DELETE' ? null : JSON.stringify({ id: message[1] }), { status: method === 'DELETE' ? 204 : 200 });
  };

  latest(): Embed {
    return [...this.messages.values()].at(-1)!;
  }
}

const setup = async ({ matchmaking = true } = {}) => {
  const clock = { now: Date.UTC(2026, 11, 10, 12) };
  const channel = new Channel();
  const server = await start({ now: () => clock.now, discord: discordConfig(matchmaking), fetch: channel.fetch });
  const player = async (name: string, discordId: string | null) => {
    const c = client();
    expect((await register(c, name, { password: 'segredo123', birthDate: '1990-01-01' })).status).toBe(200);
    const id = (await c.request<Me>('GET', '/api/me')).data.user!.id;
    if (discordId)
      server.app.db
        .prepare(
          'insert into discord_links (user_id, discord_id, discord_name, access_token, refresh_token, expires_at, linked_at) values (?, ?, ?, ?, ?, ?, ?)',
        )
        .run(id, discordId, name.toLowerCase(), 'x', 'x', 0, 0);
    await c.connect();
    return c;
  };
  return { clock, channel, server, player };
};

const settle = (server: TestServer) => server.app.posts.idle();
const seek = (c: Client, settings: object = casual, discord = true) =>
  c.request<{ seekId?: string; gameId?: string; code?: string }>('POST', '/api/seeks', { ...settings, discord });

describe('posting an open game on Discord', () => {
  it('posts the game with the player @, their rating and the link to join, without notifying anyone', async () => {
    const { channel, server, player } = await setup();
    const gon = await player('Gon', 'd-gon');
    const { seekId } = (await seek(gon)).data;
    await settle(server);

    const post = channel.calls.find((call) => call.method === 'POST')!;
    expect(post.path).toBe('/channels/mm/messages');
    expect(post.body?.allowed_mentions).toEqual({ parse: [] });
    const embed = channel.latest();
    expect(embed.author.name).toBe('Open game · ligungi.org');
    expect(embed.title).toBe('Introductory · 10+5 · Casual');
    expect(embed.description).toBe(`<@d-gon> is looking for an opponent.\n**[Join the game](https://ligungi.test/?join=${seekId})**`);
    expect(embed.fields).toEqual([
      { name: 'Rating', value: '1500?', inline: true },
      { name: 'Clock', value: '10+5', inline: true },
      { name: 'Color', value: 'White', inline: true },
    ]);
  });

  it('shows the game once it starts, without naming the opponent', async () => {
    const { channel, server, player } = await setup();
    const gon = await player('Gon', 'd-gon');
    const killua = await player('Killua', null);
    const { seekId } = (await seek(gon)).data;
    await settle(server);
    const { gameId } = (await killua.request<{ gameId: string }>('POST', `/api/seeks/${seekId}/accept`)).data;
    await settle(server);
    const embed = channel.latest();
    expect(embed.author.name).toBe('Game started · ligungi.org');
    expect(embed.description).toBe(`<@d-gon> found an opponent.\n**[Watch the game](https://ligungi.test/${gameId})**`);
    expect(JSON.stringify(embed)).not.toContain('Killua');
    expect(channel.calls.filter((call) => call.method === 'POST')).toHaveLength(1);
  });

  it('closes the post when the game is canceled, and lets the player post again only after 10 minutes', async () => {
    const { clock, channel, server, player } = await setup();
    const gon = await player('Gon', 'd-gon');
    const { seekId } = (await seek(gon)).data;
    await settle(server);
    await gon.request('DELETE', `/api/seeks/${seekId}`);
    await settle(server);
    expect(channel.latest()).toMatchObject({ author: { name: 'No longer open · ligungi.org' }, description: 'This game is no longer open.' });

    expect((await seek(gon)).data.code).toBe('discordPostTooSoon');
    // Refused before the seek exists: nothing is left waiting in the lobby.
    expect((await gon.request<{ seeks: unknown[] }>('GET', '/api/lobby')).data.seeks).toHaveLength(0);
    expect((await seek(gon, casual, false)).data.seekId).toBeDefined();
    await gon.request('DELETE', `/api/seeks/${(await gon.request<{ seeks: { id: string }[] }>('GET', '/api/lobby')).data.seeks[0]!.id}`);
    clock.now += POST_INTERVAL_MS;
    expect((await seek(gon)).data.seekId).toBeDefined();
  });

  it('keeps a live game open a while for a player who left the site, and closes it if they do not come back', async () => {
    const { clock, channel, server, player } = await setup();
    const gon = await player('Gon', 'd-gon');
    const { seekId } = (await seek(gon)).data;
    await settle(server);
    const lobby = () => client().request<{ seeks: { id: string }[] }>('GET', '/api/lobby');
    // A reload, or a phone that put the tab away: back in time, the game stays.
    gon.disconnect();
    await expect.poll(() => server.app.lobby.seek(seekId!)?.leftAt).toBeDefined();
    clock.now += SEEK_GRACE_MS - 1000;
    server.app.lobby.sweep();
    await gon.connect();
    clock.now += SEEK_GRACE_MS;
    server.app.lobby.sweep();
    expect((await lobby()).data.seeks.map(({ id }) => id)).toEqual([seekId]);
    // Gone for good.
    gon.disconnect();
    await expect.poll(() => server.app.lobby.seek(seekId!)?.leftAt).toBeDefined();
    clock.now += SEEK_GRACE_MS;
    server.app.lobby.sweep();
    expect((await lobby()).data.seeks).toEqual([]);
    await settle(server);
    expect(channel.latest().author.name).toBe('No longer open · ligungi.org');
  });

  it('takes a post down 10 minutes after its game is no longer open, keeping its row', async () => {
    const { clock, channel, server, player } = await setup();
    const gon = await player('Gon', 'd-gon');
    const killua = await player('Killua', null);
    const first = (await seek(gon)).data.seekId!;
    await settle(server);
    clock.now += POST_INTERVAL_MS;
    const second = (await seek(gon, { ...casual, timeControl: null, daysPerMove: 3 })).data.seekId!;
    await settle(server);
    expect(channel.messages.size).toBe(2);
    await gon.request('DELETE', `/api/seeks/${first}`);
    await killua.request('POST', `/api/seeks/${second}/accept`);
    await settle(server);
    clock.now += POST_KEPT_MS - 1000;
    server.app.posts.sweep();
    await settle(server);
    expect(channel.messages.size).toBe(2);
    // Discord may refuse one: it is tried again on the next sweep.
    channel.refuseDeletes = 1;
    clock.now += 1000;
    server.app.posts.sweep();
    await settle(server);
    expect(channel.messages.size).toBe(1);
    server.app.posts.sweep();
    await settle(server);
    expect(channel.messages.size).toBe(0);
    const rows = server.app.db.prepare('select state, message_id from discord_posts order by created_at').all();
    expect(rows.map((row) => ({ ...row }))).toEqual([
      { state: 'closed', message_id: null },
      { state: 'started', message_id: null },
    ]);
  });

  it('posts a game already waiting, from the quick game, once and only by its player', async () => {
    const { channel, server, player } = await setup();
    const gon = await player('Gon', 'd-gon');
    const killua = await player('Killua', 'd-killua');
    const leorio = await player('Leorio', null);
    const { seekId } = (await seek(gon, casual, false)).data;
    await settle(server);
    expect(channel.messages.size).toBe(0);
    expect((await killua.request<{ code: string }>('POST', `/api/seeks/${seekId}/discord`)).data.code).toBe('seekNotFound');
    expect((await gon.request('POST', `/api/seeks/${seekId}/discord`)).data).toEqual({ posted: true });
    await settle(server);
    expect(channel.latest()).toMatchObject({ author: { name: 'Open game · ligungi.org' } });
    const lobby = await gon.request<{ seeks: { id: string; posted?: boolean }[] }>('GET', '/api/lobby');
    expect(lobby.data.seeks).toEqual([expect.objectContaining({ id: seekId, posted: true })]);
    // Asked again, it is not posted twice.
    expect((await gon.request('POST', `/api/seeks/${seekId}/discord`)).status).toBe(200);
    await settle(server);
    expect(channel.calls.filter((call) => call.method === 'POST')).toHaveLength(1);
    // The interval between posts holds, and a player needs a linked Discord.
    const other = (await seek(gon, { ...casual, timeControl: null, daysPerMove: 3 }, false)).data.seekId;
    expect((await gon.request<{ code: string }>('POST', `/api/seeks/${other}/discord`)).data.code).toBe('discordPostTooSoon');
    const own = (await seek(leorio, casual, false)).data.seekId;
    expect((await leorio.request<{ code: string }>('POST', `/api/seeks/${own}/discord`)).data.code).toBe('discordNotLinked');
  });

  it('posts a correspondence game with its days per move', async () => {
    const { channel, server, player } = await setup();
    const gon = await player('Gon', 'd-gon');
    await seek(gon, { ...casual, timeControl: null, daysPerMove: 3 });
    await settle(server);
    expect(channel.latest()).toMatchObject({ author: { name: 'Open correspondence game · ligungi.org' }, title: 'Introductory · 3 days per move · Casual' });
    expect(channel.latest().description).toContain('one move at a time over days');
  });

  it('posts nothing for a quick game, for a game paired at once, or without the option', async () => {
    const { channel, server, player } = await setup();
    const gon = await player('Gon', 'd-gon');
    const killua = await player('Killua', 'd-killua');
    await seek(killua, casual, false);
    expect((await seek(gon, { ...casual, color: 'black' })).data.gameId).toBeDefined();
    await settle(server);
    expect(channel.calls).toHaveLength(0);
  });

  it('refuses a player without a linked Discord, a visitor, and a server without the channel', async () => {
    const { server, player } = await setup();
    const leorio = await player('Leorio', null);
    expect((await seek(leorio)).data.code).toBe('discordNotLinked');
    expect((await seek(client())).data.code).toBe('loginRequired');
    expect((await leorio.request<DiscordLinkView>('GET', '/api/account/discord')).data.matchmaking).toBe(true);
    await server.close();

    const off = await setup({ matchmaking: false });
    const gon = await off.player('Gon', 'd-gon');
    expect((await seek(gon)).data.code).toBe('discordPostUnavailable');
    expect((await gon.request<DiscordLinkView>('GET', '/api/account/discord')).data.matchmaking).toBe(false);
  });

  it('takes the player posts down when they unlink Discord or delete their account', async () => {
    const { channel, server, player } = await setup();
    const gon = await player('Gon', 'd-gon');
    await seek(gon);
    await settle(server);
    expect(channel.messages.size).toBe(1);
    await gon.request('DELETE', '/api/account/discord');
    await settle(server);
    expect(channel.messages.size).toBe(0);
    expect(server.app.db.prepare('select count(*) as n from discord_posts').get()).toEqual({ n: 0 });
  });

  it('keeps trying to take a post down after its player left, until Discord does', async () => {
    const { clock, channel, server, player } = await setup();
    const gon = await player('Gon', 'd-gon');
    await seek(gon);
    await settle(server);
    channel.refuseDeletes = 1;
    await gon.request('DELETE', '/api/account/discord');
    await settle(server);
    expect(channel.messages.size).toBe(1);
    clock.now += 60_000;
    server.app.discord.sweep();
    await settle(server);
    expect(channel.messages.size).toBe(0);
  });

  it('does not count a post Discord refused: the lobby stops showing it and the player may try again', async () => {
    const { channel, server, player } = await setup();
    const gon = await player('Gon', 'd-gon');
    channel.refusePosts = 1;
    gon.send({ t: 'sub', topic: 'lobby' });
    const { seekId } = (await seek(gon)).data;
    await settle(server);
    await gon.waitFor((m): m is Extract<ServerMessage, { t: 'lobby' }> => m.t === 'lobby' && m.lobby.seeks[0]?.posted === false);
    expect((await gon.request('POST', `/api/seeks/${seekId}/discord`)).status).toBe(200);
    await settle(server);
    expect(channel.messages.size).toBe(1);
  });
});

describe('posting a scheduled game on Discord', () => {
  it('shows the time in each reader time zone, then the taken seat, without the opponent, and the end', async () => {
    const { clock, channel, server, player } = await setup();
    const gon = await player('Gon', 'd-gon');
    const killua = await player('Killua', null);
    const startsAt = clock.now + 2 * HOUR;
    const created = await gon.request<ScheduledGameView>('POST', '/api/scheduled', { ...casual, startsAt, discord: true });
    expect(created.status).toBe(200);
    await settle(server);
    const at = Math.floor(startsAt / 1000);
    expect(channel.latest()).toMatchObject({
      author: { name: 'Scheduled game · ligungi.org' },
      url: `https://ligungi.test/scheduled/${created.data.id}`,
      description: `<@d-gon> is looking for an opponent on <t:${at}:F> (<t:${at}:R>).\n**[Sign up](https://ligungi.test/scheduled/${created.data.id})**: the first to sign up gets the game.`,
    });

    await killua.request('POST', `/api/scheduled/${created.data.id}/join`);
    await settle(server);
    expect(channel.latest().author.name).toBe('Scheduled game, seat taken · ligungi.org');
    expect(JSON.stringify(channel.latest())).not.toContain('Killua');
    // A taken seat can open again: the post stays.
    clock.now += POST_KEPT_MS;
    server.app.posts.sweep();
    await settle(server);
    expect(channel.messages.size).toBe(1);

    await killua.request('POST', `/api/scheduled/${created.data.id}/leave`);
    await settle(server);
    expect(channel.latest().author.name).toBe('Scheduled game · ligungi.org');

    await gon.request('POST', `/api/scheduled/${created.data.id}/leave`);
    await settle(server);
    expect(channel.latest()).toMatchObject({ author: { name: 'Canceled · ligungi.org' }, description: 'This scheduled game did not take place.' });
    expect(channel.calls.filter((call) => call.method === 'POST')).toHaveLength(1);
    clock.now += POST_KEPT_MS;
    server.app.posts.sweep();
    await settle(server);
    expect(channel.messages.size).toBe(0);
  });
});
