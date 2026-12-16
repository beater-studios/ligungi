// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

// The rules of the "play against the computer" form: which opponents can be picked for the chosen
// format. Kept apart from the page so they can be tested.
//
// The player picks the format first (mode and draft), then the opponent. Komugi is offered only for
// the format it plays (Advanced, with the rulebook draft); picking it never changes the format, and
// a game against Komugi is always played by Komugi.

import { applyMove, initialPosition, type Color, type Mode, type Move, type Position } from '@ligungi/engine';
import { komugiCanStart } from '../../komugi/bridge.ts';
import type { KomugiFailure, KomugiUnsupported } from '../../komugi/client.ts';

export type Opponent = 'builtin' | 'komugi';

export const OPPONENTS: readonly Opponent[] = ['builtin', 'komugi'];

/**
 * Whether Komugi can play here: the server's network being looked up, absent, unknown (the lookup failed) or
 * installed, or this browser unable to run it, and why (`KomugiUnsupported`).
 */
export type KomugiModelState = 'loading' | 'missing' | 'unreachable' | 'installed' | KomugiUnsupported;

/** Why Komugi cannot be picked: not Advanced, the free draft, an Arena it rests for, its network not (yet) known to be available, or the browser. */
export type KomugiUnavailable = 'mode' | 'freeDraft' | 'arena' | 'missing' | 'unreachable' | 'loading' | KomugiUnsupported;

export interface ComputerChoices {
  readonly opponent: Opponent;
  readonly mode: Mode;
  readonly freeDraft: boolean;
}

export interface ComputerContext {
  /** The position from `?fen=`, when the game starts from one. */
  readonly custom: Position | null;
  readonly model: KomugiModelState;
  /** The engines rest for an Arena, or are about to. */
  readonly resting: boolean;
}

export interface ComputerForm {
  /** Whether the opponent choice is shown at all: not for a start position Komugi cannot play. */
  readonly komugiShown: boolean;
  /** Why Komugi cannot be picked, or null when it can. */
  readonly komugiUnavailable: KomugiUnavailable | null;
  /** The opponent the game will use: Komugi only when picked and available. */
  readonly opponent: Opponent;
  /** The format, exactly as the player chose it. */
  readonly mode: Mode;
  readonly freeDraft: boolean;
}

/** What the form shows and what the game will be, from the player's choices. */
export const computerForm = (choices: ComputerChoices, context: ComputerContext): ComputerForm => {
  const komugiShown = context.custom === null || komugiCanStart(context.custom);
  const komugiUnavailable: KomugiUnavailable | null =
    context.custom === null && choices.mode !== 'advanced'
      ? 'mode'
      : context.custom === null && choices.freeDraft
        ? 'freeDraft'
        : context.resting
          ? 'arena'
          : context.model === 'installed'
            ? null
            : context.model;
  return {
    komugiShown,
    komugiUnavailable,
    opponent: choices.opponent === 'komugi' && komugiShown && komugiUnavailable === null ? 'komugi' : 'builtin',
    mode: choices.mode,
    freeDraft: choices.freeDraft,
  };
};

/** Where the game starts: the `?fen=` position, else the start of the form's mode (White always moves first). */
export const computerStart = (form: ComputerForm, custom: Position | null): Position =>
  custom ?? initialPosition(form.mode, 'white', { freeDraft: form.freeDraft });

/**
 * How many moves Takeback removes: back to the player's last move, so that it is their turn again in the position
 * before it. A computer reply can be two moves (a placement and `done`), and in the draft one side may place several
 * times in a row, so it is not a fixed count. `positions[i]` is the position before move `i`; 0 when the player has
 * no move to take back.
 */
export const takebackCount = (positions: readonly Position[], moves: number, me: Color): number => {
  for (let back = 1; back <= moves; back++) if (positions[moves - back]?.turn === me) return back;
  return 0;
};

/** A move of the computer's reply that is announced, with the position before it and the one it leads to. */
export type AnnouncedMove = { readonly before: Position; readonly move: Move; readonly after: Position };

/**
 * The moves of the computer's reply that are announced (spoken moves, or their sound): all but a `done` right after a
 * placement in the same reply (Komugi's 終 placement once the player is done), which the placement stands for. The
 * placement then leads to the position after that `done`, which may start the play phase with a Marshal in check: its
 * sound says so. A `done` played alone is announced like any other move.
 */
export const announcedMoves = (from: Position, moves: readonly Move[]): readonly AnnouncedMove[] => {
  const announced: AnnouncedMove[] = [];
  let at = from;
  moves.forEach((move, index) => {
    const after = applyMove(at, move);
    const last = announced.at(-1);
    if (move.kind === 'done' && index > 0 && last) announced[announced.length - 1] = { ...last, after };
    else announced.push({ before: at, move, after });
    at = after;
  });
  return announced;
};

/** Why Komugi made no move, as the game says it: its files did not load, its thinking time ran out, or its engine failed. */
export type FailureReason = 'model' | 'time' | 'engine';

const MODEL_FAILURES: readonly KomugiFailure['code'][] = ['model-fetch', 'sha-mismatch', 'incompatible-model', 'model-not-found'];

/** A timeout while the engine starts is its runtime download not finishing: a load failure, not thinking time. */
export const failureReason = (failure: KomugiFailure): FailureReason => {
  if (MODEL_FAILURES.includes(failure.code) || (failure.code === 'timeout' && failure.stage === 'init')) return 'model';
  return failure.code === 'timeout' ? 'time' : 'engine';
};

/**
 * Whether Try again first looks for Komugi's files again: after they did not load, and after its engine did not start,
 * which loads the runtime from the URLs the page found (a new install may have replaced the files since). A failed
 * search keeps them: the engine had started with them.
 */
export const looksAgain = (failure: KomugiFailure): boolean => failureReason(failure) === 'model' || failure.stage === 'init';
