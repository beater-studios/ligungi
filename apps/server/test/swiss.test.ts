// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  SWISS,
  TOURNAMENT_CLOCKS,
  tournamentClock,
  type GameView,
  type NoticeView,
  type ServerMessage,
  type SwissList,
  type SwissView,
  type TimeControl,
} from '@ligungi/protocol';
import { dueColor, pairSwiss, rankSwiss, swissColors, type SwissBoard, type SwissCandidate } from '../src/swiss.ts';
import { swissMessage } from '../src/swiss-announce.ts';
import { firstMove, signup, useServer, type Client } from './helpers.ts';

const { start, client } = useServer();

const player = (id: string, points: number, rating = 1500, overrides: Partial<SwissCandidate> = {}): SwissCandidate => ({
  id,
  points,
  rating,
  opponents: [],
  colors: [],
  hadBye: false,
  ...overrides,
});

const pairsOf = (round: ReturnType<typeof pairSwiss>) => round?.pairs.map((p) => [p.white, p.black].sort().join('-')).sort() ?? null;

describe('swiss pairing', () => {
  it('pairs the top half against the bottom half by rating in the first round, alternating colors by board', () => {
    const round = pairSwiss([player('d', 0, 1500), player('a', 0, 1800), player('c', 0, 1600), player('b', 0, 1700)]);
    expect(round).toEqual({
      pairs: [
        { white: 'a', black: 'c' },
        { white: 'd', black: 'b' },
      ],
      bye: null,
    });
  });

  it('pairs within the score group first and floats a player down when the group is odd', () => {
    expect(pairsOf(pairSwiss([player('a', 2), player('b', 2), player('c', 0), player('d', 0)]))).toEqual(['a-b', 'c-d']);
    // Three on 2 points: the last of them floats down to the best of the next group.
    const round = pairSwiss([
      player('a', 2, 1800),
      player('b', 2, 1700),
      player('c', 2, 1600),
      player('d', 0, 1900),
      player('e', 0, 1400),
      player('f', 0, 1300),
    ]);
    expect(pairsOf(round)).toEqual(['a-b', 'c-d', 'e-f']);
  });

  it('never pairs the same two twice, going back on an earlier choice when needed', () => {
    // a and b met; a first tries c, which leaves b with d, whom b met too: so a plays d and b plays c.
    const round = pairSwiss([
      player('a', 2, 1800, { opponents: ['b'] }),
      player('b', 2, 1700, { opponents: ['a', 'd'] }),
      player('c', 0, 1600),
      player('d', 0, 1500, { opponents: ['b'] }),
    ]);
    expect(pairsOf(round)).toEqual(['a-d', 'b-c']);
  });

  it('gives the bye to the lowest placed player who has not had one, once each', () => {
    expect(pairSwiss([player('a', 0, 1800), player('b', 0, 1700), player('c', 0, 1600)])?.bye).toBe('c');
    const round = pairSwiss([
      player('a', 2, 1800, { opponents: ['b'], colors: ['white'] }),
      player('b', 0, 1700, { opponents: ['a'], colors: ['black'] }),
      player('c', 2, 1600, { hadBye: true }),
    ]);
    expect(round?.bye).toBe('b');
    expect(pairsOf(round)).toEqual(['a-c']);
  });

  it('finds no pairing when everyone already met: the Swiss ends early', () => {
    const met = (id: string, others: string[]) => player(id, 0, 1500, { opponents: others });
    expect(pairSwiss([met('a', ['b', 'c', 'd']), met('b', ['a', 'c', 'd']), met('c', ['a', 'b', 'd']), met('d', ['a', 'b', 'c'])])).toBeNull();
    expect(pairSwiss([met('a', ['b']), met('b', ['a'])])).toBeNull();
    // Three players who all met: whoever gets the bye, the other two would meet again.
    expect(pairSwiss([met('a', ['b', 'c']), { ...met('b', ['a', 'c']), hadBye: true }, { ...met('c', ['a', 'b']), hadBye: true }])).toBeNull();
  });

  it('balances colors, avoids a third game in a row with the same color, and favors the better placed player', () => {
    expect(dueColor([])).toBeNull();
    expect(dueColor(['white'])).toEqual({ color: 'black', strength: 2 });
    expect(dueColor(['white', 'black'])).toEqual({ color: 'white', strength: 1 });
    expect(dueColor(['black', 'black'])).toEqual({ color: 'white', strength: 3 });
    // Both due White: the one who had Black twice in a row gets it, though placed lower.
    expect(swissColors(player('a', 2, 1800, { colors: ['white', 'black'] }), player('b', 2, 1500, { colors: ['black', 'black'] }), 0)).toEqual({
      white: 'b',
      black: 'a',
    });
    // Equal claims: the better placed player gets their color.
    expect(swissColors(player('a', 2, 1800, { colors: ['white'] }), player('b', 2, 1500, { colors: ['white'] }), 0)).toEqual({ white: 'b', black: 'a' });
    expect(swissColors(player('a', 2, 1800, { colors: ['black'] }), player('b', 2, 1500, { colors: ['black'] }), 0)).toEqual({ white: 'a', black: 'b' });
    // Different colors due: each gets theirs.
    expect(swissColors(player('a', 2, 1800, { colors: ['white'] }), player('b', 2, 1500, { colors: ['black'] }), 0)).toEqual({ white: 'b', black: 'a' });
    // Two who would both get White a third time are paired only when nothing else is possible.
    const twiceBlack = { colors: ['black', 'black'] as const };
    const round = pairSwiss([
      player('a', 4, 1800, { ...twiceBlack, opponents: ['x', 'y'] }),
      player('b', 4, 1700, { ...twiceBlack, opponents: ['x', 'y'] }),
      player('c', 4, 1600, { colors: ['white', 'white'], opponents: ['x', 'y'] }),
      player('d', 4, 1500, { colors: ['white', 'white'], opponents: ['x', 'y'] }),
    ]);
    expect(pairsOf(round)).toEqual(['a-c', 'b-d']);
    expect(round?.pairs.every((p) => ['a', 'b'].includes(p.white))).toBe(true);
  });
});

