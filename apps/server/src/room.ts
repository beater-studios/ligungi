// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  Game,
  applyMove,
  findMarshal,
  isLegalMove,
  positionOptionsOf,
  handSize,
  initialPosition,
  legalMoves,
  moveToString,
  opposite,
  parseMove,
  toFen,
  type AfterDraft,
  type Color,
  type Mode,
  type Outcome,
  type Position,
} from '@ligungi/engine';
import {
  DAY_MS,
  DRAFT_QUEUE_MAX,
  PREMOVES_MAX,
  queueLeft,
  EXTRA_TIME_SECONDS,
  isByoyomi,
  SWISS,
  PAGE_SIGNALS,
  type ErrorCode,
  type GameStatus,
  type PageSignalsExemption,
  type GameSummary,
  type GameView,
  type PlayerLook,
  type PlayerView,
  type TimeControl,
} from '@ligungi/protocol';
import { attempt } from './attempt.ts';
import { Clock } from './clock.ts';
import { RHYTHM } from './rhythm.ts';

/** How long a rematch offer outlives its player leaving the finished game: enough to load the page again. */
export const REMATCH_GRACE_MS = 10_000;

export interface Seat {
  readonly sessionId: string;
  readonly userId: string | null;
  readonly name: string;
  readonly rating: number | null;
  readonly provisional: boolean;
  ratingDiff: number | null;
}

export interface RoomInit {
  readonly id: string;
  readonly mode: Mode;
  readonly rated: boolean;
  readonly timeControl: TimeControl | null;
  readonly firstPlayer: Color;
  readonly freeDraft: boolean;
  readonly doneWithLast?: boolean;
  readonly fullDraft?: boolean;
  readonly afterDraft?: AfterDraft;
  readonly blindDraft?: boolean;
  readonly partialBetrayal?: boolean;
  readonly seats: Record<Color, Seat>;
  readonly createdAt: number;
  readonly moves?: readonly string[];
  readonly status?: GameStatus;
  readonly outcome?: Outcome | null;
  readonly clock?: { white: number; black: number; running: Color | null } | null;
  readonly daysPerMove?: number | null;
  /** Correspondence: when the player to move runs out of time (epoch ms), as stored. */
  readonly deadline?: number | null;
  readonly rematchId?: string | null;
  readonly endedAt?: number | null;
  readonly voided?: boolean;
  readonly draftQueue?: Readonly<Record<Color, readonly string[]>> | null;
  /** The Arena that paired this game, if any. */
  readonly arena?: string | null;
  /** The Swiss tournament that paired this game, if any. */
  readonly swiss?: string | null;
  /** Arena games: who went berserk. */
  readonly berserk?: Readonly<Record<Color, boolean>> | null;
  /** The fair play signals kept so far, as stored (see `SeatSignals`). */
  readonly signals?: Readonly<Record<Color, SeatSignals>> | null;
  /** When the last move was played (epoch ms), as stored. */
  readonly lastMoveAt?: number | null;
}

export interface RoomHooks {
  readonly now: () => number;
  readonly abortAfterMs: number;
  readonly claimAfterMs: number;
  /** How long a game without a clock or days per move waits for a move before an absent guest's game is aborted. */
  readonly abandonAfterMs?: number;
  readonly look: (userId: string) => PlayerLook;
  /** Something visible changed: broadcast and persist. */
  readonly onChange: (room: GameRoom) => void;
  /** Only something not kept with the game changed (who is there, what a player may claim): broadcast. */
  readonly onPresence: (room: GameRoom) => void;
  /** `color` changed their queue of moves and nothing was played: persist, and tell only them, since the queue is their secret. */
  readonly onQueue: (room: GameRoom, color: Color) => void;
  /** The game just ended (not aborted): `onChange` follows, which saves its end and rates it before the broadcast. */
  readonly onEnd: (room: GameRoom) => void;
  /** Both players asked for a rematch: create it and return its id. */
  readonly onRematch: (room: GameRoom) => string;
  /** The game is over, ended or aborted, after the final broadcast. */
  readonly onFinish?: (room: GameRoom) => void;
}

export type Action = 'offer' | 'accept' | 'decline';

/** `trouble` is 1 when played in time trouble, and `options` is how many legal moves there were to choose from. */
export type MoveTime = readonly [ply: number, thinkMs: number, trouble: number, options: number];

/**
 * One player's fair play signals in a rated live game, for the moderators: the think time of each of their moves in
 * the play phase, as the server measured it, and what their page reported during their own turns.
 */
export interface SeatSignals {
  /** One per move, in order; games played before the legal moves were counted have the first three items only. */
  readonly times: Array<MoveTime | readonly [ply: number, thinkMs: number, trouble: number]>;
  leaves: number;
  awayMs: number;
  untrusted: number;
  readonly exempt: Set<PageSignalsExemption>;
}

/** The page's report: its totals for the game, or that the player is left out of them. */
export type PageReport = { readonly leaves: unknown; readonly awayMs: unknown; readonly untrusted: unknown } | { readonly exempt: unknown };

const emptySignals = (): SeatSignals => ({ times: [], leaves: 0, awayMs: 0, untrusted: 0, exempt: new Set() });

