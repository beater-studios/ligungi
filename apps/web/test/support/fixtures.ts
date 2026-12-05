import type { GameView, Me, PlayerView, UserRef } from '@ligungi/protocol';

/** Example data with the shapes of `@ligungi/protocol`, to be adjusted per test with spread overrides. */

export const user = (name: string): UserRef => ({ id: `id-${name}`, name });

export const ALICE = user('alice');
export const BOB = user('bob');

export const me = (account: UserRef | null, overrides: Partial<Me> = {}): Me => ({
  user: account,
  playing: [],
  moderator: false,
  puzzleRating: null,
  ...overrides,
});

export const player = (account: UserRef | null, overrides: Partial<PlayerView> = {}): PlayerView => ({
  name: account?.name ?? 'Anonymous',
  user: account,
  rating: account ? 1500 : null,
  provisional: false,
  ratingDiff: null,
  online: true,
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
  berserk: { white: false, black: false },
  canBerserk: false,
  createdAt: Date.UTC(2026, 11, 5, 12),
  endedAt: null,
  ...overrides,
});
