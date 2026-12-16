// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

// The page's side of the Komugi opponent: finds the files `scripts/komugi-assets.sh` installs, loads the
// model, runs the engine through KomugiClient, builds each search with the bridge and maps the reply back.
// Every failure comes back as a value: the page says why (in the player's language, from the failure's code)
// and offers Try again, and no other engine ever moves in Komugi's place.

import { KomugiClient, loadModel, resolveLevel, resolveModelCard } from '@komugi-ai/engine';
import type {
  KomugiClientOptions,
  KomugiFailureCode as EngineFailureCode,
  KomugiOrtAssets,
  KomugiWorkerFactory,
  LevelName,
  LoadModelOptions,
  WorkerReplyOk,
  WorkerStats,
} from '@komugi-ai/engine';
import { moveToString, type Color, type Move, type Position } from '@ligungi/engine';
import { KOMUGI_RULES, komugiPlays, komugiReplyMapper, komugiSearchInput, pendingDone, type KomugiSearchInput } from './bridge.ts';

/** The engine's codes, plus a game or reply the bridge cannot translate, and a search replaced or stopped. */
export type KomugiFailureCode = EngineFailureCode | 'bridge-error' | 'cancelled';
/**
 * `code` is what the page shows, as text from the locale files. `message` is diagnostic detail in English (the
 * engine's own words, or ours) for logs and tests; it is never shown to the player. `stage` is `init` when the
 * engine failed while starting, which includes downloading its runtime: a `timeout` there is a load that did not
 * finish, not Komugi running out of thinking time.
 */
export type KomugiFailure = { readonly code: KomugiFailureCode; readonly message: string; readonly stage?: 'init' };

/** onnxruntime-web's files and the model card, as absolute URLs. */
export type KomugiAssets = { readonly ortAssets: KomugiOrtAssets; readonly cardUrl: string };

export const KOMUGI_ASSETS_PATH = '/komugi/ort-assets.json';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const field = (value: unknown, keys: readonly string[]): unknown => keys.reduce((inner, key) => (isRecord(inner) ? inner[key] : undefined), value);

const text = (value: unknown, ...keys: string[]): string => {
  const found = field(value, keys);
  if (typeof found !== 'string') throw new Error(`${keys.join('.')} is not a string`);
  return found;
};

/**
 * How the page fetches a Komugi file. The JSON files keep their names across releases, so the HTTP cache must
 * revalidate them. The model's name ends with its hash, so the server lets it be cached for good and it is fetched
 * normally (loadModel also keeps verified models in Cache Storage).
 */
