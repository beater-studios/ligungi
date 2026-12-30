// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { serverNow } from '../core/serverClock.ts';
import type { PieceNames } from '@ligungi/board';
import type { AfterDraft, Outcome } from '@ligungi/engine';
import { DAY_MS, DELETED_NAME, formatTimeControl, isErrorCode, type GameSettings, type TimeControl, type UserRef } from '@ligungi/protocol';
import type { ColorChoice } from '@ligungi/protocol';
import { prefs, resolveLang, updatePrefs, type Prefs, type Theme } from '../prefs/prefs.ts';
import { useStore } from '../core/store.ts';
import { ENGLISH, listText, loadAllLanguages, loadLanguage, loads, messagesFor, pieceNamesFor, type Messages } from './messages.ts';

export { ENGLISH, listText, loadAllLanguages, loadLanguage, messagesFor, pieceNamesFor, type Messages };

let languageAsked = 0;

/**
 * Switches the language once its messages are in, so the page does not show English in between. Without them nothing
 * changes, and the answer is `false`: the choice would be kept while every text stayed in English. Of two languages picked
 * in a row, the last one stays, whichever loads first.
 */
export const setLanguage = async (lang: Prefs['lang']): Promise<boolean> => {
  const asked = ++languageAsked;
  const loaded = await loadLanguage(resolveLang(lang));
  if (asked !== languageAsked) return true;
  if (!loaded) return false;
  updatePrefs({ lang });
  return true;
};

// A language chosen another way (another tab, the browser languages) loads too.
prefs.subscribe(() => void loadLanguage(resolveLang(prefs.get().lang)));

/** Messages for code outside components (API errors, document title). */
export const getT = (): Messages => messagesFor(resolveLang(prefs.get().lang));

export const useT = (): Messages => {
  useStore(loads);
  return messagesFor(resolveLang(useStore(prefs).lang));
};

export const usePieceNames = (): PieceNames => pieceNamesFor(useT(), useStore(prefs).pieceNames);

/** The non-zero counts of an activity entry: "2 wins, 1 loss". */
export const activityRecord = (t: Messages, wins: number, draws: number, losses: number): string =>
  [wins && t.activity.wins(wins), draws && t.activity.draws(draws), losses && t.activity.losses(losses)].filter(Boolean).join(', ');

/** Players without an account are stored with a placeholder name; show it in the reader's language. */
/** A player's name: without an account, "Anonymous", or "Deleted account" for an account deleted since. */
export const playerName = (t: Messages, player: { readonly name: string; readonly user: unknown }): string =>
  player.user ? player.name : player.name === DELETED_NAME ? t.common.deletedAccount : t.common.anonymous;

/** The name of an account, which may have been deleted since (an Arena's standings keep it). */
export const refName = (t: Messages, user: UserRef): string => (user.deleted ? t.common.deletedAccount : user.name);

export const themeLabel = (t: Messages, theme: Theme): string => ({ auto: t.settings.auto, light: t.settings.light, dark: t.settings.dark })[theme];

export const colorChoiceOptions = (t: Messages): { value: ColorChoice; label: string }[] =>
  (['white', 'random', 'black'] as const).map((value) => ({ value, label: t.colorChoices[value] }));

export const errorText = (t: Messages, code: unknown, fallback?: string): string => (isErrorCode(code) ? t.errors[code] : (fallback ?? t.genericError));

export const outcomeText = (t: Messages, outcome: Outcome | null, aborted = false): string => {
  if (aborted) return t.aborted;
  if (!outcome) return t.ongoing;
  const reason = t.reasons[outcome.reason];
  return outcome.winner ? t.win(outcome.winner, reason) : t.draw(reason);
};

export const timeControlText = (t: Messages, tc: TimeControl | null): string => (tc ? formatTimeControl(tc) : t.noClock);

/** The pace of a game: its clock, or the days per move of a correspondence game. */
export const speedText = (t: Messages, game: { readonly timeControl: TimeControl | null; readonly daysPerMove: number | null }): string =>
  game.daysPerMove ? t.daysPerMove(game.daysPerMove) : timeControlText(t, game.timeControl);

