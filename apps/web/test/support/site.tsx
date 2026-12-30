// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AccountEmail, UserRef, WrappedInvite } from '@ligungi/protocol';
import { me } from './fixtures.ts';
import { FakeServer, FakeWebSocket } from './server.ts';

/**
 * The whole site in jsdom, talking to a fake server. Import it before anything from `src` (the test file needs
 * `// @vitest-environment jsdom`): it replaces `fetch` and `WebSocket` first, since the site's modules use them as they
 * load. The app stays mounted for the whole file; call `resetSite` before each test and `openSite` to show a page.
 */

export const server = new FakeServer();
globalThis.fetch = server.fetch;
type WorkerHandler = (event: { data: unknown }) => void;
let mateHandler: WorkerHandler | null = null;

/** The mate checker's own code (`src/puzzles/mate.worker.ts`), loaded once: it sets `self.onmessage`, taken from there. */
const loadMateWorker = async (): Promise<WorkerHandler> => {
  if (mateHandler) return mateHandler;
  const before = self.onmessage;
  await import('../../src/puzzles/mate.worker.ts');
  const handler = self.onmessage as unknown as WorkerHandler;
  self.onmessage = before;
  return (mateHandler = handler);
};

/** What the page asks the computer: the position (FEN), the level and the earlier positions of the game. */
export interface ComputerRequest {
  readonly fen: string;
  readonly level: number;
  readonly history: readonly string[];
}

/**
 * The computer's side in a test: `answer` picks its move (machine notation) for each request, or none to keep it
 * thinking. Without one it never answers. `resetSite` takes it away.
 */
export const computer = {
  answer: null as ((request: ComputerRequest) => string | null) | null,
  requests: [] as ComputerRequest[],
};

/** The workers the page started, by their script, and whether they fail instead of answering, as one whose script did not load. */
export const workers = { failing: false, started: [] as string[] };

/**
 * Web Workers in jsdom. The mate checker (puzzles, Racer, mate lessons) runs its real code here and answers on the next
 * tick; the computer's worker answers with `computer.answer`, so a test chooses its moves.
 */
class FakeWorker {
  readonly #url: string;
  readonly #listeners = new Set<(event: MessageEvent) => void>();
  readonly #onError = new Set<() => void>();
  #terminated = false;
  onmessage: ((event: MessageEvent) => void) | null = null;

