// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { WRAPPED, type AchievementId, type WrappedCommunity, type WrappedPlayer, type WrappedView } from '@ligungi/protocol';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALICE, BOB } from './support/fixtures.ts';
import { failure } from './support/server.ts';
import { click, find, findAll, openSite, pageText, resetSite, server, settle } from './support/site.tsx';
import { navigate } from '../src/core/router.ts';
import { splitSelectors } from '../src/wrapped/capture.ts';
import { activityBars, dailyCalendar, fitGrid, mosaic, sealedEndings, ACHIEVEMENT_STEPS, FLAG_STEPS, MOSAIC_MAX } from '../src/wrapped/wrapped.ts';

const look = { emblem: null, title: null };
const COMMUNITY: WrappedCommunity = {
  games: 1234,
  moves: 7403,
  puzzles: 1631,
  accounts: 94,
  checkmates: 778,
  countries: ['us', 'br', 'jp'],
  mates: { role: 'general', count: 32 },
  longest: { id: 'abcdefgh', moves: 279, white: ALICE, black: BOB },
};

/** Eight days in a row, and one apart. */
const DAYS = ['2026-11-20', ...Array.from({ length: 8 }, (_, i) => `2026-12-${String(i + 3).padStart(2, '0')}`)];

const trait = (mine: number, average: number | null) => ({ mine, average });
const player = (overrides: Partial<WrappedPlayer> = {}): WrappedPlayer => ({
  person: { user: ALICE, look },
  joinedAt: Date.UTC(2026, 11, 10),
  games: { total: 46, rated: 11, casual: 35, wins: 22, draws: 8, losses: 16 },
  days: [
    ['2026-12-10', 4],
    ['2026-12-12', 18],
  ],
  bestStreak: 6,
  endings: [
    { reason: 'mate', games: 24, won: 14, lost: 10 },
    { reason: 'resign', games: 12, won: 7, lost: 5 },
    { reason: 'agreement', games: 6, won: 0, lost: 0 },
    { reason: 'insufficient', games: 2, won: 0, lost: 0 },
    { reason: 'abandon', games: 2, won: 1, lost: 1 },
  ],
  time: 5 * 3_600_000,
  squares: 820,
  sources: { arena: 4, scheduled: 1, correspondence: 3, other: 38 },
  pieces: [
    { role: 'lieutenant', moves: 106 },
    { role: 'general', moves: 74 },
  ],
  mates: { role: 'general', count: 7 },
  bestWin: {
    id: 'eCoo5NNk',
    opponent: { user: BOB, look },
    rating: 1745,
    reason: 'timeout',
    moves: 59,
    fen: '9/9/9/9/9/9/9/9/9 w - intro d w',
    color: 'black',
  },
  rival: { person: { user: BOB, look }, games: 17, wins: 12, draws: 2, losses: 3 },
  opponents: {
    count: 9,
    some: [{ user: BOB, look }],
    top: [
      { person: { user: BOB, look }, games: 17 },
      { person: { user: { id: 'carol-id', name: 'carol' }, look }, games: 6 },
    ],
  },
  style: {
    towers: 63,
    betrayals: 4,
    traits: {
      towers: trait(6.4, 7.1),
      captures: trait(19, 17),
      drops: trait(27, 28),
      betrayals: trait(0.4, 0.2),
      length: trait(43, 45),
      fast: trait(0.05, 0.05),
      night: trait(0.2, null),
    },
  },
  profile: { archetype: 'traitor', also: ['owl'] },
  training: { tried: 140, puzzles: 107, votes: 12, lessons: 68, puzzleRating: [1160, 1250, 1399, 1380], dailyDays: DAYS, records: { storm: 21, streak: 16 } },
  arena: { played: 1, best: { id: 'arena001', rank: 4, startsAt: Date.UTC(2026, 11, 19, 18), games: 4 } },
  achievements: ['traitor', 'snowman'],
  milestones: ['pioneer', 'seasonZero'],
  ...overrides,
});

const view = (overrides: Partial<WrappedView> = {}): WrappedView => ({ year: WRAPPED.year, community: COMMUNITY, player: null, short: null, ...overrides });

