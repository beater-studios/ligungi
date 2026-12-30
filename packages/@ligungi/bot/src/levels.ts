// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  BOARD_SIZE,
  applyMove,
  fileOf,
  hasLegalMove,
  isMarshalAttacked,
  legalMoves,
  opposite,
  rankOf,
  reachableSquares,
  relativeRank,
  squareAt,
  topOf,
  type Color,
  type Move,
  type Position,
  type Role,
  type Tower,
} from '@ligungi/engine';
import { VALUE, evaluate, evaluateForSideToMove } from './eval.ts';
import { matesWithin } from './mate.ts';
import { Searcher, type Random, type SearchLimits } from './search.ts';

export type BotLevel = 1 | 2 | 3 | 4 | 5;

export const BOT_LEVELS: readonly BotLevel[] = [1, 2, 3, 4, 5];

/** Levels 4 and 5 search with alpha-beta and iterative deepening within a time budget per move. */
export const SEARCH_LIMITS: Readonly<Record<4 | 5, SearchLimits>> = {
  4: { timeMs: 800, maxDepth: 6 },
  5: { timeMs: 2500, maxDepth: 12 },
};

const MATE = 1_000_000;
const ROOT_DROP_LIMIT = 24;

type Drop = Extract<Move, { kind: 'drop' }>;

const pick = <T>(items: readonly T[], random: Random): T => items[Math.floor(random() * items.length)]!;

const shuffle = <T>(items: readonly T[], random: Random): T[] => {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
};

const FRONT_ROLES = new Set<Role>(['soldier', 'lancer', 'samurai', 'fortress']);
const BACK_ROLES = new Set<Role>(['spy', 'rider', 'tactician']);

/** How the computer builds its army in the draft. Every choice keeps some randomness, so its setups vary. */
export interface DraftStyle {
  /** Relative rank of the Marshal, on one of the three central files: 0 the back rank, 1 the middle one. */
  readonly marshalRank: 0 | 1;
  /** Declares done once it has placed between this many pieces (the Marshal included), drawn again at each turn. */
  readonly placed: readonly [number, number];
  /** Chance that a placement goes on top of an own tower rather than on an empty square. */
  readonly stack: number;
  /** Relative rank where towers are built by preference: 2 the front (towering), 1 the middle (behind the front). */
  readonly towerRank: 1 | 2;
  /** Prefers towers standing right behind a lower own tower or piece (stepping), which then guards them. */
  readonly stepping: boolean;
  /** As the second player, which ends the draft by declaring done: stops as soon as it has placed as many as the first player. */
  readonly cut: boolean;
  /**
   * How much each placement answers the opponent's: 0 ignores them; above 0 it weighs what the placement leaves open to
   * capture and what it threatens once play starts (`reaction`), against the style's other preferences.
   */
  readonly react: number;
}

/** Named styles: `classic` is the draft the computer has always played, never stacking. */
export const DRAFT_STYLES = {
  classic: { marshalRank: 0, placed: [14, 19], stack: 0, towerRank: 2, stepping: false, cut: false, react: 0 },
  towers: { marshalRank: 0, placed: [14, 19], stack: 0.4, towerRank: 2, stepping: false, cut: false, react: 0 },
  steps: { marshalRank: 0, placed: [14, 19], stack: 0.4, towerRank: 1, stepping: true, cut: false, react: 0 },
  reserve: { marshalRank: 0, placed: [10, 13], stack: 0.4, towerRank: 1, stepping: true, cut: true, react: 0 },
  react: { marshalRank: 0, placed: [14, 19], stack: 0.4, towerRank: 2, stepping: false, cut: false, react: 1 },
} as const satisfies Record<string, DraftStyle>;

export type DraftStyleName = keyof typeof DRAFT_STYLES;

const placedBy = (position: Position, color: Position['turn']): number =>
  position.board.reduce((sum, tower) => sum + tower.filter((piece) => piece.color === color).length, 0);

/** A cheap piece can stand under a tower; a valuable one goes on top, where it acts. */
const CHEAP = 230;

/**
 * How often players place each piece in the draft, per piece of the kind (Advanced games on ligungi, December 2026):
 * the Generals mostly stay in hand, the Soldiers and Fortresses mostly go down. The Marshal goes first, on its own.
 */
