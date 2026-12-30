// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { DEFAULT_LEVEL, LEVELS, LEVEL_NAMES, type LevelName } from '@komugi-ai/engine';
import { BOT_LEVELS, type BotLevel } from '@ligungi/bot';
import {
  MODES,
  MODE_RULES,
  applyMove,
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
  type Move,
  type Outcome,
  type Position,
} from '@ligungi/engine';
import { TIME_PRESETS, formatTimeControl, type ColorChoice, type Me, type TimeControl } from '@ligungi/protocol';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { usePresence } from '../presence.ts';
import { MiniBoard } from '../components/MiniBoard.tsx';
import { SideProgress } from '../components/SideCard.tsx';
import { RoundLayout, type RoundPlayer } from '../game/RoundLayout.tsx';
import { Checkbox, OptionCards, SubmitButton } from '../components/ui.tsx';
import {
  OPPONENTS,
  announcedMoves,
  computerForm,
  computerStart,
  failureReason,
  looksAgain,
  takebackCount,
  type FailureReason,
  type KomugiModelState,
  type Opponent,
} from './computer/computerOptions.ts';
import { forgetSavedGame, readSavedGame, saveGame, type SavedGame } from './computer/savedGame.ts';
import { icons } from '../icons.ts';
import { colorChoiceOptions, outcomeText, timeControlText, useT } from '../i18n/index.ts';
import {
  KomugiPlayer,
  findKomugiAssets,
  komugiUnsupported,
  type KomugiAssets,
  type KomugiAssetsLookup,
  type KomugiFailure,
  type KomugiLoadState,
  type KomugiUnsupported,
} from '../komugi/client.ts';
import { createKomugiWorker } from '../komugi/worker.ts';
import { api } from '../core/api.ts';
import { useStore } from '../core/store.ts';
import { engineRest, restLink, restPath, restTime } from '../game/engineRest.ts';
import { rememberedPlaying } from '../game/playing.ts';
import { evaluationBlocked, type EvaluationBlock } from '../game/fairPlay.ts';
import { useLocalGame } from '../game/localGame.ts';
import { useLocation } from '../core/router.ts';
import { playSound, playTurnSound } from '../sound.ts';
import { moveSound } from '../blind/speech.ts';
import { ExportGame } from '../game/ExportGame.tsx';
import { OutcomeBlock, useResultAbove } from './game/GameInfo.tsx';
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

/** A turn's moves, or why the opponent made none. */
type TurnResult = { readonly moves: readonly Move[]; readonly failure: KomugiFailure | null };

