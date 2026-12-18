// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { WRAPPED, type AchievementId, type WrappedCommunity, type WrappedPlayer, type WrappedView } from '@ligungi/protocol';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALICE, BOB } from './support/fixtures.ts';
import { failure } from './support/server.ts';
import { click, find, findAll, openSite, pageText, resetSite, server, settle } from './support/site.tsx';
import { splitSelectors } from '../src/wrapped/capture.ts';
import { activityBars, fitGrid, ACHIEVEMENT_STEPS, FLAG_STEPS } from '../src/wrapped/wrapped.ts';

const look = { emblem: null, title: null };
const COMMUNITY: WrappedCommunity = {
  games: 1234,
  moves: 7403,
  puzzles: 1631,
  accounts: 94,
  countries: ['us', 'br', 'jp'],
  mates: { role: 'general', count: 32 },
  longest: { id: 'abcdefgh', moves: 279, white: ALICE, black: BOB },
};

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
  training: { tried: 140, puzzles: 107, votes: 12, lessons: 68, puzzleRating: [1160, 1250, 1399, 1380] },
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
    expect(findAll('.ligungi-wrapped__slide[aria-hidden="true"]')).toHaveLength(17);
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
    expect(current().classList).toContain('is-share');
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
          time: 0,
          squares: 0,
          sources: { arena: 0, scheduled: 0, correspondence: 0, other: 46 },
          training: { tried: 0, puzzles: 0, votes: 0, lessons: 0, puzzleRating: [] },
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
  });

  it('says when it opens before its day', async () => {
    server.get('/api/wrapped', failure(404, 'wrappedClosed'));
    await openSite('/wrapped', { account: ALICE });
    expect(pageText()).toContain('The year in review opens on January 1.');
  });

  it('is offered on the home page and in the menu while it is new', async () => {
    vi.useFakeTimers({ now: WRAPPED.from + 3_600_000, toFake: ['Date'] });
    await openSite('/', { account: ALICE });
    expect(pageText()).toContain('Your 2026 on ligungi is ready');
    await click(find('#user_tag'));
    expect(findAll<HTMLAnchorElement>('a[href="/wrapped"]').length).toBeGreaterThan(1);
    vi.setSystemTime(WRAPPED.until);
    await openSite('/settings', { account: ALICE });
    await openSite('/', { account: ALICE });
    expect(pageText()).not.toContain('Your 2026 on ligungi is ready');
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
