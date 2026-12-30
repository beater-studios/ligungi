// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { toFen, type Color, type Move, type Position } from '@ligungi/engine';
import { byoyomiState, type PlayerLook, type TimeControl } from '@ligungi/protocol';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { formatClock, useT } from '../i18n/index.ts';
import { useMoveText } from './notation.ts';
import { icons } from '../icons.ts';
import { useWordedCheck, type Training } from '../prefs/pieceVisibility.ts';
import { prefs, updatePrefs } from '../prefs/prefs.ts';
import { isTaken, isTyping } from '../core/shortcuts.ts';
import { useStore } from '../core/store.ts';
import { ONE_COLUMN, TWO_COLUMNS, UPRIGHT, useMediaQuery } from '../core/useMediaQuery.ts';
import { playCountdown, playSound, speak } from '../sound.ts';
import { BeginnerHint } from './BeginnerHint.tsx';
import { PlayerEmblem } from '../emblems/Emblem.tsx';
import { PlayerTitle } from '../players/Avatar.tsx';
import { RankName } from '../players/Rank.tsx';
import { BlindPanel, type BlindCommands } from '../blind/BlindPanel.tsx';
import type { Notice } from '../blind/notice.ts';
import { BoardView, type BoardProps } from '../components/BoardView.tsx';
import { KeyboardMove } from './KeyboardMove.tsx';
import { DraftPanel, TowerPanel, TowerStrip } from '../components/Panels.tsx';
import { useTowerTap } from '../prefs/towerTap.ts';
import { withJapanese } from '../components/Japanese.tsx';
import { useDrawing } from './drawing.ts';
import { HolidayCheer } from '../holiday/Cheer.tsx';

export interface RoundPlayer {
  readonly name: string;
  readonly href?: string | null;
  readonly rating?: number | null;
  readonly provisional?: boolean;
  readonly ratingDiff?: number | null;
  readonly online?: boolean;
  readonly first?: boolean;
  /** Went berserk in an Arena game. */
  readonly berserk?: boolean;
  /** Chat messages from this player the viewer has not seen, because the chat is off screen, and how to get to them. */
  readonly messages?: { readonly count: number; readonly open: () => void };
  /** Small text under the name, such as who made a computer opponent. */
  readonly byline?: string;
  /** Their emblem and title; none without an account. */
  readonly look?: PlayerLook | null;
}

export interface RoundClock {
  /** Milliseconds left when `since` was recorded (performance.now()). */
  readonly ms: number;
  readonly since: number;
  readonly running: boolean;
  readonly mine: boolean;
  /** A byo-yomi clock: `ms` is then the time until the flag falls, shown as main time, then the current period. */
  readonly byoyomi?: (TimeControl & { readonly byoyomi: number; readonly periods: number }) | null;
  /** Shown on the opponent's clock when the viewer may give them extra time, as lila's "+" button. */
  readonly giveTime?: { readonly label: string; readonly onClick: () => void } | null;
}

