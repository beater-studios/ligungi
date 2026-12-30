// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pageOnDemand } from '../../src/core/page.tsx';
import { loadRoute } from '../../src/routes.tsx';

const root = document.createElement('div');
document.body.append(root);
const wait = (ms = 0) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
const Hello = ({ name }: { name: string }) => <main>hello {name}</main>;
/** jsdom cannot reload: what the page asks of the browser is only counted. */
const reload = vi.fn();

beforeEach(() => {
  sessionStorage.clear();
  reload.mockClear();
  vi.stubGlobal('location', { ...window.location, reload });
});
afterEach(() => {
  act(() => render(null, root));
  vi.unstubAllGlobals();
});

describe('a page downloaded when it is opened', () => {
  it('says it is loading only when it takes a while, then shows', async () => {
    let arrive = (_: { Hello: typeof Hello }): void => undefined;
    const Page = pageOnDemand(
      () => new Promise<{ Hello: typeof Hello }>((resolve) => (arrive = resolve)),
      (module) => module.Hello,
    );
    act(() => render(<Page name="alice" />, root));
    expect(root.querySelector('main')?.getAttribute('aria-busy')).toBe('true');
    expect(root.textContent).toBe('');
    await wait(450);
    expect(root.textContent).toBe('Loading...');
    arrive({ Hello });
    await wait();
    expect(root.textContent).toBe('hello alice');
  });

  it('shows at once when it was waited for before', async () => {
    const Page = pageOnDemand(
      () => Promise.resolve({ Hello }),
      (module) => module.Hello,
    );
    await Page.load();
    act(() => render(<Page name="bob" />, root));
    expect(root.textContent).toBe('hello bob');
  });

  it('opens the page again once when its file is gone, as after a new version, and says so if that did not help', async () => {
    const load = vi.fn(() => Promise.reject(new Error('404')));
    const Page = pageOnDemand<{ Hello: typeof Hello }, { name: string }>(load, (module) => module.Hello);
    act(() => render(<Page name="alice" />, root));
    await wait();
    expect(reload).toHaveBeenCalledTimes(1);
    act(() => render(null, root));
    act(() => render(<Page name="alice" />, root));
    await wait();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledTimes(2);
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Could not load this page');
  });

  it('does not open it again without a connection', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const Page = pageOnDemand<{ Hello: typeof Hello }, { name: string }>(
      () => Promise.reject(new Error('offline')),
      (module) => module.Hello,
    );
    act(() => render(<Page name="alice" />, root));
    await wait();
    expect(reload).not.toHaveBeenCalled();
    expect(root.querySelector('[role="alert"]')).not.toBeNull();
    vi.restoreAllMocks();
  });

  it('is found by its address, and an address with nothing to download is no error', async () => {
    await expect(loadRoute('/achievements')).resolves.toBeUndefined();
    await expect(loadRoute('/')).resolves.toBeUndefined();
    await expect(loadRoute('/no/such/page')).resolves.toBeUndefined();
  });
});
