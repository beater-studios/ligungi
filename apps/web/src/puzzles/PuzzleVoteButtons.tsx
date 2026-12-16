// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { PUZZLE_VOTES, type PuzzleVote } from '@ligungi/protocol';
import { useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { useT } from '../i18n/index.ts';
import { icons } from '../icons.ts';

/** Whether the player liked a puzzle they tried, once it is over. The same button again takes the vote back. */
export const PuzzleVoteButtons = ({ id, saved }: { readonly id: string; readonly saved: PuzzleVote | null }) => {
  const t = useT();
  const words = t.puzzles;
  const [vote, setVote] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const choose = async (value: PuzzleVote) => {
    setBusy(true);
    setError(null);
    try {
      setVote((await api.post<{ vote: PuzzleVote | null }>(`/api/puzzles/${id}/vote`, { vote: vote === value ? null : value })).vote);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="ligungi-puzzle__vote" role="group" aria-label={words.voteQuestion}>
      <span>{vote ? words.voteThanks : words.voteQuestion}</span>
      {PUZZLE_VOTES.map((value) => (
        <button
          key={value}
          type="button"
          class={`button button-empty is-${value}`}
          data-icon={icons.ThumbsUp}
          aria-pressed={vote === value}
          aria-label={words.votes[value]}
          title={words.votes[value]}
          disabled={busy}
          onClick={() => void choose(value)}
        />
      ))}
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
};
