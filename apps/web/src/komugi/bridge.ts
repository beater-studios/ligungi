// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

// Translation between ligungi and Komugi (@komugi-ai/engine): positions, game histories and replies.
// Komugi numbers squares rank-file from Black's side and indexes piece types in `ROLES` order; its
// `canonicalMove` writes a move in ligungi's terms, so moves are matched on that text. In the draft
// Komugi attaches 終 to a placement, where ligungi spends a separate turn on `done`.

import {
  COLORS,
  ROLES,
  applyMove,
  fileOf,
  handSize,
  initialPosition,
  legalMoves,
  rankOf,
  toFen,
  type Color,
  type Move,
  type Position,
  type Role,
  type Square,
} from '@ligungi/engine';
import {
  ADVANCED_POSITION,
  Game,
  MODE_ADVANCED,
  RepetitionRule,
  boardFromFen,
  boardToFen,
  buildPosition,
  buildSan,
  canonicalFen,
  canonicalMove,
  generateRecords,
} from '@komugi-ai/engine/rules';
import type { Board, RulesProfile } from '@komugi-ai/engine/rules';

export const KOMUGI_RULES = 'ligungi' satisfies RulesProfile;

/** Advanced, White first, rulebook draft and betrayal: what Komugi's history replay and draft protocol assume. */
export type KomugiPosition = Position & {
  readonly mode: 'advanced';
  readonly firstPlayer: 'white';
  readonly freeDraft: false;
  readonly doneWithLast: false;
  readonly fullDraft: false;
  readonly afterDraft: 'first';
  readonly partialBetrayal: false;
};

export const komugiPlays = (position: Position): position is KomugiPosition =>
  position.mode === 'advanced' &&
  position.firstPlayer === 'white' &&
  !position.freeDraft &&
  !position.doneWithLast &&
  !position.fullDraft &&
  position.afterDraft === 'first' &&
  !position.partialBetrayal;

/**
 * Whether Komugi can play a game from this start, whichever side it takes. Komugi has no stand-alone `done`, only a
 * 終 placement, so in the draft every side must have a piece to place unless it is done. A position set up with an
 * empty hand (only `done` left to play) would leave Komugi unable to move. The side to move must still be drafting: a
 * game never gives the turn to a side that is done, and Komugi's position cannot express it. Last, Komugi's own
 * position must accept it: a set-up position can break a rule Komugi checks there, such as a piece outside its side's
 * draft area.
 */
export const komugiCanStart = (position: Position): position is KomugiPosition =>
  komugiPlays(position) &&
  (position.phase !== 'draft' ||
    (!position.draftDone[position.turn] && COLORS.every((side) => handSize(position.hands[side]) > 0 || position.draftDone[side]))) &&
  komugiAccepts(position);

/** Not a Komugi position; moves that do not lead to the position; a reply naming no move; a reply with no legal ligungi move. */
export type KomugiBridgeErrorCode = 'unsupported-position' | 'history-mismatch' | 'unknown-reply' | 'illegal-reply';

