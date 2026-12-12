// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  ACTION_SIZE,
  LEVELS,
  boardFromFen,
  buildSan,
  canonicalMove,
  describeMove,
  generateRecords,
  installWorkerHost,
  makeFakeMlhEvaluator,
} from '@komugi-ai/engine';
import type { KomugiWorkerLike, ProbeSession, WorkerInitEnv, WorkerInitRequest, WorkerReplyOk, WorkerRequest, WorkerStats } from '@komugi-ai/engine';
import { applyMove, fromRulebook, initialPosition, legalMoves, moveToString, type Move, type Position } from '@ligungi/engine';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KOMUGI_RULES, komugiFen, komugiPlays, komugiReplyToLigungi, komugiSearchInput, type KomugiPosition } from '../../src/komugi/bridge.ts';
import {
  KomugiPlayer,
  findKomugiAssets,
  komugiRequest,
  komugiUnsupported,
  type KomugiAssets,
  type KomugiLoadState,
  type KomugiTurn,
  type KomugiTurnInput,
} from '../../src/komugi/client.ts';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isInit = (message: unknown): message is WorkerInitRequest => isRecord(message) && message.type === 'init';
const isSearch = (message: unknown): message is WorkerRequest => isRecord(message) && typeof message.fen === 'string';

/** A worker as KomugiClient sees it, driven by the test. */
class FakeWorker implements KomugiWorkerLike {
  readonly sent: unknown[] = [];
  terminated = false;
  readonly #listeners: { readonly type: string; readonly listener: (event: { data: unknown }) => void }[] = [];

