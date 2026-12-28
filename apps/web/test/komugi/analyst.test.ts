// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { boardFromFen, buildSan, canonicalMove, describeMove, generateRecords, type RootMoveStat, type WorkerRequest } from '@komugi-ai/engine';
import { applyMove, fromRulebook, initialPosition, legalMoves, type Move, type Position } from '@ligungi/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KomugiAnalyst, whiteScore, type KomugiEvaluation } from '../../src/komugi/analyst.ts';
import { KOMUGI_RULES, komugiFen, komugiLineToLigungi, komugiPlays, type KomugiPosition } from '../../src/komugi/bridge.ts';
import { ASSETS, FakeWorker, STATS, serve } from '../support/komugi.ts';

const START = initialPosition('advanced', 'white');
const marshal = (column: number, row: number): Move => ({ kind: 'drop', role: 'marshal', to: fromRulebook(column, row) });
const soldier = (column: number, row: number): Move => ({ kind: 'drop', role: 'soldier', to: fromRulebook(column, row) });
const DONE: Move = { kind: 'done' };

const game = (moves: readonly Move[]) => {
  const position = moves.reduce<Position>(applyMove, START);
  if (!komugiPlays(position)) throw new Error('not a Komugi position');
  return { position, start: START, moves };
};

/** The SAN and the action of the move with this canonical text, in Komugi's position. */
const named = (fen: string, canonical: string) => {
  const board = boardFromFen(fen);
  const record = generateRecords(board, KOMUGI_RULES).find((r) => canonicalMove(r.struct) === canonical);
  if (!record) throw new Error(`Komugi has no ${canonical} here`);
  return { san: buildSan(board, record.struct), action: record.id, descriptor: describeMove(board, record.id) };
};

const analysts: KomugiAnalyst[] = [];
afterEach(() => {
  for (const analyst of analysts.splice(0)) analyst.dispose();
});

const setup = () => {
  const workers: FakeWorker[] = [];
  const server = serve();
  const analyst = new KomugiAnalyst({
    assets: ASSETS,
    createWorker: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
    load: { fetch: server.fetch, cache: false },
  });
  analysts.push(analyst);
  const started = async () => {
    await vi.waitFor(() => expect(workers[0]?.sent.length).toBeGreaterThan(0));
    workers[0]!.ready();
    return workers[0]!;
  };
  const searched = async (count = 1): Promise<WorkerRequest> => {
    await vi.waitFor(() => expect(workers[0]!.searches()).toHaveLength(count));
    return workers[0]!.lastSearch();
  };
  return { analyst, workers, started, searched, server };
};

const judged = (fen: string, canonical: string, visits: number, wdlMean: [number, number, number]): RootMoveStat => ({
  ...named(fen, canonical),
  visits,
  wdlMean,
  prior: 0.1,
  lcbEligible: true,
  lcbScore: null,
});

const reply = (worker: FakeWorker, search: WorkerRequest, canonical: string, rootWdl: number[], topMoves: RootMoveStat[] = []) =>
  worker.emit('message', { id: search.id, ...named(search.fen, canonical), stamp: 'present', stats: { ...STATS, playouts: 400, rootWdl }, topMoves });

