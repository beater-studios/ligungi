// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, emptyBoard, emptyHand, legalMoves, parseSquare, type Move, type Piece, type Position, type Role } from '@ligungi/engine';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { prefs } from '../prefs/prefs.ts';
import { useStore } from '../core/store.ts';
import { useT } from '../i18n/index.ts';
import { BlindPanel } from '../blind/BlindPanel.tsx';
import { BoardView } from '../components/BoardView.tsx';
import { Checkbox, OptionCards } from '../components/ui.tsx';

const ENEMIES: Record<string, Piece[]> = {
  d7: [{ role: 'soldier', color: 'black' }],
  f7: [
    { role: 'soldier', color: 'black' },
    { role: 'soldier', color: 'black' },
  ],
  e8: [{ role: 'samurai', color: 'black' }],
  c5: [{ role: 'fortress', color: 'black' }],
  g5: [
    { role: 'soldier', color: 'black' },
    { role: 'soldier', color: 'black' },
    { role: 'spy', color: 'black' },
  ],
  e3: [{ role: 'soldier', color: 'white' }],
};

const setup = (role: Role, level: number, enemies: boolean): Position => {
  const board = emptyBoard();
  const tower: Piece[] = Array.from({ length: level - 1 }, () => ({ role: 'soldier', color: 'white' }));
  board[parseSquare('e5')!] = [...tower, { role, color: 'white' }];
  if (enemies) for (const [name, pieces] of Object.entries(ENEMIES)) board[parseSquare(name)!] = pieces;
  return {
    mode: 'advanced',
    phase: 'play',
    board,
    hands: { white: emptyHand(), black: emptyHand() },
    turn: 'white',
    firstPlayer: 'white',
    freeDraft: false,
    doneWithLast: false,
    fullDraft: false,
    afterDraft: 'first',
    partialBetrayal: false,
    draftDone: { white: true, black: true },
  };
};

/**
 * Interactive lesson: move one piece on its own, at any tower level, with optional enemies. The page picks the piece,
 * puts its own heading above the controls (`head`) and anything else under them on wide screens, after the board on
 * phones (`children`).
 */
export const PieceTrainer = ({
  role,
  head,
  description,
  children,
}: {
  role: Role;
  head?: ComponentChildren;
  /** What the page says about the piece, under the heading. */
  description?: ComponentChildren;
  children?: ComponentChildren;
}) => {
  const t = useT();
  const [level, setLevel] = useState(1);
  const [enemies, setEnemies] = useState(false);
  const [position, setPosition] = useState(() => setup(role, 1, false));
  const [lastMove, setLastMove] = useState<Move | null>(null);
  const { screenReader } = useStore(prefs);
  // The moves since the last setup, for the screen reader mode's announcements.
  const [history, setHistory] = useState<{ positions: Position[]; moves: Move[] }>(() => ({ positions: [setup(role, 1, false)], moves: [] }));
  const [hands, setHands] = useState<{ top: HTMLElement; bottom: HTMLElement } | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (top.current && bottom.current) setHands({ top: top.current, bottom: bottom.current });
  }, []);

  const reset = () => {
    const start = setup(role, level, enemies);
    setPosition(start);
    setHistory({ positions: [start], moves: [] });
    setLastMove(null);
  };

  useEffect(reset, [role, level, enemies]);

  const play = (move: Move) => {
    const after = { ...applyMove(position, move), turn: 'white' as const };
    setLastMove(move);
    setPosition(after);
    setHistory((h) => ({ positions: [...h.positions, after], moves: [...h.moves, move] }));
  };

  const moves = useMemo(() => legalMoves(position).filter((m) => m.kind === 'move'), [position]);

  return (
    <div class="ligungi-trainer">
      <div class="ligungi-trainer__controls">
        {head}
        {description}
        <OptionCards
          name="trainer-level"
          legend={t.trainer.towerLevel}
          layout="segmented"
          value={level}
          options={[1, 2, 3].map((n) => ({ value: n, label: t.trainer.level(n) }))}
          onChange={setLevel}
        />
        <Checkbox id="trainer-enemies" checked={enemies} onChange={setEnemies} label={t.trainer.enemies} />
        <button type="button" class="button button-empty" onClick={reset}>
          {t.trainer.restart}
        </button>
      </div>
      <div class="ligungi-trainer__board" aria-hidden={screenReader ? 'true' : undefined}>
        {hands && (
          <BoardView position={position} orientation="white" movableColor="white" moves={moves} lastMove={lastMove} handElements={hands} onMove={play} />
        )}
        <div hidden ref={top} />
        <div hidden ref={bottom} />
        <p class="ligungi-trainer__hint">{t.trainer.hint}</p>
      </div>
      {screenReader && (
        <BlindPanel
          key={`${role}-${level}-${enemies}`}
          title={t.blind.boardTitle}
          position={position}
          legal={moves}
          onMove={play}
          positions={history.positions}
          moves={history.moves}
          goal={t.trainer.hint}
          autoFocus={false}
        />
      )}
      {children !== undefined && <div class="ligungi-trainer__extra">{children}</div>}
    </div>
  );
};
