// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Shape } from '@ligungi/board';
import { applyMove, moveToString, type Color, type Move, type Outcome, type Position } from '@ligungi/engine';
import { SideProgress } from '../../components/SideCard.tsx';
import { Toggle } from '../../components/ui.tsx';
import { useMoveText } from '../../game/notation.ts';
import { useStore } from '../../core/store.ts';
import { useT } from '../../i18n/index.ts';
import { engineRest, restLink, restPath, restTime } from '../../game/engineRest.ts';
import { icons } from '../../icons.ts';
import { BEST_MOVES, whiteScore, type Chances, type JudgedMove } from '../../komugi/analyst.ts';
import type { Evaluation } from './useEvaluation.ts';

const percent = (value: number): number => Math.round(value * 100);

/** Whole percentages that add up to 100: the draw takes what rounding the other two leaves. */
const shares = ({ white, black }: Chances) => {
  const [w, b] = [percent(white), percent(black)];
  return { white: w, draw: Math.max(0, 100 - w - b), black: b };
};

/** White's expected score from 0 to 1 as the gauge shows it: a game that is over and a proven mate fill it. */
const gaugeScore = ({ evaluation, mate }: Evaluation, turn: Color, outcome: Outcome | null): number | null => {
  if (outcome) return outcome.winner === null ? 0.5 : outcome.winner === 'white' ? 1 : 0;
  if (mate) return turn === 'white' ? 1 : 0;
  return evaluation ? whiteScore(evaluation.chances) : null;
};

/** The bar beside the board, White's part at White's end. The panel says the same in text, so it is hidden from screen readers. */
export const EvaluationGauge = ({
  evaluation,
  turn,
  outcome,
  orientation,
}: {
  readonly evaluation: Evaluation;
  readonly turn: Color;
  readonly outcome: Outcome | null;
  readonly orientation: Color;
}) => {
  const score = gaugeScore(evaluation, turn, outcome);
  return (
    <div
      class={`eval-gauge${score === null ? ' empty' : ''}${orientation === 'black' ? ' reverse' : ''}`}
      style={`--eval-percent: ${percent(1 - (score ?? 0.5))}%`}
      aria-hidden="true"
    />
  );
};

/** Komugi's best move drawn on the board: an arrow, or the square a piece from the hand goes to. */
export const bestMoveShapes = ({ evaluation, mate }: Evaluation): readonly Shape[] => {
  const move = mate ? mate.line[0] : evaluation?.line[0];
  if (!move || move.kind === 'done') return [];
  return move.kind === 'drop' ? [{ kind: 'square', square: move.to, color: 'blue' }] : [{ kind: 'arrow', from: move.from, to: move.to, color: 'blue' }];
};

const Line = ({
  position,
  moves,
  onPlay,
}: {
  readonly position: Position;
  readonly moves: readonly Move[];
  readonly onPlay: (line: readonly Move[]) => void;
}) => {
  const text = useMoveText();
  const t = useT();
  const before: Position[] = [];
  moves.reduce((at, move) => (before.push(at), applyMove(at, move)), position);
  return (
    <>
      {moves.map((move, index) => {
        const shown = text(before[index]!, move);
        const full = shown.full ?? shown.text;
        return (
          <button
            key={index}
            type="button"
            class="ligungi-eval__move"
            title={t.analysis.evaluation.play(full)}
            onClick={() => onPlay(moves.slice(0, index + 1))}
          >
            {shown.text}
          </button>
        );
      })}
    </>
  );
};

/**
 * Komugi's opinion of the position, above the move list: its switch, White's expected score, the line it expects and
 * its best moves. Nothing here is announced as it changes, since it changes twice a second: it is read on request.
 */
