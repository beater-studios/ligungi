// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initialPosition, parseMove, type Color, type Move } from '@ligungi/engine';
import { puzzlePositions } from '@ligungi/content';
import { PUZZLES } from '@ligungi/content/puzzles';
import {
  ALL_ACHIEVEMENTS,
  defaultEmblem,
  MILESTONE_ACHIEVEMENTS,
  type AchievementId,
  type AccountLook,
  type AchievementsView,
  type AchievementView,
  type NoticeView,
  type UserProfile,
} from '@ligungi/protocol';
import { describe, expect, it } from 'vitest';
import { winningFeats } from '../src/achievements.ts';
import { Looks } from '../src/looks.ts';

const isMilestone = (id: AchievementId): boolean => (MILESTONE_ACHIEVEMENTS as readonly AchievementId[]).includes(id);
import { PERMANENT_SUSPENSION } from '../src/moderation.ts';
import { casual, makeModerator, play, signup, startGame, useServer, type Client, type TestServer } from './helpers.ts';

const { start: startServer, client } = useServer();

describe('what the winner did in a game', () => {
  const games = PUZZLES.map((puzzle) => {
    const positions = puzzlePositions(puzzle);
    return { mate: puzzle.kind === 'mate', winner: positions[0]!.turn, game: { moves: puzzle.line.map((text) => parseMove(text)!), positions } };
  });
  const lastRole = ({ moves, positions }: (typeof games)[number]['game']) => {
    const last = moves[moves.length - 1]!;
    return last.kind === 'drop' ? last.role : last.kind === 'move' ? positions[moves.length - 1]!.board[last.from]!.at(-1)!.role : null;
  };
  const mate = (winner: Color) => ({ winner, reason: 'mate' }) as const;

  it('sees a mate given with the Ninja, not a game won in another way', () => {
    const { winner, game } = games.find((one) => one.mate && lastRole(one.game) === 'spy')!;
    expect(winningFeats(game, mate(winner))).toContain('shadow');
    expect(winningFeats(game, { winner, reason: 'resign' })).not.toContain('shadow');
    const other = games.find((one) => one.mate && lastRole(one.game) !== 'spy')!;
    expect(winningFeats(other.game, mate(other.winner))).not.toContain('shadow');
  });

  it('sees betrayal by the winner only', () => {
    const swap: Move = { kind: 'drop', role: 'tactician', to: 12, betray: [0] };
    const game = { moves: [swap], positions: [initialPosition('intro')] };
    expect(winningFeats(game, { winner: 'white', reason: 'resign' })).toEqual(['traitor']);
    expect(winningFeats(game, { winner: 'black', reason: 'resign' })).toEqual([]);
    expect(winningFeats({ ...game, moves: [{ ...swap, betray: [] }] }, { winner: 'white', reason: 'resign' })).toEqual([]);
    expect(winningFeats(game, { winner: null, reason: 'agreement' })).toEqual([]);
  });
});

