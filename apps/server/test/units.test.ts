// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { Clock } from '../src/clock.ts';
import { MIGRATIONS, openDatabase } from '../src/db.ts';
import { Games, type Player } from '../src/games.ts';
import { ABANDON_AFTER_MS, UNTIMED_LIVE_MS } from '../src/room.ts';
import { applyMove, initialPosition, legalMoves, moveToString, toFen, type Position } from '@ligungi/engine';
import { DEFAULT_RATING, updateRating } from '../src/glicko.ts';
import { base32Decode, base32Encode, hotp, matchStep, newRecoveryCodes, normalizeCode, otpauthUri, TOTP_STEP_MS } from '../src/totp.ts';
import { TV_LINGER_MS, Tv } from '../src/tv.ts';
import { TwoFactor } from '../src/two-factor.ts';
import { Users } from '../src/users.ts';
import { parseCookies, sessionIdFrom, sessionIdOf, Sessions } from '../src/auth.ts';
import { randomId } from '../src/ids.ts';

describe('ids and cookies', () => {
  it('draws ids of the asked length from the alphabet only', () => {
    for (const length of [1, 8, 24, 200]) expect(randomId(length)).toMatch(new RegExp(`^[a-km-zA-HJ-NP-Z2-9]{${length}}$`));
  });

  it('keeps a cookie named like an object property as a plain key', () => {
    const cookies = parseCookies('__proto__=x; constructor=y; sid=abc');
    expect(cookies.get('sid')).toBe('abc');
    expect(cookies.get('__proto__')).toBe('x');
    expect(cookies.get('constructor')).toBe('y');
  });
});

describe('clock', () => {
  it('charges the mover, adds the increment and keeps running for consecutive draft moves', () => {
    const clock = new Clock({ initial: 60, increment: 2 });
    clock.start('white', 0);
    clock.press('white', 'black', 10_000);
    expect(clock.view(10_000)).toEqual({ white: 52_000, black: 60_000, running: 'black' });
    clock.press('black', 'black', 15_000);
    expect(clock.view(20_000)).toEqual({ white: 52_000, black: 52_000, running: 'black' });
    clock.stop(20_000);
    expect(clock.view(99_000).running).toBeNull();
    expect(clock.timeLeft('black', 99_000)).toBe(52_000);
  });

  it('runs byo-yomi: the main time first, then a period that resets after each move and is lost when overrun', () => {
    const clock = new Clock({ initial: 60, increment: 0, byoyomi: 10, periods: 2 });
    expect(clock.view(0)).toEqual({ white: 80_000, black: 80_000, running: null });
    clock.start('white', 0);
    // Within the main time: no increment, nothing else changes.
    clock.press('white', 'black', 20_000);
    expect(clock.timeLeft('white', 20_000)).toBe(60_000);
    clock.press('black', 'white', 20_000);
    // 45 s used: the 40 s of main time and 5 s of the first period. The move resets the period.
    clock.press('white', 'black', 65_000);
    expect(clock.timeLeft('white', 65_000)).toBe(20_000);
    clock.press('black', 'white', 65_000);
    // 13 s: the first period is overrun and gone; the second one starts full again.
    clock.press('white', 'black', 78_000);
    expect(clock.timeLeft('white', 78_000)).toBe(10_000);
    clock.press('black', 'white', 78_000);
    // The last period overrun: the flag falls.
    expect(clock.timeLeft('white', 88_000)).toBe(0);
    // Extra time would count as periods, so it is not given.
    clock.add('black', 15_000);
    expect(clock.timeLeft('black', 88_000)).toBe(80_000);
  });

  it('never reports negative time', () => {
    const clock = new Clock({ initial: 60, increment: 0 });
    clock.start('white', 0);
    expect(clock.timeLeft('white', 120_000)).toBe(0);
  });
});

describe('glicko-2', () => {
  it('moves ratings in the expected direction and shrinks the deviation', () => {
    const win = updateRating(DEFAULT_RATING, DEFAULT_RATING, 1);
    const loss = updateRating(DEFAULT_RATING, DEFAULT_RATING, 0);
    const draw = updateRating(DEFAULT_RATING, DEFAULT_RATING, 0.5);
    expect(win.rating).toBeGreaterThan(1500);
    expect(loss.rating).toBeLessThan(1500);
    expect(Math.round(draw.rating)).toBe(1500);
    expect(win.deviation).toBeLessThan(350);
    expect(Math.round(win.rating - 1500)).toBe(Math.round(1500 - loss.rating));
  });

  it('matches the reference example of the Glicko-2 paper for one game', () => {
    const player = { rating: 1500, deviation: 200, volatility: 0.06 };
    const updated = updateRating(player, { rating: 1400, deviation: 30, volatility: 0.06 }, 1);
    expect(updated.rating).toBeGreaterThan(1500);
    expect(updated.deviation).toBeLessThan(200);
    expect(updated.volatility).toBeCloseTo(0.06, 3);
  });
});