interface RoundLayoutProps {
  /** The screen's name for screen readers, where the side panel has no heading of its own. */
  readonly heading?: string;
  readonly board: BoardProps;
  /** The position really played, when the board shows a plan on top of it (the draft queue): the draft panel counts from it. */
  readonly played?: Position;
  readonly orientation: Color;
  readonly players: Readonly<Record<Color, RoundPlayer>>;
  /** A side may have no clock: against the computer, only the player's runs. */
  readonly clocks?: Readonly<Partial<Record<Color, RoundClock>>> | null;
  readonly turn: Color | null;
  readonly positions: readonly Position[];
  readonly moves: readonly Move[];
  readonly ply: number | null;
  readonly onPly: (ply: number | null) => void;
  readonly onFlip: () => void;
  /** The analysis of what is on the board, with at least one parameter: the side shown is added, so the board does not turn. */
  readonly analysisHref?: string;
  readonly status?: ComponentChildren;
  readonly controls?: ComponentChildren;
  /** The card of the screen (components/SideCard.tsx): beside the board, or under the players with two columns. */
  readonly side?: ComponentChildren;
  /** The players' head to head, which goes with the card. */
  readonly record?: ComponentChildren;
  /** The list of channels, above the card, for a game followed on TV. */
  readonly channels?: ComponentChildren;
  readonly chat?: ComponentChildren;
  readonly under?: ComponentChildren;
  /** The user is to move: highlights their name and clock. */
  readonly myTurn?: boolean;
  /** The hidden pieces training may apply, and how far (not in rated games). */
  readonly training?: Training;
  /** The result once the game is over, announced in the screen reader mode. */
  readonly result?: string | null;
  /** Something to announce in the screen reader mode, such as a draw offer. */
  readonly notice?: string | Notice | null;
  /** Typed commands of the screen reader mode beyond moving. */
  readonly commands?: BlindCommands;
  /** Moves typed in the screen reader mode, when they go somewhere else than the board's (no move confirmation). */
  readonly onTypedMove?: (move: Move) => void;
  /** The task, for the screen reader mode (a puzzle, a practice position). */
  readonly goal?: string | null;
  /** What the screen reader mode answers to `r` without clocks, such as a puzzle run's timer. */
  readonly timeInfo?: string | null;
  /**
   * Tells one game from the next when the page stays (a rematch, the next puzzle), so the screen reader mode starts over
   * instead of reading the change as moves taken back. The start position by default.
   */
  readonly gameKey?: string;
  /** The player won this game: during the holidays, a win that happens here is celebrated. */
  readonly won?: boolean;
}

const LOW_TIME = 20_000;
/**
 * In byo-yomi the warning comes in the last seconds of every period: ten, or half of a shorter period, so a 10 second
 * period does not warn as soon as it starts.
 */
const periodWarning = (byoyomi: number): number => Math.min(10_000, (byoyomi * 1000) / 2);

/**
 * The last seconds of the player's own byo-yomi period: a beep when the warning starts; with the voice, the browser
 * says that second and every one from five down; with the sound set's countdown, every second plays its sound.
 * `spoken` remembers the last second announced, so each is counted once.
 */
const announcePeriod = (period: number, warning: number, spoken: { current: number | null }, locale: string): void => {
  const second = Math.ceil(period / 1000);
  if (period > warning + 1000) {
    spoken.current = null;
    return;
  }
  if (period > warning || second <= 0 || second === spoken.current) return;
  spoken.current = second;
  const first = second === Math.ceil(warning / 1000);
  const count = prefs.get().byoyomiCount;
  if (count === 'voice') {
    if (first || second <= 5) speak(String(second), locale);
  } else if (count === 'sounds') playCountdown(second);
  else if (first) playSound('lowtime');
};

/** `turn`: what to say beside the clock of the side to move, for a viewer who plays; null otherwise. */
export const ClockBox = ({ color, position, clock, turn }: { color: Color; position: 'top' | 'bottom'; clock: RoundClock; turn: string | null }) => {
  const t = useT();
  const [, setTick] = useState(0);
  const warned = useRef(false);
  const spoken = useRef<number | null>(null);
  useEffect(() => {
    if (!clock.running) return;
    const id = setInterval(() => setTick((n) => n + 1), 100);
    return () => clearInterval(id);
  }, [clock.running, clock.since]);
  const left = clock.running ? Math.max(0, clock.ms - (performance.now() - clock.since)) : clock.ms;
  const byoyomi = clock.byoyomi ? byoyomiState(left, clock.byoyomi) : null;
  const inPeriod = byoyomi !== null && byoyomi.main === 0;
  const shown = byoyomi ? (inPeriod ? byoyomi.period : byoyomi.main) : left;
  const warning = clock.byoyomi ? periodWarning(clock.byoyomi.byoyomi) : 0;
  const low = inPeriod ? byoyomi.period <= warning : !byoyomi && left < LOW_TIME;
  if (inPeriod) {
    if (clock.mine && clock.running) announcePeriod(byoyomi.period, warning, spoken, t.locale);
  } else if (!byoyomi) {
    if (clock.mine && clock.running && left < LOW_TIME && !warned.current) {
      warned.current = true;
      playSound('lowtime');
    }
    if (left >= LOW_TIME) warned.current = false;
  }
  const classes = ['rclock', `rclock-${position}`, `rclock-${color}`];
  if (clock.running) classes.push('running');
  if (low) classes.push('emerg');
  if (left <= 0) classes.push('outoftime');
  if (byoyomi) classes.push('ligungi-byoyomi');
  return (
    <div class={classes.join(' ')}>
      <div class={`time${shown >= 3_600_000 ? ' hour' : ''}`}>{formatClock(shown)}</div>
      {/* Shown only where the player rows are too small for it: Discord's minimized window. */}
      {turn && <span class="ligungi-clock__turn">{turn}</span>}
      {byoyomi && clock.byoyomi && byoyomi.periods > 0 && (
        <span class="ligungi-byoyomi__periods" title={t.game.periodsLeft(byoyomi.periods)}>
          {inPeriod ? `×${byoyomi.periods}` : `+${clock.byoyomi.periods > 1 ? `${clock.byoyomi.periods}×` : ''}${clock.byoyomi.byoyomi}s`}
        </span>
      )}
      {clock.giveTime && (
        <button
          type="button"
          class="moretime"
          title={clock.giveTime.label}
          aria-label={clock.giveTime.label}
          data-icon={icons.PlusButton}
          onClick={clock.giveTime.onClick}
        />
      )}
    </div>
  );
};

