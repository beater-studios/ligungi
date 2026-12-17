// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { pieceName } from '@ligungi/board';
import { ROLE_INFO, handSize, type Color, type Position, type Square } from '@ligungi/engine';
import { usePieceNames, useT } from '../i18n/index.ts';
import { useHiddenPieces, type Training } from '../prefs/pieceVisibility.ts';
import { prefs } from '../prefs/prefs.ts';
import { useStore } from '../core/store.ts';
import { PieceGlyph } from './PieceGlyph.tsx';

/** Fixed panel with the composition of the tower the user is looking at, top first. */
export const TowerPanel = ({ position, square, training = false }: { position: Position; square: Square | null; training?: Training }) => {
  const t = useT();
  const pieceNames = usePieceNames();
  const { pieceStyle } = useStore(prefs);
  const { visibility, secret: hidden } = useHiddenPieces(training);
  const tower = square === null ? [] : position.board[square]!;
  // With the pieces hidden, the panel would give them away: only peeking (hovering) shows what a tower holds. On an
  // invisible board, even the height would tell where the pieces are.
  const height = hidden && visibility === 'invisible' ? 0 : tower.length;
  return (
    <section class="ligungi-tower gg-palette">
      <h2>{height > 1 ? t.panels.tower(height) : t.panels.piece}</h2>
      {tower.length === 0 || hidden ? (
        <p class="ligungi-notice">{hidden ? t.panels.hiddenHint : t.panels.towerHint}</p>
      ) : (
        <ol>
          {[...tower]
            .map((piece, level) => ({ piece, level }))
            .reverse()
            .map(({ piece, level }) => (
              <li key={level}>
                <span class={`gg-mini-piece ${piece.color}`}>
                  <PieceGlyph role={piece.role} />
                </span>
                <span class="ligungi-tower__name">
                  {pieceName(piece.role, pieceNames)}
                  {pieceStyle !== 'kanji' && (
                    <span class="ligungi-tower__kanji" lang="ja">
                      {ROLE_INFO[piece.role].kanji}
                    </span>
                  )}
                </span>
                <span class="ligungi-tower__meta">
                  {t.colors[piece.color]} · {t.panels.level(level + 1)}
                </span>
              </li>
            ))}
        </ol>
      )}
    </section>
  );
};

/** The tapped tower in a strip under the board, top piece first, for phones (the `strip` choice of `towerTap`). */
export const TowerStrip = ({ position, square }: { position: Position; square: Square | null }) => {
  const t = useT();
  const pieceNames = usePieceNames();
  const tower = square === null ? [] : position.board[square]!;
  return (
    <section class="ligungi-tower-strip gg-palette" aria-live="polite">
      {tower.length === 0 ? (
        <p class="ligungi-tower-strip__hint">{t.panels.stripHint}</p>
      ) : (
        <>
          <h2>{tower.length > 1 ? t.panels.tower(tower.length) : t.panels.piece}</h2>
          <ol>
            {[...tower]
              .map((piece, level) => ({ piece, level }))
              .reverse()
              .map(({ piece, level }) => (
                <li key={level}>
                  <span class={`gg-mini-piece ${piece.color}`}>
                    <PieceGlyph role={piece.role} />
                  </span>
                  <span class="ligungi-tower-strip__name">
                    {pieceName(piece.role, pieceNames)}
                    <small>
                      {t.colors[piece.color]} · {t.panels.level(level + 1)}
                    </small>
                  </span>
                </li>
              ))}
          </ol>
        </>
      )}
    </section>
  );
};

/** Draft progress: pieces placed, pieces left in hand and who declared done. */
export const DraftPanel = ({ position, names }: { position: Position; names: Readonly<Record<Color, string>> }) => {
  const t = useT();
  if (position.phase !== 'draft') return null;
  const placed = (color: Color) => position.board.reduce((sum, tower) => sum + tower.filter((piece) => piece.color === color).length, 0);
  return (
    <section class="ligungi-draft">
      <h2>{t.panels.draft}</h2>
      <ul>
        {(['white', 'black'] as const).map((color) => (
          <li key={color} class={position.turn === color ? 'active' : ''}>
            <span class={`color-icon is ${color}`} />
            <span class="ligungi-draft__name">{names[color]}</span>
            <span class="ligungi-draft__count">{t.panels.draftCount(placed(color), handSize(position.hands[color]))}</span>
            {position.draftDone[color] && <span class="ligungi-draft__done">{t.panels.draftDone}</span>}
          </li>
        ))}
      </ul>
      <p class="ligungi-notice">{position.fullDraft ? t.panels.draftFullNotice : position.freeDraft ? t.panels.draftFreeNotice : t.panels.draftBookNotice}</p>
    </section>
  );
};
