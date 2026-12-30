// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';

/** The site's worker as the page sees it: it counts how often it is asked to keep the offline pages. */
const open = async (path: string, { standalone = false, saveData = false } = {}) => {
  vi.resetModules();
  window.history.replaceState(null, '', path);
  const worker = Object.assign(new EventTarget(), {
    asked: 0,
    register: async () => undefined,
    ready: Promise.resolve({ active: { postMessage: (message: { t: string }) => void (message.t === 'keep-offline' && worker.asked++) } }),
  });
  Object.defineProperty(navigator, 'serviceWorker', { value: worker, configurable: true });
  Object.defineProperty(navigator, 'connection', { value: { saveData }, configurable: true });
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: standalone && query === '(display-mode: standalone)' }));
  const { registerServiceWorker } = await import('../src/offline.ts');
  const { navigate } = await import('../src/core/router.ts');
  registerServiceWorker();
  await settle();
  return { worker, navigate };
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => vi.unstubAllGlobals());

describe('keeping the site for offline use', () => {
  it('keeps nothing in a tab that only passes by, and the offline pages once one of them opens', async () => {
    const { worker, navigate } = await open('/');
    navigate('/computers');
    await settle();
    expect(worker.asked).toBe(0);
    navigate('/lessons/pieces/1');
    await settle();
    expect(worker.asked).toBe(1);
    navigate('/analysis');
    await settle();
    expect(worker.asked).toBe(1);
  });

  it('keeps them when the tab starts on one of them, but not for a visitor who saves data', async () => {
    expect((await open('/computer')).worker.asked).toBe(1);
    expect((await open('/computer', { saveData: true })).worker.asked).toBe(0);
  });

  it('keeps them in the installed app from any page', async () => {
    expect((await open('/', { standalone: true, saveData: true })).worker.asked).toBe(1);
  });

  it("moves to a notification's page of this site and says so, and to no other site", async () => {
    const { worker } = await open('/');
    const click = async (path: unknown) => {
      const { port1, port2 } = new MessageChannel();
      const answers: unknown[] = [];
      port1.onmessage = (event) => answers.push(event.data);
      worker.dispatchEvent(Object.assign(new Event('message'), { data: { t: 'open', path }, ports: [port2] }));
      await new Promise((resolve) => setTimeout(resolve, 20));
      port1.close();
      return answers;
    };
    for (const path of ['//evil.example', '/\\evil.example', '/\\/evil.example', 'https://evil.example/', null]) expect(await click(path)).toEqual([]);
    expect(window.location.pathname).toBe('/');
    expect(await click('/abcd1234')).toEqual([true]);
    expect(window.location.pathname).toBe('/abcd1234');
  });

  it('asks again when a new version takes over and when the connection returns', async () => {
    const { worker } = await open('/', { standalone: true });
    worker.dispatchEvent(new Event('controllerchange'));
    await settle();
    expect(worker.asked).toBe(2);
    window.dispatchEvent(new Event('online'));
    await settle();
    // The pages the earlier tests opened listen on this window too.
    expect(worker.asked).toBeGreaterThan(2);
  });
});
