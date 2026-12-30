// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { parseMove, type Color } from '@ligungi/engine';
import type { EngineRest, GameView, ModeStats, ModFairPlay, ModGameSignals, ModNetworks, ModUserView, PlayerArenas, StudyList } from '@ligungi/protocol';
import { act } from 'preact/test-utils';
import axe from 'axe-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnalysisInput, AnalysisResult, KomugiEvaluation, RootValue } from '../../src/komugi/analyst.ts';
import type { KomugiAssetsLookup } from '../../src/komugi/client.ts';

/** Komugi as the test plays it: each search waits for the test to answer it. */
const komugi = vi.hoisted(() => ({
  assets: null as unknown as KomugiAssetsLookup,
  lookups: 0,
  asked: [] as {
    input: AnalysisInput;
    ceiling: number;
    roots: boolean;
    update: (evaluation: KomugiEvaluation) => void;
    settle: (result: AnalysisResult) => void;
  }[],
  disposed: 0,
}));
vi.mock('../../src/komugi/client.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  komugiUnsupported: () => null,
  findKomugiAssets: () => {
    komugi.lookups++;
    return Promise.resolve(komugi.assets);
  },
}));
vi.mock('../../src/komugi/analyst.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  KomugiAnalyst: class {
    analyse = (input: AnalysisInput, ceiling: number, update: (evaluation: KomugiEvaluation) => void, roots = false) =>
      new Promise<AnalysisResult>((settle) => komugi.asked.push({ input, ceiling, roots, update, settle }));
    stop = () => undefined;
    retry = () => undefined;
    dispose = () => {
      komugi.disposed++;
      // As the real one does: the search under way ends as cancelled.
      komugi.asked.at(-1)?.settle('cancelled');
    };
  },
}));

const { click, find, findAll, openSite, resetSite, server, settle } = await import('../support/site.tsx');
const { BOB, gameSummary, gameView, me, player, user, userProfile } = await import('../support/fixtures.ts');
const { komugiActionOf } = await import('../../src/komugi/bridge.ts');
const { COMPARE_PLAYOUTS } = await import('../../src/komugi/compare.ts');
const { loadLanguage } = await import('../../src/i18n/index.ts');
const { updatePrefs } = await import('../../src/prefs/prefs.ts');
const { loadSession, logout } = await import('../../src/core/session.ts');

const MOD = user('mod');
const ALICE = user('alice');

beforeEach(async () => {
  // The page of the test before goes first, with the comparison it may have left running.
  await resetSite();
  Object.assign(komugi, { assets: { ortAssets: {}, cardUrl: '/komugi/card-1.json' }, lookups: 0, asked: [], disposed: 0 });
  localStorage.clear();
});

/** A game from the Advanced start: the draft to move 50, then 15 moves of play, move 63 forced (see the unit tests). */
const GAME = [
  ...['M*g3', 'M*a7', 'C*f2', 'Y*i9', 'S*c1', 'F*d9', 'F*d3', 'S*b7', 'L*c3', 'F*h7', 'Y*d3', 'S*h7', 'P*e2', 'J*g8', 'F*h3', 'A*d9'],
  ...['J*c1', 'G*a9', 'Y*f3', 'J*f9', 'P*h3', 'L*e7', 'G*a3', 'A*i9', 'N*b2', 'T*f9', 'T*g1', 'N*e7', 'K*e3', 'Y*f9', 'S*g1', 'R*g8'],
  ...['N*i2', 'C*d8', 'P*b3', 'K*c7', 'R*c2', 'N*e7', 'N*f3', 'N*b7', 'R*c1', 'P*h7', 'J*a2', 'P*c8', 'A*d1', 'R*c7', 'P*c3', 'P*c9'],
  ...['A*a3', 'P*c7', 'e2e1', 'f9e8', 'c1d1=', 'h7h6', 'c1b1', 'e7e8=', 'b2b3=', 'e8g6', 'a3a2=', 'b7a6', 'h3h2', 'f9g8=', 'a3a6=', 'a7b8', 'b1b2'],
];
/** The moves of the play phase, the one the server timed in time trouble (White's move 52) and the forced one included. */
const PLAN = 15;
const SEARCHES = 13;

/** Bob's latest games, newest first: White in all of them but the second. */
const GAMES: ModGameSignals[] = Array.from({ length: 12 }, (_, index) => ({
  id: `game${String(index + 1).padStart(4, '0')}`,
  endedAt: Date.UTC(2026, 11, 20 - index),
  mode: 'advanced',
  timeControl: { initial: 600, increment: 5 },
  color: index === 1 ? 'black' : 'white',
  opponent: 'alice',
  rhythm: null,
  leaves: 0,
  awayMs: 0,
  untrusted: 0,
  exempt: [],
  trouble: [52],
}));

