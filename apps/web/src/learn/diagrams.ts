// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { pieceName, type PieceNames } from '@ligungi/board';
import { ROLES, emptyBoard, emptyHand, reachableSquares, squareAt, type Position, type Role, type Square } from '@ligungi/engine';
import { squareText } from '../blind/blind.ts';
import { listText, type Messages } from '../i18n/index.ts';

export const CENTER = squareAt(4, 4);
export const TIERS = [1, 2, 3] as const;
export type Tier = (typeof TIERS)[number];

/** A piece alone on the center of an empty board, as the movement diagrams show it. */
const alone = (role: Role, tier: Tier): Position => {
  const board = emptyBoard();
  board[CENTER] = [...Array.from({ length: tier - 1 }, () => ({ role: 'soldier' as const, color: 'white' as const })), { role, color: 'white' }];
  return {
    mode: 'advanced',
    phase: 'play',
    board,
    hands: { white: emptyHand(), black: emptyHand() },
    turn: 'white',
    firstPlayer: 'white',
    freeDraft: false,
    doneWithLast: false,
    fullDraft: false,
    afterDraft: 'first',
    partialBetrayal: false,
    draftDone: { white: true, black: true },
  };
};

export interface Diagram {
  /** The piece alone on the center, to draw. */
  readonly position: Position;
  /** Each square the piece reaches, with the lowest tier that reaches it (`tier-1`, `tier-2`, `tier-3`), like the rulebook diagrams. */
  readonly marks: ReadonlyMap<Square, string>;
}

const diagram = (role: Role): Diagram => {
  const marks = new Map<Square, string>();
  for (const tier of [3, 2, 1] as const) for (const square of reachableSquares(alone(role, tier), CENTER)) marks.set(square, `tier-${tier}`);
  return { position: alone(role, 1), marks };
};

export const DIAGRAMS = Object.fromEntries(ROLES.map((role) => [role, diagram(role)])) as Record<Role, Diagram>;

/** The squares a piece reaches at `tier`, those of the tiers below included. */
export const reachAt = (role: Role, tier: Tier): Square[] =>
  [...DIAGRAMS[role].marks].filter(([, mark]) => Number(mark.slice(5)) <= tier).map(([square]) => square);

/** A diagram in words, tier by tier up to `upTo`: the squares the piece reaches from the center. */
export const diagramText = (t: Messages, names: PieceNames, role: Role, upTo: Tier = 3): string => {
  const { marks } = DIAGRAMS[role];
  const parts = TIERS.filter((tier) => tier <= upTo)
    .map((tier) => [...marks].filter(([, mark]) => mark === `tier-${tier}`).map(([square]) => squareText(square)))
    .map((squares, index) => (squares.length ? t.blind.diagramTier(index + 1, listText(t, squares)) : ''))
    .filter(Boolean);
  return t.blind.diagram(pieceName(role, names), squareText(CENTER), parts.join(' '));
};
