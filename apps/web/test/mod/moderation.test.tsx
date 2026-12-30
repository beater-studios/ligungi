// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { initialPosition, toFen } from '@ligungi/engine';
import type {
  FirstMateReview,
  ModEmails,
  ModeStats,
  ModFairPlay,
  ModGameSignals,
  ModLogEntry,
  ModMailbox,
  ModNetworks,
  ModRatings,
  ModUserView,
  PlayerArenas,
  ReportView,
  StudyChapter,
  StudyList,
  StudyView,
} from '@ligungi/protocol';
import { act } from 'preact/test-utils';
import axe from 'axe-core';
import { beforeEach, describe, expect, it } from 'vitest';
import { click, find, findAll, openSite, pageText, resetSite, server, settle, submit, type } from '../support/site.tsx';
import { ALICE, BOB, gameView, user, userProfile } from '../support/fixtures.ts';
import { failure } from '../support/server.ts';
import { loadLanguage } from '../../src/i18n/index.ts';
import { updatePrefs } from '../../src/prefs/prefs.ts';

beforeEach(resetSite);

const MOD = user('mod');
const button = (label: string) =>
  findAll<HTMLButtonElement>('button').find((element) => element.textContent?.trim() === label || element.getAttribute('aria-label') === label);

const report = (overrides: Partial<ReportView> = {}): ReportView => ({
  id: 'rep00001',
  reporter: ALICE,
  target: BOB,
  gameId: null,
  blurs: null,
  studyId: null,
  chapterId: null,
  chapterPath: null,
  reason: 'cheating',
  chat: null,
  details: 'Too many perfect moves.',
  createdAt: Date.UTC(2026, 11, 1),
  status: 'open',
  resolution: null,
  closedBy: null,
  closedAt: null,
  ...overrides,
});

const entry = (overrides: Partial<ModLogEntry> = {}): ModLogEntry => ({
  id: 1,
  moderator: 'mod',
  action: 'suspend',
  target: 'bob',
  gameId: null,
  details: 'Abuse in chat.',
  createdAt: Date.UTC(2026, 11, 2),
  ...overrides,
});