const fairPlay = (games: readonly ModGameSignals[] = GAMES) => {
  server
    .get('/api/users/bob', userProfile(BOB))
    .get('/api/users/bob/games', [])
    .get('/api/users/bob/stats/:mode', {
      mode: 'advanced',
      history: [],
      peak: null,
      lowest: null,
      byColor: { white: { wins: 0, draws: 0, losses: 0 }, black: { wins: 0, draws: 0, losses: 0 } },
      byLength: [],
    } satisfies ModeStats)
    .get('/api/users/bob/arenas', {
      counts: { champion: 0, podium: 0, top: 0, arenas: 0, seasons: 0 },
      seasons: [],
      trophies: [],
      history: [],
    } satisfies PlayerArenas)
    .get('/api/studies', { studies: [], more: false } satisfies StudyList)
    .get('/api/mod/users/:name', { user: BOB, moderator: false, suspension: null, chatSuspension: null, openReports: 1, log: [] } satisfies ModUserView)
    .get('/api/mod/users/:name/networks', { configured: true, networks: 0, accounts: [] } satisfies ModNetworks)
    .get('/api/mod/users/:name/fair-play', { games, tries: [], networks: true } satisfies ModFairPlay);
};

/** Bob's color in the game each search is of: the last game the page asked for. */
let bobPlays: Color = 'white';
const games = (overrides: (id: string) => Partial<GameView> = () => ({})) =>
  server.get('/api/games/:id', (_call, params) => {
    const id = params.id!;
    const signals = GAMES.find((game) => game.id === id)!;
    bobPlays = signals.color;
    const bob = player(BOB, { rating: 1612 });
    const alice = player(ALICE, { rating: 1480 });
    return {
      ...gameView({
        id,
        moves: GAME,
        status: 'ended',
        you: null,
        players: signals.color === 'white' ? { white: bob, black: alice } : { white: alice, black: bob },
      }),
      ...overrides(id),
    } satisfies GameView;
  });

const root = (action: number, score: number, visits: number): RootValue => ({ action, visits, chances: { white: score, draw: 0, black: 1 - score } });
let answered = 0;
/** Answers the search under way: Bob always plays Komugi's choice, Alice a move outside its top 3 that gives up 10 points. */
const answer = async () => {
  const job = komugi.asked[answered++]!;
  const { position, moves } = job.input;
  const played = komugiActionOf(position as never, parseMove(GAME[moves.length]!)!)!;
  const own = (score: number) => (position.turn === 'white' ? score : 1 - score);
  const roots =
    position.turn === bobPlays
      ? [root(played, own(0.6), 200), root(played + 1000, own(0.55), 60), root(played + 2000, own(0.5), 40)]
      : [root(played + 1000, own(0.6), 200), root(played + 2000, own(0.55), 60), root(played + 3000, own(0.52), 40), root(played, own(0.5), 30)];
  await act(async () => {
    job.update({
      chances: { white: 0.5, draw: 0, black: 0.5 },
      value: { white: 0.5, draw: 0, black: 0.5 },
      playouts: COMPARE_PLAYOUTS,
      line: [],
      best: [],
      roots,
    });
    job.settle('done');
  });
  await settle();
};
const answerAll = async () => {
  while (komugi.asked.length > answered) await answer();
};

const button = (label: string) => findAll<HTMLButtonElement>('.ligungi-mod-komugi button').find((element) => element.textContent?.trim() === label);
const section = () => find('.ligungi-mod-komugi');
const rows = () => findAll('.ligungi-mod-komugi__table tbody').map((body) => body.textContent ?? '');
/** The cells of a row of a game (or of the totals, after the games), without its heading. */
const cells = (body: number, row: number) =>
  [...findAll('.ligungi-mod-komugi__table tbody')[body]!.querySelectorAll('tr')[row]!.querySelectorAll('td')].map((cell) => cell.textContent);
const choose = async (count: number) => {
  const select = find<HTMLSelectElement>('#mod-komugi-games');
  select.value = String(count);
  await act(async () => {
    select.dispatchEvent(new Event('change'));
  });
  await settle();
};