export class KomugiBridgeError extends Error {
  readonly code: KomugiBridgeErrorCode;
  constructor(code: KomugiBridgeErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

const fail = (code: KomugiBridgeErrorCode, message: string): never => {
  throw new KomugiBridgeError(code, message);
};

/** Komugi's 0-based `[rank, file]`: rank 0 is Black's back rank, file 0 is White's right. */
export const toKomugiSquare = (square: Square): readonly [rank: number, file: number] => [8 - rankOf(square), 8 - fileOf(square)];
export const fromKomugiSquare = (rank: number, file: number): Square => (8 - rank) * 9 + (8 - file);

const COLOR: Readonly<Record<Color, number>> = { white: 0, black: 1 };
const DONE = '+done';
const piece = (role: Role, color: Color) => ({ piece: ROLES.indexOf(role), color: COLOR[color] });

/** The move number matters only with a history, and `komugiSearchInput` then takes the FEN from Komugi's replay. */
export const komugiFen = (position: KomugiPosition, moveNumber = 1): string => {
  if (!komugiPlays(position)) fail('unsupported-position', 'Komugi plays only Advanced games with White first and the rulebook draft');
  const { board, hands, phase, draftDone } = position;
  const cells = Array.from({ length: 9 }, (_, rank) =>
    Array.from({ length: 9 }, (_, file) => (board[fromKomugiSquare(rank, file)] ?? []).map((p) => piece(p.role, p.color))),
  );
  const hand = (['white', 'black'] as const).flatMap((color) =>
    ROLES.filter((role) => hands[color][role] > 0).map((role) => ({ ...piece(role, color), count: hands[color][role] })),
  );
  const drafting = { w: phase === 'draft' && !draftDone.white, b: phase === 'draft' && !draftDone.black };
  return buildPosition({ cells, hand, turn: COLOR[position.turn], mode: MODE_ADVANCED, drafting, moveNumber });
};

const komugiAccepts = (position: KomugiPosition): boolean => {
  try {
    komugiFen(position);
    return true;
  } catch {
    return false;
  }
};

const squareText = (square: Square): string =>
  toKomugiSquare(square)
    .map((n) => n + 1)
    .join('-');

/** `canonicalMove`'s text without its `+done`: betrayed tiers are 1-based, after `^`. */
const canonicalOf = (move: Exclude<Move, { kind: 'done' }>): string => {
  const betray = move.betray?.length
    ? `^${[...move.betray]
        .sort((a, b) => a - b)
        .map((level) => level + 1)
        .join('')}`
    : '';
  return move.kind === 'drop' ? `D:${move.role}@${squareText(move.to)}${betray}` : `M:${squareText(move.from)}>${squareText(move.to)}:${move.action}${betray}`;
};

/** A game replayed in Komugi: its SAN history from `start` (the Advanced start when absent), and where it ends. */
type KomugiReplay = { readonly history: string[]; readonly board: Board; readonly start?: string };

/** Where a game starts: its ligungi position, and its Komugi FEN unless it is the Advanced start (Komugi's default). */
type GameStart = { readonly position: Position; readonly fen?: string };

const ADVANCED_START: GameStart = { position: initialPosition('advanced', 'white') };

/**
 * A Komugi game from `start` that records the SAN of each move it plays, given as `canonicalMove` text. A move it
 * cannot play ends the replay: one Komugi does not have, or any move once the game is over by Komugi's rules.
 */
const komugiRecorder = (start: string) => {
  const game = new Game(boardFromFen(start), RepetitionRule.FULL, 1, KOMUGI_RULES);
  const history: string[] = [];
  const played = (text: string): boolean => {
    const record = generateRecords(game.board, KOMUGI_RULES).find((r) => canonicalMove(r.struct) === text);
    if (!record) return false;
    const san = buildSan(game.board, record.struct);
    try {
      // The move is legal here, so play() refuses it only because the game is over (it throws, from engine 0.2.0). The
      // engine itself searches such a history's position without the history, and so does the bridge.
      game.play(record.id);
    } catch {
      return false;
    }
    history.push(san);
    return true;
  };
  return { game, history, played };
};

// The game rewritten in Komugi's draft protocol and replayed: each side's placements in order, alternating
// while both draft, with 終 on the last placement of a side that finished (by `done` or an empty hand).
// That reaches the same position, except for a draft Black ended right after a White placement: Komugi
// finishes Black with a placement, so it cannot leave White a piece ahead.
const komugiHistory = (moves: readonly Move[], from: GameStart): KomugiReplay | null => {
  const drops: Record<Color, Extract<Move, { kind: 'drop' }>[]> = { white: [], black: [] };
  const finished = { white: false, black: false };
  const play: Move[] = [];
  let position = from.position;
  for (const move of moves) {
    if (position.phase === 'play') play.push(move);
    else if (move.kind === 'move') return null;
    else if (move.kind === 'drop') drops[position.turn].push(move);
    if (position.phase === 'draft' && (move.kind === 'done' || handSize(position.hands[position.turn]) === 1)) finished[position.turn] = true;
    position = applyMove(position, move);
  }
  const { game, history, played } = komugiRecorder(from.fen ?? ADVANCED_POSITION);
  const queued = { white: 0, black: 0 };
  while (queued.white < drops.white.length || queued.black < drops.black.length) {
    const color: Color = game.board.turn === 0 ? 'white' : 'black';
    const drop = drops[color][queued[color]++];
    const last = queued[color] === drops[color].length && finished[color];
    if ((color === 'white' ? game.board.draftW : game.board.draftB) === 0 || !drop || !played(canonicalOf(drop) + (last ? DONE : ''))) return null;
  }
  for (const move of play) if (move.kind === 'done' || !played(canonicalOf(move))) return null;
  return { history, board: game.board, ...(from.fen === undefined ? {} : { start: from.fen }) };
};

// Where the rewrite may start: the game's start, then the position right after each `done` of the draft. The later
// ones are for a draft with a `done` Komugi cannot attach to a placement: Black's right after a White placement
// (Komugi finishes Black with a placement, so it cannot leave White a piece ahead), or one with no placement of its
// side since a set-up start. After the draft-ending `done`, the history is only the play phase; repetition counts only
// there, so it keeps all of it. Komugi counts the network's turn input from the start it is given, though, which is
// why the game's own start comes first: from a later start, that input leaves out the placements before it.
const historyStarts = (moves: readonly Move[], from: GameStart): { readonly from: GameStart; readonly offset: number }[] => {
  const starts = [{ from, offset: 0 }];
  let position = from.position;
  for (let index = 0; index < moves.length && position.phase === 'draft';) {
    const move = moves[index++]!;
    position = applyMove(position, move);
    if (move.kind !== 'done' || !komugiPlays(position)) continue;
    try {
      starts.push({ from: { position, fen: komugiFen(position) }, offset: index });
    } catch {} // A position Komugi cannot express gives no start.
  }
  return starts;
};

/**
 * `start`, when present, is the Komugi FEN the history starts from (a set-up position, or the position right after a
 * `done` Komugi cannot attach to a placement); otherwise it starts from the Advanced start. The history is null when
 * the moves were not given, or when Komugi cannot replay them.
 */
export type KomugiSearchInput = { readonly fen: string; readonly history: string[] | null; readonly start?: string };

const withoutMoveNumber = (fen: string): string => canonicalFen(fen).replace(/ \d+$/, '');
const bare = (san: string): string => san.replace(/[=#]+$/, '');

/** `moves`, the game from `start` (the Advanced start when absent), give the search its history. */
export const komugiSearchInput = (position: KomugiPosition, moves?: readonly Move[], start: Position = ADVANCED_START.position): KomugiSearchInput => {
  const fen = komugiFen(position);
  if (moves === undefined) return { fen, history: null };
  if (!komugiPlays(start)) return fail('unsupported-position', 'Komugi plays only Advanced games with White first and the rulebook draft');
  const from: GameStart = toFen(start) === toFen(ADVANCED_START.position) ? ADVANCED_START : { position: start, fen: komugiFen(start) };
  let reached: string | null = null;
  try {
    reached = toFen(moves.reduce(applyMove, from.position));
  } catch {} // A move that cannot be played (applyMove does not check) fails the check below.
  if (reached !== toFen(position)) fail('history-mismatch', 'The moves do not lead from the start to the position');
  const reaches = (replay: KomugiReplay | null): replay is KomugiReplay =>
    replay !== null && withoutMoveNumber(boardToFen(replay.board)) === withoutMoveNumber(fen);
  for (const { from: begin, offset } of historyStarts(moves, from)) {
    const komugi = komugiHistory(moves.slice(offset), begin);
    if (reaches(komugi)) return { fen: boardToFen(komugi.board), history: komugi.history, ...(komugi.start === undefined ? {} : { start: komugi.start }) };
  }
  return { fen, history: null };
};

/** An action id, a SAN, or both (then they must agree). */
export type KomugiReply = { readonly action: number; readonly san?: string } | { readonly action?: number; readonly san: string };

/** Moves to play now (one, or a placement then `done`), and whether `done` is owed at the side's next turn instead. */
export type KomugiReplyMoves = { readonly moves: readonly Move[]; readonly doneNextTurn: boolean };

/** Prepares both engines' legal moves once, for many replies. `legal`, when given, must be `legalMoves(position)`. */
export const komugiReplyMapper = (position: KomugiPosition, legal: readonly Move[] = legalMoves(position)): ((reply: KomugiReply) => KomugiReplyMoves) => {
  const board = boardFromFen(komugiFen(position));
  const structs = new Map(generateRecords(board, KOMUGI_RULES).map((r) => [r.id, r.struct]));
  const byCanonical = new Map(legal.flatMap((move) => (move.kind === 'done' ? [] : [[canonicalOf(move), move] as const])));
  let sans: Map<string, number> | undefined;
  return ({ action: given, san }) => {
    // Only a missing action defers to the SAN; any action given, -1 included, must agree with it.
    let action = given;
    if (san !== undefined) {
      // Without check marks (= and #), reversed so that the first move with a SAN keeps it.
      sans ??= new Map([...structs].reverse().map(([id, struct]) => [bare(buildSan(board, struct)), id]));
      const fromSan = sans.get(bare(san)) ?? fail('unknown-reply', `SAN ${san} names no legal Komugi move here`);
      if (action !== undefined && action !== fromSan) fail('unknown-reply', `SAN ${san} is action ${fromSan}, not ${action}`);
      action = fromSan;
    }
    const canonical = canonicalMove(
      (action === undefined ? undefined : structs.get(action)) ?? fail('illegal-reply', `Action ${action} is not a legal Komugi move here`),
    );
    const finish = canonical.endsWith(DONE);
    const move = byCanonical.get(finish ? canonical.slice(0, -DONE.length) : canonical) ?? fail('illegal-reply', `${canonical} has no legal ligungi move`);
    const after = finish ? applyMove(position, move) : null;
    // With the last piece of the hand, ligungi declares done by itself.
    if (!after || after.phase === 'play' || after.draftDone[position.turn]) return { moves: [move], doneNextTurn: false };
    if (after.turn !== position.turn) return { moves: [move], doneNextTurn: true };
    return {
      moves: [move, pendingDone(after, position.turn) ?? fail('illegal-reply', `${canonical}: done is not legal after the placement`)],
      doneNextTurn: false,
    };
  };
};

export const komugiReplyToLigungi = (position: KomugiPosition, reply: KomugiReply): KomugiReplyMoves => komugiReplyMapper(position)(reply);

/** Komugi's action for a move of the play phase from `position`, to find it among a search's root moves; `null` when it has none. */
export const komugiActionOf = (position: KomugiPosition, move: Move): number | null => {
  if (move.kind === 'done' || position.phase !== 'play') return null;
  const text = canonicalOf(move);
  return generateRecords(boardFromFen(komugiFen(position)), KOMUGI_RULES).find((record) => canonicalMove(record.struct) === text)?.id ?? null;
};

/**
 * The line Komugi expects from here (its `pv`, in SAN) as ligungi moves, at most `max` of them. A 終 placement whose
 * `done` waits for the side's next turn plays it there. The line is cut at the first move ligungi cannot follow.
 */
export const komugiLineToLigungi = (position: KomugiPosition, sans: readonly string[], max = 4): readonly Move[] => {
  const line: Move[] = [];
  const owed: Record<Color, boolean> = { white: false, black: false };
  let at: Position = position;
  const play = (move: Move) => {
    at = applyMove(at, move);
    line.push(move);
  };
  try {
    for (const san of sans) {
      while (owed[at.turn]) {
        const side = at.turn;
        owed[side] = false;
        const done = pendingDone(at, side);
        if (done) play(done);
      }
      if (line.length >= max || !komugiPlays(at)) break;
      const side = at.turn;
      const { moves, doneNextTurn } = komugiReplyMapper(at)({ san });
      for (const move of moves) play(move);
      owed[side] = doneNextTurn;
    }
  } catch {}
  return line.slice(0, max);
};

/** The `done` owed after a reply with `doneNextTurn`, if it is legal now; null when the draft ended meanwhile. */
export const pendingDone = (position: Position, side: Color): Move | null =>
  position.phase === 'draft' && position.turn === side && !position.draftDone[side]
    ? (legalMoves(position).find((move) => move.kind === 'done') ?? null)
    : null;