describe('the moderation page', () => {
  it('turns away an account that is not a moderator, without asking for reports', async () => {
    await openSite('/mod', { account: ALICE });
    expect(find('.ligungi-mod__denied').textContent).toBe('Only moderators can do that.');
    expect(server.callsTo('/api/mod/reports')).toEqual([]);
  });

  it('lists the open reports with links to what was reported, and closes one with how it was resolved', async () => {
    let open = [
      report({ gameId: 'game0001', blurs: { target: 5, opponent: 1 } }),
      report({ id: 'rep00002', reason: 'content', details: '', studyId: 'study001', chapterId: 'chap0002', chapterPath: '0.1' }),
      report({ id: 'rep00003', reason: 'content', studyId: 'study002' }),
    ];
    server
      .get('/api/mod/reports', (call) => (call.query.get('status') === 'open' ? open : []))
      .post('/api/mod/reports/:id/close', (_, { id = '' }) => {
        open = open.filter((candidate) => candidate.id !== id);
        return { ok: true };
      });
    await openSite('/mod', { account: MOD, moderator: true });
    const cards = findAll('.ligungi-report');
    expect(cards).toHaveLength(3);
    expect(cards[0]!.querySelector('.ligungi-report__target')?.getAttribute('href')).toBe('/@/bob');
    expect(cards[0]!.textContent).toContain('Cheating');
    expect(cards[0]!.textContent).toContain('Reported by alice');
    expect(cards[0]!.querySelector('a[href="/game0001"]')).not.toBeNull();
    expect(cards[0]!.textContent).toContain('bob 5 times, the opponent 1 time');
    // A study report lands on the chapter and move the reporter was on, or on the study.
    expect(cards[1]!.querySelector('a[href="/study/study001?chapter=chap0002&move=0.1"]')).not.toBeNull();
    expect(cards[1]!.querySelector('.ligungi-report__details')).toBeNull();
    expect(cards[2]!.querySelector('a[href="/study/study002"]')).not.toBeNull();

    await type(find<HTMLInputElement>('#resolution-rep00001'), 'Warned the player.');
    await submit(cards[0]!.querySelector('form')!);
    expect(server.callsTo('/api/mod/reports/rep00001/close', 'POST')[0]?.body).toEqual({ resolution: 'Warned the player.' });
    // The list comes again from the server, without the closed report.
    expect(findAll('.ligungi-report')).toHaveLength(2);
  });

  it('does not say who reported the moderator reading it', async () => {
    server.get('/api/mod/reports', [report({ reporter: null, target: MOD, details: 'Rude in a game.' })]);
    await openSite('/mod', { account: MOD, moderator: true });
    const text = find('.ligungi-report').textContent;
    expect(text).toContain('Report about you, on ');
    expect(text).toContain('who made it is not shown');
    expect(text).not.toContain('Reported by');
    expect(text).toContain('Rude in a game.');
  });

  it('shows the chat a report brings along', async () => {
    const at = Date.UTC(2026, 11, 1);
    server.get('/api/mod/reports', [
      report({
        gameId: 'game0001',
        chat: [
          { author: 'bob', text: 'You are <b>bad</b>', phrase: null, at },
          { author: 'alice', text: null, phrase: 'thanks', at },
        ],
      }),
      report({ id: 'rep00002', gameId: 'game0002' }),
    ]);
    await openSite('/mod', { account: MOD, moderator: true });
    const chats = findAll('.ligungi-report__chat');
    expect(chats).toHaveLength(1);
    expect([...chats[0]!.querySelectorAll('p')].map((line) => line.textContent)).toEqual(['bob You are <b>bad</b>', 'alice Thanks']);
  });

  it('keeps the report open and says why when closing it fails', async () => {
    server.get('/api/mod/reports', [report()]).post('/api/mod/reports/:id/close', failure(403, 'notModerator', 'Only moderators can do that.'));
    await openSite('/mod', { account: MOD, moderator: true });
    await type(find<HTMLInputElement>('#resolution-rep00001'), 'Nothing found.');
    await submit(find('.ligungi-report form'));
    expect(find('.ligungi-report .error').textContent).toBe('Only moderators can do that.');
    expect(find<HTMLButtonElement>('.ligungi-report button[type="submit"]').disabled).toBe(false);
  });

  it('shows closed reports with who closed them, and the log of every action', async () => {
    server
      .get('/api/mod/reports', (call) =>
        call.query.get('status') === 'closed'
          ? [report({ status: 'closed', resolution: 'Suspended for a week.', closedBy: 'mod', closedAt: Date.UTC(2026, 11, 3) })]
          : [],
      )
      .get('/api/mod/log', [entry(), entry({ id: 2, action: 'void', target: null, gameId: 'game0001', details: null })]);
    await openSite('/mod', { account: MOD, moderator: true });
    expect(find('.ligungi-mod__empty').textContent).toBe('No reports here.');

    await click(button('Reports: Closed'));
    expect(button('Reports: Closed')?.getAttribute('aria-pressed')).toBe('true');
    expect(find('.ligungi-report__resolution').textContent).toContain('Closed by mod');
    expect(find('.ligungi-report__resolution').textContent).toContain('Suspended for a week.');
    expect(document.querySelector('.ligungi-report form')).toBeNull();

    await click(button('Log'));
    const lines = findAll('.ligungi-mod-log li');
    expect(lines).toHaveLength(2);
    expect(lines[0]!.textContent).toContain('Suspension');
    expect(lines[0]!.querySelector('a[href="/@/bob"]')).not.toBeNull();
    expect(lines[0]!.textContent).toContain('Abuse in chat.');
    expect(lines[1]!.textContent).toContain('Game voided');
    expect(lines[1]!.querySelector('a[href="/game0001"]')).not.toBeNull();
  });

  it('lists who gained rating from accounts that play mostly against them, as a hint', async () => {
    let concentrated: ModRatings['concentrated'] = [
      {
        user: { id: 'u2', name: 'bob' },
        points: 192,
        games: 14,
        total: 26,
        sources: [
          { user: { id: 'u3', name: 'carol' }, games: 8, total: 8, points: 114 },
          { user: { id: 'u4', name: 'dave' }, games: 6, total: 9, points: 78 },
        ],
      },
    ];
    server.get('/api/mod/reports', []).get('/api/mod/log', []);
    server.get('/api/mod/ratings', () => ({ concentrated }) satisfies ModRatings);
    await openSite('/mod', { account: MOD, moderator: true });
    await click(button('Ratings'));
    const line = find('.ligungi-mod-log a[href="/@/bob"]').closest('li')!;
    expect(line.textContent).toContain('+192 points, from 14 of their 26 rated games');
    expect([...line.querySelectorAll('small')].map((source) => source.textContent)).toEqual([
      'carol: +114 points, in 8 of the 8 rated games of this account',
      'dave: +78 points, in 6 of the 9 rated games of this account',
    ]);
    expect(line.querySelector('a[href="/@/carol"]')).not.toBeNull();
    expect(find('.ligungi-mod .ligungi-notice').textContent).toContain('A hint, not proof');
    concentrated = [];
    await click(button('Log'));
    await click(button('Ratings'));
    expect(find('.ligungi-mod .ligungi-notice').textContent).toBe(
      'Nobody gained many rating points, in the last 90 days, from accounts that play mostly against them.',
    );
  });

  it('lists who solved many puzzles in a very short time, as a hint', async () => {
    let disliked = [{ id: 'abcdef01', up: 1, down: 3 }];
    let solvers = [{ user: { id: 'u2', name: 'bob' }, solved: 10, seconds: 27, at: Date.UTC(2026, 11, 3) }];
    server
      .get('/api/mod/reports', [])
      .get('/api/mod/log', [])
      .get('/api/mod/puzzles', () => ({ fast: solvers, disliked }));
    await openSite('/mod', { account: MOD, moderator: true });
    await click(button('Puzzles'));
    expect(find('.ligungi-mod-log a[href="/@/bob"]').closest('li')!.textContent).toContain('10 puzzles solved in 27 s');
    expect(find('.ligungi-mod .ligungi-notice').textContent).toContain('A hint, not proof');
    expect(find('.ligungi-mod-log a[href="/puzzles/abcdef01"]').closest('li')!.textContent).toContain('3 players did not like it, 1 did');
    solvers = [];
    disliked = [];
    await click(button('Log'));
    await click(button('Puzzles'));
    expect(findAll('.ligungi-mod .ligungi-notice').map((notice) => notice.textContent)).toEqual([
      'Nobody solved puzzles unusually fast in the last 30 days.',
      'Nobody disliked a puzzle yet.',
    ]);
  });

  it('gives the prize of the first mate of 2027 after a look at the game', async () => {
    const review: FirstMateReview = { game: 'game0001', winner: ALICE, loser: BOB, at: Date.UTC(2027, 0, 1, 3), moves: 41, confirmed: false };
    server
      .get('/api/mod/reports', [])
      .get('/api/mod/holidays', () => ({ on: true, firstMate: review }))
      .post('/api/mod/holidays', (call) => ({ ...(call.body as { on: boolean }), firstMate: review }))
      .post('/api/mod/holidays/first-mate', (call) => (expect(call.body).toEqual({ game: 'game0001' }), { ...review, confirmed: true }));
    await openSite('/mod', { account: MOD, moderator: true });
    await click(button('Holidays'));
    const toggle = () => find<HTMLInputElement>('#mod-holidays');
    expect(toggle().checked).toBe(true);
    await click(toggle());
    expect(toggle().checked).toBe(false);
    expect(find('.ligungi-mod a[href="/game0001"]').textContent).toBe('alice beat bob in 41 moves');
    await click(button('Confirm the first mate'));
    expect(find('.ligungi-mod .ligungi-notice').textContent).toBe('Confirmed: alice has the prize.');
    expect(button('Confirm the first mate')).toBeUndefined();
  });

  it("shows each mailbox's emails against its cap, in words as well as in color, and its last 30 days", async () => {
    const days = (last: number) =>
      Array.from({ length: 30 }, (_, index) => ({ day: new Date(Date.UTC(2026, 10, 23 + index)).toISOString().slice(0, 10), sent: index === 29 ? last : 1 }));
    const mailbox = (address: string, flows: ModMailbox['flows'], sent: number, reserve = 0, failed = 0): ModMailbox => ({
      address,
      flows,
      cap: 95,
      reserve,
      sent,
      failed,
      days: days(sent),
    });
    const view: ModEmails = {
      plan: 'free',
      mailboxes: [
        mailbox('noreply-signup@ligungi.test', ['signup'], 80),
        mailbox('noreply-password@ligungi.test', ['password'], 95),
        mailbox('noreply@ligungi.test', ['email'], 3, 0, 2),
      ],
    };
    server.get('/api/mod/reports', []).get('/api/mod/emails', view);
    await openSite('/mod', { account: MOD, moderator: true });
    await click(button('Emails'));
    expect(find('.ligungi-mod .ligungi-notice').textContent).toContain('Email plan: free.');
    const cards = findAll('.ligungi-mod-mail');
    expect(cards.map((card) => card.querySelector('h2')!.textContent)).toEqual([
      'noreply-signup@ligungi.test',
      'noreply-password@ligungi.test',
      'noreply@ligungi.test',
    ]);
    expect(cards.map((card) => card.querySelector('.ligungi-mod-mail__today')!.textContent)).toEqual([
      '80 of 95 in the last 24 hoursClose to the cap',
      '95 of 95 in the last 24 hoursAt the cap: new emails wait until older ones are 24 hours old',
      '3 of 95 in the last 24 hours',
    ]);
    expect(cards.map((card) => card.className.replace('ligungi-card ligungi-mod__log ', ''))).toEqual([
      'ligungi-mod-mail ligungi-mod-mail--near',
      'ligungi-mod-mail ligungi-mod-mail--full',
      'ligungi-mod-mail',
    ]);
    expect(cards.map((card) => card.querySelector('.ligungi-mod-mail__note')?.textContent)).toEqual([
      undefined,
      undefined,
      '2 emails could not be delivered to the mail server in the last 24 hours.',
    ]);
    expect(cards[0]!.querySelector('.ligungi-mod-mail__flows')!.textContent).toBe('Sends: account confirmation');
    expect(cards[0]!.querySelector('.ligungi-disclosure__note')!.textContent).toBe('109 emails, at most 80 in a day');
    const rows = [...cards[0]!.querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(30);
    expect(rows[0]!.querySelectorAll('td')[1]!.textContent).toBe('80');
    expect(rows[29]!.querySelectorAll('td')[1]!.textContent).toBe('1');
    const result = await axe.run(find('.ligungi-mod'), { rules: { 'color-contrast': { enabled: false } } });
    expect(result.violations.map((violation) => violation.id)).toEqual([]);
  });

  it('says which flows share a mailbox and the reserve kept for password resets, in Portuguese too', async () => {
    const days = Array.from({ length: 30 }, (_, index) => ({ day: new Date(Date.UTC(2026, 10, 23 + index)).toISOString().slice(0, 10), sent: 0 }));
    const view: ModEmails = {
      plan: 'business',
      mailboxes: [{ address: 'no-reply@ligungi.test', flows: ['signup', 'password', 'email'], cap: 980, reserve: 80, sent: 790, failed: 0, days }],
    };
    server.get('/api/mod/reports', []).get('/api/mod/emails', view);
    await openSite('/mod', { account: MOD, moderator: true });
    await click(button('Emails'));
    expect(find('.ligungi-mod-mail__flows').textContent).toBe('Sends: account confirmation, password reset, and email change');
    expect(find('.ligungi-mod-mail__note').textContent).toBe('The last 80 are kept for password resets, which share this mailbox.');
    expect(find('.ligungi-mod-mail__today').textContent).toBe('790 of 980 in the last 24 hoursClose to the cap');
    await loadLanguage('pt');
    await act(async () => updatePrefs({ lang: 'pt' }));
    await settle();
    expect(find('.ligungi-mod-mail__flows').textContent).toBe('Envia: confirmação de conta, redefinição de senha e troca de e-mail');
    expect(find('.ligungi-mod-mail__today').textContent).toBe('790 de 980 nas últimas 24 horasPerto do limite');
    expect(find('.ligungi-mod .ligungi-notice').textContent).toContain('Plano de e-mail: business.');
    expect(find('.ligungi-disclosure__note').textContent).toBe('Nenhum e-mail nestes dias');
  });

  it('says so when the log is empty or the reports cannot be loaded', async () => {
    server.get('/api/mod/reports', failure(500, 'internal', 'Something went wrong')).get('/api/mod/log', []);
    await openSite('/mod', { account: MOD, moderator: true });
    expect(find('.ligungi-mod .error').textContent).not.toBe('');
    await click(button('Log'));
    expect(document.querySelector('.ligungi-mod .error')).toBeNull();
    expect(find('.ligungi-mod .ligungi-notice').textContent).toBe('No actions logged.');
  });
});

describe("a moderator's card on a profile", () => {
  /** Bob's profile, with a bio, as a moderator sees it; the card shows `view`. */
  const profileWith = (view: ModUserView) => {
    server
      .get('/api/users/bob', userProfile(BOB, { details: { bio: 'Buy cheap coins here.', country: null, links: {} } }))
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
      .get('/api/mod/users/:name', view)
      .get('/api/mod/users/:name/networks', { configured: true, networks: 0, accounts: [] } satisfies ModNetworks)
      .get('/api/mod/users/:name/fair-play', { games: [], tries: [], networks: true } satisfies ModFairPlay);
  };
  const standing = (overrides: Partial<ModUserView> = {}): ModUserView => ({
    user: BOB,
    moderator: false,
    suspension: null,
    chatSuspension: null,
    openReports: 2,
    log: [],
    ...overrides,
  });

  it('is not on the profile for a player who is not a moderator', async () => {
    profileWith(standing());
    await openSite('/@/bob', { account: ALICE });
    expect(document.querySelector('.ligungi-mod-panel')).toBeNull();
    expect(server.callsTo('/api/mod/users/bob')).toEqual([]);
  });

  it("shows the player's standing and suspends them for the length picked, with the reason", async () => {
    let view = standing();
    profileWith(view);
    server
      .get('/api/mod/users/:name', () => view)
      .post('/api/mod/users/:name/suspend', () => {
        view = standing({ suspension: { until: Date.UTC(2027, 0, 4), reason: 'abuse in chat' }, log: [entry({ details: 'abuse in chat' })] });
        return { ok: true };
      });
    await openSite('/@/bob', { account: MOD, moderator: true });
    expect(find('.ligungi-mod-panel__status').textContent).toBe('Not suspended. 2 open reports.');
    expect(find('.ligungi-mod-panel').textContent).toContain('No actions logged.');

    await click(button('Suspend'));
    const days = find<HTMLSelectElement>('#mod-days');
    expect(days.value).toBe('7');
    days.value = '30';
    days.dispatchEvent(new Event('change', { bubbles: true }));
    await type(find<HTMLInputElement>('#mod-reason'), 'abuse in chat');
    await submit(find('.ligungi-mod-panel__form'));
    expect(server.callsTo('/api/mod/users/bob/suspend', 'POST')[0]?.body).toEqual({ days: 30, reason: 'abuse in chat' });
    expect(find('.ligungi-mod-panel .ligungi-success').textContent).toBe('Done.');
    expect(document.querySelector('.ligungi-mod-panel__form')).toBeNull();
    // The card shows the standing the server now has, the reason ending as a sentence.
    expect(find('.ligungi-mod-panel__status').textContent).toContain('Suspended until');
    expect(find('.ligungi-mod-panel__status').textContent).toContain('Reason: abuse in chat.');
    expect(findAll('.ligungi-mod-panel .ligungi-mod-log li')).toHaveLength(1);
  });

  it('suspends for good, and lifts a suspension', async () => {
    profileWith(standing({ suspension: { until: null, reason: 'Cheating.' }, openReports: 0 }));
    server.post('/api/mod/users/:name/suspend', { ok: true }).post('/api/mod/users/:name/unsuspend', { ok: true });
    await openSite('/@/bob', { account: MOD, moderator: true });
    expect(find('.ligungi-mod-panel__status').textContent).toBe('Banned: permanent suspension. Reason: Cheating. No open reports.');

    await click(button('Suspend'));
    const days = find<HTMLSelectElement>('#mod-days');
    days.value = 'null';
    days.dispatchEvent(new Event('change', { bubbles: true }));
    await type(find<HTMLInputElement>('#mod-reason'), 'Cheating again.');
    await submit(find('.ligungi-mod-panel__form'));
    expect(server.callsTo('/api/mod/users/bob/suspend', 'POST')[0]?.body).toEqual({ days: null, reason: 'Cheating again.' });

    await click(button('Lift suspension'));
    await type(find<HTMLInputElement>('#mod-reason'), 'Appeal accepted.');
    await submit(find('.ligungi-mod-panel__form'));
    expect(server.callsTo('/api/mod/users/bob/unsuspend', 'POST')[0]?.body).toEqual({ reason: 'Appeal accepted.' });
  });

  it('takes away only the chat, and gives it back', async () => {
    let view = standing();
    profileWith(view);
    server
      .get('/api/mod/users/:name', () => view)
      .post('/api/mod/users/:name/suspend-chat', () => {
        view = standing({ chatSuspension: { until: Date.UTC(2027, 0, 4), reason: 'insults' } });
        return { ok: true };
      })
      .post('/api/mod/users/:name/unsuspend-chat', () => {
        view = standing();
        return { ok: true };
      });
    await openSite('/@/bob', { account: MOD, moderator: true });
    expect(button('Turn chat back on')).toBeUndefined();
    await click(button('Turn off chat'));
    expect(find('.ligungi-mod-panel__form').textContent).toContain('They can still play');
    await type(find<HTMLInputElement>('#mod-reason'), 'insults');
    await submit(find('.ligungi-mod-panel__form'));
    expect(server.callsTo('/api/mod/users/bob/suspend-chat', 'POST')[0]?.body).toEqual({ days: 7, reason: 'insults' });
    expect(find('.ligungi-mod-panel').textContent).toContain('Not suspended.');
    expect(find('.ligungi-mod-panel').textContent).toMatch(/Chat turned off until .*2027\. Reason: insults\./);

    await click(button('Turn chat back on'));
    await type(find<HTMLInputElement>('#mod-reason'), 'Talked it over.');
    await submit(find('.ligungi-mod-panel__form'));
    expect(server.callsTo('/api/mod/users/bob/unsuspend-chat', 'POST')[0]?.body).toEqual({ reason: 'Talked it over.' });
    expect(find('.ligungi-mod-panel').textContent).not.toContain('Chat turned off');
  });

  it('lists the accounts seen on the same network, saying it is not proof, and never shows a network', async () => {
    profileWith(standing());
    server.get('/api/mod/users/:name/networks', {
      configured: true,
      networks: 3,
      accounts: [
        { user: ALICE, networks: 2, firstShared: Date.UTC(2026, 11, 3), lastShared: Date.UTC(2026, 11, 20) },
        { user: user('carol'), networks: 1, firstShared: Date.UTC(2026, 11, 5), lastShared: Date.UTC(2026, 11, 5) },
      ],
    } satisfies ModNetworks);
    await openSite('/@/bob', { account: MOD, moderator: true });
    const section = find('.ligungi-mod-networks');
    expect(find('#mod-networks-title').textContent).toBe('Accounts on the same network');
    expect(section.textContent).toContain('in the last 30 days');
    expect(section.textContent).toContain('never proof on its own: a school, a family, a café or a mobile carrier');
    expect(section.textContent).toContain('Seen on 3 networks.');
    const lines = findAll('.ligungi-mod-networks li');
    expect(lines.map((line) => line.querySelector('a')?.getAttribute('href'))).toEqual([`/@/${ALICE.name}`, '/@/carol']);
    expect(lines[0]!.textContent).toContain('2 networks in common');
    expect(lines[0]!.textContent).toMatch(/In common since .*2026, last seen .*2026/);
    expect(lines[1]!.textContent).toContain('1 network in common');
    expect(server.callsTo('/api/mod/users/bob/networks')).toHaveLength(1);
    const result = await axe.run(section, { rules: { 'color-contrast': { enabled: false } } });
    expect(result.violations.map((violation) => violation.id)).toEqual([]);

    await loadLanguage('pt');
    await act(async () => updatePrefs({ lang: 'pt' }));
    await settle();
    expect(find('#mod-networks-title').textContent).toBe('Contas na mesma rede');
    expect(find('.ligungi-mod-networks').textContent).toContain('2 redes em comum');
  });

  it('says when nothing is shared, and when the server records no networks', async () => {
    profileWith(standing());
    await openSite('/@/bob', { account: MOD, moderator: true });
    expect(find('.ligungi-mod-networks').textContent).toContain('No network recorded for this player in that time.');
    expect(findAll('.ligungi-mod-networks li')).toEqual([]);

    await resetSite();
    profileWith(standing());
    server.get('/api/mod/users/:name/networks', { configured: false, networks: 0, accounts: [] } satisfies ModNetworks);
    await openSite('/@/bob', { account: MOD, moderator: true });
    expect(find('.ligungi-mod-networks').textContent).toContain('This server does not record networks now (IP_HASH_KEY is not set).');
  });

  const signals = (overrides: Partial<ModGameSignals> = {}): ModGameSignals => ({
    id: 'game0001',
    endedAt: Date.UTC(2026, 11, 20),
    mode: 'advanced',
    timeControl: { initial: 600, increment: 5 },
    color: 'white',
    opponent: 'alice',
    rhythm: null,
    leaves: 0,
    awayMs: 0,
    untrusted: 0,
    exempt: [],
    trouble: [],
    ...overrides,
  });

  it('shows the fair play signals as hints, the unusual ones in words, the exemptions and the Komugi tries', async () => {
    profileWith(standing());
    server.get('/api/mod/users/:name/fair-play', {
      networks: true,
      games: [
        signals({
          rhythm: { moves: 40, measured: 32, medianMs: 6_100, variation: 0.21, band: 0.78, correlation: 0.05, regular: true },
          leaves: 7,
          awayMs: 95_000,
          untrusted: 2,
        }),
        signals({
          id: 'game0002',
          opponent: 'carol',
          rhythm: { moves: 30, measured: 28, medianMs: 9_400, variation: 0.92, band: 0.2, correlation: 0.48, regular: false },
          leaves: 1,
          awayMs: 4_000,
        }),
        signals({
          id: 'game0003',
          rhythm: { moves: 8, measured: 6, medianMs: 3_000, variation: 0.5, band: 0.3, correlation: null, regular: null },
          exempt: ['screenReader', 'typed'],
        }),
      ],
      tries: [
        { at: Date.UTC(2026, 11, 19, 18, 5), tournament: { kind: 'arena', id: 'arena001' }, browser: 'Chrome · Android', match: 'account', user: BOB },
        { at: Date.UTC(2026, 11, 13, 18, 2), tournament: { kind: 'swiss', id: 'swiss001' }, browser: null, match: 'network', user: user('carol') },
      ],
    } satisfies ModFairPlay);
    await openSite('/@/bob', { account: MOD, moderator: true });
    const section = find('.ligungi-mod-fairplay');
    expect(find('#mod-fairplay-title').textContent).toBe('Fair play signals');
    expect(section.textContent).toContain('Signals, never proof: a moderator decides, with the games.');
    expect(section.textContent).toContain('can be faked or hidden by a modified page');
    const rows = findAll('.ligungi-mod-fairplay__games tbody tr');
    expect(rows.map((row) => row.querySelector('a')?.getAttribute('href'))).toEqual(['/game0001', '/game0002', '/game0003']);
    expect(rows[0]!.textContent).toContain('against alice');
    // A regular rhythm and every unusual page number are said in words, not by color only.
    expect([...rows[0]!.querySelectorAll('.ligungi-mod-fairplay__mark')].map((mark) => mark.textContent)).toEqual([
      'Regular rhythm',
      'left the page 7 times (unusual)',
      '1:35 away (unusual)',
      '2 presses on the board by a script (unusual)',
    ]);
    expect(rows[0]!.textContent).toContain('median 6.1 s · variation 0.21 · 78% near the median · follows the position 0.05 · 32 of 40 moves measured');
    expect(rows[1]!.textContent).toContain('Varied rhythm');
    expect(rows[1]!.querySelector('.ligungi-mod-fairplay__mark')).toBeNull();
    expect(rows[1]!.textContent).toContain('left the page 1 time');
    expect(rows[2]!.textContent).toContain('Too few moves to tell');
    expect(rows[2]!.textContent).toContain('the positions never differed');
    expect(rows[2]!.textContent).toContain('Left out (screen reader mode and typed moves): the page sends nothing');
    const tries = findAll('.ligungi-mod-fairplay .ligungi-mod-log li');
    expect(tries.map((entry) => entry.querySelector('a')?.getAttribute('href'))).toEqual(['/arena/arena001', '/swiss/swiss001']);
    expect(tries[0]!.textContent).toContain('Signed in as this player');
    expect(tries[0]!.textContent).toContain('Chrome · Android');
    expect(tries[1]!.textContent).toContain('From a network this player used, signed in as carol');
    expect(tries[1]!.textContent).toContain('Unknown browser');
    expect(section.textContent).toContain('so these tries come from modified pages or tools that kept the address');
    expect(section.textContent).toContain('Comparison with Komugi');
    expect(server.callsTo('/api/mod/users/bob/fair-play')).toHaveLength(1);
    const result = await axe.run(section, { rules: { 'color-contrast': { enabled: false } } });
    expect(result.violations.map((violation) => violation.id)).toEqual([]);

    await loadLanguage('pt');
    await act(async () => updatePrefs({ lang: 'pt' }));
    await settle();
    expect(find('#mod-fairplay-title').textContent).toBe('Sinais de jogo limpo');
    expect(find('.ligungi-mod-fairplay').textContent).toContain('saiu da página 7 vezes (fora do comum)');
  });

  it('says when there are no signals, and that without networks only the tries signed in count', async () => {
    profileWith(standing());
    server.get('/api/mod/users/:name/fair-play', { games: [], tries: [], networks: false } satisfies ModFairPlay);
    await openSite('/@/bob', { account: MOD, moderator: true });
    const section = find('.ligungi-mod-fairplay');
    expect(section.textContent).toContain('No rated live game with signals in that time.');
    expect(section.textContent).toContain('No try in that time.');
    expect(section.textContent).toContain('only the tries signed in as this player are listed');
    expect(findAll('.ligungi-mod-fairplay table')).toEqual([]);
  });

  it('closes the form when the same action is picked again, starting the next one empty', async () => {
    profileWith(standing());
    await openSite('/@/bob', { account: MOD, moderator: true });
    await click(button('Rename'));
    await type(find<HTMLInputElement>('#mod-reason'), 'Offensive name.');
    await click(button('Rename'));
    expect(document.querySelector('.ligungi-mod-panel__form')).toBeNull();
    await click(button('Clear profile'));
    expect(find<HTMLInputElement>('#mod-reason').value).toBe('');
  });

  it('renames the player and goes to their profile under the new name', async () => {
    profileWith(standing());
    server.post('/api/mod/users/:name/rename', { user: { name: 'bobby' } });
    await openSite('/@/bob', { account: MOD, moderator: true });
    await click(button('Rename'));
    await type(find<HTMLInputElement>('#mod-name'), 'bobby');
    await type(find<HTMLInputElement>('#mod-reason'), 'Offensive name.');
    await submit(find('.ligungi-mod-panel__form'));
    expect(server.callsTo('/api/mod/users/bob/rename', 'POST')[0]?.body).toEqual({ username: 'bobby', reason: 'Offensive name.' });
    expect(window.location.pathname).toBe('/@/bobby');
  });

  it("clears the profile's bio and links, which leave the page at once", async () => {
    profileWith(standing());
    server.post('/api/mod/users/:name/clear-profile', { ok: true });
    await openSite('/@/bob', { account: MOD, moderator: true });
    expect(find('.ligungi-profile-about__bio').textContent).toBe('Buy cheap coins here.');
    await click(button('Clear profile'));
    await type(find<HTMLInputElement>('#mod-reason'), 'Spam.');
    await submit(find('.ligungi-mod-panel__form'));
    expect(server.callsTo('/api/mod/users/bob/clear-profile', 'POST')[0]?.body).toEqual({ reason: 'Spam.' });
    expect(document.querySelector('.ligungi-profile-about__bio')).toBeNull();
  });

  it('says why an action failed, and keeps the form', async () => {
    profileWith(standing());
    server.post('/api/mod/users/:name/rename', failure(409, 'usernameTaken', 'Username taken'));
    await openSite('/@/bob', { account: MOD, moderator: true });
    await click(button('Rename'));
    await type(find<HTMLInputElement>('#mod-name'), 'alice');
    await type(find<HTMLInputElement>('#mod-reason'), 'Offensive name.');
    await submit(find('.ligungi-mod-panel__form'));
    expect(find('.ligungi-mod-panel .error').textContent).toBe('That username is already taken.');
    expect(document.querySelector('.ligungi-mod-panel__form')).not.toBeNull();
    expect(window.location.pathname).toBe('/@/bob');
  });

  it('offers no action on another moderator', async () => {
    profileWith(standing({ moderator: true }));
    await openSite('/@/bob', { account: MOD, moderator: true });
    expect(find('.ligungi-mod-panel').textContent).toContain('This account is a moderator');
    expect(button('Suspend')).toBeUndefined();
  });

  it("shows only the error when the player's standing cannot be loaded", async () => {
    profileWith(standing());
    server.get('/api/mod/users/:name', failure(404, 'userNotFound', 'User not found'));
    await openSite('/@/bob', { account: MOD, moderator: true });
    expect(document.querySelector('.ligungi-mod-panel')).toBeNull();
    expect(pageText()).toContain('User not found');
  });
});

describe('voiding a game', () => {
  const ended = gameView({ moves: ['M*e1', 'M*e9'], status: 'ended', outcome: { winner: 'white', reason: 'resign' }, canAbort: false });

  it('is offered to a moderator on a finished rated game, with the reason', async () => {
    server.get('/api/games/:id', ended).post('/api/mod/games/:id/void', { ok: true });
    await openSite('/abcd1234', { account: MOD, moderator: true });
    await click(button('Void game'));
    expect(find('.ligungi-modal .ligungi-notice').textContent).toContain('For games won by cheating');
    await type(find<HTMLInputElement>('#void-reason'), 'Engine use.');
    await submit(find('#void-reason').closest('form')!);
    expect(server.callsTo('/api/mod/games/abcd1234/void', 'POST')[0]?.body).toEqual({ reason: 'Engine use.' });
    expect(document.querySelector('#void-reason')).toBeNull();
  });

  it('keeps the dialog open with the error when the server refuses', async () => {
    server.get('/api/games/:id', ended).post('/api/mod/games/:id/void', failure(409, 'gameNotVoidable', 'Game not voidable'));
    await openSite('/abcd1234', { account: MOD, moderator: true });
    await click(button('Void game'));
    await type(find<HTMLInputElement>('#void-reason'), 'Engine use.');
    await submit(find('#void-reason').closest('form')!);
    expect(find('#void-reason').closest('form')!.querySelector('.error')?.textContent).toBe('Only finished rated games that are not voided yet can be voided.');
  });

  it.each([
    ['a game in progress', gameView({ id: 'live0001', moves: ['M*e1', 'M*e9'], canAbort: false }), MOD],
    ['a casual game', { ...ended, id: 'casual01', rated: false }, MOD],
    ['a player', { ...ended, id: 'rated001' }, ALICE],
  ])('is not offered on %s', async (_, game, account) => {
    server.get('/api/games/:id', game);
    await openSite(`/${game.id}`, { account, moderator: account === MOD });
    expect(server.callsTo(`/api/games/${game.id}`)).toHaveLength(1);
    expect(button('Void game')).toBeUndefined();
  });
});

describe("a moderator's tools on a study", () => {
  const view = (overrides: Partial<StudyView> = {}): StudyView => ({
    id: 'study001',
    title: 'Beginner openings',
    description: '',
    visibility: 'public',
    owner: BOB,
    hidden: false,
    createdAt: Date.UTC(2026, 10, 1),
    updatedAt: Date.UTC(2026, 11, 1),
    chapters: [{ id: 'chap0001', name: 'The general' }],
    mine: false,
    likes: 0,
    liked: false,
    topics: [],
    modes: ['beginner'],
    listedFrom: null,
    ...overrides,
  });
  const serve = (study: StudyView) =>
    server.get('/api/studies/:id', study).get('/api/studies/:id/chapters/:chapter', {
      id: 'chap0001',
      name: 'The general',
      fen: toFen(initialPosition('beginner')),
      orientation: 'white',
      root: { comment: '', shapes: [], children: [] },
    } satisfies StudyChapter);

  it('need a reason before hiding, clearing or deleting', async () => {
    serve(view());
    await openSite('/study/study001', { account: MOD, moderator: true });
    expect(['Hide study', "Clear this chapter's drawings", 'Delete study'].map((label) => button(label)?.disabled)).toEqual([true, true, true]);
    await type(find<HTMLTextAreaElement>('#study-mod-reason'), '   ');
    expect(button('Hide study')?.disabled).toBe(true);
  });

  it('hide the study and show it again, each with its reason', async () => {
    serve(view());
    server.post('/api/mod/studies/:id/hide', { ok: true });
    await openSite('/study/study001', { account: MOD, moderator: true });
    await type(find<HTMLTextAreaElement>('#study-mod-reason'), 'Offensive drawings.');
    await click(button('Hide study'));
    expect(server.callsTo('/api/mod/studies/study001/hide', 'POST')[0]?.body).toEqual({ reason: 'Offensive drawings.', hidden: true });
    // The reason is spent, and the button now shows the study again.
    expect(find<HTMLTextAreaElement>('#study-mod-reason').value).toBe('');
    await type(find<HTMLTextAreaElement>('#study-mod-reason'), 'Fixed by the author.');
    await click(button('Show study again'));
    expect(server.callsTo('/api/mod/studies/study001/hide', 'POST')[1]?.body).toEqual({ reason: 'Fixed by the author.', hidden: false });
  });

  it("clear the open chapter's drawings", async () => {
    serve(view());
    server.post('/api/mod/studies/:id/chapters/:chapter/clear-drawings', { ok: true });
    await openSite('/study/study001', { account: MOD, moderator: true });
    await type(find<HTMLTextAreaElement>('#study-mod-reason'), 'Offensive drawings.');
    await click(button("Clear this chapter's drawings"));
    expect(server.callsTo('/api/mod/studies/study001/chapters/chap0001/clear-drawings', 'POST')[0]?.body).toEqual({ reason: 'Offensive drawings.' });
  });

  it('delete the study and go back to the list, or say why they could not', async () => {
    serve(view());
    server.post('/api/mod/studies/:id/delete', failure(404, 'studyNotFound', 'Study not found'));
    await openSite('/study/study001', { account: MOD, moderator: true });
    await type(find<HTMLTextAreaElement>('#study-mod-reason'), 'Spam.');
    await click(button('Delete study'));
    expect(find('.ligungi-study__mod .error').textContent).toBe('Study not found.');
    expect(find<HTMLTextAreaElement>('#study-mod-reason').value).toBe('Spam.');

    server.post('/api/mod/studies/:id/delete', { ok: true }).get('/api/studies', { studies: [], more: false } satisfies StudyList);
    await click(button('Delete study'));
    expect(server.callsTo('/api/mod/studies/study001/delete', 'POST')[1]?.body).toEqual({ reason: 'Spam.' });
    expect(window.location.pathname).toBe('/study');
  });

  it('are not on a study for a player who is not a moderator', async () => {
    serve(view());
    await openSite('/study/study001', { account: ALICE });
    expect(document.querySelector('.ligungi-study__mod')).toBeNull();
  });
});

describe('reporting a study', () => {
  it('sends the study with the chapter and move the reader is on, and thanks them', async () => {
    server
      .get('/api/studies/:id', {
        id: 'study001',
        title: 'Openings',
        description: '',
        visibility: 'public',
        owner: BOB,
        hidden: false,
        createdAt: Date.UTC(2026, 10, 1),
        updatedAt: Date.UTC(2026, 11, 1),
        chapters: [{ id: 'chap0001', name: 'The general' }],
        mine: false,
        likes: 0,
        liked: false,
        topics: [],
        modes: ['beginner'],
        listedFrom: null,
      } satisfies StudyView)
      .get('/api/studies/:id/chapters/:chapter', {
        id: 'chap0001',
        name: 'The general',
        fen: toFen(initialPosition('beginner')),
        orientation: 'white',
        root: { comment: '', shapes: [], children: [] },
      } satisfies StudyChapter)
      .post('/api/reports', failure(429, 'tooManyAttempts', 'Too many attempts'));
    await openSite('/study/study001', { account: ALICE });
    await click(button('Report'));
    expect(pageText()).toContain('The general');
    // A study is reported for what it shows, or anything else: not for cheating.
    expect(findAll('.ligungi-report-form .ligungi-choice__label').map((label) => label.textContent)).toEqual(['Offensive content', 'Other']);
    await type(find<HTMLTextAreaElement>('#report-details'), 'Insults drawn on the board.');
    await submit(find('form.ligungi-report-form'));
    expect(find('form.ligungi-report-form .error').textContent).toBe('Too many attempts. Wait a minute.');

    server.post('/api/reports', { ok: true });
    await submit(find('form.ligungi-report-form'));
    expect(server.callsTo('/api/reports', 'POST')[1]?.body).toEqual({
      reason: 'content',
      details: 'Insults drawn on the board.',
      studyId: 'study001',
      chapterId: 'chap0001',
      chapterPath: '',
    });
    expect(find('.ligungi-success').textContent).not.toBe('');
  });
});