const ARMY: Readonly<Record<Role, number>> = {
  marshal: 0,
  general: 0.2,
  lieutenant: 0.19,
  major: 0.23,
  samurai: 0.64,
  lancer: 0.36,
  rider: 0.51,
  spy: 0.47,
  fortress: 0.77,
  soldier: 0.91,
  cannon: 0.45,
  archer: 0.3,
  musketeer: 0.33,
  tactician: 0.39,
};

/** The pieces players put on top of a tower, where their reach counts; the others mostly stand under one. */
const TOP_ROLES = new Set<Role>(['major', 'samurai', 'lancer', 'archer', 'musketeer', 'cannon']);

/**
 * No tower is built on the Marshal or the Generals: a piece on top would hide them, and the tower would make them a
 * target.
 */
const NOT_UNDER = new Set<Role>(['marshal', 'general', 'lieutenant']);

/**
 * Keeps the drops of one piece among `drops`, drawn by `ARMY` and how many of it are in hand (times `bias`): the piece is
 * chosen before the square, since drawing among drops alike made one of a kind, as the General, come out as often as all
 * four Soldiers.
 */
const byArmy = <T extends Drop>(position: Position, drops: readonly T[], random: Random, bias: (role: Role) => number = () => 1): readonly T[] => {
  const hand = position.hands[position.turn];
  const roles = [...new Set(drops.map((move) => move.role))];
  const weights = roles.map((role) => ARMY[role] * hand[role] * bias(role));
  let draw = random() * weights.reduce((sum, weight) => sum + weight, 0);
  const role = roles.find((_, index) => (draw -= weights[index]!) < 0);
  return role ? drops.filter((move) => move.role === role) : drops;
};

const stackScore = (position: Position, move: Drop, style: DraftStyle, random: Random): number => {
  const color = position.turn;
  const tower = position.board[move.to]!;
  let score = random() * 1.5;
  if (relativeRank(move.to, color) === style.towerRank) score += 3;
  if (VALUE[move.role] > CHEAP) score += 1;
  if (VALUE[topOf(tower)!.role] <= CHEAP) score += 1;
  if (style.stepping) {
    const rank = rankOf(move.to) + (color === 'white' ? 1 : -1);
    const front = rank >= 0 && rank < BOARD_SIZE ? position.board[squareAt(fileOf(move.to), rank)]! : [];
    if (front.length > 0 && front.length <= tower.length && topOf(front)!.color === color) score += 2;
  }
  return score;
};

const sideValue = (tower: Tower, color: Color): number => tower.reduce((sum, piece) => sum + (piece.color === color ? VALUE[piece.role] : 0), 0);

/** Taking a Marshal ends the game, so a tower with one is worth more than any army. */
const MARSHAL_AT_RISK = 5000;

/**
 * The best capture `color` would have once play starts, as the value it wins: each of its tops reaching an enemy tower
 * no taller than its own takes every enemy piece there, less the attacker when the other side can take it back.
 */
const bestCapture = (position: Position, color: Color): number => {
  const enemy = opposite(color);
  const reach = new Map<number, number[]>();
  const reachOf = (square: number) => {
    let squares = reach.get(square);
    if (!squares) reach.set(square, (squares = reachableSquares(position, square)));
    return squares;
  };
  // A capture leaves the attacker alone on the square (every enemy piece there goes), so any enemy top reaching it takes it back.
  const defended = (target: number) => position.board.some((tower, from) => from !== target && topOf(tower)?.color === enemy && reachOf(from).includes(target));
  let best = 0;
  position.board.forEach((tower, from) => {
    const attacker = topOf(tower);
    if (!attacker || attacker.color !== color) return;
    for (const to of reachOf(from)) {
      const target = position.board[to]!;
      const top = topOf(target);
      if (!top || top.color === color || target.length > tower.length) continue;
      if (top.role === 'marshal') {
        best = MARSHAL_AT_RISK;
        return;
      }
      const gain = sideValue(target, enemy) - (defended(to) ? VALUE[attacker.role] : 0);
      if (gain > best) best = gain;
    }
  });
  return best;
};

/** Who moves first once the draft is over, when `color` declares done now (`Position['afterDraft']`). */
const starterAfter = (position: Position, color: Color): Color => {
  const finishedFirst = position.draftDone[opposite(color)] ? opposite(color) : color;
  const starter: Record<Position['afterDraft'], Color> = {
    first: position.firstPlayer,
    second: opposite(position.firstPlayer),
    finishedFirst,
    finishedLast: opposite(finishedFirst),
  };
  return starter[position.afterDraft];
};

