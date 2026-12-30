// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db.ts';
import { Moderation } from '../src/moderation.ts';
import { Users } from '../src/users.ts';
import { signup, useServer } from './helpers.ts';

const { start, client } = useServer();

/** Every table with something about an account, and the field of the data copy that carries it. */
const EXPORTED: Readonly<Record<string, string>> = {
  account_networks: 'networks',
  achievement_levels: 'achievements',
  achievements: 'achievements',
  arena_pairings: 'arenas',
  arena_players: 'arenas',
  arena_seasons: 'trophies',
  blocks: 'blocked',
  challenges: 'challenges',
  chat_lines: 'chat',
  chat_mutes: 'mutedChats',
  contributions: 'contributions',
  daily_puzzle_days: 'puzzles',
  discord_links: 'discord',
  discord_posts: 'discordPosts',
  email_tokens: 'email',
  follows: 'following',
  game_bookmarks: 'bookmarks',
  game_signals: 'games',
  games: 'games',
  holiday_puzzles: 'puzzles',
  komugi_tries: 'komugiTries',
  lesson_progress: 'lessons',
  mod_log: 'moderation',
  notices: 'notices',
  practice_progress: 'practice',
  push_subscriptions: 'pushDevices',
  puzzle_attempts: 'puzzles',
  puzzle_openings: 'puzzles',
  puzzle_ratings: 'puzzles',
  puzzle_runs: 'puzzles',
  puzzle_votes: 'puzzles',
  race_results: 'racer',
  ratings: 'ratings',
  recovery_codes: 'twoFactor',
  reports: 'moderation',
  scheduled_attendance: 'scheduledGames',
  scheduled_games: 'scheduledGames',
  seeks: 'seeks',
  sessions: 'sessions',
  studies: 'studies',
  study_likes: 'likedStudies',
  swiss_pairings: 'swiss',
  swiss_players: 'swiss',
  trophies: 'trophies',
  two_factor: 'twoFactor',
  users: 'account',
  wrapped_players: 'wrappedTotals',
  wrapped_snapshots: 'wrapped',
};

describe('the data copy', () => {
  it('covers every table that says something about an account', async () => {
    const db = openDatabase(':memory:');
    const tables = db.prepare(`select name from sqlite_master where type = 'table' and name not like 'sqlite_%'`).all() as Array<{ name: string }>;
    const personal = tables
      .map(({ name }) => name)
      .filter((name) => {
        const references = db.prepare(`pragma foreign_key_list(${name})`).all() as Array<{ table: string }>;
        const columns = db.prepare(`pragma table_info(${name})`).all() as Array<{ name: string }>;
        return (
          name === 'users' ||
          references.some(({ table }) => table === 'users') ||
          columns.some((column) => /_user$|^champion_id$|^target_id$/.test(column.name))
        );
      });
    db.close();
    expect(personal.sort()).toEqual(Object.keys(EXPORTED).sort());

    await start();
    const gon = client();
    await signup(gon, 'Gon');
    const copy = (await gon.request<Record<string, unknown>>('GET', '/api/account/export')).data;
    for (const [table, field] of Object.entries(EXPORTED)) expect(copy, table).toHaveProperty(field);
  });

  it('has every moderation action on the account, however many, and its role', async () => {
    const server = await start();
    const gon = client();
    await signup(gon, 'Gon');
    const { db } = server.app;
    const moderation = new Moderation(db, Date.now);
    const user = new Users(db, Date.now).findByName('Gon')!;
    for (let i = 0; i < 130; i++) moderation.log('clearProfile', 'Netero', { id: user.id, name: user.name }, `reason ${i}`);
    const read = async () => (await gon.request<{ account: { role: string }; moderation: { actionsOnAccount: unknown[] } }>('GET', '/api/account/export')).data;
    const copy = await read();
    expect([copy.account.role, copy.moderation.actionsOnAccount.length]).toEqual(['player', 130]);
    expect(JSON.stringify(copy)).not.toContain('Netero');
    moderation.setModerator(user.id, true);
    expect((await read()).account.role).toBe('moderator');
  });

  it('has the tournaments joined, how each race went, the muted chats and which tournament paired a game', async () => {
    const server = await start();
    const gon = client();
    const killua = client();
    await signup(gon, 'Gon');
    await signup(killua, 'Killua');
    const { db, games } = server.app;
    const users = new Users(db, Date.now);
    const [gonId, killuaId] = ['Gon', 'Killua'].map((name) => users.findByName(name)!.id) as [string, string];
    const arena = server.app.arenas.create(Date.now() + 3_600_000);
    const swiss = server.app.swiss.create(Date.now() + 3_600_000);
    const room = games.create({
      mode: 'intro',
      rated: false,
      timeControl: { initial: 600, increment: 5 },
      daysPerMove: null,
      freeDraft: false,
      arena,
      players: { white: { sessionId: 'g', userId: gonId, name: 'Gon' }, black: { sessionId: 'k', userId: killuaId, name: 'Killua' } },
    });
    db.prepare(
      `insert into arena_players (arena_id, user_id, rating, score, games, wins, losses, rank, scored_at, joined_at) values (?, ?, 1600, 5, 3, 2, 1, 4, 0, 1000)`,
    ).run(arena, gonId);
    db.prepare('insert into swiss_players (swiss_id, user_id, rating, rank, joined_at) values (?, ?, 1700, 2, 2000)').run(swiss, gonId);
    const pairing = db.prepare(
      `insert into swiss_pairings (swiss_id, round, game_id, white_user, black_user, status, winner, white_points, black_points, created_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    );
    pairing.run(swiss, 1, 'game0001', killuaId, gonId, 'ended', 'black', 0, 2);
    pairing.run(swiss, 2, null, gonId, null, 'bye', null, 2, 0);
    db.prepare(`insert into race_sets (id, puzzles, public, created_at) values ('set', '[]', 0, 0)`).run();
    db.prepare(`insert into race_results (set_id, user_id, score, points, created_at) values ('set', ?, 3, '[[1200,1],[4000,3]]', 3000)`).run(gonId);
    db.prepare('insert into chat_mutes (game_id, user_id) values (?, ?)').run(room.id, gonId);

    const text = JSON.stringify((await gon.request('GET', '/api/account/export')).data);
    expect(JSON.parse(text)).toMatchObject({
      arenas: [{ arena, rating: 1600, score: 5, games: 3, wins: 2, losses: 1, place: 4, paused: false, joinedAt: new Date(1000).toISOString() }],
      swiss: [
        {
          swiss,
          rating: 1700,
          withdrawn: false,
          place: 2,
          joinedAt: new Date(2000).toISOString(),
          rounds: [
            { round: 1, game: 'game0001', color: 'black', status: 'ended', won: true, points: 2 },
            { round: 2, game: null, color: null, status: 'bye', won: null, points: 2 },
          ],
        },
      ],
      racer: [
        {
          score: 3,
          points: [
            [1200, 1],
            [4000, 3],
          ],
          at: new Date(3000).toISOString(),
        },
      ],
      mutedChats: [room.id],
      games: [{ id: room.id, arena, swiss: null, berserk: false }],
    });
    // Who the player met is in their games, by name; the id of another account never is.
    expect(text).not.toContain(killuaId);
  });
});
