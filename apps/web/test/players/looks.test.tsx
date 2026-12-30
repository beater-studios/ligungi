// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  ACHIEVEMENTS,
  ALL_ACHIEVEMENTS,
  defaultEmblem,
  EMBLEM_PARTS,
  HOLIDAYS,
  MILESTONE_ACHIEVEMENTS,
  unlockedBy,
  UNLOCKS,
  type AccountLook,
  type AchievementsView,
  type Emblem,
  type EmblemLevels,
  type NoticeView,
} from '@ligungi/protocol';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COLORS } from '../../src/emblems/drawings.ts';
import { EmblemPicture } from '../../src/emblems/Emblem.tsx';
import { noticeName, noticePath, noticeText } from '../../src/game/challenges.ts';
import { ENGLISH } from '../../src/i18n/index.ts';
import { ACHIEVEMENT_PICTURES } from '../../src/players/Achievement.tsx';
import { ALICE, BOB, gameView, NO_LOOK, player, userProfile } from '../support/fixtures.ts';
import { failure } from '../support/server.ts';
import { click, find, findAll, openSite, pageText, resetSite, server, submit, type } from '../support/site.tsx';

beforeEach(resetSite);

const AT = Date.UTC(2026, 11, 12, 12);
const DRAGON: Emblem = { symbol: 'dragon', color: 'night', pattern: 'waves', frame: 'gold' };

