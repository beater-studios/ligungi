// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  CHAT_LINES_MAX,
  DAY_MS,
  type ChatLine,
  type ChatView,
  type ModUserView,
  type NoticeView,
  type ReportView,
  type ServerMessage,
} from '@ligungi/protocol';
import { describe, expect, it } from 'vitest';
import { makeModerator, play, signup, startGame, useServer, type Client, type TestServer, register } from './helpers.ts';

const { start: startServer, client } = useServer();

const START = Date.UTC(2026, 11, 1);

/** A server whose clock the test moves, with two players in a game whose accounts are `age` old. */
const setup = async (age = 8 * DAY_MS) => {
  const clock = { now: START };
  const server = await startServer({ now: () => clock.now });
  const [gon, killua] = [client(), client()];
  await signup(gon, 'Gon');
  await signup(killua, 'Killua');
  clock.now += age;
  const { id, view } = await startGame(gon, killua);
  return { clock, server, gon, killua, id, view };
};

const chatOf = async (c: Client, match: (chat: ChatView) => boolean = () => true): Promise<ChatView> =>
  (await c.waitFor((m): m is Extract<ServerMessage, { t: 'chat' }> => m.t === 'chat' && match(m.chat))).chat;
const lineOf = async (c: Client): Promise<ChatLine> => (await c.waitFor((m): m is Extract<ServerMessage, { t: 'chatLine' }> => m.t === 'chatLine')).line;
const say = (c: Client, id: string, body: object) => c.request<ChatLine & { code?: string }>('POST', `/api/games/${id}/chat`, body);
const code = async (response: Promise<{ data: unknown }>) => ((await response).data as { code?: string }).code;
/** The date `years` before today, `days` later. */
const yearsAgo = (years: number, days = 0) => {
  const today = new Date();
  return new Date(Date.UTC(today.getUTCFullYear() - years, today.getUTCMonth(), today.getUTCDate() + days)).toISOString().slice(0, 10);
};
const query = (server: TestServer, sql: string, ...args: (string | number)[]) => server.app.db.prepare(sql).all(...args);

