// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { legalMoves, moveToString, type Color } from '@ligungi/engine';
import { DAY_MS } from '@ligungi/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openDatabase, type Db } from '../src/db.ts';
import { Games, type NewGame } from '../src/games.ts';
import type { GameRoom } from '../src/room.ts';
import { Users } from '../src/users.ts';

const SECOND = 1000;

let games: Games | undefined;
afterEach(() => {
  games?.close();
  games = undefined;
});

const open = (db: Db, clock: { now: number }) => {
  const users = new Users(db, () => clock.now);
  const broadcast = vi.fn();
  const presenceChanged = vi.fn();
  games = new Games(db, users, { now: () => clock.now, abortAfterMs: 60 * SECOND, claimAfterMs: 30 * SECOND, broadcast, presenceChanged });
  return { games, users, broadcast, presenceChanged };
};
const setup = () => {
  const clock = { now: Date.UTC(2026, 11, 10) };
  const db = openDatabase(':memory:');
  return { clock, db, ...open(db, clock) };
};

const game = (overrides: Partial<NewGame> = {}): NewGame => ({
  mode: 'intro',
  rated: false,
  timeControl: { initial: 60, increment: 0 },
  daysPerMove: null,
  freeDraft: false,
  players: { white: { sessionId: 'w', userId: null, name: 'Anonymous' }, black: { sessionId: 'b', userId: null, name: 'Anonymous' } },
  ...overrides,
});
const playOne = (room: GameRoom) => {
  const move = moveToString(legalMoves(room.game.position)[0]!);
  expect(room.move(room.game.position.turn, move, room.plies)).toBeNull();
};
/** A game whose clocks run: both have moved, and it is White's turn. */
const underWay = (overrides: Partial<NewGame> = {}) => {
  const base = setup();
  const room = base.games.create(game(overrides));
  for (const color of ['white', 'black'] as const) room.setPresence(color, true);
  playOne(room);
  playOne(room);
  return { ...base, room };
};

describe('a player out of time, before the timer ends the game', () => {
  const actions: Array<[string, (room: GameRoom, color: Color) => unknown]> = [
    ['accept a draw', (room, color) => room.draw(color, 'accept')],
    ['resign', (room, color) => room.resign(color)],
    ['ask for a takeback', (room, color) => room.takeback(color, 'offer')],
    ['queue moves', (room, color) => room.queue(color, [], room.plies)],
    ['go berserk', (room, color) => room.goBerserk(color)],
  ];

  it.each(actions)('cannot %s: the game is lost on time', (_name, act) => {
    const { clock, room } = underWay();
    room.draw('black', 'offer');
    clock.now += 61 * SECOND;
    expect(act(room, 'white')).toBe('gameOver');
    expect(room.outcome).toEqual({ winner: 'black', reason: 'timeout' });
  });

  it('cannot claim the game against an absent opponent, nor does the opponent change how it ends', () => {
    const claimed = underWay();
    claimed.room.setPresence('black', false);
    claimed.clock.now += 61 * SECOND;
    expect(claimed.room.claim('white')).toBe('gameOver');
    expect(claimed.room.outcome).toEqual({ winner: 'black', reason: 'timeout' });

    const resigned = underWay();
    resigned.clock.now += 61 * SECOND;
    expect(resigned.room.resign('black')).toBe('gameOver');
    expect(resigned.room.outcome).toEqual({ winner: 'black', reason: 'timeout' });
  });

  it('cannot queue a move past the deadline of a correspondence game', () => {
    const { clock, room } = underWay({ timeControl: null, daysPerMove: 1 });
    clock.now += DAY_MS;
    const move = moveToString(legalMoves(room.game.position)[0]!);
    expect(room.queue('white', [move], room.plies)).toBe('gameOver');
    expect(room.plies).toBe(2);
    expect(room.outcome).toEqual({ winner: 'black', reason: 'timeout' });
  });
});

describe('players coming and going', () => {
  it('is told without saving the game', () => {
    const { clock, db, room, broadcast, presenceChanged } = underWay();
    const saved = () => (db.prepare('select updated_at from games where id = ?').get(room.id) as { updated_at: number }).updated_at;
    const before = saved();
    broadcast.mockClear();
    presenceChanged.mockClear();
    clock.now += SECOND;
    room.setPresence('black', false);
    expect(presenceChanged).toHaveBeenCalledTimes(1);
    // Away long enough for White to claim the game: told too, and nothing to save either.
    clock.now += 31 * SECOND;
    room.tick();
    expect(presenceChanged).toHaveBeenCalledTimes(2);
    expect(room.canClaim('white')).toBe(true);
    room.resign('white');
    const ended = saved();
    clock.now += SECOND;
    room.setPresence('white', false);
    expect(presenceChanged).toHaveBeenCalledTimes(3);
    expect(broadcast).toHaveBeenCalledTimes(1);
    expect([before < ended, saved()]).toEqual([true, ended]);
  });

  it('reads the rating of a new account only for the games it takes over', () => {
    const { games: rooms, users } = setup();
    const mine = rooms.create(game());
    for (let i = 0; i < 3; i++)
      rooms.create(
        game({ players: { white: { sessionId: 'x', userId: null, name: 'Anonymous' }, black: { sessionId: 'y', userId: null, name: 'Anonymous' } } }),
      );
    const user = users.create('Gon', 'x')!;
    const rating = vi.spyOn(users, 'rating');
    rooms.claimSeats('w', user);
    expect(rating).toHaveBeenCalledTimes(1);
    expect(mine.seats.white.userId).toBe(user.id);
  });
});

describe('a restart', () => {
  it('keeps the time already spent on the move under way', () => {
    const { clock, db, games: rooms, room } = underWay();
    clock.now += 50 * SECOND;
    rooms.close();
    // The time the server is down is nobody's.
    clock.now += 40 * SECOND;
    const again = open(db, clock).games.get(room.id)!;
    expect(again.clock!.timeLeft('white', clock.now)).toBe(10 * SECOND);
    expect(again.clock!.timeLeft('black', clock.now)).toBe(60 * SECOND);
  });
});
