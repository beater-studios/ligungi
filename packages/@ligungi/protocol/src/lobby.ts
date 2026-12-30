// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { AFTER_DRAFT, MODE_RULES, MODES, offersPartialBetrayal, type AfterDraft, type Color, type Mode } from '@ligungi/engine';
import type { ErrorCode } from './errors.ts';
import { BYOYOMI_PERIODS_MAX, BYOYOMI_SECONDS, CORRESPONDENCE_DAYS, type TimeControl } from './time.ts';
import type { Opponent } from './users.ts';

export type ColorChoice = Color | 'random';

export interface GameSettings {
  readonly mode: Mode;
  readonly rated: boolean;
  /** `null` means no clock: casual games only, unless `daysPerMove` makes it a correspondence game. */
  readonly timeControl: TimeControl | null;
  /** Correspondence: days each player has for every move (`CORRESPONDENCE_DAYS`); `null` for games played live. */
  readonly daysPerMove: number | null;
  /** Color of the player who creates the seek or challenge. White places first in the draft and moves first, unless `randomFirst`. */
  readonly color: ColorChoice;
  /**
   * Casual draft modes only: the draft ends when both players declare done, instead of the
   * rulebook rule where the second player's declaration ends it for both.
   */
  readonly freeDraft: boolean;
  /**
   * Casual draft modes only: done is declared together with a player's last placement, as one turn (as gungi.io plays
   * it), instead of on a turn of its own. See `Position.doneWithLast` in the engine.
   */
  readonly doneWithLast: boolean;
  /**
   * Casual draft modes only: both players place every piece and nobody declares done, so the game starts with empty
   * hands. It leaves no room for `freeDraft` or `doneWithLast`, which are dropped. See `Position.fullDraft`.
   */
  readonly fullDraft: boolean;
  /** Casual draft modes only: who moves first once the draft is over; `first` (the rulebook) otherwise. */
  readonly afterDraft: AfterDraft;
  /**
   * Casual draft modes without a live clock (correspondence or no clock) only: both players build their draft at the
   * same time, each without seeing the other's, and both are shown once both have confirmed. It plays as a free draft
   * (`freeDraft` and `doneWithLast` are dropped), and the first move after it goes to the first or the second player.
   */
  readonly blindDraft: boolean;
  /**
   * Casual games of the advanced mode only (`offersPartialBetrayal`): the Tactician may turn any of the enemy pieces of a
   * tower, not all or none as in the rulebook. See `Position.partialBetrayal` in the engine.
   */
  readonly partialBetrayal: boolean;
  /**
   * Casual games only: who starts (places first in the draft, or moves first in the fixed setups) is drawn when the
   * game starts, as in the rulebook, so Black may start. Without it White always starts.
   */
  readonly randomFirst: boolean;
}

export interface SeekView {
  readonly id: string;
  readonly settings: GameSettings;
  readonly player: Opponent;
  readonly mine: boolean;
  readonly createdAt: number;
  /** For the player's own seeks: whether it was posted on Discord. */
  readonly posted?: boolean;
}

export interface ChallengeView {
  readonly id: string;
  readonly settings: GameSettings;
  readonly challenger: Opponent;
  /** The player a challenge from a profile is meant for; `null` for an open link anyone can accept. */
  readonly destination: Opponent | null;
  readonly mine: boolean;
  readonly status: 'open' | 'accepted' | 'canceled' | 'declined';
  readonly gameId: string | null;
}

/** Who may challenge a player from their profile. */
export const CHALLENGE_POLICIES = ['everyone', 'following', 'nobody'] as const;
export type ChallengePolicy = (typeof CHALLENGE_POLICIES)[number];

export interface LobbyView {
  readonly seeks: readonly SeekView[];
  readonly playing: number;
  readonly online: number;
}

const COLOR_CHOICES: readonly string[] = ['white', 'black', 'random'];

/** Only a number as such: nothing is converted into one. */
const numberIn = (value: unknown): number => (typeof value === 'number' ? value : NaN);

