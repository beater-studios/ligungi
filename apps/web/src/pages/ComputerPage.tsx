// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { BOT_LEVELS, type BotLevel } from '@ligungi/bot';
import {
  MODES,
  MODE_RULES,
  formatGameRecord,
  initialPosition,
  legalMoves,
  moveToString,
  opposite,
  parseFen,
  parseMove,
  positionProblems,
  recordResult,
  repetitionKey,
  toFen,
  type Color,
  type Mode,
  type Outcome,
  type Position,
} from '@ligungi/engine';
import { TIME_PRESETS, formatTimeControl, type ColorChoice, type Me, type TimeControl } from '@ligungi/protocol';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { usePresence } from '../presence.ts';
import { MiniBoard } from '../components/MiniBoard.tsx';
import { RoundLayout, type RoundPlayer } from '../game/RoundLayout.tsx';
import { Checkbox, OptionCards, SubmitButton } from '../components/ui.tsx';
import { icons } from '../icons.ts';
import { colorChoiceOptions, outcomeText, timeControlText, useT } from '../i18n/index.ts';
import { api } from '../core/api.ts';
import { isRatedGameInProgress } from '../game/fairPlay.ts';
import { useLocalGame } from '../game/localGame.ts';
import { useLocation } from '../core/router.ts';
import { playSound } from '../sound.ts';
import { moveSound } from '../blind/speech.ts';
import { ExportGame } from '../game/ExportGame.tsx';
import { OutcomeBlock } from './game/GameInfo.tsx';
import { session } from '../core/session.ts';
import { SITE_URL } from '../source.ts';

const MIN_THINK_MS = 450;

const pick = (choice: ColorChoice): Color => (choice === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : choice);

/** A start position from the address (`?fen=`, from the board editor or the analysis), when it is one a game can reach. */
const startFrom = (search: string): Position | null => {
  const fen = new URLSearchParams(search).get('fen');
  if (!fen) return null;
  try {
    const position = parseFen(fen);
    return positionProblems(position).length === 0 && legalMoves(position).length > 0 ? position : null;
  } catch {
    return null;
  }
};

