// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Shape } from '@ligungi/board';
import { applyMove, positionOptionsOf, legalMoves, moveToString, opposite, type Color, type Move, type Position } from '@ligungi/engine';
import { DAY_MS, EXTRA_TIME_SECONDS, isByoyomi, queueLeft, type GameView } from '@ligungi/protocol';
import type { ComponentChildren } from 'preact';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { usePresence } from '../presence.ts';
import { turnNotice } from '../game/challenges.ts';
import { Crosstable } from '../game/Crosstable.tsx';
import { RoundLayout, type RoundPlayer } from '../game/RoundLayout.tsx';
import { getT, outcomeText, pieceNamesFor, playerName, useT } from '../i18n/index.ts';
import { moveText, useMoveText } from '../game/notation.ts';
import { notify } from '../notify.ts';
import { prefs } from '../prefs/prefs.ts';
import { replayGame } from '../game/replay.ts';
import { canDeclareWithPlacement, placementsFor } from '../game/doneNext.ts';
import { socket } from '../core/socket.ts';
import { playSound, playTurnSound, TURN_SOUND_DELAY_MS } from '../sound.ts';
import { moveSound } from '../blind/speech.ts';
import { useStore } from '../core/store.ts';
import { notFound } from '../core/api.ts';
import { LoadError } from '../components/LoadError.tsx';
import { GameControls, gameCommands, type Declined } from './game/GameControls.tsx';
import { GameChat, openChat } from './game/GameChat.tsx';
import { GameInfo, GameResult, useResultAbove } from './game/GameInfo.tsx';
import { DraftPremoveHint } from './game/DraftPremoveHint.tsx';
import { MoveQueue, movePlan, planNext, queueWithDone } from './game/MoveQueue.tsx';
import { useMoveQueue } from './game/useMoveQueue.ts';
import { useGameChat } from './game/useGameChat.ts';
import { useGameSocket } from './game/useGameSocket.ts';
import { useOutgoingMove } from './game/useOutgoingMove.ts';
import { usePageSignals } from './game/usePageSignals.ts';

/**
 * The board keeps an option until it is given another, so leaving the draft plan passes no marks rather than leaving
 * the planned squares marked.
 */
const NO_SHAPES: readonly Shape[] = [];