const slideIds = () => findAll('.ligungi-wrapped__slide').map((slide) => slide.className.split(' ')[1]);
const current = () => find('.ligungi-wrapped__slide.is-current');

beforeEach(resetSite);
afterEach(() => vi.useRealTimers());

describe('the year in review', () => {
  it('tells a player their year, screen by screen', async () => {
    server.get('/api/wrapped', view({ player: player() }));
    await openSite('/wrapped', { account: ALICE });
    expect(server.callsTo('/api/wrapped')[0]?.query.get('tz')).toBeTruthy();
    expect(slideIds()).toEqual([
      'is-intro',
      'is-games',
      'is-endings',
      'is-share',
      'is-time',
      'is-distance',
      'is-piece',
      'is-best',
      'is-rival',
      'is-sources',
      'is-style',
      'is-profile',
      'is-puzzles',
      'is-daily',
      'is-training',
      'is-achievements',
      'is-community',
      'is-values',
      'is-support',
      'is-card',
    ]);
    expect(current().textContent).toContain('alice');
    await act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })));
    expect(current().classList).toContain('is-games');
    // Away from the screen shown, the numbers stand at their value.
    const slide = (id: string) => find(`.ligungi-wrapped__slide.is-${id}`).textContent;
    expect(slide('share')).toContain('46 of the 1,234 games between players in 2026 were yours');
    expect(slide('share')).toContain('That is 1 in every 27 games.');
    // Both kinds of draw share a seal; a way of ending without one is only counted.
    expect(slide('endings')).toContain('24in checkmate14 by you, 10 against you');
    expect(slide('endings')).toContain('12resignation8draw');
    expect(slide('endings')).toContain('and 2 more that ended another way');
    expect(findAll('.is-endings .ligungi-end-seal')).toHaveLength(3);
    expect(slide('daily')).toContain('8days in a rowand 9 days solved in the year');
    expect(slide('training')).toContain('21Puzzle Storm record16Puzzle Streak record');
    expect(slide('community')).toContain('778 ended in checkmate63% of the games');
    expect(slide('time')).toContain('5:00:00');
    expect(slide('time')).toContain('Enough for a whole 3-hour Arena');
    expect(slide('distance')).toContain('25meters');
    expect(slide('distance')).toContain('That is 22 laps around the edge of the board');
    expect(slide('rival')).toContain('2carol6 games');
    expect(slide('sources')).toContain('38Open games and challenges');
    expect(slide('puzzles')).toContain('107 solved at the first try');
    expect(slide('puzzles')).toContain('Thank you for your 12 votes on puzzles');
    expect(find<HTMLAnchorElement>('.is-support a').href).toContain('ko-fi.com');
    await act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' })));
    expect(current().classList).toContain('is-intro');
    // Every screen is in the page, only the current one for assistive technology.
    const text = pageText();
    expect(text).toContain('1745');
    expect(text).toContain('The Traitor');
    expect(text).toContain('Also: Owl.');
    expect(text).toContain('Arena of December 19');
    expect(text).toContain('Milestones, only in 2026');
    expect(text).toContain('Players from 3 countries');
    expect(findAll('.ligungi-wrapped__slide[aria-hidden="true"]')).toHaveLength(19);
  });

  it('moves on by itself, pauses, and closes', async () => {
    server.get('/api/wrapped', view({ player: player() }));
    await openSite('/wrapped', { account: ALICE });
    const bar = () => find('.ligungi-wrapped__progress b');
    await act(() => void bar().dispatchEvent(new Event('animationend')));
    expect(current().classList).toContain('is-games');
    await act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' })));
    expect(bar().classList).toContain('is-paused');
    await click(findAll<HTMLButtonElement>('.ligungi-wrapped__nav')[1]);
    expect(current().classList).toContain('is-endings');
    await act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    await settle();
    expect(document.querySelector('.ligungi-wrapped')).toBeNull();
  });

  it('leaves out what a player has nothing for, and shows the opponents without a rival', async () => {
    server.get(
      '/api/wrapped',
      view({
        player: player({
          pieces: [],
          mates: null,
          bestWin: null,
          rival: null,
          endings: [{ reason: 'capture', games: 46, won: 30, lost: 16 }],
          time: 0,
          squares: 0,
          sources: { arena: 0, scheduled: 0, correspondence: 0, other: 46 },
          training: { tried: 0, puzzles: 0, votes: 0, lessons: 0, puzzleRating: [], dailyDays: [], records: { storm: null, streak: null } },
          arena: { played: 0, best: null },
          achievements: [],
          milestones: [],
          profile: { archetype: 'balanced', also: [] },
        }),
      }),
    );
    await openSite('/wrapped', { account: ALICE });
    expect(slideIds()).toEqual([
      'is-intro',
      'is-games',
      'is-share',
      'is-rival',
      'is-style',
      'is-profile',
      'is-community',
      'is-values',
      'is-support',
      'is-card',
    ]);
    expect(pageText()).toContain('You met 9 different players, none more than 2 times.');
    expect(pageText()).toContain('The All-rounder');
  });

  it('says how long until the first paper crane to a player without one', async () => {
    const training = { ...player().training, dailyDays: ['2026-12-01', '2026-12-05', '2026-12-06'], records: { storm: null, streak: 9 } };
    server.get('/api/wrapped', view({ player: player({ training }) }));
    await openSite('/wrapped', { account: ALICE });
    const daily = find('.ligungi-wrapped__slide.is-daily');
    expect(daily.textContent).toContain('3days solved in the year');
    expect(daily.textContent).toContain('best run: 2 days');
    expect(daily.textContent).toContain('With 7 days in a row, the first paper crane comes.');
    expect(find('.ligungi-wrapped__slide.is-training').textContent).not.toContain('Puzzle Storm');
  });

  it('shows many achievements and flags smaller, the rest as "+N"', async () => {
    const many: AchievementId[] = [
      'arenaChampion',
      'arenaSecond',
      'arenaThird',
      'seasonChampion',
      'unstoppable',
      'dragon',
      'giantSlayer',
      'traitor',
      'shadow',
      'steady',
      'openedGift',
      'festiveSpirit',
      'snowman',
      'christmasArena',
    ];
    const countries = [
      'us',
      'br',
      'jp',
      'mx',
      'ar',
      'cl',
      'pe',
      'co',
      'ca',
      'fr',
      'de',
      'it',
      'es',
      'pt',
      'gb',
      'nl',
      'be',
      'ch',
      'at',
      'pl',
      'se',
      'no',
      'dk',
      'fi',
      'ie',
      'in',
      'cn',
      'kr',
      'au',
      'nz',
      'za',
      'eg',
    ] as WrappedCommunity['countries'];
    server.get(
      '/api/wrapped',
      view({
        community: { ...COMMUNITY, countries },
        player: player({ achievements: many, arena: { played: 3, best: { id: 'a', rank: 1, startsAt: Date.UTC(2026, 11, 24, 18), games: 9 } } }),
      }),
    );
    await openSite('/wrapped', { account: ALICE });
    const grid = find('.ligungi-wrapped__grid');
    expect(grid.querySelectorAll('svg')).toHaveLength(11);
    expect(grid.textContent).toContain('+3');
    expect(find('.ligungi-wrapped__flags').querySelectorAll('img')).toHaveLength(29);
    expect(find('.ligungi-wrapped__flags').textContent).toContain('+3');
    expect(pageText()).toContain('3 Arenas, the best: Arena of December 24');
  });

  it('says a small share is there, and calls only accounts of the first year the first', async () => {
    const few = player({ joinedAt: Date.UTC(2027, 5, 1), games: { ...player().games, total: 5 } });
    server.get('/api/wrapped', view({ community: { ...COMMUNITY, games: 20_000 }, player: few }));
    await openSite('/wrapped', { account: ALICE });
    expect(find('.ligungi-wrapped__slide.is-share').textContent).toContain('<0.1%');
    expect(document.querySelector('.ligungi-wrapped__tag')).toBeNull();
  });

  it('asks a player with few games for more, and shows the community', async () => {
    server.get('/api/wrapped', view({ short: { games: 3 } }));
    await openSite('/wrapped', { account: ALICE });
    expect(slideIds()).toEqual(['is-short', 'is-community', 'is-values', 'is-support']);
    expect(pageText()).toContain('A year in review needs 5 games against other players. In 2026 you played 3.');
  });

  it('shows a visitor the community, then invites them in', async () => {
    server.get('/api/wrapped', view());
    await openSite('/wrapped');
    expect(slideIds()).toEqual(['is-community', 'is-values', 'is-support', 'is-guest']);
    expect(pageText()).toContain('Your 2027 starts here');
    // It is about ligungi, with buttons a picture would only draw.
    const { buildSlides } = await import('../src/wrapped/slides.tsx');
    expect(buildSlides(view()).find(({ id }) => id === 'guest')?.share).toBe(false);
  });

  it('says when it opens before its day', async () => {
    server.get('/api/wrapped', failure(404, 'wrappedClosed'));
    await openSite('/wrapped', { account: ALICE });
    expect(pageText()).toContain('The year in review opens on January 1.');
  });

  it('is offered on the home page and in the menu while it is new', async () => {
    vi.useFakeTimers({ now: WRAPPED.from + 3_600_000, toFake: ['Date'] });
    await openSite('/', { account: ALICE, wrapped: { own: true, look } });
    expect(find('.ligungi-wrapped-banner').textContent).toContain('Your 2026 on ligungi is ready');
    await click(find('#user_tag'));
    expect(findAll<HTMLAnchorElement>('a[href="/wrapped"]').length).toBeGreaterThan(1);
    vi.setSystemTime(WRAPPED.until);
    await openSite('/settings', { account: ALICE });
    await openSite('/', { account: ALICE });
    expect(pageText()).not.toContain('Your 2026 on ligungi is ready');
    expect(document.querySelector('.ligungi-wrapped-banner')).toBeNull();
  });

  it('promises only the community year to visitors and players with few games', async () => {
    vi.useFakeTimers({ now: WRAPPED.from + 3_600_000, toFake: ['Date'] });
    await openSite('/', { account: ALICE, wrapped: { own: false, look } });
    expect(find('.ligungi-wrapped-banner h2').textContent).toBe("ligungi's 2026 is ready");
    expect(find('.ligungi-wrapped-banner').textContent).not.toContain('Your');
    await resetSite();
    await openSite('/');
    expect(find('.ligungi-wrapped-banner h2').textContent).toBe("ligungi's 2026 is ready");
  });

  it('is a plain line on the home page once opened', async () => {
    vi.useFakeTimers({ now: WRAPPED.from + 3_600_000, toFake: ['Date'] });
    server.get('/api/wrapped', view({ player: player() }));
    await openSite('/wrapped', { account: ALICE, wrapped: { own: true, look } });
    await act(() => navigate('/'));
    await settle();
    expect(document.querySelector('.ligungi-wrapped-banner')).toBeNull();
    expect(find('.ligungi-wrapped-strip').textContent).toContain('Your 2026 on ligungi is ready');
  });

  it('still invites a moderator who looked at it before it opened', async () => {
    vi.useFakeTimers({ now: WRAPPED.from - 3_600_000, toFake: ['Date'] });
    server.get('/api/wrapped', view({ player: player() }));
    await openSite('/wrapped', { account: ALICE, moderator: true });
    vi.setSystemTime(WRAPPED.from + 3_600_000);
    await openSite('/', { account: ALICE, moderator: true, wrapped: { own: true, look } });
    expect(find('.ligungi-wrapped-banner h2').textContent).toBe('Your 2026 on ligungi is ready');
  });
});

