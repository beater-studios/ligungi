// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { SCHEDULE, type NoticeView, type ScheduledGameView, type ScheduledList, type ScheduledPlayer } from '@ligungi/protocol';
import { beforeEach, describe, expect, it } from 'vitest';
import { click, find, findAll, openSite, pageText, resetSite, server, settle, submit, type } from '../support/site.tsx';
import { ALICE, BOB, NO_LOOK } from '../support/fixtures.ts';
import { failure } from '../support/server.ts';
import { noticeName, noticePath, noticeText } from '../../src/game/challenges.ts';
import { getT } from '../../src/i18n/index.ts';
import { icsFile } from '../../src/scheduled/scheduled.ts';

beforeEach(resetSite);

const MINUTE = 60_000;

const seat = (name: string, overrides: Partial<ScheduledPlayer> = {}): ScheduledPlayer => ({
  name,
  user: { id: `id-${name}`, name },
  rating: 1600,
  provisional: false,
  look: NO_LOOK,
  attendance: null,
  here: false,
  ...overrides,
});

const scheduled = (overrides: Partial<ScheduledGameView> = {}): ScheduledGameView => ({
  id: 'sched001',
  settings: {
    mode: 'advanced',
    rated: false,
    timeControl: { initial: 600, increment: 5 },
    daysPerMove: null,
    color: 'white',
    freeDraft: false,
    doneWithLast: false,
    fullDraft: false,
    afterDraft: 'first',
    blindDraft: false,
    partialBetrayal: false,
    randomFirst: false,
  },
  startsAt: Date.now() + 2 * 60 * MINUTE,
  creator: seat('bob', { attendance: { attended: 7, total: 8 } }),
  opponent: null,
  status: 'open',
  gameId: null,
  role: null,
  ...overrides,
});

const list = (games: ScheduledGameView[], standing: ScheduledList['standing'] = null): ScheduledList => ({ games, standing });
const button = (label: string) => findAll<HTMLButtonElement>('button').find((element) => element.textContent?.trim() === label);
const choose = async (name: string, label: string) =>
  click(findAll<HTMLInputElement>(`input[name="${name}"]`).find((radio) => radio.closest('label')?.textContent?.includes(label)));
const option = (name: string, label: string) =>
  findAll<HTMLInputElement>(`input[name="${name}"]`).find((radio) => radio.closest('label')?.textContent?.includes(label));

describe('scheduled games on the home page', () => {
  it('lists them in their own tab, with the attendance of who proposed them, and signs up to one', async () => {
    server.get('/api/scheduled', list([scheduled()])).post('/api/scheduled/:id/join', scheduled({ status: 'full', role: 'opponent', opponent: seat('alice') }));
    server.get('/api/scheduled/sched001', scheduled({ status: 'full', role: 'opponent', opponent: seat('alice') }));
    await openSite('/', { account: ALICE });
    expect(server.sent('sub')).toContainEqual({ t: 'sub', topic: 'scheduled' });
    const tab = findAll('.ligungi-home__open-tabs button')[2]!;
    expect(tab.textContent).toBe('Scheduled 1');
    await click(tab);
    const row = find('.ligungi-seek--scheduled');
    expect(row.textContent).toContain('bob');
    expect(row.textContent).toContain('showed up for 7 of 8');
    expect(row.textContent).toContain('Advanced · 10+5');

    await click(row.querySelector('button'));
    expect(server.callsTo('/api/scheduled/sched001/join', 'POST')).toHaveLength(1);
    expect(window.location.pathname).toBe('/scheduled/sched001');
  });

  it('shows each player who they play once someone signed up', async () => {
    const full = scheduled({ status: 'full', opponent: seat('alice') });
    server.get('/api/scheduled', list([{ ...full, role: 'creator' }]));
    await openSite('/', { account: BOB });
    await click(findAll('.ligungi-home__open-tabs button')[2]);
    expect(find('.ligungi-seek--scheduled .ligungi-seek__against').textContent).toBe('against alice');

    server.push({ t: 'scheduled', list: list([{ ...full, role: 'opponent' }]) });
    await settle();
    expect(find('.ligungi-seek--scheduled .ligungi-seek__against').textContent).toBe('against bob');
    expect(find('.ligungi-seek--scheduled .ligungi-seek__meta').textContent).toMatch(/^against bob · /);
  });

  it('follows the list live, sends a visitor to the page to sign up, and says when a block ends', async () => {
    server.get('/api/scheduled', list([]));
    await openSite('/');
    await click(findAll('.ligungi-home__open-tabs button')[2]);
    expect(pageText()).toContain('No scheduled games.');
    server.push({ t: 'scheduled', list: list([scheduled()]) });
    await settle();
    expect(find('.ligungi-seek--scheduled a').getAttribute('href')).toBe('/scheduled/sched001');

    const until = Date.now() + 24 * 60 * MINUTE;
    server.push({ t: 'scheduled', list: list([], { noShows: 2, blockedUntil: until, ratedBlockedUntil: null, canScheduleRated: false }) });
    await settle();
    expect(pageText()).toContain('You missed scheduled games recently: you can schedule again on');
  });
});