export const ComputerPage = () => {
  const t = useT();
  const { search } = useLocation();
  const resultAbove = useResultAbove();
  const custom = useMemo(() => startFrom(search), [search]);
  const [opponent, setOpponent] = useState<Opponent>('builtin');
  // From a set-up position the computer could play one of the player's rated games for them: the same rule as the
  // analysis. Unknown (null) until the server says which games are in progress.
  const [inProgress, setInProgress] = useState<EvaluationBlock | false | null>(custom ? null : false);
  const rest = useStore(engineRest);
  const engineOff = rest?.stage === 'on';
  useEffect(() => {
    if (!custom) return setInProgress(false);
    setInProgress(null);
    let live = true;
    api
      .get<Me>('/api/me')
      .then((me) => live && setInProgress(evaluationBlocked([custom], me.playing) ?? false))
      .catch(() => live && setInProgress(evaluationBlocked([custom], rememberedPlaying()) ?? false));
    return () => {
      live = false;
    };
  }, [custom]);
  const [mode, setMode] = useState<Mode>('beginner');
  const [level, setLevel] = useState<BotLevel>(2);
  const [strength, setStrength] = useState<LevelName>(DEFAULT_LEVEL);
  const [colorChoice, setColorChoice] = useState<ColorChoice>('white');
  const [freeDraft, setFreeDraft] = useState(false);
  const [clockChoice, setClockChoice] = useState<number>(-1);
  const [assets, setAssets] = useState<KomugiAssetsLookup | 'loading' | KomugiUnsupported>('loading');
  /** How far Komugi got in getting ready for the game. */
  const [komugiLoad, setKomugiLoad] = useState<KomugiLoadState | null>(null);
  /** Bumped by Check again, to look for Komugi's files once more after the lookup failed. */
  const [lookup, setLookup] = useState(0);
  const [me, setMe] = useState<Color | null>(null);
  /** The set-up position the game being played started from. */
  const [setup, setSetup] = useState<Position | null>(null);
  // The player's clock, when the game has one: the time left at `since` (performance.now()) while it runs, else null.
  const [timing, setTiming] = useState<{ tc: TimeControl; left: number; since: number | null } | null>(null);
  const [flagged, setFlagged] = useState(false);
  /** The opponent of the game being played. */
  const [rival, setRival] = useState<Opponent>('builtin');
  /**
   * Why Komugi could not make its move, and whether Try again looks for its files first; the game waits for the player
   * to retry or start over.
   */
  const [failure, setFailure] = useState<{ readonly reason: FailureReason; readonly lookAgain: boolean } | null>(null);
  /** Bumped by Retry, to ask Komugi for the same move again. */
  const [attempt, setAttempt] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [thinking, setThinking] = useState(false);
  const local = useLocalGame(initialPosition('beginner'));
  const worker = useRef<Worker | null>(null);
  const komugi = useRef<KomugiPlayer | null>(null);
  /** The files `komugi` plays with. */
  const komugiAssets = useRef<KomugiAssets | null>(null);
  /** The request for which Try again is looking for Komugi's files again: further clicks for it wait for the answer. */
  const relooking = useRef<number | null>(null);
  const request = useRef(0);
  const builtinRequest = useRef(0);
  /** The built-in bot's listener for the move asked for last: the next request drops it, so an abandoned one never lingers. */
  const builtinListener = useRef<((event: MessageEvent<{ id: number; move: string }>) => void) | null>(null);

  useEffect(() => {
    worker.current = new Worker(new URL('../game/bot.worker.ts', import.meta.url), { type: 'module' });
    return () => {
      worker.current?.terminate();
      komugi.current?.dispose();
      komugi.current = null;
    };
  }, []);

  useEffect(() => {
    let live = true;
    // Checked here, not while rendering: the prerender has no browser to check.
    const unsupported = komugiUnsupported();
    if (unsupported) return setAssets(unsupported);
    // The server does not hand out the files during an Arena: they are looked for once it is over.
    if (engineOff) return;
    setAssets('loading');
    void findKomugiAssets(location.href).then((found) => {
      if (live) setAssets(found);
    });
    return () => {
      live = false;
    };
  }, [lookup, engineOff]);

  const modelState: KomugiModelState = typeof assets === 'object' ? 'installed' : assets;
  const form = computerForm({ opponent, mode, freeDraft }, { custom, model: modelState, resting: rest !== null });

  const { replay } = local;
  const position = replay.game.position;
  // The replay only knows the moves; running out of time ends the game on top of them.
  const outcome: Outcome | null = replay.game.outcome ?? (flagged && me ? { winner: opposite(me), reason: 'timeout' } : null);
  const botColor = me ? opposite(me) : null;
  // What could help in an Arena stops while one is played; the game waits on the board.
  const restricted = rival === 'komugi' || setup !== null;
  const paused = Boolean(me && !outcome && restricted && engineOff);
  useEffect(() => {
    if (!paused) return;
    komugi.current?.dispose();
    komugi.current = null;
    komugiAssets.current = null;
    setFailure(null);
  }, [paused]);
  const filesKnown = assets !== 'loading';
  const botTurn = Boolean(me && !outcome && !paused && local.ply === null && position.turn === botColor);
  // The computer's reply makes it the player's turn unless it ended the game, which only the replayed game knows.
  const turnSoundOwed = useRef(false);
  useEffect(() => {
    if (!turnSoundOwed.current) return;
    turnSoundOwed.current = false;
    if (me && !outcome && position.turn === me) playTurnSound();
  }, [replay]);
  // A game against Komugi has a strength, not one of the built-in levels.
  const opponentPresence = rival === 'komugi' ? { opponent: 'komugi', strength } : { level: String(level) };
  usePresence(me && { kind: 'computer', mode: local.start.mode, ...opponentPresence, color: me, status: outcome ? 'ended' : 'started' });

  /** The built-in bot's move; `history` holds the repetition keys of the earlier positions of the game. */
  const builtinMove = (from: Position, botLevel: BotLevel, history: readonly string[]): Promise<Move | null> =>
    new Promise((resolve) => {
      const bot = worker.current;
      if (!bot) return resolve(null);
      const id = ++builtinRequest.current;
      if (builtinListener.current) bot.removeEventListener('message', builtinListener.current);
      const onMessage = (event: MessageEvent<{ id: number; move: string }>) => {
        if (event.data.id !== id) return;
        bot.removeEventListener('message', onMessage);
        if (builtinListener.current === onMessage) builtinListener.current = null;
        resolve(parseMove(event.data.move) ?? null);
      };
      builtinListener.current = onMessage;
      bot.addEventListener('message', onMessage);
      bot.postMessage({ id, fen: toFen(from), level: botLevel, history });
    });

  useEffect(() => {
    if (!botTurn || failure) return;
    // After an Arena, or in a game taken up again, Komugi starts anew once its files are found.
    if (rival === 'komugi' && !komugi.current) {
      if (!filesKnown) return;
      if (typeof assets === 'object') komugiFor(assets);
    }
    const id = ++request.current;
    const started = performance.now();
    setThinking(true);
    const from = position;
    // Earlier positions of the game, so the built-in bot can tell when a move would repeat one.
    const history = replay.positions
      .slice(0, -1)
      .filter((p) => p.phase === 'play')
      .map(repetitionKey);
    const player = komugi.current;
    // The opponent the player picked always moves: Komugi in a Komugi game, never another engine in its place.
    const chosen: Promise<TurnResult> =
      rival === 'komugi'
        ? player
          ? player
              .turn({ position: from, start: local.start, moves: replay.moves, level: strength })
              .then((turn) => (turn.ok ? { moves: turn.moves, failure: null } : { moves: [], failure: turn.failure }))
          : Promise.resolve({ moves: [], failure: { code: 'model-fetch', message: 'Komugi is not available' } })
        : builtinMove(from, level, history).then((move) => ({ moves: move ? [move] : [], failure: null }));
    void chosen.then(({ moves, failure: why }) => {
      if (request.current !== id) return;
      const wait = Math.max(0, MIN_THINK_MS - (performance.now() - started));
      setTimeout(() => {
        if (request.current !== id) return;
        if (why) {
          // A cancelled turn belongs to a game or position the player has already left.
          if (why.code !== 'cancelled') setFailure({ reason: failureReason(why), lookAgain: looksAgain(why) });
          setThinking(false);
          return;
        }
        for (const { before, move, after } of announcedMoves(from, moves)) moveSound('computer', before, move, 'opponent', after);
        for (const move of moves) local.play(move);
        turnSoundOwed.current = true;
        setThinking(false);
      }, wait);
    });
    return () => {
      request.current++;
      setThinking(false);
    };
  }, [botTurn, replay, failure, attempt, filesKnown]);

  /** The Komugi player for these files: the current one while its files are the same, else a new one. */
  const komugiFor = (found: KomugiAssets): KomugiPlayer => {
    if (komugi.current && JSON.stringify(komugiAssets.current) === JSON.stringify(found)) return komugi.current;
    komugi.current?.dispose();
    komugiAssets.current = found;
    const player = new KomugiPlayer({ assets: found, createWorker: createKomugiWorker, onLoad: setKomugiLoad });
    player.setHidden(document.hidden);
    return (komugi.current = player);
  };

  const retry = () => {
    const again = (player: KomugiPlayer | null) => {
      player?.retry();
      setFailure(null);
      setAttempt((n) => n + 1);
    };
    if (!failure?.lookAgain || rival !== 'komugi') return again(komugi.current);
    // The server may have replaced the model or the runtime since the page looked for them (a new release), and the
    // files it named are gone: look again first, and play on with a player for the new files if they changed. Until
    // the lookup answers, the game waits as it is; a game left meanwhile (a new game, a takeback) drops the answer, and
    // its Try again looks anew rather than waiting for it.
    const id = request.current;
    if (relooking.current === id) return;
    relooking.current = id;
    void findKomugiAssets(location.href).then((found) => {
      if (relooking.current === id) relooking.current = null;
      if (request.current !== id) return;
      setAssets(found);
      again(typeof found === 'object' ? komugiFor(found) : komugi.current);
    });
  };

  useEffect(() => {
    if (!outcome) return;
    playSound('notify');
    // Komugi would otherwise go on pondering a game that is over.
    komugi.current?.endGame();
  }, [Boolean(outcome)]);

  useEffect(() => {
    const seen = () => komugi.current?.setHidden(document.hidden);
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, []);

  // Only the player's clock runs, on their turn in the game (looking back through the moves does not stop it), and their
  // move adds the increment. The computer keeps the time it always takes, Komugi included.
  const clockRuns = Boolean(me && timing && !outcome && !paused && position.turn === me);
  useEffect(() => {
    setTiming((current) => {
      if (!current) return current;
      const now = performance.now();
      if (clockRuns && current.since === null) return { ...current, since: now };
      if (clockRuns || current.since === null) return current;
      const left = current.left - (now - current.since);
      return { ...current, left: outcome || paused ? left : left + current.tc.increment * 1000, since: null };
    });
  }, [clockRuns]);
  useEffect(() => {
    if (!timing || timing.since === null) return;
    const id = setTimeout(() => setFlagged(true), Math.max(0, timing.left - (performance.now() - timing.since)));
    return () => clearTimeout(id);
  }, [timing]);

  const myTurn = Boolean(me && !outcome && !paused && local.ply === null && position.turn === me);
  const moves = useMemo(() => (myTurn ? legalMoves(position) : []), [myTurn, replay]);

  /** Keeps the game as it is now, with the time really left: the clock only takes off what a turn used once it ends. */
  const keepGame = useRef<() => void>(() => undefined);
  keepGame.current = () => {
    if (!me) return;
    if (outcome) return forgetSavedGame();
    if (replay.moves.length === 0) return;
    const used = timing?.since ? performance.now() - timing.since : 0;
    saveGame({
      fen: setup && toFen(setup),
      mode: local.start.mode,
      freeDraft: local.start.freeDraft,
      moves: replay.moves.map(moveToString),
      me,
      rival,
      level,
      strength,
      clock: timing && { preset: TIME_PRESETS.indexOf(timing.tc), left: Math.max(0, timing.left - used) },
    });
  };
  useEffect(() => keepGame.current(), [me, replay, Boolean(outcome), timing]);
  useEffect(() => {
    const leaving = () => keepGame.current();
    window.addEventListener('pagehide', leaving);
    document.addEventListener('visibilitychange', leaving);
    return () => {
      window.removeEventListener('pagehide', leaving);
      document.removeEventListener('visibilitychange', leaving);
      leaving();
    };
  }, []);

  const [kept, setKept] = useState<SavedGame | null>(null);
  useEffect(() => setKept(me ? null : readSavedGame()), [me]);
  const keptRests = rest !== null && kept !== null && (kept.rival === 'komugi' || kept.fen !== null);

  /** Takes up the game the browser kept where it was left. */
  const goOn = (game: SavedGame) => {
    const from = game.fen ? parseFen(game.fen) : null;
    setSetup(from);
    setMe(game.me);
    setFlipped(false);
    setRival(game.rival);
    setLevel(game.level);
    setStrength(game.strength);
    setFailure(null);
    setFlagged(false);
    const tc = game.clock ? TIME_PRESETS[game.clock.preset] : undefined;
    setTiming(tc && game.clock ? { tc, left: game.clock.left, since: null } : null);
    // Komugi may still hold the last game played on this page.
    komugi.current?.reset();
    local.reset(
      from ?? initialPosition(game.mode, 'white', { freeDraft: game.freeDraft }),
      game.moves.map((text) => parseMove(text)!),
    );
  };

  const start = () => {
    if (inProgress !== false || (custom && rest)) return;
    const color = pick(colorChoice);
    setSetup(custom);
    setMe(color);
    setFlipped(false);
    setRival(form.opponent);
    setFailure(null);
    setFlagged(false);
    const tc = TIME_PRESETS[clockChoice] ?? null;
    setTiming(tc ? { tc, left: tc.initial * 1000, since: null } : null);
    if (form.opponent === 'komugi' && typeof assets === 'object') {
      // A new game picks up files that changed since the last one (found again by Check again or Try again).
      const player = komugiFor(assets);
      player.reset();
      player.prepare();
    }
    local.reset(computerStart(form, custom));
    playSound('notify');
  };

  const newGame = () => {
    // A reply still waiting out its thinking time (MIN_THINK_MS) is dropped now, not when the turn's cleanup runs: its
    // timer could fire in between and play it into the setup.
    request.current++;
    komugi.current?.endGame();
    setMe(null);
  };

  const colorOptions = colorChoiceOptions(t);
  const disc = (color: ColorChoice) => <span class={`ligungi-choice__disc ligungi-choice__disc--${color}`} aria-hidden="true" />;

  if (!me) {
    const komugiPicked = form.opponent === 'komugi';
    // Why Komugi is greyed out, said once beside the opponents (and as the card's tooltip).
    const komugiWhy = form.komugiUnavailable === null ? undefined : t.computer.komugiUnavailable[form.komugiUnavailable];
    // A failed lookup says nothing about what is installed, so the player can look again; built-in games stay open.
    // The lookup ends on its own while the player is on the form, so a live region says how it ended (it is empty while
    // the lookup runs, and Check again empties it): the help beside the opponents changes without being announced.
    const lookupNews = modelState === 'loading' ? '' : modelState === 'installed' ? t.computer.komugiAvailable : t.computer.komugiUnavailable[modelState];
    const opponentHelp = komugiPicked ? (
      t.computer.komugiDownload
    ) : form.komugiUnavailable === 'unreachable' ? (
      <>
        {komugiWhy}{' '}
        <button type="button" class="ligungi-link-button" onClick={() => setLookup((n) => n + 1)}>
          {t.computer.komugiCheckAgain}
        </button>
      </>
    ) : (
      komugiWhy
    );
    return (
      <main class="ligungi-page ligungi-computer">
        <form class="ligungi-card ligungi-computer__form" onSubmit={(e) => (e.preventDefault(), start())}>
          <header class="ligungi-computer__head">
            <h1>{t.computer.title}</h1>
            <p>{t.computer.intro}</p>
          </header>
          {kept && (
            <div class="ligungi-computer__kept">
              <p>
                <strong>{t.computer.kept.title}</strong>{' '}
                {t.computer.kept.game(
                  kept.rival === 'komugi' ? t.computer.komugiBot(t.computer.strengths[kept.strength]) : t.computer.bot(kept.level),
                  t.modes[kept.mode],
                  kept.moves.length,
                )}
              </p>
              {keptRests && <p class="ligungi-notice">{kept.rival === 'komugi' ? t.computer.komugiUnavailable.rest : t.computer.rest.position}</p>}
              <button type="button" class="button" disabled={keptRests} onClick={() => goOn(kept)}>
                {t.computer.kept.goOn}
              </button>
              <button type="button" class="button button-empty" onClick={() => (forgetSavedGame(), setKept(null))}>
                {t.computer.kept.discard}
              </button>
            </div>
          )}
          {/* The format first, then the opponents that play it. */}
          {custom ? (
            <div class="ligungi-computer__custom">
              <div class="ligungi-computer__custom-board">
                <MiniBoard position={custom} />
              </div>
              <p>
                {t.computer.fromPosition(t.modes[custom.mode], custom.turn)} <a href="/computer">{t.computer.normalGame}</a>
              </p>
              {(inProgress || rest) && (
                <p class="ligungi-notice" role="alert">
                  {inProgress === 'live' ? t.computer.liveInProgress : inProgress ? t.computer.gameInProgress : t.computer.rest.position}
                </p>
              )}
            </div>
          ) : (
            <>
              <OptionCards
                name="ai-mode"
                legend={t.common.mode}
                layout="segmented"
                value={form.mode}
                options={MODES.map((m) => ({ value: m, label: t.modes[m] }))}
                onChange={setMode}
                help={t.modeDescriptions[form.mode]}
              />
              {MODE_RULES[form.mode].draft && (
                <Checkbox id="ai-free" checked={form.freeDraft} onChange={setFreeDraft} label={t.freeDraftLabel} help={t.freeDraftHint} />
              )}
            </>
          )}
          {form.komugiShown && (
            <OptionCards
              name="ai-opponent"
              legend={t.computer.opponent}
              value={form.opponent}
              options={OPPONENTS.map((o) => ({
                value: o,
                label: t.computer.opponents[o],
                hint: t.computer.opponentHints[o],
                ...(o === 'komugi' ? { byline: t.computer.komugiBy } : {}),
                ...(o === 'komugi' && form.komugiUnavailable !== null ? { disabled: true } : {}),
                ...(o === 'komugi' && komugiWhy ? { title: komugiWhy } : {}),
              }))}
              onChange={setOpponent}
              help={opponentHelp}
            />
          )}
          {form.komugiShown && (
            <p class="ligungi-sr-only" role="status">
              {lookupNews}
            </p>
          )}
          {komugiPicked ? (
            <OptionCards
              name="ai-strength"
              legend={t.computer.strength}
              value={strength}
              options={LEVEL_NAMES.map((s) => ({
                value: s,
                label: t.computer.strengths[s],
                hint: t.computer.strengthHints[s](Math.ceil(LEVELS[s].capMs / 1000)),
              }))}
              onChange={setStrength}
            />
          ) : (
            <OptionCards
              name="ai-level"
              legend={t.computer.level}
              value={level}
              options={BOT_LEVELS.map((l) => ({ value: l, badge: l, label: t.computer.levelNames[l], hint: t.computer.levelHints[l] }))}
              onChange={setLevel}
            />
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
          <SubmitButton disabled={inProgress !== false || (custom !== null && rest !== null)}>{t.computer.start}</SubmitButton>
        </form>
      </main>
    );
  }

  const orientation = flipped ? opposite(me) : me;
  const bot = opposite(me);
  // Back to the player's last move, however many moves the computer's reply was (a placement and done are two).
  const takeback = takebackCount(replay.positions, replay.moves.length, me);
  const botName = rival === 'komugi' ? t.computer.komugiBot(t.computer.strengths[strength]) : t.computer.bot(level);
  const status = outcome
    ? outcomeText(t, outcome)
    : paused
      ? t.computer.rest.paused
      : t.turnStatus(position.phase === 'draft', position.turn, myTurn ? 'you' : thinking ? 'thinking' : null);
  const doneAvailable = myTurn && position.phase === 'draft' && moves.some((m) => m.kind === 'done');
  const playedMoves = encodeURIComponent(replay.moves.map(moveToString).join(','));
  // A game from a set-up position replays from it, not from the mode's start.
  const analysisLink = setup
    ? `/analysis?fen=${encodeURIComponent(toFen(local.start))}&moves=${playedMoves}`
    : `/analysis?mode=${local.start.mode}&first=${local.start.firstPlayer}${local.start.freeDraft ? '&free=1' : ''}&moves=${playedMoves}`;
  // The record names the players as the export of an online game does, in English like its tags: it is shared as is.
  const record = () => {
    const result = recordResult(outcome);
    const computerName = rival === 'komugi' ? `Komugi (${strength})` : `Computer (level ${level})`;
    const name = (color: Color) => (color === me ? (session.get().user?.name ?? 'Anonymous') : computerName);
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
  // While Komugi gets ready for the game: its model's download (said in steps of 10%, so the live region is not
  // flooded), then its engine's start.
  const loadingNote =
    rival !== 'komugi' || failure || outcome || !komugiLoad || komugiLoad.stage === 'ready'
      ? null
      : komugiLoad.stage === 'engine'
        ? t.computer.komugiStarting
        : komugiLoad.total
          ? t.computer.komugiDownloadingPercent(Math.min(100, Math.floor((komugiLoad.loaded / komugiLoad.total) * 10) * 10))
          : t.computer.komugiDownloading;
  const players = {
    [me]: { name: t.common.you, first: local.start.firstPlayer === me },
    [bot]: { name: botName, first: local.start.firstPlayer === bot, ...(rival === 'komugi' ? { byline: t.computer.komugiBy } : {}) },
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
      won={me !== null && outcome?.winner === me}
      controls={
        <>
          <div class="ricons">
            {doneAvailable && (
              <button type="button" class="fbt glowing ligungi-ctl ligungi-done" data-icon={icons.Checkmark} onClick={() => local.play({ kind: 'done' })}>
                <span>{t.done}</span>
              </button>
            )}
            <button
              type="button"
              class="fbt ligungi-ctl"
              title={t.common.takeback}
              data-icon={icons.Back}
              disabled={paused || thinking || flagged || takeback === 0}
              onClick={() => {
                // After a failed turn no bot turn is under way, so no cleanup moves this on: a lookup of Try again drops its answer.
                request.current++;
                // Back on the player's turn, no new search replaces the line Komugi was pondering on: stop it.
                if (rival === 'komugi') komugi.current?.endGame();
                setFailure(null);
                local.undo(takeback);
              }}
            >
              <span>{t.game.ctlTakeback}</span>
            </button>
          </div>
          {restricted && rest && !outcome && (
            <div class="suggestion" role="status">
              <p>
                {paused ? t.computer.rest.pausedHelp : t.computer.rest.soon(rest.kind, restTime(t, rest))} <a href={restPath(rest)}>{restLink(t, rest)}</a>
              </p>
            </div>
          )}
          {/* With the round's buttons, which the zen mode keeps, since the game waits for the player. */}
          {failure && (
            <div class="suggestion" role="alert">
              <p>
                {t.computer.komugiFailed} {t.computer.komugiFailedReasons[failure.reason]}
              </p>
              <button type="button" class="button" onClick={retry}>
                {t.computer.retry}
              </button>
            </div>
          )}
          {resultAbove && <OutcomeBlock outcome={outcome} plies={replay.moves.length} />}
          {outcome && (
            <div class="follow-up">
              <button type="button" class="fbt" onClick={newGame}>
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
                  {[
                    ...(rival === 'komugi' ? [botName] : [botName, t.computer.levelNames[level]]),
                    ...(timing ? [timeControlText(t, timing.tc)] : []),
                    t.casual,
                  ].join(' · ')}
                </p>
              </div>
            </div>
            {local.start.freeDraft && <p class="ligungi-notice">{t.freeDraftHint}</p>}
          </div>
          {loadingNote && (
            <div class="ligungi-game-info__block" role="status">
              {komugiLoad?.stage === 'model' && komugiLoad.total ? (
                <SideProgress text={loadingNote} value={komugiLoad.loaded} total={komugiLoad.total} />
              ) : (
                <p>{loadingNote}</p>
              )}
            </div>
          )}
          {!resultAbove && <OutcomeBlock outcome={outcome} plies={replay.moves.length} />}
          <div class="ligungi-game-info__block ligungi-game-info__actions">
            {/* Once the game is over, a new one is what comes next. */}
            <button type="button" class={`button text${outcome ? '' : ' button-empty'}`} data-icon={icons.PlusButton} onClick={newGame}>
              {t.common.newGame}
            </button>
            <ExportGame record={record} fileName="ligungi-computer.txt" />
          </div>
        </section>
      }
    />
  );
};
