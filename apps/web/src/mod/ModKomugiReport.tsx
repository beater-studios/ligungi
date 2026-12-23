// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { opposite } from '@ligungi/engine';
import type { ModGameSignals } from '@ligungi/protocol';
import { SideProgress } from '../components/SideCard.tsx';
import { Field, Select } from '../components/ui.tsx';
import { formatDate, useT, type Messages } from '../i18n/index.ts';
import { icons } from '../icons.ts';
import { CLOSE_LOSS, COMPARE_PLAYOUTS, compareRates, TOP_MOVES, UNUSUAL, unusualOf, type CompareSummary, type Unusual } from '../komugi/compare.ts';
import { REPORT_GAMES, useKomugiReport, type ReportProblem, type ReportRow } from './useKomugiReport.ts';

type Words = Messages['mod']['fairPlay']['komugi'];

const percent = (t: Messages, value: number): string => new Intl.NumberFormat(t.locale, { style: 'percent' }).format(value);
/** Expected score in points out of 100. */
const points = (t: Messages, value: number): string => new Intl.NumberFormat(t.locale, { maximumFractionDigits: 1 }).format(value * 100);

const problemText = (t: Messages, problem: ReportProblem): string => {
  const words = t.mod.fairPlay.komugi;
  switch (problem) {
    case 'model':
    case 'time':
    case 'engine':
      return `${words.failed} ${t.computer.komugiFailedReasons[problem]}`;
    case 'blocked':
      return words.blocked;
    case 'load':
      return words.load;
    default:
      return t.analysis.evaluation.unavailable[problem];
  }
};

/** One side's numbers in a row of the table; what stands out is said in words, not by its color only. */
const Numbers = ({ summary, unusual, t, w }: { summary: CompareSummary; unusual: readonly Unusual[]; t: Messages; w: Words }) => {
  const rates = compareRates(summary);
  const mark = (text: string, kind: Unusual) =>
    unusual.includes(kind) ? <strong class="ligungi-mod-fairplay__mark">{t.mod.fairPlay.unusual(text)}</strong> : text;
  const unknown = summary.measured - summary.valued;
  return (
    <>
      <td>{rates.first === null ? w.none : mark(w.rate(percent(t, rates.first), summary.first, summary.measured), 'first')}</td>
      <td>{rates.top === null ? w.none : w.rate(percent(t, rates.top), summary.top, summary.measured)}</td>
      <td>{rates.loss === null ? w.none : points(t, rates.loss)}</td>
      <td>{rates.close === null ? w.none : percent(t, rates.close)}</td>
      <td>{[w.measured(summary.measured), w.skipped(summary.skipped), ...(unknown > 0 ? [w.unknown(unknown)] : [])].join(' · ')}</td>
    </>
  );
};

const rating = (w: Words, value: number | null): string => (value === null ? w.unrated : String(value));

const GameRows = ({ row, name, t, w }: { row: ReportRow; name: string; t: Messages; w: Words }) => {
  const { game, report, player, opponent } = row;
  const link = (
    <>
      <a href={`/${game.id}`}>{formatDate(t, game.endedAt)}</a>
      <small>{t.mod.fairPlay.against(game.opponent)}</small>
    </>
  );
  if (!report || report.kind === 'unsupported' || !player || !opponent) {
    return (
      <tbody>
        <tr>
          <th scope="row">{link}</th>
          <td colSpan={7}>{report?.kind === 'unsupported' ? w.unsupported : report?.done ? w.nothing : w.notYet}</td>
        </tr>
      </tbody>
    );
  }
  return (
    <tbody>
      <tr>
        <th scope="rowgroup" rowSpan={2}>
          {link}
          {!report.done && <small>{w.partial(report.checks.length, report.total)}</small>}
        </th>
        <td>{name}</td>
        <td>{rating(w, report.ratings[game.color])}</td>
        <Numbers summary={player} unusual={unusualOf(player, opponent)} t={t} w={w} />
      </tr>
      <tr>
        <td>{game.opponent}</td>
        <td>{rating(w, report.ratings[opposite(game.color)])}</td>
        <Numbers summary={opponent} unusual={[]} t={t} w={w} />
      </tr>
    </tbody>
  );
};

/**
 * The comparison of the player's moves with Komugi's choices, beside their opponents' in the same games, for the
 * moderators: computed in the moderator's browser and kept there only. Signals, never proof.
 */