export const ComputerPage = () => {
  const t = useT();
  const { search } = useLocation();
  const custom = useMemo(() => startFrom(search), [search]);
  // A set-up position that is where one of the player's rated games in progress stands: the computer would play the
  // game for them. Unknown (null) until the server says which games are in progress.
  const [inProgress, setInProgress] = useState<boolean | null>(custom ? null : false);
  useEffect(() => {
    if (!custom) return setInProgress(false);
    setInProgress(null);
    let live = true;
    api
      .get<Me>('/api/me')
      .then((me) => live && setInProgress(isRatedGameInProgress(custom, me.playing)))
      .catch(() => live && setInProgress(false));
    return () => {
      live = false;
    };
  }, [custom]);
  const [mode, setMode] = useState<Mode>('beginner');
  const [level, setLevel] = useState<BotLevel>(2);
  const [colorChoice, setColorChoice] = useState<ColorChoice>('white');
  const [freeDraft, setFreeDraft] = useState(false);
  const [clockChoice, setClockChoice] = useState<number>(-1);
  const [me, setMe] = useState<Color | null>(null);
  // The player's clock, when the game has one: the time left at `since` (performance.now()) while it runs, else null.
  const [timing, setTiming] = useState<{ tc: TimeControl; left: number; since: number | null } | null>(null);
  const [flagged, setFlagged] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [thinking, setThinking] = useState(false);
  const local = useLocalGame(initialPosition('beginner'));
  const worker = useRef<Worker | null>(null);
  const request = useRef(0);

  useEffect(() => {
    worker.current = new Worker(new URL('../game/bot.worker.ts', import.meta.url), { type: 'module' });
    return () => worker.current?.terminate();
  }, []);

  const { replay } = local;
  const position = replay.game.position;
  // The replay only knows the moves; running out of time ends the game on top of them.
  const outcome: Outcome | null = replay.game.outcome ?? (flagged && me ? { winner: opposite(me), reason: 'timeout' } : null);
  const botColor = me ? opposite(me) : null;
  const botTurn = Boolean(me && !outcome && local.ply === null && position.turn === botColor);
  usePresence(me && { kind: 'computer', mode: local.start.mode, level: String(level), color: me, status: outcome ? 'ended' : 'started' });

  useEffect(() => {
    if (!botTurn || !worker.current) return;
    const id = ++request.current;
    const started = performance.now();
    setThinking(true);
    const onMessage = (event: MessageEvent<{ id: number; move: string }>) => {
      if (event.data.id !== id) return;
      const wait = Math.max(0, MIN_THINK_MS - (performance.now() - started));
      setTimeout(() => {
        if (request.current !== id) return;
        const move = parseMove(event.data.move);
        if (move) {
          moveSound('computer', local.position, move, 'opponent');
          local.play(move);
        }
        setThinking(false);
      }, wait);
    };
    worker.current.addEventListener('message', onMessage);
    // Earlier positions of the game, so the bot can tell when a move would repeat one.
    const history = replay.positions
      .slice(0, -1)
      .filter((p) => p.phase === 'play')
      .map(repetitionKey);
    worker.current.postMessage({ id, fen: toFen(position), level, history });
    return () => {
      worker.current?.removeEventListener('message', onMessage);
      request.current++;
      setThinking(false);
    };
  }, [botTurn, replay]);

  useEffect(() => {
    if (outcome) playSound('notify');
  }, [Boolean(outcome)]);

  // Only the player's clock runs, on their turn in the game (looking back through the moves does not stop it), and their
  // move adds the increment. The computer keeps the time it always takes.
  const clockRuns = Boolean(me && timing && !outcome && position.turn === me);
  useEffect(() => {
    setTiming((current) => {
      if (!current) return current;
      const now = performance.now();
      if (clockRuns && current.since === null) return { ...current, since: now };
      if (clockRuns || current.since === null) return current;
      const left = current.left - (now - current.since);
      return { ...current, left: outcome ? left : left + current.tc.increment * 1000, since: null };
    });
  }, [clockRuns]);
  useEffect(() => {
    if (!timing || timing.since === null) return;
    const id = setTimeout(() => setFlagged(true), Math.max(0, timing.left - (performance.now() - timing.since)));
    return () => clearTimeout(id);
  }, [timing]);

  const myTurn = Boolean(me && !outcome && local.ply === null && position.turn === me);
  const moves = useMemo(() => (myTurn ? legalMoves(position) : []), [myTurn, replay]);

  const start = () => {
    if (inProgress !== false) return;
    const color = pick(colorChoice);
    setMe(color);
    setFlipped(false);
    setFlagged(false);
    const tc = TIME_PRESETS[clockChoice] ?? null;
    setTiming(tc ? { tc, left: tc.initial * 1000, since: null } : null);
    local.reset(custom ?? initialPosition(mode, 'white', { freeDraft }));
    playSound('notify');
  };

  const colorOptions = colorChoiceOptions(t);
  const disc = (color: ColorChoice) => <span class={`ligungi-choice__disc ligungi-choice__disc--${color}`} aria-hidden="true" />;

  if (!me) {
    return (
      <main class="ligungi-page ligungi-computer">
        <form class="ligungi-card ligungi-computer__form" onSubmit={(e) => (e.preventDefault(), start())}>
          <header class="ligungi-computer__head">
            <h1>{t.computer.title}</h1>
            <p>{t.computer.intro}</p>
          </header>
          <OptionCards
            name="ai-level"
            legend={t.computer.level}
            value={level}
            options={BOT_LEVELS.map((l) => ({ value: l, badge: l, label: t.computer.levelNames[l], hint: t.computer.levelHints[l] }))}
            onChange={setLevel}
          />
          {custom ? (
            <div class="ligungi-computer__custom">
              <div class="ligungi-computer__custom-board">
                <MiniBoard position={custom} />
              </div>
              <p>
                {t.computer.fromPosition(t.modes[custom.mode], custom.turn)} <a href="/computer">{t.computer.normalGame}</a>
              </p>
              {inProgress && (
                <p class="ligungi-notice" role="alert">
                  {t.computer.gameInProgress}
                </p>
              )}
            </div>
          ) : (
            <>
              <OptionCards
                name="ai-mode"
                legend={t.common.mode}
                layout="segmented"
                value={mode}
                options={MODES.map((m) => ({ value: m, label: t.modes[m] }))}
                onChange={setMode}
                help={t.modeDescriptions[mode]}
              />
              {MODE_RULES[mode].draft && <Checkbox id="ai-free" checked={freeDraft} onChange={setFreeDraft} label={t.freeDraftLabel} help={t.freeDraftHint} />}
            </>
          )}
          <OptionCards
            name="ai-clock"
            legend={t.create.clock}
            layout="segmented"
            value={clockChoice}
            options={[{ value: -1, label: t.noClock }, ...TIME_PRESETS.map((tc, index) => ({ value: index, label: timeControlText(t, tc) }))]}
            onChange={setClockChoice}
            help={clockChoice >= 0 ? t.computer.clockHelp : undefined}
          />
          <OptionCards
            name="ai-color"
            legend={t.common.yourColor}
            layout="row"
            value={colorChoice}
            options={colorOptions.map((option) => ({ ...option, icon: disc(option.value) }))}
            onChange={setColorChoice}
            help={custom ? undefined : t.common.whiteStarts}
          />
          <SubmitButton disabled={inProgress !== false}>{t.computer.start}</SubmitButton>
        </form>
      </main>
    );
  }

  const orientation = flipped ? opposite(me) : me;
  const bot = opposite(me);
  const status = outcome ? outcomeText(t, outcome) : t.turnStatus(position.phase === 'draft', position.turn, myTurn ? 'you' : thinking ? 'thinking' : null);
  const doneAvailable = myTurn && position.phase === 'draft' && moves.some((m) => m.kind === 'done');
  const playedMoves = encodeURIComponent(replay.moves.map(moveToString).join(','));
  // A game from a set-up position replays from it, not from the mode's start.
  const analysisLink = custom
    ? `/analysis?fen=${encodeURIComponent(toFen(local.start))}&moves=${playedMoves}`
    : `/analysis?mode=${local.start.mode}&first=${local.start.firstPlayer}${local.start.freeDraft ? '&free=1' : ''}&moves=${playedMoves}`;
  // The record names the players as the export of an online game does, in English like its tags: it is shared as is.
  const record = () => {
    const result = recordResult(outcome);
    const name = (color: Color) => (color === me ? (session.get().user?.name ?? 'Anonymous') : `Computer (level ${level})`);
    return formatGameRecord({
      start: local.start,
      moves: replay.moves,
      result,
      tags: [
        ['Site', `${SITE_URL}/computer`],
        ['Date', new Date().toISOString().slice(0, 10).replaceAll('-', '.')],
        ['Mode', local.start.mode],
        ['White', name('white')],
        ['Black', name('black')],
        ['FirstPlayer', local.start.firstPlayer],
        ...(local.start.freeDraft ? [['Draft', 'free'] as const] : []),
        ['TimeControl', formatTimeControl(timing?.tc ?? null)],
        ['Rated', 'no'],
        ['Result', result],
        ['Termination', outcome?.reason ?? 'started'],
      ],
    });
  };
  const players = {
    [me]: { name: t.common.you, first: local.start.firstPlayer === me },
    [bot]: { name: t.computer.bot(level), first: local.start.firstPlayer === bot },
  } as Record<Color, RoundPlayer>;

  return (
    <RoundLayout
      heading={t.computer.title}
      training
      board={{
        position: local.position,
        movableColor: me,
        moves,
        lastMove: local.lastMove,
        onMove: (move) => {
          moveSound('computer', local.position, move, 'self');
          local.play(move);
        },
      }}
      orientation={orientation}
      players={players}
      clocks={timing && me ? { [me]: { ms: timing.left, since: timing.since ?? 0, running: timing.since !== null, mine: true } } : null}
      turn={outcome ? null : position.turn}
      positions={replay.positions}
      moves={replay.moves}
      ply={local.ply}
      onPly={local.setPly}
      onFlip={() => setFlipped((f) => !f)}
      analysisHref={analysisLink}
      myTurn={myTurn}
      status={status}
      result={outcome ? outcomeText(t, outcome) : null}
      controls={
        <>
          <div class="ricons">
            {doneAvailable && (
              <button type="button" class="fbt text strong glowing ligungi-done" onClick={() => local.play({ kind: 'done' })}>
                {t.done}
              </button>
            )}
            <button
              type="button"
              class="fbt ligungi-ctl"
              title={t.common.takeback}
              data-icon={icons.Back}
              disabled={thinking || replay.moves.length === 0}
              onClick={() => local.undo(position.turn === me ? 2 : 1)}
            >
              <span>{t.game.ctlTakeback}</span>
            </button>
          </div>
          {outcome && (
            <div class="follow-up">
              <button type="button" class="fbt" onClick={() => setMe(null)}>
                {t.common.newGame}
              </button>
            </div>
          )}
        </>
      }
      side={
        // The same card as an online game's (GameInfo): what game it is, how it ended, then its actions.
        <section class="ligungi-card ligungi-game-info">
          <div class="ligungi-game-info__block">
            <div class="ligungi-game-info__head">
              <span class="ligungi-game-info__icon" data-icon={icons.Cogs} aria-hidden="true" />
              <div>
                <h2 class="ligungi-game-info__mode">{t.modes[local.start.mode]}</h2>
                <p class="ligungi-game-info__setup">
                  {[t.computer.bot(level), t.computer.levelNames[level], ...(timing ? [timeControlText(t, timing.tc)] : []), t.casual].join(' · ')}
                </p>
              </div>
            </div>
            {local.start.freeDraft && <p class="ligungi-notice">{t.freeDraftHint}</p>}
          </div>
          {outcome && <OutcomeBlock outcome={outcome} plies={replay.moves.length} />}
          <div class="ligungi-game-info__block ligungi-game-info__actions">
            {/* Once the game is over, a new one is what comes next. */}
            <button type="button" class={`button text${outcome ? '' : ' button-empty'}`} data-icon={icons.PlusButton} onClick={() => setMe(null)}>
              {t.common.newGame}
            </button>
            <ExportGame record={record} fileName="ligungi-computer.txt" />
          </div>
        </section>
      }
    />
  );
};
