// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { MODES, opposite, parseMove, type Color, type Mode } from '@ligungi/engine';
import { type DailyPuzzle, type GameView, type PuzzleAttemptResult, type PuzzleView } from '@ligungi/protocol';
import { PUZZLE_THEMES, type PuzzleSource, type PuzzleTheme } from '@ligungi/content';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useNotice } from '../blind/notice.ts';
import { LoadError } from '../components/LoadError.tsx';
import { api, ApiError } from '../core/api.ts';
import { RoundLayout, type RoundPlayer } from '../game/RoundLayout.tsx';
import { Field, Select } from '../components/ui.tsx';
import { SideBlock, SideCard, SideHead, SideLinks, SideProgress, SideTask } from '../components/SideCard.tsx';
import { PuzzleVoteButtons } from '../puzzles/PuzzleVoteButtons.tsx';
import { RankingInvite } from '../puzzles/RankingInvite.tsx';
import { errorText, playerName, useT } from '../i18n/index.ts';
import { icons } from '../icons.ts';
import { addLocalDailyDay, dailyDayOf, utcToday } from '../puzzles/dailyDays.ts';
import { lastRefusal, sendDailySolved, sendTry, type TryOutcome } from '../puzzles/pendingTries.ts';
import { readLocalSolved, useSolvedPuzzles } from '../puzzles/puzzleProgress.ts';
import { puzzleGoal, puzzleTask } from '../puzzles/puzzleGoal.ts';
import { usePuzzleEntries, usePuzzleSolver, type PuzzleEntry } from '../puzzles/puzzleSolver.ts';
import { navigate, useLocation } from '../core/router.ts';
import { session } from '../core/session.ts';
import { playSound } from '../sound.ts';
import { holiday } from '../holiday/holiday.ts';
import { useHolidays } from '../holiday/useHolidays.ts';
import { useStore } from '../core/store.ts';

const WRONG_DELAY_MS = 900;

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** Theme and mode filters, kept in the address so a filtered run can be shared and survives a reload. */
const readFilter = (search: string): { theme: PuzzleTheme | null; mode: Mode | null } => {
  const params = new URLSearchParams(search);
  return {
    theme: PUZZLE_THEMES.find((value) => value === params.get('theme')) ?? null,
    mode: MODES.find((value) => value === params.get('mode')) ?? null,
  };
};

const filterQuery = (filter: { theme: PuzzleTheme | null; mode: Mode | null }): string => {
  const params = new URLSearchParams();
  if (filter.theme) params.set('theme', filter.theme);
  if (filter.mode) params.set('mode', filter.mode);
  const query = params.toString();
  return query ? `?${query}` : '';
};

/**
 * The game a puzzle comes from, linked at the move it starts from, with its players' names once they load. Shown only
 * once the puzzle is over: the game goes on with the solution.
 */
const SourceGame = ({ source }: { source: PuzzleSource }) => {
  const t = useT();
  const [players, setPlayers] = useState<GameView['players'] | null>(null);
  useEffect(() => {
    let current = true;
    setPlayers(null);
    api
      .get<GameView>(`/api/games/${source.game}`)
      .then((game) => current && setPlayers(game.players))
      .catch(() => current && setPlayers(null));
    return () => {
      current = false;
    };
  }, [source.game]);
  const href = `/${source.game}#${source.ply}`;
  return (
    <p class="ligungi-drill__intro">
      {players ? (
        t.puzzles.fromGame(<a href={href}>{`${playerName(t, players.white)} × ${playerName(t, players.black)}`}</a>)
      ) : (
        <a href={href}>{t.puzzles.sourceGame}</a>
      )}
    </p>
  );
};

/**
 * Puzzles: mates (won by force in a number of moves), material wins and defenses against a mate, with a rating. The first
 * try at a puzzle counts: solved without a wrong move or a look at the solution wins, anything else loses. Mates accept
 * any other move that wins by force as fast, and defenses any move that stops the mate; material puzzles take only the
 * stored line.
 */
