// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

// A small Chrome DevTools Protocol client over the browser's debugging pipe: enough to open tabs in separate browser
// contexts, load pages, run scripts in them and press keys.

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import type { Readable, Writable } from 'node:stream';
import { tempDir } from './cleanup.ts';

type Message = { id?: number; method?: string; params?: Record<string, unknown>; sessionId?: string; result?: unknown; error?: { message: string } };

const CANDIDATES = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
];

export interface Page {
  /** The browser context, with its own cookies and storage; a new tab in it keeps the same session. */
  readonly context: string;
  readonly send: (method: string, params?: Record<string, unknown>) => Promise<unknown>;
  readonly evaluate: <T>(expression: string) => Promise<T>;
  readonly goto: (url: string) => Promise<void>;
  readonly viewport: (width: number, height: number) => Promise<void>;
  readonly key: (key: string, options?: { shift?: boolean; text?: string }) => Promise<void>;
  readonly close: () => Promise<void>;
}

export interface Browser {
  readonly page: (context?: string) => Promise<Page>;
  /** Ends the browser, waits for it to exit and removes its profile. */
  readonly close: () => Promise<void>;
}

const KEY_CODES: Readonly<Record<string, number>> = { Tab: 9, Enter: 13, Escape: 27 };

export const launch = async (): Promise<Browser> => {
  const executable = CANDIDATES.find((path): path is string => Boolean(path && existsSync(path)));
  if (!executable) throw new Error('No Chromium-based browser found; set CHROME_PATH');
  const profile = tempDir('profile');
  const args = [
    '--headless=new',
    '--remote-debugging-pipe',
    `--user-data-dir=${profile.path}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    // Several tabs stay open (one per player); none may be slowed down for being in the background.
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
  ];
  // The CI runner's kernel does not allow Chrome's sandbox; the browser only loads the site served by this script.
  if (process.env.CI) args.push('--no-sandbox', '--disable-dev-shm-usage');
  // The protocol goes over two pipes of the browser process (fd 3 in, fd 4 out), one JSON message per NUL-ended chunk:
  // no port, and none of the dropped WebSocket connections seen with a long run.
  const chrome: ChildProcess = spawn(executable, [...args, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  profile.usedBy(chrome);
  const input = chrome.stdio[3] as Writable;
  const output = chrome.stdio[4] as Readable;
  let next = 0;
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  const listeners = new Set<(message: Message) => void>();
  let gone: Error | undefined;
  const fail = (error: Error) => {
    gone ??= error;
    for (const waiting of pending.values()) waiting.reject(gone);
    pending.clear();
  };
  chrome.on('error', fail);
  chrome.on('exit', (code, signal) => fail(new Error(`The browser exited (${code ?? signal})`)));
  // Writing to a browser that has just died; its exit, above, is what fails the call.
  input.on('error', () => undefined);
  let buffered = '';
  // Text, not bytes, so a character split across two chunks stays whole.
  output.setEncoding('utf8');
  output.on('data', (chunk: string) => {
    buffered += chunk;
    let end: number;
    while ((end = buffered.indexOf('\0')) >= 0) {
      const message = JSON.parse(buffered.slice(0, end)) as Message;
      buffered = buffered.slice(end + 1);
      const waiting = message.id === undefined ? undefined : pending.get(message.id);
      if (waiting) {
        pending.delete(message.id!);
        if (message.error) waiting.reject(new Error(message.error.message));
        else waiting.resolve(message.result);
      } else for (const listener of listeners) listener(message);
    }
  });
  // A call that gets no answer fails instead of leaving CI waiting until its own timeout.
  const send = (method: string, params: Record<string, unknown> = {}, sessionId?: string) =>
    new Promise<unknown>((resolve, reject) => {
      if (gone) return reject(gone);
      const id = ++next;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${method} got no answer in 30 s`));
      }, 30_000);
      pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      input.write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
    });

  const page = async (context?: string): Promise<Page> => {
    const browserContextId =
      context ?? ((await send('Target.createBrowserContext', { disposeOnDetach: true })) as { browserContextId: string }).browserContextId;
    const { targetId } = (await send('Target.createTarget', { url: 'about:blank', browserContextId })) as { targetId: string };
    const { sessionId } = (await send('Target.attachToTarget', { targetId, flatten: true })) as { sessionId: string };
    const call = (method: string, params?: Record<string, unknown>) => send(method, params, sessionId);
    await call('Page.enable');
    await call('Runtime.enable');
    await call('Page.setLifecycleEventsEnabled', { enabled: true });
    // The site's service worker answers navigations in production and can hold one; every load goes to the server.
    await call('Network.enable');
    await call('Network.setBypassServiceWorker', { bypass: true });
    // The site's CSP would refuse the scripts the checks inject.
    await call('Page.setBypassCSP', { enabled: true });
    // The same pages on every machine: lila's header sticks to the top only when motion is allowed, and a system set to
    // reduce motion would hide focus problems under it.
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    // An alert or a confirmation would hold every script run until someone answers it.
    listeners.add((message) => {
      if (message.sessionId === sessionId && message.method === 'Page.javascriptDialogOpening') void call('Page.handleJavaScriptDialog', { accept: false });
    });
    const lifecycle = (name: string, timeout: number) =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(done, timeout);
        function done() {
          clearTimeout(timer);
          listeners.delete(listener);
          resolve();
        }
        const listener = (message: Message) => {
          if (message.sessionId === sessionId && message.method === 'Page.lifecycleEvent' && message.params?.name === name) done();
        };
        listeners.add(listener);
      });
    return {
      context: browserContextId,
      send: call,
      evaluate: async <T>(expression: string) => {
        const result = (await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })) as {
          result: { value: T };
          exceptionDetails?: { text: string; exception?: { description?: string } };
        };
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
        return result.result.value;
      },
      goto: async (url) => {
        await call('Page.bringToFront');
        const idle = lifecycle('networkAlmostIdle', 8000);
        await call('Page.navigate', { url });
        await idle;
        await new Promise((resolve) => setTimeout(resolve, 400));
      },
      viewport: async (width, height) => {
        await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
      },
      key: async (key, options = {}) => {
        const code = KEY_CODES[key] ?? 0;
        const base = { key, code: key, windowsVirtualKeyCode: code, modifiers: options.shift ? 8 : 0 };
        await call('Input.dispatchKeyEvent', { type: 'keyDown', ...base, ...(options.text ? { text: options.text } : {}) });
        await call('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
      },
      close: async () => {
        await send('Target.closeTarget', { targetId }).catch(() => undefined);
      },
    };
  };

  try {
    await send('Browser.getVersion');
  } catch (error) {
    await profile.close();
    throw new Error(`Could not open ${executable}: ${(error as Error).message}`, { cause: error });
  }
  return { page, close: profile.close };
};