describe('swiss standings', () => {
  const game = (white: string, black: string, winner: 'white' | 'black' | null, status: SwissBoard['status'] = 'ended'): SwissBoard => ({
    white,
    black,
    status,
    winner,
    whitePoints: winner === null ? 1 : winner === 'white' ? 2 : 0,
    blackPoints: winner === null ? 1 : winner === 'black' ? 2 : 0,
  });

  it('ranks by points, then Buchholz, Sonneborn-Berger, wins and rating, with byes and forfeits adding nothing to the tiebreaks', () => {
    const players = ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({ id, rating: 1500 - i * 10 }));
    const scores = rankSwiss(players, [
      game('a', 'b', 'white'),
      game('c', 'd', null),
      { white: 'e', black: null, status: 'bye', winner: null, whitePoints: 2, blackPoints: 0 },
      game('b', 'e', 'white'),
      game('d', 'a', 'black', 'forfeit'),
      game('c', 'e', null),
    ]);
    expect(scores.map((s) => [s.id, s.points, s.buchholz, s.sonnebornBerger, s.wins])).toEqual([
      // a: 4 half points, Buchholz from b only (the forfeit adds nothing), Sonneborn-Berger b's 2 half points twice.
      ['a', 4, 2, 4, 2],
      ['e', 3, 4, 2, 0],
      ['b', 2, 7, 6, 1],
      ['c', 2, 4, 4, 0],
      ['d', 1, 2, 2, 0],
    ]);
  });

  it('falls back to the rating at join when everything else is equal', () => {
    expect(
      rankSwiss(
        [
          { id: 'low', rating: 1400 },
          { id: 'high', rating: 1600 },
        ],
        [],
      ).map((s) => s.id),
    ).toEqual(['high', 'low']);
  });
});

