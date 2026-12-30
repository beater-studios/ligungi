// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { MODES, type AfterDraft, type Color, type Mode, type Outcome } from '@ligungi/engine';
import type { TimeControl } from './time.ts';
import type { PlayerLook } from './looks.ts';
import type { UserRef } from './users.ts';

export interface PlayerView {
  readonly name: string;
  readonly user: UserRef | null;
  readonly rating: number | null;
  readonly provisional: boolean;
  readonly ratingDiff: number | null;
  readonly online: boolean;
  /** Their emblem and title; `null` without an account. */
  readonly look: PlayerLook | null;
}

export interface ClockView {
  /** Milliseconds left when the message was sent. */
  readonly white: number;
  readonly black: number;
  readonly running: Color | null;
}

export type GameStatus = 'started' | 'ended' | 'aborted';

export interface GameView {
  readonly id: string;
  readonly mode: Mode;
  readonly rated: boolean;
  readonly timeControl: TimeControl | null;
  readonly players: Readonly<Record<Color, PlayerView>>;
  /** White for every new game; games created before White always started may say black. */
  readonly firstPlayer: Color;
  readonly freeDraft: boolean;
  /** Done comes with the last placement, see `GameSettings.doneWithLast`. */
  readonly doneWithLast: boolean;
  /** Every piece placed in the draft, see `GameSettings.fullDraft`. */
  readonly fullDraft: boolean;
  /** Who moves first after the draft, see `GameSettings.afterDraft`. */
  readonly afterDraft: AfterDraft;
  /** A blind draft, see `GameSettings.blindDraft`. While it lasts, `draftQueue` holds the viewer's own draft. */
  readonly blindDraft: boolean;
  /** In a blind draft still being built: which players have confirmed theirs; `null` otherwise. */
  readonly blindReady: Readonly<Record<Color, boolean>> | null;
  /** Partial betrayal, see `GameSettings.partialBetrayal`. */
  readonly partialBetrayal: boolean;
  /** Machine notation, see `moveToString` in the engine. */
  readonly moves: readonly string[];
  readonly status: GameStatus;
  readonly outcome: Outcome | null;
  readonly clock: ClockView | null;
  /** Correspondence: days per move, see `GameSettings`. */
  readonly daysPerMove: number | null;
  /** Correspondence: milliseconds the player to move had left when the message was sent; `null` once the game is over. */
  readonly deadlineIn: number | null;
  readonly drawOffer: Color | null;
  /** The player asking to take back their last move (casual games only). */
  readonly takebackOffer: Color | null;
  /** A moderator voided the game (won by cheating): its rating changes were undone. */
  readonly voided: boolean;
  readonly rematchOffer: Color | null;
  readonly rematchId: string | null;
  /** Color of the viewer in this game, if any. */
  readonly you: Color | null;
  readonly canAbort: boolean;
  readonly canClaimVictory: boolean;
  /** Whether the viewer may ask to take back their last move now. */
  readonly canTakeback: boolean;
  /** Whether the viewer may give the opponent extra time now (a game with a clock, in progress). */
  readonly canGiveTime: boolean;
  /**
   * The viewer's own queued moves (machine notation), played one per turn by the server: placements during the draft,
   * premoves after it. Empty for everyone else: the queue is the player's plan, never shown to the opponent.
   */
  readonly draftQueue: readonly string[];
  /** The Arena this game was paired in, if any. */
  readonly arena: string | null;
  /** The Swiss tournament this game was paired in, if any. */
  readonly swiss: string | null;
  /** Arena games: who went berserk (half the clock, no increment). */
  readonly berserk: Readonly<Record<Color, boolean>>;
  /** Whether the viewer may go berserk now (an Arena game, before their first move). */
  readonly canBerserk: boolean;
  readonly createdAt: number;
  readonly endedAt: number | null;
}

export interface GameSummary {
  readonly id: string;
  readonly mode: Mode;
  readonly rated: boolean;
  readonly timeControl: TimeControl | null;
  readonly players: Readonly<Record<Color, Pick<PlayerView, 'name' | 'user' | 'rating' | 'provisional' | 'ratingDiff'>>>;
  readonly status: GameStatus;
  readonly outcome: Outcome | null;
  readonly plies: number;
  readonly fen: string;
  readonly createdAt: number;
  readonly endedAt: number | null;
  /** The clocks while the game is in progress; `null` without a clock or once it has ended. */
  readonly clock: ClockView | null;
  readonly daysPerMove: number | null;
  /** Correspondence: milliseconds the player to move had left; `null` once the game is over. */
  readonly deadlineIn: number | null;
  /** Whose move it is; `null` once the game is over. */
  readonly turn: Color | null;
  /**
   * The players the game waits on: the one to move, or both in a blind draft still being built (each until they
   * confirm theirs); empty once the game is over. Lists say "your turn" from this, not from `turn`.
   */
  readonly waitingOn: readonly Color[];
  readonly voided: boolean;
  /** The Arena this game was paired in, if any. */
  readonly arena: string | null;
}

/** How many of a live game's last moves the TV lists. */
export const TV_RECENT_MOVES = 6;

/** A live game on the TV and the home page: its summary, who watches it and its last moves. */
export interface TvGame extends GameSummary {
  /** People watching besides the players, each account or signed-out browser once. */
  readonly spectators: number;
  /** The last moves (at most `TV_RECENT_MOVES`, in the engine's notation) and the position before the first of them. */
  readonly recent: { readonly fen: string; readonly moves: readonly string[] };
}

/** TV channels: the strongest live game of the site and of each mode, and the correspondence game moved last. */
export const TV_CHANNELS = ['best', ...MODES, 'correspondence'] as const;
export type TvChannel = (typeof TV_CHANNELS)[number];

/** The game a TV channel shows, kept until it ends and for a few seconds after; `null` when nothing is being played. */
export interface TvChannelView {
  readonly channel: TvChannel;
  readonly game: GameSummary | null;
}

export interface GameCounts {
  readonly games: number;
  readonly rated: number;
  readonly wins: number;
  readonly losses: number;
  readonly draws: number;
}

/** A private note on a bookmarked game holds up to this many characters. */
export const BOOKMARK_NOTE_MAX = 1000;
/** How many bookmarked games `GET /api/bookmarks` returns at most. */
export const BOOKMARKS_MAX = 200;

/** Whether the viewer bookmarked a game, and their private note on it (empty without one). */
export interface BookmarkView {
  readonly bookmarked: boolean;
  readonly note: string;
}

/** A game the player bookmarked, with their note, newest bookmark first. */
export interface BookmarkedGame {
  readonly game: GameSummary;
  readonly note: string;
  readonly bookmarkedAt: number;
}

/** The record between two players (lichess's crosstable): every finished game they played against each other. */
export interface Crosstable {
  readonly users: readonly [UserRef, UserRef];
  /** Wins of each user, in the order of `users`. */
  readonly wins: readonly [number, number];
  readonly draws: number;
  /** The latest games between them, oldest first: who won, as an index into `users`, or `null` for a draw. */
  readonly recent: readonly { readonly id: string; readonly winner: 0 | 1 | null }[];
}

/** How many of the latest games between two players a crosstable lists. */
export const CROSSTABLE_RECENT = 10;

/**
 * What is left of a queue of moves once its player has played `played` since it was made: each of those moves takes the
 * next queued one off when it is the same, so a queue changed just as its first placement was played stays right.
 */
export const queueLeft = (queue: readonly string[], played: readonly string[]): readonly string[] => {
  let next = 0;
  for (const move of played) if (queue[next] === move) next++;
  return queue.slice(next);
};
