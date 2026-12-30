// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseFen, toFen } from '@ligungi/engine';
import { KEEP_PAST_DAILY_DAYS } from './daily-history.ts';
import { foldText } from './text.ts';

export type Db = DatabaseSync;

export const MIGRATIONS = [
  `
  create table users (
    id text primary key,
    username text not null,
    username_key text not null unique,
    password_hash text not null,
    created_at integer not null
  );
  create table sessions (
    id text primary key,
    user_id text references users(id),
    created_at integer not null,
    seen_at integer not null
  );
  create table ratings (
    user_id text not null references users(id),
    mode text not null,
    rating real not null,
    deviation real not null,
    volatility real not null,
    games integer not null,
    primary key (user_id, mode)
  );
  create table games (
    id text primary key,
    mode text not null,
    rated integer not null,
    clock_initial integer,
    clock_increment integer,
    first_player text not null,
    white_session text not null,
    white_user text,
    white_name text not null,
    white_rating integer,
    white_provisional integer not null default 0,
    white_diff integer,
    black_session text not null,
    black_user text,
    black_name text not null,
    black_rating integer,
    black_provisional integer not null default 0,
    black_diff integer,
    moves text not null default '',
    status text not null,
    winner text,
    reason text,
    clock_white integer,
    clock_black integer,
    clock_running text,
    rematch_id text,
    created_at integer not null,
    ended_at integer,
    updated_at integer not null
  );
  create index games_white_user on games(white_user, created_at);
  create index games_black_user on games(black_user, created_at);
  create index games_status on games(status);
  `,
  `
  alter table games add column free_draft integer not null default 0;
  `,
  `
  create table follows (
    user_id text not null references users(id),
    followed_id text not null references users(id),
    created_at integer not null,
    primary key (user_id, followed_id)
  );
  create index follows_followed on follows(followed_id);
  create index ratings_board on ratings(mode, rating);
  `,
  `
  alter table sessions add column user_agent text;
  create index sessions_user on sessions(user_id);
  `,
  `
  alter table users add column challenge_policy text not null default 'everyone';
  `,
  `
  create index games_created on games(created_at);
  `,
  `
  alter table games add column days_per_move integer;
  alter table games add column deadline integer;
  `,
  `
  create table challenges (
    id text primary key,
    settings text not null,
    owner_session text not null,
    owner_user text,
    owner_name text not null,
    destination_user text,
    destination_name text,
    created_at integer not null,
    status text not null,
    game_id text
  );
  create index challenges_owner on challenges(owner_user);
  create index challenges_destination on challenges(destination_user);
  `,
  `
  create table seeks (
    id text primary key,
    settings text not null,
    owner_session text not null,
    owner_user text not null,
    owner_name text not null,
    created_at integer not null
  );
  create index seeks_owner on seeks(owner_user);
  `,
  `
  create table two_factor (
    user_id text primary key references users(id),
    secret text not null,
    enabled_at integer,
    last_step integer not null default 0
  );
  create table recovery_codes (
    user_id text not null references users(id),
    code_hash text not null,
    primary key (user_id, code_hash)
  );
  `,
  `
  alter table users add column role text not null default 'player';
  alter table users add column suspended_until integer;
  alter table users add column suspension_reason text;
  alter table games add column voided integer not null default 0;
  create table reports (
    id text primary key,
    reporter_id text not null references users(id),
    target_id text not null references users(id),
    game_id text,
    reason text not null,
    details text not null,
    created_at integer not null,
    status text not null default 'open',
    resolution text,
    closed_by text,
    closed_at integer
  );
  create index reports_status on reports(status, created_at);
  create index reports_target on reports(target_id);
  create table mod_log (
    id integer primary key autoincrement,
    moderator_name text not null,
    action text not null,
    target_id text,
    target_name text,
    game_id text,
    details text,
    created_at integer not null
  );
  create index mod_log_target on mod_log(target_id);
  `,
  `
  alter table games add column board_moves integer;
  `,
  `
  alter table users add column bio text not null default '';
  alter table users add column country text;
  alter table users add column links text not null default '{}';
  `,
  `
  create table mates_solved (
    user_id text not null references users(id),
    problem_id text not null,
    solved_at integer not null,
    primary key (user_id, problem_id)
  );
  `,
  `
  create table lesson_progress (
    user_id text not null references users(id),
    exercise_id text not null,
    stars integer not null,
    updated_at integer not null,
    primary key (user_id, exercise_id)
  );
  `,
  `
  create table puzzle_ratings (
    user_id text primary key references users(id),
    rating real not null,
    deviation real not null,
    volatility real not null,
    games integer not null
  );
  create table puzzle_stats (
    puzzle_id text primary key,
    rating real not null,
    deviation real not null,
    volatility real not null,
    plays integer not null,
    wins integer not null
  );
  create table puzzle_attempts (
    user_id text not null references users(id),
    puzzle_id text not null,
    win integer not null,
    rating integer,
    change integer,
    created_at integer not null,
    primary key (user_id, puzzle_id)
  );
  create index puzzle_attempts_user on puzzle_attempts(user_id, created_at);
  insert into puzzle_attempts (user_id, puzzle_id, win, rating, change, created_at)
    select user_id, problem_id, 1, null, null, solved_at from mates_solved;
  drop table mates_solved;
  `,
  `
  create table practice_progress (
    user_id text not null references users(id),
    position_id text not null,
    moves integer not null,
    updated_at integer not null,
    primary key (user_id, position_id)
  );
  `,
  `
  create table puzzle_runs (
    user_id text not null references users(id),
    kind text not null,
    score integer not null,
    created_at integer not null
  );
  create index puzzle_runs_user on puzzle_runs(user_id, kind, created_at);
  `,
  `
  alter table games add column clock_byoyomi integer;
  alter table games add column clock_periods integer;
  `,
  `
  alter table ratings add column played_at integer;
  update ratings set played_at = (
    select max(coalesce(ended_at, updated_at)) from games
    where games.rated = 1 and games.status = 'ended' and games.mode = ratings.mode
      and (games.white_user = ratings.user_id or games.black_user = ratings.user_id)
  );
  `,
  `
  create table game_bookmarks (
    user_id text not null references users(id),
    game_id text not null references games(id),
    note text not null default '',
    created_at integer not null,
    updated_at integer not null,
    primary key (user_id, game_id)
  );
  create index game_bookmarks_user on game_bookmarks(user_id, created_at);
  `,
  `
  create table studies (
    id text primary key,
    owner_id text not null references users(id),
    title text not null,
    description text not null default '',
    visibility text not null,
    hidden integer not null default 0,
    created_at integer not null,
    updated_at integer not null
  );
  create index studies_owner on studies(owner_id, updated_at);
  create index studies_listed on studies(visibility, hidden, updated_at);
  create table study_chapters (
    id text primary key,
    study_id text not null references studies(id) on delete cascade,
    position integer not null,
    name text not null,
    fen text not null,
    orientation text not null,
    tree text not null,
    created_at integer not null,
    updated_at integer not null
  );
  create index study_chapters_study on study_chapters(study_id, position);
  alter table reports add column study_id text;
  `,
  `
  alter table users add column follow_policy text not null default 'everyone';
  create table notices (
    id integer primary key autoincrement,
    user_id text not null references users(id) on delete cascade,
    kind text not null,
    actor_id text references users(id) on delete cascade,
    subject text,
    ref text,
    created_at integer not null,
    read_at integer
  );
  create index notices_user on notices(user_id, id);
  `,
  `
  create table discord_links (
    user_id text primary key references users(id) on delete cascade,
    discord_id text not null unique,
    discord_name text not null,
    access_token text not null,
    refresh_token text not null,
    expires_at integer not null,
    tier text,
    metadata text,
    paused integer not null default 0,
    linked_at integer not null,
    synced_at integer
  );
  `,
  `
  create table blocks (
    user_id text not null references users(id) on delete cascade,
    blocked_id text not null references users(id) on delete cascade,
    created_at integer not null,
    primary key (user_id, blocked_id)
  );
  create index blocks_blocked on blocks(blocked_id);
  `,
  `
  create table race_sets (
    id text primary key,
    puzzles text not null,
    public integer not null,
    created_at integer not null
  );
  create index race_sets_public on race_sets(public, created_at);
  create table race_results (
    set_id text not null references race_sets(id),
    user_id text references users(id),
    guest integer,
    score integer not null,
    points text not null,
    created_at integer not null
  );
  create index race_results_set on race_results(set_id);
  create index race_results_user on race_results(user_id, created_at);
  `,
  `
  alter table reports add column chapter_id text;
  alter table reports add column chapter_path text;
  `,
  `
  create table study_likes (
    user_id text not null references users(id),
    study_id text not null references studies(id) on delete cascade,
    created_at integer not null,
    primary key (user_id, study_id)
  );
  create index study_likes_study on study_likes(study_id);
  `,
  `
  alter table games add column draft_queue text;
  `,
  `
  alter table studies add column topics text not null default '';
  `,
  `
  create table arenas (
    id text primary key,
    status text not null,
    mode text not null,
    clock_initial integer not null,
    clock_increment integer not null,
    duration integer not null,
    min_players integer not null,
    starts_at integer not null,
    started_at integer,
    finished_at integer,
    season text not null,
    announced integer not null default 0,
    reminded integer not null default 0,
    created_at integer not null
  );
  create index arenas_status on arenas(status, starts_at);
  create table arena_players (
    arena_id text not null references arenas(id),
    user_id text not null references users(id),
    rating integer not null,
    score integer not null default 0,
    games integer not null default 0,
    wins integer not null default 0,
    losses integer not null default 0,
    streak integer not null default 0,
    drew integer not null default 0,
    paused integer not null default 0,
    rank integer,
    scored_at integer not null,
    joined_at integer not null,
    primary key (arena_id, user_id)
  );
  create index arena_players_user on arena_players(user_id);
  create table arena_pairings (
    game_id text primary key,
    arena_id text not null references arenas(id),
    white_user text,
    black_user text,
    white_rating integer not null,
    black_rating integer not null,
    status text not null,
    winner text,
    white_points integer,
    black_points integer,
    white_doubled integer not null default 0,
    black_doubled integer not null default 0,
    counted integer not null default 0,
    created_at integer not null,
    ended_at integer
  );
  create index arena_pairings_arena on arena_pairings(arena_id, created_at);
  create table trophies (
    id integer primary key,
    user_id text not null references users(id),
    kind text not null,
    arena_id text not null references arenas(id),
    place integer not null,
    players integer not null,
    season text not null,
    created_at integer not null
  );
  create index trophies_user on trophies(user_id, created_at);
  alter table games add column arena_id text;
  `,
  `
  alter table games add column berserk text;
  alter table arena_pairings add column white_berserk integer not null default 0;
  alter table arena_pairings add column black_berserk integer not null default 0;
  create table arena_seasons (
    season text primary key,
    champion_id text,
    players integer not null,
    awarded_at integer not null
  );
  `,
  `
  alter table games add column white_blurs integer not null default 0;
  alter table games add column black_blurs integer not null default 0;
  `,
  `
  create table push_subscriptions (
    endpoint text primary key,
    user_id text not null references users(id) on delete cascade,
    session_id text not null references sessions(id) on delete cascade,
    p256dh text not null,
    auth text not null,
    created_at integer not null
  );
  create index push_subscriptions_user on push_subscriptions(user_id);
  create index push_subscriptions_session on push_subscriptions(session_id);
  `,
  `
  create table scheduled_games (
    id text primary key,
    creator_id text not null references users(id) on delete cascade,
    opponent_id text references users(id) on delete set null,
    settings text not null,
    starts_at integer not null,
    status text not null default 'scheduled',
    game_id text,
    creator_session text,
    opponent_session text,
    reminded integer not null default 0,
    created_at integer not null
  );
  create index scheduled_games_due on scheduled_games(status, starts_at);
  create table scheduled_attendance (
    user_id text not null references users(id) on delete cascade,
    scheduled_id text not null,
    attended integer not null,
    weight integer not null,
    at integer not null,
    primary key (user_id, scheduled_id)
  );
  `,
  `
  create table discord_posts (
    kind text not null,
    ref text not null,
    user_id text not null references users(id) on delete cascade,
    payload text not null,
    message_id text,
    state text not null default 'open',
    game_id text,
    created_at integer not null,
    primary key (kind, ref)
  );
  create index discord_posts_user on discord_posts(user_id, created_at);
  `,
  `
  alter table games add column done_with_last integer not null default 0;
  `,
  `
  alter table games add column full_draft integer not null default 0;
  alter table games add column after_draft text not null default 'first';
  `,
  `
  alter table games add column blind_draft integer not null default 0;
  `,
  `
  alter table games add column partial_betrayal integer not null default 0;
  `,
  `
  alter table games add column last_move_at integer;
  `,
  `
  create table chat_lines (
    id integer primary key autoincrement,
    game_id text not null,
    user_id text not null references users(id) on delete cascade,
    text text,
    phrase text,
    created_at integer not null
  );
  create index chat_lines_game on chat_lines(game_id, id);
  create index chat_lines_user on chat_lines(user_id);
  create index chat_lines_created on chat_lines(created_at);
  create table chat_mutes (
    game_id text not null,
    user_id text not null references users(id) on delete cascade,
    primary key (game_id, user_id)
  );
  alter table users add column chat_enabled integer not null default 1;
  alter table users add column chat_suspended_until integer;
  alter table users add column chat_suspension_reason text;
  alter table users add column age_checked integer not null default 0;
  alter table reports add column chat integer not null default 0;
  `,
  `
  create table chat_holds (
    game_id text primary key,
    record text not null,
    created_at integer not null,
    until_at integer not null
  );
  `,
  // Whether the player is on the puzzle ranking; null until they answer, so they are asked only once.
  `
  alter table users add column puzzle_ranking integer;
  `,
  // New accounts have nothing to catch up on; the ones already here get what they earned before, once.
  `
  alter table users add column emblem text;
  alter table users add column title text;
  alter table users add column achievements_checked integer not null default 1;
  update users set achievements_checked = 0;
  create table achievements (
    user_id text not null references users(id) on delete cascade,
    achievement text not null,
    game_id text,
    earned_at integer not null,
    primary key (user_id, achievement)
  );
  `,
  `
  create table puzzle_votes (
    user_id text not null references users(id) on delete cascade,
    puzzle_id text not null,
    liked integer not null,
    voted_at integer not null,
    primary key (user_id, puzzle_id)
  );
  create index puzzle_votes_puzzle on puzzle_votes(puzzle_id);
  `,
  // The puzzles solved for the holidays, also by whoever had tried them before, which puzzle_attempts does not say.
  `
  alter table users add column emblem_before text;
  create table holiday_puzzles (
    user_id text not null references users(id) on delete cascade,
    kind text not null,
    puzzle_id text not null,
    solved_at integer not null,
    primary key (user_id, kind, puzzle_id)
  );
  create table site_settings (
    key text primary key,
    value text not null
  );
  `,
  // The levels reached of the achievements that have them, each with its date, for their history.
  `
  create table achievement_levels (
    user_id text not null references users(id) on delete cascade,
    achievement text not null,
    level integer not null,
    earned_at integer not null,
    primary key (user_id, achievement, level)
  );
  `,
  // A deleted account stays in the standings of the Arenas it played, without the account: `ghost` is a random key, the
  // same in all its rows, so a season still adds them up, and `champion` says it had won that Arena, since its trophy goes.
  // Rated games of deleted accounts say so instead of "Anonymous".
  `
  create table arena_players_kept (
    arena_id text not null references arenas(id),
    user_id text references users(id),
    ghost text,
    champion integer not null default 0,
    rating integer not null,
    score integer not null default 0,
    games integer not null default 0,
    wins integer not null default 0,
    losses integer not null default 0,
    streak integer not null default 0,
    drew integer not null default 0,
    paused integer not null default 0,
    rank integer,
    scored_at integer not null,
    joined_at integer not null,
    primary key (arena_id, user_id)
  );
  insert into arena_players_kept (arena_id, user_id, rating, score, games, wins, losses, streak, drew, paused, rank, scored_at, joined_at)
    select arena_id, user_id, rating, score, games, wins, losses, streak, drew, paused, rank, scored_at, joined_at from arena_players;
  drop table arena_players;
  alter table arena_players_kept rename to arena_players;
  create index arena_players_user on arena_players(user_id);
  alter table arena_seasons add column champion_ghost text;
  update games set white_name = 'Deleted account' where white_user is null and rated = 1;
  update games set black_name = 'Deleted account' where black_user is null and rated = 1;
  `,
  `
  create table wrapped_snapshots (
    user_id text not null references users(id) on delete cascade,
    year integer not null,
    version integer not null,
    time_zone text not null,
    data text not null,
    created_at integer not null,
    primary key (user_id, year)
  );
  `,
  `
  alter table discord_posts add column changed_at integer;
  `,
  // The days a player solved the puzzle of the day, that day, after any number of tries (puzzle_attempts keeps only the first).
  `
  create table daily_puzzle_days (
    user_id text not null references users(id) on delete cascade,
    day text not null,
    puzzle_id text not null,
    solved_at integer not null,
    primary key (user_id, day)
  );
  `,
  // The Swiss tournament: its players (a deleted account kept as `ghost` once it started) and its boards, a bye being a
  // board without a game or a Black player. Points are half points.
  `
  create table swiss (
    id text primary key,
    status text not null,
    mode text not null,
    clock_initial integer not null,
    clock_increment integer not null,
    rounds integer not null,
    min_players integer not null,
    starts_at integer not null,
    started_at integer,
    finished_at integer,
    round integer not null default 0,
    next_round_at integer,
    announced integer not null default 0,
    reminded integer not null default 0,
    created_at integer not null
  );
  create index swiss_status on swiss(status, starts_at);
  create table swiss_players (
    swiss_id text not null references swiss(id),
    user_id text references users(id),
    ghost text,
    rating integer not null,
    withdrawn integer not null default 0,
    rank integer,
    joined_at integer not null,
    primary key (swiss_id, user_id)
  );
  create index swiss_players_user on swiss_players(user_id);
  create table swiss_pairings (
    id integer primary key,
    swiss_id text not null references swiss(id),
    round integer not null,
    game_id text,
    white_user text,
    white_ghost text,
    black_user text,
    black_ghost text,
    status text not null,
    winner text,
    white_points integer not null default 0,
    black_points integer not null default 0,
    created_at integer not null,
    ended_at integer
  );
  create index swiss_pairings_swiss on swiss_pairings(swiss_id, round);
  create index swiss_pairings_game on swiss_pairings(game_id);
  alter table games add column swiss_id text;
  `,
  // The account's email: `email` is the address in use (confirmed, or waiting for its first confirmation), `email_key`
  // its comparison form, set only once confirmed, so one confirmed address belongs to one account. `email_at_signup`
  // marks accounts that gave one at signup, held to it from the start. The links sent by email are stored only as the
  // SHA-256 of their token.
  `
  alter table users add column email text;
  alter table users add column email_key text;
  alter table users add column email_verified_at integer;
  alter table users add column email_at_signup integer not null default 0;
  create unique index users_email_key on users(email_key) where email_key is not null;
  create table email_tokens (
    hash text primary key,
    user_id text not null references users(id) on delete cascade,
    purpose text not null,
    email text not null,
    created_at integer not null,
    expires_at integer not null,
    used_at integer
  );
  create index email_tokens_user on email_tokens(user_id, purpose);
  `,
  // When each email went out, of which flow and from which mailbox (the site's own sender), so each mailbox's daily cap
  // counts across restarts and the moderators see the sends; nothing about whom it went to or what it said. Rows older
  // than 30 days are deleted.
  `
  create table mail_sends (
    at integer not null,
    flow text not null,
    mailbox text not null
  );
  create index mail_sends_mailbox on mail_sends(mailbox, at);
  create index mail_sends_at on mail_sends(at);
  `,
  // The networks each account was used from, as an HMAC of the address under a key kept outside the database (an IPv6
  // address by its /64), never the address. One row per account and network, updated in place; rows not seen for 30
  // days are deleted.
  `
  create table account_networks (
    user_id text not null references users(id) on delete cascade,
    hash text not null,
    first_seen integer not null,
    last_seen integer not null,
    signup integer not null default 0,
    login integer not null default 0,
    session integer not null default 0,
    primary key (user_id, hash)
  ) without rowid;
  create index account_networks_hash on account_networks(hash, last_seen);
  create index account_networks_seen on account_networks(last_seen);
  `,
  // Fair play signals of rated live games, one row per game and player with an account: the think time of each of their
  // moves in the play phase (`[ply, ms, time trouble]` as JSON) and, once the game ended, the rhythm measured from it,
  // and what their page reported during their own turns. The page leaves counted in `games` until now move here, so
  // every signal follows one retention: deleted 90 days after the game ended. And the tries to load Komugi while the
  // engines rest for a tournament: the keyed hash of the network (as `account_networks`), a coarse browser family and
  // the account, if any; deleted after 30 days.
  `
  create table game_signals (
    game_id text not null references games(id) on delete cascade,
    color text not null,
    user_id text not null references users(id) on delete cascade,
    ended_at integer,
    move_times text not null default '[]',
    moves integer,
    measured integer,
    median_ms integer,
    variation real,
    band real,
    correlation real,
    regular integer,
    leaves integer not null default 0,
    away_ms integer not null default 0,
    untrusted integer not null default 0,
    screen_reader integer not null default 0,
    typed integer not null default 0,
    primary key (game_id, color)
  ) without rowid;
  create index game_signals_user on game_signals(user_id, ended_at);
  create index game_signals_ended on game_signals(ended_at);
  insert into game_signals (game_id, color, user_id, ended_at, leaves)
    select id, 'white', white_user, ended_at, white_blurs from games where rated = 1 and white_user is not null and white_blurs > 0 and status != 'aborted'
    union all
    select id, 'black', black_user, ended_at, black_blurs from games where rated = 1 and black_user is not null and black_blurs > 0 and status != 'aborted';
  alter table games drop column white_blurs;
  alter table games drop column black_blurs;
  create table komugi_tries (
    at integer not null,
    tournament_kind text not null,
    tournament_id text not null,
    network text,
    browser text,
    user_id text references users(id) on delete cascade
  );
  create index komugi_tries_at on komugi_tries(at);
  create index komugi_tries_user on komugi_tries(user_id);
  create index komugi_tries_network on komugi_tries(network);
  `,
  // When a puzzle whose first try was lost was solved later, by trying again: it counts as solved for the player's
  // progress, while the rating, the ranking and the yearly summary still go by the first try alone.
  `
  alter table puzzle_attempts add column solved_at integer;
  `,
  KEEP_PAST_DAILY_DAYS,
  // What each player helped build the site with (contributors.ts).
  `
  create table contributions (
    user_id text not null references users(id) on delete cascade,
    area text not null,
    at integer not null,
    primary key (user_id, area)
  ) without rowid;
  `,
  // A run is one per player, kind and time, so one sent twice (its answer was lost) is kept once.
  `
  delete from puzzle_runs where rowid not in (
    select id from (select rowid as id, max(score) from puzzle_runs group by user_id, kind, created_at)
  );
  drop index puzzle_runs_user;
  create unique index puzzle_runs_user on puzzle_runs(user_id, kind, created_at);
  `,
  // Whether the linked Discord account may sign the player in inside Discord.
  `
  alter table discord_links add column sign_in integer not null default 1;
  `,
  // The pass over the games of a year that is over (wrapped.ts), so a restart does not replay them all again: the
  // community's figures, and each player's, which go with their account.
  `
  create table wrapped_years (
    year integer primary key,
    version integer not null,
    data text not null,
    created_at integer not null
  );
  create table wrapped_players (
    user_id text not null references users(id) on delete cascade,
    year integer not null,
    data text not null,
    primary key (user_id, year)
  ) without rowid;
  `,
  // Deliveries in a row the push service refused, to forget a device that refuses them all (push.ts).
  `
  alter table push_subscriptions add column refused integer not null default 0;
  `,
  // Private races keep only the scores of the accounts in them: nobody races their puzzles again (racer.ts).
  `
  delete from race_results where user_id is null and set_id in (select id from race_sets where public = 0);
  update race_sets set puzzles = '[]' where public = 0;
  delete from race_sets where id not in (select set_id from race_results);
  `,
  // Nearly every game is finished, so an index of every status made searches of finished games read and sort them all:
  // one of the games being played, for the start of the server, and two of the finished, by when they ended and in the
  // order the search lists them.
  `
  drop index games_status;
  create index games_started on games(status) where status = 'started';
  create index games_ended on games(ended_at) where status = 'ended';
  create index games_finished on games(created_at desc, id) where status = 'ended';
  `,
  // A session is known by the hash of its cookie (`sessionIdFrom`), wherever its id was copied to, so what is stored
  // signs no one in. Nobody is signed out: the browsers keep their cookies.
  `
  pragma defer_foreign_keys = on;
  update sessions set id = sha256_hex(id);
  update push_subscriptions set session_id = sha256_hex(session_id);
  update games set white_session = sha256_hex(white_session) where white_session != '';
  update games set black_session = sha256_hex(black_session) where black_session != '';
  update challenges set owner_session = sha256_hex(owner_session);
  update seeks set owner_session = sha256_hex(owner_session);
  update scheduled_games set creator_session = sha256_hex(creator_session) where creator_session is not null;
  update scheduled_games set opponent_session = sha256_hex(opponent_session) where opponent_session is not null;
  `,
  // Emails the mail server never took do not count against the cap. A closed report's notice points to the player
  // reported instead of keeping the name they had. What Discord still has to take down after an account is unlinked or
  // deleted waits here until it answers (`DiscordCleanups`).
  `
  alter table mail_sends add column failed integer not null default 0;
  update notices set ref = (select id from users where username = notices.subject), subject = null where kind = 'reportClosed';
  delete from notices where kind = 'reportClosed' and ref is null;
  create table discord_cleanups (
    id integer primary key autoincrement,
    kind text not null,
    payload text not null,
    tries integer not null default 0,
    next_at integer not null,
    created_at integer not null
  );
  create index discord_cleanups_next on discord_cleanups(next_at);
  `,
  // When the opponent of a scheduled game signed up, and indexes for the Arena games of one player, whose counts leave
  // out the few voided games.
  `
  alter table scheduled_games add column opponent_at integer;
  create index arena_pairings_white on arena_pairings(white_user);
  create index arena_pairings_black on arena_pairings(black_user);
  create index games_voided on games(id) where voided = 1;
  `,
  // Puzzles: the puzzle of each day, chosen once, so a release that changes the collection does not change it, and when
  // each player opened the puzzles they have not tried yet, which a restart must not forget. Games: how many moves each
  // has, in the index the search follows with the ratings, so a filter by them reads no other game. Studies: their likes
  // counted as they come and go, their titles as searches compare them, and every chapter's start written one way.
  `
  create table daily_puzzles (
    day text primary key,
    puzzle_id text not null
  ) without rowid;
  insert or ignore into daily_puzzles (day, puzzle_id)
    select day, puzzle_id from daily_puzzle_days group by day, puzzle_id order by count(*) desc;
  create table puzzle_openings (
    user_id text not null references users(id) on delete cascade,
    puzzle_id text not null,
    opened_at integer not null,
    primary key (user_id, puzzle_id)
  ) without rowid;
  alter table games add column plies integer
    generated always as (case when moves = '' then 0 else length(moves) - length(replace(moves, ' ', '')) + 1 end) virtual;
  drop index games_finished;
  create index games_finished on games(created_at desc, id, plies, white_rating, black_rating) where status = 'ended';
  alter table studies add column likes integer not null default 0;
  alter table studies add column title_key text not null default '';
  update studies set title_key = fold_text(title), likes = (select count(*) from study_likes where study_id = studies.id);
  create index studies_liked on studies(visibility, hidden, likes, updated_at);
  create trigger study_liked after insert on study_likes begin
    update studies set likes = likes + 1 where id = new.study_id;
  end;
  create trigger study_unliked after delete on study_likes begin
    update studies set likes = likes - 1 where id = old.study_id;
  end;
  update study_chapters set fen = canonical_fen(fen);
  `,
];