export const komugiRequest = (url: string): RequestInit => (/\.json(?:[?#]|$)/.test(url) ? { cache: 'no-cache' } : {});

/**
 * What the server has: the installed assets, `missing` when none are installed or they cannot be used (a 404, the
 * dev server's HTML page in their place, files that are malformed, recommend no model or lead off the site, a
 * recommended model whose card or model file is not there, a card the loader would refuse, or a runtime file that is
 * not there), or `unreachable` when the lookup itself failed (no connection, a server error, or no answer in time),
 * which says nothing about what is installed.
 */
export type KomugiAssetsLookup = KomugiAssets | 'missing' | 'unreachable';

/** A few small requests: a lookup that has not finished by then is treated as a failed connection. */
const ASSETS_TIMEOUT_MS = 15_000;

/** Thrown when a request fails for reasons that say nothing about what is installed. */
class Unreachable extends Error {}

/**
 * The URL `path` names relative to `base`, refused when it leads off `base`'s site, or is empty (an empty path would
 * name `base` itself, a file of another kind).
 */
const onSite = (base: string, path: string): string => {
  if (path.trim() === '') throw new Error('an empty path names no file');
  const resolved = new URL(path, base);
  if (resolved.origin !== new URL(base).origin) throw new Error(`${path} is not on this site`);
  return resolved.href;
};

type Lookup = { readonly json: (url: string) => Promise<unknown>; readonly head: (url: string) => Promise<unknown> };

export const findKomugiAssets = async (
  base: string,
  fetcher: (url: string, signal: AbortSignal, method: 'GET' | 'HEAD') => Promise<Response> = (url, signal, method) =>
    fetch(url, { ...komugiRequest(url), method, signal }),
  timeoutMs = ASSETS_TIMEOUT_MS,
): Promise<KomugiAssetsLookup> => {
  const url = new URL(KOMUGI_ASSETS_PATH, base).href;
  const abort = new AbortController();
  const answer = async (target: string, method: 'GET' | 'HEAD'): Promise<Response> => {
    const response = await fetcher(target, abort.signal, method).catch(() => {
      throw new Unreachable();
    });
    // A server error or a refusal to answer now (timeout, rate limit) is not an answer about the files.
    if (response.status >= 500 || response.status === 408 || response.status === 429) throw new Unreachable();
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response;
  };
  const lookup: Lookup = {
    // Not JSON (the dev server's HTML page) means nothing installed; a body cut off midway is a failed connection.
    json: async (target) =>
      (await answer(target, 'GET')).json().catch((error: unknown) => {
        throw error instanceof SyntaxError ? error : new Unreachable();
      }),
    // The model is not downloaded, so the dev server's HTML page in its place is told by its type.
    head: async (target) => {
      const response = await answer(target, 'HEAD');
      if (response.headers.get('content-type')?.includes('text/html')) throw new Error('an HTML page, not the model');
      return response;
    },
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<'unreachable'>((resolve) => {
    timer = setTimeout(() => {
      abort.abort();
      resolve('unreachable');
    }, timeoutMs);
  });
  try {
    return await Promise.race([deadline, read(url, lookup)]);
  } finally {
    clearTimeout(timer);
  }
};

const read = async (url: string, { json, head }: Lookup): Promise<KomugiAssetsLookup> => {
  const files = await Promise.allSettled([json(url), json(new URL('models.json', url).href)]);
  // One request that never got an answer leaves what is installed unknown, whatever the other said.
  if (files.some((file) => file.status === 'rejected' && file.reason instanceof Unreachable)) return 'unreachable';
  const [ort, index] = files;
  if (ort?.status !== 'fulfilled' || index?.status !== 'fulfilled') return 'missing';
  const assets = installed(url, ort.value, index.value);
  if (assets === 'missing') return assets;
  // The recommended model must be there too: a card the loader accepts (its fields, its model's sha256, this engine's
  // action encoding) and the model file it names, and so must every runtime file listed. Files are asked for with HEAD,
  // not downloaded.
  try {
    const resolution = resolveModelCard(await json(assets.cardUrl), (asset) => onSite(assets.cardUrl, asset.path));
    if (resolution.status === 'failed') return 'missing';
    const { wasm, webgpu } = assets.ortAssets;
    const probes = await Promise.allSettled([resolution.model.url, wasm.mjs, wasm.wasm, ...(webgpu ? [webgpu.mjs, webgpu.wasm] : [])].map(head));
    if (probes.some((probe) => probe.status === 'rejected' && probe.reason instanceof Unreachable)) return 'unreachable';
    return probes.every((probe) => probe.status === 'fulfilled') ? assets : 'missing';
  } catch (error) {
    return error instanceof Unreachable ? 'unreachable' : 'missing';
  }
};

const installed = (url: string, ort: unknown, index: unknown): KomugiAssets | 'missing' => {
  try {
    // Paths are resolved against the JSON files, so an absolute URL there could point the worker at another origin.
    // Its CSP would block that deep inside the worker; refusing here leaves Komugi simply not offered.
    const at = (path: string): string => onSite(url, path);
    const pair = (kind: string) => ({ mjs: at(text(ort, kind, 'mjs', 'path')), wasm: at(text(ort, kind, 'wasm', 'path')) });
    const cardUrl = at(text(index, 'models', text(index, 'recommended', 'advanced'), 'card'));
    return { ortAssets: { wasm: pair('wasm'), ...(field(ort, ['webgpu']) ? { webgpu: pair('webgpu') } : {}) }, cardUrl };
  } catch {
    return 'missing';
  }
};

export type KomugiTurnInput = { readonly position: Position; readonly start: Position; readonly moves: readonly Move[]; readonly level: LevelName };

/** `stats` is null when nothing was searched: the `done` owed after Komugi's last placement. */
export type KomugiTurn =
  { readonly ok: true; readonly moves: readonly Move[]; readonly stats: WorkerStats | null } | { readonly ok: false; readonly failure: KomugiFailure };

/**
 * How far Komugi got in getting ready: downloading its model (`loaded` bytes of `total`, when the server says), then
 * starting its engine (which downloads its runtime the first time), then ready.
 */
export type KomugiLoadState =
  { readonly stage: 'model'; readonly loaded: number; readonly total: number | null } | { readonly stage: 'engine' } | { readonly stage: 'ready' };

/**
 * `load` reaches loadModel (tests pass a fake fetch); `modelTimeoutMs` bounds the model's load (tests shorten it);
 * `onLoad` hears how far Komugi got in getting ready.
 */
export type KomugiPlayerOptions = {
  readonly assets: KomugiAssets;
  readonly createWorker: KomugiWorkerFactory;
  readonly load?: LoadModelOptions;
  readonly modelTimeoutMs?: number;
  readonly onLoad?: (state: KomugiLoadState) => void;
};

/** Why this browser cannot run Komugi: not a secure context, no WebAssembly SIMD, or anything else it lacks. */
export type KomugiUnsupported = 'insecure' | 'simd' | 'unsupported';

/**
 * What stops this browser from running Komugi, or null when nothing does. It needs a worker, crypto.subtle to check the
 * model (only a secure context has it), and WebAssembly with SIMD and shared memory, which onnxruntime-web's wasm build
 * needs even on one thread. Firefox turns SIMD off on processors without SSE4.1, so `simd` is usually an old processor.
 * Checked before the server is asked for the files.
 */
export const komugiUnsupported = (): KomugiUnsupported | null => {
  try {
    if (typeof Worker === 'undefined' || typeof WebAssembly !== 'object') return 'unsupported';
    if (!globalThis.crypto?.subtle) return 'insecure';
    // The smallest module that uses SIMD instructions (i32.const, then i8x16.splat and i8x16.popcnt).
    const simd = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
    if (!WebAssembly.validate(simd)) return 'simd';
    new WebAssembly.Memory({ initial: 1, maximum: 1, shared: true });
    return null;
  } catch {
    return 'unsupported';
  }
};

type Search = { readonly ok: true; readonly reply: WorkerReplyOk } | { readonly ok: false; readonly failure: KomugiFailure };

/** A turn being answered: its key, and `stopped`, which settles as `cancelled` when another turn replaces it. */
type Turn = { readonly key: string; readonly stopped: Promise<Search>; readonly stop: () => void };

// The worker fetches onnxruntime-web's wasm runtime, 15 MB: about 25 s over a 5 Mbit/s link, 60 s over 2 Mbit/s.
const INIT_TIMEOUT_MS = 90_000;
// The model is 4.7 MB, about 20 s over 2 Mbit/s. A model not loaded within this time (a stalled or very slow download)
// fails like any other model failure (the page offers Try again, which starts the download over) instead of keeping
// Komugi's turn waiting.
const MODEL_TIMEOUT_MS = 120_000;
const failed = (code: KomugiFailureCode, message: string, stage?: 'init') => ({ ok: false, failure: { code, message, ...(stage ? { stage } : {}) } }) as const;
const CANCELLED = failed('cancelled', 'Replaced by another search, or stopped');
const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** A load of the model and the client that runs it. `stop` ends it early, as `cancelled`. */
export interface KomugiLoad {
  readonly client: Promise<KomugiClient | KomugiFailure>;
  readonly stop: () => void;
}

/**
 * Downloads the model, checks it and makes the client that runs it, for the opponent and for the analysis. `onReady`
 * hears the client, or why there is none, in the same step that settles the load; never after `stop`.
 */
export const loadClient = (
  { assets, createWorker, load, modelTimeoutMs = MODEL_TIMEOUT_MS, onLoad }: KomugiPlayerOptions,
  onReady: (ready: KomugiClient | KomugiFailure) => void,
  clientOptions: Pick<KomugiClientOptions, 'ponder' | 'onProgress'> = {},
): KomugiLoad => {
  const abort = new AbortController();
  let late = false;
  // Ends the load early: at the deadline, or when the page goes away (a download that ignores the abort would
  // otherwise leave the load, and any turn waiting on it, pending for good).
  let end: (failure: KomugiFailure) => void = () => {};
  const ended = new Promise<KomugiFailure>((resolve) => (end = resolve));
  const settle = <T extends KomugiClient | KomugiFailure>(ready: T): T => {
    onReady(ready);
    return ready;
  };
  const timer = setTimeout(() => {
    late = true;
    abort.abort();
    // Kept as the failure at once, so Try again starts the load over.
    end(settle({ code: 'model-fetch', message: `The model did not load within ${Math.round(modelTimeoutMs / 1000)} s` }));
  }, modelTimeoutMs);
  const stop = () => {
    clearTimeout(timer);
    late = true;
    abort.abort();
    end(CANCELLED.failure);
  };
  const fetchModel = (url: string): Promise<Response> => fetch(url, { ...komugiRequest(url), signal: abort.signal });
  onLoad?.({ stage: 'model', loaded: 0, total: null });
  const onProgress = (loaded: number, total: number | null) => {
    if (!late) onLoad?.({ stage: 'model', loaded, total });
  };
  const loaded = loadModel({ manifestUrl: assets.cardUrl }, { fetch: fetchModel, onProgress, ...load }).then((result): KomugiClient | KomugiFailure => {
    clearTimeout(timer);
    // Too late (the deadline has passed) or no longer wanted: the result is not used.
    if (late) {
      if (result.status === 'ok') result.model.release?.();
      return CANCELLED.failure;
    }
    // The loader's own start (no crypto.subtle to verify the model) keeps its stage: Try again looks for the files again.
    if (result.status === 'failed') {
      const { code, message, stage } = result.failure;
      return settle({ code, message, ...(stage === 'init' ? { stage } : {}) });
    }
    const client = settle(
      new KomugiClient({ createWorker, model: result.model, ortAssets: assets.ortAssets, initTimeoutMs: INIT_TIMEOUT_MS, ...clientOptions }),
    );
    onLoad?.({ stage: 'engine' });
    return client;
  });
  return { client: Promise.race([loaded, ended]), stop };
};

/**
 * The Komugi opponent of one page. One search runs at a time: asking again for the search under way (the
 * page does when its effect runs again) shares it, asking for another one stops it. The model loads once;
 * a failure to load it or to start the engine stays until the player asks to try again (`retry`).
 */
export class KomugiPlayer {
  readonly #options: KomugiPlayerOptions;
  #client: Promise<KomugiClient | KomugiFailure> | null = null;
  /** What `#client` resolved to. */
  #ready: KomugiClient | KomugiFailure | null = null;
  #search: { readonly key: string; result: Promise<Search> } | null = null;
  #answered: { readonly key: string; readonly result: Search } | null = null;
  /**
   * After a 終 placement that could not end the draft in the same turn: who owes `done`, the game up to that placement,
   * and the game before it (the turn that decided it).
   */
  #owedDone: { readonly side: Color; readonly moves: readonly string[]; readonly decided: readonly string[] } | null = null;
  /** Bumped by `reset`: part of every search key, so a search of an earlier game never answers the new one. */
  #game = 0;
  /**
   * The turn whose moves are wanted now. Asking for the same turn again shares it; asking for another one (or a new
   * game) replaces it, and a replaced turn delivers nothing, not even from the answer cache.
   */
  #turn: Turn | null = null;
  /** Stops the model load under way (its download and its deadline). */
  #stopLoad: (() => void) | null = null;
  #disposed = false;
  /** Whether the page is hidden: Komugi does not ponder then. */
  #hidden = false;

  constructor(options: KomugiPlayerOptions) {
    this.#options = options;
  }

  /** Loads the model and starts the engine ahead of the first move. */
  prepare(): void {
    void this.#load().then((client) => (client instanceof KomugiClient && !this.#disposed ? this.#init(client) : null));
  }

  /** Starts the engine (or waits for the start under way), and says when it is ready. */
  async #init(client: KomugiClient): ReturnType<KomugiClient['init']> {
    const ready = await client.init();
    if (ready.status !== 'failed' && this.#ready === client && !this.#disposed) this.#options.onLoad?.({ stage: 'ready' });
    return ready;
  }

  /** The page was hidden or shown again: Komugi ponders only while the player can see the game. */
  setHidden(hidden: boolean): void {
    this.#hidden = hidden;
    if (this.#ready instanceof KomugiClient) void this.#ready.setPonder({ hidden }).catch(() => null);
  }

  retry(): void {
    // Try again always searches anew, never answers with the reply that failed.
    this.#answered = null;
    // A worker that is still healthy (the bridge refused its reply) is kept, so Try again does not start it over.
    if (this.#ready instanceof KomugiClient) {
      if (this.#ready.state === 'failed') this.#ready.retry();
    } else if (this.#ready) this.#client = this.#ready = null;
  }

  /**
   * A new game: stops and forgets the previous one, and tries again a model that failed to load or an engine that
   * stays failed (the connection may be back). A healthy engine is kept as it is.
   */
  reset(): void {
    this.#game++;
    this.endGame();
    this.#owedDone = null;
    this.#answered = null;
    if (this.#ready !== null && !(this.#ready instanceof KomugiClient)) this.#client = this.#ready = null;
    // The engine stays failed (later turns fail at once) once it failed to start, whether a turn or `prepare` started
    // it, or lost three searches in a row.
    else if (this.#ready instanceof KomugiClient && this.#ready.state === 'failed') this.#ready.retry();
  }

  /**
   * Leaves the game: stops its turn and search (as `cancel` does) and Komugi's pondering on it, which would otherwise
   * go on after Komugi's last reply. The engine and its model stay, and the next game starts as on a fresh engine.
   */
  endGame(): void {
    this.cancel();
    // With no search under way (cancel stops one), stop() ends the worker's pondering and forgets the game.
    if (this.#ready instanceof KomugiClient) this.#ready.stop();
  }

  /** Stops the turn under way and its search, if any: the turn fails as `cancelled` at once, even one answered from the cache. */
  cancel(): void {
    this.#claim(null);
    this.#stopSearch();
  }

  /**
   * Makes the turn with this key the current one (or none). The turn it replaces settles as `cancelled` at once,
   * without waiting for the model load or the search it was waiting on.
   */
  #claim(key: string | null): Turn | null {
    if (key !== null && this.#turn?.key === key) return this.#turn;
    this.#turn?.stop();
    if (key === null) return (this.#turn = null);
    let stop = () => {};
    const stopped = new Promise<Search>((resolve) => (stop = () => resolve(CANCELLED)));
    return (this.#turn = { key, stopped, stop });
  }

  #stopSearch(): void {
    if (!this.#search) return;
    this.#search = null;
    if (this.#ready instanceof KomugiClient) this.#ready.stop();
  }

  dispose(): void {
    this.cancel();
    this.#disposed = true;
    this.#stopLoad?.();
    if (this.#ready instanceof KomugiClient) this.#ready.dispose();
  }

  /** Komugi's moves in the position the game has reached, or why it has none. */
  async turn(input: KomugiTurnInput): Promise<KomugiTurn> {
    const { position } = input;
    if (this.#disposed) return CANCELLED;
    if (!komugiPlays(position)) {
      // Like moves that do not lead to the position: it still replaces the turn under way.
      this.cancel();
      return failed('bridge-error', 'Komugi does not play this position');
    }
    let key: string | null = null;
    try {
      const played = input.moves.map(moveToString);
      // Built first: it also checks that the moves lead from the start to the position, so an owed done is never played
      // on a history that does not match.
      const search = komugiSearchInput(position, input.moves, input.start);
      // The owed done belongs to its placement. It is played when the game has reached that placement (a turn the page
      // dropped, or a takeback back to just after it, gets it again), kept for an earlier view of the game (before the
      // placement), and forgotten once the game takes another line. `pendingDone` plays it only while it is legal.
      const owed = this.#owedDone;
      const reached = owed !== null && owed.moves.every((move, index) => played[index] === move);
      const earlier = owed !== null && !reached && played.every((move, index) => owed.moves[index] === move);
      if (owed !== null && !reached && !earlier) this.#owedDone = null;
      const done = reached && owed.side === position.turn ? pendingDone(position, owed.side) : null;
      if (done) {
        // This turn replaces any other, and like any other it delivers nothing once replaced or cancelled.
        const current = this.#claim(JSON.stringify([this.#game, 'done', played]));
        this.#stopSearch();
        await Promise.resolve();
        return this.#turn === current ? { ok: true, moves: [done], stats: null } : CANCELLED;
      }
      key = JSON.stringify([this.#game, search, input.level]);
      const current = this.#claim(key);
      if (!current) return CANCELLED;
      const result = await Promise.race([this.#run(key, search, input.level), current.stopped]);
      if (this.#turn !== current) return CANCELLED;
      if (!result.ok) return result;
      const { moves, doneNextTurn } = komugiReplyMapper(position)(result.reply);
      // A reply for the turn that decided the owed done decides it anew: after a takeback, Komugi may place without 終.
      const decided = this.#owedDone?.decided;
      if (decided !== undefined && decided.length === played.length && decided.every((move, index) => played[index] === move)) this.#owedDone = null;
      if (doneNextTurn) this.#owedDone = { side: position.turn, moves: [...played, ...moves.map(moveToString)], decided: played };
      return { ok: true, moves, stats: result.reply.stats };
    } catch (error) {
      // Refused before it was claimed (moves that do not lead to the position): it still replaces the turn under way.
      if (key === null) this.cancel();
      // A reply the bridge rejects is not kept as the answer: asked again, Komugi searches again.
      if (key !== null && this.#answered?.key === key) this.#answered = null;
      return failed('bridge-error', errorText(error));
    }
  }

  #load(): Promise<KomugiClient | KomugiFailure> {
    if (this.#disposed) return Promise.resolve(CANCELLED.failure);
    if (this.#client) return this.#client;
    const load = loadClient(this.#options, (ready) => {
      // Kept in the same step that makes it, so a dispose() from then on releases the engine.
      this.#ready = ready;
      if (ready instanceof KomugiClient && this.#hidden) void ready.setPonder({ hidden: true }).catch(() => null);
      // A load that ends (or times out) after Try again started another must not drop the newer load's stop.
      if (this.#stopLoad === load.stop) this.#stopLoad = null;
    });
    this.#stopLoad = load.stop;
    return (this.#client = load.client);
  }

  #run(key: string, search: KomugiSearchInput, level: LevelName): Promise<Search> {
    if (this.#answered?.key === key) {
      // A search still under way is for a position the game has left.
      this.#stopSearch();
      return Promise.resolve(this.#answered.result);
    }
    if (this.#search?.key === key) return this.#search.result;
    this.#stopSearch();
    const entry: { readonly key: string; result: Promise<Search> } = { key, result: Promise.resolve(CANCELLED) };
    this.#search = entry;
    entry.result = this.#play(entry, search, level).then((result) => {
      // Stopped after the engine answered but before this ran: the reply answers nobody, and is not kept.
      if (this.#search !== entry) return CANCELLED;
      this.#search = null;
      if (result.ok) this.#answered = { key, result };
      return result;
    });
    return entry.result;
  }

  async #play(entry: object, { fen, history, start }: KomugiSearchInput, level: LevelName): Promise<Search> {
    const live = () => this.#search === entry;
    try {
      const client = await this.#load();
      // Stopped while the model loaded: no engine starts for it, and a load failure is not its to report.
      if (!live()) return CANCELLED;
      if (!(client instanceof KomugiClient)) return { ok: false, failure: client };
      const ready = await this.#init(client);
      if (!live()) return CANCELLED;
      if (ready.status === 'failed') return failed(ready.failure.code, ready.failure.message, 'init');
      // The level's playouts and time cap, at the batch size that suits the backend the engine picked.
      const played = await client.play({ fen, history, ...(start === undefined ? {} : { start }), rules: KOMUGI_RULES, ...resolveLevel(level, ready.info) });
      // A move that arrives after the search was stopped answers nobody.
      if (played.status === 'move') return live() ? { ok: true, reply: played.reply } : CANCELLED;
      return played.status === 'failed' && live() ? failed(played.failure.code, played.failure.message) : CANCELLED;
    } catch (error) {
      return live() ? failed('worker-crash', errorText(error)) : CANCELLED;
    }
  }
}