/**
 * What the side that moves first after the draft may win at once, at most, for the draft to be ended: the draft used to
 * end with pieces left to capture, two thirds of the `react` drafts losing 300 or more on the first moves.
 */
const EXPOSURE_LIMIT = 150;

/** The position play would start from if `color` declared done now. */
const playStart = (position: Position, color: Color): Position => ({
  ...position,
  phase: 'play',
  draftDone: { white: true, black: true },
  turn: starterAfter(position, color),
});

/**
 * Whether the opponent, moving first, would mate at once if `color` ended the draft now. The quiescence search of
 * `exposure` only sees captures, and a mate can come from a stack or a drop: a reported game ended at once with the
 * General stacking next to the Marshal. Checked once per decision to end the draft, not in `reaction`, which weighs
 * dozens of placements a turn.
 */
const matedAtStart = (position: Position, color: Color): boolean => {
  const start = playStart(position, color);
  return start.turn !== color && matesWithin(start, 1);
};

/**
 * What `color` leaves open if the draft ended with this board: what the opponent wins at once by captures (a quiescence
 * search), `Infinity` with `color`'s Marshal attacked, and 0 when `color` moves first, as it answers what is open itself.
 * A first player's done leaves the draft to the second, so it is weighed as if play started now.
 */
const exposure = (position: Position, color: Color, random: Random): number => {
  const start = playStart(position, color);
  if (start.turn === color) return 0;
  if (isMarshalAttacked(start, color)) return Infinity;
  return new Searcher({ timeMs: Infinity, maxDepth: 1 }, random).quiescence(start) - evaluateForSideToMove(start);
};

/**
 * How a placement answers the opponent's, in piece value: what it lets `color` capture once play starts, less what it
 * leaves the opponent. The first player moves first, so the opponent's captures count by half against it, who can answer
 * them before they happen; against the second player they count in full, measured by `exposure` (a quiescence search,
 * which sees what `bestCapture`'s single capture misses).
 */
const reaction = (position: Position, move: Move, color: Color, random: Random): number => {
  const after = applyMove(position, move);
  const ours = bestCapture(after, color);
  if (color === position.firstPlayer) return ours - bestCapture(after, opposite(color)) * 0.5;
  return ours - Math.min(exposure(after, color, random), MARSHAL_AT_RISK);
};

/** At most this many placements are weighed against the opponent's, drawn at random, to keep each choice quick. */
const REACTION_SAMPLE = 40;

/** A random placement among `moves`, or with `style.react`, the one that best answers the opponent's (with some randomness). */
const choose = (position: Position, moves: readonly Move[], random: Random, style: DraftStyle): Move | undefined => {
  if (style.react <= 0 || moves.length <= 1) return moves.length ? pick(moves, random) : undefined;
  let best: Move | undefined;
  let bestScore = -Infinity;
  for (const move of shuffle(moves, random).slice(0, REACTION_SAMPLE)) {
    const score = (style.react * reaction(position, move, position.turn, random)) / 100 + random() * 1.5;
    if (score > bestScore) [best, bestScore] = [move, score];
  }
  return best;
};

/** A placement in the style, once the Marshal is down. */
const placement = (position: Position, drops: readonly Drop[], random: Random, style: DraftStyle): Move | undefined => {
  const color = position.turn;
  if (style.stack > 0 && random() < style.stack) {
    // Towers grow on cheap pieces: not on the Generals, nor on the pieces that act from the top.
    const stacks = drops.filter((m) => {
      const top = topOf(position.board[m.to]!)?.role;
      return top !== undefined && !NOT_UNDER.has(top) && !TOP_ROLES.has(top);
    });
    // With nothing to build on where towers go, a cheap piece starts one there.
    if (!stacks.some((m) => relativeRank(m.to, color) === style.towerRank)) {
      const bases = drops.filter((m) => position.board[m.to]!.length === 0 && relativeRank(m.to, color) === style.towerRank && VALUE[m.role] <= CHEAP);
      if (bases.length) return choose(position, byArmy(position, bases, random), random, style)!;
    }
    let best: Move | undefined;
    let bestScore = -Infinity;
    for (const move of byArmy(position, stacks, random, (role) => (TOP_ROLES.has(role) ? 3 : 1))) {
      const score = stackScore(position, move, style, random) + (style.react > 0 ? (style.react * reaction(position, move, color, random)) / 100 : 0);
      if (score > bestScore) [best, bestScore] = [move, score];
    }
    if (best) return best;
  }
  const flat = drops.filter((m) => position.board[m.to]!.length === 0);
  const candidates = byArmy(position, flat.length ? flat : drops, random);
  const preferredRank = (role: Role) => (FRONT_ROLES.has(role) ? 2 : BACK_ROLES.has(role) ? 0 : 1);
  const fitting = candidates.filter((m) => relativeRank(m.to, color) === preferredRank(m.role));
  return choose(position, fitting.length ? fitting : candidates, random, style);
};