describe('totp', () => {
  const rfcSecret = Buffer.from('12345678901234567890');

  it('matches the HOTP test values of RFC 4226', () => {
    const expected = ['755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489'];
    expect(expected.map((_, counter) => hotp(rfcSecret, counter))).toEqual(expected);
  });

  it('matches the SHA-1 TOTP test values of RFC 6238', () => {
    const cases: Array<[number, string]> = [
      [59, '94287082'],
      [1111111109, '07081804'],
      [1111111111, '14050471'],
      [1234567890, '89005924'],
      [2000000000, '69279037'],
    ];
    for (const [seconds, code] of cases) expect(hotp(rfcSecret, Math.floor((seconds * 1000) / TOTP_STEP_MS), 8)).toBe(code);
  });

  it('round-trips base32 and accepts a code one step around now', () => {
    expect(base32Encode(rfcSecret)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Decode('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ')).toEqual(rfcSecret);
    const secret = base32Encode(rfcSecret);
    const now = 1_700_000_000_000;
    const step = Math.floor(now / TOTP_STEP_MS);
    for (const offset of [-1, 0, 1]) expect(matchStep(secret, hotp(rfcSecret, step + offset), now)).toBe(step + offset);
    expect(matchStep(secret, hotp(rfcSecret, step + 2), now)).toBeNull();
    expect(matchStep(secret, '12345', now)).toBeNull();
    expect(otpauthUri('Gon', secret)).toBe(`otpauth://totp/ligungi:Gon?secret=${secret}&issuer=ligungi`);
  });

  it('makes ten distinct recovery codes, typed back in any case and spacing', () => {
    const codes = newRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^[a-z2-7]{5}-[a-z2-7]{5}$/);
    expect(normalizeCode(' ABCDE - fghij ')).toBe('abcdefghij');
  });
});

describe('two-step verification keys', () => {
  const now = 1_700_000_000_000;
  const codeOf = (secret: string, steps = 0) => hotp(base32Decode(secret), Math.floor(now / TOTP_STEP_MS) + steps);
  const stored = (db: ReturnType<typeof openDatabase>) => (db.prepare('select secret from two_factor').get() as { secret: string }).secret;

  it('are stored encrypted, those from before the server had a key included', () => {
    const db = openDatabase(':memory:');
    const user = new Users(db, () => now).create('Gon', 'x')!.id;
    const secret = new TwoFactor(db, () => now).begin(user)!;
    expect(stored(db)).toBe(secret);
    const key = randomBytes(32);
    const twoFactor = new TwoFactor(db, () => now, key);
    expect(stored(db)).not.toContain(secret);
    expect(Array.isArray(twoFactor.confirm(user, codeOf(secret)))).toBe(true);
    // The next start reads them with the same key.
    expect(new TwoFactor(db, () => now, key).verify(user, codeOf(secret, 1))).toBe(true);
    twoFactor.disable(user);
    const next = twoFactor.begin(user)!;
    expect(stored(db)).not.toContain(next);
    db.close();
  });

  it('that cannot be read leave the recovery codes working, and say so in the log', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const db = openDatabase(':memory:');
    const user = new Users(db, () => now).create('Gon', 'x')!.id;
    const first = new TwoFactor(db, () => now, randomBytes(32));
    const secret = first.begin(user)!;
    const codes = first.confirm(user, codeOf(secret)) as readonly string[];
    for (const key of [randomBytes(32), null]) {
      const other = new TwoFactor(db, () => now, key);
      expect(other.verify(user, codeOf(secret, 1))).toBe(false);
      expect(other.verify(user, codes[key ? 0 : 1]!)).toBe(true);
    }
    expect(logged).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(logged.mock.calls)).not.toContain(secret);
    logged.mockRestore();
    db.close();
  });
});

describe('session ids', () => {
  it('are stored as hashes, everywhere they were kept, without signing anyone out', () => {
    const db = new DatabaseSync(':memory:');
    db.exec('pragma foreign_keys = on');
    const index = MIGRATIONS.findIndex((sql) => sql.includes('sha256_hex(id)'));
    for (const sql of MIGRATIONS.slice(0, index)) db.exec(sql);
    db.exec(`insert into sessions (id, created_at, seen_at) values ('cookie-1', 1, 1)`);
    db.exec(`insert into users (id, username, username_key, password_hash, created_at) values ('u', 'Gon', 'gon', 'x', 1)`);
    db.exec(`insert into push_subscriptions (endpoint, user_id, session_id, p256dh, auth, created_at) values ('e', 'u', 'cookie-1', 'p', 'a', 1)`);
    db.exec('begin');
    db.function('sha256_hex', { deterministic: true }, (value) => createHash('sha256').update(String(value)).digest('hex'));
    db.exec(MIGRATIONS[index]!);
    db.exec('commit');
    const id = sessionIdFrom('cookie-1');
    expect(db.prepare('select id from sessions').get()).toEqual({ id });
    expect(db.prepare('select session_id as id from push_subscriptions').get()).toEqual({ id });
    expect(db.prepare('pragma foreign_key_check').all()).toEqual([]);
    expect(new Sessions(db, () => 2).get(sessionIdOf(new Map([['sid', 'cookie-1']])))).toMatchObject({ id });
    // The stored value is not a cookie anyone can use.
    expect(new Sessions(db, () => 2).get(sessionIdOf(new Map([['sid', id]])))).toBeUndefined();
    db.close();
  });
});