describe('scheduling a game', () => {
  const openCreate = async (account: typeof ALICE | null) => {
    await openSite('/', { account });
    await click(findAll('.ligungi-home__actions button').find((element) => element.textContent?.includes('Create a game')));
    return find('form.ligungi-create');
  };

  it('is not offered to visitors', async () => {
    await openCreate(null);
    expect(find<HTMLInputElement>('#cg-schedule').disabled).toBe(true);
  });

  it('is a live game at a time in the player time zone', async () => {
    server.post('/api/scheduled', scheduled({ role: 'creator' })).get('/api/scheduled/sched001', scheduled({ role: 'creator' }));
    const form = await openCreate(ALICE);
    expect(document.querySelector('#cg-date')).toBeNull();
    await click(find('#cg-schedule'));
    expect(option('cg-speed', 'Correspondence')?.disabled).toBe(true);
    // Casual at first: rated ones need a record of showing up.
    expect(option('cg-rated', 'Casual')?.checked).toBe(true);
    expect(pageText()).not.toContain('Rated scheduled games are for accounts');
    await choose('cg-rated', 'Rated');
    expect(pageText()).toContain('Rated scheduled games are for accounts at least 7 days old');
    await type(find<HTMLInputElement>('#cg-date'), '2026-12-20');
    await type(find<HTMLInputElement>('#cg-time'), '19:30');
    expect(find('form.ligungi-create button[type="submit"]').textContent).toBe('Schedule the game');
    await submit(form);
    expect(server.callsTo('/api/scheduled', 'POST')[0]?.body).toEqual({
      mode: 'advanced',
      rated: true,
      timeControl: { initial: 600, increment: 5 },
      daysPerMove: null,
      color: 'random',
      freeDraft: false,
      doneWithLast: false,
      fullDraft: false,
      afterDraft: 'first',
      blindDraft: false,
      partialBetrayal: false,
      randomFirst: false,
      startsAt: new Date('2026-12-20T19:30').getTime(),
    });
    expect(window.location.pathname).toBe('/scheduled/sched001');
  });

  it("shows the server's refusal and keeps the form open", async () => {
    server.post('/api/scheduled', failure(403, 'ratedScheduleNotAllowed', 'Rated scheduled games are for accounts at least 7 days old'));
    const form = await openCreate(ALICE);
    await click(find('#cg-schedule'));
    await submit(form);
    expect(find('form.ligungi-create .error').textContent).toContain('Rated scheduled games');
  });
});