export const ModKomugiReport = ({ name, games }: { name: string; games: readonly ModGameSignals[] }) => {
  const t = useT();
  const w = t.mod.fairPlay.komugi;
  const report = useKomugiReport(games);
  const { progress, totals, rows } = report;
  const comparedRatings = rows.flatMap((row) => (row.report?.kind === 'checked' && row.player ? [row] : []));
  const playerRating =
    comparedRatings.map((row) => (row.report?.kind === 'checked' ? row.report.ratings[row.game.color] : null)).find((value) => value !== null) ?? null;
  const opponentRatings = comparedRatings.flatMap((row) => {
    const value = row.report?.kind === 'checked' ? row.report.ratings[opposite(row.game.color)] : null;
    return value === null ? [] : [value];
  });
  const opponentRating = opponentRatings.length ? Math.round(opponentRatings.reduce((a, b) => a + b, 0) / opponentRatings.length) : null;
  const unusual = totals ? unusualOf(totals.player, totals.opponent) : [];
  const mine = totals && compareRates(totals.player);
  const theirs = totals && compareRates(totals.opponent);

  return (
    <div class="ligungi-mod-komugi">
      <p class="ligungi-mod-fairplay__help">{w.intro(COMPARE_PLAYOUTS)}</p>
      <p class="ligungi-notice">{w.caution}</p>
      {games.length === 0 ? (
        <p>{w.noGames}</p>
      ) : (
        <>
          {report.resting ? (
            <p class="ligungi-mod-komugi__status">{w.rest}</p>
          ) : report.running ? (
            <div class="ligungi-mod-komugi__progress">
              {progress && progress.total > 0 ? (
                <SideProgress text={w.progress(progress.game, progress.games, progress.done, progress.total)} value={progress.done} total={progress.total} />
              ) : (
                <p>{progress ? w.loading(progress.game, progress.games) : w.preparing}</p>
              )}
              <button type="button" class="button button-empty" onClick={report.stop}>
                {w.stop}
              </button>
            </div>
          ) : (
            <div class="ligungi-mod-komugi__start">
              <Field label={w.games} htmlFor="mod-komugi-games">
                <Select
                  id="mod-komugi-games"
                  value={report.count}
                  options={[...REPORT_GAMES.filter((n) => n < games.length), games.length].map((n) => ({ value: n, label: w.gamesOption(n) }))}
                  onChange={report.setCount}
                />
              </Field>
              {report.complete ? (
                <p class="ligungi-mod-komugi__status">{w.complete}</p>
              ) : (
                <button type="button" class="button" data-icon={icons.Microscope} onClick={report.start}>
                  {report.started ? w.resume : w.start}
                </button>
              )}
            </div>
          )}
          {report.problem && (
            <p class="ligungi-mod-komugi__status" role="alert">
              {problemText(t, report.problem)}
            </p>
          )}
          {report.started && (
            <div class="ligungi-mod-fairplay__scroll">
              <table class="slist ligungi-mod-fairplay__games ligungi-mod-komugi__table">
                <caption class="ligungi-sr-only">{w.caption}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t.mod.fairPlay.game}</th>
                    <th scope="col">{w.player}</th>
                    <th scope="col">{w.rating}</th>
                    <th scope="col">{w.first}</th>
                    <th scope="col">{w.top(TOP_MOVES)}</th>
                    <th scope="col">{w.lossTitle}</th>
                    <th scope="col">{w.close(points(t, CLOSE_LOSS))}</th>
                    <th scope="col">{w.moves}</th>
                  </tr>
                </thead>
                {rows.map((row) => (
                  <GameRows key={row.game.id} row={row} name={name} t={t} w={w} />
                ))}
                {totals && (
                  <tbody class="ligungi-mod-komugi__totals">
                    <tr>
                      <th scope="rowgroup" rowSpan={2}>
                        {w.totals(totals.games)}
                      </th>
                      <td>{name}</td>
                      <td>{rating(w, playerRating)}</td>
                      <Numbers summary={totals.player} unusual={unusual} t={t} w={w} />
                    </tr>
                    <tr>
                      <td>{w.opponents}</td>
                      <td>{opponentRating === null ? w.unrated : w.average(opponentRating)}</td>
                      <Numbers summary={totals.opponent} unusual={[]} t={t} w={w} />
                    </tr>
                  </tbody>
                )}
              </table>
            </div>
          )}
          {totals && mine && theirs && (
            <ul class="ligungi-mod-fairplay__page ligungi-mod-komugi__verdict">
              {unusual.includes('first') && (
                <li>
                  <strong class="ligungi-mod-fairplay__mark">{w.unusualFirst(percent(t, mine.first!), percent(t, theirs.first!))}</strong>
                </li>
              )}
              {unusual.length === 0 && (
                <li>
                  {totals.player.measured >= UNUSUAL.minMoves && totals.opponent.measured >= UNUSUAL.minMoves ? w.nothingUnusual : w.fewMoves(UNUSUAL.minMoves)}
                </li>
              )}
            </ul>
          )}
          <h5 class="ligungi-mod-komugi__how">{w.howTitle}</h5>
          <dl class="ligungi-mod-komugi__terms">
            <dt>{w.first}</dt>
            <dd>{w.firstHelp}</dd>
            <dt>{w.top(TOP_MOVES)}</dt>
            <dd>{w.topHelp(TOP_MOVES)}</dd>
            <dt>{w.lossTitle}</dt>
            <dd>{w.lossHelp}</dd>
            <dt>{w.close(points(t, CLOSE_LOSS))}</dt>
            <dd>{w.closeHelp(points(t, CLOSE_LOSS))}</dd>
            <dt>{w.moves}</dt>
            <dd>{w.movesHelp}</dd>
            <dt>{w.unusualTitle}</dt>
            <dd>{w.unusualHelp(UNUSUAL.minMoves, points(t, UNUSUAL.firstAbove))}</dd>
          </dl>
        </>
      )}
    </div>
  );
};