describe('the helpers', () => {
  it('draws one bar a day for a short year, one a week for a longer one', () => {
    expect(activityBars([])).toEqual({ weekly: false, bars: [] });
    const short = activityBars([
      ['2026-12-10', 2],
      ['2026-12-12', 5],
    ]);
    expect(short.weekly).toBe(false);
    expect(short.bars.map(({ games }) => games)).toEqual([2, 0, 5]);
    const long = activityBars([
      ['2026-11-01', 1],
      ['2026-11-03', 2],
      ['2026-12-20', 4],
    ]);
    expect(long.weekly).toBe(true);
    expect(long.bars[0]!.games).toBe(3);
    expect(long.bars.at(-1)!.games).toBe(4);
  });

  it('fits pictures in steps', () => {
    expect(fitGrid(2, ACHIEVEMENT_STEPS)).toEqual({ size: 64, shown: 2, more: 0 });
    expect(fitGrid(7, ACHIEVEMENT_STEPS)).toEqual({ size: 50, shown: 7, more: 0 });
    expect(fitGrid(17, ACHIEVEMENT_STEPS)).toEqual({ size: 42, shown: 11, more: 6 });
    expect(fitGrid(45, FLAG_STEPS)).toEqual({ size: 24, shown: 29, more: 16 });
  });

  it('splits selector lists only at their own commas', () => {
    expect(splitSelectors('a, p:not(.x, .y), [data-a="1,2"] b')).toEqual(['a', 'p:not(.x, .y)', '[data-a="1,2"] b']);
  });
});