/** A position written the way `toFen` does; one that cannot be read stays as it is. */
const canonicalFen = (fen: string): string => {
  try {
    return toFen(parseFen(fen));
  } catch {
    return fen;
  }
};

/**
 * Runs `work` (never asynchronous) in one transaction: everything it writes is kept, or nothing when it throws. Inside
 * another transaction it is part of that one, so its error has to reach the outer one.
 */
export const transaction = <T>(db: Db, work: () => T): T => {
  if (db.isTransaction) return work();
  db.exec('begin immediate');
  try {
    const result = work();
    db.exec('commit');
    return result;
  } catch (error) {
    // SQLite already undid it by itself after some errors, such as a full disk.
    if (db.isTransaction) db.exec('rollback');
    throw error;
  }
};

export const openDatabase = (path: string): Db => {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  // The command line (`cli.ts`) may be writing to the same file: wait for it instead of failing at once.
  db.exec('pragma busy_timeout = 5000; pragma journal_mode = wal; pragma foreign_keys = on;');
  const { user_version: version } = db.prepare('pragma user_version').get() as { user_version: number };
  // An earlier version of the server started on the database of a later one would write to a schema it does not know.
  if (version > MIGRATIONS.length) {
    db.close();
    throw new Error(`The database is at version ${version} and this server knows only up to ${MIGRATIONS.length}: run a newer version or restore a backup`);
  }
  db.function('sha256_hex', { deterministic: true }, (value) => createHash('sha256').update(String(value)).digest('hex'));
  db.function('fold_text', { deterministic: true }, (value) => foldText(String(value)));
  db.function('canonical_fen', { deterministic: true }, (value) => canonicalFen(String(value)));
  for (let i = version; i < MIGRATIONS.length; i++) {
    transaction(db, () => {
      db.exec(MIGRATIONS[i]!);
      db.exec(`pragma user_version = ${i + 1}`);
    });
  }
  return db;
};
