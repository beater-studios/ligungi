// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  COLORS,
  AFTER_DRAFT,
  MODES,
  positionOptionsOf,
  optionTags,
  formatGameRecord,
  initialPosition,
  legalMoves,
  opposite,
  parseFen,
  parseMove,
  positionProblems,
  recordResult,
  toFen,
  type Color,
  type Mode,
  type Move,
} from '@ligungi/engine';
import type { GameView } from '@ligungi/protocol';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { sayMove } from '../blind/speech.ts';
import { BlindPanel } from '../blind/BlindPanel.tsx';
import { BoardView } from '../components/BoardView.tsx';
import { ImportGame } from '../game/ImportGame.tsx';
import { ExportGame } from '../game/ExportGame.tsx';
import { SITE_URL } from '../source.ts';
import { DraftPanel, TowerPanel, TowerStrip } from '../components/Panels.tsx';
import { Select } from '../components/ui.tsx';
import { SideBlock, SideCard, SideHead, SideTask } from '../components/SideCard.tsx';
import { outcomeText, useT } from '../i18n/index.ts';
import { useMoveText } from '../game/notation.ts';
import { canDeclareWithPlacement, placementsFor } from '../game/doneNext.ts';
import { icons } from '../icons.ts';
import { useLocalGame } from '../game/localGame.ts';
import { useWordedCheck } from '../prefs/pieceVisibility.ts';
import { prefs } from '../prefs/prefs.ts';
import { navigate, useLocation } from '../core/router.ts';
import { isTaken } from '../core/shortcuts.ts';
import { moveButton, useMoveFocus } from '../components/moveButton.ts';
import { useStore } from '../core/store.ts';
import { useTowerTap } from '../prefs/towerTap.ts';
import { useDrawing } from '../game/drawing.ts';
import { EvaluationGauge, EvaluationPanel, bestMoveShapes } from './analysis/EvaluationPanel.tsx';
import { GameReview } from './analysis/GameReview.tsx';
import { useEvaluation } from './analysis/useEvaluation.ts';
import { useReview } from './analysis/useReview.ts';
import { MARK_SYMBOL } from '../komugi/review.ts';

/** As the server names its games: anything else in the address is not one. */
const GAME_ID = /^[A-Za-z0-9]{8}$/;