describe('the scheduled game page', () => {
  it('lets a visitor see it and asks them to sign in to sign up', async () => {
    server.get('/api/scheduled/sched001', scheduled());
    await openSite('/scheduled/sched001');
    expect(document.title).toBe('Scheduled game · ligungi');
    expect(server.sent('sub')).toContainEqual({ t: 'sub', topic: 'scheduled:sched001' });
    expect(pageText()).toMatch(/Starts in (1:59:\d\d|2:00:00)/);
    expect(pageText()).toContain('Open seat');
    expect(pageText()).toContain("Creator's color");
    expect(find('.ligungi-challenge__notice a').getAttribute('href')).toBe('/login');
    expect(findAll('.ligungi-scheduled__how li')).toHaveLength(4);
  });

  it('signs a player up and offers the calendar file and leaving', async () => {
    server
      .get('/api/scheduled/sched001', scheduled())
      .post('/api/scheduled/sched001/join', scheduled({ status: 'full', role: 'opponent', opponent: seat('alice') }));
    await openSite('/scheduled/sched001', { account: ALICE });
    await click(button('Sign up'));
    expect(pageText()).toContain('"I\'m here" opens 10 minutes before the time.');
    expect(pageText()).toContain('Your colorBlack');
    const calendar = find<HTMLAnchorElement>('.ligungi-scheduled__secondary a');
    expect(calendar.getAttribute('download')).toBe('ligungi-sched001.ics');
    expect(decodeURIComponent(calendar.href)).toContain('BEGIN:VEVENT');
    expect(button('Leave')).toBeDefined();
    expect(document.querySelector('.ligungi-scheduled__warning')).toBeNull();
  });

  it('warns that leaving late is a no-show, opens "I\'m here" ten minutes before and follows the game once started', async () => {
    const soon = scheduled({ startsAt: Date.now() + 5 * MINUTE, status: 'full', role: 'creator', opponent: seat('alice') });
    server.get('/api/scheduled/sched001', soon).post('/api/scheduled/sched001/here', { ...soon, creator: { ...soon.creator, here: true } });
    await openSite('/scheduled/sched001', { account: BOB });
    expect(find('.ligungi-scheduled__warning').textContent).toContain('counts as a no-show');
    expect(button('Cancel the game')).toBeDefined();
    await click(button("I'm here"));
    expect(server.callsTo('/api/scheduled/sched001/here', 'POST')).toHaveLength(1);
    expect(pageText()).toContain('Waiting for alice to confirm.');
    expect(find('.ligungi-scheduled__here').textContent).toBe('here');

    server.push({ t: 'scheduledGame', game: { ...soon, status: 'started', gameId: 'game0001' } });
    await settle();
    expect(window.location.pathname).toBe('/game0001');
  });

  it('says when it was called off', async () => {
    server.get('/api/scheduled/sched001', scheduled({ status: 'missed', opponent: seat('alice') }));
    await openSite('/scheduled/sched001');
    expect(pageText()).toContain("This scheduled game didn't take place");
    expect(document.querySelector('.ligungi-scheduled__countdown')).toBeNull();
  });
});

describe('scheduled game notices', () => {
  const notice = (kind: NoticeView['kind'], overrides: Partial<NoticeView> = {}): NoticeView => ({
    id: 1,
    kind,
    actor: 'bob',
    subject: null,
    ref: 'sched001',
    createdAt: Date.now(),
    read: false,
    ...overrides,
  });

  it('name the other player and open the game page', () => {
    const t = getT();
    expect(noticeText(t, notice('scheduledJoined'))).toBe('bob signed up for your scheduled game.');
    expect(noticeText(t, notice('scheduledSoon', { subject: 'hour' }))).toBe('Your scheduled game against bob starts in an hour.');
    expect(noticeText(t, notice('scheduledSoon', { subject: 'soon' }))).toContain('starts in 10 minutes');
    expect(noticeText(t, notice('scheduledMissed'))).toContain("didn't show up");
    expect(noticeText(t, notice('scheduledCanceled', { actor: null, subject: 'outage' }))).toContain("doesn't count against you");
    expect(noticeText(t, notice('scheduledLeft', { actor: null }))).toContain(t.common.deletedAccount);
    expect(noticeName(getT(), notice('scheduledLeft'))).toBe('bob');
    expect(noticePath(notice('scheduledCanceled'))).toBe('/scheduled/sched001');
  });

  it('tell a player what a no-show brought them', () => {
    const t = getT();
    const noShow = (subject: string) => noticeText(t, notice('scheduledNoShow', { actor: null, subject }));
    expect(noShow('warning')).toContain('Another no-show within 30 days');
    expect(noShow('day')).toContain('24 hours');
    expect(noShow('week')).toContain('7 days');
  });
});

describe('the calendar file', () => {
  it('holds the time, the length, the link and an alarm when "I\'m here" opens', () => {
    const game = scheduled({ startsAt: Date.UTC(2026, 11, 20, 22, 30) });
    const ics = icsFile(getT(), game, 'https://ligungi.org', Date.UTC(2026, 11, 8));
    const lines = ics.split('\r\n');
    expect(lines).toContain('DTSTART:20261220T223000Z');
    expect(lines).toContain('DTSTAMP:20261208T000000Z');
    expect(lines).toContain('DURATION:PT30M');
    expect(lines).toContain('UID:scheduled-sched001@ligungi.org');
    expect(lines).toContain('URL:https://ligungi.org/scheduled/sched001');
    expect(lines).toContain('SUMMARY:Gungi on ligungi: Advanced\\, 10+5');
    expect(lines).toContain(`TRIGGER:-PT${SCHEDULE.checkInMs / MINUTE}M`);
  });
});
