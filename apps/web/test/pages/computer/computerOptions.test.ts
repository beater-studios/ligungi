// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  applyMove,
  fromRulebook,
  initialPosition,
  isMarshalAttacked,
  MODES,
  parseFen,
  toFen,
  type Color,
  type Move,
  type Position,
  type Role,
} from '@ligungi/engine';
import { describe, expect, it } from 'vitest';
import {
  announcedMoves,
  computerForm,
  computerStart,
  failureReason,
  looksAgain,
  takebackCount,
  type ComputerChoices,
} from '../../../src/pages/computer/computerOptions.ts';
import { komugiPlays } from '../../../src/komugi/bridge.ts';

const komugi = (mode: ComputerChoices['mode'], freeDraft = false): ComputerChoices => ({ opponent: 'komugi', mode, freeDraft });
const fromFen = (position: Position): Position => parseFen(toFen(position));

describe('computer form', () => {
  it('offers Komugi for Advanced with the rulebook draft, and keeps that format', () => {
    const form = computerForm(komugi('advanced'), { custom: null, model: 'installed', resting: false });
    expect(form).toEqual({ komugiShown: true, komugiUnavailable: null, opponent: 'komugi', mode: 'advanced', freeDraft: false });
    const start = computerStart(form, null);
    expect(komugiPlays(start)).toBe(true);
    expect(toFen(start)).toBe(toFen(initialPosition('advanced', 'white')));
  });

  it('greys Komugi out in every other mode, without changing the mode the player chose', () => {
    for (const mode of MODES.filter((m) => m !== 'advanced')) {
      const form = computerForm(komugi(mode), { custom: null, model: 'installed', resting: false });
      expect(form).toEqual({ komugiShown: true, komugiUnavailable: 'mode', opponent: 'builtin', mode, freeDraft: false });
      expect(computerStart(form, null).mode).toBe(mode);
    }
  });

  it('greys Komugi out for Advanced with the free draft, and keeps the free draft', () => {
    const form = computerForm(komugi('advanced', true), { custom: null, model: 'installed', resting: false });
    expect(form).toEqual({ komugiShown: true, komugiUnavailable: 'freeDraft', opponent: 'builtin', mode: 'advanced', freeDraft: true });
    expect(computerStart(form, null).freeDraft).toBe(true);
  });

  it('keeps every mode and the free draft for the built-in levels', () => {
    const form = computerForm({ opponent: 'builtin', mode: 'intermediate', freeDraft: true }, { custom: null, model: 'installed', resting: false });
    expect(form).toMatchObject({ opponent: 'builtin', mode: 'intermediate', freeDraft: true });
    expect(computerStart(form, null)).toEqual(initialPosition('intermediate', 'white', { freeDraft: true }));
  });

  it('greys Komugi out while its model is missing, unknown (the lookup failed) or still being looked up', () => {
    for (const model of ['missing', 'unreachable', 'loading'] as const) {
      const form = computerForm(komugi('advanced'), { custom: null, model, resting: false });
      expect(form).toEqual({ komugiShown: true, komugiUnavailable: model, opponent: 'builtin', mode: 'advanced', freeDraft: false });
    }
  });

  it('hides Komugi for a ?fen= position it cannot play, and offers it for one it can', () => {
    for (const custom of [
      fromFen(initialPosition('beginner')),
      fromFen(initialPosition('advanced', 'black')),
      fromFen(initialPosition('advanced', 'white', { freeDraft: true })),
    ]) {
      expect(komugiPlays(custom)).toBe(false);
      const form = computerForm(komugi('beginner'), { custom, model: 'installed', resting: false });
      expect(form).toMatchObject({ komugiShown: false, opponent: 'builtin' });
      expect(computerStart(form, custom)).toBe(custom);
    }
    const advanced = parseFen('4m4/9/9/9/9/9/9/9/4M4 w 2P advanced p w');
    // The ?fen= position sets the format, whatever the mode buttons (hidden then) last held.
    expect(computerForm(komugi('beginner'), { custom: advanced, model: 'installed', resting: false })).toMatchObject({
      komugiShown: true,
      komugiUnavailable: null,
      opponent: 'komugi',
    });
  });

  it('hides Komugi for a ?fen= draft where a side would have only done to play', () => {
    for (const fen of ['4m4/9/9/9/9/9/9/9/4M4 w - advanced dwb w', '4m4/9/9/9/9/9/9/9/4M4 w - advanced db w', '4m4/9/9/9/9/9/9/9/4M4 b - advanced dw w']) {
      expect(computerForm(komugi('advanced'), { custom: parseFen(fen), model: 'installed', resting: false }), fen).toMatchObject({
        komugiShown: false,
        opponent: 'builtin',
      });
    }
  });
});

