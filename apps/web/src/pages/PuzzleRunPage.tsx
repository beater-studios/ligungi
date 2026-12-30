// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { LoadError } from '../components/LoadError.tsx';
import { serverNow } from '../core/serverClock.ts';
import { opposite, type Color, type Move } from '@ligungi/engine';
import { type PuzzleRunKind } from '@ligungi/protocol';
import { STORM_PENALTY_MS, STORM_TIME_MS, stormBonus } from '@ligungi/content';
import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { MiniBoard } from '../components/MiniBoard.tsx';
import { SideBlock, SideCard, SideHead, SideLinks } from '../components/SideCard.tsx';
import { RoundLayout, type RoundPlayer } from '../game/RoundLayout.tsx';
import { formatClock, useT } from '../i18n/index.ts';
import { icons } from '../icons.ts';
import { runRecords, usePuzzleRuns, type RunRecords } from '../puzzles/puzzleRuns.ts';
import { puzzleTask } from '../puzzles/puzzleGoal.ts';
import { usePuzzleEntries, usePuzzleSolver, type PuzzleEntry } from '../puzzles/puzzleSolver.ts';
import { session } from '../core/session.ts';
import { playSound } from '../sound.ts';
import { useStore } from '../core/store.ts';
import { useTimers } from '../core/hooks.ts';
import { Records } from '../puzzles/Records.tsx';
import { localJson } from '../syncedProgress.ts';

type Outcome = 'won' | 'lost' | 'skipped';

interface Played {
  readonly entry: PuzzleEntry;
  readonly outcome: Outcome;
}

/** Everything a run changes as it goes; kept in a ref so replies and timers always see the latest. */
interface RunState {
  played: Played[];
  combo: number;
  bestCombo: number;
  correct: number;
  wrong: number;
  /** performance.now() when Storm's clock runs out; 0 until the first move starts it. */
  endAt: number;
  /** Storm's time left when the run ended. */
  leftAtEnd: number;
  skipUsed: boolean;
  over: boolean;
}

const fresh = (): RunState => ({ played: [], combo: 0, bestCombo: 0, correct: 0, wrong: 0, endAt: 0, leftAtEnd: STORM_TIME_MS, skipUsed: false, over: false });

/**
 * A Streak under way, kept in the browser after each puzzle so that leaving the page or a phone dropping the tab does not
 * lose it. Storm is not kept: its clock would not survive the time away.
 */
const streakStore = localJson('ligungi.streakRun');

interface KeptStreak {
  readonly account: string | null;
  readonly ids: readonly string[];
  readonly played: readonly { readonly id: string; readonly outcome: Outcome }[];
  readonly skipUsed: boolean;
}

/** A kept Streak is still under way, so none of its puzzles was lost: the first one lost ends it. */
const KEPT_OUTCOMES: readonly Outcome[] = ['won', 'skipped'];

const keepStreak = (account: string | null, sequence: readonly PuzzleEntry[], state: RunState): void =>
  streakStore.write({
    account,
    ids: sequence.map((entry) => entry.puzzle.id),
    played: state.played.map((played) => ({ id: played.entry.puzzle.id, outcome: played.outcome })),
    skipUsed: state.skipUsed,
  } satisfies KeptStreak);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** Whose Streak the browser keeps, for a page that does not know yet who is signed in. */
const streakAccount = (): string | null => {
  const kept = streakStore.read();
  return isRecord(kept) && typeof kept.account === 'string' ? kept.account : null;
};

/** The Streak this account left midway in this browser, or `null` when there is none or a puzzle of it is gone. */
const keptStreak = (account: string | null, entries: ReadonlyMap<string, PuzzleEntry>): { sequence: PuzzleEntry[]; state: RunState } | null => {
  const kept = streakStore.read();
  if (!isRecord(kept) || kept.account !== account || !Array.isArray(kept.ids) || !Array.isArray(kept.played)) return null;
  const sequence: PuzzleEntry[] = [];
  for (const id of kept.ids) {
    const entry = typeof id === 'string' ? entries.get(id) : undefined;
    if (!entry) return null;
    sequence.push(entry);
  }
  if (kept.played.length >= sequence.length) return null;
  const played: Played[] = [];
  for (const [i, item] of kept.played.entries()) {
    const entry = sequence[i];
    const outcome = isRecord(item) ? KEPT_OUTCOMES.find((known) => known === item.outcome) : undefined;
    if (!entry || !outcome || !isRecord(item) || item.id !== entry.puzzle.id) return null;
    played.push({ entry, outcome });
  }
  return { sequence, state: { ...fresh(), played, skipUsed: kept.skipUsed === true } };
};

