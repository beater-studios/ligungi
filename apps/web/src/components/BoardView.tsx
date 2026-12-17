// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Gungiground, type Api, type Config } from '@ligungi/board';
import { useEffect, useRef } from 'preact/hooks';
import { usePieceNames, useT } from '../i18n/index.ts';
import { useHiddenPieces, type Training } from '../prefs/pieceVisibility.ts';
import { guidesShown, prefs } from '../prefs/prefs.ts';
import { useStore } from '../core/store.ts';

export type BoardProps = Partial<
  Omit<
    Config,
    'pieceNames' | 'moveGuides' | 'pieceStyle' | 'pieceVisibility' | 'peekPieces' | 'labels' | 'coordinates' | 'coordinateStyle' | 'animation' | 'hoverReach'
  >
>;

/**
 * Preact wrapper around the framework-free board. Only props that changed identity are pushed,
 * so a re-render of the page does not clear the user's selection.
 */
/**
 * `training` marks the boards where the hidden pieces preference applies, and how far (see `Training`): a rated game
 * always shows the pieces. `showCoordinates` overrides the preference (the streaming overlay's address).
 */
export const BoardView = ({
  training = false,
  showCoordinates,
  ...props
}: BoardProps & { readonly training?: Training; readonly showCoordinates?: boolean | undefined }) => {
  const element = useRef<HTMLDivElement>(null);
  const board = useRef<Api | null>(null);
  const last = useRef<Partial<Config>>({});
  const current = useStore(prefs);
  const { animation, pieceStyle, notation } = current;
  const coordinates = showCoordinates ?? current.coordinates;
  // The preference, unless the page shows the board one way on purpose (the design page).
  const towerContents = props.towerContents ?? current.towerContents;
  const moveGuides = guidesShown(current);
  const { visibility: pieceVisibility, peek: peekPieces, secret } = useHiddenPieces(training);
  // The reach of a hovered piece tells what it is, so hidden pieces show it only when peeking is allowed.
  const hoverReach = current.hoverReach && !secret;
  // The board speaks the same notation as the move list: letters only with the machine notation.
  const coordinateStyle = notation === 'machine' ? 'algebraic' : 'rulebook';
  const pieceNames = usePieceNames();
  const labels = useT().board;

  useEffect(() => {
    board.current = Gungiground(element.current!, {
      ...props,
      pieceNames,
      moveGuides,
      pieceStyle,
      labels,
      coordinates,
      coordinateStyle,
      animation,
      hoverReach,
      towerContents,
      pieceVisibility,
      peekPieces,
      trustedInput: true,
    });
    last.current = {
      ...props,
      pieceNames,
      moveGuides,
      pieceStyle,
      labels,
      coordinates,
      coordinateStyle,
      animation,
      hoverReach,
      towerContents,
      pieceVisibility,
      peekPieces,
    };
    return () => board.current?.destroy();
  }, []);

  useEffect(() => {
    const next: Partial<Config> = {
      ...props,
      pieceNames,
      moveGuides,
      pieceStyle,
      labels,
      coordinates,
      coordinateStyle,
      animation,
      hoverReach,
      towerContents,
      pieceVisibility,
      peekPieces,
    };
    const changed: Partial<Config> = {};
    for (const key of Object.keys(next) as Array<keyof Config>) {
      if (next[key] !== last.current[key]) (changed as Record<string, unknown>)[key] = next[key];
    }
    last.current = next;
    if (Object.keys(changed).length && board.current) board.current.set(changed);
  });

  return <div class="board-view" ref={element} />;
};