/** Placements weighed when the draft cannot end yet, to close what is left open (drawn at random, to keep it quick). */
const REPAIR_SAMPLE = 30;

/** What `color` leaves open if the draft ended with this board (`exposure`), and whether it would be mated at once. */
const openAtStart = (position: Position, color: Color, random: Random): { readonly open: number; readonly mated: boolean } => {
  const mated = matedAtStart(position, color);
  return { open: mated ? Infinity : exposure(position, color, random), mated };
};

/** The placement that leaves the least open, of those that leave less than `open`. */
const closing = (
  position: Position,
  drops: readonly Drop[],
  { open, mated }: { readonly open: number; readonly mated: boolean },
  random: Random,
  style: DraftStyle,
): { readonly move: Move; readonly left: number } | undefined => {
  const color = position.turn;
  let best: { readonly move: Move; readonly left: number } | undefined;
  // A style that never stacks keeps to empty squares here too, unless only a stack stops a mate.
  const repairs = style.stack > 0 || mated ? drops : drops.filter((m) => position.board[m.to]!.length === 0);
  // A lost Marshal is worth weighing every placement for, until one leaves little open; anything less, a sample.
  const tried = shuffle(repairs, random);
  for (const move of open === Infinity ? tried : tried.slice(0, REPAIR_SAMPLE)) {
    const after = applyMove(position, move);
    const left = mated && matedAtStart(after, color) ? Infinity : exposure(after, color, random);
    if (left < (best?.left ?? open)) best = { move, left };
    if (open === Infinity && best && best.left <= EXPOSURE_LIMIT) break;
  }
  return best;
};

/**
 * The placement `move`, or the one that ends the draft with it, in the drafts where done comes with the last placement
 * (`Position.doneWithLast`): the army is judged as it stands once the piece is down, by the rules of `draftMove`.
 */
const lastPlacement = (position: Position, moves: readonly Move[], drops: readonly Drop[], move: Move, random: Random, style: DraftStyle): Move => {
  const color = position.turn;
  const ending = (placed: Move) =>
    moves.find((m) => m.kind === 'drop' && m.done && placed.kind === 'drop' && m.role === placed.role && m.to === placed.to) ?? placed;
  const state = openAtStart(applyMove(position, move), color, random);
  if (state.open <= EXPOSURE_LIMIT) return ending(move);
  const best = closing(position, drops, state, random, style);
  if (!best) return ending(move);
  return best.left <= EXPOSURE_LIMIT ? ending(best.move) : best.move;
};

const draftMove = (position: Position, moves: readonly Move[], random: Random, draftStyle: DraftStyle): Move => {
  const color = position.turn;
  const hand = position.hands[color];
  const drops = moves.filter((move): move is Drop => move.kind === 'drop' && !move.done);
  const second = color !== position.firstPlayer;
  // The second player's towers stand a rank back: at the front they are in reach of the first player's tall pieces,
  // who moves first.
  const style: DraftStyle = second && draftStyle.towerRank === 2 ? { ...draftStyle, towerRank: 1 } : draftStyle;
  if (hand.marshal > 0) {
    const central = drops.filter((m) => relativeRank(m.to, color) === style.marshalRank && Math.abs(fileOf(m.to) - 4) <= 1);
    return pick(central.length ? central : drops, random);
  }
  // With done as a move of its own, the pieces already down; with done on the last placement, that one counts too.
  const placed = placedBy(position, color) + (position.doneWithLast ? 1 : 0);
  const done = moves.find((move) => move.kind === 'done');
  const [least, most] = style.placed;
  const ready = placed >= least + Math.floor(random() * (most - least + 1));
  const cutting = style.cut && second && placed >= least && placed >= placedBy(position, position.firstPlayer);
  if (done && (ready || cutting)) {
    // With pieces left to place, done waits until nothing is left open, and the next placement closes what it can. When
    // no placement closes anything, more pieces would only be more targets: the draft ends.
    if (drops.length === 0) return done;
    const state = openAtStart(position, color, random);
    if (state.open <= EXPOSURE_LIMIT) return done;
    return closing(position, drops, state, random, style)?.move ?? done;
  }
  const move = placement(position, drops, random, style) ?? done ?? moves[0]!;
  // The placement that empties the hand has no done of its own: it ends the draft anyway.
  const canEnd = moves.some((m) => m.kind === 'drop' && m.done);
  return canEnd && (ready || cutting) ? lastPlacement(position, moves, drops, move, random, style) : move;
};

