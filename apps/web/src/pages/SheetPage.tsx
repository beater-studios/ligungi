// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { pieceName, visualSquares } from '@ligungi/board';
import { ROLES, ROLE_INFO, type Role } from '@ligungi/engine';
import { useEffect } from 'preact/hooks';
import { PieceGlyph } from '../components/PieceGlyph.tsx';
import { usePieceNames, useT } from '../i18n/index.ts';
import { CENTER, TIERS, diagramText, reachAt, type Tier } from '../learn/diagrams.ts';

const ORDER = visualSquares('white');

/** One movement diagram as a small drawing that prints sharply at any size: the squares reached and the piece in the center. */
const Diagram = ({ role, tier, label }: { role: Role; tier: Tier; label: string }) => {
  const reached = new Set(reachAt(role, tier));
  return (
    <svg class="ligungi-sheet__diagram" viewBox="0 0 9 9" role="img" aria-label={label}>
      <rect class="ligungi-sheet__board" width="9" height="9" />
      {ORDER.map((square, index) =>
        reached.has(square) || square === CENTER ? (
          <rect
            key={square}
            class={square === CENTER ? 'ligungi-sheet__piece' : 'ligungi-sheet__reach'}
            x={index % 9}
            y={Math.floor(index / 9)}
            width="1"
            height="1"
          />
        ) : null,
      )}
      <path class="ligungi-sheet__grid" d={Array.from({ length: 8 }, (_, i) => `M${i + 1} 0V9M0 ${i + 1}H9`).join('')} />
    </svg>
  );
};

/**
 * A quick reference for the table: every piece with its movement at each tier, drawn from the rules engine, and the
 * rules of a turn, of towers and of the end of the game. Laid out to print on one sheet (A4 or Letter).
 */
export const SheetPage = () => {
  const t = useT();
  const s = t.sheet;
  const names = usePieceNames();
  const notes: Partial<Record<Role, string>> = t.learn.notes;

  useEffect(() => {
    document.body.classList.add('ligungi-sheet-page');
    return () => document.body.classList.remove('ligungi-sheet-page');
  }, []);

  return (
    <main class="ligungi-page ligungi-sheet">
      <header class="ligungi-sheet__head">
        <div>
          <h1>{s.title}</h1>
          <p>{s.legend}</p>
        </div>
        <div class="ligungi-sheet__actions">
          <button type="button" class="button" onClick={() => window.print()}>
            {s.print}
          </button>
          <a class="button button-empty" href="/learn">
            {s.back}
          </a>
        </div>
      </header>

      <table class="ligungi-sheet__pieces">
        <caption class="ligungi-sr-only">{s.caption}</caption>
        <thead>
          <tr>
            <th scope="col">{s.piece}</th>
            {TIERS.map((tier) => (
              <th key={tier} scope="col">
                {t.learn.tier(tier)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ROLES.map((role) => (
            <tr key={role}>
              <th scope="row">
                <span class="ligungi-sheet__who">
                  <span class="gg-palette ligungi-sheet__glyph" aria-hidden="true">
                    <span class="gg-mini-piece white">
                      <PieceGlyph role={role} />
                    </span>
                  </span>
                  <span>
                    <strong>{pieceName(role, names)}</strong> <span lang="ja">{ROLE_INFO[role].kanji}</span> ×{ROLE_INFO[role].count}
                    {notes[role] && <small>{notes[role]}</small>}
                  </span>
                </span>
              </th>
              {TIERS.map((tier) => (
                <td key={tier}>
                  <Diagram role={role} tier={tier} label={diagramText(t, names, role, tier)} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <div class="ligungi-sheet__rules">
        {(
          [
            [s.turnTitle, s.turn],
            [s.towersTitle, s.towers],
            [s.endTitle, s.end],
          ] as const
        ).map(([title, items]) => (
          <section key={title}>
            <h2>{title}</h2>
            <ul>
              {items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <p class="ligungi-sheet__site">{s.site}</p>
    </main>
  );
};