describe('the analyst', () => {
  it("reads each step of the search from White's side, with the line and the best moves in ligungi's moves", async () => {
    const { analyst, started, searched } = setup();
    const input = game([marshal(5, 9)]);
    const heard: KomugiEvaluation[] = [];
    const result = analyst.analyse(input, 400, (evaluation) => heard.push(evaluation));
    const worker = await started();
    const search = await searched();
    expect(search).toMatchObject({ analyze: true, topN: 10_000, nodeCeiling: 400, rules: 'ligungi', history: expect.any(Array) });
    expect(search).not.toHaveProperty('maxMs');

    const fen = search.fen;
    const best = named(fen, 'D:marshal@1-5');
    const other = judged(fen, 'D:marshal@1-4', 0, [0, 0, 0]);
    // Black is to move: what Komugi calls a win is Black's.
    worker.emit('message', {
      id: search.id,
      type: 'progress',
      playouts: 100,
      bestSan: best.san,
      bestAction: best.action,
      rootWdl: [0.5, 0.2, 0.3],
      pv: [best.san],
      topMoves: [judged(fen, 'D:marshal@1-5', 80, [0.6, 0.2, 0.2]), other],
    });
    expect(heard).toHaveLength(1);
    expect(heard[0]).toEqual({
      chances: { white: 0.3, draw: 0.2, black: 0.5 },
      // The position's value is that of the move Komugi chooses, not the mean over every move it tried.
      value: { white: 0.2, draw: 0.2, black: 0.6 },
      playouts: 100,
      line: [marshal(5, 1)],
      best: [
        { moves: [marshal(5, 1)], chances: { white: 0.2, draw: 0.2, black: 0.6 } },
        // Not looked into: no chances to show.
        { moves: [marshal(4, 1)], chances: null },
      ],
    });
    expect(whiteScore(heard[0]!.chances)).toBeCloseTo(0.4);

    reply(
      worker,
      search,
      'D:marshal@1-5',
      [0.4, 0.2, 0.4],
      [judged(fen, 'D:marshal@1-5', 300, [0.7, 0.1, 0.2]), judged(fen, 'D:marshal@1-4', 90, [0.5, 0.3, 0.2])],
    );
    expect(await result).toBe('done');
    expect(heard.at(-1)).toMatchObject({
      playouts: 400,
      line: [marshal(5, 1)],
      chances: { white: 0.4, draw: 0.2, black: 0.4 },
      value: { white: 0.2, draw: 0.1, black: 0.7 },
    });
  });

  it('takes the move the engine plays in the end, even when it dropped its first for it', async () => {
    const { analyst, started, searched } = setup();
    const heard: KomugiEvaluation[] = [];
    const result = analyst.analyse(game([marshal(5, 9)]), 400, (evaluation) => heard.push(evaluation), true);
    const worker = await started();
    const search = await searched();
    const first = judged(search.fen, 'D:marshal@1-5', 300, [0.7, 0.1, 0.2]);
    const second = judged(search.fen, 'D:marshal@1-4', 90, [0.5, 0.3, 0.2]);
    const third = judged(search.fen, 'D:marshal@1-6', 5, [0.4, 0.3, 0.3]);
    reply(worker, search, 'D:marshal@1-4', [0.6, 0.2, 0.2], [first, second, third]);
    expect(await result).toBe('done');
    const last = heard.at(-1)!;
    expect(last.value).toEqual({ white: 0.2, draw: 0.3, black: 0.5 });
    expect(last.line).toEqual([marshal(4, 1)]);
    expect(last.best.map(({ moves }) => moves)).toEqual([[marshal(4, 1)], [marshal(5, 1)], [marshal(6, 1)]]);
    expect(last.roots!.map(({ action, visits }) => [action, visits])).toEqual([
      [second.action, 90],
      [first.action, 300],
      [third.action, 5],
    ]);
  });

  it('drops the search under way for another position without losing its worker', async () => {
    const { analyst, workers, started, searched } = setup();
    const first = analyst.analyse(game([]), 400, () => expect.unreachable('a dropped search says nothing'));
    const worker = await started();
    const dropped = await searched();
    const heard: KomugiEvaluation[] = [];
    const second = analyst.analyse(game([marshal(5, 9)]), 400, (evaluation) => heard.push(evaluation));
    expect(await first).toBe('cancelled');
    expect(worker.sent.at(-1)).toMatchObject({ type: 'stop', target: dropped.id });
    // The engine answers the stop with what it had; only then does the next search start, in the same worker.
    expect(worker.searches()).toHaveLength(1);
    reply(worker, dropped, 'D:marshal@9-5', [1, 0, 0]);
    const search = await searched(2);
    expect(search.fen).toBe(komugiFen(game([marshal(5, 9)]).position));
    reply(worker, search, 'D:marshal@1-5', [0.4, 0.2, 0.4]);
    expect(await second).toBe('done');
    expect(heard).toHaveLength(1);
    expect(workers).toHaveLength(1);
  });

  it('stops, and says why it failed, trying again when asked', async () => {
    const { analyst, workers, started, searched } = setup();
    const stopped = analyst.analyse(game([]), 400, () => undefined);
    const worker = await started();
    const search = await searched();
    analyst.stop();
    expect(await stopped).toBe('cancelled');
    reply(worker, search, 'D:marshal@9-5', [1, 0, 0]);

    const failing = analyst.analyse(game([]), 400, () => undefined);
    const again = await searched(2);
    worker.emit('message', { id: again.id, err: 'the evaluator broke' });
    expect(await failing).toMatchObject({ code: expect.any(String), message: expect.stringContaining('the evaluator broke') });
    analyst.retry();
    void analyst.analyse(game([]), 400, () => undefined);
    await vi.waitFor(() => expect(workers.at(-1)!.sent.length).toBeGreaterThan(0));

    const beginner = initialPosition('beginner');
    expect(await analyst.analyse({ position: beginner, start: beginner, moves: [] }, 400, () => undefined)).toMatchObject({ code: 'bridge-error' });
    analyst.dispose();
    expect(await analyst.analyse(game([]), 400, () => undefined)).toBe('cancelled');
  });

  it('fails with the reason when the model does not load, and loads it again after retry', async () => {
    let broken = true;
    const server = serve();
    const workers: FakeWorker[] = [];
    const analyst = new KomugiAnalyst({
      assets: ASSETS,
      createWorker: () => (workers.push(new FakeWorker()), workers.at(-1)!),
      load: { fetch: async (url: string) => (broken ? new Response('gone', { status: 404 }) : server.fetch(url)), cache: false },
    });
    analysts.push(analyst);
    expect(await analyst.analyse(game([]), 400, () => undefined)).toMatchObject({ code: 'model-fetch' });
    broken = false;
    analyst.retry();
    void analyst.analyse(game([]), 400, () => undefined);
    await vi.waitFor(() => expect(workers).toHaveLength(1));
  });
});

describe("Komugi's line as ligungi moves", () => {
  const sanOf = (position: Position, canonical: string) => named(komugiFen(position as KomugiPosition), canonical).san;

  it('plays the done of a 終 placement at the next turn of its side', () => {
    const opening = game([marshal(5, 9), marshal(5, 1)]).position;
    const afterWhite = applyMove(opening, soldier(5, 7)) as KomugiPosition;
    const afterBlack = applyMove(applyMove(afterWhite, soldier(5, 3)), DONE);
    const line = [sanOf(opening, 'D:soldier@7-5+done'), sanOf(afterWhite, 'D:soldier@3-5'), sanOf(afterBlack, 'D:soldier@3-4')];
    expect(komugiLineToLigungi(opening, line, 8)).toEqual([soldier(5, 7), soldier(5, 3), DONE, soldier(4, 3)]);
    expect(komugiLineToLigungi(opening, line, 2)).toHaveLength(2);
  });

  it('is cut at the first move that cannot be followed', () => {
    const opening = game([marshal(5, 9), marshal(5, 1)]).position;
    expect(komugiLineToLigungi(opening, [sanOf(opening, 'D:soldier@7-5'), 'nonsense'])).toEqual([soldier(5, 7)]);
    expect(komugiLineToLigungi(opening, ['nonsense'])).toEqual([]);
    expect(legalMoves(opening).length).toBeGreaterThan(0);
  });
});