describe('the update of stored games, studies and puzzles', () => {
  it('counts what is there, writes it one way, and follows it from then on', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'ligungi-')), 'old.db');
    onTestFinished(() => rmSync(dirname(file), { recursive: true, force: true }));
    const old = new DatabaseSync(file);
    const index = MIGRATIONS.findIndex((sql) => sql.includes('create table daily_puzzles'));
    old.function('sha256_hex', (value) => String(value));
    for (const sql of MIGRATIONS.slice(0, index)) {
      old.exec('begin');
      old.exec(sql);
      old.exec('commit');
    }
    old.exec(`pragma user_version = ${index}`);
    const fen = toFen(initialPosition('intro'));
    old.exec(`
      insert into users (id, username, username_key, password_hash, created_at) values ('u', 'Gon', 'gon', 'x', 1), ('v', 'Bia', 'bia', 'x', 1);
      insert into studies (id, owner_id, title, visibility, created_at, updated_at) values ('s', 'u', 'Início', 'public', 1, 1);
      insert into study_chapters (id, study_id, position, name, fen, orientation, tree, created_at, updated_at)
        values ('c', 's', 0, 'Um', '${fen.replaceAll(' ', '\t')} x', 'white', '{}', 1, 1), ('d', 's', 1, 'Dois', 'unreadable', 'white', '{}', 1, 1);
      insert into study_likes (user_id, study_id, created_at) values ('u', 's', 1), ('v', 's', 1);
      insert into daily_puzzle_days (user_id, day, puzzle_id, solved_at) values ('u', '2026-12-30', 'most', 1), ('v', '2026-12-30', 'most', 1),
        ('u', '2026-12-29', 'one', 1);
      insert into games (id, mode, rated, first_player, white_session, white_name, black_session, black_name, moves, status, created_at, ended_at, updated_at)
        values ('g', 'intro', 0, 'white', 'w', 'W', 'b', 'B', 'a b c', 'ended', 1, 1, 1), ('e', 'intro', 0, 'white', 'w', 'W', 'b', 'B', '', 'ended', 1, 1, 1);
    `);
    old.close();
    const db = openDatabase(file);
    onTestFinished(() => db.close());
    expect(db.prepare('select id, plies from games order by id').all()).toEqual([
      { id: 'e', plies: 0 },
      { id: 'g', plies: 3 },
    ]);
    const study = () => db.prepare('select title_key, likes from studies').get();
    expect(study()).toEqual({ title_key: 'inicio', likes: 2 });
    expect(db.prepare('select fen from study_chapters order by position').all()).toEqual([{ fen }, { fen: 'unreadable' }]);
    expect(db.prepare('select day, puzzle_id from daily_puzzles order by day').all()).toEqual([
      { day: '2026-12-29', puzzle_id: 'one' },
      { day: '2026-12-30', puzzle_id: 'most' },
    ]);
    db.exec("delete from study_likes where user_id = 'v'");
    expect(study()).toMatchObject({ likes: 1 });
    expect(db.prepare('pragma integrity_check').get()).toEqual({ integrity_check: 'ok' });
  });
});

describe('two-factor sweep', () => {
  it('drops setups left unconfirmed for over 30 minutes, never one that is on', () => {
    let now = 1_700_000_000_000;
    const db = openDatabase(':memory:');
    const users = new Users(db, () => now);
    const twoFactor = new TwoFactor(db, () => now);
    const idle = users.create('Idle', 'x')!.id;
    const active = users.create('Active', 'x')!.id;
    twoFactor.begin(idle);
    const secret = twoFactor.begin(active)!;
    expect(Array.isArray(twoFactor.confirm(active, hotp(base32Decode(secret), Math.floor(now / TOTP_STEP_MS))))).toBe(true);
    now += 20 * 60_000;
    expect(twoFactor.sweep()).toBe(0);
    now += 11 * 60_000;
    expect(twoFactor.sweep()).toBe(1);
    expect(twoFactor.state(active).enabled).toBe(true);
    db.close();
  });
});

describe('board moves', () => {
  it('counts only the moves after the draft, when saved and when filled in for older games', () => {
    const db = openDatabase(':memory:');
    const users = new Users(db, Date.now);
    const options = { now: Date.now, abortAfterMs: 60_000, claimAfterMs: 30_000, broadcast: () => {} };
    const games = new Games(db, users, options);
    const [white, black] = [users.create('Pariston', 'x')!, users.create('Cheadle', 'x')!];
    const room = games.create({
      mode: 'advanced',
      rated: true,
      timeControl: null,
      daysPerMove: null,
      freeDraft: false,
      players: { white: { sessionId: 'w', userId: white.id, name: white.name }, black: { sessionId: 'b', userId: black.id, name: black.name } },
    });
    // Each side places a few pieces, then says done; afterwards five moves on the board.
    let boardMoves = 0;
    for (let ply = 0; ply < 200 && boardMoves < 5; ply++) {
      const position = room.game.position;
      const moves = legalMoves(position);
      const placed = room.game.moves.filter((move) => move.kind === 'drop').length;
      const move =
        position.phase === 'draft'
          ? ((placed >= 6 ? moves.find((m) => m.kind === 'done') : undefined) ?? moves.find((m) => m.kind === 'drop')!)
          : (moves.find((m) => m.kind === 'move') ?? moves[0]!);
      if (position.phase === 'play') boardMoves++;
      expect(room.move(position.turn, moveToString(move), room.plies)).toBeNull();
    }
    expect(room.game.moves.length).toBeGreaterThan(boardMoves);
    room.resign('white');
    const stored = () => (db.prepare('select board_moves from games where id = ?').get(room.id) as { board_moves: number | null }).board_moves;
    expect(stored()).toBe(boardMoves);

    db.prepare('update games set board_moves = null where id = ?').run(room.id);
    new Games(db, users, options);
    expect(stored()).toBe(boardMoves);
    db.close();
  });
});