export const EvaluationPanel = ({
  evaluation: state,
  position,
  onPlay,
}: {
  readonly evaluation: Evaluation;
  readonly position: Position;
  /** Plays a line from the position shown. */
  readonly onPlay: (line: readonly Move[]) => void;
}) => {
  const t = useT();
  const words = t.analysis.evaluation;
  const { on, unavailable, restsSoon, loading, evaluation, mate, progress, computing, deeper, failure } = state;
  const rest = useStore(engineRest);
  const format = unavailable === 'format';
  const share = evaluation && shares(evaluation.chances);
  const score = evaluation ? percent(whiteScore(evaluation.chances)) : null;
  const note = failure
    ? `${words.failed} ${t.computer.komugiFailedReasons[failure]}`
    : unavailable
      ? words.unavailable[unavailable]
      : loading
        ? loading.stage === 'engine'
          ? t.computer.komugiStarting
          : loading.stage === 'model' && loading.total
            ? // In steps of 10%, so the live region is not flooded.
              t.computer.komugiDownloadingPercent(Math.min(100, Math.floor((loading.loaded / loading.total) * 10) * 10))
            : t.computer.komugiDownloading
        : state.paused
          ? words.paused
          : on
            ? restsSoon && words.restsSoon(restsSoon.kind, restTime(t, restsSoon))
            : words.intro;
  const download = !failure && !unavailable && loading?.stage === 'model' && loading.total ? { loaded: loading.loaded, total: loading.total } : null;
  // The best line starts with one of the best moves: it is shown once, whole, in that move's place.
  const line = evaluation?.line ?? [];
  const startsLine = ({ moves: [move] }: JudgedMove) => Boolean(move && line[0] && moveToString(move) === moveToString(line[0]));
  const others = (evaluation?.best ?? []).filter((judged) => !startsLine(judged));
  const first = evaluation?.best.find(startsLine);
  const scoreOf = (chances: Chances | null | undefined) => (chances ? `${percent(whiteScore(chances))}%` : '');

  return (
    <section class="ligungi-eval" aria-label={words.title}>
      <div class={`ceval${on ? ' enabled' : ''}${computing ? ' computing' : ''}`}>
        <div class="bar" aria-hidden="true">
          {on && !unavailable && <span style={`width: ${percent(progress)}%`} />}
        </div>
        <Toggle id="analysis-evaluation" checked={on && !format} disabled={format} label={words.toggle} onChange={state.setOn} />
        <div class="ligungi-eval__head">
          {mate ? (
            <strong class="ligungi-eval__score">{words.mate(position.turn, mate.moves)}</strong>
          ) : score !== null ? (
            <strong class="ligungi-eval__score" title={words.scoreHelp}>
              {words.score(score)}
            </strong>
          ) : (
            <strong class="ligungi-eval__score ligungi-eval__score--name">Komugi</strong>
          )}
          <span class="ligungi-eval__info">{mate ? null : share ? words.chances(share.white, share.draw, share.black) : t.computer.komugiBy}</span>
        </div>
        {deeper && (
          <button
            type="button"
            class="button button-empty ligungi-eval__deeper"
            data-icon={icons.PlusButton}
            title={words.deeper}
            aria-label={words.deeper}
            onClick={deeper}
          />
        )}
      </div>
      {note && (
        <div class="ligungi-eval__note" role={failure ? 'alert' : 'status'}>
          {download ? <SideProgress text={note} value={download.loaded} total={download.total} /> : note}{' '}
          {unavailable === 'rest' && <a href={restPath(rest)}>{restLink(t, rest)}</a>}
          {failure && (
            <button type="button" class="ligungi-link-button" onClick={state.retry}>
              {t.computer.retry}
            </button>
          )}
          {!failure && unavailable === 'unreachable' && (
            <button type="button" class="ligungi-link-button" onClick={state.lookAgain}>
              {t.computer.komugiCheckAgain}
            </button>
          )}
        </div>
      )}
      {mate && (
        <div class="pv_box">
          <div class="pv">
            <Line position={position} moves={mate.line} onPlay={onPlay} />
          </div>
        </div>
      )}
      {!mate && evaluation && (
        <div class="pv_box">
          {line.length > 0 && (
            <div class="pv ligungi-eval__line">
              <strong>{scoreOf(first?.chances ?? evaluation.chances)}</strong>
              <Line position={position} moves={line} onPlay={onPlay} />
            </div>
          )}
          {others.slice(0, line.length > 0 ? BEST_MOVES - 1 : BEST_MOVES).map((judged, index) => (
            <div class="pv" key={index}>
              <strong>{scoreOf(judged.chances)}</strong>
              <Line position={position} moves={judged.moves} onPlay={onPlay} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
