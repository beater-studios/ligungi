// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { moveToString, opposite, type AfterDraft, type Color, type Mode } from '@ligungi/engine';
import { BOOKMARKS_MAX, type BookmarkedGame, type BookmarkView, type GameSummary, type TimeControl } from '@ligungi/protocol';
import { attempt } from './attempt.ts';
import { transaction, type Db } from './db.ts';
import { updateRating, PROVISIONAL_DEVIATION } from './glicko.ts';
import { randomId } from './ids.ts';
import { GameRoom, UNTIMED_LIVE_MS, type RoomInit, type Seat } from './room.ts';
import type { Users } from './users.ts';
import { GameHistory, rowOutcome, seatFrom, timeControlOf, type GameRow } from './game-history.ts';
import { GameSignals } from './game-signals.ts';

export interface Player {
  readonly sessionId: string;
  readonly userId: string | null;
  readonly name: string;
}

export interface NewGame {
  readonly mode: Mode;
  readonly rated: boolean;
  readonly timeControl: TimeControl | null;
  readonly daysPerMove: number | null;
  readonly freeDraft: boolean;
  readonly doneWithLast?: boolean;
  readonly fullDraft?: boolean;
  readonly afterDraft?: AfterDraft;
  readonly blindDraft?: boolean;
  readonly partialBetrayal?: boolean;
  readonly players: Record<Color, Player>;
  /** Who places or moves first: White, unless a casual game drew Black (`GameSettings.randomFirst`). */
  readonly firstPlayer?: Color;
  /** The Arena pairing this game, if any. */
  readonly arena?: string;
  /** The Swiss tournament pairing this game, if any. */
  readonly swiss?: string;
}

export interface GamesOptions {
  readonly now: () => number;
  readonly abortAfterMs: number;
  readonly claimAfterMs: number;
  /** Overrides `ABANDON_AFTER_MS` (tests). */
  readonly abandonAfterMs?: number;
  /** Pushes the new state of a room to its subscribers. */
  readonly broadcast: (room: GameRoom) => void;
  /** The same when only who is there changed, which nobody away from the game's page is told. */
  readonly presenceChanged?: (room: GameRoom) => void;
  /** A player changed their queue of moves, which only their own pages show. */
  readonly queueChanged?: (room: GameRoom, color: Color) => void;
  /** Called after players' ratings change: a rated game ended or one was voided. */
  readonly ratingsChanged?: (userIds: readonly string[]) => void;
  /** A game is over, ended or aborted, after it was saved and broadcast. */
  readonly finished?: (room: GameRoom) => void;
}

/** Finished games kept in memory after being loaded, for quick access (views, rematch offers). */
const FINISHED_CACHE = 500;

/** How long until a game that could not be saved is tried again. */
const SAVE_RETRY_MS = 5_000;

/** The stored queues of moves; anything unreadable counts as no queue, so a bad row never blocks loading a game. */
const draftQueueFrom = (text: string | null): Record<Color, readonly string[]> | null => {
  if (!text) return null;
  try {
    const value = JSON.parse(text) as Partial<Record<Color, unknown>>;
    const list = (entry: unknown): string[] => (Array.isArray(entry) ? entry.filter((move): move is string => typeof move === 'string') : []);
    return { white: list(value.white), black: list(value.black) };
  } catch {
    return null;
  }
};

export class Games {
  readonly #db: Db;
  readonly #users: Users;
  readonly #options: GamesOptions;
  readonly #rooms = new Map<string, GameRoom>();
  /** Games whose failure to load was already logged. */
  readonly #unreadable = new Set<string>();
  /** Games whose last change is not in the database yet, because saving it failed. */
  readonly #unsaved = new Set<GameRoom>();
  /** Games that ended and whose end (the ratings, the fair play signals and the game) is not in the database yet. */
  readonly #unsettled = new Set<GameRoom>();
  /** The games created by the `together` running now. */
  #created: GameRoom[] | null = null;
  #saveTimer: ReturnType<typeof setTimeout> | null = null;
  /** The finished games as stored, for the lists, search and statistics. */
  readonly history: GameHistory;
  /** The fair play signals of rated live games, for the moderators. */
  readonly signals: GameSignals;