/**
 * A move that wins at once: the opponent's Marshal attacked and no safe move left. Every move is tried, drops included:
 * levels 2 and 3 weigh only some of the drops, and a mate that only a drop gives was missed four times out of five.
 */
const winningMove = (position: Position, moves: readonly Move[]): Move | undefined => {
  const enemy = opposite(position.turn);
  return moves.find((move) => {
    const after = applyMove(position, move);
    return isMarshalAttacked(after, enemy) && !hasLegalMove(after);
  });
};

const limitDrops = (moves: readonly Move[], random: Random, limit: number): Move[] => {
  const drops = moves.filter((m) => m.kind === 'drop');
  const others = moves.filter((m) => m.kind !== 'drop');
  return drops.length <= limit ? [...moves] : [...others, ...shuffle(drops, random).slice(0, limit)];
};

const captureFirst = (moves: readonly Move[]): Move[] =>
  [...moves].sort((a, b) => Number(b.kind === 'move' && b.action === 'capture') - Number(a.kind === 'move' && a.action === 'capture'));

const greedy = (position: Position, moves: readonly Move[], random: Random): Move => {
  const color = position.turn;
  let best = moves[0]!;
  let bestScore = -Infinity;
  for (const move of limitDrops(moves, random, ROOT_DROP_LIMIT)) {
    const after = applyMove(position, move);
    const score = !hasLegalMove(after) ? MATE : evaluate(after, color) + random() * 20;
    if (score > bestScore) {
      bestScore = score;
      best = move;
    }
  }
  return best;
};

const search = (position: Position, moves: readonly Move[], random: Random): Move => {
  const color = position.turn;
  let best = moves[0]!;
  let alpha = -Infinity;
  for (const move of captureFirst(limitDrops(moves, random, ROOT_DROP_LIMIT))) {
    const after = applyMove(position, move);
    const replies = legalMoves(after);
    if (replies.length === 0) return move;
    const boardReplies = replies.filter((r) => r.kind !== 'drop');
    let worst = Infinity;
    for (const reply of captureFirst(boardReplies.length ? boardReplies : replies)) {
      const leaf = applyMove(after, reply);
      let score = evaluate(leaf, color);
      if (isMarshalAttacked(leaf, color)) score -= 150;
      if (score < worst) worst = score;
      if (worst <= alpha) break;
    }
    const score = worst + random() * 10;
    if (score > alpha) {
      alpha = score;
      best = move;
    }
  }
  return best;
};

export interface ChooseOptions {
  readonly random?: Random;
  /** Overrides the search budget of levels 4 and 5 (tests). */
  readonly limits?: SearchLimits;
  /** Repetition keys (`repetitionKey`) of the earlier positions of the game, so levels 4 and 5 avoid repeating. */
  readonly history?: readonly string[];
  /**
   * How to play the draft: by default `react` for levels 4 and 5, which beat `towers` (+56 Elo over 400 games), itself +51
   * over `classic`; `classic` below.
   */
  readonly draft?: DraftStyle;
}

/** Picks a move for the side to move. Throws when there is none. */
export const chooseMove = (position: Position, level: BotLevel, options: ChooseOptions = {}): Move => {
  const random = options.random ?? Math.random;
  const moves = legalMoves(position);
  if (moves.length === 0) throw new Error('No legal moves');
  if (position.phase === 'draft') return draftMove(position, moves, random, options.draft ?? (level >= 4 ? DRAFT_STYLES.react : DRAFT_STYLES.classic));
  const top = moves.find((m) => m.kind === 'move' && topOf(position.board[m.to]!)?.role === 'marshal');
  if (top) return top;
  if (level === 1) return pick(moves, random);
  const win = winningMove(position, moves);
  if (win) return win;
  if (level === 2) return greedy(position, moves, random);
  if (level === 3) return search(position, moves, random);
  return new Searcher(options.limits ?? SEARCH_LIMITS[level], random).choose(position, options.history).move;
};