describe('draft queue', () => {
  const setup = (daysPerMove: number | null = 3) => {
    const db = openDatabase(':memory:');
    const users = new Users(db, Date.now);
    const options = { now: Date.now, abortAfterMs: 60_000, claimAfterMs: 30_000, broadcast: () => {} };
    const games = new Games(db, users, options);
    const room = games.create({
      mode: 'advanced',
      rated: true,
      timeControl: null,
      daysPerMove,
      freeDraft: false,
      players: { white: { sessionId: 'w', userId: null, name: 'White' }, black: { sessionId: 'b', userId: null, name: 'Black' } },
    });
    return { db, users, options, room };
  };
  /** Black's next `count` placements as Black would make them, from the current position. */
  const blackPlacements = (start: Position, count: number): string[] => {
    const out: string[] = [];
    let position = start;
    for (let i = 0; i < count; i++) {
      const move = legalMoves({ ...position, turn: 'black' }).find((m) => m.kind === 'drop')!;
      out.push(moveToString(move));
      position = applyMove({ ...position, turn: 'black' }, move);
    }
    return out;
  };
  const whitePlays = (room: ReturnType<typeof setup>['room']) => {
    const move = legalMoves(room.game.position).find((m) => m.kind === 'drop')!;
    expect(room.move('white', moveToString(move), room.plies)).toBeNull();
  };

  it("plays the queued placements on the player's turns, shows them only to that player and keeps them on a restart", () => {
    const { db, users, options, room } = setup();
    const queued = blackPlacements(room.game.position, 2);
    expect(room.queue('black', queued)).toBeNull();
    expect(room.view('b', null).draftQueue).toEqual(queued);
    expect(room.view('w', null).draftQueue).toEqual([]);

    whitePlays(room);
    expect(moveToString(room.game.moves[1]!)).toBe(queued[0]);
    expect(room.game.position.turn).toBe('white');
    expect(room.view('b', null).draftQueue).toEqual([queued[1]]);

    const restored = new Games(db, users, options).get(room.id)!;
    expect(restored.view('b', null).draftQueue).toEqual([queued[1]]);
    whitePlays(restored);
    expect(moveToString(restored.game.moves[3]!)).toBe(queued[1]);
    expect(restored.view('b', null).draftQueue).toEqual([]);
    db.close();
  });

  it('drops the rest of the queue when a placement can no longer be played', () => {
    const { db, room } = setup();
    // A placement in White's camp, which Black can never make.
    const wrong = moveToString(legalMoves(room.game.position).find((m) => m.kind === 'drop')!);
    const later = blackPlacements(room.game.position, 1);
    expect(room.queue('black', [wrong, ...later])).toBeNull();
    whitePlays(room);
    expect(room.game.position.turn).toBe('black');
    expect(room.view('b', null).draftQueue).toEqual([]);
    db.close();
  });

  describe('blind draft', () => {
    const blindRoom = (daysPerMove: number | null, afterDraft: 'first' | 'second' = 'first') => {
      const db = openDatabase(':memory:');
      const users = new Users(db, Date.now);
      const options = { now: Date.now, abortAfterMs: 60_000, claimAfterMs: 30_000, broadcast: () => {} };
      const games = new Games(db, users, options);
      const room = games.create({
        mode: 'advanced',
        rated: false,
        timeControl: null,
        daysPerMove,
        freeDraft: true,
        blindDraft: true,
        afterDraft,
        players: { white: { sessionId: 'w', userId: null, name: 'White' }, black: { sessionId: 'b', userId: null, name: 'Black' } },
      });
      return { db, users, options, room };
    };

    it('keeps each draft hidden from the other player until both confirm, then plays them in turn', () => {
      const { db, users, options, room } = blindRoom(null);
      expect(room.view('w', null).blindReady).toEqual({ white: false, black: false });
      expect(room.waitingOn()).toEqual(['white', 'black']);
      // The game lists wait on both too, so neither player reads "opponent's turn".
      expect(room.summary().waitingOn).toEqual(['white', 'black']);
      // Nobody has a turn: moves go through each player's own draft.
      expect(room.move('white', 'M*e1', 0)).toBe('invalidMove');
      expect(room.queue('white', ['M*e1', 'P*d1', 'P*f1', 'done'])).toBeNull();
      expect(room.view('b', null).draftQueue).toEqual([]);
      expect(room.view('b', null).blindReady).toEqual({ white: true, black: false });
      expect(room.waitingOn()).toEqual(['black']);
      expect(room.summary().waitingOn).toEqual(['black']);
      expect(room.plies).toBe(0);
      // A restart keeps both drafts as they were.
      const restored = new Games(db, users, options).get(room.id)!;
      expect(restored.view('w', null).draftQueue).toEqual(['M*e1', 'P*d1', 'P*f1', 'done']);
      expect(restored.queue('black', ['M*e9', 'done'])).toBeNull();
      expect(restored.game.moves.map(moveToString)).toEqual(['M*e1', 'M*e9', 'P*d1', 'done', 'P*f1', 'done']);
      expect(restored.game.position.phase).toBe('play');
      expect(restored.summary().waitingOn).toEqual([restored.game.position.turn]);
      expect(restored.view('w', null).blindReady).toBeNull();
      expect(restored.view('w', null).draftQueue).toEqual([]);
      db.close();
    });

    it('checks each draft on its own, lets the second player start when asked, and never aborts for waiting', () => {
      const { db, room } = blindRoom(null, 'second');
      expect(room.queue('white', ['P*d1'])).toBe('invalidMove');
      expect(room.queue('white', ['M*e1', 'done', 'P*d1'])).toBe('invalidMove');
      expect(room.queue('white', ['M*e9'])).toBe('invalidMove');
      room.tick();
      expect(room.status).toBe('started');
      expect(room.queue('white', ['M*e1', 'done'])).toBeNull();
      expect(room.queue('black', ['M*e9', 'P*d9', 'done'])).toBeNull();
      expect(room.game.position).toMatchObject({ phase: 'play', turn: 'black' });
      db.close();
    });
  });

  it('works in live games too, until the player is done', () => {
    const { db, room } = setup(null);
    const queued = blackPlacements(room.game.position, 2);
    expect(room.queue('black', queued)).toBeNull();
    whitePlays(room);
    expect(room.game.moves.map(moveToString)[1]).toBe(queued[0]);
    expect(room.queue('black', [])).toBeNull();
    whitePlays(room);
    expect(room.plies).toBe(3);
    // Black's done, as the second player, ends the draft.
    expect(room.queue('black', ['done'])).toBeNull();
    expect(room.game.position.phase).toBe('play');
    expect(room.queue('white', ['P*e2'])).toBe('queueUnavailable');
    db.close();
  });

  it('drops what is queued when the opponent ends the draft, and refuses a queue from a player who is done', () => {
    const { db, room } = setup(null);
    for (const [color, move] of [
      ['white', 'M*e1'],
      ['black', 'M*e9'],
      ['white', 'P*e2'],
    ] as const)
      expect(room.move(color, move, room.plies)).toBeNull();
    expect(room.queue('white', ['P*d2', 'P*f2'])).toBeNull();
    expect(room.move('black', 'done', room.plies)).toBeNull();
    expect(room.game.position).toMatchObject({ phase: 'play', turn: 'white' });
    expect(room.view('w', null).draftQueue).toEqual([]);
    expect(room.game.moves).toHaveLength(4);
    // One that was on its way when the draft ended does not become a drop of the play phase.
    expect(room.queue('white', ['P*d2'], 3)).toBe('queueUnavailable');
    expect(room.game.moves).toHaveLength(4);
    db.close();

    const other = setup(null);
    for (const [color, move] of [
      ['white', 'M*e1'],
      ['black', 'M*e9'],
      ['white', 'done'],
    ] as const)
      expect(other.room.move(color, move, other.room.plies)).toBeNull();
    expect(other.room.queue('white', ['P*e2'])).toBe('queueUnavailable');
    other.db.close();
  });

  it('counts a change from the moves the player had seen, so nothing played meanwhile is played again', () => {
    const { db, room } = setup(null);
    const [first = '', second = '', third = ''] = blackPlacements(room.game.position, 3);
    expect(room.queue('black', [first, second], 0)).toBeNull();
    whitePlays(room);
    // Black added a third placement before seeing the first one played.
    expect(room.queue('black', [first, second, third], 0)).toBeNull();
    expect(room.view('b', null).draftQueue).toEqual([second, third]);
    // Undone too late: the first stays played, and nothing else is queued.
    expect(room.queue('black', [first], 0)).toBeNull();
    expect(room.view('b', null).draftQueue).toEqual([]);
    // From before a takeback, or made up.
    expect(room.queue('black', [second], 9)).toBe('staleMove');
    expect(room.queue('black', [second], -1)).toBe('staleMove');
    db.close();
  });

  it('takes done last and placements only', () => {
    const { db, room } = setup();
    expect(room.queue('black', ['done', ...blackPlacements(room.game.position, 1)])).toBe('invalidMove');
    expect(room.queue('black', ['e1e2'])).toBe('invalidMove');
    // A placement that declares done (where done comes with the last placement) is last too.
    const [first = '', second = ''] = blackPlacements(room.game.position, 2);
    expect(room.queue('black', [`${first}!`, second])).toBe('invalidMove');
    expect(room.queue('black', [...blackPlacements(room.game.position, 1), 'done'])).toBeNull();
    db.close();
  });
});

