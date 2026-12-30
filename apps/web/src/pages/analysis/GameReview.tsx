// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { COLORS, type Position } from '@ligungi/engine';
import { SideProgress } from '../../components/SideCard.tsx';
import { useT } from '../../i18n/index.ts';
import { icons } from '../../icons.ts';
import { MARK_SYMBOL, MARKS, nextMarked, type Mark } from '../../komugi/review.ts';
import type { Review } from './useReview.ts';

/** The chart's own units: it stretches to the width of the box. */
const WIDTH = 1000;
const HEIGHT = 100;

/**
 * White's expected score along the game, White's part from the bottom. Clicking goes to that position; the same marks
 * are in the summary and the move list, which a keyboard and a screen reader reach.
 */
const ReviewChart = ({
  scores,
  marks,
  current,
  done,
  label,
  go,
}: {
  readonly scores: readonly (number | null)[];
  readonly marks: ReadonlyMap<number, Mark>;
  readonly current: number;
  /** The review is finished. */
  readonly done: boolean;
  readonly label: string;
  readonly go: (ply: number) => void;
}) => {
  const last = Math.max(1, scores.length - 1);
  const x = (index: number) => (index / last) * WIDTH;
  const y = (score: number) => (1 - score) * HEIGHT;
  // The result is known from the start: until the review gets there, the rest stays empty, since a line to it would invent the moves in between.
  const reached = done || scores.at(-2) !== null;
  const drawn = reached ? scores : scores.slice(0, -1);
  const known = drawn.flatMap((score, index) => (score === null ? [] : [[x(index), y(score)] as const]));
  const line = known.map(([px, py], index) => `${index === 0 ? 'M' : 'L'}${px.toFixed(1)} ${py.toFixed(1)}`).join(' ');
  const area = known.length > 1 ? `${line} L${known.at(-1)![0].toFixed(1)} ${HEIGHT} L${known[0]![0].toFixed(1)} ${HEIGHT} Z` : '';
  const pick = (event: MouseEvent) => {
    const box = (event.currentTarget as SVGSVGElement).getBoundingClientRect();
    if (box.width > 0) go(Math.round(((event.clientX - box.left) / box.width) * last));
  };
  return (
    <svg class="ligungi-review__chart" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" role="img" aria-label={label} onClick={pick}>
      <rect class="ligungi-review__black" width={reached ? WIDTH : (known.at(-1)?.[0] ?? 0)} height={HEIGHT} />
      {area && <path class="ligungi-review__white" d={area} />}
      <line class="ligungi-review__middle" x1="0" x2={WIDTH} y1={HEIGHT / 2} y2={HEIGHT / 2} />
      {line && <path class="ligungi-review__line" d={line} />}
      {[...marks].map(([index, mark]) => {
        const after = scores[index + 1];
        return after === null || after === undefined ? null : (
          <line key={index} class={`ligungi-review__mark ${mark}`} x1={x(index + 1)} x2={x(index + 1)} y1={y(after) - 6} y2={y(after) + 6} />
        );
      })}
      <line class="ligungi-review__current" x1={x(current)} x2={x(current)} y1="0" y2={HEIGHT} />
    </svg>
  );
};

/**
 * Komugi's review of the whole game, under the board: the button that starts it, its progress, the chart, and how many
 * moves of each kind each side made, each count leading to the next such move.
 */
export const GameReview = ({
  review,
  positions,
  current,
  go,
}: {
  readonly review: Review;
  readonly positions: readonly Position[];
  /** The position shown, by its index in the game. */
  readonly current: number;
  readonly go: (ply: number) => void;
}) => {
  const t = useT();
  const words = t.analysis.review;
  const { scores, marks, counts, progress } = review;
  const status = review.blocked
    ? review.blocked === 'near'
      ? words.near
      : t.analysis.evaluation.unavailable.live
    : review.failure
      ? `${words.failed} ${t.computer.komugiFailedReasons[review.failure]}`
      : review.unavailable
        ? t.analysis.evaluation.unavailable[review.unavailable]
        : null;

  return (
    <section class="ligungi-review box" aria-label={words.title}>
      <h2 class="ligungi-review__title">{words.title}</h2>
      {scores && scores.some((score) => score !== null) && (
        <ReviewChart scores={scores} marks={marks} current={current} done={review.done} label={words.chart} go={go} />
      )}
      {counts && (
        <div class="ligungi-review__summary">
          {COLORS.map((side) => (
            <div key={side} class="ligungi-review__side">
              <strong>{t.colors[side]}</strong>
              {MARKS.map((mark) => {
                const count = counts[side][mark];
                const next = () => {
                  const index = nextMarked(positions, marks, side, mark, current - 1);
                  if (index !== null) go(index + 1);
                };
                return (
                  <button
                    key={mark}
                    type="button"
                    class={`ligungi-review__count ${count > 0 ? mark : 'none'}`}
                    disabled={count === 0}
                    title={count > 0 ? words.next : undefined}
                    onClick={next}
                  >
                    <span class="ligungi-review__symbol" aria-hidden="true">
                      {MARK_SYMBOL[mark]}
                    </span>
                    {words.counts[mark](count)}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
      {(review.done || counts) && <p class="ligungi-review__note">{review.done ? words.note : words.soFar}</p>}
      {status && (
        <p class="ligungi-review__status" role={review.failure ? 'alert' : undefined}>
          {status}
        </p>
      )}
      {(review.running || review.waiting) && (
        <div class="ligungi-review__progress">
          {progress ? (
            <SideProgress
              text={[words.look(progress.done, progress.total), progress.minutes !== null && words.left(progress.minutes)].filter(Boolean).join(' · ')}
              value={progress.done}
              total={progress.total}
            />
          ) : (
            <p>{words.waiting}</p>
          )}
          <button type="button" class="button button-empty" onClick={review.stop}>
            {words.stop}
          </button>
        </div>
      )}
      {!review.running && !review.waiting && !review.done && !review.blocked && (
        <>
          <p class="ligungi-review__intro">{words.intro}</p>
          <button type="button" class="button" data-icon={icons.Microscope} onClick={review.start}>
            {review.partial ? words.resume : words.start}
          </button>
        </>
      )}
    </section>
  );
};
