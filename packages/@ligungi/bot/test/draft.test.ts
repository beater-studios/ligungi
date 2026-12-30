// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { Game, initialPosition, opposite, parseFen, reachableSquares, relativeRank, topOf, type Color, type Position, type Role } from '@ligungi/engine';
import { DEFAULT_WEIGHTS, DRAFT_STYLES, chooseMove, matesWithin, type DraftStyle } from '../src/index.ts';
import { playGame } from '../src/tuning.ts';

const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 2 ** 32;
  return seed / 2 ** 32;
};

const draft = (styles: Readonly<Record<Color, DraftStyle>>, seed: number): Position => {
  const random = seeded(seed);
  const game = new Game(initialPosition('advanced'));
  while (game.position.phase === 'draft') game.play(chooseMove(game.position, 4, { random, draft: styles[game.position.turn] }));
  return game.position;
};

const towers = (position: Position, color: Color) =>
  position.board.flatMap((tower, square) => (tower.length && tower[0]!.color === color ? [{ square, height: tower.length }] : []));

const placed = (position: Position, color: Color) => towers(position, color).reduce((sum, tower) => sum + tower.height, 0);

/** How many towers of `color` the other side could capture on its first move of play: tops reaching them with at least their height. */
const exposed = (position: Position, color: Color): number => {
  let count = 0;
  position.board.forEach((tower, from) => {
    if (topOf(tower)?.color !== opposite(color)) return;
    for (const to of reachableSquares(position, from)) {
      const target = position.board[to]!;
      if (topOf(target)?.color === color && target.length <= tower.length) count++;
    }
  });
  return count;
};

describe('draft styles', () => {
  const seeds = Array.from({ length: 12 }, (_, i) => i + 1);

  it('never stacks in the classic draft, as the computer always played', () => {
    for (const seed of seeds) {
      const position = draft({ white: DRAFT_STYLES.classic, black: DRAFT_STYLES.classic }, seed);
      for (const color of ['white', 'black'] as const) expect(towers(position, color).every((tower) => tower.height === 1)).toBe(true);
    }
  });

  it('builds towers where the style says', () => {
    for (const [style, rank] of [
      [DRAFT_STYLES.towers, 2],
      [DRAFT_STYLES.steps, 1],
    ] as const) {
      const tall = seeds.flatMap((seed) => towers(draft({ white: style, black: style }, seed), 'white').filter((tower) => tower.height > 1));
      expect(tall.length).toBeGreaterThan(seeds.length);
      const onRank = tall.filter((tower) => relativeRank(tower.square, 'white') === rank).length;
      expect(onRank / tall.length).toBeGreaterThan(0.5);
    }
  });

  it('ends the draft early as the second player when cutting, keeping pieces in hand', () => {
    for (const seed of seeds) {
      const position = draft({ white: DRAFT_STYLES.classic, black: DRAFT_STYLES.reserve }, seed);
      expect(placed(position, 'black')).toBeGreaterThanOrEqual(DRAFT_STYLES.reserve.placed[0]);
      expect(placed(position, 'black')).toBeLessThanOrEqual(DRAFT_STYLES.reserve.placed[1]);
    }
  });

  it('lets each player of a game draft with its own style', () => {
    const limits = { timeMs: Number.POSITIVE_INFINITY, maxDepth: 2, maxNodes: 200 };
    const game = playGame(
      initialPosition('advanced'),
      { white: { weights: DEFAULT_WEIGHTS, limits, draft: DRAFT_STYLES.steps }, black: { weights: DEFAULT_WEIGHTS, limits, draft: DRAFT_STYLES.classic } },
      seeded(9),
      10,
    );
    const first = game.positions[0]!;
    expect(first.phase).toBe('play');
    expect(towers(first, 'black').every((tower) => tower.height === 1)).toBe(true);
    expect(towers(first, 'white').some((tower) => tower.height > 1)).toBe(true);
  });

  it('keeps the Generals in hand in most drafts and puts the Soldiers down, as players do', () => {
    const count = (position: Position, color: Color, role: Role) =>
      position.board.flat().filter((piece) => piece.color === color && piece.role === role).length;
    const sides = seeds.flatMap((seed) => {
      const position = draft({ white: DRAFT_STYLES.react, black: DRAFT_STYLES.react }, seed);
      return (['white', 'black'] as const).map((color) => ({ general: count(position, color, 'general'), soldiers: count(position, color, 'soldier') }));
    });
    // Drawing among all drops alike, the General went down in every draft and the four Soldiers in a third.
    expect(sides.filter((side) => side.general > 0).length).toBeLessThan(sides.length / 2);
    expect(sides.reduce((sum, side) => sum + side.soldiers, 0) / sides.length).toBeGreaterThan(2);
  }, 60_000);

  // A reported game: White declared done, and the computer, with pieces in hand, declared done too, leaving White a mate
  // in one by stacking the General next to its Marshal (e3e8=), which a search for captures does not see.
  it('never ends the draft into a mate in one that a placement could stop', () => {
    const reported = parseFen('1rrtm4/1g1kl1jcj/ppnp1pssf/9/9/9/2FS(PG)(PN)1(PSN)1/2AJFJ1L1/2R1MPR2 b N2YCAKT2n2yf2a advanced dw w');
    expect(matesWithin({ ...reported, phase: 'play', draftDone: { white: true, black: true }, turn: 'white' }, 1)).toBe(true);
    for (const level of [1, 3, 5] as const) {
      for (const seed of [1, 2, 3]) {
        const random = seeded(seed);
        const game = new Game(reported);
        while (game.position.phase === 'draft') game.play(chooseMove(game.position, level, { random }));
        expect(matesWithin(game.position, 1), `level ${level}, seed ${seed}`).toBe(false);
      }
    }
  }, 60_000);

  it('answers the opponent when reacting: fewer pieces left to capture, more threats of its own', () => {
    const total = (style: DraftStyle) => {
      const sum = { open: 0, threats: 0 };
      // Few threats per draft: with fewer seeds the two styles can tie by chance.
      for (const seed of Array.from({ length: 60 }, (_, i) => i + 1)) {
        const position = draft({ white: DRAFT_STYLES.towers, black: style }, seed);
        sum.open += exposed(position, 'black');
        sum.threats += exposed(position, 'white');
      }
      return sum;
    };
    const plain = total(DRAFT_STYLES.towers);
    const reacting = total(DRAFT_STYLES.react);
    expect(reacting.open).toBeLessThan(plain.open);
    expect(reacting.threats).toBeGreaterThan(plain.threats);
    // Weighing what each placement leaves open takes a quiescence search per placement: slower than the other styles.
  }, 60_000);

  it('ends the draft with a placement, in its own range of pieces, where done comes with the last one', () => {
    for (const freeDraft of [false, true]) {
      for (const name of ['classic', 'reserve', 'react'] as const) {
        const style = DRAFT_STYLES[name];
        for (const seed of [1, 2, 3]) {
          const random = seeded(seed);
          const game = new Game(initialPosition('advanced', 'white', { doneWithLast: true, freeDraft }));
          while (game.position.phase === 'draft') game.play(chooseMove(game.position, 5, { random, draft: style }));
          for (const color of ['white', 'black'] as const) {
            const placed = game.position.board.flat().filter((piece) => piece.color === color).length;
            // One less for the first player when the second one's done cuts it short.
            expect(placed, `${name} ${color}, seed ${seed}`).toBeGreaterThanOrEqual(style.placed[0] - (freeDraft ? 0 : 1));
          }
        }
      }
    }
  }, 60_000);
});