describe('premoves after the draft', () => {
  const setup = (settings: { daysPerMove?: number; now?: () => number } = {}) => {
    const db = openDatabase(':memory:');
    const users = new Users(db, Date.now);
    const now = settings.now ?? Date.now;
    const options = { now, abortAfterMs: 60_000, claimAfterMs: 30_000, broadcast: () => {} };
    const room = new Games(db, users, options).create({
      mode: 'beginner',
      rated: false,
      timeControl: settings.daysPerMove ? null : { initial: 600, increment: 5 },
      daysPerMove: settings.daysPerMove ?? null,
      freeDraft: false,
      players: { white: { sessionId: 'w', userId: null, name: 'White' }, black: { sessionId: 'b', userId: null, name: 'Black' } },
    });
    const play = (...moves: string[]) => {
      for (const move of moves) expect(room.move(room.game.position.turn, move, room.plies)).toBeNull();
    };
    return { db, users, options, room, play, queue: () => room.view('w', null).draftQueue, moves: () => room.game.moves.map(moveToString) };
  };

  it('plays one per turn, a drop from the hand too, shows them only to the player and keeps them on a restart', () => {
    const { db, users, options, room, play, queue } = setup();
    play('d1d3=');
    expect(room.queue('white', ['d3d7x', 'R*a2', 'i3i4'], 1)).toBeNull();
    expect(room.view('b', null).draftQueue).toEqual([]);
    play('a7a6');
    expect(queue()).toEqual(['R*a2', 'i3i4']);
    const restored = new Games(db, users, options).get(room.id)!;
    expect(restored.view('w', null).draftQueue).toEqual(['R*a2', 'i3i4']);
    expect(restored.move('black', 'e9f8', restored.plies)).toBeNull();
    expect(restored.game.moves.map(moveToString)).toEqual(['d1d3=', 'a7a6', 'd3d7x', 'e9f8', 'R*a2']);
    db.close();
  });

  it('drops them all when the next one is no longer possible, a capture with nothing left to take included', () => {
    for (const reply of ['d7d6', 'd7c6']) {
      const { db, room, play, queue, moves } = setup();
      play('d1d3=');
      expect(room.queue('white', ['d3d7x', 'i3i4'], 1)).toBeNull();
      play(reply);
      expect(moves()).toEqual(['d1d3=', reply]);
      expect(queue()).toEqual([]);
      db.close();
    }
  });

  it('cuts the ones after a move that stopped being possible, without waiting for the turn', () => {
    const { db, room, play, queue, moves } = setup();
    play('d1d3=');
    expect(room.queue('white', ['i3i4', 'd3d7x', 'a3a4'], 1)).toBeNull();
    expect(queue()).toHaveLength(3);
    play('d7d6');
    expect(moves()).toEqual(['d1d3=', 'd7d6', 'i3i4']);
    expect(queue()).toEqual([]);
    db.close();
  });

  it('plays both queues in turn, each move on its own clock', () => {
    const { db, room, play, moves } = setup({ now: () => 1_000_000 });
    play('a3a4', 'a7a6');
    expect(room.queue('black', ['i7i6', 'g7g6'], 2)).toBeNull();
    expect(room.queue('white', ['i3i4', 'g3g4', 'a4a5'], 2)).toBeNull();
    expect(moves()).toEqual(['a3a4', 'a7a6', 'i3i4', 'i7i6', 'g3g4', 'g7g6', 'a4a5']);
    expect(room.view('w', null)).toMatchObject({ draftQueue: [], clock: { white: 615_000, black: 610_000, running: 'black' } });
    db.close();
  });

  it('takes 10 at most, one in a correspondence game, and never done', () => {
    const { db, room, play } = setup();
    play('d1d3=');
    expect(room.queue('white', Array<string>(11).fill('i3i4'), 1)).toBe('invalidMove');
    expect(room.queue('white', ['done'], 1)).toBe('invalidMove');
    expect(room.queue('white', ['R*a2!'], 1)).toBe('invalidMove');
    expect(room.queue('white', ['i3i4'], 2)).toBe('staleMove');
    // A page from before premoves were kept here says no ply: it only knows the queue of the draft.
    expect(room.queue('white', ['i3i4'])).toBe('queueUnavailable');
    db.close();

    const days = setup({ daysPerMove: 3 });
    days.play('d1d3=');
    expect(days.room.queue('white', ['i3i4', 'a3a4'], 1)).toBe('invalidMove');
    expect(days.room.queue('white', ['i3i4'], 1)).toBeNull();
    expect(days.queue()).toEqual(['i3i4']);
    days.db.close();
  });

  it('forgets them on a takeback and when the game ends', () => {
    const { db, room, play, queue } = setup();
    play('d1d3=', 'a7a6', 'i3i4');
    expect(room.queue('white', ['a3a4'], 3)).toBeNull();
    expect(room.takeback('white', 'offer')).toBeNull();
    expect(room.takeback('black', 'accept')).toBeNull();
    expect(queue()).toEqual([]);
    play('i3i4');
    expect(room.queue('white', ['a3a4'], 3)).toBeNull();
    expect(room.resign('black')).toBeNull();
    expect(queue()).toEqual([]);
    expect(room.queue('white', ['a3a4'], 3)).toBe('queueUnavailable');
    db.close();
  });

  it('does not save a player whose time ran out before their queue arrived', () => {
    const clock = { now: 1_000_000 };
    const { db, room, play } = setup({ now: () => clock.now });
    play('d1d3=', 'a7a6');
    clock.now += 700_000;
    expect(room.queue('white', ['i3i4'], 2)).toBe('gameOver');
    expect(room).toMatchObject({ status: 'ended', outcome: { winner: 'black', reason: 'timeout' } });
    db.close();
  });
});

