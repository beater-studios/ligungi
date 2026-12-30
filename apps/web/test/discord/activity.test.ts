// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://123456789012345678.discordsays.com/?frame_id=frame-1&instance_id=instance-1&platform=desktop" }
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { ActivityHallView } from '@ligungi/protocol';
import type { RoomSettings } from '../../src/discord/activity.ts';
import { NO_LOOK } from '../support/fixtures.ts';

/**
 * The site as a Discord Activity, with Discord's side played by a stand-in for its Embedded App SDK: it records the
 * commands the site sends and lets the test fire Discord's events.
 */
const discord = vi.hoisted(() => {
  const handlers: Record<string, (payload: never) => void> = {};
  const calls: { command: string; args: unknown }[] = [];
  const command =
    (name: string, answer: unknown = {}) =>
    async (args?: unknown) => {
      calls.push({ command: name, args });
      return answer;
    };
  return { handlers, calls, command };
});

vi.mock('@discord/embedded-app-sdk', () => ({
  DiscordSDK: class {
    readonly clientId: string;
    readonly instanceId = 'instance-1';
    readonly commands = {
      authorize: discord.command('authorize', { code: 'the-code' }),
      authenticate: discord.command('authenticate'),
      setActivity: discord.command('setActivity'),
      openExternalLink: discord.command('openExternalLink'),
      openInviteDialog: discord.command('openInviteDialog'),
      getInstanceConnectedParticipants: discord.command('getInstanceConnectedParticipants', {
        participants: [{ id: '42', username: 'bob_d', global_name: 'Bob', nickname: null, avatar: 'abc' }],
      }),
    };
    constructor(clientId: string) {
      this.clientId = clientId;
    }
    _getSearch() {
      return '';
    }
    async ready() {}
    async subscribe(event: string, handler: (payload: never) => void) {
      discord.handlers[event] = handler;
    }
  },
}));

// Discord serves the Activity from its own domain with these parameters (the environment options above); the site
// reads them as it loads, and only on that domain.
const { click, find, findAll, openSite, server, settle } = await import('../support/site.tsx');
const { ALICE } = await import('../support/fixtures.ts');
const { failure } = await import('../support/server.ts');
const activity = await import('../../src/discord/activity.ts');
const { SITE_URL } = await import('../../src/source.ts');

const commands = (name: string) => discord.calls.filter((call) => call.command === name).map((call) => call.args);

beforeAll(async () => {
  server
    .get('/api/activity/config', { clientId: '123456789012345678' })
    .post('/api/activity/session', { user: ALICE, reason: null, accessToken: 'access-token' });
  await openSite('/', { account: ALICE });
  await activity.startActivity();
  await settle();
});

