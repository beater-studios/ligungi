// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '../../src/components/ErrorBoundary.tsx';
import { PlayerEmblem } from '../../src/emblems/Emblem.tsx';
import type { PlayerLook } from '@ligungi/protocol';

const root = document.createElement('div');
const Page = ({ broken }: { broken: boolean }) => {
  if (broken) throw new Error('a part this version does not know');
  return <p>the page</p>;
};
const show = (at: string, broken: boolean, silent = false) =>
  act(() =>
    render(
      <ErrorBoundary at={at} silent={silent}>
        <Page broken={broken} />
      </ErrorBoundary>,
      root,
    ),
  );

afterEach(() => {
  act(() => render(null, root));
  vi.restoreAllMocks();
});

describe('a page that fails while drawn', () => {
  it('says so with a way out, and lets the next page work, and that same page later', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    show('/a', true);
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('This page stopped working');
    expect(root.querySelector('a')?.getAttribute('href')).toBe('/');
    show('/b', false);
    expect(root.textContent).toBe('the page');
    show('/a', false);
    expect(root.textContent).toBe('the page');
  });

  it('shows nothing over a video', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    show('/a', true, true);
    expect(root.textContent).toBe('');
  });
});

describe('an emblem with a part of a newer version', () => {
  it('is drawn as the one of the name', () => {
    const newer = { emblem: { symbol: 'fromTheFuture', color: 'fromTheFuture', frame: 'fromTheFuture' }, title: null } as unknown as PlayerLook;
    act(() => render(<PlayerEmblem name="alice" look={newer} size={30} />, root));
    const drawn = root.innerHTML;
    act(() => render(<PlayerEmblem name="alice" look={{ emblem: null, title: null }} size={30} />, root));
    expect(drawn).toContain('<svg');
    expect(drawn.replace(/id="[^"]*"|url\([^)]*\)/g, '')).toBe(root.innerHTML.replace(/id="[^"]*"|url\([^)]*\)/g, ''));
  });
});