describe('rating trends', () => {
  it('add up the rating changes of recent rated games and keep the date of the last one', () => {
    let now = 1_000_000_000;
    const db = openDatabase(':memory:');
    const users = new Users(db, () => now);
    const games = new Games(db, users, { now: () => now, abortAfterMs: 60_000, claimAfterMs: 30_000, broadcast: () => {} });
    const [white, black] = [users.create('Kite', 'x')!, users.create('Knov', 'x')!];
    const room = games.create({
      mode: 'intro',
      rated: true,
      timeControl: { initial: 600, increment: 0 },
      daysPerMove: null,
      freeDraft: false,
      players: { white: { sessionId: 'w', userId: white.id, name: white.name }, black: { sessionId: 'b', userId: black.id, name: black.name } },
    });
    for (let i = 0; i < 2; i++) {
      const move = legalMoves(room.game.position)[0]!;
      expect(room.move(room.game.position.turn, moveToString(move), room.plies)).toBeNull();
    }
    room.resign('black');
    const [whiteDiff, blackDiff] = [room.seats.white.ratingDiff!, room.seats.black.ratingDiff!];
    expect(whiteDiff).toBeGreaterThan(0);
    expect(games.history.ratingTrends('intro', [white.id, black.id], now - 1000)).toEqual(
      new Map([
        [white.id, whiteDiff],
        [black.id, blackDiff],
      ]),
    );
    // Outside the period, and in another mode, nothing moved.
    expect(games.history.ratingTrends('intro', [white.id], now + 1000).get(white.id)).toBe(0);
    expect(games.history.ratingTrends('advanced', [white.id], 0).get(white.id)).toBe(0);
    const playedAt = (db.prepare("select played_at from ratings where user_id = ? and mode = 'intro'").get(white.id) as { played_at: number }).played_at;
    expect(playedAt).toBe(now);
    // A voided game gives the points back but does not count as playing.
    now += 5000;
    games.voidGame(room.id);
    expect((db.prepare("select played_at from ratings where user_id = ? and mode = 'intro'").get(white.id) as { played_at: number }).played_at).toBe(playedAt);
    db.close();
  });
});

