// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { TIME_PRESETS, type DiscordLinkView, type LobbyView, type ScheduledGameView, type SeekView } from '@ligungi/protocol';
import { beforeEach, describe, expect, it } from 'vitest';
import { click, find, findAll, openSite, pageText, resetSite, server, submit } from '../support/site.tsx';
import { ALICE, BOB, NO_LOOK } from '../support/fixtures.ts';

beforeEach(async () => {
  await resetSite();
  sessionStorage.clear();
});

const view = (link: DiscordLinkView['link'], matchmaking = true): DiscordLinkView => ({ enabled: true, matchmaking, link });
const LINKED = view({ discordName: 'alice_d', tier: null, paused: false, relink: false, linkedAt: 0 });

const choose = async (name: string, label: string) =>
  click(findAll<HTMLInputElement>(`input[name="${name}"]`).find((radio) => radio.closest('label')?.textContent?.includes(label)));

const openCreate = async (button = 'Create a game', path = '/') => {
  await openSite(path, { account: ALICE });
  if (path === '/') await click(findAll('.ligungi-home__actions button').find((element) => element.textContent?.includes(button)));
  return find('form.ligungi-create');
};

describe('Post on Discord', () => {
  it('posts an open game for a player with Discord linked, naming their @', async () => {
    server.get('/api/account/discord', LINKED).post('/api/seeks', { seekId: 'seek0001' });
    const form = await openCreate();
    const box = find<HTMLInputElement>('#cg-discord');
    expect(box.disabled).toBe(false);
    expect(box.checked).toBe(false);
    expect(find('.ligungi-create__discord').textContent).toContain('as @alice_d');
    await click(box);
    await submit(form);
    expect(server.callsTo('/api/seeks', 'POST')[0]?.body).toMatchObject({ mode: 'advanced', discord: true });
  });

  it('sends nothing for Discord when the box is left alone', async () => {
    server.get('/api/account/discord', LINKED).post('/api/seeks', { seekId: 'seek0001' });
    const form = await openCreate();
    await submit(form);
    expect(server.callsTo('/api/seeks', 'POST')[0]?.body).not.toHaveProperty('discord');
  });

  it('offers to link Discord and opens the dialog again with the choices kept', async () => {
    server.get('/api/account/discord', view(null));
    await openCreate();
    expect(find<HTMLInputElement>('#cg-discord').disabled).toBe(true);
    await choose('cg-mode', 'Intermediate');
    await choose('cg-rated', 'Casual');
    const link = find<HTMLAnchorElement>('.ligungi-create__discord-link');
    expect(link.getAttribute('href')).toBe('/api/discord/link?back=create');
    expect(link.textContent).toBe('Link Discord');
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(JSON.parse(sessionStorage.getItem('ligungi.createDraft')!)).toMatchObject({ mode: 'intermediate', rated: false });

    // Discord sends the player back to /?create=lobby once linked.
    await resetSite();
    sessionStorage.setItem('ligungi.createDraft', JSON.stringify({ mode: 'intermediate', rated: false }));
    server.get('/api/account/discord', LINKED).post('/api/seeks', { seekId: 'seek0002' });
    await openSite('/?create=lobby&discord=linked', { account: ALICE });
    const form = find('form.ligungi-create');
    expect(find<HTMLInputElement>('#cg-discord').checked).toBe(true);
    await submit(form);
    expect(server.callsTo('/api/seeks', 'POST')[0]?.body).toMatchObject({ mode: 'intermediate', rated: false, discord: true });
    expect(sessionStorage.getItem('ligungi.createDraft')).toBeNull();
  });

  it('leaves out of the choices kept what the dialog does not offer', async () => {
    sessionStorage.setItem('ligungi.createDraft', JSON.stringify({ mode: 'expert', minutes: 'ten', increment: -4, speed: 'live', rated: false, date: 5 }));
    server.get('/api/account/discord', LINKED).post('/api/seeks', { seekId: 'seek0003' });
    await openSite('/?create=lobby&discord=linked', { account: ALICE });
    await submit(find('form.ligungi-create'));
    expect(server.callsTo('/api/seeks', 'POST')[0]?.body).toMatchObject({ mode: 'advanced', rated: false, timeControl: { initial: 600, increment: 5 } });
  });

  it('forgets the choices of a visit to Discord that was given up on', async () => {
    sessionStorage.setItem('ligungi.createDraft', JSON.stringify({ mode: 'intermediate', rated: false }));
    server.get('/api/account/discord', view(null));
    await openCreate();
    expect(
      findAll<HTMLInputElement>('input[name="cg-mode"]')
        .find((radio) => radio.checked)
        ?.closest('label')?.textContent,
    ).toContain('Advanced');
    expect(sessionStorage.getItem('ligungi.createDraft')).toBeNull();
  });

  it('asks a player who left the Discord server to join it again', async () => {
    server.get('/api/account/discord', view({ discordName: 'alice_d', tier: null, paused: true, relink: false, linkedAt: 0 }));
    await openCreate();
    expect(find<HTMLInputElement>('#cg-discord').disabled).toBe(true);
    expect(pageText()).toContain('You left our Discord server.');
    expect(find('.ligungi-create__discord-link').textContent).toBe('Join the Discord');
  });

  it('is not offered without the matchmaking channel, nor for a friend', async () => {
    server.get('/api/account/discord', view(null, false));
    await openCreate();
    expect(document.querySelector('#cg-discord')).toBeNull();
    await resetSite();
    server.get('/api/account/discord', LINKED);
    await openCreate('Play with a friend');
    expect(document.querySelector('#cg-discord')).toBeNull();
  });

  it('posts a scheduled game, saying the time shows in each reader time zone', async () => {
    const created = { id: 'sched001' } as ScheduledGameView;
    server.get('/api/account/discord', LINKED).post('/api/scheduled', created).get('/api/scheduled/sched001', created);
    const form = await openCreate();
    await click(find('#cg-schedule'));
    expect(find('.ligungi-create__discord').textContent).toContain("with the time in each reader's time zone");
    await click(find('#cg-discord'));
    await submit(form);
    expect(server.callsTo('/api/scheduled', 'POST')[0]?.body).toMatchObject({ discord: true });
  });
});

