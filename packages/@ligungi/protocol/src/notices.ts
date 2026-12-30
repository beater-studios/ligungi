// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/** Who may follow a player. `following` means only the players they follow themselves. */
export const FOLLOW_POLICIES = ['everyone', 'following', 'nobody'] as const;
export type FollowPolicy = (typeof FOLLOW_POLICIES)[number];

/**
 * What the bell tells a player besides challenges and games: a new follower, and what moderation decided about
 * them (`renamed`, `profileCleared`, `gameVoided`, the study ones, `suspensionLifted`, `chatSuspended`
 * with the number of days, or none for good, as `subject`, and `chatRestored`) or about a report they sent
 * (`reportClosed`), and the weekly Arena: `arenaSoon` (it starts in a few minutes, for those who joined), `arenaStarted`
 * (it started, for those who joined but do not have its page open, since only players on the page are paired) and
 * `arenaResult` (their place, with `subject` as `place/players` or `place/players/trophy`), and `seasonChampion` (they won
 * the season named in `subject`). `wrapped`: their year in review is ready, `subject` the year. The Swiss: `swissSoon` (it starts in a few minutes, `ref` the Swiss, for those who
 * joined), `swissRound` (their game of a round started, `ref` the game and `subject` the round) and `swissResult` (their
 * place, `ref` the Swiss and `subject` as `place/players`). `discordLinked`: the Discord account named in `subject` was linked to theirs. `achievement`: they earned the achievement named in `subject`, in the game in `ref` if
 * it was one. Scheduled games, with `ref` as the scheduled game: `scheduledJoined` and `scheduledLeft`
 * (an opponent signed up or left, as `actor`), `scheduledCanceled` (its creator withdrew it, or, with `outage` as
 * `subject`, the site was down at its time), `scheduledSoon` (it starts within the hour or the next minutes, `subject`
 * as `hour` or `soon`), `scheduledMissed` (the opponent did not show up) and `scheduledNoShow` (the player did not, `subject` as `warning`, `day` or `week`, the block it brought).
 */
export const NOTICE_KINDS = [
  'follow',
  'reportClosed',
  'renamed',
  'profileCleared',
  'gameVoided',
  'studyHidden',
  'studyRestored',
  'studyDeleted',
  'studyDrawingsCleared',
  'suspensionLifted',
  'chatSuspended',
  'chatRestored',
  'arenaSoon',
  'arenaStarted',
  'arenaResult',
  'seasonChampion',
  'swissSoon',
  'swissRound',
  'swissResult',
  'achievement',
  'wrapped',
  'discordLinked',
  'scheduledJoined',
  'scheduledLeft',
  'scheduledCanceled',
  'scheduledSoon',
  'scheduledMissed',
  'scheduledNoShow',
] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];

export interface NoticeView {
  readonly id: number;
  readonly kind: NoticeKind;
  /** `follow`: the follower, by their current name. Moderators are never named. */
  readonly actor: string | null;
  /** The study title, the new username or the reported player, depending on the kind. */
  readonly subject: string | null;
  /** The id of the game or study the notice is about, when it still has a page. */
  readonly ref: string | null;
  readonly createdAt: number;
  readonly read: boolean;
}

/** How many notices the bell lists, newest first. */
export const NOTICES_MAX = 20;
/** How many notices are kept per player, of the moderation decisions and of the others apart; older ones are deleted. */
export const NOTICES_KEPT = 50;
