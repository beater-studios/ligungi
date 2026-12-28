// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useLayoutEffect, useRef } from 'preact/hooks';
import { applyMove, legalMoves, moveToString, parseMove, type Color, type Move, type Position } from '@ligungi/engine';
import { declaresWithPlacement } from '../../game/doneNext.ts';
import { useT } from '../../i18n/index.ts';
import { icons } from '../../icons.ts';
import { useMoveText } from '../../game/notation.ts';

export interface DraftPlan {
  /** The queued moves, read from the game view. */
  readonly moves: readonly Move[];
  /** The board as it will be after the queued placements, with the player to move set to the viewer. */
  readonly position: Position;
  /** The position before each queued move, to write it in the chosen notation. */
  readonly before: readonly Position[];
  readonly endsWithDone: boolean;
}

/** Plays the viewer's queued placements on top of the current position, as if each were their turn. */
export const draftPlan = (current: Position, queue: readonly string[], you: Color): DraftPlan => {
  const moves: Move[] = [];
  const before: Position[] = [];
  let position: Position = { ...current, turn: you };
  for (const text of queue) {
    const move = parseMove(text);
    if (!move) break;
    try {
      const next = applyMove(position, move);
      moves.push(move);
      before.push(position);
      position = { ...next, turn: you };
    } catch {
      break;
    }
  }
  const last = moves[moves.length - 1];
  return { moves, position, before, endsWithDone: last?.kind === 'done' || (last?.kind === 'drop' && Boolean(last.done)) };
};

/**
 * The queue with done after it, or null when done cannot follow: on a turn of its own after the queued placements, or,
 * where done comes with the last placement, marked on the last queued one.
 */
export const queueWithDone = (plan: DraftPlan, legal: readonly Move[]): readonly Move[] | null => {
  if (plan.endsWithDone) return null;
  if (!declaresWithPlacement(plan.position)) return legal.some((move) => move.kind === 'done') ? [...plan.moves, { kind: 'done' }] : null;
  const last = plan.moves[plan.moves.length - 1];
  if (last?.kind !== 'drop') return null;
  const marked: Move = { ...last, done: true };
  const allowed = legalMoves(plan.before[plan.moves.length - 1]!).some((move) => moveToString(move) === moveToString(marked));
  return allowed ? [...plan.moves.slice(0, -1), marked] : null;
};

/**
 * The placements a player queued while the opponent places: the server plays them one per turn, even with the player
 * away. Shown under the board during the draft.
 */
export const DraftQueue = ({
  plan,
  withDone,
  onChange,
  blind,
  steady = false,
}: {
  plan: DraftPlan;
  /** The queue with done after it (`queueWithDone`), or null when done cannot follow or is left to the player. */
  withDone: readonly Move[] | null;
  onChange: (moves: readonly Move[]) => void;
  /** A blind draft: the queue is the viewer's whole army, confirmed with done; and whether the opponent confirmed. */
  blind?: { readonly opponentReady: boolean };
  /** The same height however many are queued (the list scrolls): the player's hand, under the panel, is being clicked. */
  steady?: boolean;
}) => {
  const t = useT();
  const listed = useMoveText();
  const q = t.game.queue;
  const b = t.game.blind;
  const title = blind ? b.title : q.title;
  const list = useRef<HTMLOListElement>(null);
  const count = plan.moves.length;
  const undo = () => onChange(plan.moves.slice(0, -1));
  const clear = () => onChange([]);
  useLayoutEffect(() => {
    if (steady && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [steady, count]);
  return (
    <section class={`ligungi-draft-queue${steady ? ' is-steady' : ''}`} aria-label={title}>
      <div class="ligungi-draft-queue__head">
        <p class="ligungi-draft-queue__title">{title}</p>
        {steady && count > 0 && (
          <>
            <button type="button" class="fbt" title={q.undo} aria-label={q.undo} data-icon={icons.Back} onClick={undo} />
            <button type="button" class="fbt" title={q.clear} aria-label={q.clear} data-icon={icons.Trash} onClick={clear} />
          </>
        )}
      </div>
      {blind && (
        <p class="ligungi-draft-queue__hint" role="status">
          {plan.endsWithDone ? b.waiting : b.hint}
          {blind.opponentReady ? ` ${b.opponentReady}` : ''}
        </p>
      )}
      {count === 0 ? (
        !blind && <p class="ligungi-draft-queue__hint">{steady ? q.liveHint : q.hint}</p>
      ) : (
        <ol class="ligungi-draft-queue__list" ref={list} {...(steady ? { tabIndex: 0, 'aria-label': title } : {})}>
          {plan.moves.map((move, i) => (
            <li key={i}>{move.kind === 'done' ? t.done : (({ text, full }) => full ?? text)(listed(plan.before[i]!, move))}</li>
          ))}
        </ol>
      )}
      <div class="ligungi-draft-queue__actions">
        {withDone && (
          <button type="button" class={`button${blind ? '' : ' button-empty'}`} onClick={() => onChange(withDone)}>
            {blind ? b.confirm : q.thenDone}
          </button>
        )}
        {count > 0 && !steady && (
          <>
            <button type="button" class="button button-empty" onClick={undo}>
              {q.undo}
            </button>
            <button type="button" class="button button-empty button-red" onClick={clear}>
              {q.clear}
            </button>
          </>
        )}
      </div>
      {count > 0 && !blind && !steady && <p class="ligungi-draft-queue__hint">{q.note}</p>}
    </section>
  );
};
