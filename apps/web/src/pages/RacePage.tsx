// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { moveToString, opposite, type Color, type Move } from '@ligungi/engine';
import { RACE_TIME_MS, type RaceSelfView, type RaceView } from '@ligungi/protocol';
import { useEffect, useRef, useState } from 'preact/hooks';
import { LoadError } from '../components/LoadError.tsx';
import { api } from '../core/api.ts';
import { RaceTrack } from '../puzzles/RaceTrack.tsx';
import { RoundLayout, type RoundPlayer } from '../game/RoundLayout.tsx';
import { SideBlock, SideCard, SideHead, SideLinks } from '../components/SideCard.tsx';
import { icons } from '../icons.ts';
import { SettingRow, Toggle } from '../components/ui.tsx';
import { discordActivity, inActivity } from '../discord/activity.ts';
import { formatClock, useT } from '../i18n/index.ts';
import { racerName, setShowGhosts, showGhosts } from '../puzzles/racer.ts';
import { navigate } from '../core/router.ts';
import { puzzleTask } from '../puzzles/puzzleGoal.ts';
import { usePuzzleEntries, usePuzzleSolver } from '../puzzles/puzzleSolver.ts';
import { socket } from '../core/socket.ts';
import { playSound } from '../sound.ts';
import { useStore } from '../core/store.ts';
import { useCopy, useTimers } from '../core/hooks.ts';

/** The opponent's reply and the next puzzle come quickly: the clock is running for everyone. */
const ANSWER_DELAY_MS = 250;
const NEXT_DELAY_MS = 250;
const WRONG_DELAY_MS = 500;
/** How long the page may stay ahead of the server, whose answer to a move takes a while, before going back to where it is. */
const AHEAD_MS = 3_000;

type Phase = 'waiting' | 'countdown' | 'racing' | 'over';

/** Start and end of the race on this page's clock (performance.now()), from the server's "in so many ms". */
interface Clock {
  readonly start: number | null;
  readonly end: number | null;
}

/** Where the page is: the puzzle, and the moves already played on it when the page resumes it. */
interface Place {
  readonly index: number;
  readonly moves: readonly string[];
}

const START: Place = { index: 0, moves: [] };

/**
 * A Puzzle Racer race: waiting for players, the countdown, then 90 seconds of puzzles with every racer's score on the
 * track, and the results. The page solves the puzzles locally for a quick answer and sends each move to the server,
 * which checks it and keeps the score. The server's place in the race is the one that counts: a move lost with the
 * connection would otherwise leave the page ahead, with everything after it ignored.
 */