describe('byo-yomi games', () => {
  it('keep their clock when the server restarts, and offer no extra time', () => {
    const db = openDatabase(':memory:');
    const users = new Users(db, Date.now);
    const options = { now: Date.now, abortAfterMs: 60_000, claimAfterMs: 30_000, broadcast: () => {} };
    const games = new Games(db, users, options);
    const timeControl = { initial: 0, increment: 0, byoyomi: 30, periods: 3 };
    const room = games.create({
      mode: 'advanced',
      rated: true,
      timeControl,
      daysPerMove: null,
      freeDraft: false,
      players: { white: { sessionId: 'w', userId: null, name: 'White' }, black: { sessionId: 'b', userId: null, name: 'Black' } },
    });
    for (let i = 0; i < 2; i++) {
      const move = legalMoves(room.game.position).find((m) => m.kind === 'drop')!;
      expect(room.move(room.game.position.turn, moveToString(move), room.plies)).toBeNull();
    }
    expect(room.view('w', null)).toMatchObject({ timeControl, canGiveTime: false });
    const restored = new Games(db, users, options).get(room.id)!;
    expect(restored.timeControl).toEqual(timeControl);
    expect(restored.view('w', null).clock?.white).toBeLessThanOrEqual(90_000);
    db.close();
  });
});

describe('finished game summaries', () => {
  it('are read from the stored row the same as from a rebuilt room, without replaying the game', () => {
    const db = openDatabase(':memory:');
    const users = new Users(db, Date.now);
    const options = { now: Date.now, abortAfterMs: 60_000, claimAfterMs: 30_000, broadcast: () => {} };
    const games = new Games(db, users, options);
    const room = games.create({
      mode: 'beginner',
      rated: false,
      timeControl: { initial: 300, increment: 3 },
      daysPerMove: null,
      freeDraft: false,
      players: { white: { sessionId: 'w', userId: null, name: 'White' }, black: { sessionId: 'b', userId: null, name: 'Black' } },
    });
    for (let i = 0; i < 6; i++) {
      const move = legalMoves(room.game.position).find((m) => m.kind === 'move')!;
      expect(room.move(room.game.position.turn, moveToString(move), room.plies)).toBeNull();
    }
    room.resign('black');
    const expected = room.summary();
    // A new store holds no finished room in memory, so the summary comes from the row.
    const fresh = new Games(db, users, options);
    expect(fresh.history.recentlyFinished(1)).toEqual([expected]);
    expect(fresh.cachedCount).toBe(0);
    db.close();
  });
});

describe('tv channels', () => {
  it('shows the strongest game, keeps it while it is played and moves on a few seconds after it ends', () => {
    let now = 1_000_000;
    const db = openDatabase(':memory:');
    const users = new Users(db, () => now);
    const games = new Games(db, users, { now: () => now, abortAfterMs: 60_000, claimAfterMs: 30_000, broadcast: () => {} });
    const tv = new Tv(games, () => now);
    const start = (mode: 'intro' | 'advanced', white: Player, black: Player) => {
      const room = games.create({ mode, rated: false, timeControl: null, daysPerMove: null, freeDraft: false, players: { white, black } });
      // One move each, so resigning ends the game instead of aborting it.
      for (const [ply, color] of (['white', 'black'] as const).entries()) {
        expect(room.move(color, moveToString(legalMoves(room.game.position)[0]!), ply)).toBeNull();
      }
      return room;
    };
    const channel = (name: string) => tv.channels().find((view) => view.channel === name)!.game?.id ?? null;

    expect(tv.channels().every((view) => view.game === null)).toBe(true);
    // Guests count as 1200, so two accounts at the default 1500 make the stronger game.
    const guests = start('intro', { sessionId: 'g1', userId: null, name: 'Gon' }, { sessionId: 'g2', userId: null, name: 'Killua' });
    expect(channel('best')).toBe(guests.id);
    expect(channel('intro')).toBe(guests.id);
    expect(channel('advanced')).toBeNull();

    const [white, black] = [users.create('Netero', 'x')!, users.create('Meruem', 'x')!];
    const strong = start('advanced', { sessionId: 'w', userId: white.id, name: white.name }, { sessionId: 'b', userId: black.id, name: black.name });
    expect(tv.live().map((room) => room.id)).toEqual([strong.id, guests.id]);
    expect(channel('best')).toBe(guests.id);
    expect(channel('advanced')).toBe(strong.id);

    guests.resign('black');
    now += TV_LINGER_MS - 1;
    expect(channel('best')).toBe(guests.id);
    expect(channel('intro')).toBe(guests.id);
    now += 1;
    expect(channel('best')).toBe(strong.id);
    expect(channel('intro')).toBeNull();
    db.close();
  });
});