describe('swiss announcements', () => {
  it('pings the role an hour before, and names the podium', () => {
    const linked = (id: string) => (id === 'u1' ? '111' : null);
    const soonAt = (timeControl: TimeControl) =>
      swissMessage({ kind: 'soon', swiss: 'abc', startsAt: 1_800_000_000_000, timeControl, joined: 1 }, 'https://ligungi.org', '999', linked);
    const soon = soonAt(TOURNAMENT_CLOCKS.slow);
    expect(soon.content).toContain('<@&999>');
    expect(soon.content).toContain('<t:1800000000:t>');
    // The clock stored with that Swiss.
    expect(soon.content).toContain('Advanced · 15+10 · 4 rounds · rated.');
    expect(soonAt(TOURNAMENT_CLOCKS.fast).content).toContain('Advanced · 10+5 · 4 rounds · rated.');
    expect(soon.content).toContain('1 player is in so far');
    expect(soon.content).toContain('https://ligungi.org/swiss/abc');
    expect(soon.roles).toEqual(['999']);
    const done = swissMessage(
      {
        kind: 'finished',
        swiss: 'abc',
        players: 6,
        rounds: 4,
        podium: [
          { user: { id: 'u1', name: 'marta' }, rank: 1, points: 3.5 },
          { user: { id: 'u2', name: 'ryo' }, rank: 2, points: 3 },
          { user: { id: 'u3', name: 'ana' }, rank: 3, points: 1 },
        ],
        next: 1_801_000_000_000,
      },
      'https://ligungi.org',
      '999',
      linked,
    );
    expect(done.content).toContain('6 players, 4 rounds');
    expect(done.content).toContain('1st <@111>, 3.5 points');
    expect(done.content).toContain('2nd ryo, 3 points');
    expect(done.content).toContain('3rd ana, 1 point');
    expect(done.content).toContain('Next Swiss: <t:1801000000:F>');
    expect(done.users).toEqual(['111']);
    expect(done.roles).toEqual([]);
    const canceled = swissMessage({ kind: 'canceled', swiss: 'abc', joined: 2, next: null }, 'https://ligungi.org', '999', linked);
    expect(canceled.content).toContain('2 players joined, and it needs 4');
  });
});

