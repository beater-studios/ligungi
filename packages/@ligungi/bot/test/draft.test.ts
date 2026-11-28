import { describe, expect, it } from 'vitest';
import { Game, initialPosition, relativeRank, type Color, type Position } from '@ligungi/engine';
import { DEFAULT_WEIGHTS, DRAFT_STYLES, chooseMove, type DraftStyle } from '../src/index.ts';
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

describe('draft styles', () => {
  const seeds = Array.from({ length: 12 }, (_, i) => i + 1);

  it('never stacks in the classic draft, as the computer always played', () => {
    for (const seed of seeds) {
      const position = draft({ white: DRAFT_STYLES.classic, black: DRAFT_STYLES.classic }, seed);
      for (const color of ['white', 'black'] as const) expect(towers(position, color).every((tower) => tower.height === 1)).toBe(true);
    }
  });

  it('builds towers where the style says', () => {
    for (const [style, rank] of [[DRAFT_STYLES.towers, 2], [DRAFT_STYLES.steps, 1]] as const) {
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
});