  constructor(url: string | URL) {
    this.#url = String(url);
    workers.started.push(this.#url);
  }

  postMessage(data: unknown): void {
    if (workers.failing) {
      setTimeout(() => !this.#terminated && this.#onError.forEach((listener) => listener()), 0);
      return;
    }
    if (this.#url.includes('bot.worker')) {
      const { id, ...request } = data as ComputerRequest & { readonly id: number };
      computer.requests.push(request);
      const move = computer.answer?.(request);
      if (move) this.#reply([{ id, move }]);
      return;
    }
    // The analysis board's mate search: its real code, without loading the worker's script.
    if (this.#url.includes('mateSearch.worker')) {
      void Promise.all([import('../../src/pages/analysis/mateSearch.ts'), import('@ligungi/engine')]).then(([{ findMate }, { moveToString, parseFen }]) => {
        const request = data as string | { fen: string; depth: number };
        const mate = typeof request === 'string' ? findMate(parseFen(request)) : findMate(parseFen(request.fen), request.depth);
        this.#reply([mate && { moves: mate.moves, line: mate.line.map(moveToString) }]);
      });
      return;
    }
    if (!this.#url.includes('mate.worker')) return;
    void loadMateWorker().then((handler) => {
      const replies: unknown[] = [];
      const original = self.postMessage;
      self.postMessage = ((message: unknown) => void replies.push(message)) as typeof self.postMessage;
      try {
        handler({ data });
      } finally {
        self.postMessage = original;
      }
      this.#reply(replies);
    });
  }

  #reply(replies: readonly unknown[]): void {
    setTimeout(() => {
      // As in a browser, a worker ended meanwhile (the page left) answers no more.
      if (this.#terminated) return;
      for (const reply of replies) {
        const event = new MessageEvent('message', { data: reply });
        this.onmessage?.(event);
        for (const listener of this.#listeners) listener(event);
      }
    }, 0);
  }

  addEventListener(type: string, listener: (event: MessageEvent) => void): void {
    if (type === 'message') this.#listeners.add(listener);
    if (type === 'error') this.#onError.add(listener as () => void);
  }

  removeEventListener(type: string, listener: (event: MessageEvent) => void): void {
    if (type === 'message') this.#listeners.delete(listener);
  }

  terminate(): void {
    this.#terminated = true;
    this.#listeners.clear();
    this.#onError.clear();
  }
}

Object.assign(globalThis, { WebSocket: FakeWebSocket, Worker: FakeWorker });
Element.prototype.scrollIntoView = () => undefined;
// jsdom has no layout and no audio: scrolling and sounds do nothing, quietly.
window.scrollTo = () => undefined;
HTMLMediaElement.prototype.play = () => Promise.resolve();

const { h, render } = await import('preact');
const { act } = await import('preact/test-utils');
const { App } = await import('../../src/app.tsx');
const { navigate } = await import('../../src/core/router.ts');
const { loadEveryPage } = await import('../../src/core/page.tsx');
const { accountEmail, session, wrappedInvite } = await import('../../src/core/session.ts');
const { socket } = await import('../../src/core/socket.ts');
const { prefs } = await import('../../src/prefs/prefs.ts');
const { engineRest } = await import('../../src/game/engineRest.ts');
const { doneTours, tourState } = await import('../../src/tour/tour.ts');
/** The preferences of a first visit, given back to every test. */
const DEFAULT_PREFS = prefs.get();

// The pages are there from the start, so a test sees one as soon as it is opened.
await loadEveryPage();

const root = document.createElement('div');
document.body.append(root);
let mounted = false;

/** A path no page answers: going there between tests unmounts the previous page, so the next one starts fresh. */
const BLANK = '/__test-blank';

/** Lets the site's pending work finish: answered requests, socket messages, effects and the renders they cause. */
export const settle = async (rounds = 5): Promise<void> => {
  for (let i = 0; i < rounds; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

/** Forgets the previous test: routes, calls, socket messages, the account, the page and what the browser kept. */
export const resetSite = async (): Promise<void> => {
  server.clear();
  server.get('/api/me', me(null));
  computer.answer = null;
  computer.requests.length = 0;
  workers.failing = false;
  workers.started.length = 0;
  for (const opened of FakeWebSocket.opened) opened.sent.length = 0;
  session.set({ loaded: true, user: null, moderator: false });
  accountEmail.set(null);
  wrappedInvite.set(null);
  localStorage.clear();
  sessionStorage.clear();
  prefs.set(DEFAULT_PREFS);
  tourState.set(null);
  doneTours.set([]);
  engineRest.set(null);
  if (mounted) {
    navigate(BLANK);
    await settle(1);
  }
};

/** Shows `path` as `account` (signed out when null), with the routes the test set before. */
export const openSite = async (
  path: string,
  {
    account = null,
    moderator = false,
    email,
    wrapped = null,
  }: { account?: UserRef | null; moderator?: boolean; email?: AccountEmail; wrapped?: WrappedInvite | null } = {},
): Promise<HTMLElement> => {
  const mine = me(account, { moderator, wrapped, ...(email ? { email } : {}) });
  if (account) server.get('/api/me', mine);
  session.set({ loaded: true, user: account, moderator });
  accountEmail.set(mine.email);
  wrappedInvite.set(mine.wrapped);
  navigate(path);
  if (!mounted) {
    mounted = true;
    act(() => render(h(App, null), root));
  }
  socket.connect();
  await settle();
  return root;
};

/** Clicks an element and lets the site react. */
export const click = async (element: Element | null | undefined): Promise<void> => {
  if (!(element instanceof HTMLElement)) throw new Error('Nothing to click');
  await act(() => element.click());
  await settle();
};

/** The element for `selector` on the page, failing the test when there is none. */
export const find = <E extends Element = HTMLElement>(selector: string): E => {
  const element = root.querySelector<E>(selector);
  if (!element) throw new Error(`No element matches ${selector}`);
  return element;
};

/** Types `value` into a field, as a player would, and lets the site react. */
export const type = async (field: HTMLInputElement | HTMLTextAreaElement, value: string): Promise<void> => {
  await act(() => {
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await settle();
};

/** Moves the focus out of a field, as Tab or a click elsewhere would. */
export const leave = async (field: HTMLElement): Promise<void> => {
  await act(() => {
    field.dispatchEvent(new FocusEvent('blur'));
    field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
  await settle();
};

/** Submits a form, as Enter in one of its fields would. */
export const submit = async (form: Element): Promise<void> => {
  await act(() => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  await settle();
};

/** Every element for `selector` on the page. */
export const findAll = <E extends Element = HTMLElement>(selector: string): E[] => [...root.querySelectorAll<E>(selector)];

/** The page's visible text, spaces collapsed, for `toContain` checks. */
export const pageText = (): string => (root.textContent ?? '').replace(/\s+/g, ' ');
