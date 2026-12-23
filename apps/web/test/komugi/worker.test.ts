// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ACTION_SIZE, installWorkerHost, makeFakeMlhEvaluator } from '@komugi-ai/engine';
import type { KomugiWorkerLike, ProbeSession, WorkerInitEnv } from '@komugi-ai/engine';
import { registerMateSolver } from '@komugi-ai/engine/mate';
import { moveToString, parseFen } from '@ligungi/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { komugiPlays } from '../../src/komugi/bridge.ts';
import { KomugiPlayer } from '../../src/komugi/client.ts';
import { ASSETS, FakeWorker, serve } from '../support/komugi.ts';

// The worker file runs in the test's own thread: the package's worker entry would install the engine on this thread's
// global scope, so it is left out, and the tests install the engine themselves, with a fake network.
vi.mock('@komugi-ai/engine/worker', () => ({}));
vi.mock('@komugi-ai/engine/mate', async (importOriginal) => {
  const mate = await importOriginal<typeof import('@komugi-ai/engine/mate')>();
  return { ...mate, registerMateSolver: vi.fn(mate.registerMateSolver) };
});

const players: KomugiPlayer[] = [];

afterEach(() => {
  for (const player of players.splice(0)) player.dispose();
});

/** The engine as the worker file sets it up, in this thread, with a fake network in place of onnxruntime-web. */
const createWorker = (): KomugiWorkerLike => {
  const environment = async (): Promise<WorkerInitEnv> => {
    const leaf = makeFakeMlhEvaluator(ACTION_SIZE);
    const session: ProbeSession = { warmup: async () => undefined, run: async () => undefined };
    return {
      sessionFactory: { setNumThreads: () => undefined, createWebgpu: async () => session, createWasm: async () => session },
      createBatchBackend: () => (states) => states.map(leaf),
      isolated: false,
      hardwareConcurrency: 4,
    };
  };
  const page = new FakeWorker();
  const scope: { listener: ((event: { data: unknown }) => void) | null } = { listener: null };
  installWorkerHost(
    {
      addEventListener: (type, listener) => {
        if (type === 'message') scope.listener = listener;
      },
      postMessage: (reply) => queueMicrotask(() => page.emit('message', reply)),
    },
    { makeInitEnv: environment },
  );
  page.postMessage = (message) => queueMicrotask(() => scope.listener?.({ data: message }));
  return page;
};

describe('the Komugi worker file', () => {
  it('registers the mate solver', async () => {
    await import('../../src/komugi/engine.worker.ts');
    expect(registerMateSolver).toHaveBeenCalledOnce();
    expect(vi.mocked(registerMateSolver).mock.results[0]?.value).toBe('registered');
  });

  it('lets Komugi play a mate in three moves made of checks at once, which it cannot see without the solver', async () => {
    await import('../../src/komugi/engine.worker.ts');
    // Constructed: White mates with b6b7, then a drop and a move, each a check; there is no mate in two moves.
    const position = parseFen('1m7/5SY2/9/1N5F1/9/9/9/9/3M5 w Ls advanced p w');
    if (!komugiPlays(position)) throw new Error('not a Komugi position');
    const player = new KomugiPlayer({ assets: ASSETS, createWorker, load: { fetch: serve().fetch, cache: false } });
    players.push(player);
    const result = await player.turn({ position, start: position, moves: [], level: 'casual' });
    if (!result.ok) throw new Error(`${result.failure.code}: ${result.failure.message}`);
    expect(result.moves.map(moveToString)).toEqual(['b6b7']);
    // Played before any search, as the engine plays a mate it has proven.
    expect(result.stats?.playouts).toBe(0);
  });
});
