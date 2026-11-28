import { BOARD_SIZE, applyMove, fileOf, isMarshalAttacked, legalMoves, rankOf, relativeRank, squareAt, topOf, type Move, type Position, type Role } from '@ligungi/engine';
import { VALUE, evaluate } from './eval.ts';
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
}

/** Named styles: `classic` is the draft the computer has always played, never stacking. */
export const DRAFT_STYLES = {
  classic: { marshalRank: 0, placed: [14, 19], stack: 0, towerRank: 2, stepping: false, cut: false },
  towers: { marshalRank: 0, placed: [14, 19], stack: 0.4, towerRank: 2, stepping: false, cut: false },
  steps: { marshalRank: 0, placed: [14, 19], stack: 0.4, towerRank: 1, stepping: true, cut: false },
  reserve: { marshalRank: 0, placed: [10, 13], stack: 0.4, towerRank: 1, stepping: true, cut: true },
} as const satisfies Record<string, DraftStyle>;

export type DraftStyleName = keyof typeof DRAFT_STYLES;

const placedBy = (position: Position, color: Position['turn']): number =>
  position.board.reduce((sum, tower) => sum + tower.filter((piece) => piece.color === color).length, 0);

/** A cheap piece can stand under a tower; a valuable one goes on top, where it acts. */
const CHEAP = 230;

const stackScore = (position: Position, move: Extract<Move, { kind: 'drop' }>, style: DraftStyle, random: Random): number => {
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

const draftMove = (position: Position, moves: readonly Move[], random: Random, style: DraftStyle): Move => {
  const color = position.turn;
  const hand = position.hands[color];
  const drops = moves.filter((move): move is Extract<Move, { kind: 'drop' }> => move.kind === 'drop');
  if (hand.marshal > 0) {
    const central = drops.filter((m) => relativeRank(m.to, color) === style.marshalRank && Math.abs(fileOf(m.to) - 4) <= 1);
    return pick(central.length ? central : drops, random);
  }
  const placed = placedBy(position, color);
  const done = moves.find((move) => move.kind === 'done');
  const [least, most] = style.placed;
  if (done && placed >= least + Math.floor(random() * (most - least + 1))) return done;
  const second = color !== position.firstPlayer;
  if (done && style.cut && second && placed >= least && placed >= placedBy(position, position.firstPlayer)) return done;
  if (style.stack > 0 && random() < style.stack) {
    const stacks = drops.filter((m) => position.board[m.to]!.length > 0);
    // With nothing to build on where towers go, a cheap piece starts one there.
    if (!stacks.some((m) => relativeRank(m.to, color) === style.towerRank)) {
      const bases = drops.filter((m) => position.board[m.to]!.length === 0 && relativeRank(m.to, color) === style.towerRank && VALUE[m.role] <= CHEAP);
      if (bases.length) return pick(bases, random);
    }
    let best: Move | undefined;
    let bestScore = -Infinity;
    for (const move of stacks) {
      const score = stackScore(position, move, style, random);
      if (score > bestScore) [best, bestScore] = [move, score];
    }
    if (best) return best;
  }
  const flat = drops.filter((m) => position.board[m.to]!.length === 0);
  const candidates = flat.length ? flat : drops;
  const preferredRank = (role: Role) => (FRONT_ROLES.has(role) ? 2 : BACK_ROLES.has(role) ? 0 : 1);
  const fitting = candidates.filter((m) => relativeRank(m.to, color) === preferredRank(m.role));
  return pick(fitting.length ? fitting : candidates, random) ?? done ?? moves[0]!;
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
    const score = legalMoves(after).length === 0 ? MATE : evaluate(after, color) + random() * 20;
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
  /** How to play the draft: by default `towers` for levels 4 and 5, which beat `classic` (+51 Elo over 400 games), and `classic` below. */
  readonly draft?: DraftStyle;
}

/** Picks a move for the side to move. Throws when there is none. */
export const chooseMove = (position: Position, level: BotLevel, options: ChooseOptions = {}): Move => {
  const random = options.random ?? Math.random;
  const moves = legalMoves(position);
  if (moves.length === 0) throw new Error('No legal moves');
  if (position.phase === 'draft') return draftMove(position, moves, random, options.draft ?? (level >= 4 ? DRAFT_STYLES.towers : DRAFT_STYLES.classic));
  const top = moves.find((m) => m.kind === 'move' && topOf(position.board[m.to]!)?.role === 'marshal');
  if (top) return top;
  if (level === 1) return pick(moves, random);
  if (level === 2) return greedy(position, moves, random);
  if (level === 3) return search(position, moves, random);
  return new Searcher(options.limits ?? SEARCH_LIMITS[level], random).choose(position, options.history).move;
};