describe('swiss tournament', () => {
  type Redirect = Extract<ServerMessage, { t: 'redirect' }>;
  const redirect = (c: Client) => c.waitFor((m): m is Redirect => m.t === 'redirect').then((m) => m.path.slice(1));

  const joinAll = async (id: string, names: string[]) => {
    const players: Client[] = [];
    for (const name of names) {
      const c = client();
      await signup(c, name);
      await c.connect();
      expect((await c.request('POST', `/api/swiss/${id}/join`)).status).toBe(200);
      players.push(c);
    }
    return players;
  };

  /** Plays two plies of a Swiss game and has the player of `loser`'s color resign. */
  const finishGame = async (pair: Client[], gameId: string, loser: 'white' | 'black') => {
    for (const c of pair) c.send({ t: 'sub', topic: `game:${gameId}` });
    const views = await Promise.all(pair.map((c) => c.waitGame(gameId)));
    // No abort in a Swiss: a player who never moves forfeits instead.
    expect(views.every((v) => !v.canAbort)).toBe(true);
    let view: GameView = views[0]!;
    for (let ply = 0; ply < 2; ply++) {
      const mover = pair[views.findIndex((v) => v.you === (ply === 0 ? 'white' : 'black'))]!;
      mover.send({ t: 'move', game: gameId, move: firstMove(view), ply: view.moves.length });
      view = await mover.waitGame(gameId, (g) => g.moves.length === ply + 1);
    }
    const resigning = pair[views.findIndex((v) => v.you === loser)]!;
    resigning.send({ t: 'resign', game: gameId });
    await resigning.waitGame(gameId, (g) => g.status === 'ended');
    for (const c of pair) c.send({ t: 'unsub', topic: `game:${gameId}` });
  };

  it('takes a game nobody showed up for as lost by both, and withdraws them both', async () => {
    let clock = Date.UTC(2027, 0, 10, 18);
    const server = await start({ now: () => clock });
    const { swiss, games } = server.app;
    const id = swiss.create(clock);
    await joinAll(id, ['nb1', 'nb2', 'nb3', 'nb4']);
    swiss.tick();
    const boards = swiss.view(id, null)!.pairings[0]!;
    // Longer than the usual abort: 3 minutes for the first move.
    clock += SWISS.firstMoveMinutes * 60_000 - 1;
    for (const board of boards) games.get(board.game!)!.tick();
    expect(boards.every((board) => games.get(board.game!)!.status === 'started')).toBe(true);
    clock += 1;
    for (const board of boards) games.get(board.game!)!.tick();
    const view = swiss.view(id, null)!;
    expect(view.pairings[0]!.map((p) => [p.status, p.winner])).toEqual([
      ['forfeit', null],
      ['forfeit', null],
    ]);
    expect(view.standings.every((s) => s.withdrawn && s.points === 0 && s.sheet[0]!.result === 'forfeitLoss')).toBe(true);
    // Nobody is left to pair: the Swiss is over.
    expect(view.status).toBe('finished');
  });

  it('cancels after the grace without enough players, and gives the engines back', async () => {
    let clock = Date.UTC(2027, 0, 10, 18);
    const { app } = await start({ now: () => clock });
    const id = app.swiss.create(clock);
    await joinAll(id, ['few1', 'few2', 'few3']);
    app.swiss.tick();
    expect(app.swiss.view(id, null)!.status).toBe('created');
    expect(app.swiss.engineRest()).toEqual({ stage: 'soon', kind: 'swiss', id, startsAt: clock });
    clock += SWISS.startGraceMinutes * 60_000;
    app.swiss.tick();
    expect(app.swiss.view(id, null)!.status).toBe('canceled');
    expect(app.swiss.engineRest()).toBeNull();
    const list = (await client().request<SwissList>('GET', '/api/swiss')).data;
    expect(list.current).toBeNull();
    expect(list.recent).toMatchObject([{ id, status: 'canceled', players: 3, winner: null }]);
  });

  it('runs a whole tournament: join, rounds after the break, a forfeit, a bye, the end, standings and notices', async () => {
    const startsAt = Date.UTC(2027, 0, 10, 18);
    let clock = startsAt - 2 * 60 * 60_000;
    const server = await start({ now: () => clock });
    const { swiss, games } = server.app;
    const id = swiss.create(startsAt);
    const visitor = client();
    await visitor.connect();
    const restMessage = async () => ((await visitor.waitFor((m) => m.t === 'engineRest')) as Extract<ServerMessage, { t: 'engineRest' }>).rest;
    expect(await restMessage()).toBeNull();

    expect((await client().request('POST', `/api/swiss/${id}/join`)).status).toBe(401);
    expect((await client().request('GET', '/api/swiss/nothere1')).status).toBe(404);
    const names = ['sw1', 'sw2', 'sw3', 'sw4', 'sw5'];
    const players = await joinAll(id, names);
    const byName = new Map(names.map((name, i) => [name, players[i]!]));
    // Leaving before the start, and joining again.
    expect((await players[4]!.request<SwissView>('POST', `/api/swiss/${id}/withdraw`)).data.you).toEqual({ joined: false, withdrawn: false, game: null });
    expect((await players[4]!.request<SwissView>('POST', `/api/swiss/${id}/join`)).data.you).toEqual({ joined: true, withdrawn: false, game: null });
    // The page follows it over its topic.
    players[0]!.send({ t: 'sub', topic: `swiss:${id}` });
    expect(await players[0]!.waitFor((m) => m.t === 'swiss')).toMatchObject({ swiss: { id, status: 'created', round: 0 } });

    clock = startsAt - SWISS.reminderMinutes * 60_000;
    swiss.tick();
    await players[1]!.waitFor((m) => m.t === 'notices' && m.notices.some((n: NoticeView) => n.kind === 'swissSoon' && n.ref === id));
    expect(await restMessage()).toEqual({ stage: 'soon', kind: 'swiss', id, startsAt });

    clock = startsAt;
    // The player with the bye is sent nowhere.
    const firstGames = players.map((c) => redirect(c).catch(() => null));
    swiss.tick();
    expect(await restMessage()).toEqual({ stage: 'on', kind: 'swiss', id, startsAt });
    let view = swiss.view(id, null)!;
    expect(view).toMatchObject({ status: 'started', round: 1, nextRoundAt: null });
    // Five players: two games and a bye, for the lowest placed (everyone at the same rating, so the last by id).
    const round1 = view.pairings[0]!;
    expect(round1.filter((p) => p.status === 'playing')).toHaveLength(2);
    const bye = round1.find((p) => p.status === 'bye')!;
    expect(bye.black).toBeNull();
    // Too late to join once it started.
    const late = client();
    await signup(late, 'swlate');
    expect((await late.request<{ code: string }>('POST', `/api/swiss/${id}/join`)).data.code).toBe('swissStarted');

    // Every player with a game was sent to it and told in the bell; the one with the bye was not sent anywhere.
    const gameIds = new Set(round1.flatMap((p) => (p.game ? [p.game] : [])));
    const byePlayer = byName.get(bye.white.name)!;
    for (const [i, c] of players.entries()) if (c !== byePlayer) expect(gameIds.has((await firstGames[i]) ?? '')).toBe(true);
    type Board = (typeof round1)[number] & { readonly game: string; readonly black: NonNullable<(typeof round1)[number]['black']> };
    const [played, forfeited] = round1.filter((p): p is Board => p.game !== null && p.black !== null) as [Board, Board];
    // The bell came just before the redirect.
    const told = byName.get(played.white.name)!.messages;
    expect(
      told.some((m) => m.t === 'notices' && m.notices.some((n: NoticeView) => n.kind === 'swissRound' && n.ref === played.game && n.subject === '1')),
    ).toBe(true);

    // One game is played out: White wins.
    clock += 20 * 60_000;
    await finishGame([byName.get(played.white.name)!, byName.get(played.black.name)!], played.game!, 'black');
    // In the other, Black opens the game but White never moves: Black wins by forfeit and White is withdrawn.
    byName.get(forfeited.black.name)!.send({ t: 'sub', topic: `game:${forfeited.game}` });
    await byName.get(forfeited.black.name)!.waitGame(forfeited.game!);
    clock += SWISS.firstMoveMinutes * 60_000;
    games.get(forfeited.game!)!.tick();
    view = swiss.view(id, null)!;
    expect(view.pairings[0]!.find((p) => p.game === forfeited.game)).toMatchObject({ status: 'forfeit', winner: 'black' });
    const absent = view.standings.find((s) => s.user.name === forfeited.white.name)!;
    expect(absent).toMatchObject({ withdrawn: true, points: 0 });
    expect(absent.sheet).toEqual([{ round: 1, result: 'forfeitLoss', game: forfeited.game, opponent: forfeited.black, color: 'white' }]);
    expect(view.standings.find((s) => s.user.name === forfeited.black.name)!.sheet[0]!.result).toBe('forfeitWin');
    expect(view.standings.find((s) => s.user.name === bye.white.name)!).toMatchObject({ points: 1, sheet: [{ round: 1, result: 'bye' }] });
    // A forfeit is not rated: the absent player's rating is untouched.
    expect(games.get(forfeited.game!)!.view('', null).players.white.ratingDiff).toBeNull();

    // The next round comes 2 minutes after the last game of the round ended.
    expect(view.nextRoundAt).toBe(clock + SWISS.roundBreakMinutes * 60_000);
    clock += SWISS.roundBreakMinutes * 60_000 - 1;
    swiss.tick();
    expect(swiss.view(id, null)!.round).toBe(1);
    clock += 1;
    swiss.tick();
    view = swiss.view(id, null)!;
    expect(view.round).toBe(2);
    // The withdrawn player is not paired again; four left, so no bye.
    expect(view.pairings[1]!.every((p) => p.status === 'playing')).toBe(true);
    expect(view.pairings[1]!.flatMap((p) => [p.white.name, p.black?.name])).not.toContain(forfeited.white.name);

    // A player withdraws during a round: their game goes on, but they are not paired again.
    const leaving = view.pairings[1]![0]!.black!.name;
    const withdrawn = await byName.get(leaving)!.request<SwissView>('POST', `/api/swiss/${id}/withdraw`);
    expect(withdrawn.data.you).toMatchObject({ joined: true, withdrawn: true });

    // Rounds go on until the planned four, or until no pairing without a rematch is left.
    const met = new Set<string>();
    for (const p of view.pairings[0]!) if (p.black) met.add([p.white.name, p.black.name].sort().join('-'));
    while (view.status === 'started') {
      const round = view.pairings[view.round - 1]!;
      for (const p of round) {
        if (!p.black) continue;
        const key = [p.white.name, p.black.name].sort().join('-');
        if (view.round > 1) expect(met.has(key)).toBe(false);
        met.add(key);
      }
      for (const p of round.filter((board) => board.status === 'playing')) {
        clock += 60_000;
        await finishGame([byName.get(p.white.name)!, byName.get(p.black!.name)!], p.game!, 'black');
      }
      clock += SWISS.roundBreakMinutes * 60_000;
      swiss.tick();
      view = swiss.view(id, null)!;
    }
    expect(view.status).toBe('finished');
    expect(view.round).toBeLessThanOrEqual(SWISS.rounds);
    expect(view.nextRoundAt).toBeNull();
    // The standings follow points, then Buchholz, Sonneborn-Berger and wins.
    const order = [...view.standings].sort(
      (a, b) => b.points - a.points || b.buchholz - a.buchholz || b.sonnebornBerger - a.sonnebornBerger || b.wins - a.wins,
    );
    expect(view.standings.map((s) => s.user.name)).toEqual(order.map((s) => s.user.name));
    expect(view.standings.map((s) => s.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(view.standings.every((s) => s.sheet.length === view.round)).toBe(true);
    expect(
      view.standings
        .find((s) => s.user.name === forfeited.white.name)!
        .sheet.slice(1)
        .every((e) => e.result === 'withdrawn'),
    ).toBe(true);
    const champion = view.standings[0]!;
    await byName
      .get(champion.user.name)!
      .waitFor((m) => m.t === 'notices' && m.notices.some((n: NoticeView) => n.kind === 'swissResult' && n.ref === id && n.subject === '1/5'));
    expect(await restMessage()).toBeNull();
    const list = (await client().request<SwissList>('GET', '/api/swiss')).data;
    expect(list.recent[0]).toMatchObject({ id, status: 'finished', players: 5, winner: champion.user });

    // No rematch in a Swiss game.
    const someone = byName.get(played.white.name)!;
    someone.send({ t: 'rematch', game: played.game!, action: 'offer' });
    await someone.waitFor((m) => m.t === 'error' && m.code === 'rematchUnavailable');
    // The game page links back to its Swiss.
    expect((await someone.request<GameView>('GET', `/api/games/${played.game}`)).data.swiss).toBe(id);
  });

  it('keeps a deleted account in a Swiss that started, and drops it from one not started yet', async () => {
    let clock = Date.UTC(2027, 0, 10, 18);
    const server = await start({ now: () => clock });
    const { swiss } = server.app;
    const id = swiss.create(clock);
    const next = swiss.create(clock + 7 * 86_400_000);
    const players = await joinAll(id, ['del1', 'del2', 'del3', 'del4']);
    expect((await players[0]!.request('POST', `/api/swiss/${next}/join`)).status).toBe(200);
    const redirects = players.map((c) => redirect(c));
    swiss.tick();
    const gameOf = await Promise.all(redirects);
    for (const game of new Set(gameOf)) {
      const pair = players.filter((_, i) => gameOf[i] === game);
      clock += 60_000;
      await finishGame(pair, game, 'black');
    }
    const before = swiss.view(id, null)!;
    expect(before.round).toBe(1);
    const leaving = players[0]!;
    expect((await leaving.request('POST', '/api/account/delete', { password: 'segredo123' })).status).toBe(200);
    const after = swiss.view(id, null)!;
    expect(after.standings).toHaveLength(4);
    const ghost = after.standings.find((s) => s.user.deleted)!;
    expect(ghost).toMatchObject({ withdrawn: true });
    // Its opponent still counts it in the tiebreaks.
    expect(after.standings.map((s) => s.buchholz)).toEqual(before.standings.map((s) => s.buchholz));
    expect(swiss.view(next, null)!.standings).toHaveLength(0);
    clock += SWISS.roundBreakMinutes * 60_000;
    swiss.tick();
    const round2 = swiss.view(id, null)!;
    expect(round2.round).toBe(2);
    expect(round2.pairings[1]!.flatMap((p) => [p.white.deleted, p.black?.deleted])).not.toContain(true);
  });

  it('creates the next Swiss on its own, every Sunday, with the clock the Arena of the day before does not play', async () => {
    let clock = Date.UTC(2026, 11, 22, 12);
    const server = await start({ now: () => clock, arenas: true });
    const first = server.app.swiss.list(null).current!;
    expect(first.startsAt).toBe(Date.UTC(2027, 0, 10, 18));
    expect(first.timeControl).toEqual(TOURNAMENT_CLOCKS.slow);
    expect(first.rounds).toBe(SWISS.rounds);
    // Once that one is over, the next Sunday's takes the other clock.
    server.app.db.prepare(`update swiss set status = 'canceled', finished_at = ? where id = ?`).run(clock, first.id);
    clock = Date.UTC(2027, 0, 11, 12);
    server.app.swiss.tick();
    const second = server.app.swiss.list(null).current!;
    expect(second.startsAt).toBe(Date.UTC(2027, 0, 17, 18));
    expect(second.timeControl).toEqual(TOURNAMENT_CLOCKS.fast);
  });

  it('moves the scheduled Swiss to the weekly start, clock and rounds, keeping who joined', async () => {
    const clock = Date.UTC(2026, 11, 22, 12);
    const server = await start({ now: () => clock, arenas: true });
    const { db, swiss } = server.app;
    const id = swiss.list(null).current!.id;
    const c = client();
    await signup(c, 'early1');
    expect((await c.request('POST', `/api/swiss/${id}/join`)).status).toBe(200);
    // Stored by an older schedule: a Wednesday at 22:00 UTC, another clock and rounds, already announced.
    db.prepare('update swiss set starts_at = ?, clock_initial = 300, clock_increment = 3, rounds = 5, announced = 1, reminded = 1 where id = ?').run(
      Date.UTC(2027, 0, 6, 22),
      id,
    );
    swiss.tick();
    const view = swiss.list(null).current!;
    expect(view.id).toBe(id);
    expect(view.startsAt).toBe(Date.UTC(2027, 0, 10, 18));
    expect(view.timeControl).toEqual(tournamentClock('swiss', view.startsAt));
    expect(view.rounds).toBe(SWISS.rounds);
    expect(view.standings).toHaveLength(1);
    // Moved to a new start, it is reminded and announced again.
    expect(db.prepare('select announced, reminded from swiss where id = ?').get(id)).toEqual({ announced: 0, reminded: 0 });
    // One on the schedule stays where it is and only takes the clock of its own weekend.
    db.prepare('update swiss set starts_at = ?, clock_initial = 900, clock_increment = 10 where id = ?').run(Date.UTC(2027, 0, 17, 18), id);
    swiss.tick();
    const later = swiss.list(null).current!;
    expect(later.startsAt).toBe(Date.UTC(2027, 0, 17, 18));
    expect(later.timeControl).toEqual(TOURNAMENT_CLOCKS.fast);
    expect(swiss.list(null).recent).toHaveLength(0);
  });
});