  postMessage(message: unknown): void {
    this.sent.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  addEventListener(type: string, listener: (event: { data: unknown }) => void): void {
    this.#listeners.push({ type, listener });
  }

  emit(type: 'message' | 'error', data: unknown): void {
    for (const entry of this.#listeners) if (entry.type === type) entry.listener({ data });
  }

  init(): WorkerInitRequest {
    const init = this.sent.find(isInit);
    if (!init) throw new Error('no init was posted');
    return init;
  }

  searches(): WorkerRequest[] {
    return this.sent.filter(isSearch);
  }

  lastSearch(): WorkerRequest {
    const search = this.searches().at(-1);
    if (!search) throw new Error('no search was posted');
    return search;
  }

  ready(): void {
    const probeRecord = { backend: 'wasm', threads: 1, msPerPosition: {}, chosenBatch: 1, probedAt: 0 };
    this.emit('message', { id: this.init().id, backend: 'wasm', threads: 1, batch: 1, probeRecord });
  }
}

const MODEL = new TextEncoder().encode('a stand-in for the onnx model');
const SHA256 = createHash('sha256').update(MODEL).digest('hex');
// Named as a release names its files, after the start of the model's sha256, which the install script checks.
const MODEL_ID = `komugi-test-s1-${SHA256.slice(0, 8)}`;
const MODEL_FILE = `${MODEL_ID}.onnx`;
const MODEL_URL = `http://localhost/komugi/${MODEL_FILE}`;
const CARD_URL = `http://localhost/komugi/${MODEL_ID}.card.json`;
const CARD = {
  id: MODEL_ID,
  campaign: 'test',
  iteration: 1,
  step: 1,
  compatibilityKey: { planeMapVersion: 3, actionEncodingVersion: 2, rulesProfile: 'ligungi', architectureTag: 'b1c8' },
  modesTrained: ['advanced'],
  assets: { pt: { path: 'model.pt', sha256: '0'.repeat(64) }, onnx: { path: MODEL_FILE, sha256: SHA256, bytes: MODEL.length } },
  sourceCheckpoint: { name: 'checkpoint.pt', sha256: '0'.repeat(64) },
  exportOpset: 17,
  exportParity: { n: 1, maxAbsDelta: 0, atol: 0, rtol: 0 },
  evalPointers: [],
  license: 'MIT, Copyright (c) 2026 chessai',
  createdAt: '2026-11-22T00:00:00Z',
};
const ASSETS: KomugiAssets = {
  ortAssets: {
    wasm: { mjs: 'http://localhost/komugi/ort-1.31.1/ort-wasm-simd-threaded.mjs', wasm: 'http://localhost/komugi/ort-1.31.1/ort-wasm-simd-threaded.wasm' },
  },
  cardUrl: CARD_URL,
};

const STATS: WorkerStats = {
  playouts: 4,
  evaluations: 4,
  nodes: 5,
  rootWdl: [0.4, 0.2, 0.4],
  q: 0,
  tactical: null,
  ms: 12,
  model_sha256: SHA256,
  sims: 4,
  draftmin: 10,
  discovery: 'on',
  mlh: '0.05/0.8/0.9/32',
  deadlineHit: false,
};

/** The release as the server serves it; `model` replaces the model's bytes. */
const serve = (model: Uint8Array = MODEL) => {
  const requests: string[] = [];
  const fetch = async (url: string): Promise<Response> => {
    requests.push(url);
    if (url === CARD_URL) return Response.json(CARD);
    if (url === MODEL_URL) return new Response(model.slice());
    return new Response('not found', { status: 404 });
  };
  return { fetch, requests };
};

type SetupOptions = {
  readonly model?: Uint8Array;
  readonly createWorker?: () => KomugiWorkerLike;
  /** Stands between the player and the served files (to hold or stall a download). */
  readonly fetch?: (url: string, served: (url: string) => Promise<Response>) => Promise<Response>;
  readonly modelTimeoutMs?: number;
  readonly onLoad?: (state: KomugiLoadState) => void;
};

/**
 * Watches for the model's release: the model's release() frees the page's copy of its bytes by moving the buffer
 * away (structuredClone with a transfer list), which leaves it empty.
 */
const watchRelease = () => {
  const clone = vi.spyOn(globalThis, 'structuredClone');
  return {
    released: () =>
      clone.mock.calls.some(([value, options]) => value instanceof ArrayBuffer && value.byteLength === 0 && options?.transfer?.includes(value) === true),
    restore: () => clone.mockRestore(),
  };
};

/** Every player a test made, disposed after it: a search or init left unanswered must not outlive its test. */
const players: KomugiPlayer[] = [];
const track = (player: KomugiPlayer): KomugiPlayer => (players.push(player), player);

const setup = (options: SetupOptions = {}) => {
  const workers: FakeWorker[] = [];
  const server = serve(options.model);
  const via = options.fetch;
  const player = track(
    new KomugiPlayer({
      ...(options.modelTimeoutMs === undefined ? {} : { modelTimeoutMs: options.modelTimeoutMs }),
      ...(options.onLoad === undefined ? {} : { onLoad: options.onLoad }),
      assets: ASSETS,
      createWorker:
        options.createWorker ??
        (() => {
          const worker = new FakeWorker();
          workers.push(worker);
          return worker;
        }),
      load: { fetch: via ? (url: string) => via(url, server.fetch) : server.fetch, cache: false },
    }),
  );
  /** The latest worker, once it has been sent its init. */
  const worker = async (count = workers.length || 1): Promise<FakeWorker> => {
    await vi.waitFor(() => expect(workers.length).toBeGreaterThanOrEqual(count));
    const last = workers.at(-1);
    if (!last) throw new Error('no worker was started');
    return last;
  };
  /** The latest worker's latest search, once posted. */
  const searched = async (count = 1): Promise<WorkerRequest> => {
    const last = await worker();
    await vi.waitFor(() => expect(last.searches().length).toBeGreaterThanOrEqual(count));
    return last.lastSearch();
  };
  return { player, workers, worker, searched, server };
};

const START = initialPosition('advanced', 'white');
const marshal = (column: number, row: number): Move => ({ kind: 'drop', role: 'marshal', to: fromRulebook(column, row) });
const soldier = (column: number, row: number): Move => ({ kind: 'drop', role: 'soldier', to: fromRulebook(column, row) });

const game = (moves: readonly Move[], level: KomugiTurnInput['level'] = 'focused'): KomugiTurnInput & { position: KomugiPosition } => {
  const position = moves.reduce<Position>(applyMove, START);
  if (!komugiPlays(position)) throw new Error('not a Komugi position');
  return { position, start: START, moves, level };
};

/** Komugi's reply naming the move with this canonical text in the searched position. */
const replyFor = (search: WorkerRequest, canonical: string): WorkerReplyOk => {
  const board = boardFromFen(search.fen);
  const record = generateRecords(board, KOMUGI_RULES).find((r) => canonicalMove(r.struct) === canonical);
  if (!record) throw new Error(`Komugi has no ${canonical} here`);
  return { id: search.id, san: buildSan(board, record.struct), action: record.id, stats: STATS, stamp: 'present', descriptor: describeMove(board, record.id) };
};

const answer = (w: FakeWorker, search: WorkerRequest, canonical: string): void => w.emit('message', replyFor(search, canonical));

/** What the promise settles to, or 'pending' if it has not within `ms` (real timers only). */
const within = <T>(promise: Promise<T>, ms = 300): Promise<T | 'pending'> =>
  Promise.race([promise, new Promise<'pending'>((resolve) => setTimeout(() => resolve('pending'), ms))]);

afterEach(() => {
  for (const player of players.splice(0)) player.dispose();
  vi.useRealTimers();
});

describe('komugiUnsupported', () => {
  it('needs a worker, a secure context, and WebAssembly with SIMD and shared memory, and says which is missing', () => {
    vi.stubGlobal('Worker', undefined);
    expect(komugiUnsupported()).toBe('unsupported');
    vi.stubGlobal('Worker', class {});
    expect(komugiUnsupported()).toBeNull();
    // Not a secure context: no crypto.subtle to check the model with.
    const realCrypto = globalThis.crypto;
    vi.stubGlobal('crypto', {});
    expect(komugiUnsupported()).toBe('insecure');
    vi.stubGlobal('crypto', realCrypto);
    const validate = vi.spyOn(WebAssembly, 'validate').mockReturnValue(false);
    expect(komugiUnsupported()).toBe('simd');
    validate.mockRestore();
    const memory = vi.spyOn(WebAssembly, 'Memory').mockImplementation(() => {
      throw new TypeError('no shared memory');
    });
    expect(komugiUnsupported()).toBe('unsupported');
    memory.mockRestore();
    vi.unstubAllGlobals();
  });
});

describe('komugi player', () => {
  it('loads the model, starts the worker with it, then searches what komugiSearchInput gives at the level', async () => {
    const { player, worker, searched } = setup();
    const input = game([marshal(5, 9), marshal(5, 1), soldier(5, 7)], 'sharp');
    void player.turn(input);
    const w = await worker();
    const init = w.init();
    expect(init).toMatchObject({ type: 'init', modelUrl: MODEL_URL, modelSha256: SHA256, ortAssets: ASSETS.ortAssets });
    // The worker gets the verified model as bytes, so it has no blob: URL to read.
    expect(init.modelBytes).toBeInstanceOf(ArrayBuffer);
    expect(createHash('sha256').update(new Uint8Array(init.modelBytes!)).digest('hex')).toBe(SHA256);
    w.ready();
    const expected = komugiSearchInput(input.position, input.moves);
    expect(expected.history).toHaveLength(3);
    expect(await searched()).toEqual({
      id: expect.any(String),
      fen: expected.fen,
      history: expected.history,
      rules: 'ligungi',
      planeMapVersion: 3,
      sims: LEVELS.sharp.playouts,
      maxMs: LEVELS.sharp.capMs,
      batch: LEVELS.sharp.batch.wasm1t,
    });
  });

  it('sends a set-up position as the start, with the game from it as history', async () => {
    const { player, worker, searched } = setup();
    const setUp = game([marshal(5, 9), marshal(5, 1)]).position;
    const moves = [soldier(5, 7), soldier(5, 3)];
    const position = moves.reduce<Position>(applyMove, setUp);
    if (!komugiPlays(position)) throw new Error('not a Komugi position');
    void player.turn({ position, start: setUp, moves, level: 'focused' });
    (await worker()).ready();
    const search = await searched();
    expect(search).toMatchObject({ fen: komugiSearchInput(position, moves, setUp).fen, start: komugiFen(setUp), history: ['新兵(7-5-1)', '新兵(3-5-1)'] });
  });

  it('sends the end of the draft as the start, with the play phase as history, when Black ended the draft a piece behind', async () => {
    const { player, worker, searched } = setup();
    // Black's done right after White's third placement leaves White a piece ahead, which Komugi's draft cannot.
    const draft: Move[] = [marshal(5, 9), marshal(5, 1), soldier(5, 7), soldier(5, 3), soldier(4, 7), { kind: 'done' }];
    const moves = [...draft];
    for (let ply = 0; ply < 2; ply++) moves.push(legalMoves(game(moves).position).find((move) => move.kind === 'move')!);
    void player.turn(game(moves));
    (await worker()).ready();
    const search = await searched();
    expect(search).toMatchObject({ start: komugiFen(game(draft).position), history: komugiSearchInput(game(moves).position, moves).history });
    expect(search.history).toHaveLength(2);
  });

  it('maps a reply to ligungi moves', async () => {
    const { player, worker, searched } = setup();
    const input = game([marshal(5, 9), marshal(5, 1)]);
    const turn = player.turn(input);
    const w = await worker();
    w.ready();
    const reply = replyFor(await searched(), 'D:soldier@7-5');
    w.emit('message', reply);
    const result = await turn;
    expect(result).toEqual({ ok: true, moves: [soldier(5, 7)], stats: STATS });
    expect(result.ok && result.moves).toEqual(komugiReplyToLigungi(input.position, reply).moves);
  });

  it('plays the done owed after a 終 placement at its next turn, without searching', async () => {
    const { player, worker, searched } = setup();
    const first = player.turn(game([]));
    const w = await worker();
    w.ready();
    answer(w, await searched(), 'D:marshal@9-5+done');
    expect(await first).toEqual({ ok: true, moves: [marshal(5, 9)], stats: STATS });

    // Black (the player) places; White's done is due now.
    const next = await player.turn(game([marshal(5, 9), marshal(5, 1)]));
    expect(next).toEqual({ ok: true, moves: [{ kind: 'done' }], stats: null });
    expect(w.searches()).toHaveLength(1);

    // Owed until the game records it: asked again (the page dropped the first answer), the same done, still no search.
    expect(await player.turn(game([marshal(5, 9), marshal(5, 1)]))).toEqual({ ok: true, moves: [{ kind: 'done' }], stats: null });
    expect(w.searches()).toHaveLength(1);

    // Once played (and Black done too, so play begins), nothing is owed: Komugi searches.
    void player.turn(game([marshal(5, 9), marshal(5, 1), { kind: 'done' }, { kind: 'done' }]));
    await searched(2);
  });

  it('forgets the owed done when the game no longer goes through that placement', async () => {
    const { player, worker, searched } = setup();
    const first = player.turn(game([]));
    const w = await worker();
    w.ready();
    answer(w, await searched(), 'D:marshal@9-5+done');
    await first;

    // A different White first move (the game was taken back and replayed): Komugi searches.
    const other = game([marshal(4, 9), marshal(5, 1)]);
    expect(legalMoves(other.position).some((move) => move.kind === 'done')).toBe(true);
    void player.turn(other);
    await searched(2);
  });

  it('keeps the owed done through a look at an earlier position, and plays it back at the live one', async () => {
    const { player, worker, searched } = setup();
    const first = player.turn(game([]));
    const w = await worker();
    w.ready();
    answer(w, await searched(), 'D:marshal@9-5+done');
    await first;
    // An earlier White turn (before the placement) is asked for, then given up: the done is still owed.
    void player.turn(game([], 'sharp'));
    await searched(2);
    player.cancel();
    expect(await player.turn(game([marshal(5, 9), marshal(5, 1)]))).toEqual({ ok: true, moves: [{ kind: 'done' }], stats: null });
    expect(w.searches()).toHaveLength(2);
  });

  it('does not play an owed done on moves that do not lead to the position', async () => {
    const { player, worker, searched } = setup();
    const first = player.turn(game([]));
    const w = await worker();
    w.ready();
    answer(w, await searched(), 'D:marshal@9-5+done');
    await first;
    // The moves are the owed line, but the position is another one (White's Marshal on 9-4).
    const other = game([marshal(4, 9), marshal(5, 1)]);
    const mismatched = { ...other, moves: [marshal(5, 9), marshal(5, 1)] };
    expect(await player.turn(mismatched)).toMatchObject({ ok: false, failure: { code: 'bridge-error' } });
  });

  it('keeps the owed done through takebacks back to just after its placement', async () => {
    const { player, worker, searched } = setup();
    const first = player.turn(game([]));
    const w = await worker();
    w.ready();
    answer(w, await searched(), 'D:marshal@9-5+done');
    await first;
    expect(await player.turn(game([marshal(5, 9), marshal(5, 1)]))).toEqual({ ok: true, moves: [{ kind: 'done' }], stats: null });
    // Both done: play begins and Komugi searches its first move.
    void player.turn(game([marshal(5, 9), marshal(5, 1), { kind: 'done' }, { kind: 'done' }]));
    await searched(2);
    // Taken back to just after White's placement, Black places again: the done Komugi chose is played, with no search.
    expect(await player.turn(game([marshal(5, 9), marshal(5, 1)]))).toEqual({ ok: true, moves: [{ kind: 'done' }], stats: null });
    expect(w.searches()).toHaveLength(2);
  });

  it('decides the owed done anew when Komugi answers the turn that made it again', async () => {
    const { player, worker, searched } = setup();
    const first = player.turn(game([]));
    const w = await worker();
    w.ready();
    answer(w, await searched(), 'D:marshal@9-5+done');
    await first;
    // A fresh search of that turn (after a takeback; here at another level, so the answer cache does not answer it)
    // places the same piece without 終.
    const again = player.turn(game([], 'sharp'));
    answer(w, await searched(2), 'D:marshal@9-5');
    expect(await again).toEqual({ ok: true, moves: [marshal(5, 9)], stats: STATS });
    // Black places: Komugi searches its next placement instead of playing the done it no longer chose.
    void player.turn(game([marshal(5, 9), marshal(5, 1)], 'sharp'));
    await searched(3);
  });

  it('delivers nothing for an owed done when its turn is cancelled before it resumes, and plays it when asked again', async () => {
    const { player, worker, searched } = setup();
    const first = player.turn(game([]));
    const w = await worker();
    w.ready();
    answer(w, await searched(), 'D:marshal@9-5+done');
    await first;
    const owed = player.turn(game([marshal(5, 9), marshal(5, 1)]));
    player.cancel();
    expect(await owed).toMatchObject({ ok: false, failure: { code: 'cancelled' } });
    expect(await player.turn(game([marshal(5, 9), marshal(5, 1)]))).toEqual({ ok: true, moves: [{ kind: 'done' }], stats: null });
    expect(w.searches()).toHaveLength(1);
  });

  it('cancels the turn under way when the next one is refused, so its search answers nobody', async () => {
    const { player, worker, searched } = setup();
    const first = player.turn(game([marshal(5, 9), marshal(5, 1)]));
    const w = await worker();
    w.ready();
    const search = await searched();
    // Moves that do not lead to the position: refused before any search.
    const other = game([marshal(4, 9), marshal(5, 1)]);
    expect(await player.turn({ ...other, moves: [marshal(5, 9), marshal(5, 1)] })).toMatchObject({ ok: false, failure: { code: 'bridge-error' } });
    answer(w, search, 'D:soldier@7-5');
    expect(await first).toMatchObject({ ok: false, failure: { code: 'cancelled' } });
  });

  it("ends Komugi's pondering when the game is left after its reply, but not for the done it owes", async () => {
    const { player, worker, searched } = setup();
    const first = player.turn(game([]));
    const w = await worker();
    w.ready();
    answer(w, await searched(), 'D:marshal@9-5+done');
    await first;
    const abandoned = () => w.sent.filter((message) => isRecord(message) && message.type === 'ponderAbandon').length;
    // The done owed at Komugi's next turn: the game goes on, so its pondering does too.
    expect(await player.turn(game([marshal(5, 9), marshal(5, 1)]))).toMatchObject({ ok: true, moves: [{ kind: 'done' }] });
    expect(abandoned()).toBe(0);
    // New game, back to the form: the worker stops pondering, and keeps its model.
    player.endGame();
    expect(abandoned()).toBe(1);
    // A new game started: the same, for a game left without New game.
    player.reset();
    expect(abandoned()).toBe(2);
    expect(w.terminated).toBe(false);
    const next = player.turn(game([]));
    answer(w, await searched(2), 'D:marshal@9-5');
    expect(await next).toMatchObject({ ok: true, moves: [marshal(5, 9)] });
  });

  it('tries a model that failed to load again in a new game', async () => {
    const { player, server } = setup({ model: MODEL.map((byte, index) => (index === 0 ? byte ^ 1 : byte)) });
    expect(await player.turn(game([marshal(5, 9), marshal(5, 1)]))).toMatchObject({ ok: false, failure: { code: 'sha-mismatch' } });
    player.reset();
    await player.turn(game([marshal(5, 9), marshal(5, 1)]));
    expect(server.requests.filter((url) => url === CARD_URL)).toHaveLength(2);
  });

  it('shares the search under way when asked again, and answers a finished one again without searching', async () => {
    const { player, worker, searched } = setup();
    const input = game([marshal(5, 9), marshal(5, 1)]);
    const a = player.turn(input);
    const b = player.turn(input);
    const w = await worker();
    w.ready();
    answer(w, await searched(), 'D:soldier@7-5');
    // Asked again while the reply is on its way, and once it has been answered.
    const results: (KomugiTurn | 'searching')[] = await Promise.all([a, b, player.turn(input)]);
    const searching = new Promise<'searching'>((resolve) => setTimeout(() => resolve('searching'), 100));
    results.push(await Promise.race([player.turn(input), searching]));
    for (const result of results) expect(result).toEqual({ ok: true, moves: [soldier(5, 7)], stats: STATS });
    expect(w.searches()).toHaveLength(1);
  });

  it('ignores a reply with a stale id', async () => {
    const { player, worker, searched } = setup();
    let answered = false;
    const turn = player.turn(game([marshal(5, 9), marshal(5, 1)])).then((result) => {
      answered = true;
      return result;
    });
    const w = await worker();
    w.ready();
    const search = await searched();
    w.emit('message', { ...replyFor(search, 'D:soldier@7-5'), id: `${search.id}x` });
    w.emit('message', { id: 's0', err: 'an old search' });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(answered).toBe(false);
    answer(w, search, 'D:soldier@7-5');
    expect(await turn).toMatchObject({ ok: true, moves: [soldier(5, 7)] });
  });

  it('reports a timeout with no move (no other engine plays it), and starts a new worker for the next search', async () => {
    vi.useFakeTimers();
    const { player, workers, worker, searched } = setup();
    const turn = player.turn(game([marshal(5, 9), marshal(5, 1)], 'casual'));
    let settled = false;
    void turn.then(() => (settled = true));
    (await worker()).ready();
    await searched();
    await vi.advanceTimersByTimeAsync(LEVELS.casual.capMs + 4_000);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await turn).toMatchObject({ ok: false, failure: { code: 'timeout' } });
    expect(workers[0]?.terminated).toBe(true);
    vi.useRealTimers();

    void player.turn(game([marshal(5, 9), marshal(5, 1), soldier(5, 7)]));
    expect((await worker(2)).init().type).toBe('init');
  });

  it('reports an engine error with no move', async () => {
    const { player, worker, searched } = setup();
    const turn = player.turn(game([marshal(5, 9), marshal(5, 1)]));
    const w = await worker();
    w.ready();
    w.emit('message', { id: (await searched()).id, err: 'root position is terminal' });
    expect(await turn).toEqual({ ok: false, failure: { code: 'backend-unavailable', message: 'root position is terminal' } });
  });

  it('reports a reply that does not translate (KomugiBridgeError) with no move', async () => {
    const { player, worker, searched } = setup();
    const turn = player.turn(game([marshal(5, 9), marshal(5, 1)]));
    const w = await worker();
    w.ready();
    w.emit('message', { id: (await searched()).id, san: '新帥(9-9-9)', action: 0, stats: STATS });
    expect(await turn).toMatchObject({ ok: false, failure: { code: 'bridge-error' } });
  });

  it('does not keep a reply the bridge rejects: asked again, Komugi searches again', async () => {
    const { player, worker, searched } = setup();
    const input = game([marshal(5, 9), marshal(5, 1)]);
    const turn = player.turn(input);
    const w = await worker();
    w.ready();
    w.emit('message', { id: (await searched()).id, san: '新帥(9-9-9)', action: 0, stats: STATS });
    expect(await turn).toMatchObject({ ok: false, failure: { code: 'bridge-error' } });
    const again = player.turn(input);
    answer(w, await searched(2), 'D:soldier@7-5');
    expect(await again).toMatchObject({ ok: true, moves: [soldier(5, 7)] });
  });

  it('searches anew after Try again, even for a turn it has answered, on the same healthy worker', async () => {
    const { player, worker, workers, searched } = setup();
    const input = game([marshal(5, 9), marshal(5, 1)]);
    const first = player.turn(input);
    const w = await worker();
    w.ready();
    answer(w, await searched(), 'D:soldier@7-5');
    await first;
    player.retry();
    const again = player.turn(input);
    answer(w, await searched(2), 'D:soldier@7-5');
    expect(await again).toMatchObject({ ok: true, moves: [soldier(5, 7)] });
    expect(workers).toHaveLength(1);
    expect(w.terminated).toBe(false);
  });

  it('cancels the turn under way when the next one asks for a position Komugi does not play', async () => {
    const { player, worker, searched } = setup();
    const first = player.turn(game([marshal(5, 9), marshal(5, 1)]));
    const w = await worker();
    w.ready();
    const search = await searched();
    const beginner = initialPosition('beginner');
    expect(await player.turn({ position: beginner, start: beginner, moves: [], level: 'focused' })).toMatchObject({
      ok: false,
      failure: { code: 'bridge-error' },
    });
    answer(w, search, 'D:soldier@7-5');
    expect(await first).toMatchObject({ ok: false, failure: { code: 'cancelled' } });
  });

  it('keeps the start stage of a model it cannot check (no crypto.subtle), so Try again looks for the files again', async () => {
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto), randomUUID: crypto.randomUUID.bind(crypto) });
    try {
      const { player } = setup();
      expect(await player.turn(game([marshal(5, 9), marshal(5, 1)]))).toMatchObject({ ok: false, failure: { code: 'init-failed', stage: 'init' } });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('says how far it got: the model download, then the engine start, then ready', async () => {
    const states: KomugiLoadState[] = [];
    const { player, worker } = setup({ onLoad: (state) => states.push(state) });
    player.prepare();
    const w = await worker();
    expect(states[0]).toEqual({ stage: 'model', loaded: 0, total: null });
    expect(states.at(-1)).toEqual({ stage: 'engine' });
    w.ready();
    await vi.waitFor(() => expect(states.at(-1)).toEqual({ stage: 'ready' }));
    expect(states.filter((state) => state.stage === 'ready')).toHaveLength(1);
  });

  it('stops pondering while the page is hidden, also for an engine started after it was hidden', async () => {
    const { player, worker } = setup();
    player.setHidden(true);
    void player.turn(game([marshal(5, 9), marshal(5, 1)]));
    const w = await worker();
    w.ready();
    await vi.waitFor(() => expect(w.sent).toContainEqual(expect.objectContaining({ type: 'ponderSettings', hidden: true })));
    player.setHidden(false);
    await vi.waitFor(() => expect(w.sent).toContainEqual(expect.objectContaining({ type: 'ponderSettings', hidden: false })));
  });

  it('answers a stopped search with no move, even when its move had already arrived', async () => {
    const { player, worker, searched } = setup();
    const turn = player.turn(game([marshal(5, 9), marshal(5, 1)]));
    const w = await worker();
    w.ready();
    answer(w, await searched(), 'D:soldier@7-5');
    player.cancel();
    expect(await turn).toMatchObject({ ok: false, failure: { code: 'cancelled' } });
  });

  it('stops the search under way when a turn it has answered comes back (a takeback)', async () => {
    const { player, worker, searched } = setup();
    const before = game([marshal(5, 9), marshal(5, 1)]);
    const first = player.turn(before);
    const w = await worker();
    w.ready();
    answer(w, await searched(), 'D:soldier@7-5');
    await first;
    const later = player.turn(game([marshal(5, 9), marshal(5, 1), soldier(5, 7), soldier(5, 3)]));
    await searched(2);
    expect(await player.turn(before)).toMatchObject({ ok: true, moves: [soldier(5, 7)] });
    // The search for the position the game left stops with it, rather than going on until the page goes away.
    expect(w.terminated).toBe(true);
    expect(await within(later)).toMatchObject({ ok: false, failure: { code: 'cancelled' } });
  });

  it("stops the previous game's search on reset, so the new game never joins it", async () => {
    const { player, worker, searched } = setup();
    const old = player.turn(game([]));
    (await worker()).ready();
    await searched();
    player.reset();
    expect(await within(old)).toMatchObject({ ok: false, failure: { code: 'cancelled' } });
    const fresh = player.turn(game([]));
    const w = await worker(2);
    w.ready();
    answer(w, await searched(), 'D:marshal@9-5');
    expect(await fresh).toEqual({ ok: true, moves: [marshal(5, 9)], stats: STATS });
  });

  it('reports a turn stopped while the model loads as cancelled, with no engine started and no load failure', async () => {
    for (const model of [MODEL, MODEL.map((byte, index) => (index === 0 ? byte ^ 1 : byte))]) {
      const digest = vi.spyOn(globalThis.crypto.subtle, 'digest');
      try {
        let release = () => {};
        const gate = new Promise<void>((resolve) => (release = resolve));
        const { player, workers } = setup({ model, fetch: async (url, served) => (await gate, served(url)) });
        const turn = player.turn(game([marshal(5, 9), marshal(5, 1)]));
        player.cancel();
        // The turn settles at once, without waiting for the load.
        expect(await within(turn, 1_000)).toMatchObject({ ok: false, failure: { code: 'cancelled' } });
        release();
        // The load goes on to its end, the model's sha256 checked, and still starts no engine for the turn it was for.
        await vi.waitFor(() => expect(digest).toHaveBeenCalled());
        await digest.mock.results[0]?.value;
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(workers).toHaveLength(0);
      } finally {
        digest.mockRestore();
      }
    }
  });

  it('fails a model download that stalls, like any model failure, and loads the model on Try again', async () => {
    vi.useFakeTimers();
    let stall = true;
    const { player, worker } = setup({
      modelTimeoutMs: 5_000,
      fetch: (url, served) => (stall && url === MODEL_URL ? new Promise<Response>(() => {}) : served(url)),
    });
    const turn = player.turn(game([marshal(5, 9), marshal(5, 1)]));
    let settled = false;
    void turn.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(settled).toBe(true);
    expect(await turn).toEqual({ ok: false, failure: { code: 'model-fetch', message: 'The model did not load within 5 s' } });
    vi.useRealTimers();
    stall = false;
    player.retry();
    void player.turn(game([marshal(5, 9), marshal(5, 1)]));
    expect((await worker()).init().type).toBe('init');
  });

  it('releases a model that arrives after the deadline, and starts no engine with it', async () => {
    vi.useFakeTimers();
    const watch = watchRelease();
    let deliver = () => {};
    const { player, workers } = setup({
      modelTimeoutMs: 5_000,
      fetch: (url, served) => (url === MODEL_URL ? new Promise<Response>((resolve) => (deliver = () => resolve(served(url)))) : served(url)),
    });
    try {
      const turn = player.turn(game([marshal(5, 9), marshal(5, 1)]));
      await vi.advanceTimersByTimeAsync(5_000);
      expect(await turn).toMatchObject({ ok: false, failure: { code: 'model-fetch' } });
      // Checking the model's sha256 runs outside the fake timers.
      vi.useRealTimers();
      deliver();
      await vi.waitFor(() => expect(watch.released()).toBe(true));
      expect(workers).toHaveLength(0);
    } finally {
      watch.restore();
    }
  });

  it('aborts the model download at the deadline, and when the page goes away', async () => {
    const signals: AbortSignal[] = [];
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (init?.signal) signals.push(init.signal);
      return url === CARD_URL ? Promise.resolve(Response.json(CARD)) : new Promise<Response>(() => {});
    });
    try {
      vi.useFakeTimers();
      const timed = track(new KomugiPlayer({ assets: ASSETS, createWorker: () => new FakeWorker(), modelTimeoutMs: 5_000, load: { cache: false } }));
      void timed.turn(game([marshal(5, 9), marshal(5, 1)]));
      await vi.advanceTimersByTimeAsync(5_000);
      expect(signals.length).toBeGreaterThan(1);
      expect(signals.every((signal) => signal.aborted)).toBe(true);
      vi.useRealTimers();
      signals.length = 0;
      const gone = track(new KomugiPlayer({ assets: ASSETS, createWorker: () => new FakeWorker(), load: { cache: false } }));
      gone.prepare();
      // The card, then the model, which never arrives.
      await vi.waitFor(() => expect(signals.length).toBeGreaterThan(1));
      gone.dispose();
      expect(signals.every((signal) => signal.aborted)).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("can still abort Try again's download after the timed-out load ends late", async () => {
    const downloads: { readonly signal: AbortSignal | undefined; readonly deliver: () => void }[] = [];
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      url === CARD_URL
        ? Promise.resolve(Response.json(CARD))
        : new Promise<Response>((resolve) => downloads.push({ signal: init?.signal ?? undefined, deliver: () => resolve(new Response(MODEL.slice())) })),
    );
    const watch = watchRelease();
    try {
      vi.useFakeTimers();
      const player = track(new KomugiPlayer({ assets: ASSETS, createWorker: () => new FakeWorker(), modelTimeoutMs: 5_000, load: { cache: false } }));
      const first = player.turn(game([marshal(5, 9), marshal(5, 1)]));
      await vi.advanceTimersByTimeAsync(5_000);
      expect(await first).toMatchObject({ ok: false, failure: { code: 'model-fetch' } });
      vi.useRealTimers();
      player.retry();
      player.prepare();
      await vi.waitFor(() => expect(downloads).toHaveLength(2));
      // The first download ends after all: its model is released, and it must leave the second load's stop in place.
      downloads[0]?.deliver();
      await vi.waitFor(() => expect(watch.released()).toBe(true));
      player.dispose();
      expect(downloads[1]?.signal?.aborted).toBe(true);
    } finally {
      watch.restore();
      vi.unstubAllGlobals();
    }
  });

  it('delivers nothing for a turn replaced before its cached answer came back', async () => {
    const { player, worker, searched } = setup();
    const opening = game([]);
    const first = player.turn(opening);
    const w = await worker();
    w.ready();
    // A placement that owes done at White's next turn, so a stale delivery would also leave a wrong owed done.
    answer(w, await searched(), 'D:marshal@9-5+done');
    expect(await first).toMatchObject({ ok: true, moves: [marshal(5, 9)] });
    const again = player.turn(opening);
    const other = player.turn(game([marshal(4, 9), marshal(5, 1)]));
    expect(await again).toMatchObject({ ok: false, failure: { code: 'cancelled' } });
    answer(w, await searched(2), 'D:soldier@7-4');
    expect(await other).toMatchObject({ ok: true, moves: [soldier(4, 7)] });
    // Nothing is owed on the line of the stale answer: Komugi searches it.
    void player.turn(game([marshal(5, 9), marshal(5, 1)]));
    await searched(3);
  });

  it('starts nothing once disposed', async () => {
    const { player, workers, server } = setup();
    player.dispose();
    player.prepare();
    expect(await player.turn(game([marshal(5, 9), marshal(5, 1)]))).toMatchObject({ ok: false, failure: { code: 'cancelled' } });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(server.requests).toEqual([]);
    expect(workers).toHaveLength(0);
  });

  it('delivers nothing for a turn answered from the cache when it is cancelled before it resumes', async () => {
    const { player, worker, searched } = setup();
    const input = game([marshal(5, 9), marshal(5, 1)]);
    const first = player.turn(input);
    const w = await worker();
    w.ready();
    answer(w, await searched(), 'D:soldier@7-5');
    await first;
    const again = player.turn(input);
    player.cancel();
    expect(await again).toMatchObject({ ok: false, failure: { code: 'cancelled' } });
    const gone = player.turn(input);
    player.dispose();
    expect(await gone).toMatchObject({ ok: false, failure: { code: 'cancelled' } });
  });

  it('settles a stopped or replaced turn at once, even while the model is still loading', async () => {
    const { player, workers } = setup({ fetch: (url, served) => (url === MODEL_URL ? new Promise<Response>(() => {}) : served(url)) });
    const stopped = player.turn(game([marshal(5, 9), marshal(5, 1)]));
    await new Promise((resolve) => setTimeout(resolve, 50));
    player.cancel();
    expect(await within(stopped)).toMatchObject({ ok: false, failure: { code: 'cancelled' } });
    const replaced = player.turn(game([marshal(5, 9), marshal(5, 1)]));
    void player.turn(game([marshal(5, 9), marshal(5, 1), soldier(5, 7), soldier(5, 3)]));
    expect(await within(replaced)).toMatchObject({ ok: false, failure: { code: 'cancelled' } });
    expect(workers).toHaveLength(0);
  });

  it('ends a turn waiting on the model as cancelled when the page goes away, even if the download ignores the abort', async () => {
    const { player, workers } = setup({ fetch: (url, served) => (url === MODEL_URL ? new Promise<Response>(() => {}) : served(url)) });
    const turn = player.turn(game([marshal(5, 9), marshal(5, 1)]));
    await new Promise((resolve) => setTimeout(resolve, 50));
    player.dispose();
    expect(await within(turn)).toMatchObject({ ok: false, failure: { code: 'cancelled' } });
    expect(workers).toHaveLength(0);
  });

  it('starts no engine with a model that finishes loading after the page went away, and releases it', async () => {
    const watch = watchRelease();
    try {
      let deliver = () => {};
      const { player, workers } = setup({
        fetch: (url, served) => (url === MODEL_URL ? new Promise<Response>((resolve) => (deliver = () => resolve(served(url)))) : served(url)),
      });
      player.prepare();
      await new Promise((resolve) => setTimeout(resolve, 50));
      player.dispose();
      // The download ends anyway (a fetch that ignores the abort): its model is released, and no worker starts.
      deliver();
      await vi.waitFor(() => expect(watch.released()).toBe(true));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(workers).toHaveLength(0);
    } finally {
      watch.restore();
    }
  });

  it('keeps a failure to start: later turns fail at once, with no new worker', async () => {
    const { player, workers, worker } = setup();
    const first = player.turn(game([marshal(5, 9), marshal(5, 1)]));
    const w = await worker();
    w.emit('message', { id: w.init().id, err: 'sha256 differs', code: 'sha-mismatch' });
    expect(await first).toEqual({ ok: false, failure: { code: 'sha-mismatch', message: 'sha256 differs', stage: 'init' } });
    expect(w.terminated).toBe(true);
    expect(await player.turn(game([marshal(5, 9), marshal(5, 1), soldier(5, 7)]))).toEqual({
      ok: false,
      failure: { code: 'sha-mismatch', message: 'sha256 differs', stage: 'init' },
    });
    expect(workers).toHaveLength(1);
  });

  it('marks a timeout while the engine starts as such, unlike a search that runs out of time', async () => {
    vi.useFakeTimers();
    const { player, worker, searched } = setup();
    const starting = player.turn(game([marshal(5, 9), marshal(5, 1)]));
    await worker();
    // The engine never reports ready: its runtime did not finish loading.
    await vi.advanceTimersByTimeAsync(90_000);
    expect(await starting).toMatchObject({ ok: false, failure: { code: 'timeout', stage: 'init' } });
    player.retry();
    const searching = player.turn(game([marshal(5, 9), marshal(5, 1)], 'casual'));
    (await worker(2)).ready();
    await searched();
    await vi.advanceTimersByTimeAsync(LEVELS.casual.capMs + 6_000);
    const result = await searching;
    expect(result).toMatchObject({ ok: false, failure: { code: 'timeout' } });
    expect(!result.ok && result.failure.stage).toBeUndefined();
  });

  it('retry forgets a failure to start: the next turn starts a fresh worker', async () => {
    const { player, worker } = setup();
    const first = player.turn(game([marshal(5, 9), marshal(5, 1)]));
    const w = await worker();
    w.emit('message', { id: w.init().id, err: 'sha256 differs', code: 'sha-mismatch' });
    expect(await first).toMatchObject({ ok: false, failure: { code: 'sha-mismatch' } });
    player.retry();
    void player.turn(game([marshal(5, 9), marshal(5, 1)]));
    expect((await worker(2)).init().type).toBe('init');
  });

  it('starts the engine again in a new game after it failed to start, but keeps a healthy one', async () => {
    const { player, workers, worker } = setup();
    const first = player.turn(game([marshal(5, 9), marshal(5, 1)]));
    const w = await worker();
    w.emit('message', { id: w.init().id, err: 'sha256 differs', code: 'sha-mismatch' });
    expect(await first).toMatchObject({ ok: false, failure: { code: 'sha-mismatch', stage: 'init' } });
    player.reset();
    void player.turn(game([marshal(5, 9), marshal(5, 1)]));
    const again = await worker(2);
    expect(again.init().type).toBe('init');
    again.ready();
    // That engine is healthy: the next new game keeps it.
    player.reset();
    void player.turn(game([marshal(5, 9), marshal(5, 1)]));
    await vi.waitFor(() => expect(again.searches()).toHaveLength(1));
    expect(workers).toHaveLength(2);
  });

  it('starts the engine again in a new game after it failed to start ahead of the first move', async () => {
    const { player, workers, worker } = setup();
    player.prepare();
    const w = await worker();
    w.emit('message', { id: w.init().id, err: 'sha256 differs', code: 'sha-mismatch' });
    expect(w.terminated).toBe(true);
    player.reset();
    void player.turn(game([marshal(5, 9), marshal(5, 1)]));
    expect((await worker(2)).init().type).toBe('init');
    expect(workers).toHaveLength(2);
  });

  it('starts the engine again in a new game after it lost three searches in a row', async () => {
    const { player, workers, worker } = setup();
    const moves = [marshal(5, 9), marshal(5, 1)];
    for (let crash = 1; crash <= 3; crash++) {
      const turn = player.turn(game(moves));
      const w = await worker(crash);
      w.ready();
      await vi.waitFor(() => expect(w.searches()).toHaveLength(1));
      w.emit('error', 'out of memory');
      expect(await turn).toMatchObject({ ok: false, failure: { code: 'worker-crash' } });
    }
    // The engine now stays failed: the next turn fails at once, with no new worker, until it is tried again, which a
    // new game does.
    expect(await player.turn(game(moves))).toMatchObject({ ok: false, failure: { code: 'worker-crash' } });
    expect(workers).toHaveLength(3);
    player.reset();
    void player.turn(game(moves));
    expect((await worker(4)).init().type).toBe('init');
  });

  it('reports a model that does not load, with no worker and no move, until the player retries', async () => {
    const altered = MODEL.slice();
    altered[0] = (altered[0] ?? 0) ^ 1;
    const { player, workers, server } = setup({ model: altered });
    expect(await player.turn(game([marshal(5, 9), marshal(5, 1)]))).toMatchObject({ ok: false, failure: { code: 'sha-mismatch' } });
    expect(await player.turn(game([marshal(5, 9), marshal(5, 1)]))).toMatchObject({ ok: false, failure: { code: 'sha-mismatch' } });
    expect(server.requests.filter((url) => url === CARD_URL)).toHaveLength(1);
    expect(workers).toHaveLength(0);
    player.retry();
    await player.turn(game([marshal(5, 9), marshal(5, 1)]));
    expect(server.requests.filter((url) => url === CARD_URL)).toHaveLength(2);
  });

  it('treats a worker crash before it is ready as a failure to start, and after it as a lost search', async () => {
    const early = setup();
    const before = early.player.turn(game([]));
    (await early.worker()).emit('error', 'script error');
    expect(await before).toMatchObject({ ok: false, failure: { code: 'worker-crash' } });

    const late = setup();
    const during = late.player.turn(game([marshal(5, 9), marshal(5, 1)]));
    const w = await late.worker();
    w.ready();
    await late.searched();
    w.emit('error', 'out of memory');
    expect(await during).toMatchObject({ ok: false, failure: { code: 'worker-crash' } });
    void late.player.turn(game([marshal(5, 9), marshal(5, 1), soldier(5, 7)]));
    await late.worker(2);
  });

  it('abandons the worker when a different search replaces the one under way', async () => {
    const { player, workers, worker, searched } = setup();
    const old = player.turn(game([marshal(5, 9), marshal(5, 1)]));
    (await worker()).ready();
    await searched();
    void player.turn(game([marshal(5, 9), marshal(5, 2)]));
    expect(await old).toMatchObject({ ok: false, failure: { code: 'cancelled' } });
    expect(workers[0]?.terminated).toBe(true);
    await worker(2);
  });

  it('refuses positions Komugi does not play, without loading anything', async () => {
    const { player, workers, server } = setup();
    const beginner = initialPosition('beginner');
    expect(await player.turn({ position: beginner, start: beginner, moves: [], level: 'focused' })).toMatchObject({
      ok: false,
      failure: { code: 'bridge-error' },
    });
    expect(workers).toHaveLength(0);
    expect(server.requests).toEqual([]);
  });

  it('keeps every reply move legal in its position', async () => {
    const { player, worker, searched } = setup();
    const input = game([marshal(5, 9), marshal(5, 1)]);
    const turn = player.turn(input);
    const w = await worker();
    w.ready();
    answer(w, await searched(), 'D:soldier@7-5');
    const result = await turn;
    if (!result.ok) throw new Error(result.failure.message);
    expect(legalMoves(input.position).map(moveToString)).toContain(moveToString(result.moves[0]!));
  });

  it("plays a legal move through the package's worker host (a fake network in place of onnxruntime-web)", async () => {
    const fakeEnvironment = async (): Promise<WorkerInitEnv> => {
      const leaf = makeFakeMlhEvaluator(ACTION_SIZE);
      const session: ProbeSession = { warmup: async () => undefined, run: async () => undefined };
      return {
        sessionFactory: { setNumThreads: () => undefined, createWebgpu: async () => session, createWasm: async () => session },
        createBatchBackend: () => (states) => states.map(leaf),
        isolated: false,
        hardwareConcurrency: 4,
      };
    };
    // The page and the worker scope, wired to each other in this thread.
    const createWorker = (): KomugiWorkerLike => {
      const page = new FakeWorker();
      const scope: { listener: ((event: { data: unknown }) => void) | null } = { listener: null };
      installWorkerHost(
        {
          // The host also listens for `messageerror`, which this wiring never raises.
          addEventListener: (type, listener) => {
            if (type === 'message') scope.listener = listener;
          },
          postMessage: (reply) => queueMicrotask(() => page.emit('message', reply)),
        },
        { makeInitEnv: fakeEnvironment },
      );
      page.postMessage = (message) => queueMicrotask(() => scope.listener?.({ data: message }));
      return page;
    };
    const { player } = setup({ createWorker });
    const input = game([marshal(5, 9), marshal(5, 1), soldier(5, 7)], 'casual');
    const result = await player.turn(input);
    if (!result.ok) throw new Error(`${result.failure.code}: ${result.failure.message}`);
    expect(result.stats?.rules).toBe('ligungi');
    expect(result.stats?.sims).toBe(LEVELS.casual.playouts);
    expect(legalMoves(input.position).map(moveToString)).toContain(moveToString(result.moves[0]!));
  });
});

describe('komugi assets', () => {
  const ORT = {
    schemaVersion: 1,
    ortVersion: '1.31.1',
    wasm: { mjs: { path: 'ort-1.31.1/ort-wasm-simd-threaded.mjs' }, wasm: { path: 'ort-1.31.1/ort-wasm-simd-threaded.wasm' } },
  };
  const INDEX = { schemaVersion: 1, recommended: { advanced: CARD.id }, models: { [CARD.id]: { card: `${CARD.id}.card.json`, onnxSha256: SHA256 } } };
  const site = (files: Record<string, unknown>) => async (url: string) =>
    url in files ? Response.json(files[url]) : new Response('<!doctype html>', { status: 404 });
  /** Everything the assets step installs, the recommended card and its model included. */
  const INSTALLED: Record<string, unknown> = {
    'http://localhost/komugi/ort-assets.json': ORT,
    'http://localhost/komugi/models.json': INDEX,
    [CARD_URL]: CARD,
    [MODEL_URL]: 'the model',
    'http://localhost/komugi/ort-1.31.1/ort-wasm-simd-threaded.mjs': 'the runtime module',
    'http://localhost/komugi/ort-1.31.1/ort-wasm-simd-threaded.wasm': 'the runtime',
  };

  it('reads what the assets step installed, as absolute URLs', async () => {
    const found = await findKomugiAssets('http://localhost/computer', site(INSTALLED));
    expect(found).toEqual(ASSETS);
    const webgpu = { mjs: { path: 'ort-1.31.1/ort-wasm-simd-threaded.asyncify.mjs' }, wasm: { path: 'ort-1.31.1/ort-wasm-simd-threaded.asyncify.wasm' } };
    const webgpuFiles = {
      'http://localhost/komugi/ort-1.31.1/ort-wasm-simd-threaded.asyncify.mjs': 'module',
      'http://localhost/komugi/ort-1.31.1/ort-wasm-simd-threaded.asyncify.wasm': 'runtime',
    };
    const both = await findKomugiAssets(
      'http://localhost/',
      site({ ...INSTALLED, ...webgpuFiles, 'http://localhost/komugi/ort-assets.json': { ...ORT, webgpu } }),
    );
    // Every runtime file listed must be there, the WebGPU build's too.
    expect(await findKomugiAssets('http://localhost/', site({ ...INSTALLED, 'http://localhost/komugi/ort-assets.json': { ...ORT, webgpu } }))).toBe('missing');
    expect(typeof both === 'object' && both.ortAssets.webgpu).toEqual({
      mjs: 'http://localhost/komugi/ort-1.31.1/ort-wasm-simd-threaded.asyncify.mjs',
      wasm: 'http://localhost/komugi/ort-1.31.1/ort-wasm-simd-threaded.asyncify.wasm',
    });
  });

  it('finds them missing when the files are absent, malformed, or recommend no model for Advanced', async () => {
    const files = INSTALLED;
    expect(await findKomugiAssets('http://localhost/', site({}))).toBe('missing');
    expect(await findKomugiAssets('http://localhost/', site({ 'http://localhost/komugi/ort-assets.json': ORT }))).toBe('missing');
    expect(await findKomugiAssets('http://localhost/', site({ ...files, 'http://localhost/komugi/models.json': { ...INDEX, recommended: {} } }))).toBe(
      'missing',
    );
    expect(await findKomugiAssets('http://localhost/', site({ ...files, 'http://localhost/komugi/ort-assets.json': { wasm: {} } }))).toBe('missing');
    // The Vite dev server answers its HTML page for a missing file, the model file too (only asked for with HEAD).
    const page = () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } });
    expect(await findKomugiAssets('http://localhost/', async () => page())).toBe('missing');
    const noModel = Object.fromEntries(Object.entries(INSTALLED).filter(([url]) => !url.endsWith('.onnx')));
    expect(await findKomugiAssets('http://localhost/', async (url) => (url in noModel ? Response.json(noModel[url]) : page()))).toBe('missing');
  });

  it('finds them unreachable when the lookup itself fails, which says nothing about what is installed', async () => {
    const files = INSTALLED;
    const served = site(files);
    expect(await findKomugiAssets('http://localhost/', async () => Promise.reject(new TypeError('Failed to fetch')))).toBe('unreachable');
    for (const status of [500, 502, 503, 408, 429]) {
      expect(await findKomugiAssets('http://localhost/', async () => new Response('busy', { status })), String(status)).toBe('unreachable');
    }
    // One file unanswered leaves the lookup unknown, even when the other is plainly missing.
    const half = async (url: string) =>
      url.endsWith('/models.json') ? Promise.reject(new TypeError('Failed to fetch')) : new Response('not found', { status: 404 });
    expect(await findKomugiAssets('http://localhost/', half)).toBe('unreachable');
    // A body cut off midway is a failed connection, not a malformed file.
    const cut = async (url: string) =>
      url.endsWith('/models.json')
        ? new Response(new ReadableStream({ start: (controller) => controller.error(new TypeError('network error')) }))
        : served(url);
    expect(await findKomugiAssets('http://localhost/', cut)).toBe('unreachable');
  });

  it('gives up on a lookup that has not finished in time, and cancels its requests', async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    const hang = (_url: string, signal: AbortSignal) => (signals.push(signal), new Promise<Response>(() => {}));
    const found = findKomugiAssets('http://localhost/', hang, 2_000);
    let settled = false;
    void found.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(1_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await found).toBe('unreachable');
    expect(signals).toHaveLength(2);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
  });

  it('finds them missing when a path in the JSON files leaves the site', async () => {
    const files = INSTALLED;
    const withOrt = (wasm: object) => site({ ...files, 'http://localhost/komugi/ort-assets.json': { ...ORT, wasm: { ...ORT.wasm, ...wasm } } });
    const withCard = (card: string) =>
      site({ ...files, 'http://localhost/komugi/models.json': { ...INDEX, models: { [CARD.id]: { ...INDEX.models[CARD.id], card } } } });
    expect(await findKomugiAssets('http://localhost/', withOrt({ mjs: { path: 'https://cdn.example/ort-wasm-simd-threaded.mjs' } }))).toBe('missing');
    expect(await findKomugiAssets('http://localhost/', withOrt({ wasm: { path: '//cdn.example/ort-wasm-simd-threaded.wasm' } }))).toBe('missing');
    expect(await findKomugiAssets('http://localhost/', withCard('https://cdn.example/card.json'))).toBe('missing');
    // Another port is another origin; a root-relative path stays on the site.
    expect(await findKomugiAssets('http://localhost/', withCard('http://localhost:8080/card.json'))).toBe('missing');
    const moved = { ...files, 'http://localhost/models/card.json': CARD, [`http://localhost/models/${MODEL_FILE}`]: 'the model' };
    const movedIndex = { ...INDEX, models: { [CARD.id]: { ...INDEX.models[CARD.id], card: '/models/card.json' } } };
    expect(await findKomugiAssets('http://localhost/', site({ ...moved, 'http://localhost/komugi/models.json': movedIndex }))).toMatchObject({
      cardUrl: 'http://localhost/models/card.json',
    });
    // The model path in the card is held to the same rule.
    const offSite = { ...CARD, assets: { ...CARD.assets, onnx: { ...CARD.assets.onnx, path: 'https://cdn.example/model.onnx' } } };
    expect(await findKomugiAssets('http://localhost/', site({ ...files, [CARD_URL]: offSite }))).toBe('missing');
  });

  it('finds them missing when a runtime file is not there, or the card is one the loader refuses', async () => {
    const requests: string[] = [];
    const served = site(INSTALLED);
    const recorded = async (url: string, _signal: AbortSignal, method: 'GET' | 'HEAD') => (requests.push(`${method} ${url}`), served(url));
    expect(await findKomugiAssets('http://localhost/', recorded)).toEqual(ASSETS);
    // Asked for, not downloaded.
    expect(requests.filter((request) => request.includes('/ort-1.31.1/')).sort()).toEqual([
      'HEAD http://localhost/komugi/ort-1.31.1/ort-wasm-simd-threaded.mjs',
      'HEAD http://localhost/komugi/ort-1.31.1/ort-wasm-simd-threaded.wasm',
    ]);
    for (const runtime of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
      const without = Object.fromEntries(Object.entries(INSTALLED).filter(([url]) => !url.endsWith(`/${runtime}`)));
      expect(await findKomugiAssets('http://localhost/', site(without)), runtime).toBe('missing');
    }
    // A card with no sha256 for its model, or made for another action encoding: the loader would refuse it.
    const unverifiable = { ...CARD, assets: { ...CARD.assets, onnx: { path: CARD.assets.onnx.path } } };
    expect(await findKomugiAssets('http://localhost/', site({ ...INSTALLED, [CARD_URL]: unverifiable }))).toBe('missing');
    const otherEncoding = { ...CARD, compatibilityKey: { ...CARD.compatibilityKey, actionEncodingVersion: CARD.compatibilityKey.actionEncodingVersion + 1 } };
    expect(await findKomugiAssets('http://localhost/', site({ ...INSTALLED, [CARD_URL]: otherEncoding }))).toBe('missing');
    // A runtime file that gets no answer leaves the lookup unknown.
    const busy = async (url: string) => (url.endsWith('.wasm') ? new Response('busy', { status: 503 }) : served(url));
    expect(await findKomugiAssets('http://localhost/', busy)).toBe('unreachable');
  });

  it('finds them missing when a path is empty, which would otherwise name the file that holds it', async () => {
    const blankCard = { ...INDEX, models: { [CARD.id]: { ...INDEX.models[CARD.id], card: '' } } };
    for (const card of ['', '  ']) {
      const index = { ...blankCard, models: { [CARD.id]: { ...blankCard.models[CARD.id], card } } };
      expect(await findKomugiAssets('http://localhost/', site({ ...INSTALLED, 'http://localhost/komugi/models.json': index })), JSON.stringify(card)).toBe(
        'missing',
      );
    }
    const blankModel = { ...CARD, assets: { ...CARD.assets, onnx: { ...CARD.assets.onnx, path: '' } } };
    expect(await findKomugiAssets('http://localhost/', site({ ...INSTALLED, [CARD_URL]: blankModel }))).toBe('missing');
    const blankRuntime = { ...ORT, wasm: { ...ORT.wasm, mjs: { path: '' } } };
    expect(await findKomugiAssets('http://localhost/', site({ ...INSTALLED, 'http://localhost/komugi/ort-assets.json': blankRuntime }))).toBe('missing');
  });

  it('finds them missing when the recommended card or its model is not there, asking for the model without downloading it', async () => {
    const requests: string[] = [];
    const served = site(INSTALLED);
    const recorded = async (url: string, _signal: AbortSignal, method: 'GET' | 'HEAD') => (requests.push(`${method} ${url}`), served(url));
    expect(await findKomugiAssets('http://localhost/', recorded)).toEqual(ASSETS);
    expect(requests.filter((request) => request.includes(MODEL_FILE))).toEqual([`HEAD ${MODEL_URL}`]);
    const without = (gone: string) => site(Object.fromEntries(Object.entries(INSTALLED).filter(([url]) => url !== gone)));
    expect(await findKomugiAssets('http://localhost/', without(CARD_URL))).toBe('missing');
    expect(await findKomugiAssets('http://localhost/', without(MODEL_URL))).toBe('missing');
    // A server error on the card or the model says nothing about what is installed.
    const busy = (target: string) => async (url: string) => (url === target ? new Response('busy', { status: 503 }) : served(url));
    expect(await findKomugiAssets('http://localhost/', busy(CARD_URL))).toBe('unreachable');
    expect(await findKomugiAssets('http://localhost/', busy(MODEL_URL))).toBe('unreachable');
  });

  it('revalidates the JSON files, which keep their names, and fetches the hash-named model normally', () => {
    for (const url of [
      'http://localhost/komugi/ort-assets.json',
      'http://localhost/komugi/models.json',
      `http://localhost/komugi/${CARD.id}.card.json`,
      'http://localhost/komugi/models.json?v=2',
    ]) {
      expect(komugiRequest(url), url).toEqual({ cache: 'no-cache' });
    }
    expect(komugiRequest('http://localhost/komugi/komugi-c6-s580800-c4970e1e.onnx')).toEqual({});
  });
});