/** A player row: emblem (or initial) with the color they play, name, rating and first-player mark, with the turn or presence below; the clock shares the row. */
export const UserBox = ({
  player,
  color,
  position,
  myTurn = false,
  inCheck = false,
}: {
  player: RoundPlayer;
  color: Color;
  position: 'top' | 'bottom';
  myTurn?: boolean;
  /** Says that their Marshal is attacked, when the board cannot show it. */
  inCheck?: boolean;
}) => {
  const t = useT();
  const presence = player.online === undefined ? null : player.online ? t.common.online : t.common.offline;
  return (
    <div class={`ruser-${position} ruser ligungi-ruser${myTurn ? ' ligungi-my-turn' : ''}`}>
      {player.look ? (
        <span class="ligungi-emblem-box" role="img" aria-label={t.colors[color]} title={t.colors[color]}>
          <PlayerEmblem name={player.name} look={player.look} size={32} />
          <i class={`ligungi-emblem-box__side ligungi-emblem-box__side--${color}`} />
        </span>
      ) : (
        <span
          class={`ligungi-avatar ligungi-avatar--small ligungi-ruser__color--${color}${player.online ? ' ligungi-avatar--online' : ''}`}
          role="img"
          aria-label={t.colors[color]}
          title={t.colors[color]}
        >
          {player.name.slice(0, 1).toUpperCase()}
        </span>
      )}
      <span class="ligungi-ruser__body">
        <span class="ligungi-ruser__name">
          {player.href ? (
            <a class="ulpt" href={player.href}>
              {player.name}
            </a>
          ) : (
            <name>{player.name}</name>
          )}
          {player.rating !== null && player.rating !== undefined && (
            <rating>
              {player.rating}
              {player.provisional ? '?' : ''}
            </rating>
          )}
          {player.ratingDiff !== null && player.ratingDiff !== undefined && (
            <rating class={player.ratingDiff >= 0 ? 'good' : 'bad'}>{player.ratingDiff >= 0 ? `+${player.ratingDiff}` : player.ratingDiff}</rating>
          )}
          {player.first && (
            <span class="ligungi-first" title={t.common.startsGame}>
              {t.common.firstShort}
            </span>
          )}
        </span>
        <span class="ligungi-ruser__line">
          {inCheck && <strong class="ligungi-in-check">{t.common.inCheck}</strong>}
          <RankName rating={player.rating} provisional={player.provisional} class="ligungi-ruser__status ligungi-ruser__rank" />
          <PlayerTitle look={player.look} />
          {player.byline && <span class="ligungi-ruser__status">{player.byline}</span>}
          {player.berserk && (
            <span class="ligungi-berserk-tag" data-icon={icons.Swords} title={t.arena.berserkTitle}>
              {t.arena.berserkTag}
            </span>
          )}
          {myTurn ? (
            <span class="ligungi-ruser__status ligungi-ruser__status--turn">{t.common.yourTurn}</span>
          ) : (
            presence && !inCheck && <span class="ligungi-ruser__status">{presence}</span>
          )}
        </span>
      </span>
      {player.messages && (
        <button
          type="button"
          class="ligungi-ruser__messages"
          data-icon={icons.BubbleSpeech}
          title={t.chat.unread(player.messages.count)}
          aria-label={t.chat.unread(player.messages.count)}
          onClick={player.messages.open}
        >
          {player.messages.count}
        </button>
      )}
    </div>
  );
};

