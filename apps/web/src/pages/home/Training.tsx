// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { dailyWeek, type DailyPuzzle, type PuzzleRatingView } from '@ligungi/protocol';
import { LESSON_STAGES } from '@ligungi/content';
import { initialPosition } from '@ligungi/engine';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../../core/api.ts';
import { MiniBoard } from '../../components/MiniBoard.tsx';
import { useT } from '../../i18n/index.ts';
import { useLessonProgress } from '../../learn/lessonProgress.ts';
import { usePuzzleRuns } from '../../puzzles/puzzleRuns.ts';
import { localDailyDays } from '../../puzzles/dailyDays.ts';
import { icons } from '../../icons.ts';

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

const MINUTE_MS = 60_000;

/** The time left until the next puzzle of the day, which comes at midnight UTC. */
const useUntilNextDay = (): number | null => {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const update = () => {
      const now = Date.now();
      setLeft(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate() + 1) - now);
    };
    update();
    const timer = setInterval(update, MINUTE_MS / 2);
    return () => clearInterval(timer);
  }, []);
  return left;
};

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/**
 * The puzzle of the day, the same for everyone: a small board, what the puzzle asks, and the player's days in a row with
 * it solved, kept by the account or, without one, by the browser. Once solved, the board says so.
 */
export const DailyPuzzleCard = () => {
  const t = useT();
  // undefined while it is on its way; null when it could not be loaded, which hides the card rather than show an empty one.
  const [daily, setDaily] = useState<DailyPuzzle | null | undefined>(undefined);
  const left = useUntilNextDay();
  useEffect(() => {
    api
      .get<DailyPuzzle>('/api/puzzles/daily')
      .then(setDaily)
      .catch(() => setDaily(null));
  }, []);
  if (daily === null) return null;
  const days = daily ? (daily.mine ?? localDailyDays(daily.day)) : null;
  const solved = !!daily && !!days?.recent.includes(daily.day);
  const week = dailyWeek(daily?.day ?? '2026-01-01');
  const weekday = new Intl.DateTimeFormat(t.locale, { weekday: 'narrow', timeZone: 'UTC' });
  const recent = new Set(days?.recent ?? []);
  const color = daily?.color ?? 'white';
  const kind = !daily || daily.kind === 'mate' ? t.home.dailyMate(daily?.moves ?? 1) : t.puzzles.themes.material;
  const task = !daily
    ? t.puzzles.taskMaterial('white')
    : daily.kind === 'mate'
      ? t.puzzles.taskMate(daily.color, daily.moves)
      : t.puzzles.taskMaterial(daily.color);
  const minutes = left === null ? 0 : Math.ceil(left / MINUTE_MS);
  const until = minutes >= 60 ? t.home.dailyHours(Math.floor(minutes / 60), minutes % 60) : t.home.dailyMinutes(minutes);
  // Until the puzzle arrives (and in the prerendered page), an empty board and hidden lines keep the card's place, so
  // the cards under it do not move.
  const pending = daily ? undefined : 'ligungi-home__pending';
  return (
    <section class="ligungi-card ligungi-home__daily" aria-busy={!daily}>
      <div class="ligungi-home__card-head">
        <h2>{t.home.dailyPuzzle}</h2>
        <a href="/puzzles">{t.nav.puzzles}</a>
      </div>
      <a class={`ligungi-home__daily-board${solved ? ' is-solved' : ''}`} href="/puzzles/daily">
        {daily ? <MiniBoard fen={daily.fen} orientation={daily.color} /> : <MiniBoard position={EMPTY_BOARD} />}
        {solved && (
          <span class="ligungi-home__daily-done" data-icon={icons.Checkmark} aria-hidden="true">
            {t.home.dailySolved}
          </span>
        )}
        <span class="ligungi-sr-only">{daily ? `${t.home.dailyPuzzle}: ${task}${solved ? ` · ${t.home.dailySolved}` : ''}` : t.home.dailyPuzzle}</span>
      </a>
      {solved && days?.attempt ? (
        <p class="ligungi-home__daily-row">
          <span>
            {t.home.dailyYourRating} <strong>{days.attempt.rating}</strong>{' '}
            <span class={days.attempt.change >= 0 ? 'ligungi-home__daily-up' : 'ligungi-home__daily-down'}>{signed(days.attempt.change)}</span>
          </span>
        </p>
      ) : (
        <p class={`ligungi-home__daily-row${pending ? ` ${pending}` : ''}`}>
          <span class="ligungi-home__daily-turn">
            <span class={`ligungi-home__daily-disc is-${color}`} aria-hidden="true" />
            {t.home.dailyToPlay(color)}
          </span>
          <span class="ligungi-home__daily-chip">{kind}</span>
        </p>
      )}
      {!solved && (
        <p class={`ligungi-home__daily-chips${pending ? ` ${pending}` : ''}`}>
          <span class="ligungi-home__daily-chip">
            {t.home.dailyRating} <strong>{daily?.rating ?? 1500}</strong>
          </span>
          <span class="ligungi-home__daily-chip">{t.home.dailyTries(daily?.plays ?? 0)}</span>
        </p>
      )}
      <a class={`button${solved ? ' button-empty' : ''} ligungi-home__solve`} href="/puzzles/daily">
        {solved ? t.home.dailyAgain : t.home.solveDaily}
      </a>
      <div class={`ligungi-home__daily-streak${pending ? ` ${pending}` : ''}`}>
        <p class="ligungi-home__daily-row">
          <strong class="ligungi-home__daily-days" data-icon={icons.Fire}>
            {t.home.dailyStreak(days?.streak ?? 0)}
          </strong>
          {(days?.best ?? 0) > 0 && <span class="ligungi-home__daily-dim">{t.home.dailyBest(days!.best)}</span>}
        </p>
        <ol class="ligungi-home__daily-week" aria-hidden="true">
          {week.map((day) => (
            <li key={day} class={`${recent.has(day) ? 'is-on' : ''}${day === daily?.day ? ' is-today' : ''}`}>
              {weekday.format(new Date(`${day}T12:00:00Z`))}
              <i />
            </li>
          ))}
        </ol>
        <span class="ligungi-sr-only">{t.home.dailyWeek(recent.size)}</span>
      </div>
      <p class={`ligungi-home__daily-next${pending || left === null ? ' ligungi-home__pending' : ''}`} data-icon={icons.Clock}>
        {' '}
        {t.home.dailyNext(until)}
      </p>
      <p class="ligungi-home__daily-links">
        <a href="/streak" data-icon={icons.Fire} title={t.nav.streak}>
          {' '}
          {t.home.dailyStreakLink}
        </a>
        <a href="/storm" data-icon={icons.Tornado} title={t.nav.storm}>
          {' '}
          {t.home.dailyStormLink}
        </a>
        <a href="/racer" data-icon={icons.CheckeredFlag} title={t.nav.racer}>
          {' '}
          {t.home.dailyRacerLink}
        </a>
      </p>
    </section>
  );
};