export const AnalysisPage = () => {
  const t = useT();
  const { search } = useLocation();
  const local = useLocalGame(initialPosition('advanced'));
  const [orientation, setOrientation] = useState<Color>('white');
  const [fenInput, setFenInput] = useState('');
  const [mode, setMode] = useState<Mode>('advanced');
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [hands, setHands] = useState<{ top: HTMLElement; bottom: HTMLElement } | null>(null);
  const topHand = useRef<HTMLDivElement>(null);
  const bottomHand = useRef<HTMLDivElement>(null);
  const tree = useRef<HTMLDivElement>(null);
  const [inspected, setInspected] = useState<number | null>(null);
  const [importing, setImporting] = useState(false);
  const { screenReader } = useStore(prefs);
  const hidden = screenReader ? 'true' : undefined;
  const tap = useTowerTap(true);

  useEffect(() => {
    if (topHand.current && bottomHand.current) setHands({ top: topHand.current, bottom: bottomHand.current });
  }, []);

  /** Counts the positions put on the board, so a game that comes late does not take the place of what came after it. */
  const boards = useRef(0);
  const putOn = (...board: Parameters<typeof local.reset>) => {
    boards.current++;
    setError(null);
    local.reset(...board);
  };
  useEffect(() => () => void boards.current++, []);

  useEffect(() => {
    const params = new URLSearchParams(search);
    const gameId = params.get('game');
    const fen = params.get('fen');
    const queryMode = params.get('mode') as Mode | null;
    // The side shown on the board that led here, which may not be the player's own (they had turned it).
    const side = COLORS.find((color) => color === params.get('color'));
    if (side) setOrientation(side);
    // The Tools menu opens the import dialog through ?import.
    if (params.has('import')) setImporting(true);
    const asked = ++boards.current;
    setError(null);
    if (gameId !== null && !GAME_ID.test(gameId)) setError(t.errors.gameNotFound);
    else if (gameId) {
      api
        .get<GameView>(`/api/games/${gameId}`)
        .then((game) => {
          if (asked !== boards.current) return;
          const moves = game.moves.map(parseMove).filter((m): m is Move => Boolean(m));
          putOn(initialPosition(game.mode, game.firstPlayer, positionOptionsOf(game)), moves);
          setMode(game.mode);
          setSource(gameId);
          if (!side && game.you) setOrientation(game.you);
        })
        .catch((err: Error) => asked === boards.current && setError(err.message));
    } else if (fen) {
      // A set-up position, with the moves played from it when they came along (an imported game, a game against the computer).
      const moves = (params.get('moves') ?? '')
        .split(',')
        .map(parseMove)
        .filter((m): m is Move => Boolean(m));
      try {
        putOn(parseFen(fen), moves);
      } catch {
        setError(t.analysis.invalidFen);
      }
    } else if (queryMode && (MODES as readonly string[]).includes(queryMode)) {
      const first = params.get('first') === 'black' ? 'black' : 'white';
      const moves = (params.get('moves') ?? '')
        .split(',')
        .map(parseMove)
        .filter((m): m is Move => Boolean(m));
      putOn(
        initialPosition(queryMode, first, {
          freeDraft: params.get('free') === '1',
          doneWithLast: params.get('last') === '1',
          fullDraft: params.get('full') === '1',
          afterDraft: AFTER_DRAFT.find((after) => after === params.get('after')) ?? 'first',
          partialBetrayal: params.get('betrayal') === 'partial',
        }),
        moves,
      );
      setMode(queryMode);
    }
  }, [search]);

  const position = local.position;
  const allLegal = useMemo(() => legalMoves(position), [position]);
  // A draft where done comes with the last placement: "Done with the next piece" picks which placements are offered.
  const [doneNext, setDoneNext] = useState(false);
  useEffect(() => setDoneNext(false), [position]);
  const armable = canDeclareWithPlacement(position, allLegal);
  const legal = useMemo(() => placementsFor(position, allLegal, doneNext && armable), [position, allLegal, doneNext, armable]);
  const outcome = local.ply === null ? (local.replay.game.outcome ?? null) : null;
  const doneAvailable = position.phase === 'draft' && legal.some((m) => m.kind === 'done');
  const { replay } = local;
  const current = local.ply ?? replay.moves.length;
  const before = useMemo(() => replay.moves.slice(0, current), [replay, current]);
  const through = useMemo(() => replay.positions.slice(0, current + 1), [replay, current]);
  // From a puzzle or a practice position, the evaluation waits to be asked for even when the player keeps it on: it would
  // give the answer away.
  const quiet = new URLSearchParams(search).get('evaluation') === 'off' ? search : null;
  const [reviewing, setReviewing] = useState(false);
  const evaluation = useEvaluation({ position, start: local.start, moves: before, positions: through, over: outcome !== null, quiet, paused: reviewing });
  const review = useReview({
    evaluation,
    start: local.start,
    moves: replay.moves,
    positions: replay.positions,
    outcome: replay.game.outcome ?? null,
    running: reviewing,
    setRunning: setReviewing,
  });
  // From the end of a game: the review starts once the game is loaded, and once only.
  const reviewAsked = useRef(false);
  useEffect(() => {
    if (!source || reviewAsked.current || !new URLSearchParams(search).has('review')) return;
    reviewAsked.current = true;
    if (review.available) review.start();
  }, [source]);
  const gauge = evaluation.on && evaluation.unavailable === null;
  const best = useMemo(() => bestMoveShapes(evaluation), [evaluation.evaluation, evaluation.mate]);
  const drawing = useDrawing(position, best);
  // Spoken moves: the move that leads to the position shown, each time it changes (a new position says nothing).
  const shownMove = current > 0 ? replay.moves[current - 1] : undefined;
  const firstShown = useRef(true);
  useEffect(() => {
    if (firstShown.current) {
      firstShown.current = false;
      return;
    }
    const before = replay.positions[current - 1];
    if (shownMove && before) sayMove('review', before, shownMove, 'other');
  }, [current, shownMove]);
  const go = (next: number) => {
    const clamped = Math.max(0, Math.min(replay.moves.length, next));
    local.setPly(clamped === replay.moves.length ? null : clamped);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTaken(event)) return;
      const keys: Record<string, number> = {
        ArrowLeft: current - 1,
        ArrowRight: current + 1,
        ArrowUp: 0,
        Home: 0,
        ArrowDown: replay.moves.length,
        End: replay.moves.length,
      };
      const next = keys[event.key];
      if (next === undefined) return;
      event.preventDefault();
      go(next);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, replay.moves.length]);
  useMoveFocus(tree, current);

  useEffect(() => {
    // The column scrolls, not the list in it. Its place is measured on screen: the list's own offsets start elsewhere.
    const column = tree.current?.parentElement;
    const active = column?.querySelector('move.active');
    if (!column) return;
    if (!active) column.scrollTop = 0;
    else column.scrollTop += active.getBoundingClientRect().top - column.getBoundingClientRect().top - column.clientHeight / 2;
    // The evaluation above the list leaves it more or less room.
  }, [current, evaluation.on, evaluation.mate !== null, evaluation.evaluation !== null]);

  const loadFen = (event: Event) => {
    event.preventDefault();
    try {
      putOn(parseFen(fenInput));
      setSource(null);
    } catch {
      setError(t.analysis.invalidFen);
    }
  };

  const rows = [];
  const moveText = useMoveText();
  for (let i = 0; i < replay.moves.length; i += 2) {
    rows.push(<index key={`i${i}`}>{i / 2 + 1}</index>);
    for (const j of [i, i + 1]) {
      const move = replay.moves[j];
      if (!move) continue;
      const { text, full } = moveText(replay.positions[j]!, move);
      const mark = review.marks.get(j);
      const label = mark ? `${full ?? text}, ${t.analysis.review.marks[mark]}` : full;
      rows.push(
        <move
          key={`m${j}`}
          class={[j + 1 === current ? 'active' : '', mark ?? ''].join(' ').trim()}
          title={label}
          aria-label={label}
          {...moveButton(j + 1 === current, j === Math.max(0, current - 1), () => go(j + 1))}
        >
          {text}
          {mark && <glyph aria-hidden="true">{MARK_SYMBOL[mark]}</glyph>}
        </move>,
      );
    }
  }

  const checked = useWordedCheck(position, true);
  const status = outcome ? outcomeText(t, outcome) : t.turnStatus(position.phase === 'draft', position.turn, null);

  return (
    <main class={`analyse variant-crazyhouse${tap.strip ? ' ligungi-has-strip' : ''}${gauge ? ' gauge-on' : ''}`}>
      <div class="analyse__side">
        <SideCard class="ligungi-analysis__meta">
          <SideHead icon={icons.Microscope} title={t.analysis.title} setup={t.modes[local.start.mode]} />
          {source && (
            <SideBlock>
              <p>{t.analysis.fromGame(<a href={`/${source}`}>{source}</a>)}</p>
            </SideBlock>
          )}
          <SideTask color={outcome ? null : position.turn} title={status} />
          {checked && !outcome && (
            <SideBlock>
              <strong class="ligungi-in-check">{t.common.inCheck}</strong>
            </SideBlock>
          )}
          {error && (
            <SideBlock>
              <p class="ligungi-error">{error}</p>
            </SideBlock>
          )}
        </SideCard>
        <div class="ligungi-panels box">
          <DraftPanel position={position} names={t.colors} />
          <TowerPanel position={position} square={inspected} training />
        </div>
      </div>
      <div class="analyse__board main-board" aria-hidden={hidden}>
        {hands && (
          <BoardView
            training
            position={position}
            orientation={orientation}
            movableColor={outcome ? null : 'both'}
            moves={outcome ? [] : legal}
            lastMove={local.lastMove}
            onMove={local.play}
            handElements={hands}
            inspector={tap.balloon}
            inspectSelection={tap.balloon}
            onInspect={setInspected}
            {...drawing.board}
          />
        )}
      </div>
      {gauge && <EvaluationGauge evaluation={evaluation} turn={position.turn} outcome={outcome} orientation={orientation} />}
      {tap.strip && <TowerStrip position={position} square={inspected} />}
      <div class="pocket is2d pocket-top" ref={topHand} aria-hidden={hidden} />
      <div class="pocket is2d pocket-bottom" ref={bottomHand} aria-hidden={hidden} />
      <div class="analyse__tools">
        <EvaluationPanel evaluation={evaluation} position={position} onPlay={local.playLine} />
        <div class="analyse__moves areplay" role="group" aria-label={t.analysis.moveList} tabIndex={0}>
          <div class="tview2 tview2-column" ref={tree}>
            {rows.length ? rows : <p class="ligungi-empty">{t.analysis.empty}</p>}
          </div>
        </div>
        {/* Right under the move list, where the games have it beside theirs. */}
        {doneAvailable && (
          <div class="ligungi-analysis-done">
            <button type="button" class="fbt text strong glowing ligungi-done" onClick={() => local.play({ kind: 'done' })}>
              {t.done}
            </button>
          </div>
        )}
        {armable && (
          <div class="ligungi-analysis-done">
            <button
              type="button"
              class={`fbt text strong ligungi-done${doneNext ? ' active' : ' glowing'}`}
              aria-pressed={doneNext}
              title={t.game.doneNextHelp}
              onClick={() => setDoneNext(!doneNext)}
            >
              {t.game.doneNext}
            </button>
          </div>
        )}
      </div>
      <div class="analyse__controls analyse-controls">
        <div class="features">
          <button type="button" class="fbt" title={t.common.flip} data-icon={icons.ChasingArrows} onClick={() => setOrientation((o) => opposite(o))} />
          <button type="button" class="fbt" title={t.common.takeback} data-icon={icons.Back} onClick={() => local.undo()} />
          {drawing.touch && (
            <button
              type="button"
              class={`fbt${drawing.drawMode ? ' active' : ''}`}
              title={t.study.drawMode}
              aria-pressed={drawing.drawMode}
              data-icon={icons.Pencil}
              onClick={() => drawing.setDrawMode(!drawing.drawMode)}
            />
          )}
        </div>
        <div class="jumps">
          <button type="button" class="fbt" title={t.common.first} data-icon={icons.JumpFirst} onClick={() => go(0)} />
          <button type="button" class="fbt" title={t.common.prev} data-icon={icons.JumpPrev} onClick={() => go(current - 1)} />
          <button type="button" class="fbt" title={t.common.next} data-icon={icons.JumpNext} onClick={() => go(current + 1)} />
          <button type="button" class="fbt" title={t.common.last} data-icon={icons.JumpLast} onClick={() => go(replay.moves.length)} />
        </div>
      </div>
      <div class="analyse__underboard">
        {(review.available || review.blocked) && <GameReview review={review} positions={replay.positions} current={current} go={go} />}
        {screenReader && (
          <BlindPanel
            title={t.blind.boardTitle}
            position={position}
            legal={outcome ? [] : legal}
            onMove={local.play}
            positions={replay.positions}
            moves={replay.moves}
            ply={local.ply}
            navigation={{ prev: () => go(current - 1), next: () => go(current + 1), first: () => go(0), end: () => go(replay.moves.length) }}
            orientation={orientation}
            result={outcome ? outcomeText(t, outcome) : null}
            notice={error}
          />
        )}
        <div class="ligungi-tools box">
          <div class="form3 ligungi-row">
            <Select ariaLabel={t.common.mode} value={mode} options={MODES.map((m) => ({ value: m, label: t.modes[m] }))} onChange={setMode} />
            <button type="button" class="button" onClick={() => (putOn(initialPosition(mode)), setSource(null))}>
              {t.analysis.newPosition}
            </button>
          </div>
          <form class="form3 ligungi-row" onSubmit={loadFen}>
            <input class="form-control" placeholder={t.analysis.pasteFen} value={fenInput} onInput={(e) => setFenInput((e.target as HTMLInputElement).value)} />
            <button type="submit" class="button">
              {t.analysis.load}
            </button>
          </form>
          <label class="ligungi-fen">
            FEN
            <input class="form-control copyable" readOnly value={toFen(position)} onFocus={(e) => (e.target as HTMLInputElement).select()} />
          </label>
          <button type="button" class="button button-empty text ligungi-import-open" data-icon={icons.Download} onClick={() => setImporting(true)}>
            {t.analysis.importTitle}
          </button>
          {replay.moves.length > 0 && (
            <ExportGame
              fileName="ligungi-analysis.txt"
              record={() => {
                const result = recordResult(replay.game.outcome ?? null);
                return formatGameRecord({
                  start: local.start,
                  moves: replay.moves,
                  result,
                  tags: [
                    ['Site', `${SITE_URL}/${source ?? 'analysis'}`],
                    ['Date', new Date().toISOString().slice(0, 10).replaceAll('-', '.')],
                    ['Mode', local.start.mode],
                    ['FirstPlayer', local.start.firstPlayer],
                    ...optionTags(positionOptionsOf(local.start)),
                    ['Result', result],
                  ],
                });
              }}
            />
          )}
          {positionProblems(position).length === 0 && !local.replay.game.outcome && (
            <a class="button button-empty text ligungi-import-open" data-icon={icons.Swords} href={`/computer?fen=${encodeURIComponent(toFen(position))}`}>
              {t.common.playComputer}
            </a>
          )}
        </div>
      </div>
      {importing && (
        <ImportGame
          onClose={() => {
            setImporting(false);
            // Drop ?import, so the menu link opens the dialog again next time.
            if (new URLSearchParams(search).has('import')) navigate('/analysis', true);
          }}
        />
      )}
    </main>
  );
};