describe('joining a game posted on Discord', () => {
  const seek = (id: string, overrides: Partial<SeekView> = {}): SeekView => ({
    id,
    settings: {
      mode: 'advanced',
      rated: false,
      timeControl: TIME_PRESETS[1]!,
      daysPerMove: null,
      color: 'random',
      freeDraft: false,
      doneWithLast: false,
      fullDraft: false,
      afterDraft: 'first',
      blindDraft: false,
      partialBetrayal: false,
      randomFirst: false,
    },
    player: { name: 'bob', user: BOB, rating: 1600, provisional: false, look: NO_LOOK },
    mine: false,
    createdAt: 0,
    ...overrides,
  });
  const lobby = (seeks: SeekView[]): LobbyView => ({ seeks, playing: 0, online: 2 });

  it('asks to join the game the post links to', async () => {
    server.get('/api/lobby', lobby([seek('seek0001')])).post('/api/seeks/seek0001/accept', { gameId: 'game0001' });
    await openSite('/?join=seek0001', { account: ALICE });
    expect(find('[role="dialog"] h2').textContent).toBe("Join bob's game?");
    expect(window.location.search).toBe('');
    await click(findAll<HTMLButtonElement>('[role="dialog"] button').find((button) => button.textContent === 'Join'));
    expect(server.callsTo('/api/seeks/seek0001/accept', 'POST')).toHaveLength(1);
    expect(window.location.pathname).toBe('/game0001');
  });

  it('says when the game is no longer open', async () => {
    server.get('/api/lobby', lobby([]));
    await openSite('/?join=seek0009', { account: ALICE });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(pageText()).toContain('That game is no longer open.');
  });
});
