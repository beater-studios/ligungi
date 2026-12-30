// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { goToTarget, navigate } from '../../src/core/router.ts';

const arrived = vi.fn();
const settle = () => vi.advanceTimersByTimeAsync(0);
/** A page that shows, with its parts. */
const show = async (...ids: string[]) => {
  document.body.replaceChildren(...ids.map((id) => Object.assign(document.createElement('section'), { id })));
  await settle();
};

beforeEach(() => {
  vi.useFakeTimers();
  window.scrollTo = vi.fn();
  Element.prototype.scrollIntoView = function () {
    arrived((this as Element).id);
  };
  arrived.mockClear();
});
afterEach(() => {
  navigate('/');
  vi.useRealTimers();
});

describe('links to a part of a page', () => {
  it('go to the part of the new page once it shows, and move the focus there', async () => {
    await show('email');
    navigate('/account/security#email');
    // Still the page being left, which happens to have a part of the same name.
    expect(arrived).not.toHaveBeenCalled();
    await show('password');
    await vi.advanceTimersByTimeAsync(2_000);
    await show('password', 'email');
    expect(arrived.mock.calls).toEqual([['email']]);
    expect(document.activeElement?.id).toBe('email');
    await show('email');
    expect(arrived).toHaveBeenCalledTimes(1);
  });

  it('go there at once on a page already shown', async () => {
    await show('feed');
    window.history.replaceState(null, '', '/#feed');
    goToTarget();
    expect(arrived.mock.calls).toEqual([['feed']]);
  });

  it('leave the visitor alone once they do something else, or when the part takes too long', async () => {
    await show();
    navigate('/friends#feed');
    window.dispatchEvent(new Event('wheel'));
    await show('feed');
    navigate('/account/security#email');
    await vi.advanceTimersByTimeAsync(5_000);
    await show('email');
    expect(arrived).not.toHaveBeenCalled();
  });

  it('are not the moves of a game', async () => {
    navigate('/abcd1234#12');
    await show('12');
    expect(arrived).not.toHaveBeenCalled();
  });
});