describe("the comparison of a player's moves with Komugi's", () => {
  beforeEach(() => {
    answered = 0;
    bobPlays = 'white';
  });

  it('compares the player and their opponents game by game, stops, resumes, and keeps the results in this browser only', async () => {
    fairPlay();
    games();
    await openSite('/@/bob', { account: MOD, moderator: true });
    expect(section().textContent).toContain(`(${COMPARE_PLAYOUTS} simulations`);
    expect(section().textContent).toContain('a strong honest player also matches Komugi often');
    expect(section().textContent).toContain('nothing is sent to the server');
    expect(find<HTMLSelectElement>('#mod-komugi-games').value).toBe('5');
    expect(findAll('#mod-komugi-games option').map((option) => option.textContent)).toEqual(['1 game', '3 games', '5 games', '10 games', '12 games']);
    // Nothing is asked of Komugi before the moderator does.
    expect(komugi.lookups).toBe(0);
    await choose(3);

    await click(button('Compare with Komugi'));
    expect(komugi.asked).toHaveLength(1);
    expect(komugi.asked[0]).toMatchObject({ ceiling: COMPARE_PLAYOUTS, roots: true });
    // The position before the first move of the play phase, with the game that led to it.
    expect(komugi.asked[0]!.input.moves).toHaveLength(50);
    expect(section().textContent).toContain(`Game 1 of 3: 0 of ${PLAN} moves`);
    for (let n = 0; n < 3; n++) await answer();
    // The move in time trouble was skipped without a search.
    expect(komugi.asked.map((job) => job.input.moves.length)).toEqual([50, 51, 53, 54]);
    expect(section().textContent).toContain(`Game 1 of 3: 4 of ${PLAN} moves`);

    await click(button('Stop'));
    answered = komugi.asked.length;
    expect(komugi.disposed).toBe(1);
    expect(section().textContent).not.toContain('Game 1 of 3');
    expect(rows()[0]).toContain(`4 of ${PLAN} moves so far`);
    expect(cells(0, 0)).toEqual(['bob', '1612', '100% (1 of 1)', '100% (1 of 1)', '0', '100%', '1 measured · 1 skipped']);
    expect(cells(0, 1)).toEqual(['alice', '1480', '0% (0 of 2)', '0% (0 of 2)', '10', '0%', '2 measured · 0 skipped']);
    expect(rows()[1]).toContain('Not compared yet.');
    const kept = JSON.parse(localStorage.getItem('ligungi.komugiCompare')!);
    expect(kept).toMatchObject({ v: 2, model: '/komugi/card-1.json', games: [{ id: 'game0001', total: PLAN, done: false }] });
    expect(server.calls.filter((call) => call.method !== 'GET')).toEqual([]);

    // Taken up where it stopped, on to the end of the chosen games.
    await click(button('Continue the comparison'));
    expect(komugi.asked.at(-1)!.input.moves).toHaveLength(54);
    expect(server.callsTo('/api/games/game0001')).toHaveLength(2);
    await answerAll();
    expect(komugi.asked).toHaveLength(SEARCHES * 3 + 1);
    expect(section().textContent).toContain('Every chosen game is compared.');
    expect(button('Continue the comparison')).toBeUndefined();
    // Bob is Black in the second game: his numbers are Black's there.
    expect(cells(1, 0)).toEqual(['bob', '1612', '100% (6 of 6)', '100% (6 of 6)', '0', '100%', '6 measured · 1 skipped']);
    expect(cells(1, 1)).toEqual(['alice', '1480', '0% (0 of 7)', '0% (0 of 7)', '10', '0%', '7 measured · 1 skipped']);
    expect(cells(0, 0)).toEqual(['bob', '1612', '100% (7 of 7)', '100% (7 of 7)', '0', '100%', '7 measured · 1 skipped']);
    expect(cells(0, 1)).toEqual(['alice', '1480', '0% (0 of 6)', '0% (0 of 6)', '10', '0%', '6 measured · 1 skipped']);
    expect(find('.ligungi-mod-komugi__totals th').textContent).toBe('The 3 games compared');
    expect(cells(3, 0)).toEqual(['bob', '1612', '100% (20 of 20)', '100% (20 of 20)', '0', '100%', '20 measured · 3 skipped']);
    expect(cells(3, 1)).toEqual(['Opponents', '1480 on average', '0% (0 of 19)', '0% (0 of 19)', '10', '0%', '19 measured · 3 skipped']);
    expect(section().textContent).toContain('Too few moves to call anything unusual: it takes at least 60 measured moves on each side.');
  });

  it('is forgotten when the moderator signs out, and by whoever is not one', async () => {
    const kept = JSON.stringify({ v: 2, model: '/komugi/card-1.json', games: [] });
    server.get('/api/lobby', { seeks: [], playing: 0, online: 0 }).post('/api/logout', { ok: true });
    await openSite('/', { account: MOD, moderator: true });
    localStorage.setItem('ligungi.komugiCompare', kept);
    server.get('/api/me', me(MOD, { moderator: true }));
    await act(async () => void (await loadSession()));
    expect(localStorage.getItem('ligungi.komugiCompare')).toBe(kept);
    await act(() => logout());
    expect(localStorage.getItem('ligungi.komugiCompare')).toBeNull();
    localStorage.setItem('ligungi.komugiCompare', kept);
    server.get('/api/me', me(ALICE));
    await act(async () => void (await loadSession()));
    expect(localStorage.getItem('ligungi.komugiCompare')).toBeNull();
  });

  it('leaves out a kept game it cannot read', async () => {
    const good = { id: 'game0002', unsupported: true };
    localStorage.setItem(
      'ligungi.komugiCompare',
      JSON.stringify({ v: 2, model: '/komugi/card-1.json', games: [{ id: 'game0001', checks: 'none' }, null, { id: 'game0003', ratings: [1] }, good] }),
    );
    fairPlay();
    await openSite('/@/bob', { account: MOD, moderator: true });
    expect(rows()[0]).toContain('Not compared yet.');
    expect(rows()[1]).not.toContain('Not compared yet.');
    expect(rows()[2]).toContain('Not compared yet.');
  });

  it('keeps beside its own what another tab compared', async () => {
    fairPlay();
    games();
    await openSite('/@/bob', { account: MOD, moderator: true });
    await choose(1);
    await click(button('Compare with Komugi'));
    const other = { id: 'game0009', unsupported: true };
    localStorage.setItem('ligungi.komugiCompare', JSON.stringify({ v: 2, model: '/komugi/card-1.json', games: [other] }));
    await answer();
    const kept = JSON.parse(localStorage.getItem('ligungi.komugiCompare')!) as { games: { id: string }[] };
    expect(kept.games.map((game) => game.id)).toEqual(['game0001', 'game0009']);
    await click(button('Stop'));
  });

  it('says in words what stands out next to the opponents, once both sides have enough measured moves', async () => {
    // Ten games compared before, as the first test leaves them: Bob plays Komugi's choice, Alice gives up 10 points.
    const done = GAMES.slice(0, 10).map((game) => ({
      id: game.id,
      ratings: [1612, 1480],
      total: PLAN,
      done: true,
      checks: Array.from({ length: PLAN }, (_, index) => {
        const ply = 50 + index;
        const side = ply % 2 === 0 ? 0 : 1;
        if (ply === 52) return [ply, side, 1];
        if (ply === 63) return [ply, side, 0];
        return side === (game.color === 'white' ? 0 : 1) ? [ply, side, 1, 1, 0] : [ply, side, 0, 0, 0.1];
      }),
    }));
    localStorage.setItem('ligungi.komugiCompare', JSON.stringify({ v: 2, model: '/komugi/card-1.json', games: done }));
    fairPlay();
    await openSite('/@/bob', { account: MOD, moderator: true });
    expect(find('.ligungi-mod-komugi__totals th').textContent).toBe('The 5 games compared');
    expect(section().textContent).toContain('Too few moves to call anything unusual: it takes at least 60 measured moves on each side.');
    expect(findAll('.ligungi-mod-komugi .ligungi-mod-fairplay__mark')).toEqual([]);

    await choose(10);
    expect(find('.ligungi-mod-komugi__totals th').textContent).toBe('The 10 games compared');
    expect(section().textContent).toContain('Every chosen game is compared.');
    expect(findAll('.ligungi-mod-komugi__totals .ligungi-mod-fairplay__mark').map((mark) => mark.textContent)).toEqual(['100% (69 of 69) (unusual)']);
    expect(findAll('.ligungi-mod-komugi__verdict li').map((item) => item.textContent)).toEqual([
      "Unusual: the player matches Komugi's first choice far more often than their opponents in the same games (100% against 0%). Look at the games before deciding anything.",
    ]);
    expect(komugi.lookups).toBe(0);
    const result = await axe.run(find('.ligungi-mod-fairplay'), { rules: { 'color-contrast': { enabled: false } } });
    expect(result.violations.map((violation) => violation.id)).toEqual([]);

    await loadLanguage('pt');
    await act(async () => updatePrefs({ lang: 'pt' }));
    await settle();
    expect(section().textContent).toContain('Fora do comum: o jogador coincide com a primeira escolha do Komugi');
    expect(find('.ligungi-mod-komugi__totals').textContent).toContain('As 10 partidas comparadas');
  });

  it('starts over with another model of Komugi, or another version of the report', async () => {
    const kept = (v: number) =>
      localStorage.setItem(
        'ligungi.komugiCompare',
        JSON.stringify({
          v,
          model: '/komugi/card-1.json',
          games: [{ id: 'game0001', ratings: [1612, 1480], total: PLAN, done: false, checks: [[50, 0, 1, 1, 0]] }],
        }),
      );
    kept(1);
    fairPlay(GAMES.slice(0, 1));
    games();
    await openSite('/@/bob', { account: MOD, moderator: true });
    expect(rows()).toEqual([]);
    expect(button('Compare with Komugi')).toBeDefined();

    await resetSite();
    kept(2);
    komugi.assets = { ortAssets: {} as never, cardUrl: '/komugi/card-2.json' };
    fairPlay(GAMES.slice(0, 1));
    games();
    await openSite('/@/bob', { account: MOD, moderator: true });
    // Shown as kept, until a run finds another model.
    expect(cells(0, 0)).toEqual(['bob', '1612', '100% (1 of 1)', '100% (1 of 1)', '0', '100%', '1 measured · 0 skipped']);
    await click(button('Continue the comparison'));
    expect(komugi.asked[0]!.input.moves).toHaveLength(50);
    expect(JSON.parse(localStorage.getItem('ligungi.komugiCompare')!)).toMatchObject({ model: '/komugi/card-2.json', games: [] });
  });

  it('waits for the end of a tournament while the engines rest, and stops when a rest begins', async () => {
    const rest: EngineRest = { stage: 'on', kind: 'arena', id: 'arena001', startsAt: Date.UTC(2026, 11, 19, 18) };
    fairPlay();
    games();
    await openSite('/@/bob', { account: MOD, moderator: true });
    await click(button('Compare with Komugi'));
    expect(komugi.asked).toHaveLength(1);
    await act(async () => server.push({ t: 'engineRest', rest }));
    await settle();
    answered = komugi.asked.length;
    expect(komugi.disposed).toBe(1);
    expect(section().textContent).toContain('the report can run after the tournament, once its last game is over');
    expect(button('Continue the comparison')).toBeUndefined();
    const lookups = komugi.lookups;
    await act(async () => server.push({ t: 'engineRest', rest: null }));
    await settle();
    expect(button('Compare with Komugi')).toBeDefined();
    expect(komugi.lookups).toBe(lookups);
  });

  it('leaves out games Komugi does not play, and waits for the end of a live game of the moderator', async () => {
    fairPlay(GAMES.slice(0, 2));
    games((id) => (id === 'game0001' ? { mode: 'intermediate', moves: [] } : {}));
    await openSite('/@/bob', { account: MOD, moderator: true });
    server.get('/api/me', me(MOD, { moderator: true, playing: [gameSummary({ status: 'started', timeControl: { initial: 300, increment: 3 } })] }));
    await click(button('Compare with Komugi'));
    expect(rows()[0]).toContain('Komugi plays only Advanced with the rulebook draft and White first: this game is not compared.');
    expect(find('.ligungi-mod-komugi [role="alert"]').textContent).toBe(
      'You have a game in progress against another player: the comparison can run once it ends.',
    );
    expect(komugi.asked).toEqual([]);
  });

  it('says why when a game does not load or Komugi fails', async () => {
    fairPlay(GAMES.slice(0, 1));
    await openSite('/@/bob', { account: MOD, moderator: true });
    await click(button('Compare with Komugi'));
    expect(find('.ligungi-mod-komugi [role="alert"]').textContent).toBe('A game could not be loaded. Try again.');
    games();
    await click(button('Compare with Komugi'));
    await act(async () => komugi.asked[0]!.settle({ code: 'timeout', message: 'slow' }));
    await settle();
    expect(find('.ligungi-mod-komugi [role="alert"]').textContent).toBe('The comparison stopped. It did not answer in time.');
    komugi.assets = 'missing';
    await click(button('Compare with Komugi'));
    expect(find('.ligungi-mod-komugi [role="alert"]').textContent).toBe("Komugi's network is not installed on this server.");
  });

  it('says so when there is no game to compare', async () => {
    fairPlay([]);
    await openSite('/@/bob', { account: MOD, moderator: true });
    expect(section().textContent).toContain('No rated live game to compare in that time.');
    expect(button('Compare with Komugi')).toBeUndefined();
  });
});
