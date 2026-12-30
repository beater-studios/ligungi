// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Mode } from '@ligungi/engine';
import {
  EMAIL_REQUIRED_FROM,
  type AccountEmail,
  type GameSummary,
  type GameView,
  type Me,
  type PlayerLook,
  type PlayerView,
  type TvGame,
  type UserProfile,
  type UserRef,
} from '@ligungi/protocol';

/** Example data with the shapes of `@ligungi/protocol`, to be adjusted per test with spread overrides. */

export const user = (name: string): UserRef => ({ id: `id-${name}`, name });

export const ALICE = user('alice');
export const BOB = user('bob');

/** An account's email, confirmed unless `overrides` say otherwise. */
export const accountEmail = (account: UserRef, overrides: Partial<AccountEmail> = {}): AccountEmail => ({
  address: `${account.name}@example.com`,
  verified: true,
  pending: null,
  requiredFrom: EMAIL_REQUIRED_FROM,
  restricted: false,
  ...overrides,
});

export const me = (account: UserRef | null, overrides: Partial<Me> = {}): Me => ({
  user: account,
  playing: [],
  moderator: false,
  puzzleRating: null,
  holidays: true,
  email: account ? accountEmail(account) : null,
  wrapped: null,
  now: Date.now(),
  ...overrides,
});

/** A player who chose no emblem nor title. */
export const NO_LOOK: PlayerLook = { emblem: null, title: null };

export const player = (account: UserRef | null, overrides: Partial<PlayerView> = {}): PlayerView => ({
  name: account?.name ?? 'Anonymous',
  user: account,
  rating: account ? 1500 : null,
  provisional: false,
  ratingDiff: null,
  online: true,
  look: account ? NO_LOOK : null,
  ...overrides,
});

/** A rated Advanced game at 5+3, Alice (White) against Bob, just started and seen by Alice. */
export const gameView = (overrides: Partial<GameView> = {}): GameView => ({
  id: 'abcd1234',
  mode: 'advanced',
  rated: true,
  timeControl: { initial: 300, increment: 3 },
  players: { white: player(ALICE), black: player(BOB) },
  firstPlayer: 'white',
  freeDraft: false,
  doneWithLast: false,
  fullDraft: false,
  afterDraft: 'first',
  blindDraft: false,
  partialBetrayal: false,
  blindReady: null,
  moves: [],
  status: 'started',
  outcome: null,
  clock: { white: 300_000, black: 300_000, running: null },
  daysPerMove: null,
  deadlineIn: null,
  drawOffer: null,
  takebackOffer: null,
  voided: false,
  rematchOffer: null,
  rematchId: null,
  you: 'white',
  canAbort: true,
  canClaimVictory: false,
  canTakeback: false,
  canGiveTime: false,
  draftQueue: [],
  arena: null,
  swiss: null,
  berserk: { white: false, black: false },
  canBerserk: false,
  createdAt: Date.UTC(2026, 11, 5, 12),
  endedAt: null,
  ...overrides,
});

/** The same value for every mode. */
export const perMode = <T>(value: T): Record<Mode, T> => ({ intro: value, beginner: value, intermediate: value, advanced: value });

/** A finished rated Advanced game of the list kind (history, TV, search), Alice (White) beating Bob. */
export const gameSummary = (overrides: Partial<GameSummary> = {}): GameSummary => ({
  id: 'game0001',
  mode: 'advanced',
  rated: true,
  timeControl: { initial: 300, increment: 3 },
  players: {
    white: { name: 'alice', user: ALICE, rating: 1500, provisional: false, ratingDiff: 8 },
    black: { name: 'bob', user: BOB, rating: 1480, provisional: false, ratingDiff: -8 },
  },
  status: 'ended',
  outcome: { winner: 'white', reason: 'mate' },
  plies: 42,
  fen: '4m4/9/9/9/9/9/9/9/4M4 w - advanced p w',
  createdAt: Date.UTC(2026, 11, 1, 12),
  endedAt: Date.UTC(2026, 11, 1, 12, 20),
  clock: null,
  daysPerMove: null,
  deadlineIn: null,
  turn: null,
  waitingOn: overrides.turn ? [overrides.turn] : [],
  voided: false,
  arena: null,
  ...overrides,
});

/** A live game as the TV lists it: Alice and Bob at 5+3, White to move, nobody watching, no move yet. */
export const tvGame = (overrides: Partial<TvGame> = {}): TvGame => ({
  ...gameSummary({ status: 'started', outcome: null, endedAt: null, turn: 'white', clock: { white: 300_000, black: 300_000, running: 'white' } }),
  spectators: 0,
  recent: { fen: '4m4/9/9/9/9/9/9/9/4M4 w - advanced p w', moves: [] },
  ...overrides,
});

/** Bob's profile as seen by another player: rated in Advanced only, followed by no one. */
export const userProfile = (account: UserRef = BOB, overrides: Partial<UserProfile> = {}): UserProfile => ({
  user: account,
  createdAt: Date.UTC(2026, 9, 1),
  online: true,
  ratings: {
    ...perMode({ rating: 1500, deviation: 350, games: 0, provisional: true }),
    advanced: { rating: 1620, deviation: 80, games: 30, provisional: false },
  },
  ranks: { ...perMode(null), advanced: 4 },
  counts: { games: 30, rated: 30, wins: 18, losses: 10, draws: 2 },
  records: { ...perMode({ wins: 0, draws: 0, losses: 0 }), advanced: { wins: 18, draws: 2, losses: 10 } },
  followers: 3,
  following: 1,
  followed: false,
  blocked: false,
  canChallenge: true,
  canFollow: true,
  details: { bio: '', country: null, links: {} },
  look: NO_LOOK,
  achievements: [],
  contributions: [],
  playing: [],
  recent: [],
  ...overrides,
});