describe('mosaic', () => {
  const lit = (wins: readonly boolean[]) => wins.filter(Boolean).length;

  it('lights as many squares as puzzles solved at the first try, in proportion past the most it draws', () => {
    expect(mosaic(0, 0)).toEqual({ cols: 1, wins: [] });
    for (const [tried, solved] of [
      [1, 1],
      [7, 0],
      [30, 30],
      [90, 41],
      [200, 158],
    ] as const) {
      const { wins } = mosaic(tried, solved);
      expect([wins.length, lit(wins)]).toEqual([tried, solved]);
    }
    const many = mosaic(1000, 250);
    expect([many.wins.length, lit(many.wins), many.cols]).toEqual([MOSAIC_MAX, 50, 20]);
  });

  it('scatters them instead of drawing stripes, the same way every time', () => {
    const { wins, cols } = mosaic(214, 158);
    expect(mosaic(214, 158).wins).toEqual(wins);
    // Spread evenly, the others came one in every four squares, which lined up from row to row.
    const gaps = wins
      .flatMap((win, i) => (win ? [] : [i]))
      .map((at, i, all) => at - (all[i - 1] ?? 0))
      .slice(1);
    expect(new Set(gaps).size).toBeGreaterThan(6);
    const rows = Array.from({ length: wins.length / cols }, (_, row) => lit(wins.slice(row * cols, (row + 1) * cols)));
    expect(new Set(rows).size).toBeGreaterThan(2);
    expect(mosaic(214, 157).wins).not.toEqual(wins);
  });
});