describe('untimed games', () => {
  const setup = () => {
    const clock = { now: 1_000_000 };
    const db = openDatabase(':memory:');
    const users = new Users(db, () => clock.now);
    const options = { now: () => clock.now, abortAfterMs: 60_000, claimAfterMs: 30_000, broadcast: () => {} };
    const games = new Games(db, users, options);
    const start = (white: Player, black: Player, daysPerMove: number | null = null) => {
      const room = games.create({ mode: 'intro', rated: false, timeControl: null, daysPerMove, freeDraft: false, players: { white, black } });
      for (const [ply, color] of (['white', 'black'] as const).entries()) {
        expect(room.move(color, moveToString(legalMoves(room.game.position)[0]!), ply)).toBeNull();
      }
      return room;
    };
    const guest = (name: string): Player => ({ sessionId: `s-${name}`, userId: null, name });
    const account = (name: string): Player => {
      const user = users.create(name, 'x')!;
      return { sessionId: `s-${name}`, userId: user.id, name: user.name };
    };
    return { clock, db, users, options, games, start, guest, account };
  };

  it('count as played live only while a move came in the last ten minutes, and come back with the next move', () => {
    const { clock, db, games, start, guest } = setup();
    const tv = new Tv(games, () => clock.now);
    const room = start(guest('Gon'), guest('Killua'));
    expect(games.live().map((game) => game.id)).toEqual([room.id]);
    clock.now += UNTIMED_LIVE_MS - 1;
    expect(tv.live().map((game) => game.id)).toEqual([room.id]);
    expect(tv.channels().find((view) => view.channel === 'intro')!.game?.id).toBe(room.id);
    clock.now += 1;
    // Off the live list, the TV and its channel, though still in progress.
    expect(games.live()).toEqual([]);
    expect(tv.live()).toEqual([]);
    expect(tv.channels().find((view) => view.channel === 'intro')!.game).toBeNull();
    expect(room.status).toBe('started');
    expect(room.move('white', moveToString(legalMoves(room.game.position)[0]!), room.plies)).toBeNull();
    expect(games.live().map((game) => game.id)).toEqual([room.id]);
    db.close();
  });

  it('are aborted after seven days without a move when a player without an account is away, never otherwise', () => {
    const { clock, db, games, start, guest, account } = setup();
    const guests = start(guest('Gon'), guest('Killua'));
    const accounts = start(account('Netero'), account('Meruem'));
    const watched = start(guest('Leorio'), account('Kurapika'));
    // The guest of the third game is still on its page.
    watched.setPresence('white', true);
    clock.now += ABANDON_AFTER_MS - 1;
    for (const room of [guests, accounts, watched]) room.tick();
    expect([guests.status, accounts.status, watched.status]).toEqual(['started', 'started', 'started']);
    clock.now += 1;
    for (const room of [guests, accounts, watched]) room.tick();
    expect(guests.status).toBe('aborted');
    expect(accounts.status).toBe('started');
    expect(watched.status).toBe('started');
    // Once the guest leaves, a week after the last move, nothing is left to wait for.
    watched.setPresence('white', false);
    watched.tick();
    expect(watched.status).toBe('aborted');
    db.close();
  });

  it('are aborted when a blind draft is not confirmed in a week, whoever plays it and even with a clock', () => {
    const { clock, db, games, guest, account } = setup();
    const open = (white: Player, black: Player, timed: boolean) =>
      games.create({
        mode: 'advanced',
        rated: false,
        timeControl: timed ? { initial: 600, increment: 5 } : null,
        daysPerMove: null,
        freeDraft: true,
        blindDraft: true,
        players: { white, black },
      });
    const rooms = [open(account('Netero'), account('Meruem'), true), open(guest('Gon'), guest('Killua'), false)];
    rooms[0]!.setPresence('white', true);
    clock.now += ABANDON_AFTER_MS - 1;
    for (const room of rooms) room.tick();
    expect(rooms.map((room) => room.status)).toEqual(['started', 'started']);
    clock.now += 1;
    for (const room of rooms) room.tick();
    expect(rooms.map((room) => room.status)).toEqual(['aborted', 'aborted']);
    db.close();
  });

  it('tell when the live list next changes on its own: when the untimed game moved longest ago leaves it', () => {
    const { clock, db, games, start, guest, account } = setup();
    expect(games.nextLiveExpiry()).toBeNull();
    const first = start(guest('Gon'), guest('Killua'));
    clock.now += 60_000;
    start(account('Netero'), account('Meruem'));
    expect(games.nextLiveExpiry()).toBe(first.lastMoveAt + UNTIMED_LIVE_MS);
    clock.now = first.lastMoveAt + UNTIMED_LIVE_MS;
    // The first one has left; the next change is the second one leaving.
    expect(games.nextLiveExpiry()).toBe(first.lastMoveAt + 60_000 + UNTIMED_LIVE_MS);
    db.close();
  });

  it('keep the time of their last move across a restart', () => {
    const { clock, db, users, options, games, start, guest } = setup();
    const room = start(guest('Gon'), guest('Killua'));
    const movedAt = clock.now;
    clock.now += 5 * 60_000;
    room.setPresence('white', true);
    const restored = new Games(db, users, options).get(room.id)!;
    expect(restored.lastMoveAt).toBe(movedAt);
    expect(games.get(room.id)!.lastMoveAt).toBe(movedAt);
    db.close();
  });

  it('leave correspondence games to a list and a channel of their own, the most recently moved first', () => {
    const { clock, db, games, start, guest } = setup();
    const tv = new Tv(games, () => clock.now);
    const live = start(guest('Gon'), guest('Killua'));
    const older = start(guest('Leorio'), guest('Kurapika'), 3);
    clock.now += 60_000;
    const newer = start(guest('Bisky'), guest('Wing'), 7);
    expect(tv.live().map((room) => room.id)).toEqual([live.id]);
    expect(tv.correspondence().map((room) => room.id)).toEqual([newer.id, older.id]);
    const channel = (name: string) => tv.channels().find((view) => view.channel === name)!.game?.id ?? null;
    expect(channel('correspondence')).toBe(newer.id);
    expect(channel('best')).toBe(live.id);
    // The channel keeps its game while it is played, even when another one moves.
    clock.now += 60_000;
    expect(older.move('white', moveToString(legalMoves(older.game.position)[0]!), older.plies)).toBeNull();
    expect(tv.correspondence()[0]!.id).toBe(older.id);
    expect(channel('correspondence')).toBe(newer.id);
    db.close();
  });
});
