// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  ARENA,
  TOURNAMENT_CLOCKS,
  defaultEmblem,
  tournamentClock,
  type AccountLook,
  type ArenaPlayerLook,
  type ArenaView,
  type GameView,
  type NoticeView,
  type PlayerArenas,
  type ServerMessage,
  type TimeControl,
  type UserProfile,
} from '@ligungi/protocol';
import { pairRound, rankArena, type PairingCandidate, type PairingWait, type RankingEntry } from '../src/arenas.ts';
import { Looks } from '../src/looks.ts';
import { arenaMessage } from '../src/arena-announce.ts';
import { firstMove, signup, useServer, type Client } from './helpers.ts';

const { start, client } = useServer();

describe('arena pairing', () => {
  const candidate = (id: string, score: number, lastOpponent: string | null = null, colorBalance = 0, freeSince = 0) => ({
    id,
    score,
    rating: 1500,
    lastOpponent,
    colorBalance,
    freeSince,
  });

  const pairCandidates = (free: PairingCandidate[], random: () => number, wait?: PairingWait) => pairRound(free, random, wait).pairs;
  const pairingWaits = (free: PairingCandidate[], wait: PairingWait) => pairRound(free, () => 0, wait).waits;
  const met = (free: PairingCandidate[], wait?: PairingWait) => pairCandidates(free, () => 0, wait).map((p) => [p.white, p.black].sort().join(' '));

  it('pairs neighbours in the standings and benches whoever has been free the shortest', () => {
    const pairs = pairCandidates(
      [
        candidate('a', 6, null, 0, 10),
        candidate('b', 4, null, 0, 50),
        candidate('c', 2, null, 0, 20),
        candidate('d', 0, null, 0, 30),
        candidate('e', 0, null, 0, 40),
      ],
      () => 0,
    );
    expect(pairs.map((p) => [p.white, p.black].sort())).toEqual([
      ['a', 'c'],
      ['d', 'e'],
    ]);
  });

  it('never leaves the last in the standings out round after round', () => {
    // The last one has waited the longest, so it plays; the one who just finished waits.
    const pairs = pairCandidates([candidate('a', 6, null, 0, 100), candidate('b', 4, null, 0, 90), candidate('z', 0, null, 0, 0)], () => 0);
    expect(pairs.map((p) => [p.white, p.black].sort())).toEqual([['b', 'z']]);
  });

  it('avoids the opponent just played when someone else is free', () => {
    const pairs = pairCandidates([candidate('a', 4, 'b'), candidate('b', 4, 'a'), candidate('c', 2), candidate('d', 0)], () => 0);
    expect(pairs.map((p) => [p.white, p.black].sort())).toEqual([
      ['a', 'c'],
      ['b', 'd'],
    ]);
  });

  it('pairs the same two again when nobody else is free', () => {
    expect(pairCandidates([candidate('a', 2, 'b'), candidate('b', 0, 'a')], () => 0)).toHaveLength(1);
  });

  it('gives White to whoever had it less', () => {
    expect(pairCandidates([candidate('a', 2, null, 1), candidate('b', 0, null, -1)], () => 0)).toEqual([{ white: 'b', black: 'a' }]);
  });

  it('lets a player wait a little for an opponent closer in score who is finishing a game', () => {
    const free = [candidate('a', 4), candidate('c', 0)];
    const rested = 8_000;
    // Someone with a's score is still playing: a waits, and c alone cannot be paired.
    expect(pairCandidates(free, () => 0, { now: rested + 5_000, playing: [4], elsewhere: 1 })).toEqual([]);
    // Not past the wait: then a plays whoever is free.
    expect(pairCandidates(free, () => 0, { now: rested + ARENA.pairingWaitSeconds * 1000, playing: [4], elsewhere: 1 })).toHaveLength(1);
    // A free player as close as the one still playing: no wait (c, free the shortest, sits out the odd one).
    const three = [candidate('a', 4), candidate('b', 4), candidate('c', 0, null, 0, 1)];
    expect(pairCandidates(three, () => 0, { now: rested, playing: [4], elsewhere: 1 }).map((p) => [p.white, p.black].sort())).toEqual([['a', 'b']]);
  });

  it('does not pair the same two again while others are still playing, unless the wait runs out', () => {
    const justPlayed = [candidate('a', 4, 'b'), candidate('b', 2, 'a')];
    const rested = 8_000;
    expect(pairCandidates(justPlayed, () => 0, { now: rested + 30_000, playing: [2, 0], elsewhere: 2 })).toEqual([]);
    expect(pairingWaits(justPlayed, { now: rested + 30_000, playing: [2, 0], elsewhere: 2 }).get('a')).toEqual({
      reason: 'repeat',
      since: rested,
      until: rested + ARENA.repeatWaitSeconds * 1000,
    });
    expect(pairCandidates(justPlayed, () => 0, { now: rested + ARENA.repeatWaitSeconds * 1000, playing: [2, 0], elsewhere: 2 })).toHaveLength(1);
    // Someone else resting or reloading the page counts too, though nobody is playing.
    expect(pairingWaits(justPlayed, { now: rested, playing: [], elsewhere: 1 }).get('a')?.reason).toBe('repeat');
    // Nobody else in the Arena: they play again at once.
    expect(pairCandidates(justPlayed, () => 0, { now: rested, playing: [], elsewhere: 0 })).toHaveLength(1);
  });

  // The Christmas Arena of 2026, where the same two met four times in a row while others were free.
  it('benches one of the two who just played when benching the last to finish would pair them again', () => {
    const second = 1000;
    const free = [candidate('first', 6, 'second', 0, 0), candidate('second', 2, 'first', 0, 0), candidate('third', 2, 'other', 0, 100 * second)];
    const wait = { now: 109 * second, playing: [2, 0, 0], elsewhere: 4 };
    expect(met(free, wait)).toEqual(['first third']);
    expect(pairingWaits(free, wait).get('second')?.reason).toBe('repeat');
    // Without a repeat to avoid, the last to finish sits out, with no wait to show.
    const strangers = [candidate('first', 6), candidate('second', 2), candidate('third', 2, 'other', 0, 100 * second)];
    expect(met(strangers, wait)).toEqual(['first second']);
    expect(pairingWaits(strangers, wait).size).toBe(0);
  });

  it('has three players all meet each other, instead of two of them taking turns against the third', () => {
    const last = new Map<string, string>();
    const freeSince = new Map([
      ['strong', 0],
      ['stronger', 0],
      ['weak', 0],
    ]);
    const score = new Map([...freeSince.keys()].map((id) => [id, 0]));
    const games: string[] = [];
    for (let now = 10_000; games.length < 6; now += 600_000) {
      const free = [...freeSince].map(([id, since]) => candidate(id, score.get(id)!, last.get(id) ?? null, 0, since));
      const [pair] = pairCandidates(free, () => 0, { now, playing: [], elsewhere: 0 });
      const ids = [pair!.white, pair!.black].sort();
      last.set(ids[0]!, ids[1]!).set(ids[1]!, ids[0]!);
      // Both finish at once; the weak one always loses, and the stronger one always wins.
      for (const id of ids) freeSince.set(id, now + 500_000);
      const winner = ids.includes('stronger') ? 'stronger' : 'strong';
      score.set(winner, score.get(winner)! + 2);
      games.push(ids.join(' '));
    }
    expect(new Set(games.slice(0, 3)).size).toBe(3);
    expect(new Set(games.slice(3)).size).toBe(3);
  });

  it('pairs a player who arrives late with one of the two who just played each other', () => {
    const now = 700_000;
    const free = [candidate('a', 4, 'b', 0, 600_000), candidate('b', 2, 'a', 0, 600_000), candidate('late', 0, null, 0, 650_000)];
    expect(met(free, { now, playing: [], elsewhere: 0 })).toHaveLength(1);
    expect(met(free, { now, playing: [], elsewhere: 0 })[0]).toContain('late');
  });

  it('keeps the two who just played waiting when the other free players wait for someone closer', () => {
    const second = 1000;
    const free = [candidate('a', 6, 'b', 0, 0), candidate('b', 4, 'a', 0, 0), candidate('c', 2, 'd', 0, 68 * second), candidate('d', 0, 'c', 0, 68 * second)];
    const wait = { now: 78 * second, playing: [0, 2, 2, 4], elsewhere: 4 };
    expect(met(free, wait)).toEqual([]);
    expect([...pairingWaits(free, wait)].map(([id, { reason }]) => [id, reason])).toEqual([
      ['c', 'closer'],
      ['d', 'closer'],
      ['a', 'repeat'],
      ['b', 'repeat'],
    ]);
    // As soon as the others stop waiting, the four play, none against their last opponent.
    expect(met(free, { ...wait, now: 96 * second })).toEqual(['a c', 'b d']);
  });

  it('changes a pair already made rather than leave the last two with only each other', () => {
    expect(met([candidate('a', 8), candidate('b', 6), candidate('c', 4, 'd'), candidate('d', 2, 'c')])).toEqual(['a c', 'b d']);
  });

  it('never pairs the same two again while someone else is around, and leaves nobody out without need', () => {
    let seed = 7;
    const random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
    for (let round = 0; round < 500; round++) {
      const count = 3 + Math.floor(random() * 12);
      const last = new Map<string, string>();
      const ids = Array.from({ length: count }, (_, i) => `p${i}`);
      for (let game = 0; game < count * 2; game++) {
        const [x, y] = [ids[Math.floor(random() * count)]!, ids[Math.floor(random() * count)]!];
        if (x !== y) last.set(x, y).set(y, x);
      }
      const free = ids.map((id) => candidate(id, Math.floor(random() * 10), last.get(id) ?? null, 0, Math.floor(random() * 50)));
      const pairs = pairCandidates(free, random, { now: 10_000, playing: [], elsewhere: 2 });
      const players = pairs.flatMap((p) => [p.white, p.black]);
      expect(new Set(players).size).toBe(players.length);
      for (const p of pairs) expect(last.get(p.white) === p.black || last.get(p.black) === p.white).toBe(false);
      // Whoever is left could only play their last opponent.
      const left = free.filter((c) => !players.includes(c.id));
      for (const a of left) for (const b of left) if (a !== b) expect(last.get(a.id) === b.id || last.get(b.id) === a.id).toBe(true);
    }
  });
});

