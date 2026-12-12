// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, isMarshalAttacked, type Move, type Position } from '@ligungi/engine';
import { spokenMoveText, spokenSquare, type Speaker } from './blind.ts';
import { getT, pieceNamesFor } from '../i18n/index.ts';
import { prefs, type SpeechPlace } from '../prefs/prefs.ts';
import { playSound, speak } from '../sound.ts';

/** Who made the move, from the viewer's side: their own, their opponent's, or a game they only watch or review. */
export type Mover = 'self' | 'opponent' | 'other';

const speaker = (): Speaker => {
  const t = getT();
  return { t, names: pieceNamesFor(t, prefs.get().pieceNames), square: spokenSquare };
};

/**
 * Says the move when the player asked for spoken moves at this place and from this side. Quiet with the screen reader
 * mode on, whose own announcements would talk over it. Returns whether it spoke.
 */
export const sayMove = (place: SpeechPlace, before: Position, move: Move, mover: Mover, after = applyMove(before, move)): boolean => {
  const { spokenMoves, spokenPlaces, spokenStyle, screenReader, sound } = prefs.get();
  if (spokenMoves === 'off' || !sound || screenReader || !spokenPlaces.includes(place)) return false;
  if (spokenMoves === 'opponent' && mover === 'self') return false;
  const s = speaker();
  // In line: the opponent's answer must not cut off the move just said.
  speak(spokenMoveText(s, before, move, spokenStyle, after), s.t.locale, 'queue');
  return true;
};

/**
 * The voice when the move is said; else the check sound when the move leaves the other side's Marshal attacked, or the
 * move or capture sound: where a page used to play only the sound. `after` is the position the move leads to, or, for a
 * move that stands for the moves after it (Komugi's 終 placement and its `done`), the position they lead to.
 */
export const moveSound = (place: SpeechPlace, before: Position, move: Move, mover: Mover, after = applyMove(before, move)): void => {
  if (sayMove(place, before, move, mover, after)) return;
  if (after.phase === 'play' && isMarshalAttacked(after, after.turn)) playSound('check');
  else playSound(move.kind === 'move' && move.action === 'capture' ? 'capture' : 'move');
};

/** A sample for the settings page, in the chosen form, wherever spoken moves are set to go. */
export const speakSample = (before: Position, move: Move): void => {
  const s = speaker();
  speak(spokenMoveText(s, before, move, prefs.get().spokenStyle), s.t.locale);
};
