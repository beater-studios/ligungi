// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ArenaView, EngineRest } from './arena.ts';
import type { ChatLine, ChatView } from './chat.ts';
import type { ErrorCode } from './errors.ts';
import type { PageSignalsExemption } from './fairPlay.ts';
import type { GameSummary, GameView, TvGame } from './games.ts';
import type { ChallengeView, LobbyView } from './lobby.ts';
import type { NoticeView } from './notices.ts';
import type { RaceView } from './racer.ts';
import type { ScheduledGameView, ScheduledList } from './scheduled.ts';
import type { SwissView } from './swiss.ts';

/** `tv`: the live games the TV and the home page show, sent on subscribing and again whenever one of them changes. */
export type Topic =
  'lobby' | 'tv' | 'scheduled' | `game:${string}` | `challenge:${string}` | `race:${string}` | `arena:${string}` | `swiss:${string}` | `scheduled:${string}`;

export type ClientMessage =
  | { readonly t: 'sub'; readonly topic: Topic }
  | { readonly t: 'unsub'; readonly topic: Topic }
  | { readonly t: 'move'; readonly game: string; readonly move: string; readonly ply: number }
  | { readonly t: 'resign' | 'abort' | 'claim'; readonly game: string }
  | { readonly t: 'draw' | 'rematch' | 'takeback'; readonly game: string; readonly action: 'offer' | 'accept' | 'decline' }
  /** Adds `EXTRA_TIME_SECONDS` to the opponent's clock. */
  | { readonly t: 'moretime'; readonly game: string }
  /** In an Arena game, before the player's first move: halves their clock and drops its increment for a bonus point on a win. */
  | { readonly t: 'berserk'; readonly game: string }
  /**
   * The page's fair play signals during the player's own turn in a rated live game, as totals for the whole game: how
   * often the page lost the focus or was hidden (`leaves`), for how long in all (`awayMs`), and how many presses on the
   * board a script made (`untrusted`, which the board ignores). Hints for the moderators, never shown to the players and
   * never a penalty on their own.
   */
  | { readonly t: 'signals'; readonly game: string; readonly leaves: number; readonly awayMs: number; readonly untrusted: number }
  /** The player is left out of the page's signals in this game: the screen reader mode is on, or they typed a move. */
  | { readonly t: 'signals'; readonly game: string; readonly exempt: PageSignalsExemption }
  /** From pages loaded before `signals`: one page leave during the player's own turn. */
  | { readonly t: 'blur'; readonly game: string }
  /**
   * The moves to play on the sender's next turns, replacing any queue before: placements (and "done") during the draft,
   * premoves after it. `ply` is how many moves the game had for the page that made it, so moves played meanwhile are not
   * played again (`queueLeft`); without it, only a draft takes a queue.
   */
  | { readonly t: 'queue'; readonly game: string; readonly moves: readonly string[]; readonly ply?: number }
  /** A move in a Puzzle Racer race, on the puzzle at `puzzle` in the race's list; `skip` gives up that puzzle once per race. */
  | { readonly t: 'raceMove'; readonly race: string; readonly puzzle: number; readonly move: string }
  | { readonly t: 'raceSkip'; readonly race: string; readonly puzzle: number }
  | { readonly t: 'ping' };

export type ServerMessage =
  | { readonly t: 'game'; readonly game: GameView }
  /**
   * How many people watch the game besides its players (each account or signed-out browser once), on subscribing to
   * `game:<id>` and when it changes, at most every `SPECTATORS_PUBLISH_MS`.
   */
  | { readonly t: 'spectators'; readonly game: string; readonly count: number }
  /**
   * The game's chat, only to its two players and only between two accounts: on subscribing to `game:<id>` and whenever
   * what the player may do in it changes; then each new message on its own.
   */
  | { readonly t: 'chat'; readonly chat: ChatView }
  | { readonly t: 'chatLine'; readonly game: string; readonly line: ChatLine }
  | { readonly t: 'race'; readonly race: RaceView }
  /** An Arena's standings and games, on subscribing to `arena:<id>` and after every change. */
  | { readonly t: 'arena'; readonly arena: ArenaView }
  /** A Swiss tournament's standings and rounds, on subscribing to `swiss:<id>` and after every change. */
  | { readonly t: 'swiss'; readonly swiss: SwissView }
  | { readonly t: 'lobby'; readonly lobby: LobbyView }
  /** Live games with at least one move, strongest first (as `GET /api/tv`). */
  | { readonly t: 'tv'; readonly games: readonly TvGame[] }
  | { readonly t: 'challenge'; readonly challenge: ChallengeView }
  /** The scheduled games list (as `GET /api/scheduled`), on subscribing to `scheduled` and after every change. */
  | { readonly t: 'scheduled'; readonly list: ScheduledList }
  /** One scheduled game, on subscribing to `scheduled:<id>` and after every change. */
  | { readonly t: 'scheduledGame'; readonly game: ScheduledGameView }
  /** The open challenges sent to the user, on connecting and after every change. */
  | { readonly t: 'incoming'; readonly challenges: readonly ChallengeView[] }
  /** The user's correspondence games waiting for their move, on connecting and after every change to one of them. */
  | { readonly t: 'turns'; readonly games: readonly GameSummary[] }
  /** The user's latest notices (followers, moderation), on connecting and after every change. */
  | { readonly t: 'notices'; readonly notices: readonly NoticeView[] }
  /** Whether the engines rest for a tournament (the Arena or the Swiss), on connecting and after every change; `null` when they do not. */
  | { readonly t: 'engineRest'; readonly rest: EngineRest | null }
  /** The moderators' switch for the holidays (see `Me.holidays`), after every change. */
  | { readonly t: 'holidays'; readonly on: boolean }
  | { readonly t: 'redirect'; readonly path: string }
  /** `game`: the game the refused message was about, when it named one, so only what shows that game reacts. */
  | { readonly t: 'error'; readonly code: ErrorCode; readonly message: string; readonly game?: string }
  /** `server`: how long the server takes to answer a move now, in milliseconds, for the connection page. `now`: its clock. */
  | { readonly t: 'pong'; readonly server: number; readonly now: number };

export const parseClientMessage = (raw: string): ClientMessage | undefined => {
  try {
    const message = JSON.parse(raw) as ClientMessage;
    return typeof message === 'object' && message !== null && typeof message.t === 'string' ? message : undefined;
  } catch {
    return undefined;
  }
};
