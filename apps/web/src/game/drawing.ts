// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Shape } from '@ligungi/board';
import { toFen, type Position } from '@ligungi/engine';
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import { useMediaQuery } from '../core/useMediaQuery.ts';

const NONE: readonly Shape[] = [];

/** Whether two shapes mark the same thing: the same arrow, or the same square, whatever their colors. */
const sameSpot = (a: Shape, b: Shape): boolean =>
  a.kind === 'arrow' ? b.kind === 'arrow' && a.from === b.from && a.to === b.to : b.kind === 'square' && a.square === b.square;

/** Drawing a shape again erases it; drawing it in another color recolors it, as on lichess. */
export const toggleShape = (shapes: readonly Shape[], shape: Shape): readonly Shape[] => {
  const index = shapes.findIndex((drawn) => sameSpot(drawn, shape));
  if (index < 0) return [...shapes, shape];
  if (shapes[index]!.color === shape.color) return shapes.filter((_, i) => i !== index);
  return shapes.map((drawn, i) => (i === index ? shape : drawn));
};

/**
 * Arrows and painted squares the player draws over a board, as a thinking aid: kept on this screen only, never sent
 * anywhere, and erased when the position shown changes or with a press to play. The page's own marks (`own`) stay
 * under them and are never erased. On a touch screen, which has no right button, `drawMode` turns taps into drawing.
 */
export const useDrawing = (position: Position | null | undefined, own: readonly Shape[] = NONE) => {
  const [drawn, setDrawn] = useState<readonly Shape[]>(NONE);
  const [drawMode, setDrawMode] = useState(false);
  const touch = useMediaQuery('(pointer: coarse)');
  // The position object may be rebuilt on every render (a clock tick), so its FEN says when it really changed.
  const fen = useMemo(() => (position ? toFen(position) : ''), [position]);
  useEffect(() => setDrawn(NONE), [fen]);
  const shapes = useMemo(() => (drawn.length === 0 ? own : own.length === 0 ? drawn : [...own, ...drawn]), [own, drawn]);
  const onDraw = useCallback((shape: Shape) => setDrawn((current) => toggleShape(current, shape)), []);
  const onErase = useCallback(() => setDrawn(NONE), []);
  return {
    /** The switch for drawing with taps is offered on touch screens only. */
    touch,
    drawMode,
    setDrawMode,
    board: { shapes, onDraw, onErase, drawMode: touch && drawMode },
  };
};