/** Move list with lila's markup: navigation buttons, then index + moves, two plies per row. */
const MoveTable = ({
  positions,
  moves,
  ply,
  onPly,
  onFlip,
  analysisHref,
  status,
  draw,
}: Pick<RoundLayoutProps, 'positions' | 'moves' | 'ply' | 'onPly' | 'onFlip' | 'analysisHref' | 'status'> & {
  /** The switch for drawing with taps, on touch screens only. */
  readonly draw: { readonly on: boolean; readonly toggle: () => void } | null;
}) => {
  const t = useT();
  const moveText = useMoveText();
  const list = useRef<HTMLElement>(null);
  const oneLine = useMediaQuery(`${ONE_COLUMN}, ${UPRIGHT}`);
  const current = ply ?? moves.length;
  const go = (next: number) => {
    const clamped = Math.max(0, Math.min(moves.length, next));
    onPly(clamped === moves.length ? null : clamped);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTaken(event)) return;
      const keys: Record<string, number> = { ArrowLeft: current - 1, ArrowRight: current + 1, ArrowUp: 0, Home: 0, ArrowDown: moves.length, End: moves.length };
      const next = keys[event.key];
      if (next === undefined) return;
      event.preventDefault();
      go(next);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, moves.length, onPly]);

  useEffect(() => {
    const active = list.current?.querySelector('.a1t') as HTMLElement | null;
    if (!active || !list.current) return;
    list.current.scrollTop = active.offsetTop - list.current.clientHeight / 2;
    list.current.scrollLeft = active.offsetLeft - list.current.clientWidth / 2;
    // Turning the device changes the list between lines and one line, which starts again at the first move.
  }, [current, oneLine]);

  // Kept while only the clocks or the chat change: a long game has hundreds of moves to write.
  const texts = useMemo(() => moves.map((move, index) => moveText(positions[index]!, move)), [moves, positions, moveText]);
  const goLatest = useRef(go);
  goLatest.current = go;
  const rows = useMemo(() => {
    const list = [];
    for (let i = 0; i < texts.length; i += 2) {
      list.push(<qzm key={`i${i}`}>{i / 2 + 1}</qzm>);
      for (const j of [i, i + 1]) {
        const listed = texts[j];
        if (!listed) {
          list.push(<z7yx key={`m${j}`} class="empty" />);
          continue;
        }
        const { text, full } = listed;
        list.push(
          <z7yx key={`m${j}`} class={j + 1 === current ? 'a1t' : ''} title={full} aria-label={full} onClick={() => goLatest.current(j + 1)}>
            {withJapanese(text)}
          </z7yx>,
        );
      }
    }
    return list;
  }, [texts, current]);

  return (
    <i5d class="rmoves">
      <bo3 class="rbuttons">
        <button type="button" class="fbt flip" title={t.common.flip} data-icon={icons.ChasingArrows} onClick={onFlip} />
        <button type="button" class="fbt" title={t.common.first} data-icon={icons.JumpFirst} disabled={current === 0} onClick={() => go(0)} />
        <button type="button" class="fbt" title={t.common.prev} data-icon={icons.JumpPrev} disabled={current === 0} onClick={() => go(current - 1)} />
        <button
          type="button"
          class="fbt"
          title={t.common.next}
          data-icon={icons.JumpNext}
          disabled={current === moves.length}
          onClick={() => go(current + 1)}
        />
        <button
          type="button"
          class="fbt"
          title={t.common.last}
          data-icon={icons.JumpLast}
          disabled={current === moves.length}
          onClick={() => go(moves.length)}
        />
        {analysisHref && <a class="fbt analysis" title={t.common.analyse} href={analysisHref} data-icon={icons.Microscope} />}
        {draw && (
          <button
            type="button"
            class={`fbt${draw.on ? ' active' : ''}`}
            title={t.study.drawMode}
            aria-pressed={draw.on}
            data-icon={icons.Pencil}
            onClick={draw.toggle}
          />
        )}
        <button type="button" class="fbt" title={t.game.zenShortcut} aria-label={t.game.zen} data-icon={icons.Eye} onClick={() => updatePrefs({ zen: true })} />
      </bo3>
      <app class="moves" ref={list}>
        {rows}
        {status && (
          <div class="result-wrap">
            <p class="status">{status}</p>
          </div>
        )}
      </app>
    </i5d>
  );
};

