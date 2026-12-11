// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { applyMove, initialPosition, optionTags, parseFen, parseGameRecord, parseMove, positionOptionsOf, toFen, type GameRecord } from '../src/index.ts';
import { build, moveStrings, movesFrom, sq } from './helpers.ts';

describe('partial betrayal', () => {
  it('offers each set of enemy pieces the hand can swap, one or both', () => {
    const position = build({ e5: 'PT', f6: 'pr' }, { hands: { white: { soldier: 1, rider: 1 } }, partialBetrayal: true });
    const moves = movesFrom(position, 'e5').filter((m) => m.startsWith('f6'));
    expect(moves.sort()).toEqual(['f6=', 'f6=^1', 'f6=^12', 'f6=^2', 'f6x']);
    const after = applyMove(position, parseMove('e5f6=^1')!);
    expect(after.board[sq('f6')]!.map((p) => p.color)).toEqual(['white', 'black', 'white']);
    expect(after.hands.white.soldier).toBe(0);
    expect(after.hands.white.rider).toBe(1);
  });

  it('still needs a matching piece in hand for each piece swapped', () => {
    const position = build({ e5: 'PT', f6: 'pr' }, { hands: { white: { soldier: 1 } }, partialBetrayal: true });
    expect(movesFrom(position, 'e5').filter((m) => m.includes('^'))).toEqual(['f6=^1']);
    const twoAlike = build({ e5: 'PT', f6: 'pp' }, { hands: { white: { soldier: 1 } }, partialBetrayal: true });
    expect(
      movesFrom(twoAlike, 'e5')
        .filter((m) => m.includes('^'))
        .sort(),
    ).toEqual(['f6=^1', 'f6=^2']);
  });

  it('works when the tactician is dropped too', () => {
    const position = build({ e1: 'M', d2: 'sS' }, { hands: { white: { tactician: 1, samurai: 1 } }, partialBetrayal: true });
    expect(moveStrings(position).filter((m) => m.startsWith('T*d2'))).toEqual(['T*d2', 'T*d2^1']);
  });

  it('exists only in the advanced mode, the one tall enough for two enemy pieces under the tactician', () => {
    expect(initialPosition('advanced', 'white', { partialBetrayal: true }).partialBetrayal).toBe(true);
    expect(initialPosition('intermediate', 'white', { partialBetrayal: true }).partialBetrayal).toBe(false);
    expect(initialPosition('beginner', 'white', { partialBetrayal: true }).partialBetrayal).toBe(false);
  });

  it('round-trips through the FEN and the record tags', () => {
    for (const options of [{ partialBetrayal: true }, { partialBetrayal: true, freeDraft: true, afterDraft: 'second' as const }]) {
      const position = initialPosition('advanced', 'white', options);
      expect(positionOptionsOf(parseFen(toFen(position)))).toEqual(positionOptionsOf(position));
    }
    const tags = optionTags(positionOptionsOf(initialPosition('advanced', 'white', { partialBetrayal: true })));
    expect(tags).toEqual([['Betrayal', 'partial']]);
    const record = parseGameRecord('[Mode "advanced"]\n[Betrayal "partial"]\n\nM*e1') as GameRecord;
    expect(record.partialBetrayal).toBe(true);
    expect(toFen(record.moves.reduce(applyMove, initialPosition('advanced', 'white', record)))).toContain('^');
  });
});