/** Validates user input for a new game. Returns an error code when invalid. */
export const parseSettings = (input: unknown): GameSettings | ErrorCode => {
  if (typeof input !== 'object' || input === null) return 'invalidSettings';
  const value = input as Record<string, unknown>;
  if (!(MODES as readonly unknown[]).includes(value.mode)) return 'invalidMode';
  if (typeof value.rated !== 'boolean') return 'invalidRated';
  if (!COLOR_CHOICES.includes(value.color as string)) return 'invalidColor';
  let timeControl: TimeControl | null = null;
  if (value.timeControl !== null) {
    const tc = typeof value.timeControl === 'object' ? (value.timeControl as Record<string, unknown>) : {};
    const initial = numberIn(tc.initial);
    const increment = numberIn(tc.increment);
    const byoyomi = tc.byoyomi === undefined ? 0 : numberIn(tc.byoyomi);
    if (byoyomi !== 0) {
      // Byo-yomi: the main time may be zero, there is no increment, and the periods are counted.
      const periods = numberIn(tc.periods);
      if (!BYOYOMI_SECONDS.includes(byoyomi) || !Number.isInteger(periods) || periods < 1 || periods > BYOYOMI_PERIODS_MAX || increment !== 0) {
        return 'invalidByoyomi';
      }
      if (!Number.isInteger(initial) || initial < 0 || initial > 3 * 3600) return 'invalidInitialTime';
      timeControl = { initial, increment: 0, byoyomi, periods };
    } else {
      if (!Number.isInteger(initial) || initial < 60 || initial > 3 * 3600) return 'invalidInitialTime';
      if (!Number.isInteger(increment) || increment < 0 || increment > 180) return 'invalidIncrement';
      timeControl = { initial, increment };
    }
  }
  let daysPerMove: number | null = null;
  if (value.daysPerMove !== undefined && value.daysPerMove !== null) {
    if (timeControl || !CORRESPONDENCE_DAYS.includes(value.daysPerMove as number)) return 'invalidDaysPerMove';
    daysPerMove = value.daysPerMove as number;
  }
  if (value.rated && !timeControl && !daysPerMove) return 'unlimitedNotRated';
  if (value.freeDraft !== undefined && typeof value.freeDraft !== 'boolean') return 'invalidDraftOption';
  const freeDraft = value.freeDraft === true && MODE_RULES[value.mode as Mode].draft;
  if (value.rated && freeDraft) return 'ratedNeedsOfficialDraft';
  if (value.doneWithLast !== undefined && typeof value.doneWithLast !== 'boolean') return 'invalidDraftOption';
  const draftMode = MODE_RULES[value.mode as Mode].draft;
  if (value.fullDraft !== undefined && typeof value.fullDraft !== 'boolean') return 'invalidDraftOption';
  const fullDraft = value.fullDraft === true && draftMode;
  const doneWithLast = value.doneWithLast === true && draftMode && !fullDraft;
  if (value.rated && (doneWithLast || fullDraft)) return 'ratedNeedsOfficialDraft';
  if (value.afterDraft !== undefined && !(AFTER_DRAFT as readonly unknown[]).includes(value.afterDraft)) return 'invalidDraftOption';
  const afterDraft: AfterDraft = draftMode ? ((value.afterDraft as AfterDraft | undefined) ?? 'first') : 'first';
  if (value.rated && afterDraft !== 'first') return 'ratedNeedsOfficialDraft';
  if (value.blindDraft !== undefined && typeof value.blindDraft !== 'boolean') return 'invalidDraftOption';
  const blindDraft = value.blindDraft === true && draftMode && !fullDraft;
  if (value.rated && blindDraft) return 'ratedNeedsOfficialDraft';
  if (blindDraft && timeControl) return 'blindDraftNeedsNoClock';
  // Nobody finishes before the other in a blind draft: both confirm, and the record shows no order between them.
  if (blindDraft && afterDraft !== 'first' && afterDraft !== 'second') return 'invalidDraftOption';
  if (value.partialBetrayal !== undefined && typeof value.partialBetrayal !== 'boolean') return 'invalidSettings';
  const partialBetrayal = value.partialBetrayal === true && offersPartialBetrayal(value.mode as Mode);
  if (value.rated && partialBetrayal) return 'ratedNeedsOfficialDraft';
  if (value.randomFirst !== undefined && typeof value.randomFirst !== 'boolean') return 'invalidSettings';
  const randomFirst = value.randomFirst === true;
  if (value.rated && randomFirst) return 'ratedNeedsWhiteFirst';
  return {
    mode: value.mode as Mode,
    rated: value.rated,
    timeControl,
    daysPerMove,
    color: value.color as ColorChoice,
    freeDraft: freeDraft && !fullDraft && !blindDraft,
    doneWithLast: doneWithLast && !blindDraft,
    fullDraft,
    afterDraft,
    blindDraft,
    partialBetrayal,
    randomFirst,
  };
};
