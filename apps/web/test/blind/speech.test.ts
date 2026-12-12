// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, fromRulebook, initialPosition, type Move, type Role } from '@ligungi/engine';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const played: string[] = [];
const spoken: string[] = [];
vi.mock('../../src/sound.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/sound.ts')>()),
  playSound: (name: string) => played.push(name),
  speak: (text: string) => spoken.push(text),
}));
const { moveSound } = await import('../../src/blind/speech.ts');
const { updatePrefs } = await import('../../src/prefs/prefs.ts');

beforeEach(() => {
  played.splice(0);
  spoken.splice(0);
  updatePrefs({ spokenMoves: 'off' });
});

describe('move sounds', () => {
  const drop = (role: Role, column: number, row: number): Move => ({ kind: 'drop', role, to: fromRulebook(column, row) });
  const done: Move = { kind: 'done' };

  it('sounds the check of a placement whose done, in the same reply, starts the play phase with White in check', () => {
    // White placed its Marshal and is done; Black's General on the same column ends the draft (spoken moves are off).
    const from = [drop('marshal', 5, 9), drop('marshal', 4, 1), done].reduce(applyMove, initialPosition('advanced', 'white'));
    const general = drop('general', 5, 3);
    moveSound('computer', from, general, 'opponent', applyMove(applyMove(from, general), done));
    // The placement alone leaves the draft on, with nothing to check.
    moveSound('computer', from, general, 'opponent');
    expect(played).toEqual(['check', 'move']);
  });

  it('says the end of the draft and the check of a placement whose done, in the same reply, starts the play phase', () => {
    updatePrefs({ spokenMoves: 'all', spokenPlaces: ['computer'], spokenStyle: 'short', sound: true, screenReader: false });
    const from = [drop('marshal', 5, 9), drop('marshal', 4, 1), done].reduce(applyMove, initialPosition('advanced', 'white'));
    const general = drop('general', 5, 3);
    moveSound('computer', from, general, 'opponent', applyMove(applyMove(from, general), done));
    moveSound('computer', from, general, 'opponent');
    expect(played).toEqual([]);
    expect(spoken).toHaveLength(2);
    expect(spoken[0]).toMatch(/Draft over\. Check\.$/);
    expect(spoken[1]).not.toMatch(/Draft over|Check/);
  });
});