describe('achievements and looks', () => {
  const setRating = (server: TestServer, name: string, rating: number, deviation = 80) =>
    server.app.db
      .prepare(
        `insert into ratings (user_id, mode, rating, deviation, volatility, games) select id, 'intro', ?, ?, 0.06, 20 from users where username = ?
         on conflict (user_id, mode) do update set rating = excluded.rating, deviation = excluded.deviation`,
      )
      .run(rating, deviation, name);
  /** White (`a`) wins a game after one move each. */
  const beat = async (a: Client, b: Client, settings: object = { ...casual, rated: true }): Promise<string> => {
    const { id, view } = await startGame(a, b, settings);
    await play(b, a, await play(a, b, view));
    b.send({ t: 'resign', game: id });
    await a.waitGame(id, (game) => game.status === 'ended');
    return id;
  };
  /** The look without the milestones, which depend on the day the test runs (Pioneer: accounts from 2026). */
  const look = async (c: Client) => {
    const data = (await c.request<AccountLook>('GET', '/api/account/look')).data;
    return { ...data, achievements: data.achievements.filter(({ id }) => !isMilestone(id)) };
  };
  const ids = (list: readonly AchievementView[]) => list.map(({ id }) => id);
  const pair = async (server: TestServer, [first, second]: readonly [string, string], ratings: readonly [number, number], deviation = 80) => {
    const [a, b] = [client(), client()];
    await signup(a, first);
    await signup(b, second);
    setRating(server, first, ratings[0], deviation);
    setRating(server, second, ratings[1], deviation);
    return [a, b] as const;
  };

  it('come with a rated game, tell the player, and give a title and parts for the emblem', async () => {
    const server = await startServer();
    const [gon, hisoka] = await pair(server, ['Gon', 'Hisoka'], [1500, 1850]);
    const doubled = { symbol: 'fox', color: 'sand', pattern: 'rings', frame: 'double' };
    expect(await look(gon)).toEqual({ emblem: null, title: null, achievements: [], champion: false, holidays: expect.any(Boolean) });
    expect((await gon.request('POST', '/api/account/look', { emblem: doubled, title: null })).data).toMatchObject({ code: 'lookLocked' });

    const casualGame = await beat(gon, hisoka, casual);
    expect((await look(gon)).achievements).toEqual([]);
    const game = await beat(gon, hisoka);
    expect(game).not.toBe(casualGame);
    expect((await look(gon)).achievements).toEqual([
      { id: 'giantSlayer', at: expect.any(Number), game },
      { id: 'steady', at: expect.any(Number), game },
    ]);
    expect(ids((await look(hisoka)).achievements)).toEqual(['dragon', 'steady']);
    await gon.waitFor((m) => m.t === 'notices' && m.notices.some((n: NoticeView) => n.kind === 'achievement' && n.subject === 'giantSlayer' && n.ref === game));

    const beetle = { ...doubled, symbol: 'beetle' };
    expect((await gon.request<AccountLook>('POST', '/api/account/look', { emblem: beetle, title: 'giantSlayer' })).data).toMatchObject({
      emblem: beetle,
      title: 'giantSlayer',
    });
    const profile = (await hisoka.request<UserProfile>('GET', '/api/users/Gon')).data;
    expect(profile.look).toEqual({ emblem: beetle, title: 'giantSlayer' });
    expect(ids(profile.achievements).filter((id) => !isMilestone(id))).toEqual(['giantSlayer', 'steady']);
    const { view } = await startGame(gon, hisoka);
    expect(view.players.white.look).toEqual(profile.look);
    expect(view.players.black.look).toEqual({ emblem: null, title: null });

    for (const body of [{}, { emblem: { ...beetle, symbol: 'marshal' }, title: null }, { emblem: null, title: 'king' }])
      expect((await gon.request('POST', '/api/account/look', body)).data).toMatchObject({ code: 'invalidEmblem' });
    expect((await gon.request('POST', '/api/account/look', { emblem: null, title: 'dragon' })).data).toMatchObject({ code: 'lookLocked' });
    expect((await client().request('GET', '/api/account/look')).status).toBe(401);
  });

  it('are counted for everyone, without the banned, and each player is told their own', async () => {
    const server = await startServer();
    const [gon, hisoka] = await pair(server, ['Gon', 'Hisoka'], [1500, 1850]);
    const game = await beat(gon, hisoka);
    const all = async (c: Client) => (await c.request<AchievementsView>('GET', '/api/achievements')).data;
    expect(await all(client())).toMatchObject({ players: { steady: 2, giantSlayer: 1, dragon: 1, shadow: 0 }, yours: null });
    expect(Object.keys((await all(client())).players)).toHaveLength(ALL_ACHIEVEMENTS.length);
    expect((await all(gon)).yours).toContainEqual({ id: 'giantSlayer', at: expect.any(Number), game });
    server.app.db.prepare("update users set suspended_until = ? where username = 'Hisoka'").run(PERMANENT_SUSPENSION);
    expect((await all(gon)).players).toMatchObject({ steady: 1, dragon: 0 });
  });

  it('do not come from a provisional rating', async () => {
    const server = await startServer();
    const [gon, hisoka] = await pair(server, ['Gon', 'Hisoka'], [1200, 1900], 300);
    await beat(gon, hisoka);
    expect((await look(gon)).achievements).toEqual([]);
    expect((await look(hisoka)).achievements).toEqual([]);
  });

  it('go with a voided game, unless something else gives them', async () => {
    const server = await startServer();
    const [gon, hisoka] = await pair(server, ['Gon', 'Hisoka'], [1500, 1850]);
    const mod = client();
    await signup(mod, 'Netero');
    makeModerator(server, 'Netero');
    const game = await beat(gon, hisoka);
    const emblem = { symbol: 'beetle', color: 'sand', pattern: 'rings', frame: 'double' };
    await gon.request('POST', '/api/account/look', { emblem, title: 'giantSlayer' });
    expect((await mod.request('POST', `/api/mod/games/${game}/void`, { reason: 'Motor' })).status).toBe(200);
    const after = await look(gon);
    expect(ids(after.achievements)).toEqual(['steady']);
    // The symbol and the title go too; what is still theirs stays.
    expect(after).toMatchObject({ emblem: { ...emblem, symbol: defaultEmblem('Gon').symbol }, title: null });
  });

  it('take a voided game out of a run of five Arena wins', async () => {
    const server = await startServer();
    const [gon, hisoka] = await pair(server, ['Gon', 'Hisoka'], [1500, 1500]);
    const mod = client();
    await signup(mod, 'Netero');
    makeModerator(server, 'Netero');
    const { db } = server.app;
    const idOf = (name: string) => (db.prepare('select id from users where username = ?').get(name) as { id: string }).id;
    db.exec(`insert into arenas (id, status, mode, clock_initial, clock_increment, duration, min_players, starts_at, season, created_at)
      values ('arena001', 'finished', 'intro', 600, 5, 180, 4, 0, 'S0', 0)`);
    // Six wins in a row, the third in a real game: without it, five are left; then without another one, four.
    const played = [await beat(gon, hisoka), await beat(gon, hisoka)];
    const games = ['g1', 'g2', played[0]!, played[1]!, 'g5', 'g6'];
    const insert =
      db.prepare(`insert into arena_pairings (game_id, arena_id, white_user, black_user, white_rating, black_rating, status, winner, counted, created_at, ended_at)
      values (?, 'arena001', ?, ?, 1500, 1500, 'ended', 'white', 1, ?, ?)`);
    games.forEach((game, i) => insert.run(game, idOf('Gon'), idOf('Hisoka'), i, i));
    const voidGame = async (game: string) => expect((await mod.request('POST', `/api/mod/games/${game}/void`, { reason: 'Motor' })).status).toBe(200);
    await voidGame(played[0]!);
    expect((await look(gon)).achievements).toContainEqual({ id: 'unstoppable', at: 5, game: 'g6' });
    await voidGame(played[1]!);
    expect(ids((await look(gon)).achievements)).not.toContain('unstoppable');
  });

  it('are given once, when the server starts, for the games played before they existed', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'ligungi-'));
    try {
      const databasePath = join(folder, 'ligungi.db');
      const first = await startServer({ databasePath });
      const [gon, hisoka] = await pair(first, ['Gon', 'Hisoka'], [1500, 1850]);
      const game = await beat(gon, hisoka);
      const before = (await look(gon)).achievements;
      first.app.db.exec("delete from achievements; delete from notices; update users set achievements_checked = 0 where username = 'Gon'");
      for (const c of [gon, hisoka]) c.disconnect();
      await first.close();

      await startServer({ databasePath });
      const again = client();
      again.cookie = gon.cookie;
      expect((await look(again)).achievements).toEqual([before[0], { id: 'steady', at: expect.any(Number), game: null }]);
      expect(before[0]!.game).toBe(game);
      const other = client();
      other.cookie = hisoka.cookie;
      expect((await look(other)).achievements).toEqual([]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('are in the data export and go with the account', async () => {
    const server = await startServer();
    const [gon, hisoka] = await pair(server, ['Gon', 'Hisoka'], [1500, 1850]);
    await beat(gon, hisoka);
    await gon.request('POST', '/api/account/look', { emblem: null, title: 'steady' });
    const data = (await gon.request<{ look: unknown; achievements: Array<{ achievement: string }> }>('GET', '/api/account/export')).data;
    expect(data.look).toEqual({ emblem: null, title: 'steady' });
    expect(data.achievements.map(({ achievement }) => achievement).filter((id) => !isMilestone(id as AchievementId))).toEqual(['giantSlayer', 'steady']);
    expect((await gon.request('POST', '/api/account/delete', { password: 'segredo123' })).status).toBe(200);
    expect(server.app.db.prepare('select count(*) as n from achievements where user_id not in (select id from users)').get()).toMatchObject({ n: 0 });
  });
});

describe('achievements with levels', () => {
  it('keep each level with its date, give the achievement with the first, and go away whole', async () => {
    const server = await startServer();
    const look = async (c: Client) => (await c.request<AccountLook>('GET', '/api/account/look')).data;
    const gon = client();
    await signup(gon, 'gon');
    const { db } = server.app;
    const looks = new Looks(db, Date.now);
    const id = (db.prepare('select id from users').get() as { id: string }).id;
    expect(looks.grantLevel(id, 'veteran', 1, 1000)).toBe(true);
    expect(looks.grantLevel(id, 'veteran', 1, 5000)).toBe(false);
    expect(looks.grantLevel(id, 'veteran', 2, 2000)).toBe(true);
    expect((await look(gon)).achievements).toEqual([
      {
        id: 'veteran',
        at: 1000,
        game: null,
        levels: [
          { level: 1, at: 1000 },
          { level: 2, at: 2000 },
        ],
      },
    ]);
    expect((await look(gon)).levels).toEqual({ veteran: 2 });
    looks.take(id, 'veteran');
    expect((await look(gon)).achievements).toEqual([]);
    expect(looks.grantLevel(id, 'veteran', 1, 3000)).toBe(true);
    expect((await look(gon)).achievements[0]!.levels).toEqual([{ level: 1, at: 3000 }]);
  });
});