/** A count the page sent: a whole number, at least what was kept, at most `max`; anything else keeps what was kept. */
const counted = (value: unknown, kept: number, max: number): number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? Math.max(kept, Math.min(value, max)) : kept;

const REPLAY_ERROR = 'Stored game cannot be replayed';

/**
 * A game without a clock or days per move has nothing to end it when its players leave, and a player without an account
 * may never find it again: after this long without a move, with such a player away, it is aborted.
 */
export const ABANDON_AFTER_MS = 7 * DAY_MS;

/** A game without a clock or days per move counts as played live only while a move came this recently. */
export const UNTIMED_LIVE_MS = 10 * 60_000;

/** How long until a tick that failed is tried again. */
const TICK_RETRY_MS = 5_000;
/** setTimeout fires at once beyond this delay (about 24.8 days); later deadlines are reached in steps. */
const MAX_TIMER_MS = 2 ** 31 - 1;

export class GameRoom {
  readonly id: string;
  readonly mode: Mode;
  readonly rated: boolean;
  readonly timeControl: TimeControl | null;
  readonly firstPlayer: Color;
  readonly freeDraft: boolean;
  readonly doneWithLast: boolean;
  readonly fullDraft: boolean;
  readonly afterDraft: AfterDraft;
  /**
   * Blind draft: while nobody has moved, each player builds their draft in `draftQueue` without seeing the other's,
   * and once both have confirmed (done last, or every piece placed) the two are played interleaved, as a free draft.
   */
  readonly blindDraft: boolean;
  readonly partialBetrayal: boolean;
  readonly seats: Record<Color, Seat>;
  readonly createdAt: number;
  readonly game: Game;
  readonly clock: Clock | null;
  /** Correspondence: days per move, `null` for live games. */
  readonly daysPerMove: number | null;
  /**
   * Correspondence: when the player to move loses on time (epoch ms). Absolute, so a server restart does not give
   * anyone extra days, unlike the live clock, which resumes from the time left.
   */
  deadline: number | null;
  status: GameStatus;
  outcome: Outcome | null;
  drawOffer: Color | null = null;
  takebackOffer: Color | null = null;
  rematchOffer: Color | null = null;
  rematchId: string | null;
  /** Who let the time for their first move run out, when that aborted the game. */
  noStart: Color | null = null;
  endedAt: number | null;
  /** A moderator voided this finished game (see `Games.voidGame`). */
  voided: boolean;
  /**
   * Each player's queued moves (machine notation), played by the server one per turn: placements during the draft,
   * premoves after it. So they outlive a page reload or a lost connection, and a correspondence draft goes on while the
   * player is away. Within the rulebook: the turns still alternate in the open, a queue only gives up reacting to the
   * opponent's next moves. Emptied when the draft ends.
   */
  draftQueue: Record<Color, readonly string[]>;
  /** The Arena that paired this game: no abort by hand (a player could turn down opponents for free) and no rematch (the Arena pairs the next game). */
  readonly arena: string | null;
  /** The Swiss tournament that paired this game: no abort (a player who never moves forfeits) and no rematch. */
  readonly swiss: string | null;
  /**
   * Fair play signals of each player, in rated live games only (`null` otherwise): kept in memory and saved with the game
   * when `signalsChanged` says they changed.
   */
  readonly signals: Record<Color, SeatSignals> | null;
  signalsChanged = false;
  /** When the last move was played, or the game created before any. */
  lastMoveAt: number;
  #movedAtPlies: number;
  readonly #absentSince: Record<Color, number | null>;
  readonly #hooks: RoomHooks;
  #turnStartedAt: number;
  /** Whether `#turnStartedAt` is when the turn really started: not after a restart in the middle of it. */
  #turnKnown: boolean;
  readonly #pageReportAt: Record<Color, number> = { white: 0, black: 0 };
  #timer: ReturnType<typeof setTimeout> | null = null;
  #rematchTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(init: RoomInit, hooks: RoomHooks) {
    this.id = init.id;
    this.mode = init.mode;
    this.rated = init.rated;
    this.timeControl = init.timeControl;
    this.firstPlayer = init.firstPlayer;
    this.freeDraft = init.freeDraft;
    this.doneWithLast = init.doneWithLast ?? false;
    this.fullDraft = init.fullDraft ?? false;
    this.afterDraft = init.afterDraft ?? 'first';
    this.blindDraft = init.blindDraft ?? false;
    this.partialBetrayal = init.partialBetrayal ?? false;
    this.seats = init.seats;
    this.createdAt = init.createdAt;
    this.#hooks = hooks;
    const moves = (init.moves ?? []).map((text) => {
      const move = parseMove(text);
      if (!move) throw new Error(`${REPLAY_ERROR}: ${init.id}`);
      return move;
    });
    this.status = init.status ?? 'started';
    const start = initialPosition(init.mode, init.firstPlayer, positionOptionsOf(this));
    // A finished game can be opened by anyone at any time: its moves were checked as they were played.
    this.game = this.status === 'started' ? new Game(start) : new Game(start, moves);
    if (this.status === 'started') for (const move of moves) this.game.play(move);
    this.outcome = init.outcome ?? null;
    this.rematchId = init.rematchId ?? null;
    this.endedAt = init.endedAt ?? null;
    this.voided = init.voided ?? false;
    this.draftQueue = { white: [...(init.draftQueue?.white ?? [])], black: [...(init.draftQueue?.black ?? [])] };
    this.arena = init.arena ?? null;
    this.swiss = init.swiss ?? null;
    this.signals =
      this.rated && (init.daysPerMove ?? null) === null && (init.status ?? 'started') === 'started'
        ? { white: init.signals?.white ?? emptySignals(), black: init.signals?.black ?? emptySignals() }
        : null;
    const now = hooks.now();
    this.#turnStartedAt = now;
    this.#turnKnown = this.game.moves.length === 0;
    this.#absentSince = { white: now, black: now };
    this.lastMoveAt = init.lastMoveAt ?? init.createdAt;
    this.#movedAtPlies = this.game.moves.length;
    this.clock = init.timeControl ? new Clock(init.timeControl, init.clock ?? undefined, init.berserk ?? undefined) : null;
    if (this.clock && init.clock?.running && this.status === 'started') this.clock.start(init.clock.running, now);
    this.daysPerMove = init.daysPerMove ?? null;
    this.deadline = this.daysPerMove && this.status === 'started' ? (init.deadline ?? now + this.daysPerMove * DAY_MS) : null;
    this.#schedule();
  }

  get plies(): number {
    return this.game.moves.length;
  }

  /** Whether the game is played at the board right now: any game with a clock, one without only while moves come. */
  liveAt(now: number): boolean {
    return this.daysPerMove === null && (this.clock !== null || now - this.lastMoveAt < UNTIMED_LIVE_MS);
  }

  /**
   * A game nothing else would end: a blind draft never confirmed, or a game without a clock or days per move with a player
   * without an account who is away.
   */
  #abandonable(): boolean {
    if (this.daysPerMove !== null) return false;
    if (this.blindPending) return true;
    return (
      this.clock === null &&
      this.plies >= 2 &&
      (['white', 'black'] as const).some((color) => this.seats[color].userId === null && this.#absentSince[color] !== null)
    );
  }

  colorOf(sessionId: string, userId: string | null): Color | null {
    for (const color of ['white', 'black'] as const) {
      const seat = this.seats[color];
      if (seat.sessionId === sessionId || (userId !== null && seat.userId === userId)) return color;
    }
    return null;
  }

  canAbort(): boolean {
    return this.swiss === null && this.arena === null && this.status === 'started' && this.plies < 2;
  }

  /** A blind draft still being built: no move is played yet, and each player works on their own. */
  get blindPending(): boolean {
    return this.blindDraft && this.status === 'started' && this.plies === 0 && this.game.position.phase === 'draft';
  }

  /** The players the game waits on: the one to move, or in a blind draft being built, whoever has not confirmed it. */
  waitingOn(): Color[] {
    if (this.status !== 'started') return [];
    if (this.blindPending) return (['white', 'black'] as const).filter((color) => !this.#blindReady(color));
    return [this.game.position.turn];
  }

  /** Whether `color` has confirmed their blind draft: done last, or every piece placed. */
  #blindReady(color: Color): boolean {
    const queue = this.draftQueue[color];
    const pieces = handSize(this.game.positions[0]!.hands[color]);
    return queue[queue.length - 1] === 'done' || queue.filter((text) => text !== 'done').length === pieces;
  }

  /** Both blind drafts confirmed: played in turn as a free draft (whoever declared done stops, the other goes on). */
  #revealBlind(): void {
    const left: Record<Color, string[]> = { white: [...this.draftQueue.white], black: [...this.draftQueue.black] };
    this.draftQueue = { white: [], black: [] };
    while (this.game.position.phase === 'draft') {
      const color = this.game.position.turn;
      const move = parseMove(left[color].shift() ?? '');
      // Each draft was checked on its own, and the territories never touch, so this only guards against a bug.
      if (!move || !this.#play(color, move)) {
        this.#finish('aborted', null);
        return;
      }
    }
  }

  /** Leaving is normal in a correspondence game: only the deadline ends it, never the opponent's absence. */
  canClaim(color: Color): boolean {
    const since = this.#absentSince[opposite(color)];
    return this.daysPerMove === null && this.status === 'started' && this.plies >= 2 && since !== null && this.#hooks.now() - since >= this.#hooks.claimAfterMs;
  }

  move(color: Color, text: string, ply: number): ErrorCode | null {
    if (this.status !== 'started') return 'gameOver';
    if (this.#outOfTime()) return 'gameOver';
    if (this.blindPending) return 'invalidMove';
    if (this.game.position.turn !== color) return 'notYourTurn';
    if (ply !== this.plies) return 'staleMove';
    const move = parseMove(text);
    if (!move) return 'invalidMove';
    if (!this.#play(color, move)) return 'illegalMove';
    this.#runQueue();
    if (this.game.outcome) this.#end(this.game.outcome);
    else this.#changed();
    return null;
  }

  /**
   * Ends the game when a player ran out of time and the timer has not fired yet: nothing arriving then (a move, a draw
   * accepted, a victory claimed) changes how it ends.
   */
  #outOfTime(): boolean {
    if (this.status !== 'started') return false;
    const now = this.#hooks.now();
    const running = this.clock?.running;
    const flagged = running ? this.clock!.timeLeft(running, now) <= 0 : false;
    if (!flagged && (this.deadline === null || now < this.deadline)) return false;
    this.tick();
    return true;
  }

  /** Plays a move of `color` and moves the clocks on; false when the move is illegal. */
  #play(color: Color, move: NonNullable<ReturnType<typeof parseMove>>): boolean {
    const ply = this.plies;
    const phase = this.game.position.phase;
    try {
      this.game.play(move);
    } catch {
      return false;
    }
    const now = this.#hooks.now();
    const next = this.game.position.turn;
    if (this.signals && phase === 'play' && this.#turnKnown) {
      const trouble = this.clock !== null && (this.clock.timeLeft(color, now) < RHYTHM.timeTroubleMs || this.clock.overtime(color, now));
      this.signals[color].times.push([ply, now - this.#turnStartedAt, trouble ? 1 : 0, legalMoves(this.game.positions[ply]!).length]);
      this.signalsChanged = true;
    }
    this.#turnKnown = true;
    if (this.clock) {
      if (this.clock.running) this.clock.press(color, next, now);
      else if (this.plies >= 2) this.clock.start(next, now);
    }
    if (this.daysPerMove) this.deadline = now + this.daysPerMove * DAY_MS;
    this.#turnStartedAt = now;
    if (this.drawOffer && this.drawOffer !== color) this.drawOffer = null;
    // A takeback request is about the position it was made in; any move makes it moot.
    this.takebackOffer = null;
    // A piece meant for the draft never becomes a drop of the play phase.
    if (phase === 'draft' && this.game.position.phase === 'play') this.draftQueue = { white: [], black: [] };
    return true;
  }

  /**
   * Plays queued moves while the player to move has one. A move the opponent made impossible (the square taken, the piece
   * captured, the Marshal in danger) drops the rest of that queue: the player takes over by hand.
   */
  #runQueue(): void {
    if (this.blindPending) return;
    while (this.status === 'started' && !this.game.outcome) {
      const color = this.game.position.turn;
      const [next, ...rest] = this.draftQueue[color];
      if (next === undefined) break;
      this.draftQueue[color] = rest;
      const move = parseMove(next);
      if (!move || !this.#play(color, move)) {
        this.draftQueue[color] = [];
        break;
      }
    }
    this.#pruneQueue(opposite(this.game.position.turn));
  }

  /**
   * After the draft, cuts the waiting player's premoves at the first one that could not be played even if the opponent
   * did nothing, so the queue they see is the one that will be played.
   */
  #pruneQueue(color: Color): void {
    const queue = this.draftQueue[color];
    if (queue.length === 0 || this.game.outcome || this.game.position.phase !== 'play') return;
    const kept: string[] = [];
    let position: Position = { ...this.game.position, turn: color };
    for (const text of queue) {
      const move = parseMove(text);
      if (!move || findMarshal(position, opposite(color)) === undefined || !isLegalMove(position, move)) break;
      kept.push(text);
      position = { ...applyMove(position, move), turn: color };
    }
    this.draftQueue[color] = kept;
  }

  /** Moves can be queued at any time but once the player is done with a draft that goes on. */
  canQueue(color: Color): boolean {
    if (this.blindPending) return true;
    const { phase, draftDone } = this.game.position;
    return this.status === 'started' && !this.game.outcome && (phase === 'play' || !draftDone[color]);
  }

  /**
   * Replaces `color`'s queue. In the draft each entry is a placement or "done", and "done" (or a placement that declares
   * it, where done comes with the last placement) can only come last: after it the player places nothing more. After the
   * draft each is a move or a drop. On the player's own turn the first one is played at once. `seen` is how many moves the
   * player had seen when they made it; pages from before it leave it out, and know only the queue of the draft.
   */
  queue(color: Color, moves: readonly string[], seen?: number): ErrorCode | null {
    if (this.#outOfTime()) return 'gameOver';
    if (!this.canQueue(color)) return 'queueUnavailable';
    const { phase, turn } = this.game.position;
    const drafting = phase === 'draft';
    const max = drafting ? DRAFT_QUEUE_MAX : this.daysPerMove === null ? PREMOVES_MAX : 1;
    if (moves.length > max) return 'invalidMove';
    if (this.blindPending) return this.#blindQueue(color, moves);
    const ply = seen ?? this.plies;
    if (ply < 0 || ply > this.plies) return 'staleMove';
    if (!drafting && (seen === undefined || this.game.positions[ply]!.phase === 'draft')) return 'queueUnavailable';
    for (const [i, text] of moves.entries()) {
      const move = parseMove(text);
      const declares = move?.kind === 'done' || (move?.kind === 'drop' && move.done === true);
      if (!move || (drafting ? move.kind === 'move' || (declares && i !== moves.length - 1) : declares)) return 'invalidMove';
    }
    const played = this.game.moves.slice(ply).filter((_, i) => this.game.positions[ply + i]!.turn === color);
    this.draftQueue[color] = queueLeft(moves, played.map(moveToString));
    const before = this.plies;
    this.#runQueue();
    if (this.game.outcome) this.#end(this.game.outcome);
    else if (this.plies === before) this.#hooks.onQueue(this, color);
    else this.#changed();
    return null;
  }

  /**
   * A blind draft: `color`'s whole draft so far, each placement checked from the start as if they placed alone (the
   * territories never touch), with done only last. Once both drafts are confirmed they are revealed.
   */
  #blindQueue(color: Color, moves: readonly string[]): ErrorCode | null {
    let position: Position = { ...this.game.position, turn: color };
    for (const [i, text] of moves.entries()) {
      const move = parseMove(text);
      if (!move || move.kind === 'move' || (move.kind === 'drop' && move.done) || (move.kind === 'done' && i !== moves.length - 1)) return 'invalidMove';
      if (!legalMoves(position).some((legal) => moveToString(legal) === moveToString(move))) return 'invalidMove';
      position = { ...applyMove(position, move), turn: color };
    }
    this.draftQueue[color] = [...moves];
    if (this.#blindReady('white') && this.#blindReady('black')) this.#revealBlind();
    if (this.game.outcome) this.#end(this.game.outcome);
    else this.#changed();
    return null;
  }

  resign(color: Color): ErrorCode | null {
    if (this.status !== 'started' || this.#outOfTime()) return 'gameOver';
    if (this.canAbort()) return this.abort(color);
    this.game.resign(color);
    this.#end(this.game.outcome!);
    return null;
  }

  abort(_color: Color): ErrorCode | null {
    if (!this.canAbort()) return 'cannotAbort';
    this.#finish('aborted', null);
    return null;
  }

  claim(color: Color): ErrorCode | null {
    if (this.#outOfTime()) return 'gameOver';
    if (!this.canClaim(color)) return 'cannotClaim';
    this.game.abandon(opposite(color));
    this.#end(this.game.outcome!);
    return null;
  }

  draw(color: Color, action: Action): ErrorCode | null {
    if (this.#outOfTime()) return 'gameOver';
    if (this.status !== 'started' || this.plies < 2) return 'drawUnavailable';
    const opponentOffered = this.drawOffer === opposite(color);
    if ((action === 'offer' || action === 'accept') && opponentOffered) {
      this.game.agreeDraw();
      this.#end(this.game.outcome!);
      return null;
    }
    if (action === 'offer') this.drawOffer = color;
    else if (action === 'decline' && opponentOffered) this.drawOffer = null;
    else return 'noDrawOffer';
    this.#changed();
    return null;
  }

  /**
   * How many moves a takeback by `color` removes: back to just before their last move, so it is their turn again.
   * Usually one (they just moved) or two (the opponent replied); in the draft a player may have placed several pieces
   * in a row after the opponent declared done, and only the last one goes.
   */
  #takebackCount(color: Color): number {
    const { moves, positions } = this.game;
    for (let i = moves.length - 1; i >= 0; i--) if (positions[i]!.turn === color) return moves.length - i;
    return 0;
  }

  /**
   * Casual games only, so a rating never depends on a favor. The first two moves stay: before them the game can still
   * be aborted and the clocks have not started, and taking back into that state would reopen both.
   */
  canTakeback(color: Color): boolean {
    if (this.rated || this.status !== 'started') return false;
    const count = this.#takebackCount(color);
    return count > 0 && this.plies - count >= 2;
  }

  takeback(color: Color, action: Action): ErrorCode | null {
    if (this.#outOfTime()) return 'gameOver';
    if (this.status !== 'started') return 'takebackUnavailable';
    const requester = opposite(color);
    // Unlike a draw, asking while the opponent asks is not an answer: each request is about a different move.
    if (action === 'accept' && this.takebackOffer === requester) {
      this.takebackOffer = null;
      if (!this.canTakeback(requester)) {
        this.#changed();
        return 'takebackUnavailable';
      }
      this.#undo(requester);
      return null;
    }
    if (action === 'offer') {
      if (this.takebackOffer === requester || !this.canTakeback(color)) return 'takebackUnavailable';
      this.takebackOffer = color;
    } else if (action === 'decline' && this.takebackOffer === requester) {
      this.takebackOffer = null;
    } else {
      return 'noTakebackOffer';
    }
    this.#changed();
    return null;
  }

  /** Not with byo-yomi, where extra seconds would turn into periods. */
  /** Who went berserk in this Arena game. */
  get berserk(): Readonly<Record<Color, boolean>> {
    return this.clock?.berserk ?? { white: false, black: false };
  }

  /** Berserk is for Arena games with a Fischer clock, before the player's first move (placement or done). */
  canBerserk(color: Color): boolean {
    if (!this.arena || !this.clock || isByoyomi(this.timeControl) || this.status !== 'started' || this.clock.berserk[color]) return false;
    const positions = this.game.positions;
    return !this.game.moves.some((_, i) => positions[i]!.turn === color);
  }

  /** Whether the page of `color` may report now: a rated live game in progress, on their own turn. */
  #mayReport(color: Color): SeatSignals | null {
    return this.signals && this.status === 'started' && this.waitingOn().includes(color) ? this.signals[color] : null;
  }

  /**
   * What `color`'s page reports during their own turn in a rated live game; anything else is ignored. An exemption (the
   * screen reader mode, a typed move) drops what their page sent and ignores the rest of the game's reports. Totals only
   * grow, within bounds, and a player's reports count at most once every `PAGE_SIGNALS.minMs`. Only in memory: they are
   * saved with the game at its next change (a move, the end), so a flood of them never touches the database.
   */
  pageReport(color: Color, report: PageReport): void {
    const signals = this.#mayReport(color);
    if (!signals) return;
    if ('exempt' in report) {
      if (report.exempt !== 'screenReader' && report.exempt !== 'typed') return;
      signals.exempt.add(report.exempt);
      signals.leaves = 0;
      signals.awayMs = 0;
      signals.untrusted = 0;
      this.signalsChanged = true;
      return;
    }
    const now = this.#hooks.now();
    if (signals.exempt.size > 0 || now - this.#pageReportAt[color] < PAGE_SIGNALS.minMs) return;
    this.#pageReportAt[color] = now;
    signals.leaves = counted(report.leaves, signals.leaves, PAGE_SIGNALS.maxCount);
    signals.untrusted = counted(report.untrusted, signals.untrusted, PAGE_SIGNALS.maxCount);
    // Time away can only be time the game has lasted.
    signals.awayMs = counted(report.awayMs, signals.awayMs, Math.max(0, now - this.createdAt));
    this.signalsChanged = true;
  }

  /** A page loaded before `pageReport` existed: one more page leave by `color` during their own turn. */
  blur(color: Color): void {
    const signals = this.#mayReport(color);
    if (!signals || signals.exempt.size > 0) return;
    signals.leaves = Math.min(signals.leaves + 1, PAGE_SIGNALS.maxCount);
    this.signalsChanged = true;
  }

  goBerserk(color: Color): ErrorCode | null {
    if (this.#outOfTime()) return 'gameOver';
    if (!this.canBerserk(color)) return 'berserkUnavailable';
    this.clock!.goBerserk(color, this.#hooks.now());
    this.#changed();
    return null;
  }

  canGiveTime(_color: Color): boolean {
    return this.status === 'started' && this.clock !== null && !isByoyomi(this.timeControl);
  }

  /** Adds a few seconds to the opponent's clock, as lichess's "give more time". Allowed in rated games too: it only helps the opponent. */
  giveTime(color: Color): ErrorCode | null {
    if (!this.canGiveTime(color)) return 'extraTimeUnavailable';
    // An opponent whose flag already fell is not saved by a gift that arrives before the timer fires.
    if (this.#outOfTime()) return 'gameOver';
    this.clock!.add(opposite(color), EXTRA_TIME_SECONDS * 1000);
    this.#changed();
    return null;
  }

  rematch(color: Color, action: Action): ErrorCode | null {
    if (this.status !== 'ended' || this.rematchId || this.arena || this.swiss) return 'rematchUnavailable';
    const opponentOffered = this.rematchOffer === opposite(color);
    if ((action === 'offer' || action === 'accept') && opponentOffered) {
      // Whoever left may be playing someone else by now, and a live game would start without them.
      if (this.daysPerMove === null && !this.present(opposite(color))) return 'noRematchOffer';
      this.rematchOffer = null;
      this.rematchId = this.#hooks.onRematch(this);
    } else if (action === 'offer') {
      this.rematchOffer = color;
    } else if (action === 'decline' && opponentOffered) {
      this.rematchOffer = null;
    } else {
      return 'noRematchOffer';
    }
    this.#changed();
    return null;
  }

  /** Whether a player has the game open now (a socket of theirs on it). */
  present(color: Color): boolean {
    return this.#absentSince[color] === null;
  }

  /** How long a game nobody really started waits for a move: longer in a Swiss, whose rounds start without the players. */
  #abortAfterMs(): number {
    return this.swiss === null ? this.#hooks.abortAfterMs : SWISS.firstMoveMinutes * 60_000;
  }

  /** Called by the hub whenever a player's sockets connect to or leave the game. */
  setPresence(color: Color, online: boolean): void {
    const current = this.#absentSince[color];
    if (online === (current === null)) return;
    this.#absentSince[color] = online ? null : this.#hooks.now();
    this.#schedule();
    if (this.daysPerMove === null && this.rematchOffer === color) this.#watchRematchOffer(color);
    this.#hooks.onPresence(this);
  }

  /** Withdraws the rematch offer of a player who left the finished game, unless they are back soon (a page reload). */
  #watchRematchOffer(color: Color): void {
    if (this.#rematchTimer) clearTimeout(this.#rematchTimer);
    this.#rematchTimer = null;
    if (this.present(color)) return;
    this.#rematchTimer = setTimeout(
      () =>
        attempt(`rematch offer of game ${this.id}`, () => {
          if (this.rematchOffer !== color || this.present(color)) return;
          this.rematchOffer = null;
          this.#hooks.onPresence(this);
        }),
      REMATCH_GRACE_MS,
    );
    this.#rematchTimer.unref?.();
  }

  /** Checks flags and deadlines. Runs from timers, and can be called directly. */
  tick(): void {
    if (this.status !== 'started') return;
    const now = this.#hooks.now();
    const running = this.clock?.running;
    if (running && this.clock!.timeLeft(running, now) <= 0) {
      this.game.timeout(running);
      this.#end(this.game.outcome!);
      return;
    }
    if (this.deadline !== null && now >= this.deadline) {
      // As on lichess: a game nobody really started is aborted, not lost.
      if (this.plies < 2) this.#finish('aborted', null);
      else {
        this.game.timeout(this.game.position.turn);
        this.#end(this.game.outcome!);
      }
      return;
    }
    if (this.#abandonable() && now - this.lastMoveAt >= (this.#hooks.abandonAfterMs ?? ABANDON_AFTER_MS)) {
      this.#finish('aborted', null);
      return;
    }
    // Building a blind draft takes a while: no abort for not moving until it is revealed.
    if (this.daysPerMove === null && this.plies < 2 && !this.blindPending && now - this.#turnStartedAt >= this.#abortAfterMs()) {
      this.noStart = this.game.position.turn;
      this.#finish('aborted', null);
      return;
    }
    // Nothing ended: a player may have been away long enough for the other to claim the game.
    this.#schedule();
    this.#hooks.onPresence(this);
  }

  /**
   * Moves anonymous seats from one session to another when the session id rotates (login, signup, logout), so a
   * player keeps their game. Seats of signed-in players are matched by user id and need no change.
   */
  /** Moves played on the board once the draft is over (draft placements and "done" left out), for the length statistics. */
  get boardMoves(): number {
    const positions = this.game.positions;
    return this.game.moves.filter((_, i) => positions[i]!.phase === 'play').length;
  }

  /** Shows a renamed account's new name in its seat. */
  renameSeat(userId: string, name: string): void {
    for (const color of ['white', 'black'] as const) {
      const seat = this.seats[color];
      if (seat.userId === userId) this.seats[color] = { ...seat, name };
    }
    this.#changed();
  }

  /** The player was suspended: the game is lost as by abandonment, or aborted while nobody has really started. */
  forfeit(color: Color): void {
    if (this.status !== 'started') return;
    if (this.swiss === null && this.plies < 2) {
      this.#finish('aborted', null);
      return;
    }
    this.game.abandon(color);
    this.#end(this.game.outcome!);
  }

  rebindSession(from: string, to: string): boolean {
    let changed = false;
    for (const color of ['white', 'black'] as const) {
      const seat = this.seats[color];
      if (seat.sessionId === from && seat.userId === null) {
        this.seats[color] = { ...seat, sessionId: to };
        changed = true;
      }
    }
    if (changed) this.#hooks.onChange(this);
    return changed;
  }

  /**
   * The seat a guest who signs up takes in a game still being played (`claimSeat`), if any. Not one of a game against
   * themselves (both seats in the same browser), which would be an account playing itself.
   */
  claimableSeat(sessionId: string): Color | null {
    if (this.status !== 'started') return null;
    const colors = (['white', 'black'] as const).filter((color) => this.seats[color].sessionId === sessionId && this.seats[color].userId === null);
    return colors.length === 1 ? colors[0]! : null;
  }

  /** The game becomes the new account's. */
  claimSeat(
    sessionId: string,
    user: { readonly id: string; readonly name: string },
    rating: { readonly rating: number; readonly provisional: boolean },
  ): boolean {
    const color = this.claimableSeat(sessionId);
    if (!color) return false;
    this.seats[color] = { ...this.seats[color], userId: user.id, name: user.name, rating: Math.round(rating.rating), provisional: rating.provisional };
    this.#hooks.onChange(this);
    return true;
  }

  dispose(): void {
    this.#stopTimer();
    if (this.#rematchTimer) clearTimeout(this.#rematchTimer);
    this.#rematchTimer = null;
  }

  #stopTimer(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }

  view(sessionId: string, userId: string | null): GameView {
    const you = this.colorOf(sessionId, userId);
    const now = this.#hooks.now();
    return {
      id: this.id,
      mode: this.mode,
      rated: this.rated,
      timeControl: this.timeControl,
      players: { white: this.#playerView('white'), black: this.#playerView('black') },
      firstPlayer: this.firstPlayer,
      freeDraft: this.freeDraft,
      doneWithLast: this.doneWithLast,
      fullDraft: this.fullDraft,
      afterDraft: this.afterDraft,
      blindDraft: this.blindDraft,
      blindReady: this.blindPending ? { white: this.#blindReady('white'), black: this.#blindReady('black') } : null,
      partialBetrayal: this.partialBetrayal,
      moves: this.game.moves.map(moveToString),
      status: this.status,
      outcome: this.outcome,
      clock: this.clock?.view(now) ?? null,
      daysPerMove: this.daysPerMove,
      deadlineIn: this.deadline === null ? null : Math.max(0, this.deadline - now),
      drawOffer: this.drawOffer,
      takebackOffer: this.takebackOffer,
      voided: this.voided,
      rematchOffer: this.rematchOffer,
      rematchId: this.rematchId,
      you,
      canAbort: you !== null && this.canAbort(),
      canClaimVictory: you !== null && this.canClaim(you),
      canTakeback: you !== null && this.canTakeback(you),
      canGiveTime: you !== null && this.canGiveTime(you),
      draftQueue: you ? this.draftQueue[you] : [],
      arena: this.arena,
      swiss: this.swiss,
      berserk: this.berserk,
      canBerserk: you !== null && this.canBerserk(you),
      createdAt: this.createdAt,
      endedAt: this.endedAt,
    };
  }

  summary(): GameSummary {
    const player = (color: Color) => {
      const { name, rating, provisional, ratingDiff } = this.#playerView(color);
      const seat = this.seats[color];
      return { name, rating, provisional, ratingDiff, user: seat.userId ? { id: seat.userId, name: seat.name } : null };
    };
    return {
      id: this.id,
      mode: this.mode,
      rated: this.rated,
      timeControl: this.timeControl,
      players: { white: player('white'), black: player('black') },
      status: this.status,
      outcome: this.outcome,
      plies: this.plies,
      fen: toFen(this.game.position),
      createdAt: this.createdAt,
      endedAt: this.endedAt,
      clock: this.status === 'started' ? (this.clock?.view(this.#hooks.now()) ?? null) : null,
      daysPerMove: this.daysPerMove,
      deadlineIn: this.deadline === null ? null : Math.max(0, this.deadline - this.#hooks.now()),
      turn: this.status === 'started' ? this.game.position.turn : null,
      waitingOn: this.waitingOn(),
      voided: this.voided,
      arena: this.arena,
    };
  }

  #playerView(color: Color): PlayerView {
    const seat = this.seats[color];
    return {
      name: seat.name,
      user: seat.userId ? { id: seat.userId, name: seat.name } : null,
      rating: seat.rating,
      provisional: seat.provisional,
      ratingDiff: seat.ratingDiff,
      online: this.#absentSince[color] === null,
      look: seat.userId ? this.#hooks.look(seat.userId) : null,
    };
  }

  /** Takes back `color`'s last move and anything after it. The time already spent stays spent, as on lichess. */
  #undo(color: Color): void {
    const count = this.#takebackCount(color);
    for (let i = 0; i < count; i++) this.game.undo();
    // A queue was planned for the position that no longer is.
    this.draftQueue = { white: [], black: [] };
    const now = this.#hooks.now();
    if (this.clock?.running) {
      this.clock.stop(now);
      this.clock.start(this.game.position.turn, now);
    }
    if (this.daysPerMove) this.deadline = now + this.daysPerMove * DAY_MS;
    this.#turnStartedAt = now;
    this.drawOffer = null;
    this.#changed();
  }

  #end(outcome: Outcome): void {
    this.#finish('ended', outcome);
  }

  #finish(status: GameStatus, outcome: Outcome | null): void {
    const now = this.#hooks.now();
    this.status = status;
    this.outcome = outcome;
    this.endedAt = now;
    this.drawOffer = null;
    this.takebackOffer = null;
    this.draftQueue = { white: [], black: [] };
    this.clock?.stop(now);
    this.deadline = null;
    this.dispose();
    // The game is over whatever happens to its ratings: without the rest, its players would never see it end.
    if (status === 'ended') attempt(`end of game ${this.id}`, () => this.#hooks.onEnd(this));
    this.#hooks.onChange(this);
    this.#hooks.onFinish?.(this);
  }

  #changed(): void {
    if (this.plies !== this.#movedAtPlies) {
      this.lastMoveAt = this.#hooks.now();
      this.#movedAtPlies = this.plies;
    }
    this.#schedule();
    this.#hooks.onChange(this);
  }

  #schedule(): void {
    this.#stopTimer();
    if (this.status !== 'started') return;
    const now = this.#hooks.now();
    const deadlines: number[] = [];
    const running = this.clock?.running;
    if (running) deadlines.push(now + this.clock!.timeLeft(running, now));
    if (this.deadline !== null) deadlines.push(this.deadline);
    if (this.daysPerMove === null) {
      if (this.plies < 2 && !this.blindPending) deadlines.push(this.#turnStartedAt + this.#abortAfterMs());
      for (const color of ['white', 'black'] as const) {
        const since = this.#absentSince[color];
        if (since !== null && this.plies >= 2) {
          const at = since + this.#hooks.claimAfterMs;
          if (at > now) deadlines.push(at);
        }
      }
      if (this.#abandonable()) deadlines.push(this.lastMoveAt + (this.#hooks.abandonAfterMs ?? ABANDON_AFTER_MS));
    }
    if (deadlines.length === 0) return;
    const delay = Math.min(MAX_TIMER_MS, Math.max(0, Math.min(...deadlines) - now) + 20);
    this.#wake(delay);
  }

  #wake(delay: number): void {
    this.#timer = setTimeout(() => {
      if (attempt(`tick of game ${this.id}`, () => this.tick()) || this.status !== 'started') return;
      // Without another try, a clock that ran out would never end the game.
      this.dispose();
      this.#wake(TICK_RETRY_MS);
    }, delay);
    this.#timer.unref?.();
  }
}
