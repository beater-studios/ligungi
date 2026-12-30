// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { initialPosition, legalMoves, moveToString, parseMove, toFen, type Move, type Position } from '@ligungi/engine';
import { EXPLORER_BANDS, EXPLORER_MODES, type ExplorerBand, type ExplorerMode, type ExplorerView } from '@ligungi/protocol';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { useLoad } from '../core/load.ts';
import { BlindPanel } from '../blind/BlindPanel.tsx';
import { BoardView } from '../components/BoardView.tsx';
import { LoadError } from '../components/LoadError.tsx';
import { Checkbox, Field, OptionCards, Select } from '../components/ui.tsx';
import { formatDate, useT } from '../i18n/index.ts';
import { icons } from '../icons.ts';
import { useMoveText } from '../game/notation.ts';
import { prefs } from '../prefs/prefs.ts';
import { replayFrom } from '../game/replay.ts';
import { useStore } from '../core/store.ts';
import { ResultBar } from '../components/ResultBar.tsx';

const percent = (part: number, whole: number) => (whole === 0 ? 0 : Math.round((part / whole) * 100));

/**
 * Draft explorer: from a draft position, what players placed next in finished games, how often and with what results,
 * stage by stage. Pick a row or place a piece on the board to go on; the path above the board steps back.
 */
export const ExplorerPage = () => {
  const t = useT();
  const moveText = useMoveText();
  const [mode, setMode] = useState<ExplorerMode>('advanced');
  const [band, setBand] = useState<ExplorerBand>('all');
  const [rated, setRated] = useState(false);
  const [asked, setPath] = useState<readonly Move[]>([]);
  const [hands, setHands] = useState<{ top: HTMLElement; bottom: HTMLElement } | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (top.current && bottom.current) setHands({ top: top.current, bottom: bottom.current });
  }, []);

  const replay = useMemo(() => replayFrom(initialPosition(mode), asked), [mode, asked]);
  const path = replay.moves;
  const position: Position = replay.game.position;
  const inDraft = position.phase === 'draft';
  const fen = toFen(position);

  const query = new URLSearchParams({ mode, band, fen, ...(rated ? { rated: '1' } : {}) }).toString();
  const { data, error, reload } = useLoad(inDraft ? query : null, () => api.get<ExplorerView>(`/api/explorer?${query}`));
  // The last answer stays on the screen, out of reach, while the next one comes: its rows are moves of its own position.
  const last = useRef<{ readonly view: ExplorerView; readonly position: Position } | null>(null);
  if (data) last.current = { view: data, position };
  const shown = last.current;
  const waiting = data === null;

  const { screenReader } = useStore(prefs);
  const hidden = screenReader ? 'true' : undefined;
  const boardMoves = useMemo(() => (inDraft ? legalMoves(position) : []), [position]);
  const go = (move: Move) => {
    if (boardMoves.some((legal) => moveToString(legal) === moveToString(move))) setPath([...path, move]);
  };
  const changeMode = (next: ExplorerMode) => {
    setMode(next);
    setPath([]);
  };

  return (
    <main class="ligungi-page ligungi-explorer">
      <header class="ligungi-lessons__head">
        <h1>{t.explorer.title}</h1>
        <p>{t.explorer.intro}</p>
      </header>
      <div class="ligungi-explorer__layout">
        <div class="ligungi-explorer__board">
          <nav class="ligungi-explorer__path" aria-label={t.explorer.path}>
            <button type="button" class="button button-empty" disabled={path.length === 0} onClick={() => setPath([])}>
              {t.explorer.start}
            </button>
            <button
              type="button"
              class="button button-empty"
              data-icon={icons.JumpPrev}
              aria-label={t.explorer.back}
              disabled={path.length === 0}
              onClick={() => setPath(path.slice(0, -1))}
            />
            {path.map((move, i) => (
              <button
                key={i}
                type="button"
                class={`ligungi-explorer__step${i === path.length - 1 ? ' is-current' : ''}`}
                onClick={() => setPath(path.slice(0, i + 1))}
              >
                {moveText(replay.positions[i]!, move).text}
              </button>
            ))}
          </nav>
          <div class="ligungi-lesson__hand" ref={top} aria-hidden={hidden} />
          {hands && (
            <div aria-hidden={hidden}>
              <BoardView
                position={position}
                orientation="white"
                movableColor={inDraft ? position.turn : null}
                moves={boardMoves}
                lastMove={path[path.length - 1] ?? null}
                handElements={hands}
                onMove={go}
              />
            </div>
          )}
          <div class="ligungi-lesson__hand" ref={bottom} aria-hidden={hidden} />
        </div>
        <section class="ligungi-card ligungi-explorer__panel">
          <div class="form3 ligungi-explorer__filters">
            <OptionCards
              name="explorer-mode"
              legend={t.common.mode}
              layout="segmented"
              value={mode}
              options={EXPLORER_MODES.map((value) => ({ value, label: t.modes[value] }))}
              onChange={changeMode}
            />
            <Field label={t.explorer.band} htmlFor="explorer-band">
              <Select id="explorer-band" value={band} options={EXPLORER_BANDS.map((value) => ({ value, label: t.explorer.bands[value] }))} onChange={setBand} />
            </Field>
            <Checkbox id="explorer-rated" checked={rated} onChange={setRated} label={t.explorer.ratedOnly} />
          </div>
          {!inDraft ? (
            <p class="ligungi-notice">
              {t.explorer.draftOver} <a href={`/analysis?fen=${encodeURIComponent(fen)}`}>{t.explorer.analyse}</a>
            </p>
          ) : error ? (
            <LoadError error={error} onRetry={reload} />
          ) : !shown ? (
            <p class="ligungi-notice">{t.common.loading}</p>
          ) : (
            <div class={waiting ? 'ligungi-explorer__waiting' : undefined} aria-busy={waiting}>
              <p class="ligungi-explorer__total">
                {t.explorer.games(shown.view.total.games)}
                {shown.view.total.games > 0 && <ResultBar stats={shown.view.total} />}
              </p>
              {shown.view.moves.length === 0 ? (
                <p class="ligungi-notice">{t.explorer.noGames}</p>
              ) : (
                <table class="slist ligungi-explorer__table">
                  <thead>
                    <tr>
                      <th>{t.explorer.move}</th>
                      <th>{t.explorer.gamesHeader}</th>
                      <th>{t.explorer.results}</th>
                      <th>{t.explorer.rating}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.view.moves.map((row) => {
                      const move = parseMove(row.move);
                      const pick = () => {
                        if (move && !waiting) go(move);
                      };
                      return (
                        <tr key={row.move} tabIndex={waiting ? -1 : 0} onClick={pick} onKeyDown={(event) => event.key === 'Enter' && pick()}>
                          <td>{move ? moveText(shown.position, move).text : row.move}</td>
                          <td>
                            {row.games} <small>({percent(row.games, shown.view.total.games)}%)</small>
                          </td>
                          <td>
                            <ResultBar stats={row} />
                          </td>
                          <td>{row.rating ?? '-'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
              <p class="ligungi-explorer__updated">{t.explorer.updated(formatDate(t, shown.view.updatedAt))}</p>
            </div>
          )}
        </section>
      </div>
      {screenReader && (
        <BlindPanel
          key={mode}
          title={t.blind.boardTitle}
          position={position}
          legal={boardMoves}
          onMove={go}
          positions={replay.positions}
          moves={path}
          navigation={{ prev: () => setPath(path.slice(0, -1)), first: () => setPath([]) }}
          notice={inDraft ? null : t.explorer.draftOver}
        />
      )}
    </main>
  );
};
