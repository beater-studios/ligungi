// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { PlayerPuzzle } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { session } from '../core/session.ts';
import { useStore } from '../core/store.ts';
import { useT } from '../i18n/index.ts';
import { readLocalSolved } from '../puzzles/puzzleProgress.ts';

/** How many puzzles the profile shows before the button for all of them. */
const SHOWN = 6;

/**
 * The puzzles made from a player's games. Which game each one comes from shows on its own page once it is solved, never
 * here. Nothing when there are none.
 */
export const ProfilePuzzles = ({ name }: { readonly name: string }) => {
  const t = useT();
  const { user } = useStore(session);
  const [puzzles, setPuzzles] = useState<readonly PlayerPuzzle[]>([]);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let alive = true;
    setPuzzles([]);
    setAll(false);
    api
      .get<PlayerPuzzle[]>(`/api/users/${encodeURIComponent(name)}/puzzles`)
      .then((list) => {
        // Without an account, the browser knows what was solved.
        const solvedHere = new Set(user ? [] : readLocalSolved());
        if (alive) setPuzzles(list.map((puzzle) => ({ ...puzzle, solved: puzzle.solved || solvedHere.has(puzzle.id) })));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [name, user?.id]);
  if (puzzles.length === 0) return null;
  const words = t.profile;
  return (
    <section class="ligungi-card ligungi-profile-studies">
      <div class="ligungi-profile-studies__head">
        <h2>{words.puzzlesTitle}</h2>
        <span class="ligungi-profile-studies__meta">{words.puzzlesSolved(puzzles.filter(({ solved }) => solved).length, puzzles.length)}</span>
      </div>
      <p>{words.puzzlesText}</p>
      <ul class="ligungi-profile-studies__list">
        {puzzles.slice(0, all ? undefined : SHOWN).map((puzzle) => (
          <li key={puzzle.id}>
            <a href={`/puzzles/${puzzle.id}`}>
              <strong>{puzzle.kind === 'mate' ? t.puzzles.taskMate(puzzle.color, puzzle.moves) : t.puzzles.taskMaterial(puzzle.color)}</strong>
              <span class="ligungi-profile-studies__meta">
                <span>{t.modes[puzzle.mode]}</span>
                <span>{puzzle.rating}</span>
                {!puzzle.ownSide && <span>{words.puzzlesOtherSide}</span>}
                {puzzle.solved && <span class="ligungi-tag">{t.puzzles.solvedTag}</span>}
              </span>
            </a>
          </li>
        ))}
      </ul>
      {!all && puzzles.length > SHOWN && (
        <div class="ligungi-profile__more">
          <button type="button" class="button button-empty" onClick={() => setAll(true)}>
            {words.puzzlesAll(puzzles.length)}
          </button>
        </div>
      )}
    </section>
  );
};