/** Game screen with lila's round layout (round__app grid areas). */
export const RoundLayout = (props: RoundLayoutProps) => {
  const [hands, setHands] = useState<{ top: HTMLElement; bottom: HTMLElement } | null>(null);
  const [inspected, setInspected] = useState<number | null>(null);
  const topHand = useRef<HTMLDivElement>(null);
  const bottomHand = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (topHand.current && bottomHand.current) setHands({ top: topHand.current, bottom: bottomHand.current });
  }, []);
  const top: Color = props.orientation === 'white' ? 'black' : 'white';
  const bottom: Color = props.orientation;
  const { screenReader, keyboardMove, zen } = useStore(prefs);
  const shown = props.board.position;
  const tap = useTowerTap(props.training ?? false);
  const checked = useWordedCheck(shown, props.training ?? false);
  const drawing = useDrawing(shown, props.board.shapes);
  const t = useT();
  const tablet = useMediaQuery(TWO_COLUMNS);
  const upright = useMediaQuery(UPRIGHT);

  // The site header and footer are outside the page, so the zen mode marks the body to hide them too.
  useEffect(() => {
    document.body.classList.toggle('ligungi-zen', zen);
    return () => document.body.classList.remove('ligungi-zen');
  }, [zen]);

  // In the zen mode the board fills the window height, less what is under it (the typed move field or the screen
  // reader panel), whose height only the page knows.
  const underboard = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = underboard.current;
    if (!zen || !element || typeof ResizeObserver === 'undefined') return;
    const style = document.body.style;
    const observer = new ResizeObserver(() => style.setProperty('--ligungi-zen-under', `${element.offsetHeight}px`));
    observer.observe(element);
    return () => {
      observer.disconnect();
      style.removeProperty('--ligungi-zen-under');
    };
  }, [zen]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return;
      if (event.key.toLowerCase() !== 'z' || event.ctrlKey || event.metaKey || event.altKey || !prefs.get().zenKey) return;
      event.preventDefault();
      updatePrefs({ zen: !prefs.get().zen });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The turn beside the clocks, for a player: whose move it is, said from their side. A spectator has no turn.
  const clocks = props.clocks;
  const turnLabel = (color: Color): string | null =>
    clocks && props.turn === color && (clocks.white?.mine || clocks.black?.mine) ? (clocks[color]?.mine ? t.common.yourTurn : t.common.theirTurn) : null;

  const tips = (
    <>
      <BeginnerHint />
      <div class="ligungi-panels ligungi-card">
        {props.board.position && (
          <DraftPanel position={props.played ?? props.board.position} names={{ white: props.players.white.name, black: props.players.black.name }} />
        )}
        {props.board.position && <TowerPanel position={props.board.position} square={inspected} training={props.training ?? false} />}
      </div>
    </>
  );

  return (
    <main class="round">
      {props.heading && <h1 class="ligungi-sr-only">{props.heading}</h1>}
      <aside class="round__side">
        {props.channels}
        {!tablet && props.side}
        {props.chat}
        {!tablet && props.record}
        {!upright && tips}
      </aside>
      <div class={`round__app variant-standard${tap.strip ? ' ligungi-has-strip' : ''}`}>
        <div class="round__app__board main-board" aria-hidden={screenReader ? 'true' : undefined}>
          {hands && (
            <BoardView
              {...props.board}
              {...drawing.board}
              training={props.training ?? false}
              orientation={props.orientation}
              handElements={hands}
              inspector={tap.balloon}
              inspectSelection={tap.balloon}
              onInspect={setInspected}
            />
          )}
          <HolidayCheer key={props.gameKey} won={props.won ?? false} />
        </div>
        {tap.strip && shown && <TowerStrip position={shown} square={inspected} />}
        <div class="ligungi-round-column">
          <div class="round__app__table" />
          <div class="ligungi-round-row ligungi-round-row--top">
            <UserBox player={props.players[top]} color={top} position="top" inCheck={checked === top} />
            <div class="pocket is2d pocket-top" ref={topHand} aria-hidden={screenReader ? 'true' : undefined} />
            {props.clocks?.[top] && <ClockBox color={top} position="top" clock={props.clocks[top]} turn={turnLabel(top)} />}
          </div>
          <div class="ligungi-round-row ligungi-round-row--bottom">
            <UserBox player={props.players[bottom]} color={bottom} position="bottom" myTurn={props.myTurn ?? false} inCheck={checked === bottom} />
            <div class="pocket is2d pocket-bottom" ref={bottomHand} aria-hidden={screenReader ? 'true' : undefined} />
            {props.clocks?.[bottom] && <ClockBox color={bottom} position="bottom" clock={props.clocks[bottom]} turn={turnLabel(bottom)} />}
          </div>
          <MoveTable
            positions={props.positions}
            moves={props.moves}
            ply={props.ply}
            onPly={props.onPly}
            onFlip={props.onFlip}
            status={props.status}
            draw={drawing.touch ? { on: drawing.drawMode, toggle: () => drawing.setDrawMode(!drawing.drawMode) } : null}
            {...(props.analysisHref ? { analysisHref: `${props.analysisHref}&color=${props.orientation}` } : {})}
          />
          <div class="ligungi-round-actions">
            <div class="rcontrols">{props.controls}</div>
            {upright && tips}
          </div>
          {tablet && props.side}
          {tablet && props.record}
        </div>
      </div>
      {zen && (
        <button
          type="button"
          class="button button-empty text ligungi-zen-exit"
          data-icon={icons.Eye}
          title={t.game.zenShortcut}
          onClick={() => updatePrefs({ zen: false })}
        >
          {t.game.zenExit}
        </button>
      )}
      <div class="round__underboard" ref={underboard}>
        {keyboardMove && !screenReader && shown && (
          <KeyboardMove
            position={shown}
            legal={props.board.moves ?? []}
            live={props.ply === null}
            onMove={(move) => (props.onTypedMove ?? props.board.onMove)?.(move)}
            onLive={() => props.onPly(null)}
          />
        )}
        {screenReader && shown && (
          <BlindPanel
            key={props.gameKey ?? (props.positions[0] ? toFen(props.positions[0]) : '')}
            position={shown}
            legal={props.board.moves ?? []}
            onMove={props.onTypedMove ?? props.board.onMove ?? undefined}
            positions={props.positions}
            moves={props.moves}
            live={props.ply === null}
            onLive={() => props.onPly(null)}
            ply={props.ply}
            navigation={{
              prev: () => props.onPly(Math.max(0, (props.ply ?? props.moves.length) - 1)),
              next: () => {
                const next = (props.ply ?? props.moves.length) + 1;
                props.onPly(next >= props.moves.length ? null : next);
              },
              first: () => props.onPly(0),
              end: () => props.onPly(null),
            }}
            orientation={props.orientation}
            goal={props.goal}
            timeInfo={props.timeInfo}
            names={{ white: props.players.white.name, black: props.players.black.name }}
            clocks={props.clocks}
            result={props.result}
            notice={props.notice}
            commands={props.commands}
          />
        )}
        {props.under}
      </div>
    </main>
  );
};