const contrast = (a: string, b: string): number => {
  const light = [a, b].map((hex) => {
    const [r, g, blue] = [1, 3, 5].map((i) => {
      const value = parseInt(hex.slice(i, i + 2), 16) / 255;
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * blue;
  }) as [number, number];
  return (Math.max(...light) + 0.05) / (Math.min(...light) + 0.05);
};

describe('an emblem', () => {
  it('draws every part, with the symbol well apart from its background', () => {
    const root = document.createElement('div');
    for (const [part, values] of Object.entries(EMBLEM_PARTS))
      for (const value of values) {
        act(() => render(<EmblemPicture emblem={{ ...defaultEmblem('gon'), [part]: value }} size={64} />, root));
        expect(root.querySelector('g')!.children.length, `${part} ${value}`).toBeGreaterThan(0);
        expect(root.innerHTML).not.toMatch(/undefined|NaN/);
      }
    for (const { ground, symbol } of Object.values(COLORS)) expect(contrast(ground, symbol)).toBeGreaterThan(6);
  });

  it('leaves the background pattern out when small', () => {
    const root = document.createElement('div');
    act(() => render(<EmblemPicture emblem={DRAGON} size={26} />, root));
    expect(root.querySelector('pattern')).toBeNull();
    act(() => render(<EmblemPicture emblem={DRAGON} size={64} />, root));
    expect(root.querySelector('pattern')).not.toBeNull();
  });
});

describe('the picture of an achievement', () => {
  it('is its own, and shows what it unlocks', () => {
    expect(new Set(Object.values(ACHIEVEMENT_PICTURES).map(({ symbol, color }) => `${symbol} ${color}`)).size).toBe(ALL_ACHIEVEMENTS.length);
    for (const id of ALL_ACHIEVEMENTS) expect(ACHIEVEMENT_PICTURES[id]).toMatchObject(UNLOCKS[id]);
  });
});

describe('the look of a player', () => {
  it('shows in a game: the emblem with the color they play, and the title; a guest keeps the initial', async () => {
    server.get('/api/games/:id', gameView({ you: null, players: { white: player(BOB, { look: { emblem: DRAGON, title: 'shadow' } }), black: player(null) } }));
    await openSite('/abcd1234', { account: ALICE });
    expect(find('.ruser-bottom .ligungi-emblem-box').getAttribute('aria-label')).toBe('White');
    expect(find('.ruser-bottom .ligungi-title').textContent).toBe('Shadow');
    expect(find('.ruser-top .ligungi-avatar').getAttribute('aria-label')).toBe('Black');
    expect(document.querySelector('.ruser-top .ligungi-title')).toBeNull();
  });

  it('shows on the profile with what they earned, and nothing about the rest', async () => {
    server.get('/api/users/:name', userProfile(BOB, { look: { emblem: DRAGON, title: 'dragon' }, achievements: [{ id: 'dragon', at: AT, game: 'game0001' }] }));
    await openSite('/@/bob', { account: ALICE });
    expect(find('.ligungi-profile__identity .ligungi-title').textContent).toBe('Dragon');
    const items = findAll('.ligungi-achievements li');
    expect(items).toHaveLength(1);
    expect(items[0]!.textContent).toContain('Reach 1 dan in any mode.');
    expect(items[0]!.querySelector('a')!.getAttribute('href')).toBe('/game0001');
  });

  it('has no achievements card for someone without any, and lists them all on one\u2019s own profile', async () => {
    server.get('/api/users/:name', (_, { name = '' }) => userProfile(name === 'alice' ? ALICE : BOB));
    await openSite('/@/bob', { account: ALICE });
    expect(document.querySelector('.ligungi-achievements')).toBeNull();
    await resetSite();
    server.get('/api/users/:name', userProfile(ALICE, { achievements: [{ id: 'steady', at: AT, game: null }] }));
    await openSite('/@/alice', { account: ALICE });
    const items = findAll('.ligungi-achievements li');
    expect(items).toHaveLength(10);
    expect(items[0]!.textContent).toContain('Steady');
    // The others are folded, so the card stays short.
    const folded = find<HTMLDetailsElement>('.ligungi-achievements details');
    expect(folded.open).toBe(false);
    expect(folded.querySelectorAll('li.is-locked')).toHaveLength(9);
    expect(folded.querySelector('summary')!.textContent).toBe('Still to earn9');
    expect(find('.ligungi-achievements').textContent).toContain('1 of 10');
  });

  it('is told in the bell when an achievement comes', () => {
    const notice: NoticeView = { id: 1, kind: 'achievement', actor: null, subject: 'giantSlayer', ref: 'game0001', createdAt: AT, read: false };
    expect(noticeText(ENGLISH, notice)).toContain('You earned the Giant Slayer achievement.');
    expect(noticeText(ENGLISH, { ...notice, subject: 'veteran/2', ref: null })).toBe('Your Veteran achievement reached level 2. See it on your account page.');
    expect(noticeName(ENGLISH, { ...notice, subject: 'veteran/2' })).toBe('Veteran');
    expect(noticeName(ENGLISH, notice)).toBe('Giant Slayer');
    expect(noticePath(notice)).toBe('/account');
  });
});

describe('the achievements page', () => {
  const players = Object.fromEntries(ALL_ACHIEVEMENTS.map((id) => [id, id === 'shadow' ? 1 : id === 'steady' ? 12 : 0])) as AchievementsView['players'];
  beforeEach(() => void vi.useFakeTimers({ now: HOLIDAYS.from, toFake: ['Date'] }));
  afterEach(() => void vi.useRealTimers());

  it('keeps the ones of the holidays a surprise until they begin', async () => {
    vi.setSystemTime(HOLIDAYS.from - 1);
    server.get('/api/achievements', { players, yours: null } satisfies AchievementsView);
    await openSite('/achievements');
    expect(findAll('.ligungi-achievements li')).toHaveLength(ACHIEVEMENTS.length + MILESTONE_ACHIEVEMENTS.length);
    expect(pageText()).not.toContain('Christmas');
  });

  it('tells anyone how to get each one and how many have it', async () => {
    server.get('/api/achievements', { players, yours: null } satisfies AchievementsView);
    await openSite('/achievements');
    const items = findAll('.ligungi-achievements li');
    expect(items).toHaveLength(ALL_ACHIEVEMENTS.length);
    expect(pageText()).toContain('Only between December 20 and January 7.');
    const of = (title: string) => items.find((item) => item.querySelector('strong')!.textContent === title)!.textContent;
    expect(of('Shadow')).toContain('Give mate with the Ninja (忍).');
    expect(of('Shadow')).toContain('Unlocks: the Night color');
    expect(of('Shadow')).toContain('1 player has it.');
    expect(of('Steady')).toContain('12 players have it.');
    expect(of('Dragon')).toContain('Nobody has it yet: be the first.');
    expect(find('.ligungi-achievements p a').getAttribute('href')).toBe('/login');
  });

  it('marks the ones of the viewer, and still lists them all when the numbers do not come', async () => {
    server.get('/api/achievements', { players, yours: [{ id: 'shadow', at: AT, game: 'game0001' }] } satisfies AchievementsView);
    await openSite('/achievements', { account: ALICE });
    expect(find('.ligungi-achievements').textContent).toContain('1 of 10');
    expect(findAll('.ligungi-achievements .ligungi-tag').map((tag) => tag.textContent)).toEqual(['Yours since Dec 12, 2026']);
    await resetSite();
    server.get('/api/achievements', failure(500, 'internal'));
    await openSite('/achievements');
    expect(findAll('.ligungi-achievements li')).toHaveLength(ALL_ACHIEVEMENTS.length);
    expect(pageText()).not.toContain('Nobody has it yet');
  });
});

describe('choosing a look', () => {
  const account: AccountLook = { ...NO_LOOK, achievements: [{ id: 'dragon', at: AT, game: null }], champion: false, holidays: false };
  const input = (id: string) => find<HTMLInputElement>(`#emblem-${id}`);
  const locked = (id: string) => input(id).closest('label')!.classList.contains('is-locked');
  const editor = () => find('form.ligungi-profile-editor');
  const saveButton = () => find<HTMLButtonElement>('.ligungi-save-bar button[type="submit"]');
  const open = async (look: AccountLook = account) => {
    server
      .get('/api/account/profile', { bio: '', country: null, links: {} })
      .get('/api/account/discord', failure(404, 'notFound'))
      .get('/api/account/look', look);
    await openSite('/account', { account: ALICE });
  };
  beforeEach(() => localStorage.clear());

  it('starts from the emblem of the name, in groups, with the parts not earned locked and saying how to get them', async () => {
    await open();
    const first = defaultEmblem('alice');
    expect(input(`symbol-${first.symbol}`).checked).toBe(true);
    expect(locked('symbol-dragon')).toBe(false);
    expect(locked('symbol-phoenix')).toBe(true);
    expect(input('symbol-phoenix').getAttribute('aria-label')).toBe('Phoenix. Locked: Finish an Arena season in first place.');
    expect(find('#look-part-tab-symbol').textContent).toContain('Symbol');
    expect(findAll('.ligungi-swatches--named legend').map((legend) => legend.textContent)).toEqual([
      'Animals',
      'Nature',
      'Masks',
      'Objects',
      'Achievements 1 of 4',
    ]);
    await click(find('#look-part-tab-color'));
    expect(locked('color-gold')).toBe(true);
    await click(findAll<HTMLButtonElement>('.ligungi-chip').find((chip) => chip.textContent === 'Achievements'));
    expect(findAll('.ligungi-swatches--named legend').map((legend) => legend.textContent)).toEqual(['Achievements 0 of 2']);
    await click(find('#look-only-mine'));
    expect(pageText()).toContain('None yet');
  });

  it('offers the parts of the holidays only during them, or to who earned one', async () => {
    await open({ ...account, holidays: true });
    expect([locked('symbol-tree'), locked('symbol-gift')]).toEqual([false, true]);
    expect(input('symbol-gift').getAttribute('aria-label')).toBe(
      'Gift. Locked: Solve the puzzle of the day on 3 days. The 12 Christmas puzzles are counted separately.',
    );
    await resetSite();
    await open({ ...account, achievements: [{ id: 'openedGift', at: AT, game: null }] });
    expect(document.querySelector('#emblem-symbol-tree')).toBeNull();
    expect(document.querySelector('#emblem-symbol-snowman')).toBeNull();
    expect(locked('symbol-gift')).toBe(false);
  });

  it('lets a locked part be tried on the card, but not saved, until it is taken off', async () => {
    await open();
    await click(input('symbol-phoenix'));
    expect(find('.ligungi-profile-editor__trying').textContent).toContain('Trying on Phoenix, not unlocked yet: Finish an Arena season in first place.');
    expect(saveButton().disabled).toBe(true);
    expect(find('.ligungi-save-bar').textContent).toContain('take it off to save');
    await click(findAll<HTMLButtonElement>('button').find((one) => one.textContent === 'Take it off'));
    expect(input(`symbol-${defaultEmblem('alice').symbol}`).checked).toBe(true);
    expect(document.querySelector('.ligungi-profile-editor__trying')).toBeNull();
  });

  it('marks as new what was earned since the last visit, until its tab is left', async () => {
    await open();
    expect(document.querySelector('.ligungi-swatches__badge')).toBeNull();
    // The first visit counted the dragon as seen; then Shadow came, which gives a color.
    expect(JSON.parse(localStorage.getItem('ligungi.seenParts.alice')!)).toEqual(['symbol.dragon']);
    await resetSite();
    localStorage.setItem('ligungi.seenParts.alice', JSON.stringify(['symbol.dragon']));
    await open({ ...account, achievements: [...account.achievements, { id: 'shadow', at: AT, game: null }] });
    expect(find('#look-part-tab-color').textContent).toContain('1 new');
    await click(find('#look-part-tab-color'));
    expect(input('color-night').closest('label')!.querySelector('.ligungi-swatches__badge')!.textContent).toBe('New');
    await click(find('#look-part-tab-symbol'));
    expect(find('#look-part-tab-color').textContent).not.toContain('new');
  });

  it('saves the emblem, the title and the rest of the profile with one button, and goes back to the first one', async () => {
    const saved: unknown[] = [];
    server.post('/api/account/look', (call) => (saved.push(call.body), { ...account, ...(call.body as object) }));
    server.post('/api/account/profile', (call) => call.body);
    await open();
    await click(input('symbol-dragon'));
    await click(find('#profile-tab-title'));
    await click(find('#acc-title-dragon'));
    expect(find('.ligungi-profile-card .ligungi-title').textContent).toBe('Dragon');
    await click(find('#profile-tab-about'));
    await type(find<HTMLTextAreaElement>('#acc-bio'), 'Hi.');
    await submit(editor());
    const first = defaultEmblem('alice');
    expect(saved[0]).toEqual({ emblem: { ...first, symbol: 'dragon' }, title: 'dragon' });
    expect((server.callsTo('/api/account/profile', 'POST')[0]?.body as { bio: string }).bio).toBe('Hi.');
    expect(pageText()).toContain('Profile saved.');

    await click(find('#profile-tab-emblem'));
    await click(findAll('button').find((one) => one.textContent === 'Back to the first one'));
    await submit(editor());
    expect(saved[1]).toEqual({ emblem: null, title: 'dragon' });
  });

  it('shows the server refusing, and discards what was not saved', async () => {
    server.post('/api/account/look', failure(403, 'lookLocked'));
    await open();
    await click(input('symbol-dragon'));
    await submit(editor());
    expect(find('.ligungi-save-bar .error').textContent).toBe('That item is not unlocked yet.');
    await click(findAll<HTMLButtonElement>('.ligungi-save-bar button').find((one) => one.textContent === 'Discard'));
    expect(input(`symbol-${defaultEmblem('alice').symbol}`).checked).toBe(true);
  });

  it('shuffles only among what the player may wear', async () => {
    await open();
    const shuffle = findAll('button').find((one) => one.textContent === 'Shuffle');
    for (let i = 0; i < 12; i++) {
      await click(shuffle);
      for (const one of findAll<HTMLInputElement>('.ligungi-swatches input'))
        if (one.checked) expect(one.closest('label')!.classList.contains('is-locked')).toBe(false);
    }
    expect(saveButton().disabled).toBe(false);
  });
});

describe('an achievement with levels', () => {
  it('shows the level it is at, when each one came, and stays apart from the others with the milestones', async () => {
    const at = (month: number) => Date.UTC(2027, month, 12, 12);
    const levels = [
      { level: 1, at: at(10) },
      { level: 2, at: at(22) },
    ];
    server.get(
      '/api/users/:name',
      userProfile(ALICE, {
        achievements: [
          { id: 'veteran', at: at(10), game: null, levels },
          { id: 'pioneer', at: AT, game: null },
        ],
      }),
    );
    await openSite('/@/alice', { account: ALICE });
    const veteran = findAll('.ligungi-achievements li').find((item) => item.textContent!.includes('Veteran'))!;
    expect(veteran.querySelector('.ligungi-achievement__level')!.textContent).toBe('Level 2');
    expect(veteran.textContent).toContain('Level 1 on Nov 12, 2027 · Level 2 on Nov 12, 2028');
    expect(find('.ligungi-achievements').textContent).toContain('0 of 10');

    server.get('/api/achievements', { players: Object.fromEntries(ALL_ACHIEVEMENTS.map((id) => [id, 0])) as AchievementsView['players'], yours: null });
    await openSite('/achievements');
    expect(pageText()).toContain('Milestones');
    expect(pageText()).toContain('For being here, not for how you play');
  });
});

describe('the parts that show a level', () => {
  const draw = (emblem: Emblem, levels?: EmblemLevels) => {
    const box = document.createElement('div');
    render(<EmblemPicture emblem={emblem} size={64} levels={levels} />, box);
    return box;
  };
  const cake: Emblem = { symbol: 'cake', color: 'rose', pattern: 'plain', frame: 'plain' };
  const veteran: Emblem = { symbol: 'pine', color: 'indigo', pattern: 'plain', frame: 'veteran' };
  const candles = (box: HTMLElement) => box.querySelectorAll('ellipse.f').length;

  it('puts a candle on the cake for each birthday up to three, then a seal with the number', () => {
    expect(candles(draw(cake))).toBe(1);
    expect(candles(draw(cake, { ligungiBirthday: 3 }))).toBe(3);
    const fourth = draw(cake, { ligungiBirthday: 4 });
    expect([candles(fourth), fourth.querySelector('text')!.textContent]).toEqual([3, '4']);
    expect(draw(cake, { ligungiBirthday: 3 }).querySelector('text')).toBeNull();
  });

  it('folds one more paper crane at each level', () => {
    const crane: Emblem = { symbol: 'paperCrane', color: 'indigo', pattern: 'plain', frame: 'plain' };
    const cranes = (levels?: EmblemLevels) => draw(crane, levels).querySelectorAll('path.fb').length / 5;
    expect([cranes(), cranes({ dayByDay: 2 }), cranes({ dayByDay: 3 })]).toEqual([1, 2, 3]);
  });

  it('gives the Veteran frame a mark a year, and from the fifth a second ring and a gem', () => {
    const marks = (box: HTMLElement) => box.querySelectorAll('path[stroke-width="1.3"]').length;
    const rings = (box: HTMLElement) => box.querySelectorAll('rect[fill="none"]').length;
    const second = draw(veteran, { veteran: 2 });
    const fifth = draw(veteran, { veteran: 5 });
    const ninth = draw(veteran, { veteran: 9 });
    expect([marks(draw(veteran)), marks(second), marks(fifth), marks(ninth)]).toEqual([1, 2, 5, 5]);
    expect([rings(second), rings(fifth)]).toEqual([2, 4]);
    expect(fifth.innerHTML).toBe(ninth.innerHTML);
  });
});