export const PuzzlesPage = ({ id, daily = false }: { id?: string; daily?: boolean }) => {
  const t = useT();
  const { user, loaded } = useStore(session);
  const { search } = useLocation();
  const filter = readFilter(search);
  const collection = usePuzzleEntries();
  const entries = collection.data?.list ?? null;
  const [dailyPuzzle, setDailyPuzzle] = useState<DailyPuzzle | null>(null);
  const [view, setView] = useState<PuzzleView | null>(null);
  /** Why there is no puzzle to show: every one is solved, or the request failed. */
  const [problem, setProblem] = useState<'allSolved' | { readonly text: string } | null>(null);
  const [asked, setAsked] = useState(0);
  const [notice, setMessage] = useNotice();
  const message = notice?.text ?? null;
  const [failed, setFailed] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [result, setResult] = useState<PuzzleAttemptResult | null>(null);
  const [flipped, setFlipped] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refusal = useStore(lastRefusal);
  /** The refusals already known when the try in progress began: they are not about it. */
  const [oldRefusals, setOldRefusals] = useState(0);
  /** What the try in progress already sent: after a loss only the win that solves the puzzle follows, after a win nothing. */
  const sent = useRef<'nothing' | 'loss' | 'win'>('nothing');
  /** The account the lost try went to: it can still be loading when the wrong move is made. */
  const lossAccount = useRef<string | null>(null);
  /** Counts the tries begun, so an answer that comes late is not shown on another try or another puzzle. */
  const tryNumber = useRef(0);
  /** The puzzle whose solution was shown: solving it again afterwards does not make it solved. */
  const peeked = useRef<string | null>(null);
  const solver = usePuzzleSolver({
    onCorrect: (finished, moves) => {
      if (!finished) return setMessage(t.puzzles.correct);
      setMessage(failed ? t.puzzles.solvedAfterFail : t.puzzles.solved);
      playSound('victory');
      report(moves);
      if (peeked.current !== current?.puzzle.id) solvedDaily(moves);
    },
    onWrong: () => {
      const kind = current?.info.kind;
      setMessage(kind === 'mate' ? t.puzzles.wrongMate : kind === 'defense' ? t.puzzles.wrongDefense : t.puzzles.wrong);
      setFailed(true);
      playSound('error');
      report(null);
      timer.current = setTimeout(solver.retry, WRONG_DELAY_MS);
    },
  });
  const local = solver.local;
  const christmas = useHolidays(useStore(holiday) !== null)?.puzzles.some((puzzle) => puzzle.id !== null && puzzle.id === id) ?? false;

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const refuse = (error: unknown) => {
    if (error instanceof ApiError && error.code === 'noPuzzleLeft') return setProblem('allSolved');
    setProblem({ text: (error as Error).message });
  };

  useEffect(() => {
    if (!daily) return;
    setProblem(null);
    let live = true;
    api
      .get<DailyPuzzle>('/api/puzzles/daily')
      .then((next) => live && setDailyPuzzle(next))
      .catch((error: unknown) => live && refuse(error));
    return () => {
      live = false;
    };
  }, [daily, asked]);

  const known = useMemo(() => (entries ? new Set(entries.map((entry) => entry.puzzle.id)) : null), [entries]);
  const { solved, markSolved, unsent } = useSolvedPuzzles(known);
  const currentId = daily ? (dailyPuzzle?.id ?? null) : (id ?? null);
  const current = entries?.find((entry) => entry.puzzle.id === currentId) ?? null;
  const filtered = useMemo(
    () => (entries ?? []).filter((entry) => (!filter.theme || entry.info.themes.includes(filter.theme)) && (!filter.mode || entry.info.mode === filter.mode)),
    [entries, filter.theme, filter.mode],
  );

  // Only the themes with puzzles in the mode picked, and the one picked, so the list never hides its own choice.
  const themes = useMemo(
    () =>
      PUZZLE_THEMES.filter(
        (theme) => theme === filter.theme || entries?.some(({ info }) => info.themes.includes(theme) && (!filter.mode || info.mode === filter.mode)),
      ),
    [entries, filter.theme, filter.mode],
  );

  // On /puzzles, ask for a puzzle near the player's rating and put it in the address, so it can be shared.
  useEffect(() => {
    if (daily || id || !loaded || !entries) return;
    setProblem(null);
    const params = new URLSearchParams(filterQuery(filter).slice(1));
    if (!user) params.set('exclude', readLocalSolved().join(','));
    // Another filter picked meanwhile asks again: only the puzzle of the last one opens.
    let live = true;
    api
      .get<{ id: string }>(`/api/puzzles/next?${params.toString()}`)
      .then((next) => live && navigate(`/puzzles/${next.id}${filterQuery(filter)}`, true))
      .catch((error: unknown) => live && refuse(error));
    return () => {
      live = false;
    };
  }, [daily, id, loaded, user?.id, entries !== null, search, asked]);

  const begin = (entry: PuzzleEntry) => {
    if (timer.current) clearTimeout(timer.current);
    sent.current = 'nothing';
    lossAccount.current = null;
    const number = ++tryNumber.current;
    solver.begin(entry);
    setMessage(null);
    setRevealed(false);
    setFailed(false);
    setResult(null);
    setOldRefusals(lastRefusal.get()?.count ?? 0);
    setView(null);
    api
      .get<PuzzleView>(`/api/puzzles/${entry.puzzle.id}`)
      .then((next) => number === tryNumber.current && setView(next))
      .catch(() => {});
  };
  useEffect(() => {
    if (current) begin(current);
  }, [current?.puzzle.id]);

  /**
   * A try: won, with the moves that solved it, or lost (`null`). Signed in, the first thing sent goes to the rating, once
   * the server has checked the moves, and its answer is the result shown; a win after a wrong move of the same try is
   * sent too, which keeps the puzzle as solved. Without an account, the browser keeps it. Everything goes through the
   * queue of `pendingTries.ts`, in the order it happened, and waits there when it cannot be sent.
   */
  const report = (moves: readonly string[] | null) => {
    if (!current || sent.current === 'win' || (!moves && sent.current === 'loss')) return;
    const puzzleId = current.puzzle.id;
    if (moves && peeked.current === puzzleId) return;
    const lostBefore = sent.current === 'loss';
    sent.current = moves ? 'win' : 'loss';
    if (moves) markSolved(puzzleId);
    if (!user) return;
    const number = tryNumber.current;
    const showAnswer = (outcome: TryOutcome) => {
      if (number !== tryNumber.current || outcome.status !== 'sent' || !outcome.answer) return;
      setResult(outcome.answer);
      // The try moved the puzzle's rating and count too.
      api
        .get<PuzzleView>(`/api/puzzles/${puzzleId}`)
        .then((next) => number === tryNumber.current && setView(next))
        .catch(() => {});
    };
    if (!moves || (lostBefore && lossAccount.current !== user.id)) {
      lossAccount.current = user.id;
      void sendTry(user.id, puzzleId, null).then(showAnswer);
    }
    if (!moves) return;
    const win = sendTry(user.id, puzzleId, moves);
    if (!lostBefore) void win.then(showAnswer);
  };

  /**
   * Today's puzzle of the day counts for the streak however many tries it took; a look at the solution does not. Opened
   * by its own address too: the server keeps the day of an account with the win itself, and a guest's browser needs to
   * know which day the puzzle is of, which may still be on its way.
   */
  const solvedDaily = (moves: readonly string[]) => {
    if (!current) return;
    const { id: puzzleId } = current.puzzle;
    const today = utcToday();
    if (daily) {
      if (dailyPuzzle?.id !== puzzleId) return;
      if (user) void sendDailySolved(user.id, puzzleId, moves, dailyPuzzle.day);
      else if (dailyPuzzle.day === today) addLocalDailyDay(today);
    } else if (!user) {
      void (view ? Promise.resolve(view.daily) : dailyDayOf(puzzleId)).then((day) => {
        if (day === today) addLocalDailyDay(today);
      });
    }
  };

  if (!entries || !current) {
    const missing = Boolean(entries && id);
    const shown = missing ? null : problem;
    const isFiltered = filter.theme !== null || filter.mode !== null;
    return (
      <main class="ligungi-page ligungi-drill-loading">
        <h1>{daily ? t.puzzles.daily : t.puzzles.title}</h1>
        <p>{t.puzzles.intro}</p>
        {collection.error ? (
          <LoadError error={collection.error} onRetry={collection.reload} />
        ) : (
          <p class="ligungi-notice">
            {missing
              ? t.puzzles.notFound
              : shown === null
                ? t.common.loading
                : shown !== 'allSolved'
                  ? shown.text
                  : isFiltered
                    ? errorText(t, 'noPuzzleLeft')
                    : t.puzzles.allSolved}
          </p>
        )}
        {shown === 'allSolved' &&
          (isFiltered ? (
            <a class="button button-empty" href="/puzzles">
              {t.puzzles.clearFilters}
            </a>
          ) : (
            <a class="button button-empty" href="/streak">
              {t.puzzleRuns.streak}
            </a>
          ))}
        {shown !== null && shown !== 'allSolved' && (
          <button type="button" class="button button-empty" onClick={() => setAsked((n) => n + 1)}>
            {t.connection.retry}
          </button>
        )}
      </main>
    );
  }

  const { puzzle, info, start } = current;
  const refused =
    refusal && refusal.count > oldRefusals && refusal.entry.puzzle === puzzle.id && refusal.entry.user === user?.id ? refusal.error.message : null;
  const solverColor: Color = info.color;
  const { replay } = local;
  const position = local.position;
  const { stage, yourTurn, moves } = solver;

  const reveal = () => {
    if (timer.current) clearTimeout(timer.current);
    solver.stop();
    report(null);
    peeked.current = puzzle.id;
    setFailed(true);
    local.reset(
      start,
      puzzle.line.map((text) => parseMove(text)!),
    );
    local.setPly(0);
    setRevealed(true);
    setMessage(t.puzzles.revealed);
  };

  const changeFilter = (next: { theme: PuzzleTheme | null; mode: Mode | null }) => navigate(`/puzzles${filterQuery(next)}`);
  const finished = stage === 'done';
  const solvedHere = filtered.filter((entry) => solved?.has(entry.puzzle.id)).length;
  const task = puzzleTask(t, info);
  const players = {
    [solverColor]: { name: t.common.you },
    [opposite(solverColor)]: { name: t.puzzles.opponent },
  } as Record<Color, RoundPlayer>;

  return (
    <RoundLayout
      training="color"
      board={{ position, movableColor: yourTurn ? solverColor : null, moves, lastMove: local.lastMove, onMove: solver.onMove }}
      orientation={flipped ? opposite(solverColor) : solverColor}
      players={players}
      turn={replay.game.outcome ? null : position.turn}
      positions={replay.positions}
      moves={replay.moves}
      ply={local.ply}
      onPly={local.setPly}
      onFlip={() => setFlipped((f) => !f)}
      {...(finished ? { analysisHref: `/analysis?fen=${encodeURIComponent(puzzle.fen)}&evaluation=off` } : {})}
      myTurn={yourTurn}
      status={message ?? task}
      gameKey={puzzle.id}
      goal={task}
      notice={notice}
      controls={
        <div class="follow-up">
          {finished ? (
            <a class="fbt strong glowing" href={`/puzzles${filterQuery(filter)}`}>
              {t.puzzles.next}
            </a>
          ) : (
            <button type="button" class="fbt" onClick={reveal}>
              {t.puzzles.showSolution}
            </button>
          )}
          <button type="button" class="fbt" onClick={() => begin(current)}>
            {t.puzzles.retry}
          </button>
        </div>
      }
      side={
        <SideCard class="ligungi-drill">
          <SideHead icon={icons.ArcheryTarget} title={daily ? t.puzzles.daily : t.puzzles.title} setup={t.modes[info.mode]} />
          <SideTask
            color={info.color}
            title={puzzleGoal(t, info)}
            {...(finished && view
              ? { detail: `${t.puzzles.details(puzzle.id, view.rating, view.plays)} · ${info.themes.map((theme) => t.puzzles.themes[theme]).join(', ')}` }
              : { detail: t.puzzles.code(puzzle.id) })}
          >
            {solved?.has(puzzle.id) && (
              <p>
                <span class="ligungi-tag">{t.puzzles.solvedTag}</span>
              </p>
            )}
            {message && (
              <p class={`ligungi-drill__feedback${stage === 'wrong' ? ' error' : stage === 'done' && !revealed ? ' ligungi-success' : ''}`} role="status">
                {message}
              </p>
            )}
            {result &&
              (result.counted && !result.easy ? (
                <p class={`ligungi-puzzle__change ${result.change >= 0 ? 'is-up' : 'is-down'}`}>
                  {t.puzzles.ratingChange(signed(result.change), result.rating.rating)}
                </p>
              ) : (
                <p class="ligungi-drill__intro">{result.easy ? t.puzzles.easy : result.timed ? t.puzzles.alreadyTried : t.puzzles.untimed}</p>
              ))}
            {refused ? (
              <p class="ligungi-puzzle__change is-down" role="status">
                {refused}
              </p>
            ) : (
              unsent.some((entry) => entry.puzzle === puzzle.id) && (
                <p class="ligungi-drill__intro" role="status">
                  {t.puzzles.unsent}
                </p>
              )
            )}
            {finished && result && result.invite !== null && <RankingInvite place={result.invite} />}
            {finished && puzzle.source && <SourceGame source={puzzle.source} />}
            {finished && user && view?.id === puzzle.id && view.attempt && <PuzzleVoteButtons key={puzzle.id} id={puzzle.id} saved={view.vote} />}
          </SideTask>
          <SideBlock>
            {!daily && (
              <div class="form3 ligungi-drill__filters">
                <Field label={t.puzzles.theme} htmlFor="puzzle-theme">
                  <Select
                    id="puzzle-theme"
                    value={filter.theme}
                    options={[{ value: null, label: t.puzzles.all }, ...themes.map((value) => ({ value, label: t.puzzles.themes[value] }))]}
                    onChange={(theme) => changeFilter({ ...filter, theme })}
                  />
                </Field>
                <Field label={t.common.mode} htmlFor="puzzle-mode">
                  <Select
                    id="puzzle-mode"
                    value={filter.mode}
                    options={[{ value: null, label: t.puzzles.all }, ...MODES.map((value) => ({ value, label: t.modes[value] }))]}
                    onChange={(mode) => changeFilter({ ...filter, mode })}
                  />
                </Field>
              </div>
            )}
            <SideProgress text={t.puzzles.progress(solvedHere, filtered.length)} value={solvedHere} total={filtered.length} />
          </SideBlock>
          <SideLinks
            links={[
              ...(christmas ? [{ href: '/holidays', label: t.holiday.backToPuzzles }] : []),
              daily ? { href: '/puzzles', label: t.puzzles.title } : { href: '/puzzles/daily', label: t.puzzles.daily },
              ...(user ? [{ href: '/puzzles/dashboard', label: t.puzzles.dashboard }] : []),
              { href: '/ranking/puzzles', label: t.puzzleRanking.link },
              { href: '/streak', label: t.puzzleRuns.streak },
              { href: '/storm', label: t.puzzleRuns.storm },
              { href: '/racer', label: t.racer.title },
            ]}
            note={
              loaded &&
              !user && (
                <p class="ligungi-drill__login">
                  <a href="/login">{t.puzzles.loginToRate}</a>
                </p>
              )
            }
          />
        </SideCard>
      }
    />
  );
};