describe('game chat', () => {
  it('carries messages between the two players, and only to them', async () => {
    const { gon, killua, id } = await setup();
    expect(await chatOf(gon)).toEqual({ game: id, lines: [], access: 'free', freeAt: null, closesIn: null, suspension: null });

    const watcher = client();
    await signup(watcher, 'Hisoka');
    await watcher.connect();
    watcher.send({ t: 'sub', topic: `game:${id}` });
    await watcher.waitGame(id);

    expect((await say(gon, id, { text: '  Hi \n\n there\u202E ' })).data).toMatchObject({ by: 'white', text: 'Hi there', phrase: null });
    expect(await lineOf(killua)).toMatchObject({ by: 'white', text: 'Hi there' });
    expect(await lineOf(gon)).toMatchObject({ text: 'Hi there' });
    expect((await say(killua, id, { phrase: 'goodLuck' })).data).toMatchObject({ by: 'black', text: null, phrase: 'goodLuck' });

    // Reconnecting brings the conversation back.
    killua.disconnect();
    await killua.connect();
    killua.send({ t: 'sub', topic: `game:${id}` });
    expect((await chatOf(killua)).lines.map((line) => line.text ?? line.phrase)).toEqual(['Hi there', 'goodLuck']);

    expect(await code(say(watcher, id, { text: 'Hello' }))).toBe('chatUnavailable');
    expect((await say(client(), id, { text: 'Hello' })).status).toBe(401);
    expect(await code(say(gon, 'nothere1', { text: 'Hello' }))).toBe('gameNotFound');
    watcher.send({ t: 'ping' });
    await watcher.waitFor((m) => m.t === 'pong');
    expect(watcher.messages.filter((m) => m.t === 'chat' || m.t === 'chatLine')).toEqual([]);
  });

  it('refuses empty, long and too many messages', async () => {
    const { clock, gon, id } = await setup();
    for (const body of [{}, { text: '' }, { text: ' \u200B\n ' }, { text: 'x'.repeat(141) }, { text: 5 }, { phrase: 'insult' }]) {
      expect(await code(say(gon, id, body))).toBe('invalidChatMessage');
    }
    clock.now += 60_001;
    for (let i = 0; i < 15; i++) expect((await say(gon, id, { text: `${i}`.padEnd(140, 'x') })).status).toBe(200);
    expect((await say(gon, id, { text: 'one more' })).status).toBe(429);
  });

  it('has no chat in a game with a player without an account', async () => {
    await startServer();
    const [gon, guest] = [client(), client()];
    await signup(gon, 'Gon');
    const { id } = await startGame(gon, guest);
    expect(await code(say(gon, id, { text: 'Hello' }))).toBe('chatUnavailable');
    expect(gon.messages.some((m) => m.t === 'chat')).toBe(false);
  });

  it('gives accounts under 7 days only the ready-made phrases', async () => {
    const { clock, gon, killua, id } = await setup(6 * DAY_MS);
    expect(await chatOf(gon)).toMatchObject({ access: 'phrases', freeAt: START + 7 * DAY_MS });
    expect(await code(say(gon, id, { text: 'Hello' }))).toBe('chatPhrasesOnly');
    expect((await say(gon, id, { phrase: 'newHere' })).status).toBe(200);
    expect(await lineOf(killua)).toMatchObject({ phrase: 'newHere' });
    clock.now = START + 7 * DAY_MS;
    expect((await say(gon, id, { text: 'Hello' })).status).toBe(200);
  });

  it('asks accounts with no age check on record to pass it, without storing the date', async () => {
    const { server, gon, killua, id } = await setup();
    server.app.db.exec('update users set age_checked = 0');
    expect(await code(say(gon, id, { phrase: 'thanks' }))).toBe('ageCheckRequired');
    const confirm = (birthDate: unknown) => gon.request('POST', '/api/account/age', { birthDate });
    expect(await code(confirm('never'))).toBe('invalidBirthDate');
    expect((await confirm('1991-02-03')).status).toBe(200);
    expect((await say(gon, id, { text: 'Hello' })).status).toBe(200);
    expect(await code(say(killua, id, { text: 'Hello' }))).toBe('ageCheckRequired');
    expect(JSON.stringify(query(server, 'select * from users'))).not.toContain('1991');
  });

  it('keeps the messages from an account until it passes the age check', async () => {
    const { server, gon, killua, id } = await setup();
    server.app.db.prepare("update users set age_checked = 0 where username = 'Gon'").run();
    expect((await say(killua, id, { text: 'Hello' })).status).toBe(200);
    gon.send({ t: 'sub', topic: `game:${id}` });
    expect((await chatOf(gon, (chat) => chat.access === 'age')).lines).toEqual([]);
    expect(gon.messages.some((m) => m.t === 'chatLine')).toBe(false);
    await gon.request('POST', '/api/account/age', { birthDate: '1991-02-03' });
    expect((await chatOf(gon, (chat) => chat.access === 'free')).lines.map((line) => line.text)).toEqual(['Hello']);
  });

  it('turns the chat off for a player under 18, who can turn it on and answer again', async () => {
    const { server, gon, killua, id } = await setup();
    server.app.db.prepare("update users set age_checked = 0 where username = 'Gon'").run();
    const confirm = (birthDate: string) => gon.request('POST', '/api/account/age', { birthDate });
    expect(await code(confirm(yearsAgo(18, 3)))).toBe('tooYoungForChat');
    expect((await chatOf(gon, (chat) => chat.access === 'off')).lines).toEqual([]);
    await chatOf(killua, (chat) => chat.access === 'opponentOff');
    expect(await code(say(gon, id, { text: 'Hello' }))).toBe('chatOff');
    await gon.request('POST', '/api/account/settings', { chat: true });
    expect(await code(say(gon, id, { text: 'Hello' }))).toBe('ageCheckRequired');
    expect((await confirm('1991-02-03')).status).toBe(200);
    expect((await say(gon, id, { text: 'Hello' })).status).toBe(200);
  });

  it('is off from signup for an account of a player aged 16 or 17, and on from the day they turn 18', async () => {
    const { server } = await setup();
    const join = async (username: string, birthDate: string) => {
      const c = client();
      expect((await register(c, username, { password: 'segredo123', birthDate })).status).toBe(200);
      const { chat } = (await c.request<{ chat: boolean }>('GET', '/api/account/settings')).data;
      return [chat, query(server, 'select age_checked from users where username = ?', username)[0]];
    };
    expect(await join('Alluka', yearsAgo(18, 3))).toEqual([false, { age_checked: 0 }]);
    expect(await join('Illumi', yearsAgo(18, -1))).toEqual([true, { age_checked: 1 }]);
  });

  it('stays open for 10 minutes after the game, then only reads', async () => {
    const { clock, gon, killua, id } = await setup();
    await say(gon, id, { text: 'Good game' });
    gon.send({ t: 'abort', game: id });
    expect(await chatOf(killua, (chat) => chat.closesIn !== null)).toMatchObject({ access: 'free', closesIn: 600_000 });
    clock.now += 599_000;
    expect((await say(killua, id, { text: 'Again?' })).status).toBe(200);
    clock.now += 1_000;
    expect(await code(say(killua, id, { text: 'Hello?' }))).toBe('chatClosed');
    killua.send({ t: 'sub', topic: `game:${id}` });
    const closed = await chatOf(killua, (chat) => chat.access === 'closed');
    expect(closed.lines).toHaveLength(2);
    expect(closed.closesIn).toBeNull();
  });

  it('can be muted in a game without telling the opponent', async () => {
    const { gon, killua, id } = await setup();
    await say(killua, id, { text: 'One' });
    await lineOf(gon);
    const muted = await gon.request<ChatView>('POST', `/api/games/${id}/chat/mute`, { muted: true });
    expect(muted.data).toMatchObject({ access: 'muted', lines: [] });
    expect((await say(killua, id, { text: 'Two' })).status).toBe(200);
    expect(await code(say(gon, id, { text: 'Hello' }))).toBe('chatOff');
    gon.send({ t: 'ping' });
    await gon.waitFor((m) => m.t === 'pong');
    expect(gon.messages.flatMap((m) => (m.t === 'chatLine' ? [m.line.text] : []))).toEqual(['One']);
    expect(await code(gon.request('POST', `/api/games/${id}/chat/mute`, { muted: 'yes' }))).toBe('invalidChatSetting');
    const back = await gon.request<ChatView>('POST', `/api/games/${id}/chat/mute`, { muted: false });
    expect(back.data.lines.map((line) => line.text)).toEqual(['One', 'Two']);
  });

  it('can be turned off in the account, which the opponent sees, and closes after a block', async () => {
    const { gon, killua, id } = await setup();
    const settings = (chat: unknown) => gon.request<{ chat: boolean }>('POST', '/api/account/settings', { chat });
    expect(await code(settings('no'))).toBe('invalidChatSetting');
    expect((await settings(false)).data).toEqual({ challengePolicy: 'everyone', followPolicy: 'everyone', chat: false, puzzleRanking: false });
    await chatOf(killua, (chat) => chat.access === 'opponentOff');
    await chatOf(gon, (chat) => chat.access === 'off');
    expect(await code(say(killua, id, { text: 'Hello' }))).toBe('chatOpponentOff');
    expect(await code(say(gon, id, { text: 'Hello' }))).toBe('chatOff');
    await settings(true);
    await chatOf(killua, (chat) => chat.access === 'free');

    await gon.request('POST', '/api/users/Killua/block');
    await chatOf(killua, (chat) => chat.access === 'closed');
    expect(await code(say(killua, id, { text: 'Hello' }))).toBe('chatClosed');
    await gon.request('DELETE', '/api/users/Killua/block');
    await chatOf(killua, (chat) => chat.access === 'free');
  });

  it('does not load the finished games other people follow when a player changes their chat', async () => {
    const { server, gon, killua } = await setup();
    const insert = server.app.db.prepare(
      `insert into games (id, mode, rated, first_player, white_session, white_name, black_session, black_name, status, winner, reason, created_at, updated_at)
       values (?, 'intro', 0, 'white', 's', 'A', 's', 'B', 'ended', 'white', 'resign', 1, 1)`,
    );
    for (let i = 0; i < 20; i++) {
      insert.run(`old${i}`);
      killua.send({ t: 'sub', topic: `game:old${i}` });
      await killua.waitGame(`old${i}`);
    }
    // Out of memory, as after many other games were opened.
    const { games } = server.app;
    for (let i = 0; i < 500; i++) {
      insert.run(`new${i}`);
      games.get(`new${i}`);
    }
    const loaded: string[] = [];
    const { get } = games;
    games.get = (id) => {
      loaded.push(id);
      return get.call(games, id);
    };
    await gon.request('POST', '/api/account/settings', { chat: false });
    await chatOf(killua, (chat) => chat.access === 'opponentOff');
    expect(loaded.filter((id) => id.startsWith('old'))).toEqual([]);
  });

  it('reaches the moderators only with an open report by one player on the other', async () => {
    const { clock, server, gon, killua, id } = await setup();
    const [mod, hisoka] = [client(), client()];
    await signup(mod, 'Netero');
    await signup(hisoka, 'Hisoka');
    makeModerator(server, 'netero');
    const reports = async (status = 'open') => (await mod.request<ReportView[]>('GET', `/api/mod/reports?status=${status}`)).data;
    const report = (c: Client) => c.request('POST', '/api/reports', { username: 'Killua', reason: 'behavior', details: '', gameId: id });

    await say(killua, id, { text: 'You are bad' });
    await say(gon, id, { phrase: 'thanks' });
    // Someone watching the game cannot bring its chat to the moderators.
    expect((await report(hisoka)).status).toBe(200);
    expect((await reports())[0]!.chat).toBeNull();

    clock.now += 1_000;
    expect((await report(gon)).status).toBe(200);
    clock.now += 1_000;
    await say(killua, id, { text: 'After the report' });
    const held = (await reports()).find((entry) => entry.reporter?.name === 'Gon')!;
    expect(held.chat).toEqual([
      { author: 'Killua', text: 'You are bad', phrase: null, at: expect.any(Number) },
      { author: 'Gon', text: null, phrase: 'thanks', at: expect.any(Number) },
    ]);
    expect(await code(mod.request('POST', `/api/games/${id}/chat`, { text: 'Hello' }))).toBe('chatUnavailable');

    // An open report holds the messages past their 30 days; closing it lets them go.
    clock.now += 31 * DAY_MS;
    expect((await mod.request('POST', '/api/login', { username: 'Netero', password: 'segredo123' })).status).toBe(200);
    expect((await reports()).find((entry) => entry.id === held.id)!.chat).toHaveLength(2);
    expect(query(server, 'select * from chat_lines')).toHaveLength(3);
    expect((await mod.request('POST', `/api/mod/reports/${held.id}/close`, { resolution: 'Warned' })).status).toBe(200);
    expect(query(server, 'select * from chat_lines')).toEqual([]);
    expect((await reports('closed'))[0]!.chat).toBeNull();
  });

  it('lets a moderator take away only the chat', async () => {
    const { clock, server, gon, killua, id, view } = await setup();
    const mod = client();
    await signup(mod, 'Netero');
    makeModerator(server, 'netero');
    const act = (route: string, body: object) => mod.request('POST', `/api/mod/users/Killua/${route}`, body);
    expect(await code(gon.request('POST', '/api/mod/users/Killua/suspend-chat', { days: 7, reason: 'x' }))).toBe('notModerator');
    expect(await code(act('suspend-chat', { days: 2, reason: 'Insults' }))).toBe('invalidSuspension');
    expect(await code(act('suspend-chat', { days: 7, reason: '' }))).toBe('reasonRequired');
    expect(await code(act('unsuspend-chat', { reason: 'x' }))).toBe('chatNotSuspended');
    expect((await act('suspend-chat', { days: 7, reason: 'Insults' })).status).toBe(200);

    const until = clock.now + 7 * DAY_MS;
    expect(await chatOf(killua, (chat) => chat.access === 'suspended')).toMatchObject({ suspension: { until, reason: 'Insults' } });
    expect(await code(say(killua, id, { phrase: 'thanks' }))).toBe('chatSuspended');
    const notices = killua.messages.flatMap((m) => (m.t === 'notices' ? m.notices : []));
    expect(notices.at(-1)).toMatchObject({ kind: 'chatSuspended', subject: '7', actor: null });
    expect((await mod.request<ModUserView>('GET', '/api/mod/users/Killua')).data).toMatchObject({ suspension: null, chatSuspension: { until } });
    // The account goes on as usual: the game does too.
    const next = await play(gon, killua, view);
    await play(killua, gon, next);

    expect((await act('unsuspend-chat', { reason: 'Talked it over' })).status).toBe(200);
    expect((await say(killua, id, { text: 'Sorry' })).status).toBe(200);
    await act('suspend-chat', { days: 1, reason: 'Again' });
    clock.now += DAY_MS;
    expect((await say(killua, id, { text: 'Back' })).status).toBe(200);
  });

  it('is in the data copy of who wrote it, and goes after 30 days or with the account', async () => {
    const { clock, server, gon, killua, id } = await setup();
    await say(gon, id, { text: 'Mine' });
    await say(killua, id, { text: 'Theirs' });
    const copy = (await gon.request<{ chat: unknown[]; ageChecked: boolean }>('GET', '/api/account/export')).data;
    expect(copy.ageChecked).toBe(true);
    expect(copy.chat).toEqual([{ gameId: id, text: 'Mine', phrase: null, date: new Date(clock.now).toISOString() }]);
    expect(JSON.stringify(copy)).not.toContain('Theirs');

    gon.send({ t: 'abort', game: id });
    await gon.waitGame(id, (game) => game.status === 'aborted');
    expect((await killua.request('POST', '/api/account/delete', { password: 'segredo123' })).status).toBe(200);
    expect(query(server, 'select text from chat_lines').map((row) => ({ ...row }))).toEqual([{ text: 'Mine' }]);
  });

  it('sends only the latest messages of a long conversation', async () => {
    const { server, gon, id } = await setup(8 * DAY_MS);
    const { user_id } = server.app.db.prepare('select id as user_id from users where username = ?').get('Gon') as { user_id: string };
    const insert = server.app.db.prepare('insert into chat_lines (game_id, user_id, text, created_at) values (?, ?, ?, ?)');
    for (let i = 0; i < CHAT_LINES_MAX + 5; i++) insert.run(id, user_id, `n${i}`, START);
    gon.send({ t: 'sub', topic: `game:${id}` });
    const { lines } = await chatOf(gon, (chat) => chat.lines.length > 0);
    expect(lines).toHaveLength(CHAT_LINES_MAX);
    expect(lines.at(-1)!.text).toBe(`n${CHAT_LINES_MAX + 4}`);
  });
});
