// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { type GameView, type Me, type ModRatings, type ModUserView, type ReportView, type UserProfile } from '@ligungi/protocol';
import { Client, casual, makeModerator, play, signup, startGame, useServer, type TestServer } from './helpers.ts';

const { start: startServer, client } = useServer();
let server: TestServer | undefined;

describe('moderation', () => {
  const login = (c: Client, username: string) => c.request('POST', '/api/login', { username, password: 'segredo123' });

  it('shows the moderators, and nobody else, who gained rating from accounts that play mostly against them', async () => {
    const day = 86_400_000;
    const now = Date.UTC(2026, 11, 20);
    server = await startServer({ now: () => now });
    const { db } = server.app;
    const names = ['Netero', 'Killua', 'Alluka', 'Canary', 'Gotoh', 'Tsubone', 'Milluki'];
    const players = names.map(() => client());
    for (const [index, name] of names.entries()) await signup(players[index]!, name);
    makeModerator(server, 'Netero');
    const idOf = (name: string) => (db.prepare('select id from users where username = ?').get(name) as { id: string }).id;
    let next = 0;
    const store = (white: string, black: string, count: number, whiteDiff: number, { at = now - day, voided = 0, rated = 1, mode = 'advanced' } = {}) => {
      for (let i = 0; i < count; i++)
        db.prepare(
          `insert into games (id, mode, rated, first_player, white_session, white_user, white_name, white_diff, black_session, black_user, black_name, black_diff,
             status, winner, reason, voided, created_at, ended_at, updated_at)
           values (?, ?, ?, 'white', 'w', ?, ?, ?, 'b', ?, ?, ?, 'ended', 'white', 'resign', ?, ?, ?, ?)`,
        ).run(`rate${String(next++).padStart(4, '0')}`, mode, rated, idOf(white), white, whiteDiff, idOf(black), black, -whiteDiff, voided, at, at, at);
    };
    store('Killua', 'Alluka', 4, 10);
    // From the other side of the board too, and an account with as many games against others.
    store('Canary', 'Killua', 5, -8);
    store('Canary', 'Tsubone', 5, 1, { mode: 'intermediate' });
    // Left out: too few games, too few points, and the games that do not count (voided, too old, not rated).
    store('Killua', 'Gotoh', 3, 40);
    store('Milluki', 'Tsubone', 6, 5);
    store('Killua', 'Alluka', 2, 30, { voided: 1 });
    store('Killua', 'Alluka', 2, 30, { at: now - 91 * day });
    store('Killua', 'Alluka', 2, 30, { rated: 0 });

    const ratings = () => players[0]!.request<ModRatings>('GET', '/api/mod/ratings');
    const account = (name: string) => ({ id: idOf(name), name });
    expect((await ratings()).data).toEqual({
      concentrated: [
        {
          user: account('Killua'),
          points: 80,
          games: 9,
          total: 12,
          sources: [
            { user: account('Alluka'), games: 4, total: 4, points: 40 },
            { user: account('Canary'), games: 5, total: 10, points: 40 },
          ],
        },
      ],
    });
    // One more game with someone else, and Canary no longer plays mostly against Killua.
    store('Canary', 'Tsubone', 1, 1, { mode: 'intermediate' });
    expect((await ratings()).data).toEqual({ concentrated: [] });
    expect((await players[1]!.request('GET', '/api/mod/ratings')).data).toMatchObject({ code: 'notModerator' });
  });

  it('takes reports from players, and only moderators read and close them', async () => {
    server = await startServer();
    const mod = client();
    const a = client();
    const b = client();
    await signup(mod, 'Netero');
    await signup(a, 'Kite');
    await signup(b, 'Genthru');
    expect(makeModerator(server!, 'netero')).toMatchObject({ code: 0, output: 'Netero is now a moderator' });
    expect((await mod.request<Me>('GET', '/api/me')).data.moderator).toBe(true);
    expect((await a.request<Me>('GET', '/api/me')).data.moderator).toBe(false);

    expect((await a.request('POST', '/api/reports', { username: 'kite', reason: 'other', details: '' })).data).toMatchObject({ code: 'cannotReportSelf' });
    expect((await a.request('POST', '/api/reports', { username: 'genthru', reason: 'nope', details: '' })).data).toMatchObject({ code: 'invalidReport' });
    expect((await a.request('POST', '/api/reports', { username: 'genthru', reason: 'name', details: 'x'.repeat(501) })).data).toMatchObject({
      code: 'invalidReport',
    });
    expect((await a.request('POST', '/api/reports', { username: 'genthru', reason: 'name', details: 'Nome ofensivo' })).status).toBe(200);
    expect((await a.request('POST', '/api/reports', { username: 'genthru', reason: 'behavior', details: '' })).data).toMatchObject({ code: 'alreadyReported' });

    expect((await a.request('GET', '/api/mod/reports')).data).toMatchObject({ code: 'notModerator' });
    const [report] = (await mod.request<ReportView[]>('GET', '/api/mod/reports')).data;
    expect(report).toMatchObject({ reason: 'name', details: 'Nome ofensivo', status: 'open', reporter: { name: 'Kite' }, target: { name: 'Genthru' } });
    expect((await mod.request<ModUserView>('GET', '/api/mod/users/genthru')).data).toMatchObject({ openReports: 1, suspension: null, moderator: false });
    expect((await mod.request('POST', `/api/mod/reports/${report!.id}/close`, { resolution: ' ' })).data).toMatchObject({ code: 'reasonRequired' });
    expect((await mod.request('POST', `/api/mod/reports/${report!.id}/close`, { resolution: 'Nome trocado' })).status).toBe(200);
    expect((await mod.request<ReportView[]>('GET', '/api/mod/reports')).data).toEqual([]);
    expect((await mod.request<ReportView[]>('GET', '/api/mod/reports?status=closed')).data[0]).toMatchObject({
      status: 'closed',
      resolution: 'Nome trocado',
      closedBy: 'Netero',
    });

    // Moderators are out of reach of other moderators, themselves included: only the server command changes them.
    expect((await mod.request('POST', '/api/mod/users/netero/suspend', { days: 1, reason: 'teste' })).data).toMatchObject({ code: 'cannotModerateModerator' });

    const exported = (await a.request<{ moderation: { reportsMade: unknown[] } }>('GET', '/api/account/export')).data;
    expect(exported.moderation.reportsMade).toEqual([expect.objectContaining({ player: 'Genthru', reason: 'name', status: 'closed' })]);
  });

  it('suspends a player: out at once, games in progress lost, sign-in refused with the end and the reason', async () => {
    let now = 1_700_000_000_000;
    server = await startServer({ now: () => now });
    const mod = client();
    const a = client();
    const b = client();
    await signup(mod, 'Zeno');
    await signup(a, 'Hisoka');
    await signup(b, 'Illumi');
    makeModerator(server!, 'zeno');
    let { id, view } = await startGame(a, b);
    view = await play(a, b, view);
    view = await play(b, a, view);

    expect((await mod.request('POST', '/api/mod/users/hisoka/suspend', { days: 2, reason: 'Trapaça' })).data).toMatchObject({ code: 'invalidSuspension' });
    expect((await mod.request('POST', '/api/mod/users/hisoka/suspend', { days: 7, reason: 'Trapaça' })).status).toBe(200);
    expect((await b.waitGame(id, (g) => g.status === 'ended')).outcome).toEqual({ winner: 'black', reason: 'abandon' });
    expect((await a.request<Me>('GET', '/api/me')).data.user).toBeNull();
    expect((await login(client(), 'hisoka')).data).toMatchObject({ code: 'accountSuspended', until: now + 7 * 86_400_000, reason: 'Trapaça' });
    const viewed = (await mod.request<ModUserView>('GET', '/api/mod/users/hisoka')).data;
    expect(viewed.suspension).toEqual({ until: now + 7 * 86_400_000, reason: 'Trapaça' });
    expect(viewed.log[0]).toMatchObject({ action: 'suspend', moderator: 'Zeno', details: '7d · Trapaça' });

    // It ends on its own; a permanent one only when a moderator lifts it.
    now += 8 * 86_400_000;
    expect((await login(client(), 'hisoka')).status).toBe(200);
    expect((await mod.request('POST', '/api/mod/users/hisoka/suspend', { days: null, reason: 'Reincidente' })).status).toBe(200);
    expect((await login(client(), 'hisoka')).data).toMatchObject({ code: 'accountSuspended', until: null });
    expect((await mod.request('POST', '/api/mod/users/hisoka/unsuspend', { reason: 'Recurso aceito' })).status).toBe(200);
    expect((await mod.request('POST', '/api/mod/users/hisoka/unsuspend', { reason: 'De novo' })).data).toMatchObject({ code: 'notSuspended' });
    expect((await login(client(), 'hisoka')).status).toBe(200);
  });

  it('renames an offensive name everywhere, its games included', async () => {
    server = await startServer();
    const mod = client();
    const a = client();
    const b = client();
    await signup(mod, 'Kurapika');
    await signup(a, 'Gido');
    await signup(b, 'Riehlvelt');
    makeModerator(server!, 'kurapika');
    let { id, view } = await startGame(a, b);
    view = await play(a, b, view);
    expect((await mod.request('POST', '/api/mod/users/riehlvelt/rename', { username: 'Gido', reason: 'Nome ofensivo' })).data).toMatchObject({
      code: 'usernameTaken',
    });
    expect((await mod.request('POST', '/api/mod/users/riehlvelt/rename', { username: 'a b', reason: 'Nome ofensivo' })).data).toMatchObject({
      code: 'invalidUsername',
    });
    expect((await mod.request('POST', '/api/mod/users/riehlvelt/rename', { username: 'Player42', reason: 'Nome ofensivo' })).status).toBe(200);
    expect((await a.request<GameView>('GET', `/api/games/${id}`)).data.players.black.name).toBe('Player42');
    expect((await a.request('GET', '/api/users/riehlvelt')).status).toBe(404);
    expect((await a.request<UserProfile>('GET', '/api/users/player42')).data.user.name).toBe('Player42');
    expect(server.app.db.prepare('select count(*) as n from games where black_name = ?').get('Riehlvelt')).toEqual({ n: 0 });
    expect((await mod.request<ModUserView>('GET', '/api/mod/users/player42')).data.log[0]).toMatchObject({
      action: 'rename',
      target: 'Player42',
      details: 'Riehlvelt → Player42 · Nome ofensivo',
    });
  });

  it("counts page leaves on the player's own turn in rated games and shows them on reports about the game", async () => {
    server = await startServer();
    const mod = client();
    const a = client();
    const b = client();
    await signup(mod, 'Palm');
    await signup(a, 'Ikalgo');
    await signup(b, 'Welfin');
    makeModerator(server!, 'palm');
    const settle = async (c: Client) => {
      c.send({ t: 'ping' });
      await c.waitFor((m) => m.t === 'pong');
    };
    let { id, view } = await startGame(a, b, { ...casual, rated: true });
    // White (a) to move: a's leaves count, b's do not, since it is not b's turn.
    a.send({ t: 'blur', game: id });
    a.send({ t: 'blur', game: id });
    b.send({ t: 'blur', game: id });
    await Promise.all([settle(a), settle(b)]);
    // Counted in memory only: nothing reaches the database until the game itself is saved, by the move below.
    const stored = (game: string) =>
      Object.fromEntries(
        (server!.app.db.prepare('select color, leaves from game_signals where game_id = ?').all(game) as Array<{ color: string; leaves: number }>).map(
          (row) => [row.color, row.leaves],
        ),
      );
    expect(stored(id)).toEqual({});
    view = await play(a, b, view);
    expect(stored(id)).toEqual({ white: 2, black: 0 });
    b.send({ t: 'blur', game: id });
    await settle(b);
    expect((await b.request('POST', '/api/reports', { username: 'ikalgo', reason: 'cheating', details: '', gameId: id })).status).toBe(200);
    const [report] = (await mod.request<ReportView[]>('GET', '/api/mod/reports')).data;
    expect(report).toMatchObject({ gameId: id, blurs: { target: 2, opponent: 1 } });
    // A game aborted before both players moved keeps nothing, so Black moves before the game ends below.
    view = await play(b, a, view);

    // A casual game counts nothing, and its report says so with no numbers at all.
    const casualGame = await startGame(a, b);
    a.send({ t: 'blur', game: casualGame.id });
    await settle(a);
    expect((await a.request('POST', '/api/reports', { username: 'welfin', reason: 'cheating', details: '', gameId: casualGame.id })).status).toBe(200);
    const reports = (await mod.request<ReportView[]>('GET', '/api/mod/reports')).data;
    expect(reports.find((r) => r.gameId === casualGame.id)).toMatchObject({ blurs: null });
    expect(stored(casualGame.id)).toEqual({});

    // Each player's own counts are in their data download (only in rated games), and go with their account.
    type Exported = { games: Array<{ id: string; fairPlay: { pageLeaves: number } | null }> };
    const exported = (await a.request<Exported>('GET', '/api/account/export')).data.games;
    expect(exported.find((g) => g.id === id)?.fairPlay?.pageLeaves).toBe(2);
    expect(exported.find((g) => g.id === casualGame.id)?.fairPlay).toBeNull();
    for (const game of [id, casualGame.id]) {
      b.send({ t: 'resign', game });
      await a.waitGame(game, (g) => g.status !== 'started');
    }
    expect((await a.request('POST', '/api/account/delete', { password: 'segredo123' })).status).toBe(200);
    expect(stored(id)).toEqual({ black: 1 });
  });

  it('voids a rated game: the loser gets the points back and the result leaves the statistics', async () => {
    server = await startServer();
    const mod = client();
    const a = client();
    const b = client();
    await signup(mod, 'Biscuit');
    await signup(a, 'Knuckle');
    await signup(b, 'Shoot');
    makeModerator(server!, 'biscuit');
    const rating = async (name: string) => (await mod.request<UserProfile>('GET', `/api/users/${name}`)).data.ratings.intro.rating;
    const before = { a: await rating('knuckle'), b: await rating('shoot') };
    let { id, view } = await startGame(a, b, { ...casual, rated: true });
    view = await play(a, b, view);
    view = await play(b, a, view);
    b.send({ t: 'resign', game: id });
    await a.waitGame(id, (g) => g.status === 'ended');
    expect(await rating('knuckle')).toBeGreaterThan(before.a);

    expect((await a.request('POST', `/api/mod/games/${id}/void`, { reason: 'Motor' })).data).toMatchObject({ code: 'notModerator' });
    expect((await mod.request('POST', `/api/mod/games/${id}/void`, { reason: 'Motor' })).status).toBe(200);
    expect([await rating('knuckle'), await rating('shoot')]).toEqual([before.a, before.b]);
    expect((await mod.request<GameView>('GET', `/api/games/${id}`)).data.voided).toBe(true);
    expect((await mod.request<UserProfile>('GET', '/api/users/knuckle')).data.counts).toMatchObject({ wins: 0 });
    expect((await mod.request('POST', `/api/mod/games/${id}/void`, { reason: 'Motor' })).data).toMatchObject({ code: 'gameNotVoidable' });
    const casualGame = await startGame(a, b);
    expect((await mod.request('POST', `/api/mod/games/${casualGame.id}/void`, { reason: 'Motor' })).data).toMatchObject({ code: 'gameNotVoidable' });
  });

  it("keeps of a report only a game its player was in, and shows no one else's page leaves", async () => {
    server = await startServer();
    const [mod, a, b, c] = [client(), client(), client(), client()];
    for (const [player, name] of [
      [mod, 'Palm'],
      [a, 'Ikalgo'],
      [b, 'Welfin'],
      [c, 'Bizeff'],
    ] as const)
      await signup(player, name);
    makeModerator(server!, 'palm');
    const { id } = await startGame(a, b, { ...casual, rated: true });
    a.send({ t: 'blur', game: id });
    a.send({ t: 'ping' });
    await a.waitFor((m) => m.t === 'pong');
    const report = (username: string) => b.request('POST', '/api/reports', { username, reason: 'cheating', details: '', gameId: id });
    expect((await report('bizeff')).status).toBe(200);
    expect((await report('ikalgo')).status).toBe(200);
    const listed = async () =>
      (await mod.request<ReportView[]>('GET', '/api/mod/reports')).data.map(({ target, gameId, blurs }) => [target.name, gameId, blurs?.target ?? null]);
    expect(await listed()).toEqual([
      ['Bizeff', null, null],
      ['Ikalgo', id, 1],
    ]);
    // One stored with such a game before that was checked.
    server.app.db.prepare('update reports set game_id = ?').run(id);
    expect(await listed()).toEqual([
      ['Bizeff', id, null],
      ['Ikalgo', id, 1],
    ]);
  });

  it('closes a report once: a second moderator is told, and nothing they wrote is kept', async () => {
    server = await startServer();
    const [first, second, a, b] = [client(), client(), client(), client()];
    for (const [player, name] of [
      [first, 'Netero'],
      [second, 'Botobai'],
      [a, 'Kite'],
      [b, 'Genthru'],
    ] as const)
      await signup(player, name);
    for (const name of ['netero', 'botobai']) makeModerator(server!, name);
    await a.request('POST', '/api/reports', { username: 'genthru', reason: 'name', details: '' });
    const [report] = (await first.request<ReportView[]>('GET', '/api/mod/reports')).data;
    const close = (c: Client, resolution: string) => c.request('POST', `/api/mod/reports/${report!.id}/close`, { resolution });
    const [one, two] = await Promise.all([close(first, 'Nome trocado'), close(second, 'Sem problema')]);
    expect([one.status, two.status].sort()).toEqual([200, 409]);
    expect([one, two].find(({ status }) => status === 409)!.data).toMatchObject({ code: 'reportClosed' });
    expect(server.app.db.prepare("select count(*) as n from mod_log where action = 'closeReport'").get()).toEqual({ n: 1 });
    expect(server.app.db.prepare("select count(*) as n from notices where kind = 'reportClosed'").get()).toEqual({ n: 1 });
  });

  it('leaves a case a moderator is part of to another one', async () => {
    server = await startServer();
    const [mod, other, a] = [client(), client(), client()];
    for (const [player, name] of [
      [mod, 'Netero'],
      [other, 'Botobai'],
      [a, 'Kite'],
    ] as const)
      await signup(player, name);
    for (const name of ['netero', 'botobai']) makeModerator(server!, name);
    let { id, view } = await startGame(a, mod, { ...casual, rated: true });
    view = await play(a, mod, view);
    view = await play(mod, a, view);
    mod.send({ t: 'resign', game: id });
    await a.waitGame(id, (g) => g.status === 'ended');
    await a.request('POST', '/api/reports', { username: 'netero', reason: 'behavior', details: 'Rude', gameId: id });
    await mod.request('POST', '/api/reports', { username: 'kite', reason: 'behavior', details: '' });
    const listed = async (c: Client) => (await c.request<ReportView[]>('GET', '/api/mod/reports')).data;
    const [aboutMod, byMod] = await listed(other);
    expect([aboutMod!.reporter?.name, byMod!.reporter?.name]).toEqual(['Kite', 'Netero']);

    // The report about them is not there for them, and they decide neither.
    expect((await listed(mod)).map((report) => report.id)).toEqual([byMod!.id]);
    const close = (c: Client, report: ReportView) => c.request('POST', `/api/mod/reports/${report.id}/close`, { resolution: 'Visto' });
    expect((await close(mod, aboutMod!)).data).toMatchObject({ code: 'ownCase' });
    expect((await close(mod, byMod!)).data).toMatchObject({ code: 'ownCase' });
    expect((await mod.request('POST', `/api/mod/games/${id}/void`, { reason: 'Motor' })).data).toMatchObject({ code: 'ownCase' });
    expect((await close(other, byMod!)).status).toBe(200);

    // With nobody else to decide, they can, but are not told who reported them, not even by the log.
    makeModerator(server!, 'botobai', 'remove');
    const alone = await listed(mod);
    expect(alone).toMatchObject([{ id: aboutMod!.id, reporter: null, gameId: null, blurs: null, chat: null, details: 'Rude' }]);
    expect((await close(mod, aboutMod!)).status).toBe(200);
    expect(server.app.db.prepare("select target_name, game_id from mod_log where action = 'closeReport' order by id desc limit 1").get()).toEqual({
      target_name: 'Netero',
      game_id: null,
    });
    // Giving themselves back the points of a game is never theirs to decide.
    expect((await mod.request('POST', `/api/mod/games/${id}/void`, { reason: 'Motor' })).data).toMatchObject({ code: 'ownCase' });
  });
});