const ANSWER_DELAY_MS: Readonly<Record<PuzzleRunKind, number>> = { streak: 450, storm: 250 };
/** Pause after a solved puzzle, so its last move is seen, before the next one. */
const NEXT_DELAY_MS: Readonly<Record<PuzzleRunKind, number>> = { streak: 700, storm: 250 };
/** Storm moves on after a wrong move once it has been seen. */
const WRONG_DELAY_MS = 500;
const FLASH_MS = 900;

const comboSteps = (combo: number): { from: number; to: number } => {
  const steps = [0, 5, 12, 20, 30];
  for (let i = 1; i < steps.length; i++) if (combo < steps[i]!) return { from: steps[i - 1]!, to: steps[i]! };
  const from = 30 + Math.floor((combo - 30) / 10) * 10;
  return { from, to: from + 10 };
};

/**
 * Puzzle Streak and Puzzle Storm. Streak: harder and harder puzzles, no clock, until the first wrong move, with one skip.
 * Storm: as many as possible in 3 minutes from the first move; a wrong move costs 10 seconds and moves on, and combos of
 * correct moves add time. The server draws the puzzles along a difficulty curve; runs do not touch the puzzle rating.
 */
export const PuzzleRunPage = ({ kind }: { kind: PuzzleRunKind }) => {
  const t = useT();
  const { user, loaded, unknown } = useStore(session);
  const account = () => (unknown ? streakAccount() : (user?.id ?? null));
  const { view, record } = usePuzzleRuns();
  const collection = usePuzzleEntries();
  const entries = collection.data?.byId ?? null;
  const [sequence, setSequence] = useState<readonly PuzzleEntry[] | null>(null);
  const [index, setIndex] = useState(0);
  const [clockOn, setClockOn] = useState(false);
  const [flash, setFlash] = useState<{ text: string; good: boolean } | null>(null);
  const [before, setBefore] = useState<RunRecords | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [asked, setAsked] = useState(0);
  const [, setTick] = useState(0);
  const run = useRef<RunState>(fresh());
  const { later, clear: clearTimers } = useTimers();
  const refresh = () => setTick((n) => n + 1);

  const showFlash = (text: string, good: boolean) => {
    setFlash({ text, good });
    later(() => setFlash(null), FLASH_MS);
  };

  const finish = () => {
    const state = run.current;
    if (state.over) return;
    state.over = true;
    state.leftAtEnd = kind === 'storm' && state.endAt > 0 ? Math.max(0, state.endAt - performance.now()) : state.leftAtEnd;
    clearTimers();
    // Its timer went with the others.
    setFlash(null);
    setClockOn(false);
    solver.stop();
    const score = state.played.filter((played) => played.outcome === 'won').length;
    if (view) setBefore(runRecords(view, kind));
    if (kind === 'streak') streakStore.write(null);
    record({ kind, score, at: serverNow() });
    playSound('notify');
    refresh();
  };

  /** Records how the current puzzle went as soon as it is decided, so it counts even if time runs out before the next. */
  const settle = (outcome: Outcome) => {
    const entry = sequence?.[index];
    if (!entry || run.current.over) return;
    run.current.played = [...run.current.played, { entry, outcome }];
    if (kind === 'streak' && sequence) keepStreak(account(), sequence, run.current);
  };

  const next = () => {
    if (run.current.over) return;
    if (!sequence || index + 1 >= sequence.length) return finish();
    setIndex(index + 1);
  };

  const solver = usePuzzleSolver(
    {
      onCorrect: (finished) => {
        const state = run.current;
        state.correct++;
        state.combo++;
        state.bestCombo = Math.max(state.bestCombo, state.combo);
        if (kind === 'storm') {
          const bonus = stormBonus(state.combo);
          if (bonus > 0) {
            state.endAt += bonus * 1000;
            showFlash(t.puzzleRuns.bonus(bonus), true);
          }
        }
        if (finished) {
          settle('won');
          later(next, NEXT_DELAY_MS[kind]);
        }
        refresh();
      },
      onWrong: () => {
        const state = run.current;
        state.wrong++;
        state.combo = 0;
        playSound('error');
        settle('lost');
        if (kind === 'streak') return finish();
        state.endAt -= STORM_PENALTY_MS;
        showFlash(t.puzzleRuns.penalty(STORM_PENALTY_MS / 1000), false);
        later(next, WRONG_DELAY_MS);
        refresh();
      },
    },
    ANSWER_DELAY_MS[kind],
  );

  // The clock's interval outlives renders: it ends the run with the latest render's view of it.
  const latestFinish = useRef(finish);
  latestFinish.current = finish;

  const start = () => {
    clearTimers();
    run.current = fresh();
    setClockOn(false);
    setFlash(null);
    setBefore(null);
    setSequence(null);
    setIndex(0);
    setError(null);
  };

  // A Streak left midway goes on where it stopped; a new run asks the server for its puzzles.
  useEffect(() => {
    if (!entries || sequence || !loaded) return;
    const kept = kind === 'streak' ? keptStreak(account(), entries) : null;
    if (kept) {
      run.current = kept.state;
      setIndex(kept.state.played.length);
      setSequence(kept.sequence);
      return;
    }
    let alive = true;
    api
      .get<{ ids: string[] }>(`/api/puzzles/sequence?kind=${kind}`)
      .then(({ ids }) => {
        if (!alive) return;
        const known = ids.map((id) => entries.get(id)).filter((entry): entry is PuzzleEntry => Boolean(entry));
        // Drawn from a newer collection than the one this page has.
        if (known.length === 0) return setError(new Error(t.genericError));
        setSequence(known);
      })
      .catch((err: Error) => alive && setError(err));
    return () => {
      alive = false;
    };
  }, [entries, sequence === null, loaded, asked]);

  useEffect(() => {
    const entry = sequence?.[index];
    if (entry && !run.current.over) solver.begin(entry);
  }, [sequence, index]);

  useEffect(() => {
    if (!clockOn) return;
    const id = setInterval(() => {
      if (run.current.endAt - performance.now() <= 0) latestFinish.current();
      else refresh();
    }, 100);
    return () => clearInterval(id);
  }, [clockOn]);

  const onMove = (move: Move) => {
    if (kind === 'storm' && run.current.endAt === 0) {
      run.current.endAt = performance.now() + STORM_TIME_MS;
      setClockOn(true);
    }
    solver.onMove(move);
  };

  // A solved puzzle is already settled and waiting for the next one: skipping then would drop it.
  const canSkip = !run.current.skipUsed && !run.current.over && solver.stage !== 'done';
  const skip = () => {
    if (!canSkip) return;
    run.current.skipUsed = true;
    settle('skipped');
    next();
  };

  const title = kind === 'streak' ? t.puzzleRuns.streak : t.puzzleRuns.storm;
  const entry = solver.entry;
  const failed = error ?? collection.error;
  const retry = () => {
    if (collection.error) return collection.reload();
    setError(null);
    setAsked((n) => n + 1);
  };
  if (failed || !sequence || !entry) {
    return (
      <main class="ligungi-page ligungi-drill-loading">
        <h1>{title}</h1>
        <p>{kind === 'streak' ? t.puzzleRuns.streakIntro : t.puzzleRuns.stormIntro}</p>
        {failed ? <LoadError error={failed} onRetry={retry} /> : <p class="ligungi-notice">{t.common.loading}</p>}
      </main>
    );
  }

  const state = run.current;
  const over = state.over;
  const score = state.played.filter((played) => played.outcome === 'won').length;
  const left = kind !== 'storm' ? 0 : over ? state.leftAtEnd : state.endAt > 0 ? Math.max(0, state.endAt - performance.now()) : STORM_TIME_MS;
  const records = view ? runRecords(view, kind) : null;
  const { info } = entry;
  const solverColor: Color = info.color;
  const { local } = solver;
  const task = puzzleTask(t, info);
  const last = state.played[state.played.length - 1];
  const lastLost = kind === 'streak' && over && last?.outcome === 'lost' ? last : undefined;
  const allDone = over && state.played.length === sequence.length && (kind === 'storm' ? state.leftAtEnd > 0 : !lastLost);
  const steps = comboSteps(state.combo);
  const players = {
    [solverColor]: { name: t.common.you },
    [opposite(solverColor)]: { name: t.puzzles.opponent },
  } as Record<Color, RoundPlayer>;
  const status = over ? (allDone ? t.puzzleRuns.allDone : kind === 'streak' ? t.puzzleRuns.streakOver : t.puzzleRuns.stormOver) : task;
  const accuracy = state.correct + state.wrong === 0 ? 0 : Math.round((state.correct / (state.correct + state.wrong)) * 100);
  const praise = !over || !before || score === 0 ? null : score > before.ever ? t.puzzleRuns.newRecord : score > before.today ? t.puzzleRuns.bestToday : null;

  return (
    <RoundLayout
      training="color"
      board={{
        position: local.position,
        movableColor: solver.yourTurn && !over ? solverColor : null,
        moves: over ? [] : solver.moves,
        lastMove: local.lastMove,
        onMove,
      }}
      orientation={flipped ? opposite(solverColor) : solverColor}
      players={players}
      turn={over || local.replay.game.outcome ? null : local.position.turn}
      positions={local.replay.positions}
      moves={local.replay.moves}
      ply={local.ply}
      onPly={local.setPly}
      onFlip={() => setFlipped((f) => !f)}
      myTurn={solver.yourTurn && !over}
      status={status}
      gameKey={entry.puzzle.id}
      goal={over ? null : task}
      notice={flash?.text ?? null}
      result={over ? [status, praise, `${t.puzzleRuns.solved}: ${score}.`].filter(Boolean).join(' ') : null}
      timeInfo={[
        kind === 'storm' ? `${t.puzzleRuns.timeLeft}: ${formatClock(left)}.` : '',
        `${t.puzzleRuns.solved}: ${score}.`,
        kind === 'storm' ? `${t.puzzleRuns.combo}: ${state.combo}.` : '',
      ]
        .filter(Boolean)
        .join(' ')}
      controls={
        <>
          {!over && (
            // On phones the card is under the board: the clock, score and combo also sit right below it.
            <div class="ligungi-run__compact" aria-hidden="true">
              {kind === 'storm' && <span class={`ligungi-run__compact-time${left < 20_000 ? ' is-low' : ''}`}>{formatClock(left)}</span>}
              {kind === 'storm' && flash && <span class={`ligungi-run__flash${flash.good ? ' is-good' : ' is-bad'}`}>{flash.text}</span>}
              <span>
                <strong>{score}</strong> {t.puzzleRuns.solved}
              </span>
              {kind === 'storm' && (
                <span>
                  {t.puzzleRuns.combo} <strong>{state.combo}</strong>
                </span>
              )}
            </div>
          )}
          <div class="follow-up">
            {over ? (
              <>
                <button type="button" class="fbt strong glowing" onClick={start}>
                  {t.puzzleRuns.again}
                </button>
                {lastLost && (
                  <a class="fbt" href={`/puzzles/${lastLost.entry.puzzle.id}`}>
                    {t.puzzleRuns.seeSolution}
                  </a>
                )}
              </>
            ) : (
              kind === 'streak' && (
                <button type="button" class="fbt" disabled={!canSkip} title={state.skipUsed ? t.puzzleRuns.skipUsed : undefined} onClick={skip}>
                  {t.puzzleRuns.skip}
                </button>
              )
            )}
          </div>
        </>
      }
      side={
        <SideCard class="ligungi-run">
          <SideHead
            icon={kind === 'streak' ? icons.Fire : icons.Tornado}
            title={title}
            setup={t.modes[info.mode]}
            after={
              !over &&
              state.played.length === 0 &&
              state.correct + state.wrong === 0 && (
                <p class="ligungi-drill__intro">
                  {kind === 'streak' ? t.puzzleRuns.streakIntro : t.puzzleRuns.stormIntro}
                  {kind === 'storm' && ` ${t.puzzleRuns.clockHint}`}
                </p>
              )
            }
          />
          {kind === 'storm' && (
            <SideBlock class="ligungi-run__clock">
              <span class={`ligungi-run__time${left < 20_000 && !over ? ' is-low' : ''}`} role="timer" aria-label={t.puzzleRuns.timeLeft}>
                {formatClock(left)}
              </span>
              {flash && <span class={`ligungi-run__flash${flash.good ? ' is-good' : ' is-bad'}`}>{flash.text}</span>}
              <span class="ligungi-run__bar" aria-hidden="true">
                <span style={{ width: `${Math.min(100, (left / STORM_TIME_MS) * 100)}%` }} />
              </span>
            </SideBlock>
          )}
          <SideBlock>
            <p class="ligungi-run__score">
              <strong>{score}</strong>
              <span>{t.puzzleRuns.solved}</span>
            </p>
            {kind === 'storm' && !over && (
              <div class="ligungi-run__combo">
                <span>
                  {t.puzzleRuns.combo} <strong>{state.combo}</strong>
                </span>
                <span class="ligungi-run__bar is-combo" aria-hidden="true">
                  <span style={{ width: `${((state.combo - steps.from) / (steps.to - steps.from)) * 100}%` }} />
                </span>
              </div>
            )}
          </SideBlock>
          {over && (
            <SideBlock class="ligungi-run__summary">
              <div role="status">
                <p class="ligungi-run__over">{status}</p>
                {praise && <p class="ligungi-success">{praise}</p>}
              </div>
              {kind === 'storm' && (
                <dl class="ligungi-run__stats">
                  <div>
                    <dt>{t.puzzleRuns.moves}</dt>
                    <dd>{state.correct + state.wrong}</dd>
                  </div>
                  <div>
                    <dt>{t.puzzleRuns.accuracy}</dt>
                    <dd>{accuracy}%</dd>
                  </div>
                  <div>
                    <dt>{t.puzzleRuns.bestCombo}</dt>
                    <dd>{state.bestCombo}</dd>
                  </div>
                </dl>
              )}
            </SideBlock>
          )}
          {records && (
            <SideBlock>
              <h2 class="ligungi-run__heading">{t.puzzleRuns.records}</h2>
              <Records records={records} />
            </SideBlock>
          )}
          <SideLinks
            links={[
              { href: '/puzzles', label: t.puzzles.title },
              kind === 'streak' ? { href: '/storm', label: t.puzzleRuns.storm } : { href: '/streak', label: t.puzzleRuns.streak },
              { href: '/racer', label: t.racer.title },
            ]}
            note={
              loaded &&
              !user && (
                <p class="ligungi-drill__login">
                  <a href="/login">{t.puzzleRuns.loginToSave}</a>
                </p>
              )
            }
          />
        </SideCard>
      }
      under={
        over && state.played.length > 0 ? (
          <section class="ligungi-card ligungi-run__played">
            <h2>{t.puzzleRuns.played}</h2>
            <ul>
              {state.played.map(({ entry: played, outcome }, i) => (
                <li key={i}>
                  <a href={`/puzzles/${played.puzzle.id}`} class={`is-${outcome}`} aria-label={`${t.puzzleRuns.result[outcome]}: ${played.puzzle.id}`}>
                    <MiniBoard position={played.start} orientation={played.info.color} />
                    <span data-icon={outcome === 'won' ? icons.Checkmark : outcome === 'lost' ? icons.X : icons.JumpNext}>{t.puzzleRuns.result[outcome]}</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null
      }
    />
  );
};