describe('arena ties', () => {
  const entry = (id: string, score: number, wins: number, opponents = 0, scoredAt = 0): RankingEntry => ({
    id,
    score,
    wins,
    opponents,
    scoredAt,
    joinedAt: 0,
  });

  it("breaks a tie by the games between the tied players, then wins, the opponents' points and who scored first", () => {
    // b beat a, so b goes first although a has more wins.
    expect(rankArena([entry('a', 4, 2), entry('b', 4, 1), entry('c', 0, 0)], [{ white: 'a', black: 'b', winner: 'black' }])).toEqual([
      { id: 'b', tiebreak: 'headToHead' },
      { id: 'a', tiebreak: null },
      { id: 'c', tiebreak: null },
    ]);
    // Three tied, but a and c never met: the games between them do not count, wins do.
    expect(
      rankArena(
        [entry('a', 4, 1), entry('b', 4, 2), entry('c', 4, 2, 6)],
        [
          { white: 'a', black: 'b', winner: 'white' },
          { white: 'b', black: 'c', winner: 'white' },
        ],
      ),
    ).toEqual([
      { id: 'c', tiebreak: 'opponents' },
      { id: 'b', tiebreak: 'wins' },
      { id: 'a', tiebreak: null },
    ]);
    expect(rankArena([entry('a', 2, 1, 0, 20), entry('b', 2, 1, 0, 10)], [])).toEqual([
      { id: 'b', tiebreak: 'first' },
      { id: 'a', tiebreak: null },
    ]);
  });

  it('keeps the places of a finished Arena, naming only a tiebreak that agrees with them', () => {
    const entries = [entry('a', 4, 2), entry('b', 4, 1), entry('c', 4, 0)];
    expect(
      rankArena(
        entries,
        [],
        new Map([
          ['b', 1],
          ['a', 2],
          ['c', 3],
        ]),
      ),
    ).toEqual([
      { id: 'b', tiebreak: null },
      { id: 'a', tiebreak: 'wins' },
      { id: 'c', tiebreak: null },
    ]);
  });
});