describe('sealedEndings', () => {
  it('puts the mate first when tied, and counts apart what has no seal', () => {
    const ending = (reason: WrappedPlayer['endings'][number]['reason'], games: number) => ({ reason, games, won: games, lost: 0 });
    const { seals, other } = sealedEndings([ending('abandon', 4), ending('resign', 3), ending('mate', 3), ending('capture', 1)]);
    expect(seals.map(({ reason, games }) => [reason, games])).toEqual([
      ['mate', 3],
      ['resign', 3],
    ]);
    expect(other).toBe(5);
    expect(sealedEndings([ending('abandon', 5)]).seals).toEqual([]);
  });
});

describe('dailyCalendar', () => {
  it('goes from the first puzzle of the day to the end of the year, the latest of the longest runs marked', () => {
    const { best, cells } = dailyCalendar(['2026-11-16', '2026-11-17', '2026-12-01', '2026-12-30', '2026-12-31']);
    expect(best).toBe(2);
    // November 16 was a Monday.
    expect(cells.slice(0, 4)).toEqual([null, 'solved', 'solved', 'missed']);
    expect(cells).toHaveLength(1 + 46);
    expect(cells.slice(-3)).toEqual(['missed', 'best', 'best']);
    expect(cells.filter((cell) => cell === 'solved')).toHaveLength(3);
  });

  it('marks no run when no two days are in a row', () => {
    const { best, cells } = dailyCalendar(['2026-12-01', '2026-12-03']);
    expect(best).toBe(1);
    expect(cells).not.toContain('best');
  });
});