  constructor(db: Db, users: Users, options: GamesOptions) {
    this.#db = db;
    this.#users = users;
    this.#options = options;
    this.history = new GameHistory(db, (id) => this.#rooms.get(id));
    this.signals = new GameSignals(db, options.now);
    const rows = db.prepare("select * from games where status = 'started'").all() as unknown as GameRow[];
    for (const row of rows) {
      const room = this.#load(row);
      if (room) this.#rooms.set(row.id, room);
    }
    this.#countBoardMoves();
  }

  /**
   * Games finished before `board_moves` existed get it once, by replaying them; afterwards every save stores it. Only
   * rated games feed the statistics that read it.
   */
  #countBoardMoves(): void {
    const rows = this.#db.prepare("select * from games where status = 'ended' and rated = 1 and board_moves is null").all() as unknown as GameRow[];
    const update = this.#db.prepare('update games set board_moves = ? where id = ?');
    for (const row of rows) {
      // A game that cannot be replayed is skipped (its length stays unknown): a statistic must never stop the server.
      try {
        const room = this.#roomFrom(row);
        update.run(room.boardMoves, row.id);
        room.dispose();
      } catch (error) {
        console.error(`could not count the board moves of game ${row.id}`, error);
      }
    }
  }

  /**
   * Runs `work`, which creates games and stores what goes with them, in one transaction (`transaction`): if it throws,
   * nothing of it stays, the games included.
   */
  together<T>(work: () => T): T {
    if (this.#created) return work();
    const created: GameRoom[] = [];
    this.#created = created;
    try {
      return transaction(this.#db, work);
    } catch (error) {
      for (const room of created) {
        room.dispose();
        this.#rooms.delete(room.id);
      }
      throw error;
    } finally {
      this.#created = null;
    }
  }

  create(game: NewGame): GameRoom {
    return this.together(() => this.#create(game));
  }

  #create(game: NewGame): GameRoom {
    const seat = (color: Color): Seat => {
      const player = game.players[color];
      const rating = player.userId ? this.#users.rating(player.userId, game.mode) : null;
      return {
        sessionId: player.sessionId,
        userId: player.userId,
        name: player.name,
        rating: rating ? Math.round(rating.rating) : null,
        provisional: rating ? rating.deviation > PROVISIONAL_DEVIATION : false,
        ratingDiff: null,
      };
    };
    const room = new GameRoom(
      {
        id: this.#newId(),
        mode: game.mode,
        rated: game.rated,
        timeControl: game.timeControl,
        daysPerMove: game.daysPerMove,
        firstPlayer: game.firstPlayer ?? 'white',
        freeDraft: game.freeDraft,
        doneWithLast: game.doneWithLast ?? false,
        fullDraft: game.fullDraft ?? false,
        afterDraft: game.afterDraft ?? 'first',
        blindDraft: game.blindDraft ?? false,
        partialBetrayal: game.partialBetrayal ?? false,
        seats: { white: seat('white'), black: seat('black') },
        createdAt: this.#options.now(),
        arena: game.arena ?? null,
        swiss: game.swiss ?? null,
      },
      this.#hooks(),
    );
    this.#created?.push(room);
    this.#remember(room);
    this.#persist(room);
    return room;
  }

  /** Saves a game in progress now, for what changes without a move: what its pages reported, read by the moderators. */
  save(id: string): void {
    const room = this.#rooms.get(id);
    if (room && room.status === 'started') this.#persist(room);
  }

  get(id: string): GameRoom | undefined {
    const cached = this.#rooms.get(id);
    if (cached) {
      this.#remember(cached);
      return cached;
    }
    const row = this.#db.prepare('select * from games where id = ?').get(id) as GameRow | undefined;
    if (!row) return undefined;
    const room = this.#load(row);
    if (room) this.#remember(room);
    return room;
  }

  /** Rooms currently held in memory (ongoing plus recently used finished ones). */
  get cachedCount(): number {
    return this.#rooms.size;
  }

  /** Those of `ids` the player has a seat in, without loading any. */
  seatedIn(userId: string, ids: readonly string[]): string[] {
    const seated = this.#db.prepare('select 1 from games where id = ?1 and (white_user = ?2 or black_user = ?2)');
    return ids.filter((id) => seated.get(id, userId) !== undefined);
  }

  hasOngoing(userId: string): boolean {
    return this.ongoing().some((room) => Object.values(room.seats).some((seat) => seat.userId === userId));
  }

  /** Detaches a deleted account from its finished games: they stay in the history under an anonymous name. */
  anonymizeUser(userId: string, anonymousName: string): void {
    // What is still to be saved goes in with the account it belongs to, not after it is gone.
    for (const room of [...this.#unsaved]) this.#keep(room);
    // The fair play signals are the player's own and go with the account (`Users.delete`); the opponent's stay.
    for (const color of ['white', 'black'] as const) {
      this.#db.prepare(`update games set ${color}_user = null, ${color}_name = ? where ${color}_user = ?`).run(anonymousName, userId);
    }
    for (const [id, room] of this.#rooms) {
      if (room.status !== 'started' && Object.values(room.seats).some((seat) => seat.userId === userId)) {
        room.dispose();
        this.#rooms.delete(id);
      }
    }
  }

  /** A renamed account: its ongoing games show the new name; finished ones are read again from the database. */
  renameUser(userId: string, name: string): void {
    for (const [id, room] of this.#rooms) {
      if (!Object.values(room.seats).some((seat) => seat.userId === userId)) continue;
      if (room.status === 'started') room.renameSeat(userId, name);
      else {
        room.dispose();
        this.#rooms.delete(id);
      }
    }
  }

  /** A suspended player loses every game in progress (or it is aborted, before both players have moved). */
  forfeitAll(userId: string): void {
    for (const room of this.ongoing()) {
      const color = (['white', 'black'] as const).find((c) => room.seats[c].userId === userId);
      if (color) room.forfeit(color);
    }
  }

  /**
   * Voids a finished rated game won by cheating: both players' rating changes from it are undone on their current
   * rating (the victim gets the points back, the cheater loses those gained), and it leaves the statistics.
   */
  voidGame(id: string): GameRoom | 'gameNotFound' | 'gameNotVoidable' {
    const room = this.get(id);
    if (!room) return 'gameNotFound';
    if (room.status !== 'ended' || !room.rated || room.voided) return 'gameNotVoidable';
    transaction(this.#db, () => {
      for (const seat of Object.values(room.seats)) {
        if (!seat.userId || seat.ratingDiff === null) continue;
        const current = this.#users.rating(seat.userId, room.mode);
        this.#users.saveRating(seat.userId, room.mode, { ...current, rating: current.rating - seat.ratingDiff });
      }
      this.#db.prepare('update games set voided = 1 where id = ?').run(id);
    });
    room.voided = true;
    this.#options.ratingsChanged?.(Object.values(room.seats).flatMap((seat) => (seat.userId ? [seat.userId] : [])));
    return room;
  }

  /** Moves anonymous seats to a new session id after login, signup or logout. */
  rebindSession(from: string, to: string): void {
    for (const room of this.#rooms.values()) room.rebindSession(from, to);
  }

  /** A guest's games still being played become the new account's, as they sign up. */
  claimSeats(sessionId: string, user: { readonly id: string; readonly name: string }): void {
    for (const room of this.#rooms.values()) {
      if (!room.claimableSeat(sessionId)) continue;
      const rating = this.#users.rating(user.id, room.mode);
      room.claimSeat(sessionId, user, { rating: rating.rating, provisional: rating.deviation > PROVISIONAL_DEVIATION });
    }
  }

  /** Keeps ongoing rooms and the most recently used finished ones; older finished rooms are dropped. */
  #remember(room: GameRoom): void {
    this.#rooms.delete(room.id);
    this.#rooms.set(room.id, room);
    let finished = 0;
    for (const cached of this.#rooms.values()) if (cached.status !== 'started') finished++;
    for (const [id, cached] of this.#rooms) {
      if (finished <= FINISHED_CACHE) break;
      if (cached.status === 'started') continue;
      cached.dispose();
      this.#rooms.delete(id);
      finished--;
    }
  }

  ongoing(): GameRoom[] {
    return [...this.#rooms.values()].filter((room) => room.status === 'started');
  }

  /**
   * Games being played right now: correspondence games are left out, since a player in one is not busy for the days it
   * lasts (they stay free to challenge, and the TV and the live counts show only games played at the board).
   */
  live(): GameRoom[] {
    const now = this.#options.now();
    return this.ongoing().filter((room) => room.liveAt(now));
  }

  /**
   * When the live list next changes with no event of its own (a game without a clock leaving it `UNTIMED_LIVE_MS` after
   * its last move), or `null` when nothing will.
   */
  nextLiveExpiry(): number | null {
    const times = this.live()
      .filter((room) => room.clock === null)
      .map((room) => room.lastMoveAt + UNTIMED_LIVE_MS);
    return times.length ? Math.min(...times) : null;
  }

  playingFor(sessionId: string, userId: string | null): GameSummary[] {
    return this.ongoing()
      .filter((room) => room.colorOf(sessionId, userId) !== null)
      .map((room) => room.summary());
  }

  /** The game a player has on the board now, a correspondence one aside; the latest when there are several. */
  liveGameOf(userId: string): string | null {
    const rooms = this.ongoing().filter((room) => room.daysPerMove === null && room.colorOf('', userId) !== null);
    return rooms.sort((a, b) => b.createdAt - a.createdAt)[0]?.id ?? null;
  }

  exists(id: string): boolean {
    return this.#rooms.has(id) || Boolean(this.#db.prepare('select 1 from games where id = ?').get(id));
  }

  bookmark(userId: string, gameId: string): BookmarkView {
    const row = this.#db.prepare('select note from game_bookmarks where user_id = ? and game_id = ?').get(userId, gameId) as { note: string } | undefined;
    return row ? { bookmarked: true, note: row.note } : { bookmarked: false, note: '' };
  }

  /** Bookmarks a game for a player, or changes the note of one already bookmarked. */
  saveBookmark(userId: string, gameId: string, note: string): BookmarkView | 'tooManyBookmarks' {
    const now = this.#options.now();
    // The list shows no more than these: one past them would be saved where nobody finds it.
    const { others } = this.#db
      .prepare(
        'select count(*) as others from game_bookmarks where user_id = ?1 and not exists (select 1 from game_bookmarks where user_id = ?1 and game_id = ?2)',
      )
      .get(userId, gameId) as { others: number };
    if (others >= BOOKMARKS_MAX) return 'tooManyBookmarks';
    this.#db
      .prepare(
        `insert into game_bookmarks (user_id, game_id, note, created_at, updated_at) values (?, ?, ?, ?, ?)
         on conflict (user_id, game_id) do update set note = excluded.note, updated_at = excluded.updated_at`,
      )
      .run(userId, gameId, note, now, now);
    return { bookmarked: true, note };
  }

  removeBookmark(userId: string, gameId: string): BookmarkView {
    this.#db.prepare('delete from game_bookmarks where user_id = ? and game_id = ?').run(userId, gameId);
    return { bookmarked: false, note: '' };
  }

  /** A player's bookmarked games, newest bookmark first, each as it stands now (an ongoing game included). */
  bookmarks(userId: string): BookmarkedGame[] {
    const rows = this.#db
      .prepare(
        `select games.*, game_bookmarks.note as bookmark_note, game_bookmarks.created_at as bookmarked_at from game_bookmarks
         join games on games.id = game_bookmarks.game_id
         where game_bookmarks.user_id = ? order by game_bookmarks.created_at desc, game_bookmarks.rowid desc limit ?`,
      )
      .all(userId, BOOKMARKS_MAX) as unknown as Array<GameRow & { bookmark_note: string; bookmarked_at: number }>;
    return rows.map((row) => ({
      game: this.#rooms.get(row.id)?.summary() ?? this.history.summaryOf(row),
      note: row.bookmark_note,
      bookmarkedAt: row.bookmarked_at,
    }));
  }

  /** Stops timers, saves what is still only in memory and forgets the rooms. */
  close(): void {
    if (this.#saveTimer) clearTimeout(this.#saveTimer);
    for (const room of this.#unsaved) attempt(`saving game ${room.id}`, () => this.#store(room));
    for (const room of this.#rooms.values()) {
      room.dispose();
      // The clock as it stands: the time spent since the last move would be given back otherwise. And what the pages
      // reported since then.
      if (room.status === 'started' && room.clock?.running) attempt(`saving game ${room.id}`, () => this.#persist(room));
      else this.signals.save(room);
    }
    this.#rooms.clear();
  }

  #newId(): string {
    let id = randomId(8);
    while (this.#rooms.has(id) || this.#db.prepare('select 1 from games where id = ?').get(id)) id = randomId(8);
    return id;
  }

  #hooks() {
    return {
      now: this.#options.now,
      abortAfterMs: this.#options.abortAfterMs,
      claimAfterMs: this.#options.claimAfterMs,
      look: (userId: string) => this.#users.looks.look(userId),
      ...(this.#options.abandonAfterMs === undefined ? {} : { abandonAfterMs: this.#options.abandonAfterMs }),
      onChange: (room: GameRoom) => {
        this.#keep(room);
        this.#options.broadcast(room);
      },
      onPresence: (room: GameRoom) => (this.#options.presenceChanged ?? this.#options.broadcast)(room),
      onQueue: (room: GameRoom, color: Color) => {
        this.#keep(room);
        this.#options.queueChanged?.(room, color);
      },
      // Saved by `onChange`, which follows it: the ratings are only changed together with the end of the game.
      onEnd: (room: GameRoom) => {
        this.#unsettled.add(room);
      },
      onRematch: (room: GameRoom) => this.#rematch(room).id,
      onFinish: (room: GameRoom) => {
        if (room.status === 'aborted' && room.signals) this.signals.drop(room.id);
        this.#options.finished?.(room);
      },
    };
  }

  #rematch(room: GameRoom): GameRoom {
    const player = (seat: Seat): Player => ({ sessionId: seat.sessionId, userId: seat.userId, name: seat.name });
    return this.create({
      mode: room.mode,
      rated: room.rated,
      timeControl: room.timeControl,
      daysPerMove: room.daysPerMove,
      freeDraft: room.freeDraft,
      doneWithLast: room.doneWithLast,
      fullDraft: room.fullDraft,
      afterDraft: room.afterDraft,
      blindDraft: room.blindDraft,
      partialBetrayal: room.partialBetrayal,
      players: { white: player(room.seats.black), black: player(room.seats.white) },
    });
  }

  #rate(room: GameRoom): void {
    const { white, black } = room.seats;
    if (!room.rated || !room.outcome || !white.userId || !black.userId) return;
    const before = { white: this.#users.rating(white.userId, room.mode), black: this.#users.rating(black.userId, room.mode) };
    const score = (color: Color): 0 | 0.5 | 1 => (room.outcome!.winner === null ? 0.5 : room.outcome!.winner === color ? 1 : 0);
    for (const color of ['white', 'black'] as const) {
      const seat = room.seats[color];
      const updated = updateRating(before[color], before[opposite(color)], score(color));
      this.#users.saveRating(seat.userId!, room.mode, { ...updated, games: before[color].games + 1 }, true);
      seat.ratingDiff = Math.round(updated.rating) - Math.round(before[color].rating);
    }
  }

  /**
   * Saves how the game ended in one transaction: a restart in the middle would bring the game back unfinished with its
   * players already rated, and end it again.
   */
  #settle(room: GameRoom): void {
    try {
      transaction(this.#db, () => {
        this.#rate(room);
        this.#persist(room);
        attempt(`fair play signals of game ${room.id}`, () => this.signals.finish(room));
      });
    } catch (error) {
      for (const seat of Object.values(room.seats)) seat.ratingDiff = null;
      throw error;
    }
    this.#unsettled.delete(room);
    const rated = Object.values(room.seats).flatMap((seat) => (seat.ratingDiff !== null && seat.userId ? [seat.userId] : []));
    if (rated.length) attempt(`telling the ratings of game ${room.id}`, () => this.#options.ratingsChanged?.(rated));
  }

  #store(room: GameRoom): void {
    if (this.#unsettled.has(room)) this.#settle(room);
    else this.#persist(room);
  }

  /**
   * The room of a stored game, or `undefined` when its moves cannot be replayed: it counts as not found, and stays in
   * the database as it is, for a corrected server to load it again.
   */
  #load(row: GameRow): GameRoom | undefined {
    try {
      return this.#roomFrom(row);
    } catch (error) {
      if (!this.#unreadable.has(row.id)) console.error(`could not load game ${row.id}`, error);
      this.#unreadable.add(row.id);
      return undefined;
    }
  }

  #roomFrom(row: GameRow): GameRoom {
    const init: RoomInit = {
      id: row.id,
      mode: row.mode,
      rated: row.rated === 1,
      timeControl: timeControlOf(row),
      firstPlayer: row.first_player,
      freeDraft: row.free_draft === 1,
      doneWithLast: row.done_with_last === 1,
      fullDraft: row.full_draft === 1,
      afterDraft: row.after_draft,
      blindDraft: row.blind_draft === 1,
      partialBetrayal: row.partial_betrayal === 1,
      seats: { white: seatFrom(row, 'white'), black: seatFrom(row, 'black') },
      createdAt: row.created_at,
      moves: row.moves ? row.moves.split(' ') : [],
      status: row.status,
      outcome: rowOutcome(row),
      clock: row.clock_white === null || row.clock_black === null ? null : { white: row.clock_white, black: row.clock_black, running: row.clock_running },
      daysPerMove: row.days_per_move,
      deadline: row.deadline,
      rematchId: row.rematch_id,
      endedAt: row.ended_at,
      voided: row.voided === 1,
      draftQueue: draftQueueFrom(row.draft_queue),
      arena: row.arena_id,
      swiss: row.swiss_id,
      berserk: row.berserk ? { white: row.berserk.includes('w'), black: row.berserk.includes('b') } : null,
      signals: row.status === 'started' ? this.signals.load(row.id) : null,
      lastMoveAt: row.last_move_at ?? row.updated_at,
    };
    return new GameRoom(init, this.#hooks());
  }

  /**
   * Saves a change already played. If that fails the game goes on for both players and is saved a little later: its end
   * in particular has no later change to be saved with, and a restart would bring the game back unfinished.
   */
  #keep(room: GameRoom): void {
    const unsettled = this.#unsettled.has(room);
    if (attempt(`saving game ${room.id}`, () => this.#store(room))) {
      // Its players saw it end without the change to their ratings.
      if (this.#unsaved.delete(room) && unsettled) this.#options.broadcast(room);
      return;
    }
    this.#unsaved.add(room);
    if (this.#saveTimer) return;
    this.#saveTimer = setTimeout(() => {
      this.#saveTimer = null;
      for (const unsaved of [...this.#unsaved]) this.#keep(unsaved);
    }, SAVE_RETRY_MS);
    this.#saveTimer.unref();
  }

  #persist(room: GameRoom): void {
    const now = this.#options.now();
    const clock = room.clock?.view(now) ?? null;
    const { white, black } = room.seats;
    const moves = room.game.moves.map(moveToString).join(' ');
    this.#db
      .prepare(
        `insert into games (id, mode, rated, clock_initial, clock_increment, clock_byoyomi, clock_periods, first_player, free_draft, done_with_last, full_draft, after_draft, blind_draft, partial_betrayal,
          white_session, white_user, white_name, white_rating, white_provisional, white_diff,
          black_session, black_user, black_name, black_rating, black_provisional, black_diff,
          moves, status, winner, reason, clock_white, clock_black, clock_running, days_per_move, deadline, rematch_id,
          created_at, ended_at, updated_at, board_moves, draft_queue, arena_id, berserk, last_move_at, swiss_id)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         on conflict (id) do update set white_session = excluded.white_session, black_session = excluded.black_session,
          white_user = excluded.white_user, white_name = excluded.white_name, white_rating = excluded.white_rating,
          white_provisional = excluded.white_provisional, black_user = excluded.black_user, black_name = excluded.black_name,
          black_rating = excluded.black_rating, black_provisional = excluded.black_provisional,
          white_diff = excluded.white_diff, black_diff = excluded.black_diff,
          moves = excluded.moves, status = excluded.status, winner = excluded.winner, reason = excluded.reason,
          clock_white = excluded.clock_white, clock_black = excluded.clock_black, clock_running = excluded.clock_running,
          deadline = excluded.deadline, rematch_id = excluded.rematch_id, ended_at = excluded.ended_at, updated_at = excluded.updated_at,
          board_moves = excluded.board_moves, draft_queue = excluded.draft_queue, berserk = excluded.berserk,
          last_move_at = excluded.last_move_at`,
      )
      .run(
        room.id,
        room.mode,
        room.rated ? 1 : 0,
        room.timeControl?.initial ?? null,
        room.timeControl?.increment ?? null,
        room.timeControl?.byoyomi ?? null,
        room.timeControl?.periods ?? null,
        room.firstPlayer,
        room.freeDraft ? 1 : 0,
        room.doneWithLast ? 1 : 0,
        room.fullDraft ? 1 : 0,
        room.afterDraft,
        room.blindDraft ? 1 : 0,
        room.partialBetrayal ? 1 : 0,
        white.sessionId,
        white.userId,
        white.name,
        white.rating,
        white.provisional ? 1 : 0,
        white.ratingDiff,
        black.sessionId,
        black.userId,
        black.name,
        black.rating,
        black.provisional ? 1 : 0,
        black.ratingDiff,
        moves,
        room.status,
        room.outcome?.winner ?? null,
        room.outcome?.reason ?? null,
        clock?.white ?? null,
        clock?.black ?? null,
        clock?.running ?? null,
        room.daysPerMove,
        room.deadline,
        room.rematchId,
        room.createdAt,
        room.endedAt,
        now,
        room.status === 'ended' ? room.boardMoves : null,
        room.draftQueue.white.length || room.draftQueue.black.length ? JSON.stringify(room.draftQueue) : null,
        room.arena,
        `${room.berserk.white ? 'w' : ''}${room.berserk.black ? 'b' : ''}` || null,
        room.lastMoveAt,
        room.swiss,
      );
    this.signals.save(room);
  }
}
