// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

// Komugi's worker and its files as the tests see them: the engine is never run, the test answers for it.

import type { KomugiWorkerLike, WorkerInitRequest, WorkerRequest, WorkerStats } from '@komugi-ai/engine';
import { createHash } from 'node:crypto';
import type { KomugiAssets } from '../../src/komugi/client.ts';

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
export const isInit = (message: unknown): message is WorkerInitRequest => isRecord(message) && message.type === 'init';
export const isSearch = (message: unknown): message is WorkerRequest => isRecord(message) && typeof message.fen === 'string';

/** A worker as KomugiClient sees it, driven by the test. */
export class FakeWorker implements KomugiWorkerLike {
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

export const MODEL = new TextEncoder().encode('a stand-in for the onnx model');
export const SHA256 = createHash('sha256').update(MODEL).digest('hex');
// Named as a release names its files, after the start of the model's sha256, which the install script checks.
export const MODEL_ID = `komugi-test-s1-${SHA256.slice(0, 8)}`;
export const MODEL_FILE = `${MODEL_ID}.onnx`;
export const MODEL_URL = `http://localhost/komugi/${MODEL_FILE}`;
export const CARD_URL = `http://localhost/komugi/${MODEL_ID}.card.json`;
export const CARD = {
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
export const ASSETS: KomugiAssets = {
  ortAssets: {
    wasm: { mjs: 'http://localhost/komugi/ort-1.31.1/ort-wasm-simd-threaded.mjs', wasm: 'http://localhost/komugi/ort-1.31.1/ort-wasm-simd-threaded.wasm' },
  },
  cardUrl: CARD_URL,
};

export const STATS: WorkerStats = {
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
export const serve = (model: Uint8Array = MODEL) => {
  const requests: string[] = [];
  const fetch = async (url: string): Promise<Response> => {
    requests.push(url);
    if (url === CARD_URL) return Response.json(CARD);
    if (url === MODEL_URL) return new Response(model.slice());
    return new Response('not found', { status: 404 });
  };
  return { fetch, requests };
};