/** The unofficial rules of a casual game, as `GameSettings` carries them. */
type RuleOptions = {
  readonly freeDraft?: boolean;
  readonly doneWithLast?: boolean;
  readonly fullDraft?: boolean;
  readonly blindDraft?: boolean;
  readonly afterDraft?: AfterDraft;
  readonly partialBetrayal?: boolean;
  readonly randomFirst?: boolean;
};

/** The unofficial rules a casual game plays, as short tags; none for the rulebook. */
export const ruleTags = (t: Messages, settings: RuleOptions): string[] =>
  [
    settings.blindDraft ? t.blindDraftTag : null,
    settings.fullDraft ? t.fullDraftTag : null,
    settings.freeDraft ? t.freeDraftTag : null,
    settings.doneWithLast ? t.doneWithLastTag : null,
    settings.afterDraft && settings.afterDraft !== 'first' ? t.afterDraftTags[settings.afterDraft] : null,
    settings.partialBetrayal ? t.partialBetrayalTag : null,
    settings.randomFirst ? t.randomFirstTag : null,
  ].filter((tag): tag is string => tag !== null);

/** The mode, followed by the unofficial rules in parentheses when there are any. */
export const modeText = (t: Messages, settings: RuleOptions & { readonly mode: GameSettings['mode'] }): string => {
  const tags = ruleTags(t, settings);
  return `${t.modes[settings.mode]}${tags.length ? ` (${tags.join(', ')})` : ''}`;
};

export const settingsText = (t: Messages, settings: Pick<GameSettings, 'mode' | 'rated' | 'timeControl' | 'daysPerMove'> & RuleOptions): string =>
  `${modeText(t, settings)} · ${speedText(t, settings)} · ${settings.rated ? t.rated : t.casual}`;

export const formatClock = (ms: number): string => {
  const total = Math.max(0, ms);
  // Correspondence: days and hours are enough; the minutes only matter on the last day.
  if (total >= DAY_MS) return `${Math.floor(total / DAY_MS)}d ${Math.floor((total % DAY_MS) / 3_600_000)}h`;
  const minutes = Math.floor(total / 60_000);
  const seconds = Math.floor((total % 60_000) / 1000);
  if (total < 10_000) return `${seconds}.${Math.floor((total % 1000) / 100)}`;
  if (minutes >= 60) return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
};

/** Free text a person wrote (a moderator's reason), closed with a period when it has no final punctuation. */
export const asSentence = (text: string): string => (/[.!?…]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);

const regionNames = new Map<string, Intl.DisplayNames | null>();

/** A country's name in the page's language, from the browser; the code itself where the browser has no names. */
export const countryName = (t: Messages, code: string): string => {
  let names = regionNames.get(t.locale);
  if (names === undefined) {
    try {
      names = new Intl.DisplayNames([t.locale], { type: 'region' });
    } catch {
      names = null;
    }
    regionNames.set(t.locale, names);
  }
  return names?.of(code.toUpperCase()) ?? code.toUpperCase();
};

export const formatDate = (t: Messages, ms: number): string => new Date(ms).toLocaleDateString(t.locale, { day: '2-digit', month: 'short', year: 'numeric' });

const relativeFormats = new Map<string, Intl.RelativeTimeFormat>();

/** How long ago `ms` was, in the language's words ("3 min ago", "yesterday"); past a week, the date. */
export const timeAgo = (t: Messages, ms: number, now = serverNow()): string => {
  // A server clock slightly ahead of the browser's must not turn the past into the future ("in 2 min").
  const seconds = Math.min(0, Math.round((ms - now) / 1000));
  let format = relativeFormats.get(t.locale);
  if (!format) {
    format = new Intl.RelativeTimeFormat(t.locale, { numeric: 'auto', style: 'short' });
    relativeFormats.set(t.locale, format);
  }
  const steps: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ['second', 60],
    ['minute', 60],
    ['hour', 24],
    ['day', 7],
  ];
  let value = seconds;
  for (const [unit, size] of steps) {
    if (Math.abs(value) < size) return format.format(value, unit);
    value = Math.round(value / size);
  }
  return formatDate(t, ms);
};