describe('the Discord Activity', () => {
  it('knows it runs inside Discord, and says so on every request', () => {
    expect(activity.inActivity).toBe(true);
    expect(server.callsTo('/api/activity/config')[0]?.headers['x-ligungi-activity']).toBe('1');
  });

  it("signs the player in with Discord's authorization, then authenticates the SDK", () => {
    expect(commands('authorize')[0]).toMatchObject({ client_id: '123456789012345678', response_type: 'code', scope: ['identify', 'rpc.activities.write'] });
    expect(server.callsTo('/api/activity/session', 'POST')[0]?.body).toEqual({ code: 'the-code' });
    expect(commands('authenticate')[0]).toEqual({ access_token: 'access-token' });
    expect(activity.discordActivity.get()).toEqual({ status: 'ready', instanceId: 'instance-1', reason: null });
  });

  it('lists who is in the call, and keeps the list up to date', async () => {
    expect(activity.callPeople.get()).toEqual([{ id: '42', name: 'Bob', avatar: 'https://cdn.discordapp.com/avatars/42/abc.png?size=64' }]);
    discord.handlers.ACTIVITY_INSTANCE_PARTICIPANTS_UPDATE!({
      participants: [{ id: '7', username: 'carol', global_name: null, nickname: 'Caz', avatar: null }],
    } as never);
    expect(activity.callPeople.get()).toEqual([{ id: '7', name: 'Caz', avatar: null }]);
  });

  it("shows on the player's Discord status what they do on the site, only when it changes", async () => {
    const before = commands('setActivity').length;
    document.documentElement.setAttribute('data-activity-kind', 'game');
    document.documentElement.setAttribute('data-activity-mode', 'advanced');
    document.documentElement.setAttribute('data-activity-role', 'player');
    document.documentElement.setAttribute('data-activity-status', 'started');
    await settle();
    const last = commands('setActivity').at(-1) as { activity: { details: string; state: string } };
    expect(commands('setActivity').length).toBeGreaterThan(before);
    expect(last.activity).toMatchObject({ details: 'Advanced', state: 'Playing a game' });

    const count = commands('setActivity').length;
    document.documentElement.setAttribute('data-activity-status', 'started');
    await settle();
    expect(commands('setActivity')).toHaveLength(count);
  });

  it('says watching for a spectator, reviewing after the end, and browsing elsewhere', () => {
    expect(activity.presenceOf({ kind: 'game', mode: 'beginner', role: 'spectator', status: 'started' })).toEqual({
      details: 'Beginner',
      state: 'Watching a game',
    });
    expect(activity.presenceOf({ kind: 'game', mode: 'beginner', role: 'player', status: 'ended' })).toEqual({
      details: 'Beginner',
      state: 'Reviewing a game',
    });
    expect(activity.presenceOf({})).toEqual({ state: 'Browsing the site' });
  });

  it('shows only the board while Discord shows the Activity minimized', () => {
    discord.handlers.ACTIVITY_LAYOUT_MODE_UPDATE!({ layout_mode: 1 } as never);
    expect(document.body.classList.contains('ligungi-discord--pip')).toBe(true);
    discord.handlers.ACTIVITY_LAYOUT_MODE_UPDATE!({ layout_mode: 0 } as never);
    expect(document.body.classList.contains('ligungi-discord--pip')).toBe(false);
  });

  it("opens other sites in the player's browser, since Discord's frame cannot leave", () => {
    const outside = document.createElement('a');
    outside.href = 'https://example.org/page';
    document.body.append(outside);
    outside.click();
    expect(commands('openExternalLink').at(-1)).toEqual({ url: 'https://example.org/page' });

    const inside = document.createElement('a');
    inside.href = '/learn';
    document.body.append(inside);
    const opened = commands('openExternalLink').length;
    inside.click();
    expect(commands('openExternalLink')).toHaveLength(opened);

    // A file of the site downloads in the frame: it is not a page to open elsewhere.
    const file = document.createElement('a');
    file.href = '/assets/record.txt';
    file.download = 'record.txt';
    document.body.append(file);
    file.click();
    expect(commands('openExternalLink')).toHaveLength(opened);

    // A page of the site meant for a new tab opens in the browser, at the site's public address.
    const tab = document.createElement('a');
    tab.href = '/terms?lang=en';
    tab.target = '_blank';
    document.body.append(tab);
    tab.click();
    expect(commands('openExternalLink').at(-1)).toEqual({ url: `${SITE_URL}/terms?lang=en` });
  });

  it("works the call's rooms, races and invitations with the call's instance", async () => {
    server
      .get('/api/activity/rooms', { rooms: [], games: [] })
      .post('/api/activity/rooms', { challengeId: 'chal0001' })
      .post('/api/activity/rooms/:id/join', { gameId: 'game0001' })
      .post('/api/activity/race', { id: 'race0001' })
      .delete('/api/challenges/:id', { ok: true });
    await activity.callRooms();
    expect(server.callsTo('/api/activity/rooms', 'GET').at(-1)?.query.get('instanceId')).toBe('instance-1');
    expect(await activity.openRoom({ mode: 'advanced', timeControl: { initial: 600, increment: 5 }, color: 'random' } satisfies RoomSettings)).toEqual({
      challengeId: 'chal0001',
    });
    expect(server.callsTo('/api/activity/rooms', 'POST').at(-1)?.body).toMatchObject({ instanceId: 'instance-1', mode: 'advanced' });
    expect(await activity.joinRoom('chal0001')).toEqual({ gameId: 'game0001' });
    expect(await activity.raceWithCall()).toEqual({ id: 'race0001' });
    await activity.closeRoom('chal0001');
    expect(server.callsTo('/api/challenges/chal0001', 'DELETE')).toHaveLength(1);
    activity.inviteToCall();
    await settle();
    expect(commands('openInviteDialog')).toHaveLength(1);
  });

  it('signs in again, once and with nothing to click, when the server no longer knows who the player is on Discord', async () => {
    let known = false;
    server
      .get('/api/activity/rooms', () => (known ? { rooms: [], games: [], race: null } : failure(401, 'activitySignInRequired')))
      .post('/api/activity/session', () => {
        known = true;
        return { user: ALICE, reason: null, accessToken: 'another-token' };
      });
    const asked = commands('authorize').length;
    const signed = server.callsTo('/api/activity/session', 'POST').length;
    expect(await Promise.all([activity.callRooms(), activity.callRooms()])).toHaveLength(2);
    expect(commands('authorize')).toHaveLength(asked + 1);
    expect(commands('authorize').at(-1)).toMatchObject({ prompt: 'none' });
    expect(server.callsTo('/api/activity/session', 'POST')).toHaveLength(signed + 1);
    // Refused again after signing in: it says so instead of asking for ever.
    server.get('/api/activity/rooms', () => failure(401, 'activitySignInRequired'));
    await expect(activity.callRooms()).rejects.toMatchObject({ code: 'activitySignInRequired' });
    expect(commands('authorize')).toHaveLength(asked + 2);
  });

  it("shows the call's rooms on the home page, joins one, and switches to the site's own pages and back", async () => {
    const hall: ActivityHallView = {
      rooms: [
        {
          challengeId: 'chal0002',
          settings: {
            mode: 'beginner',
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
          challenger: { name: 'bob', user: { id: 'id-bob', name: 'bob' }, rating: 1600, provisional: false, look: NO_LOOK },
          mine: false,
        },
      ],
      games: [],
      race: null,
    };
    server.get('/api/activity/rooms', hall).post('/api/activity/rooms/:id/join', { gameId: 'game0002' });
    await openSite('/', { account: ALICE });
    await settle();
    const tab = (label: string) => findAll<HTMLButtonElement>('.ligungi-hub-switch button').find((button) => button.textContent === label);
    expect(document.body.classList.contains('ligungi-discord--call')).toBe(true);
    expect(tab('Call')?.getAttribute('aria-pressed')).toBe('true');
    expect(find('.ligungi-hub__row').textContent).toContain('bob');
    expect(findAll<HTMLAnchorElement>('.ligungi-hub-footer a').at(-1)?.getAttribute('href')).toBe(SITE_URL);

    await click(tab('Site'));
    expect(document.body.classList.contains('ligungi-discord--call')).toBe(false);
    expect(document.querySelector('.ligungi-home')).not.toBeNull();
    await click(tab('Call'));
    expect(document.body.classList.contains('ligungi-discord--call')).toBe(true);

    await click(findAll<HTMLButtonElement>('.ligungi-hub__row button').find((button) => button.textContent === 'Join'));
    expect(server.callsTo('/api/activity/rooms/chal0002/join', 'POST')).toHaveLength(1);
    expect(window.location.pathname).toBe('/game0002');
  });
});