describe('arena announcements', () => {
  it('mentions linked players and the role, and names the others', () => {
    const linked = (id: string) => (id === 'u1' ? '111' : null);
    const soonAt = (timeControl: TimeControl) =>
      arenaMessage({ kind: 'soon', arena: 'abc', startsAt: 1_800_000_000_000, timeControl, joined: 5 }, 'https://ligungi.org', '999', linked);
    const soon = soonAt(TOURNAMENT_CLOCKS.fast);
    expect(soon.content).toContain('<@&999>');
    expect(soon.content).toContain('<t:1800000000:t>');
    expect(soon.content).toContain('https://ligungi.org/arena/abc');
    // The clock stored with that Arena.
    expect(soon.content).toContain('Advanced · 10+5 · 3 hours · rated.');
    expect(soonAt(TOURNAMENT_CLOCKS.slow).content).toContain('Advanced · 15+10 · 3 hours · rated.');
    expect(soon.roles).toEqual(['999']);
    const done = arenaMessage(
      {
        kind: 'finished',
        arena: 'abc',
        players: 9,
        podium: [
          { user: { id: 'u1', name: 'marta' }, rank: 1, score: 22 },
          { user: { id: 'u2', name: 'ryo' }, rank: 2, score: 19 },
        ],
        champion: { id: 'u1', name: 'marta' },
        previousChampion: null,
        next: null,
      },
      'https://ligungi.org',
      null,
      linked,
    );
    expect(done.content).toContain('1st <@111>, 22 points');
    expect(done.content).toContain('2nd ryo, 19 points');
    expect(done.users).toEqual(['111']);
  });

  it('says how many players that Arena needed when it did not start', () => {
    const canceled = arenaMessage({ kind: 'canceled', arena: 'abc', joined: 5, needed: 6, next: null }, 'https://ligungi.org', null, () => null);
    expect(canceled.content).toContain('5 players joined, and it needs 6.');
  });
});

