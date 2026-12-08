// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { type DailyPuzzle, type PuzzleRatingView } from '@ligungi/protocol';
import { LESSON_STAGES } from '@ligungi/content';
import { initialPosition } from '@ligungi/engine';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../../core/api.ts';
import { MiniBoard } from '../../components/MiniBoard.tsx';
import { useT } from '../../i18n/index.ts';
import { useLessonProgress } from '../../learn/lessonProgress.ts';
import { usePuzzleRuns } from '../../puzzles/puzzleRuns.ts';

/** For a signed-in player: their puzzle rating, Storm and Streak records and how far the lessons go, each a link. */
export const Training = ({ puzzleRating }: { puzzleRating: PuzzleRatingView | null }) => {
  const t = useT();
  const runs = usePuzzleRuns().view;
  const { progress } = useLessonProgress();
  const stagesDone = progress ? LESSON_STAGES.filter((stage) => stage.exercises.every((exercise) => (progress[exercise.id] ?? 0) > 0)).length : null;
  const rows: Array<{ href: string; label: string; value: string | null }> = [
    { href: '/puzzles/dashboard', label: t.home.puzzleRating, value: puzzleRating ? `${puzzleRating.rating}${puzzleRating.provisional ? '?' : ''}` : null },
    { href: '/storm', label: t.home.stormBest, value: runs ? String(runs.best.storm) : null },
    { href: '/streak', label: t.home.streakBest, value: runs ? String(runs.best.streak) : null },
    { href: '/lessons', label: t.home.lessons, value: stagesDone === null ? null : t.home.lessonsDone(stagesDone, LESSON_STAGES.length) },
  ];
  return (
    <section class="ligungi-card ligungi-home__training">
      <h2>{t.home.trainTitle}</h2>
      <ul>
        {rows.map((row) => (
          <li key={row.href}>
            <a href={row.href}>
              <span>{row.label}</span>
              <strong>{row.value ?? '-'}</strong>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
};

/** The Advanced draft's start: a board with nothing on it, the size of the daily puzzle's. */
const EMPTY_BOARD = initialPosition('advanced');

/** The puzzle of the day, the same for everyone: a small board and a link to solve it. */
export const DailyPuzzleCard = () => {
  const t = useT();
  // undefined while it is on its way; null when it could not be loaded, which hides the card rather than show an empty one.
  const [daily, setDaily] = useState<DailyPuzzle | null | undefined>(undefined);
  useEffect(() => {
    api
      .get<DailyPuzzle>('/api/puzzles/daily')
      .then(setDaily)
      .catch(() => setDaily(null));
  }, []);
  if (daily === null) return null;
  // Until the puzzle arrives (and in the prerendered page), an empty board of the same size and a hidden task keep the
  // card's place, so the cards under it do not move.
  const task = !daily
    ? t.puzzles.taskMaterial('white')
    : daily.kind === 'mate'
      ? t.puzzles.taskMate(daily.color, daily.moves)
      : t.puzzles.taskMaterial(daily.color);
  return (
    <section class="ligungi-card ligungi-home__daily" aria-busy={!daily}>
      <div class="ligungi-home__card-head">
        <h2>{t.home.dailyPuzzle}</h2>
        <a href="/puzzles">{t.nav.puzzles}</a>
      </div>
      <a class="ligungi-home__daily-board" href="/puzzles/daily">
        {daily ? <MiniBoard fen={daily.fen} orientation={daily.color} /> : <MiniBoard position={EMPTY_BOARD} />}
        <span class="ligungi-sr-only">{daily ? `${t.home.dailyPuzzle}: ${task}` : t.home.dailyPuzzle}</span>
      </a>
      <p class={daily ? undefined : 'ligungi-home__pending'}>{task}</p>
      <a class="button ligungi-home__solve" href="/puzzles/daily">
        {t.home.solveDaily}
      </a>
      <p class="ligungi-home__daily-links">
        <a href="/streak">{t.puzzleRuns.streak}</a>
        <a href="/storm">{t.puzzleRuns.storm}</a>
      </p>
    </section>
  );
};