/** `tv`: the channel list, shown above the game details when the game is watched on a TV channel. */
export const GamePage = ({ id, tv }: { id: string; tv?: ComponentChildren }) => {
  const t = useT();
  const [notice, setNotice] = useState<string | null>(null);
  const [ply, setPly] = useState<number | null>(null);
  const [flipped, setFlipped] = useState(false);
  /** A move made on the board that waits for Confirm (the move confirmation preference). */
  const [pending, setPending] = useState<Move | null>(null);
  const { confirmMove, premoves } = useStore(prefs);
  const resultAbove = useResultAbove();
  const listedMove = useMoveText();
  const [confirming, setConfirming] = useState<'resign' | 'draw' | null>(null);
  const previous = useRef<(Pick<GameView, 'status' | 'drawOffer' | 'takebackOffer' | 'rematchOffer'> & { plies: number }) | null>(null);
  /** `/<id>#<ply>` opens the game at that move, as a puzzle's link to the game it came from does: read once per game. */
  const fromHash = useRef(true);
  /** The opponent turned down the viewer's offer: said once, until the next move or offer. */
  const [declined, setDeclined] = useState<Declined | null>(null);
  const { view, receivedAt, error, reload, spectators } = useGameSocket(id, setNotice);
  const outgoing = useOutgoingMove(view);
  const { chat, setChat, addLine, unread, markSeen } = useGameChat(id, view?.you ?? null);

  useEffect(() => {
    setPly(null);
    setDropped(0);
    setDeclined(null);
    previous.current = null;
    fromHash.current = true;
  }, [id]);

  useEffect(() => {
    if (!view || view.id !== id || !fromHash.current) return;
    fromHash.current = false;
    const match = /^#(\d+)$/.exec(location.hash);
    const at = match ? Number(match[1]) : null;
    if (at !== null && at < view.moves.length) setPly(at);
  }, [view]);

  // Keyed on the last move too: after a takeback the list can come back with the same length but other moves.
  const replay = useMemo(
    () => (view ? replayGame(view.mode, view.firstPlayer, positionOptionsOf(view), view.moves) : null),
    [view?.id, view?.moves.length, view?.moves[view.moves.length - 1]],
  );

  const moveQueue = useMoveQueue(view, replay);
  const queued = moveQueue.moves;
  /** How many of the viewer's queued moves were just dropped, no longer possible: said until the next move. */
  const [dropped, setDropped] = useState(0);
  const planned = useRef<{ readonly moves: readonly string[]; readonly ply: number } | null>(null);

  useEffect(() => {
    if (!view || !replay) return;
    const before = previous.current;
    previous.current = {
      plies: view.moves.length,
      status: view.status,
      drawOffer: view.drawOffer,
      takebackOffer: view.takebackOffer,
      rematchOffer: view.rematchOffer,
    };
    if (!before) {
      if (view.status === 'started' && view.moves.length === 0) playSound('notify');
      return;
    }
    // An offer of ours that vanished with no move and no result was declined (a move by the opponent also clears a
    // draw offer, as on lichess, and needs no message).
    const me = view.you;
    if (me) {
      const samePly = view.moves.length === before.plies;
      if (before.drawOffer === me && !view.drawOffer && samePly && view.status === 'started') setDeclined('draw');
      else if (before.takebackOffer === me && !view.takebackOffer && samePly && view.status === 'started') setDeclined('takeback');
      else if (before.rematchOffer === me && !view.rematchOffer && !view.rematchId) setDeclined('rematch');
      else if (view.drawOffer === me || view.takebackOffer === me || view.rematchOffer === me || !samePly) setDeclined(null);
    }
    if (view.moves.length < before.plies) {
      // A takeback: a browsed move may be gone.
      setPly(null);
    }
    if (view.moves.length > before.plies) {
      const last = replay.moves[replay.moves.length - 1];
      const played = replay.positions[replay.moves.length - 1];
      // A premove comes together with the move it answers: both are heard, one after the other.
      const from = Math.max(before.plies, replay.moves.length - 2);
      replay.moves.slice(from).forEach((move, i) => {
        const at = replay.positions[from + i];
        if (!at) return;
        const sound = () => moveSound(me ? 'online' : 'watching', at, move, !me ? 'other' : at.turn === me ? 'self' : 'opponent');
        if (i === 0) sound();
        else setTimeout(sound, TURN_SOUND_DELAY_MS);
      });
      if (played && me && played.turn !== me && view.status === 'started' && !view.blindReady && replay.game.position.turn === me) {
        if (replay.moves.length - from > 1) setTimeout(playTurnSound, TURN_SOUND_DELAY_MS);
        else playTurnSound();
      }
      setNotice(null);
      // A correspondence game is announced by the `turns` message, on whatever page the player is.
      if (last && played && me && view.status === 'started' && view.daysPerMove === null && replay.game.position.turn === me) {
        const { notation, pieceNames } = prefs.get();
        const t = getT();
        const text = moveText(notation, played, last, t, pieceNamesFor(t, pieceNames));
        notify(turnNotice(view, me, getT().notify.lastMove(text)));
      }
    }
    if (before.status === 'started' && view.status !== 'started') {
      const winner = view.outcome?.winner;
      if (!view.you || view.status === 'aborted') playSound('notify');
      else if (winner === undefined || winner === null) playSound('draw');
      else playSound(winner === view.you ? 'victory' : 'defeat');
    }
  }, [view, replay]);

  useEffect(() => {
    const before = planned.current;
    planned.current = view && replay ? { moves: queued, ply: view.moves.length } : null;
    if (!before || !view || !replay || view.moves.length === before.ply) return;
    // What a takeback, the end of the draft or the end of the game empties was not dropped for being impossible.
    const goesOn = view.status === 'started' && view.moves.length > before.ply && replay.positions[before.ply]?.phase === replay.game.position.phase;
    const played = view.moves.slice(before.ply).filter((_, i) => replay.positions[before.ply + i]?.turn === view.you);
    setDropped(goesOn ? Math.max(0, queueLeft(before.moves, played).length - queued.length) : 0);
  }, [view, replay, queued]);

  const live = ply === null;
  const you = view?.you ?? null;
  const position = replay ? (live ? replay.game.position : (replay.positions[ply] ?? replay.game.position)) : null;
  // A blind draft being built: nobody has a turn, each player builds their own army in the queue.
  const blindBuilding = Boolean(view?.blindReady);
  const current = live && view?.status === 'started' ? (replay?.game.position ?? null) : null;
  const drafting = Boolean(current && you && current.phase === 'draft' && !current.draftDone[you]);
  const inPlay = Boolean(current && you && current.phase === 'play');
  // While the viewer can queue moves, which the server keeps and plays.
  const planning = drafting || inPlay;
  // Queued just as the turn came: the server plays it on arrival.
  const arriving = useMemo(
    () => (current && you && planning && !blindBuilding && current.turn === you ? (movePlan(current, queued.slice(0, 1), you).moves[0] ?? null) : null),
    [current, you, planning, blindBuilding, queued],
  );
  const myTurn = Boolean(view && you && view.status === 'started' && position?.turn === you && live && !blindBuilding && !outgoing.move && !arriving);
  // A move waiting for Confirm, or for the server, is shown played, and the board waits for the answer.
  const shownMove = pending ?? (live ? (outgoing.move ?? arriving) : null);
  const shownPosition = useMemo(() => (position && shownMove ? applyMove(position, shownMove) : position), [position, shownMove]);
  usePresence(
    view && {
      kind: 'game',
      mode: view.mode,
      status: view.status,
      role: you ? 'player' : 'spectator',
      ...(you ? { color: you } : {}),
      // Anonymous players have no name to show.
      white: view.players.white.user ? view.players.white.name : '',
      black: view.players.black.user ? view.players.black.name : '',
      rated: String(view.rated),
      correspondence: String(view.daysPerMove !== null),
    },
  );

  const moves = useMemo(() => (replay && myTurn ? legalMoves(replay.game.position) : []), [replay, myTurn]);
  // A draft where done comes with the last placement: the player asks for it before placing their last piece.
  const [doneNext, setDoneNext] = useState(false);
  useEffect(() => setDoneNext(false), [view?.id, view?.moves.length]);
  const armable = replay !== null && canDeclareWithPlacement(replay.game.position, moves);
  const boardMoves = useMemo(() => (replay ? placementsFor(replay.game.position, moves, doneNext && armable) : moves), [replay, moves, doneNext, armable]);
  // The viewer plans several moves on the board: a blind draft being built or, on the opponent's turn, a correspondence
  // draft and, for who turned it on, any game with a clock. The others premove one at a time.
  const byDays = view !== null && view.daysPerMove !== null;
  const several = queued.length > 1 || (drafting && byDays) || (premoves === 'several' && !byDays);
  const queuing = planning && (blindBuilding || (several && current?.turn !== you));
  const plan = useMemo(() => (queuing && current && you ? movePlan(current, queued, you) : null), [queuing, current, queued, you]);
  const planMoves = useMemo(() => (plan ? planNext(plan) : []), [plan]);
  const planShapes = useMemo(
    (): readonly Shape[] =>
      plan?.moves.flatMap((m): Shape[] =>
        m.kind === 'drop'
          ? [{ kind: 'square', square: m.to, color: 'blue' }]
          : m.kind === 'move'
            ? [{ kind: 'arrow', from: m.from, to: m.to, color: 'blue' }]
            : [],
      ) ?? NO_SHAPES,
    [plan],
  );
  const sendQueue = useCallback(
    (moves: readonly Move[]) => {
      if (view && !moveQueue.send(view, moves)) setNotice(getT().offline);
    },
    [view],
  );
  const premoveMoves = useMemo(() => {
    if (!current || !you || current.turn === you || premoves === 'off') return [];
    if (queuing || !planning) return [];
    return placementsFor(current, legalMoves({ ...current, turn: you }), false).filter((move) => move.kind !== 'done');
  }, [current, you, queuing, planning, premoves]);
  const premove = useMemo(
    () => (current && you && planning && !queuing && current.turn !== you ? (movePlan(current, queued, you).moves[0] ?? null) : null),
    [current, you, planning, queuing, queued],
  );
  const planBoardMoves = useMemo(() => (plan ? placementsFor(plan.position, planMoves, false).filter((m) => m.kind !== 'done') : []), [plan, planMoves]);
  const queueNext = useCallback((move: Move) => plan && sendQueue([...plan.moves, move]), [plan, sendQueue]);
  const queueOne = useCallback((move: Move | null) => sendQueue(move ? [move] : []), [sendQueue]);

  // The player's own turn in a live rated game: the page's fair play signals count it, for the moderators. Correspondence
  // games are left for days by design.
  const ownTurn = Boolean(view && you && view.rated && view.daysPerMove === null && view.status === 'started' && replay?.game.position.turn === you);
  const signals = usePageSignals(view?.id ?? null, ownTurn);

  const send = useCallback(
    (move: Move) => {
      if (!view) return;
      signals.beforeMove();
      if (!outgoing.send(view, move)) setNotice(getT().offline);
    },
    [view],
  );
  const sendTyped = useCallback(
    (move: Move) => {
      signals.typed();
      send(move);
    },
    [send],
  );

  const queueTyped = useCallback(
    (move: Move) => {
      signals.typed();
      if (plan) sendQueue([...plan.moves, move]);
    },
    [plan, sendQueue],
  );

  useEffect(() => setConfirming(null), [view?.moves.length, view?.status]);
  useEffect(() => setPending(null), [view?.id, view?.moves.length, view?.status, ply]);

  const askConfirm = Boolean(view) && (confirmMove === 'always' || (confirmMove === 'correspondence' && view?.daysPerMove !== null));
  const onBoardMove = useCallback((move: Move) => (askConfirm ? setPending(move) : send(move)), [askConfirm, send]);
  const confirmPending = useCallback(() => {
    if (pending) send(pending);
    setPending(null);
  }, [pending, send]);

  // Enter confirms and Escape cancels, unless the keys go to a field, a button or a link, which have their own.
  useEffect(() => {
    if (!pending) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, button, a, [contenteditable="true"]')) return;
      if (event.key === 'Enter') {
        event.preventDefault();
        confirmPending();
      } else if (event.key === 'Escape') setPending(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pending, confirmPending]);

  useEffect(() => {
    if (!myTurn) return;
    const original = document.title;
    let flash = false;
    const id = setInterval(() => {
      if (!document.hidden) {
        document.title = original;
        return;
      }
      flash = !flash;
      document.title = flash ? getT().game.titleFlash : original;
    }, 1000);
    return () => {
      clearInterval(id);
      document.title = original;
    };
  }, [myTurn]);

  if (error && !view) {
    return (
      <main class="page-small box box-pad page">
        <h1 class="box__top">{notFound(error) ? t.game.notFound : t.connection.loadFailed}</h1>
        <LoadError error={error} onRetry={reload} />
      </main>
    );
  }
  if (!view || !replay || !position) return <main class="round" />;

  const orientation: Color = flipped ? opposite(you ?? 'white') : (you ?? 'white');
  const lastMove = live ? (replay.moves[replay.moves.length - 1] ?? null) : ply > 0 ? replay.moves[ply - 1]! : null;
  const opponent = you ? opposite(you) : null;
  const started = view.status === 'started';
  const turn = replay.game.position.turn;
  const { action, offer } = gameCommands(view.id);
  const giveTime = view.canGiveTime ? { label: t.game.giveTime(EXTRA_TIME_SECONDS), onClick: () => socket.send({ t: 'moretime', game: view.id }) } : null;
  const doneAvailable = myTurn && position.phase === 'draft' && moves.some((m) => m.kind === 'done');
  const doneNextControl = myTurn && armable ? { armed: doneNext, toggle: () => setDoneNext(!doneNext) } : null;

  const player = (color: Color): RoundPlayer => {
    const p = view.players[color];
    return {
      name: playerName(t, p),
      href: p.user ? `/@/${p.user.name}` : null,
      rating: p.rating,
      provisional: p.provisional,
      ratingDiff: p.ratingDiff,
      online: p.online,
      look: p.look,
      first: view.firstPlayer === color,
      berserk: view.berserk[color],
      ...(you === color && outgoing.late ? { byline: t.game.sendingMove } : {}),
      ...(opponent === color && unread > 0 ? { messages: { count: unread, open: openChat } } : {}),
    };
  };

  // Correspondence: the player to move sees their deadline run; the other one has the full days ahead.
  const correspondenceClock = (color: Color) => {
    const running = started && turn === color;
    const ms = running && view.deadlineIn !== null ? view.deadlineIn : (view.daysPerMove ?? 0) * DAY_MS;
    return { ms, since: receivedAt, running, mine: you === color, giveTime: null };
  };
  const byoyomi = isByoyomi(view.timeControl) ? view.timeControl : null;
  const clocks = view.clock
    ? {
        white: {
          ms: view.clock.white,
          since: receivedAt,
          running: started && view.clock.running === 'white',
          mine: you === 'white',
          giveTime: opponent === 'white' ? giveTime : null,
          byoyomi,
        },
        black: {
          ms: view.clock.black,
          since: receivedAt,
          running: started && view.clock.running === 'black',
          mine: you === 'black',
          giveTime: opponent === 'black' ? giveTime : null,
          byoyomi,
        },
      }
    : view.daysPerMove && started
      ? { white: correspondenceClock('white'), black: correspondenceClock('black') }
      : null;

  const status = !started
    ? outcomeText(t, view.outcome, view.status === 'aborted')
    : blindBuilding
      ? t.game.blind.status
      : t.turnStatus(position.phase === 'draft', turn, myTurn ? 'you' : null);

  const fullText = (at: Position, move: Move) => (({ text, full }) => full ?? text)(listedMove(at, move));
  const pendingText = pending ? fullText(position, pending) : null;
  const controls = (
    <GameControls
      view={view}
      doneAvailable={doneAvailable}
      doneNext={doneNextControl}
      pendingText={pendingText}
      onCancelPending={() => setPending(null)}
      onConfirmPending={confirmPending}
      onDone={() => send({ kind: 'done' })}
      confirming={confirming}
      onConfirming={setConfirming}
      declined={declined}
    />
  );

  const opponentReady = view.blindReady && you ? view.blindReady[opposite(you)] : false;
  // In a game with a clock the panel stays on the player's own turn, so what is under it does not jump at every move, and
  // done is left to the player: queued, it could end the draft before they see the opponent's last placements.
  const byHand = !blindBuilding && view.daysPerMove === null;
  const panelPlan = plan ?? (planning && premoves === 'several' && byHand && you ? movePlan(position, [], you) : null);
  const droppedText = dropped > 0 ? t.game.queue.dropped(dropped) : null;
  const queuePanel = panelPlan ? (
    <MoveQueue
      plan={panelPlan}
      withDone={byHand ? null : queueWithDone(panelPlan, planMoves)}
      onChange={sendQueue}
      steady={byHand}
      dropped={droppedText}
      {...(blindBuilding ? { blind: { opponentReady } } : {})}
    />
  ) : premove && drafting ? (
    <DraftPremoveHint />
  ) : null;
  const premoveText = premove && you ? fullText({ ...replay.game.position, turn: you }, premove) : null;
  const info = <GameInfo view={view} notice={notice ?? droppedText} premove={premoveText} spectators={spectators} chat={chat !== null} />;
  // Between two accounts, their record so far, from the viewer's side when they play; reloaded when the game ends.
  const [whiteUser, blackUser] = [view.players.white.user, view.players.black.user];
  const crosstable =
    whiteUser && blackUser ? (
      <Crosstable a={(you === 'black' ? blackUser : whiteUser).name} b={(you === 'black' ? whiteUser : blackUser).name} version={view.status} />
    ) : null;
  return (
    <RoundLayout
      heading={t.game.heading(playerName(t, view.players.white), playerName(t, view.players.black))}
      training={view.rated ? false : view.you ? true : 'color'}
      board={
        plan && you
          ? {
              // The queued moves are shown played, each one marked, and a move on the board adds one more.
              position: plan.position,
              movableColor: you,
              moves: planBoardMoves,
              lastMove,
              onMove: queueNext,
              shapes: planShapes,
              onUntrusted: signals.untrusted,
            }
          : {
              position: shownPosition ?? position,
              movableColor: live && started && you && !shownMove ? you : null,
              moves: shownMove ? [] : boardMoves,
              lastMove: shownMove ?? lastMove,
              onMove: onBoardMove,
              premoveMoves: shownMove ? [] : premoveMoves,
              premove,
              onPremove: queueOne,
              shapes: NO_SHAPES,
              onUntrusted: signals.untrusted,
            }
      }
      onTypedMove={plan ? queueTyped : sendTyped}
      {...(plan ? { played: replay.game.position } : {})}
      orientation={orientation}
      players={{ white: player('white'), black: player('black') }}
      clocks={clocks}
      turn={started ? turn : null}
      positions={replay.positions}
      moves={replay.moves}
      ply={ply}
      onPly={setPly}
      onFlip={() => setFlipped((f) => !f)}
      analysisHref={`/analysis?game=${view.id}`}
      gameKey={view.id}
      won={view.status === 'ended' && you !== null && view.outcome?.winner === you}
      myTurn={myTurn}
      status={status}
      result={started ? null : outcomeText(t, view.outcome, view.status === 'aborted')}
      notice={
        you && started && view.drawOffer === opponent
          ? t.game.opponentOffersDraw
          : you && started && view.takebackOffer === opponent
            ? t.game.opponentProposesTakeback
            : declined
              ? { draw: t.game.drawDeclined, takeback: t.game.takebackDeclined, rematch: t.game.rematchDeclined }[declined]
              : outgoing.late
                ? t.game.sendingMove
                : droppedText
      }
      {...(you && started
        ? {
            commands: {
              resign: () => action('resign'),
              draw: () => offer('draw', view.drawOffer === opponent ? 'accept' : 'offer'),
              ...(doneNextControl ? { doneNext: doneNextControl } : {}),
            },
          }
        : {})}
      controls={
        <>
          {queuePanel}
          {resultAbove && <GameResult key={view.id} view={view} />}
          {controls}
        </>
      }
      side={info}
      record={crosstable}
      channels={tv}
      chat={
        chat &&
        you && (
          <GameChat
            key={view.id}
            chat={chat}
            you={you}
            names={{ white: view.players.white.name, black: view.players.black.name }}
            onChat={setChat}
            onLine={addLine}
            onSeen={markSeen}
          />
        )
      }
    />
  );
};
