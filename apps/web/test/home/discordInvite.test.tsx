// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { session } from '../../src/core/session.ts';
import { LINKS } from '../../src/i18n/content/shared.tsx';
import { DISCORD_INVITE_KEY, DiscordInvite } from '../../src/pages/home/DiscordInvite.tsx';

const mount = () => {
  const root = document.createElement('div');
  act(() => render(h(DiscordInvite, null), root));
  return root;
};

const answer = (body: object) => vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));

beforeEach(() => session.set({ loaded: true, user: null, moderator: false }));

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('Discord invitation on the home page', () => {
  it('links to its own invite and stays closed once closed', () => {
    const root = mount();
    const join = root.querySelector<HTMLAnchorElement>('.ligungi-home__discord-join');
    expect(join?.href).toBe(LINKS.discordHome);
    expect(join?.target).toBe('_blank');
    act(() => root.querySelector<HTMLButtonElement>('.ligungi-home__discord-close')!.click());
    expect(root.querySelector('.ligungi-home__discord')).toBeNull();
    expect(localStorage.getItem(DISCORD_INVITE_KEY)).toBe('dismissed');
    expect(mount().querySelector('.ligungi-home__discord')).toBeNull();
  });

  it('is not shown to an account already linked to Discord', async () => {
    const fetch = answer({ enabled: true, link: { discordName: 'ana', tier: null, paused: false, relink: false, linkedAt: 0 } });
    vi.stubGlobal('fetch', fetch);
    session.set({ loaded: true, user: { id: 'u1', name: 'ana' }, moderator: false });
    const root = mount();
    // Not even for a moment while the link is being looked up.
    expect(root.querySelector('.ligungi-home__discord')).toBeNull();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(fetch).toHaveBeenCalled();
    expect(root.querySelector('.ligungi-home__discord')).toBeNull();
  });

  it('waits for the session before showing', () => {
    session.set({ loaded: false, user: null, moderator: false });
    expect(mount().querySelector('.ligungi-home__discord')).toBeNull();
  });

  it('shows for an account that is not linked, once that is known', async () => {
    vi.stubGlobal('fetch', answer({ enabled: true, link: null }));
    session.set({ loaded: true, user: { id: 'u1', name: 'ana' }, moderator: false });
    const root = mount();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(root.querySelector('.ligungi-home__discord')).not.toBeNull();
  });
});
