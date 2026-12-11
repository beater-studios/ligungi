// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

export const COLORS = ['white', 'black'] as const;
export type Color = (typeof COLORS)[number];

export const ROLES = [
  'marshal',
  'general',
  'lieutenant',
  'major',
  'samurai',
  'lancer',
  'rider',
  'spy',
  'fortress',
  'soldier',
  'cannon',
  'archer',
  'musketeer',
  'tactician',
] as const;
export type Role = (typeof ROLES)[number];

export interface Piece {
  readonly role: Role;
  readonly color: Color;
}

/** Pieces from bottom to top. */
export type Tower = readonly Piece[];

/** 0..80, `rank * 9 + file`. File 0 is White's left, rank 0 is White's back rank. */
export type Square = number;

export type Hand = Readonly<Record<Role, number>>;

export const MODES = ['intro', 'beginner', 'intermediate', 'advanced'] as const;
export type Mode = (typeof MODES)[number];

export type Phase = 'draft' | 'play';

/**
 * Who makes the first move once a draft is over: the player who placed first (the rulebook), the one who placed
 * second, or the one who finished their draft first or last (declared done, or placed every piece). Under the
 * rulebook's cut, a second player who declares before the first has finished first. Platform options for casual games.
 */
export const AFTER_DRAFT = ['first', 'second', 'finishedFirst', 'finishedLast'] as const;
export type AfterDraft = (typeof AFTER_DRAFT)[number];

export interface Position {
  readonly mode: Mode;
  readonly phase: Phase;
  readonly board: readonly Tower[];
  readonly hands: Readonly<Record<Color, Hand>>;
  readonly turn: Color;
  /**
   * Who places first in the draft and moves first in play. The platform always starts with White (docs/rules.md, section
   * 11); Black is kept so games recorded with the rulebook's draw (p.6), and older games of the site, still replay.
   */
  readonly firstPlayer: Color;
  /**
   * Draft rule. `false` (rulebook): the draft ends as soon as the second player declares done.
   * `true` (platform option for casual games): it ends only when both players have declared done.
   */
  readonly freeDraft: boolean;
  /**
   * How done is declared in the draft. `false` (rulebook, as the platform reads it): on a turn of its own, instead of
   * a placement. `true` (platform option for casual games, as gungi.io plays it): together with a placement, as one
   * turn (a drop with `done`), and never on its own.
   */
  readonly doneWithLast: boolean;
  /**
   * Full draft (platform option for casual games): both players place every piece, nobody declares done, and the draft
   * ends once both hands are empty, so drops play no part in the game.
   */
  readonly fullDraft: boolean;
  /** Who moves first once the draft is over; `first` in the rulebook. */
  readonly afterDraft: AfterDraft;
  /**
   * Partial betrayal (platform option for casual games): the Tactician may swap any of the enemy pieces of the tower
   * it lands on, instead of all of them or none (the rulebook's all or nothing, docs/rules.md section 6).
   */
  readonly partialBetrayal: boolean;
  readonly draftDone: Readonly<Record<Color, boolean>>;
}

export type BoardAction = 'move' | 'stack' | 'capture';

/**
 * `betray` lists the levels (0-based, bottom first) of the destination tower, as it was before the
 * tactician landed, whose enemy pieces are swapped for same-role pieces from the mover's hand.
 */
export type Move =
  | {
      readonly kind: 'move';
      readonly from: Square;
      readonly to: Square;
      readonly action: BoardAction;
      readonly betray?: readonly number[];
    }
  | {
      readonly kind: 'drop';
      readonly role: Role;
      readonly to: Square;
      readonly betray?: readonly number[];
      /** In a draft with `doneWithLast`: the player declares done with this placement, their last. */
      readonly done?: true;
    }
  | { readonly kind: 'done' };

export type Outcome =
  | { readonly winner: Color; readonly reason: 'capture' | 'mate' | 'resign' | 'timeout' | 'abandon' }
  | { readonly winner: null; readonly reason: 'repetition' | 'insufficient' | 'agreement' };

export const opposite = (color: Color): Color => (color === 'white' ? 'black' : 'white');