export const RacePage = ({ id }: { id: string }) => {
  const t = useT();
  const r = t.racer;
  const state = useStore(discordActivity);
  const ghostsOn = useStore(showGhosts);
  const [race, setRace] = useState<RaceView | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { copied, copy } = useCopy();
  const collection = usePuzzleEntries();
  const entries = collection.data?.byId ?? null;
  const [place, setPlace] = useState<Place>(START);
  const { index } = place;
  const [skipping, setSkipping] = useState(false);
  const connected = useStore(socket.status) === 'open';
  const [flipped, setFlipped] = useState(false);
  const [, setTick] = useState(0);
  const clock = useRef<Clock>({ start: null, end: null });
  const { later } = useTimers();

  const instanceId = state.status === 'ready' ? state.instanceId : null;

  /** The connection the last move went on: what the server says on a later one already counts every move that arrived. */
  const sentOn = useRef<number | null>(null);
  const you = useRef<RaceSelfView | null>(null);
  /** Goes to where the server has the player, unless the page is already there. */
  const resync = () => {
    const at = you.current;
    if (!at || (at.index === placeRef.current.index && at.moves.join() === playedRef.current().join())) return;
    setSkipping(false);
    setPlace({ index: at.index, moves: at.moves });
  };

  const receive = (view: RaceView) => {
    const now = performance.now();
    clock.current = { start: view.startsIn === null ? null : now + view.startsIn, end: view.endsIn === null ? null : now + view.endsIn };
    you.current = view.you;
    setRace(view);
    if (sentOn.current !== socket.connection) resync();
  };

  // Follows the race, and joins it on arrival while it can still be joined.
  useEffect(() => {
    let live = true;
    setRace(null);
    setPlace(START);
    setSkipping(false);
    sentOn.current = null;
    you.current = null;
    const unsubscribe = socket.subscribe(`race:${id}`);
    const off = socket.on((message) => {
      if (message.t === 'race' && message.race.id === id) receive(message.race);
    });
    api
      .get<RaceView>(`/api/racer/${id}`)
      .then((view) => {
        if (!live) return;
        receive(view);
        if (view.you || view.status === 'racing' || view.status === 'finished') return;
        api.post(`/api/racer/${id}/join`, view.kind === 'call' && instanceId ? { instanceId } : {}).catch((err: Error) => live && setError(err.message));
      })
      .catch(() => live && setMissing(true));
    return () => {
      live = false;
      unsubscribe();
      off();
    };
  }, [id]);

  const now = performance.now();
  const { start, end } = clock.current;
  const phase: Phase =
    !race || race.status === 'waiting'
      ? 'waiting'
      : race.status === 'finished' || (end !== null && now >= end)
        ? 'over'
        : start !== null && now < start
          ? 'countdown'
          : 'racing';

  // The countdown, the clock and the ghosts move on their own.
  useEffect(() => {
    if (phase !== 'countdown' && phase !== 'racing') return;
    const timer = setInterval(() => setTick((n) => n + 1), 100);
    return () => clearInterval(timer);
  }, [phase]);

  // Moves on from `from` only if the page is still there: the server may have taken it elsewhere already.
  const placeRef = useRef(place);
  placeRef.current = place;
  const next = (from: Place) => setPlace((current) => (current === from ? { index: from.index + 1, moves: [] } : current));
  // How each puzzle ended, for the screen reader mode; tied to the puzzle so the next one does not read it again.
  const [outcome, setOutcome] = useState<{ readonly index: number; readonly right: boolean } | null>(null);
  const solver = usePuzzleSolver(
    {
      onCorrect: (finished) => {
        const from = placeRef.current;
        if (!finished) return;
        setOutcome({ index: from.index, right: true });
        later(() => next(from), NEXT_DELAY_MS);
      },
      onWrong: () => {
        const from = placeRef.current;
        setOutcome({ index: from.index, right: false });
        playSound('error');
        later(() => next(from), WRONG_DELAY_MS);
      },
    },
    ANSWER_DELAY_MS,
  );

  const playedRef = useRef(solver.played);
  playedRef.current = solver.played;

  // The server moves on as soon as a puzzle is decided, while the page first shows its last move. Catching up is left
  // until that pause is over, so it only matters when the page fell behind.
  const serverIndex = race?.you?.index ?? 0;
  useEffect(() => {
    if (serverIndex <= index) return;
    const timer = setTimeout(resync, WRONG_DELAY_MS + 100);
    return () => clearTimeout(timer);
  }, [serverIndex, index]);
  // Not timed by the puzzle the page is on: a player who keeps solving would never be taken back.
  const ahead = race?.you != null && index > serverIndex;
  useEffect(() => {
    if (!ahead || !connected) return;
    const timer = setTimeout(resync, AHEAD_MS);
    return () => clearTimeout(timer);
  }, [ahead, connected, serverIndex]);

  const puzzles = race?.puzzles ?? null;
  const entry = puzzles && entries ? entries.get(puzzles[index] ?? '') : undefined;
  useEffect(() => {
    if (entry && phase !== 'over') solver.begin(entry, place.moves);
  }, [entry?.puzzle.id, place]);
  useEffect(() => {
    if (phase === 'over') {
      solver.stop();
      playSound('notify');
    }
  }, [phase === 'over']);

  const go = async (path: string, body?: unknown) => {
    setBusy(true);
    setError(null);
    try {
      const { id: next } = await api.post<{ id: string }>(path, body);
      navigate(`/racer/${next}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const again = () => {
    if (!race) return;
    if (race.kind === 'call' && instanceId) return void go('/api/activity/race', { instanceId });
    void go(race.kind === 'public' ? '/api/racer/public' : '/api/racer');
  };
  const startRace = async () => {
    setError(null);
    try {
      await api.post(`/api/racer/${id}/start`);
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const link = typeof window === 'undefined' ? '' : `${window.location.origin}/racer/${id}`;

  if (missing) {
    return (
      <main class="ligungi-page ligungi-racer">
        <section class="ligungi-card ligungi-racer__card">
          <h1>{r.title}</h1>
          <p class="error">{r.notFound}</p>
          <p>
            <a href="/racer">{r.newRace}</a>
          </p>
        </section>
      </main>
    );
  }

  const ghosts = race && ghostsOn ? race.ghosts : [];
  const elapsed = start === null ? 0 : Math.min(RACE_TIME_MS, Math.max(0, now - start));
  const track = race && <RaceTrack players={race.players} ghosts={ghosts} elapsed={phase === 'over' ? RACE_TIME_MS : elapsed} over={phase === 'over'} />;
  const ghostSwitch = race && race.ghosts.length > 0 && (
    <SettingRow title={r.ghosts} help={r.ghostsHelp} htmlFor="race-ghosts">
      <Toggle id="race-ghosts" checked={ghostsOn} onChange={setShowGhosts} label={r.ghosts} />
    </SettingRow>
  );
  const errorLine = error && (
    <p class="error" role="alert">
      {error}
    </p>
  );

  // Before the start, and for whoever only watches: no board, just the players.
  if (!race || phase === 'waiting' || !race.you || !entry) {
    const watching = race && !race.you && (race.status === 'racing' || race.status === 'finished');
    return (
      <main class="ligungi-page ligungi-racer">
        <section class="ligungi-card ligungi-racer__card">
          <h1>{r.title}</h1>
          {!race && <p class="ligungi-notice">{t.common.loading}</p>}
          {race?.you && collection.error && <LoadError error={collection.error} onRetry={collection.reload} />}
          {race && phase === 'waiting' && <p class="ligungi-racer__intro">{race.owner ? r.waitingOwner : r.waitingOthers}</p>}
          {race && phase === 'countdown' && start !== null && (
            <p class="ligungi-race__countdown" role="timer">
              {r.startsIn(Math.ceil((start - now) / 1000))}
            </p>
          )}
          {watching && <p class="ligungi-notice">{r.watching}</p>}
          {race?.kind === 'friends' && phase === 'waiting' && !inActivity && (
            <div class="copy-me">
              <input
                class="copy-me__target"
                readOnly
                spellcheck={false}
                aria-label={r.linkLabel}
                value={link}
                onFocus={(e) => (e.target as HTMLInputElement).select()}
              />
              <button type="button" class="copy-me__button button" onClick={() => void copy(link)}>
                {copied ? r.copied : r.copy}
              </button>
            </div>
          )}
          {race?.owner && phase === 'waiting' && (
            <button type="button" class="button ligungi-button-good ligungi-racer__start" onClick={() => void startRace()}>
              {r.start}
            </button>
          )}
          {errorLine}
          {track}
          {ghostSwitch}
          {phase === 'over' && (
            <button type="button" class="button" disabled={busy} onClick={again}>
              {r.newRace}
            </button>
          )}
        </section>
      </main>
    );
  }

  const { you: mine } = race;
  const over = phase === 'over';
  const racing = phase === 'racing';
  const left = end === null ? RACE_TIME_MS : Math.max(0, end - now);
  const { info } = entry;
  const solverColor: Color = info.color;
  const { local } = solver;
  const task = puzzleTask(t, info);
  const players = {
    [solverColor]: { name: t.common.you },
    [opposite(solverColor)]: { name: t.puzzles.opponent },
  } as Record<Color, RoundPlayer>;
  const ranked = [...race.players].sort((a, b) => b.score - a.score);
  const leader = ranked[0];
  const winner = over && leader && leader.score > 0 ? (leader.me ? r.youWon : r.winner(racerName(t, leader))) : null;
  const status = over ? (winner ?? r.over) : phase === 'countdown' && start !== null ? r.startsIn(Math.ceil((start - now) / 1000)) : task;
  // Skipping right after a wrong move would do nothing: the server is on the next puzzle already.
  const canSkip = racing && connected && !skipping && !mine.skipUsed && (solver.stage === 'solving' || solver.stage === 'answering');

  const onMove = (move: Move) => {
    // Without a connection the move would count only here.
    if (!racing || !socket.send({ t: 'raceMove', race: id, puzzle: index, move: moveToString(move) })) return;
    sentOn.current = socket.connection;
    solver.onMove(move);
  };
  const skip = () => {
    if (!canSkip || !socket.send({ t: 'raceSkip', race: id, puzzle: index })) return;
    sentOn.current = socket.connection;
    setSkipping(true);
    next(place);
  };

  return (
    <RoundLayout
      training="color"
      board={{
        position: local.position,
        movableColor: racing && connected && solver.yourTurn ? solverColor : null,
        moves: racing && connected ? solver.moves : [],
        lastMove: local.lastMove,
        onMove,
      }}
      orientation={flipped ? opposite(solverColor) : solverColor}
      players={players}
      turn={racing ? local.position.turn : null}
      positions={local.replay.positions}
      moves={local.replay.moves}
      ply={local.ply}
      onPly={local.setPly}
      onFlip={() => setFlipped((f) => !f)}
      myTurn={racing && solver.yourTurn}
      status={status}
      gameKey={entry.puzzle.id}
      goal={racing ? task : null}
      notice={outcome?.index === index ? (outcome.right ? t.blind.right : t.blind.wrong) : null}
      result={over ? `${status} ${r.score}: ${mine.score}.` : null}
      timeInfo={`${t.puzzleRuns.timeLeft}: ${formatClock(left)}. ${r.score}: ${mine.score}. ${t.puzzleRuns.combo}: ${mine.combo}. ${r.players}: ${ranked
        .map((player) => `${player.me ? t.common.you : racerName(t, player)} ${player.score}`)
        .join(', ')}.`}
      controls={
        <div class="follow-up">
          {over ? (
            <button type="button" class="fbt strong glowing" disabled={busy} onClick={again}>
              {r.again}
            </button>
          ) : (
            <button type="button" class="fbt" disabled={!canSkip} title={mine.skipUsed ? t.puzzleRuns.skipUsed : undefined} onClick={skip}>
              {t.puzzleRuns.skip}
            </button>
          )}
        </div>
      }
      side={
        <SideCard class="ligungi-run ligungi-race">
          <SideHead icon={icons.CheckeredFlag} title={r.title} setup={t.modes[info.mode]} />
          {phase === 'countdown' && start !== null ? (
            <SideBlock>
              <p class="ligungi-race__countdown" role="timer">
                {r.startsIn(Math.ceil((start - now) / 1000))}
              </p>
            </SideBlock>
          ) : (
            <SideBlock class="ligungi-run__clock">
              <span class={`ligungi-run__time${left < 15_000 && !over ? ' is-low' : ''}`} role="timer" aria-label={t.puzzleRuns.timeLeft}>
                {formatClock(left)}
              </span>
              <span class="ligungi-run__bar" aria-hidden="true">
                <span style={{ width: `${(left / RACE_TIME_MS) * 100}%` }} />
              </span>
            </SideBlock>
          )}
          <SideBlock>
            <p class="ligungi-run__score">
              <strong>{mine.score}</strong>
              <span>{r.score}</span>
            </p>
            {!over && (
              <p class="ligungi-race__combo">
                {t.puzzleRuns.combo} <strong>{mine.combo}</strong>
              </p>
            )}
            {over && (
              <div class="ligungi-run__summary" role="status">
                <p class="ligungi-run__over">{r.over}</p>
                {winner && <p class="ligungi-success">{winner}</p>}
              </div>
            )}
            {errorLine}
          </SideBlock>
          {track && (
            <SideBlock>
              {track}
              {ghostSwitch}
            </SideBlock>
          )}
          <SideLinks
            links={[
              { href: '/racer', label: r.title },
              { href: '/puzzles', label: t.puzzles.title },
            ]}
          />
        </SideCard>
      }
    />
  );
};