describe('takeback', () => {
  const soldier = (column: number, row: number): Move => ({ kind: 'drop', role: 'soldier', to: fromRulebook(column, row) });
  const marshal = (column: number, row: number): Move => ({ kind: 'drop', role: 'marshal', to: fromRulebook(column, row) });
  const done: Move = { kind: 'done' };
  /** The positions before each move and after the last, as `replay.positions` holds them. */
  const positions = (moves: readonly Move[]): Position[] =>
    moves.reduce<Position[]>((list, move) => [...list, applyMove(list.at(-1)!, move)], [initialPosition('advanced', 'white')]);
  const count = (moves: readonly Move[], me: Color) => takebackCount(positions(moves), moves.length, me);

  it("goes back to the player's last move, whatever the length of the reply", () => {
    const opening = [marshal(5, 9), marshal(5, 1)];
    // One move each: the player's and the reply.
    expect(count(opening, 'white')).toBe(2);
    // The reply was a placement and done (White already done): three moves back to before the player's done.
    expect(count([...opening, done, soldier(5, 3), done], 'white')).toBe(3);
    // The computer has not answered (it failed): only the player's move.
    expect(count([...opening, soldier(5, 7)], 'white')).toBe(1);
    // In the draft after the other side is done, the player places again and again: one placement at a time.
    expect(count([...opening, done, soldier(5, 3)], 'black')).toBe(1);
    // Nothing of the player's to take back.
    expect(count([marshal(5, 9)], 'black')).toBe(0);
    expect(count([], 'white')).toBe(0);
  });
});

describe('failure reasons', () => {
  it('says the files did not load for a timeout while the engine starts, and ran out of time only for a search', () => {
    expect(failureReason({ code: 'timeout', message: 'worker init timed out after 90000 ms', stage: 'init' })).toBe('model');
    expect(failureReason({ code: 'timeout', message: 'search timed out' })).toBe('time');
    for (const code of ['model-fetch', 'sha-mismatch', 'incompatible-model', 'model-not-found'] as const)
      expect(failureReason({ code, message: '' }), code).toBe('model');
    expect(failureReason({ code: 'worker-crash', message: '', stage: 'init' })).toBe('engine');
    expect(failureReason({ code: 'backend-unavailable', message: '' })).toBe('engine');
  });

  it('looks for the files again on Try again after they did not load or the engine did not start, not after a search failed', () => {
    for (const code of ['model-fetch', 'sha-mismatch', 'incompatible-model', 'model-not-found'] as const)
      expect(looksAgain({ code, message: '' }), code).toBe(true);
    // A runtime URL the server no longer has fails the engine as it starts.
    for (const code of ['init-failed', 'worker-crash', 'timeout', 'backend-unavailable'] as const)
      expect(looksAgain({ code, message: '', stage: 'init' }), code).toBe(true);
    for (const code of ['worker-crash', 'timeout', 'backend-unavailable', 'bridge-error'] as const) expect(looksAgain({ code, message: '' }), code).toBe(false);
  });
});

describe('announced moves', () => {
  const drop = (role: Role, column: number, row: number): Move => ({ kind: 'drop', role, to: fromRulebook(column, row) });
  const done: Move = { kind: 'done' };
  const after = (from: Position, moves: readonly Move[]) => moves.reduce(applyMove, from);

  it('announces a done played alone, as any other move, but not one after a placement in the same reply', () => {
    // White is done, Black places on: a reply is a placement, the placement and done, or done.
    const from = after(initialPosition('advanced', 'white'), [drop('marshal', 5, 9), drop('marshal', 5, 1), done]);
    const soldier = drop('soldier', 5, 3);
    expect(announcedMoves(from, [done]).map((a) => a.move)).toEqual([done]);
    expect(announcedMoves(from, [soldier])).toEqual([{ before: from, move: soldier, after: applyMove(from, soldier) }]);
    expect(announcedMoves(from, [soldier, done])).toEqual([{ before: from, move: soldier, after: after(from, [soldier, done]) }]);
  });

  it('lets a placement that ends the draft with White in check sound the check', () => {
    // White placed its Marshal and is done; Black's General on the same column ends the draft, its done in the reply.
    const from = after(initialPosition('advanced', 'white'), [drop('marshal', 5, 9), drop('marshal', 4, 1), done]);
    const [general] = announcedMoves(from, [drop('general', 5, 3), done]);
    expect(applyMove(from, general!.move).phase).toBe('draft');
    expect(general!.after.phase).toBe('play');
    expect(isMarshalAttacked(general!.after, 'white')).toBe(true);
  });
});
