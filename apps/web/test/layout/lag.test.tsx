// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { act } from 'preact/test-utils';
import { beforeEach, describe, expect, it } from 'vitest';
import { gradeOf } from '../../src/core/lag.ts';
import { socket } from '../../src/core/socket.ts';
import { click, find, findAll, openSite, resetSite, settle } from '../support/site.tsx';

beforeEach(async () => {
  await resetSite();
  socket.lag.set(null);
});

const lag = (ping: number, server = 1) => act(() => socket.lag.set({ ping, server }));
const lit = (selector: string) => findAll(`${selector} signal i`).filter((bar) => !bar.classList.contains('off')).length;

describe('the delay of the connection', () => {
  it('goes from great to poor', () => {
    expect([10, 150, 151, 400, 401, 700, 701].map(gradeOf)).toEqual(['great', 'great', 'good', 'good', 'slow', 'slow', 'poor']);
  });

  it('is the last line of the menu, for a visitor too, and leads to its page', async () => {
    await openSite('/');
    await settle();
    await click(find('.dasher .toggle'));
    const line = find<HTMLAnchorElement>('#dasher_app > a.status');
    expect(line.textContent).toBe('Measuring your connection...');
    expect(lit('#dasher_app')).toBe(0);
    await lag(200, 3);
    expect(line.textContent).toBe('Connection 200 ms Server 3 ms');
    expect(lit('#dasher_app')).toBe(3);
    expect(line.getAttribute('href')).toBe('/lag');
  });

  it('is said in words on its page, whose fault it is included, with what to expect by region', async () => {
    await openSite('/lag');
    await settle();
    const state = () => find('.ligungi-lag__state').textContent;
    const numbers = () => findAll('.ligungi-lag__numbers dd:not(.ligungi-lag__note)').map((number) => number.textContent);
    expect([state(), numbers()]).toEqual(['Measuring your connection...', ['...', '...']]);
    await lag(38);
    expect([state(), numbers()]).toEqual(['Your connection is great', ['38 ms', '1 ms']]);
    await lag(1200);
    expect(state()).toBe('Your connection is very slow');
    await lag(320, 250);
    expect(state()).toBe('The delay is on our server');
    await act(() => {
      socket.lag.set(null);
      socket.status.set('closed');
    });
    expect(state()).toBe('No connection. Trying to reconnect...');
    expect(find('.ligungi-lag__regions tbody tr').textContent).toBe('São Paulo10 ms');
  });
});