describe('weekly arena', () => {
  /** Plays two plies of an Arena game and has `loser` resign, so the other player wins. */
  const win = async (players: Client[], id: string, loserIndex: number) => {
    for (const c of players) c.send({ t: 'sub', topic: `game:${id}` });
    const views = await Promise.all(players.map((c) => c.waitGame(id)));
    let view: GameView = views[0]!;
    for (let ply = 0; ply < 2; ply++) {
      const mover = players.find((_, i) => views[i]!.you === (ply === 0 ? 'white' : 'black'))!;
      mover.send({ t: 'move', game: id, move: firstMove(view), ply: view.moves.length });
      view = await mover.waitGame(id, (g) => g.moves.length === ply + 1);
    }
    players[loserIndex]!.send({ t: 'resign', game: id });
    await players[loserIndex]!.waitGame(id, (g) => g.status === 'ended');
    for (const c of players) c.send({ t: 'unsub', topic: `game:${id}` });
  };

  it('starts with enough players, pairs, scores, finishes and gives trophies', async () => {
    let clock = Date.UTC(2026, 11, 5, 18, 0);
    const server = await start({ now: () => clock });
    const arenas = server.app.arenas;
    const id = arenas.create(clock + 60_000);
    const names = ['ana', 'bia', 'caio', 'davi'];
    const players: Client[] = [];
    for (const name of names) {
      const c = client();
      await signup(c, name);
      await c.connect();
      c.send({ t: 'sub', topic: `arena:${id}` });
      await c.waitFor((m) => m.t === 'arena');
      expect((await c.request('POST', `/api/arena/${id}/join`)).status).toBe(200);
      players.push(c);
    }
    // How they show beside their names, for the streaming overlay.
    await players[0]!.request('POST', '/api/account/profile', { bio: '', country: 'br', links: {} });
    const looks = (await client().request<ArenaPlayerLook[]>('GET', `/api/arena/${id}/players`)).data;
    expect(looks.map((p) => p.user.name).sort()).toEqual(names);
    expect(looks.find((p) => p.user.name === 'ana')).toMatchObject({ country: 'br', look: { title: null } });
    expect((await client().request('GET', '/api/arena/nothere1/players')).status).toBe(404);

    // Not yet: the Arena starts at its time.
    arenas.tick();
    expect(arenas.view(id, null)!.status).toBe('created');

    const games = new Map<string, Client[]>();
    const redirects = (round: number) =>
      Promise.all(
        players.map((c) =>
          c
            .waitFor((m): m is Extract<ServerMessage, { t: 'redirect' }> => m.t === 'redirect')
            .then((m) => {
              const gameId = m.path.slice(1);
              games.set(`${round}:${gameId}`, [...(games.get(`${round}:${gameId}`) ?? []), c]);
            }),
        ),
      );
    for (let round = 0; round < 3; round++) {
      clock += round === 0 ? 60_000 : 10_000;
      const waiting = redirects(round);
      arenas.tick();
      await waiting;
      const pairs = [...games].filter(([key]) => key.startsWith(`${round}:`));
      expect(pairs).toHaveLength(2);
      // ana wins every game she plays; in the other game, the White player wins.
      for (const [key, pair] of pairs) {
        const gameId = key.split(':')[1]!;
        const anaIndex = pair.indexOf(players[0]!);
        const views = await Promise.all(pair.map((c) => c.request<GameView>('GET', `/api/games/${gameId}`)));
        const loser = anaIndex >= 0 ? 1 - anaIndex : views.findIndex((v) => v.data.you === 'black');
        await win(pair, gameId, loser);
      }
      if (round === 0) {
        // Right after a game, the page shows the rest before the next pairing.
        const anaId = arenas.view(id, null)!.standings.find((s) => s.user.name === 'ana')!.user.id;
        expect(arenas.view(id, anaId)!.you!.wait).toEqual({ reason: 'rest', since: clock, until: clock + 8_000 });
      }
    }
    const running = arenas.view(id, null)!;
    expect(running.status).toBe('started');
    const ana = running.standings[0]!;
    expect(ana.user.name).toBe('ana');
    // Two wins, then a doubled third.
    expect(ana.sheet).toEqual([
      { points: 2, doubled: false, berserk: false },
      { points: 2, doubled: false, berserk: false },
      { points: 4, doubled: true, berserk: false },
    ]);
    expect(ana.score).toBe(8);
    expect(ana.fire).toBe(true);

    clock = running.endsAt!;
    arenas.tick();
    const finished = (await players[0]!.request<ArenaView>('GET', `/api/arena/${id}`)).data;
    expect(finished.status).toBe('finished');
    expect(finished.players).toBe(4);
    // Four players: only the champion gets a trophy.
    expect(finished.standings.map((s) => s.trophy)).toEqual(['arenaChampion', null, null, null]);
    const profile = (await players[1]!.request<PlayerArenas>('GET', '/api/users/ana/arenas')).data;
    expect(profile.counts).toEqual({ champion: 1, podium: 0, top: 0, arenas: 1, seasons: 0 });
    expect(profile.trophies[0]).toMatchObject({ kind: 'arenaChampion', place: 1, players: 4, season: 'S0' });
    await players[0]!.waitFor(
      (m) => m.t === 'notices' && m.notices.some((n: NoticeView) => n.kind === 'arenaResult' && n.subject === '1/4/arenaChampion' && n.ref === id),
    );
    // The trophy is an achievement too, and the champion wears the gold until the next Arena.
    const look = (await players[0]!.request<AccountLook>('GET', '/api/account/look')).data;
    expect(look.champion).toBe(true);
    expect(look.achievements).toContainEqual({ id: 'arenaChampion', at: clock, game: null });
    // An Arena of Season 0: every player who played in it has that milestone.
    expect(look.achievements.map(({ id: achievement }) => achievement)).toContain('seasonZero');
    const gold = { symbol: 'tiger', color: 'gold', pattern: 'plain', frame: 'gold' };
    expect((await players[1]!.request('POST', '/api/account/look', { emblem: gold, title: null })).data).toMatchObject({ code: 'lookLocked' });
    expect((await players[0]!.request('POST', '/api/account/look', { emblem: gold, title: 'arenaChampion' })).status).toBe(200);
    const shown = async () => (await client().request<UserProfile>('GET', '/api/users/ana')).data.look;
    expect(await shown()).toEqual({ emblem: gold, title: 'arenaChampion' });
    server.app.db.exec(
      "insert into arenas select 'later', status, mode, clock_initial, clock_increment, duration, min_players, starts_at, started_at, finished_at + 1, season, announced, reminded, created_at from arenas",
    );
    // The frame stays; the color goes back to the one of the player's first emblem.
    const anaId = finished.standings[0]!.user.id;
    expect(new Looks(server.app.db, () => clock).look(anaId)).toMatchObject({
      emblem: { color: defaultEmblem('ana').color, frame: 'gold' },
      title: 'arenaChampion',
    });
    // A rematch is not offered in an Arena game.
    const anaGame = [...games].find(([, pair]) => pair.includes(players[0]!))![0].split(':')[1]!;
    players[0]!.send({ t: 'rematch', game: anaGame, action: 'offer' });
    await players[0]!.waitFor((m) => m.t === 'error' && m.code === 'rematchUnavailable');
  });

  it('rests the engines for everyone from 10 minutes before it until the last game ends', async () => {
    let clock = Date.UTC(2026, 11, 5, 17, 0);
    const { app } = await start({ now: () => clock });
    const { arenas } = app;
    const startsAt = clock + 60 * 60_000;
    const id = arenas.create(startsAt);
    const visitor = client();
    await visitor.connect();
    const rest = async () => ((await visitor.waitFor((m) => m.t === 'engineRest')) as Extract<ServerMessage, { t: 'engineRest' }>).rest;
    expect(await rest()).toBeNull();
    const players: Client[] = [];
    for (const name of ['er1', 'er2', 'er3', 'er4']) {
      const c = client();
      await signup(c, name);
      await c.connect();
      c.send({ t: 'sub', topic: `arena:${id}` });
      await c.waitFor((m) => m.t === 'arena');
      players.push(c);
    }
    clock = startsAt - 10 * 60_000 - 1;
    arenas.tick();
    expect(arenas.engineRest()).toBeNull();
    clock += 1;
    arenas.tick();
    expect(await rest()).toEqual({ stage: 'soon', kind: 'arena', id, startsAt });
    // Too few players yet: it waits, so it has not started.
    clock = startsAt + 60_000;
    arenas.tick();
    expect(arenas.engineRest()?.stage).toBe('soon');
    for (const c of players) await c.request('POST', `/api/arena/${id}/join`);
    const redirects = players.map((c) => c.waitFor((m): m is Extract<ServerMessage, { t: 'redirect' }> => m.t === 'redirect').then((m) => m.path.slice(1)));
    arenas.tick();
    expect(await rest()).toEqual({ stage: 'on', kind: 'arena', id, startsAt });
    // Someone who opens the site now is told too.
    const late = client();
    await late.connect();
    expect(await late.waitFor((m) => m.t === 'engineRest')).toMatchObject({ rest: { stage: 'on' } });

    const gameOf = await Promise.all(redirects);
    clock = arenas.view(id, null)!.endsAt!;
    arenas.tick();
    // Past its end, with games still running.
    expect(arenas.engineRest()?.stage).toBe('on');
    for (const game of new Set(gameOf))
      await win(
        players.filter((_, i) => gameOf[i] === game),
        game,
        1,
      );
    arenas.tick();
    expect(await rest()).toBeNull();
  });

  it('gives the engines back when it is canceled', async () => {
    let clock = Date.UTC(2026, 11, 5, 18, 0);
    const { app } = await start({ now: () => clock });
    app.arenas.create(clock);
    app.arenas.tick();
    expect(app.arenas.engineRest()?.stage).toBe('soon');
    clock += ARENA.startGraceMinutes * 60_000;
    app.arenas.tick();
    expect(app.arenas.engineRest()).toBeNull();
  });

  it('counts the games still running at the end, and gives the final standings once they are over', async () => {
    let clock = Date.UTC(2026, 11, 5, 18, 0);
    const server = await start({ now: () => clock });
    const arenas = server.app.arenas;
    const id = arenas.create(clock);
    const players: Client[] = [];
    for (const name of ['ot1', 'ot2', 'ot3', 'ot4']) {
      const c = client();
      await signup(c, name);
      await c.connect();
      c.send({ t: 'sub', topic: `arena:${id}` });
      await c.waitFor((m) => m.t === 'arena');
      await c.request('POST', `/api/arena/${id}/join`);
      players.push(c);
    }
    const redirects = players.map((c) => c.waitFor((m): m is Extract<ServerMessage, { t: 'redirect' }> => m.t === 'redirect').then((m) => m.path.slice(1)));
    arenas.tick();
    const gameOf = await Promise.all(redirects);
    const [first, second] = [...new Set(gameOf)];
    const pair = (gameId: string) => players.filter((_, i) => gameOf[i] === gameId);

    clock = arenas.view(id, null)!.endsAt!;
    arenas.tick();
    expect(arenas.view(id, null)!.status).toBe('started');
    // Too late to join, though the games go on.
    const late = client();
    await signup(late, 'ot5');
    expect((await late.request('POST', `/api/arena/${id}/join`)).status).toBe(409);

    await win(pair(first!), first!, 1);
    arenas.tick();
    expect(arenas.view(id, null)!.status).toBe('started');
    await win(pair(second!), second!, 1);
    arenas.tick();
    const finished = arenas.view(id, null)!;
    expect(finished.status).toBe('finished');
    expect(finished.standings.map((s) => s.games)).toEqual([1, 1, 1, 1]);
    expect(finished.standings.map((s) => s.score)).toEqual([2, 2, 0, 0]);
  });

  it('pairs the same two again at once when the others who joined never came to the Arena page', async () => {
    let clock = Date.UTC(2026, 11, 5, 18, 0);
    const server = await start({ now: () => clock });
    const arenas = server.app.arenas;
    const id = arenas.create(clock);
    const players: Client[] = [];
    for (const name of ['rp1', 'rp2', 'rp3', 'rp4']) {
      const c = client();
      await signup(c, name);
      await c.connect();
      await c.request('POST', `/api/arena/${id}/join`);
      players.push(c);
    }
    const [one, two] = players as [Client, Client];
    for (const c of [one, two]) {
      c.send({ t: 'sub', topic: `arena:${id}` });
      await c.waitFor((m) => m.t === 'arena');
    }
    const redirect = (c: Client) => c.waitFor((m): m is Extract<ServerMessage, { t: 'redirect' }> => m.t === 'redirect').then((m) => m.path.slice(1));
    const firstGame = redirect(one);
    arenas.tick();
    const gameId = await firstGame;
    await win([one, two], gameId, 1);
    // rp3 and rp4 joined but never opened the Arena: nobody to wait for after the rest.
    clock += 9_000;
    const again = redirect(one);
    arenas.tick();
    expect(await again).not.toBe(gameId);
  });

  it('never takes a streaming overlay for its player on the Arena page', async () => {
    const clock = Date.UTC(2026, 11, 5, 18, 0);
    const server = await start({ now: () => clock });
    const arenas = server.app.arenas;
    const id = arenas.create(clock);
    const players: Client[] = [];
    for (const name of ['ov1', 'ov2', 'ov3', 'ov4']) {
      const c = client();
      await signup(c, name);
      await c.request('POST', `/api/arena/${id}/join`);
      players.push(c);
    }
    // ov1 and ov2 are on the Arena page; ov3 joined earlier and only streams it, with the overlay; ov4 is elsewhere.
    const [one, two, streamer] = players as [Client, Client, Client];
    await streamer.connect({ watching: true });
    for (const c of [one, two]) await c.connect();
    for (const c of [one, two, streamer]) {
      c.send({ t: 'sub', topic: `arena:${id}` });
      await c.waitFor((m) => m.t === 'arena');
    }
    const redirect = one.waitFor((m): m is Extract<ServerMessage, { t: 'redirect' }> => m.t === 'redirect');
    arenas.tick();
    const gameId = (await redirect).path.slice(1);
    const room = server.app.games.get(gameId)!;
    expect(
      Object.values(room.seats)
        .map((seat) => seat.name)
        .sort(),
    ).toEqual(['ov1', 'ov2']);
    expect(server.app.games.live()).toHaveLength(1);
    const view = (await one.request<ArenaView>('GET', `/api/arena/${id}`)).data;
    expect(view.standings.find((s) => s.user.name === 'ov3')!.state).toBe('away');
  });

  it('tells the players who joined but are away from its page that the Arena started', async () => {
    const clock = Date.UTC(2026, 11, 5, 18, 0);
    const server = await start({ now: () => clock });
    const arenas = server.app.arenas;
    const id = arenas.create(clock);
    const players: Client[] = [];
    for (const name of ['st1', 'st2', 'st3', 'st4']) {
      const c = client();
      await signup(c, name);
      await c.connect();
      await c.request('POST', `/api/arena/${id}/join`);
      players.push(c);
    }
    // Three are on the Arena page; the fourth joined earlier and is elsewhere on the site.
    for (const c of players.slice(0, 3)) {
      c.send({ t: 'sub', topic: `arena:${id}` });
      await c.waitFor((m) => m.t === 'arena');
    }
    arenas.tick();
    const started = (c: Client) => c.messages.some((m) => m.t === 'notices' && m.notices.some((n: NoticeView) => n.kind === 'arenaStarted'));
    await players[3]!.waitFor((m) => m.t === 'notices' && m.notices.some((n: NoticeView) => n.kind === 'arenaStarted' && n.ref === id));
    expect(players.slice(0, 3).some(started)).toBe(false);
  });

  it('pauses a player who left when their game is aborted', async () => {
    let clock = Date.UTC(2026, 11, 5, 18, 0);
    const server = await start({ now: () => clock, abortAfterMs: 200 });
    const arenas = server.app.arenas;
    const id = arenas.create(clock);
    const players: Client[] = [];
    for (const name of ['pa1', 'pa2', 'pa3', 'pa4']) {
      const c = client();
      await signup(c, name);
      await c.connect();
      c.send({ t: 'sub', topic: `arena:${id}` });
      await c.waitFor((m) => m.t === 'arena');
      await c.request('POST', `/api/arena/${id}/join`);
      players.push(c);
    }
    const redirects = players.map((c) => c.waitFor((m): m is Extract<ServerMessage, { t: 'redirect' }> => m.t === 'redirect'));
    arenas.tick();
    const games = (await Promise.all(redirects)).map((m) => m.path.slice(1));
    // pa1 leaves without moving; the game is aborted when White's first move does not come.
    players[0]!.disconnect();
    const gameId = games[0]!;
    const room = server.app.games.get(gameId)!;
    // Let the server notice the socket closed, then let the first-move time run out.
    await new Promise((resolve) => setTimeout(resolve, 100));
    clock += 1_000;
    room.tick();
    expect(room.status).toBe('aborted');
    const p1 = (await players[1]!.request<ArenaView>('GET', `/api/arena/${id}`)).data.standings.find((s) => s.user.name === 'pa1')!;
    expect(p1.games).toBe(0);
    expect(p1.state).toBe('paused');
    expect(server.app.db.prepare("select paused from arena_players join users on users.id = arena_players.user_id where users.username = 'pa1'").get()).toEqual(
      { paused: 1 },
    );
  });

  /** Four players on the page of a started Arena, already paired: each with their game. */
  const paired = async (server: Awaited<ReturnType<typeof start>>, now: () => number, names: readonly string[], before?: (c: Client) => Promise<unknown>) => {
    const { arenas } = server.app;
    const id = arenas.create(now());
    const players: Client[] = [];
    for (const name of names) {
      const c = client();
      await signup(c, name);
      await c.connect();
      c.send({ t: 'sub', topic: `arena:${id}` });
      await c.waitFor((m) => m.t === 'arena');
      await c.request('POST', `/api/arena/${id}/join`);
      players.push(c);
    }
    await before?.(players[0]!);
    const redirects = players.map((c) => c.waitFor((m): m is Extract<ServerMessage, { t: 'redirect' }> => m.t === 'redirect'));
    arenas.tick();
    const games = (await Promise.all(redirects)).map((m) => m.path.slice(1));
    const stateOf = async (name: string) =>
      (await players[0]!.request<ArenaView>('GET', `/api/arena/${id}`)).data.standings.find((s) => s.user.name === name)!.state;
    return { id, players, games, stateOf };
  };

  it('pauses whoever let the time for the first move run out, even with the page open, and not their opponent', async () => {
    let clock = Date.UTC(2026, 11, 5, 18, 0);
    const server = await start({ now: () => clock, abortAfterMs: 60_000 });
    const names = ['idle1', 'idle2', 'idle3', 'idle4'];
    const { games, stateOf } = await paired(server, () => clock, names);
    const room = server.app.games.get(games[0]!)!;
    clock += 61_000;
    room.tick();
    expect(room.status).toBe('aborted');
    expect(await stateOf(room.seats.white.name)).toBe('paused');
    expect(await stateOf(room.seats.black.name)).not.toBe('paused');
  });

  it('has no abort by hand: resigning before the first move is a loss', async () => {
    const clock = Date.UTC(2026, 11, 5, 18, 0);
    const server = await start({ now: () => clock });
    const { players, games } = await paired(server, () => clock, ['hand1', 'hand2', 'hand3', 'hand4']);
    const c = players[0]!;
    c.send({ t: 'sub', topic: `game:${games[0]!}` });
    const view = await c.waitGame(games[0]!);
    expect(view.canAbort).toBe(false);
    c.send({ t: 'abort', game: view.id });
    await c.waitFor((m) => m.t === 'error' && m.code === 'cannotAbort');
    c.send({ t: 'resign', game: view.id });
    const ended = await c.waitGame(view.id, (game) => game.status !== 'started');
    expect(ended.status).toBe('ended');
    expect(ended.outcome?.winner).not.toBe(ended.you);
  });

  it('withdraws what a player had open for another live game once the Arena pairs them', async () => {
    const clock = Date.UTC(2026, 11, 5, 18, 0);
    const server = await start({ now: () => clock });
    const friend = client();
    await signup(friend, 'afriend');
    const settings = { mode: 'intro', rated: false, timeControl: { initial: 300, increment: 0 }, color: 'random' };
    const correspondence = { ...settings, timeControl: null, daysPerMove: 3 };
    const open = { seek: '', slow: '', challenge: '' };
    await paired(
      server,
      () => clock,
      ['open1', 'open2', 'open3', 'open4'],
      async (c) => {
        open.seek = (await c.request<{ seekId: string }>('POST', '/api/seeks', settings)).data.seekId;
        open.slow = (await c.request<{ seekId: string }>('POST', '/api/seeks', correspondence)).data.seekId;
        open.challenge = (await c.request<{ id: string }>('POST', '/api/challenges', { ...settings, to: 'afriend' })).data.id;
      },
    );
    expect(open.seek && open.slow && open.challenge).toBeTruthy();
    expect((await friend.request('POST', `/api/seeks/${open.seek}/accept`)).data).toMatchObject({ code: 'seekUnavailable' });
    expect((await friend.request('POST', `/api/challenges/${open.challenge}/accept`)).data).toMatchObject({ code: 'challengeUnavailable' });
    // A correspondence game keeps no one busy: that seek still waits.
    expect((await friend.request('POST', `/api/seeks/${open.slow}/accept`)).status).toBe(200);
  });

  it('lets a player go berserk before their first move only, in Arena games only', async () => {
    let clock = Date.UTC(2026, 11, 5, 18, 0);
    const server = await start({ now: () => clock });
    const arenas = server.app.arenas;
    const id = arenas.create(clock);
    const players: Client[] = [];
    for (const name of ['zk1', 'zk2', 'zk3', 'zk4']) {
      const c = client();
      await signup(c, name);
      await c.connect();
      c.send({ t: 'sub', topic: `arena:${id}` });
      await c.waitFor((m) => m.t === 'arena');
      await c.request('POST', `/api/arena/${id}/join`);
      players.push(c);
    }
    const redirects = players.map((c) => c.waitFor((m): m is Extract<ServerMessage, { t: 'redirect' }> => m.t === 'redirect'));
    arenas.tick();
    const gameId = (await redirects[0]!).path.slice(1);
    const pair = [];
    for (let i = 0; i < players.length; i++) if ((await redirects[i]!).path.slice(1) === gameId) pair.push(players[i]!);
    for (const c of pair) c.send({ t: 'sub', topic: `game:${gameId}` });
    const views = await Promise.all(pair.map((c) => c.waitGame(gameId)));
    const white = pair[views.findIndex((v) => v.you === 'white')]!;
    const black = pair[views.findIndex((v) => v.you === 'black')]!;
    expect(views[0]!.canBerserk).toBe(true);
    white.send({ t: 'berserk', game: gameId });
    const after = await white.waitGame(gameId, (g) => g.berserk.white);
    const half = (views[0]!.timeControl!.initial * 1000) / 2;
    expect(after.clock?.white).toBe(half);
    expect(after.canBerserk).toBe(false);
    // White moves; Black may still go berserk, but not once Black has moved.
    white.send({ t: 'move', game: gameId, move: firstMove(after), ply: 0 });
    const moved = await black.waitGame(gameId, (g) => g.moves.length === 1);
    expect(moved.canBerserk).toBe(true);
    black.send({ t: 'move', game: gameId, move: firstMove(moved), ply: 1 });
    await black.waitGame(gameId, (g) => g.moves.length === 2);
    black.send({ t: 'berserk', game: gameId });
    await black.waitFor((m) => m.t === 'error' && m.code === 'berserkUnavailable');
    // The halved clock and the flag survive a reload of the stored game.
    const stored = server.app.db.prepare('select berserk, clock_white from games where id = ?').get(gameId) as { berserk: string; clock_white: number };
    expect(stored.berserk).toBe('w');
    expect(stored.clock_white).toBeLessThanOrEqual(half);
    // A quick win after berserk scores no extra point.
    black.send({ t: 'resign', game: gameId });
    await white.waitGame(gameId, (g) => g.status === 'ended');
    const me = arenas.view(id, null)!.standings.find((s) => s.games === 1 && s.score > 0)!;
    expect(me.sheet).toEqual([{ points: 2, doubled: false, berserk: false }]);
  });

  it('ranks a season by the best half of its Arenas and crowns the champion once it is over', async () => {
    let clock = Date.UTC(2026, 11, 27, 12, 0);
    const server = await start({ now: () => clock });
    const db = server.app.db;
    const names = ['sa1', 'sa2', 'sa3', 'sa4', 'sa5'];
    const ids: string[] = [];
    for (const name of names) {
      const c = client();
      await signup(c, name);
      ids.push((db.prepare('select id from users where username = ?').get(name) as { id: string }).id);
    }
    // Four finished Arenas in Season 0: two of them count for each player.
    const scores = [
      [10, 2, 8, 3],
      [6, 9, null, null],
      [4, 4, 4, 4],
      [null, null, null, 12],
      [1, 1, 1, 1],
    ];
    for (let a = 0; a < 4; a++) {
      const arenaId = `season${a}x`.slice(0, 8);
      const at = Date.UTC(2026, 11, 5 + a * 7, 18);
      db.prepare(
        `insert into arenas (id, status, mode, clock_initial, clock_increment, duration, min_players, starts_at, started_at, finished_at, season, created_at) values (?, 'finished', 'advanced', 300, 3, 90, 4, ?, ?, ?, 'S0', ?)`,
      ).run(arenaId, at, at, at + 5_400_000, at);
      scores.forEach((row, p) => {
        const score = row[a];
        if (score === null || score === undefined) return;
        db.prepare('insert into arena_players (arena_id, user_id, rating, score, games, scored_at, joined_at) values (?, ?, 1500, ?, 4, ?, ?)').run(
          arenaId,
          ids[p]!,
          score,
          at,
          at,
        );
      });
    }
    const season = server.app.arenas.season('S0')!;
    expect(season.counted).toBe(2);
    expect(season.standings.map((s) => [s.user.name, s.points])).toEqual([
      ['sa1', 18],
      ['sa2', 15],
      ['sa4', 12],
      ['sa3', 8],
      ['sa5', 2],
    ]);
    expect(season.standings[0]!.results.map((r) => r.counted)).toEqual([true, false, true, false]);
    expect(season.standings[0]!.arenas).toBe(4);
    // Not over yet: no trophy.
    server.app.arenas.tick();
    expect(db.prepare(`select count(*) as n from trophies where kind = 'seasonChampion'`).get()).toEqual({ n: 0 });
    clock = Date.UTC(2027, 0, 1, 0, 0, 5);
    server.app.arenas.tick();
    server.app.arenas.tick();
    expect(db.prepare(`select user_id, place, players, season from trophies where kind = 'seasonChampion'`).all()).toEqual([
      { user_id: ids[0], place: 1, players: 5, season: 'S0' },
    ]);
    const after = server.app.arenas.season('S0')!;
    expect(after.over).toBe(true);
    // The season trophy hangs on the last Arena of the season, but that Arena's standings show only its own trophies.
    expect(server.app.arenas.view(after.arenas[3]!.id, null)!.standings.every((s) => s.trophy !== 'seasonChampion')).toBe(true);
    expect(after.standings[0]!.champion).toBe(true);
    const c = client();
    const profile = (await c.request<PlayerArenas>('GET', '/api/users/sa1/arenas')).data;
    expect(profile.counts.seasons).toBe(1);
    expect(profile.seasons[0]).toMatchObject({ season: 'S0', rank: 1, players: 5, points: 18, over: true });
    // The clock is in the first quarter of 2027: a season that never was, or has no Arena yet, does not exist.
    for (const id of ['S9', '2026-Q4', '0000-Q1', '2031-Q2']) expect((await c.request('GET', `/api/arena/season/${id}`)).status, id).toBe(404);
    expect((await c.request<{ season: string }>('GET', '/api/arena/season/2027-Q1')).data.season).toBe('2027-Q1');
    expect((await c.request<{ season: string }>('GET', '/api/arena/season/S0')).data.season).toBe('S0');
  });

  it('waits for missing players, then cancels', async () => {
    let clock = Date.UTC(2026, 11, 5, 18, 0);
    const server = await start({ now: () => clock });
    const arenas = server.app.arenas;
    const id = arenas.create(clock);
    const c = client();
    await signup(c, 'solo');
    expect((await c.request('POST', `/api/arena/${id}/join`)).status).toBe(200);
    arenas.tick();
    expect(arenas.view(id, null)!.status).toBe('created');
    clock += 10 * 60_000;
    arenas.tick();
    expect(arenas.view(id, null)!.status).toBe('canceled');
    expect((await c.request('POST', `/api/arena/${id}/join`)).status).toBe(409);
  });

  it('starts a holiday Arena with two players, even one created when it needed four', async () => {
    let clock = Date.UTC(2026, 11, 26, 18, 0);
    const server = await start({ now: () => clock });
    const arenas = server.app.arenas;
    const holiday = arenas.create(clock);
    server.app.db.prepare('update arenas set min_players = 4 where id = ?').run(holiday);
    const weekly = arenas.create(Date.UTC(2027, 0, 9, 18, 0));
    expect(arenas.view(holiday, null)!.minPlayers).toBe(2);
    expect(arenas.view(weekly, null)!.minPlayers).toBe(4);
    for (const name of ['noel', 'rena']) {
      const c = client();
      await signup(c, name);
      expect((await c.request('POST', `/api/arena/${holiday}/join`)).status).toBe(200);
    }
    arenas.tick();
    expect(arenas.view(holiday, null)!.status).toBe('started');
    clock = Date.UTC(2027, 0, 9, 18, 0);
    arenas.tick();
    expect(arenas.view(weekly, null)!.status).toBe('created');
  });

  it('lets a player leave before the start and requires an account to join', async () => {
    const clock = Date.UTC(2026, 11, 5, 17, 0);
    const server = await start({ now: () => clock });
    const id = server.app.arenas.create(clock + 3_600_000);
    const guest = client();
    expect((await guest.request('POST', `/api/arena/${id}/join`)).status).toBe(401);
    const c = client();
    await signup(c, 'leaver');
    const joined = await c.request<ArenaView>('POST', `/api/arena/${id}/join`);
    expect(joined.data.you).toEqual({ joined: true, paused: false, game: null, wait: null });
    const left = await c.request<ArenaView>('POST', `/api/arena/${id}/pause`);
    expect(left.data.you?.joined).toBe(false);
    expect(left.data.standings).toHaveLength(0);
    expect((await c.request('GET', '/api/arena/nothere')).status).toBe(404);
    const list = await c.request<{ current: ArenaView | null }>('GET', '/api/arena');
    expect(list.data.current?.id).toBe(id);
  });

  it('creates the next weekly Arena on its own', async () => {
    const clock = Date.UTC(2026, 10, 27, 12, 0);
    const server = await start({ now: () => clock, arenas: true });
    const list = server.app.arenas.list(null);
    expect(list.current?.startsAt).toBe(Date.UTC(2026, 11, 5, 18, 0));
    expect(list.current?.season).toBe('S0');
    expect(list.current?.timeControl).toEqual(TOURNAMENT_CLOCKS.fast);
  });

  it("creates each Arena with its week's clock: 10+5 until the rotation starts, then in turn with 15+10", async () => {
    let clock = Date.UTC(2026, 11, 22, 12);
    const server = await start({ now: () => clock, arenas: true });
    const { arenas, db } = server.app;
    const next = () => arenas.list(null).current!;
    const expected: Array<[number, TimeControl]> = [
      // The Christmas and New Year Arenas stay at 10+5.
      [Date.UTC(2026, 11, 26, 18), TOURNAMENT_CLOCKS.fast],
      [Date.UTC(2027, 0, 2, 18), TOURNAMENT_CLOCKS.fast],
      // The first weekend of the rotation, then the second and the third.
      [Date.UTC(2027, 0, 9, 18), TOURNAMENT_CLOCKS.fast],
      [Date.UTC(2027, 0, 16, 18), TOURNAMENT_CLOCKS.slow],
      [Date.UTC(2027, 0, 23, 18), TOURNAMENT_CLOCKS.fast],
    ];
    for (const [startsAt, timeControl] of expected) {
      const arena = next();
      expect([arena.startsAt, arena.timeControl]).toEqual([startsAt, timeControl]);
      db.prepare(`update arenas set status = 'canceled', finished_at = ? where id = ?`).run(startsAt, arena.id);
      clock = startsAt + 60_000;
      arenas.tick();
    }
  });

  it('moves the scheduled Arena to a new weekly clock and length, keeping who joined', async () => {
    const clock = Date.UTC(2026, 10, 27, 12, 0);
    const server = await start({ now: () => clock, arenas: true });
    const id = server.app.arenas.list(null).current!.id;
    const c = client();
    await signup(c, 'early1');
    expect((await c.request('POST', `/api/arena/${id}/join`)).status).toBe(200);
    server.app.db.prepare('update arenas set clock_initial = 300, clock_increment = 3, duration = 90 where id = ?').run(id);
    server.app.arenas.tick();
    const view = server.app.arenas.list(null).current!;
    expect(view.id).toBe(id);
    expect(view.timeControl).toEqual(tournamentClock('arena', view.startsAt));
    expect(view.durationMinutes).toBe(ARENA.durationMinutes);
    expect(server.app.db.prepare('select count(*) as n from arena_players where arena_id = ?').get(id)).toEqual({ n: 1 });
    // One that falls on a 15+10 week but was stored at 10+5 takes its week's clock.
    server.app.db.prepare('update arenas set starts_at = ?, clock_initial = 600, clock_increment = 5 where id = ?').run(Date.UTC(2027, 0, 16, 18), id);
    server.app.arenas.tick();
    expect(server.app.arenas.list(null).current!.timeControl).toEqual(TOURNAMENT_CLOCKS.slow);
  });
});
