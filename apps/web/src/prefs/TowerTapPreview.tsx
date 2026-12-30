// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { glyphClass, pieceGlyph, pieceName, visualSquares } from '@ligungi/board';
import { parseFen, type Position, type Square } from '@ligungi/engine';
import { usePieceNames, useT } from '../i18n/index.ts';
import { guidesShown, prefs, type TowerTap } from './prefs.ts';
import { useStore } from '../core/store.ts';
import { MiniBoard } from '../components/MiniBoard.tsx';
import { TowerStrip } from '../components/Panels.tsx';

/** A beginner game with a tower of three on the left, the one shown tapped, so the balloon fits on its right. */
const FEN = '3lmg3/1ra1n1ay1/p1fspsf1p/9/1(PpS)1(Pp)5/9/P1FSPSF1P/1YA1N1AR1/3GML3 w 2J2NRYP2j2nryp beginner p w';
const ORDER = visualSquares('white');

interface Sample {
  readonly position: Position;
  readonly tapped: Square;
  readonly marks: ReadonlyMap<Square, string>;
}
let cached: Sample | null | undefined;

/** Read on first use, not at import: a position a future rule change refuses must only hide the preview. */
const sample = (): Sample | null => {
  if (cached !== undefined) return cached;
  try {
    const position = parseFen(FEN);
    const tapped = ORDER.find((square) => position.board[square]!.length === 3);
    cached = tapped === undefined ? null : { position, tapped, marks: new Map([[tapped, 'ligungi-tap-preview__tapped']]) };
  } catch {
    cached = null;
  }
  return cached;
};

/**
 * What tapping a tower shows on a phone, for the choice in Settings: the board's balloon beside the square, the strip
 * under the board, or nothing on the board (the side panel, below the game on a phone).
 */
export const TowerTapPreview = ({ mode }: { mode: TowerTap }) => {
  const t = useT();
  const names = usePieceNames();
  const current = useStore(prefs);
  const layout = glyphClass(current.pieceStyle, guidesShown(current));
  const shown = sample();
  if (!shown) return null;
  const { position, tapped, marks } = shown;
  const index = ORDER.indexOf(tapped);
  const row = Math.floor(index / 9);
  const column = index % 9;
  const tower = position.board[tapped]!;
  return (
    <figure class="ligungi-tap-preview" aria-hidden="true">
      <div class="ligungi-tap-preview__phone">
        <div class="ligungi-tap-preview__board gg-palette">
          <MiniBoard position={position} marks={marks} />
          {mode === 'balloon' && (
            <div class="gg-inspector" style={{ left: `${((column + 1.1) * 100) / 9}%`, top: `${(row * 100) / 9}%` }}>
              <div class="gg-inspector-title">
                {t.board.tower} ({tower.length})
              </div>
              <ol>
                {[...tower]
                  .map((piece, level) => ({ piece, level }))
                  .reverse()
                  .map(({ piece, level }) => (
                    <li key={level}>
                      <div
                        class={`gg-piece gg-${piece.color} gg-top${layout ? ` ${layout}` : ''}`}
                        dangerouslySetInnerHTML={{ __html: `<span>${pieceGlyph(piece.role, current.pieceStyle, guidesShown(current), names)}</span>` }}
                      />
                      <span class="gg-name">{pieceName(piece.role, names)}</span>
                      <span class="gg-level">
                        {t.board.level} {level + 1}
                      </span>
                    </li>
                  ))}
              </ol>
            </div>
          )}
        </div>
        {mode === 'strip' && <TowerStrip position={position} square={tapped} />}
        {mode === 'panel' && <p class="ligungi-tap-preview__note">{t.settings.towerTapPanelPreview}</p>}
      </div>
      <figcaption>{t.settings.piecePreview}</figcaption>
    </figure>
  );
};
