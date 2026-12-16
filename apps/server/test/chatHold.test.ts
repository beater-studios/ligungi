// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { DAY_MS, type ChatView, type ReportView, type ServerMessage } from '@ligungi/protocol';
import { describe, expect, it } from 'vitest';
import { Chats } from '../src/chat.ts';
import { ChatHolds, chatCommand } from '../src/chatHold.ts';
import { Moderation } from '../src/moderation.ts';
import { Users } from '../src/users.ts';
import { makeModerator, signup, startGame, useServer, type Client } from './helpers.ts';

const { start: startServer, client } = useServer();

interface HeldRecord {
  players: { name: string; account: { id: string; username: string; sessions: unknown[] } | null }[];
  chat: { by: string; text: string | null; at: string }[];
  reports: { reporter: string; target: string; details: string }[];
  otherGames: string[];
  redactedAt?: string;
}

const START = Date.UTC(2026, 11, 1);

const setup = async () => {
  const clock = { now: START };
  const server = await startServer({ now: () => clock.now });
  const [gon, killua] = [client(), client()];
  await signup(gon, 'Gon');
  await signup(killua, 'Killua');
  clock.now += 8 * DAY_MS;
  const { id } = await startGame(gon, killua);
  for (const [c, text] of [
    [killua, 'How old are you?'],
    [gon, 'Twelve'],
  ] as const) {
    expect((await c.request('POST', `/api/games/${id}/chat`, { text })).status).toBe(200);
  }
  const { db } = server.app;
  const run = (...args: string[]) => chatCommand(new ChatHolds(db, new Users(db, () => clock.now), () => clock.now), ['chat', ...args]);
  const show = () => JSON.parse(run('show', id).output) as HeldRecord;
  return { clock, server, gon, killua, id, run, show };
};

const chatOf = async (c: Client, id: string): Promise<ChatView> => {
  const known = c.messages.length;
  c.send({ t: 'sub', topic: `game:${id}` });
  return (await c.waitFor((m): m is Extract<ServerMessage, { t: 'chat' }> => m.t === 'chat' && c.messages.indexOf(m) >= known)).chat;
};

describe('chats set apart for the authorities', () => {
  it('keeps the whole chat and both accounts, and takes the chat away from the players and the moderators', async () => {
    const { server, gon, killua, id, run } = await setup();
    await gon.request('POST', '/api/reports', { username: 'Killua', reason: 'behavior', details: 'asks my age', gameId: id });
    const { code, output } = run('hold', id);
    expect(code).toBe(0);
    const record = JSON.parse(output) as HeldRecord;
    expect(record.chat).toMatchObject([
      { by: 'Killua', text: 'How old are you?', at: new Date(START + 8 * DAY_MS).toISOString() },
      { by: 'Gon', text: 'Twelve' },
    ]);
    expect(record.players.map((player) => player.account?.username).sort()).toEqual(['Gon', 'Killua']);
    expect(record.players[0]!.account!.sessions).toHaveLength(1);
    expect(record.reports).toMatchObject([{ reporter: 'Gon', target: 'Killua', details: 'asks my age' }]);
    expect(output).not.toContain('password');

    for (const c of [gon, killua]) {
      expect(await chatOf(c, id)).toMatchObject({ access: 'closed', lines: [] });
      expect((await c.request<{ code: string }>('POST', `/api/games/${id}/chat`, { text: 'Hello?' })).data.code).toBe('chatClosed');
    }
    const mod = client();
    await signup(mod, 'Netero');
    makeModerator(server, 'Netero');
    const reports = (await mod.request<ReportView[]>('GET', '/api/mod/reports?status=open')).data;
    expect(reports[0]!.chat).toEqual([]);
    // Nothing tells the players: not even their own data copy.
    expect(JSON.stringify((await killua.request('GET', '/api/account/export')).data)).not.toContain('hold');
  });

  it('outlives both accounts, for six months', async () => {
    const { clock, server, gon, killua, id, run, show } = await setup();
    run('hold', id);
    gon.send({ t: 'abort', game: id });
    await killua.waitFor((m) => m.t === 'game' && m.game.status !== 'started');
    for (const c of [gon, killua]) expect((await c.request('POST', '/api/account/delete', { password: 'segredo123' })).status).toBe(200);
    expect(server.app.db.prepare('select count(*) as n from users').get()).toEqual({ n: 0 });
    expect(show().chat).toHaveLength(2);
    const holds = new ChatHolds(server.app.db, new Users(server.app.db, () => clock.now), () => clock.now);
    expect(holds.list()).toEqual([{ gameId: id, heldAt: clock.now, until: clock.now + 184 * DAY_MS }]);
    expect(run('list').output).toContain(id);
    const users = new Users(server.app.db, () => clock.now);
    const chats = new Chats(server.app.db, users, new Moderation(server.app.db, () => clock.now), () => clock.now);
    clock.now += 184 * DAY_MS - 1;
    chats.sweep();
    expect(holds.list()).toHaveLength(1);
    clock.now += 1;
    chats.sweep();
    expect(holds.list()).toEqual([]);
  });

  it('loses the messages on redact and everything on release, and is never made twice', async () => {
    const { id, run, show } = await setup();
    expect(run('hold', id, '365').code).toBe(0);
    expect(run('hold', id)).toMatchObject({ code: 1, output: expect.stringContaining('already held until 2027-12-09') });
    expect(run('redact', id).code).toBe(0);
    expect(show().chat.map((message) => [message.by, message.text])).toEqual([
      ['Killua', null],
      ['Gon', null],
    ]);
    expect(show().redactedAt).toBeDefined();
    expect(show().players).toHaveLength(2);
    expect(run('release', id).code).toBe(0);
    expect(run('show', id).code).toBe(1);
    expect(run('list').output).toBe('no chats held');
  });

  it('names the other games the two talked in, and refuses a game without messages or bad arguments', async () => {
    const { gon, killua, id, run } = await setup();
    const other = await startGame(gon, killua);
    expect(run('hold', other.id)).toEqual({ code: 1, output: `no messages in game ${other.id}` });
    await gon.request('POST', `/api/games/${other.id}/chat`, { text: 'Again' });
    expect((JSON.parse(run('hold', id).output) as HeldRecord).otherGames).toEqual([other.id]);
    for (const args of [[], ['hold'], ['hold', id, '0'], ['hold', id, '401'], ['hold', id, 'x'], ['show', id, '3'], ['erase', id]]) {
      expect(run(...args).code, args.join(' ')).toBe(2);
    }
  });
});
