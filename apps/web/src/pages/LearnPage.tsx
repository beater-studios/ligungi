// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { pieceName } from '@ligungi/board';
import { MODES, ROLES, ROLE_INFO, type Role } from '@ligungi/engine';
import { useEffect, useState } from 'preact/hooks';
import { MiniBoard } from '../components/MiniBoard.tsx';
import { PieceGlyph } from '../components/PieceGlyph.tsx';
import { icons } from '../icons.ts';
import { PieceTrainer } from '../learn/PieceTrainer.tsx';
import { usePage } from '../i18n/content/index.ts';
import { Markdown, faqItems } from '../i18n/content/markdown.tsx';
import { DIAGRAMS, diagramText } from '../learn/diagrams.ts';
import { usePieceNames, useT } from '../i18n/index.ts';

type SectionId = 'objective' | 'board' | 'towers' | 'pieces' | 'hand' | 'setup' | 'modes' | 'questions' | 'sources';
const SECTIONS: readonly SectionId[] = ['objective', 'board', 'towers', 'pieces', 'hand', 'setup', 'modes', 'questions', 'sources'];

/** The section being read: the last one whose top has passed a line near the top of the screen. */
const useCurrentSection = (): SectionId => {
  const [current, setCurrent] = useState<SectionId>('objective');
  useEffect(() => {
    const update = () => {
      let found: SectionId = 'objective';
      for (const id of SECTIONS) {
        const element = document.getElementById(id);
        if (element && element.getBoundingClientRect().top <= 120) found = id;
      }
      setCurrent(found);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);
  return current;
};

/** How to play: a table of contents beside the sections, and the pieces with their diagrams and a trainer. */
export const LearnPage = () => {
  const t = useT();
  const l = t.learn;
  const notes: Partial<Record<Role, string>> = l.notes;
  const pieceNames = usePieceNames();
  const sources = usePage('sources');
  const questions = usePage('questions');
  const [role, setRole] = useState<Role>('lancer');
  const current = useCurrentSection();
  const step = (by: number) => setRole(ROLES[(ROLES.indexOf(role) + by + ROLES.length) % ROLES.length]!);
  const titles: Record<SectionId, string> = {
    objective: l.objectiveTitle,
    board: l.boardTitle,
    towers: l.towersTitle,
    pieces: l.movementTitle,
    hand: l.handTitle,
    setup: l.setupTitle,
    modes: l.modesTitle,
    questions: l.questionsTitle,
    sources: l.sourcesTitle,
  };

  return (
    <main class="ligungi-page ligungi-learn">
      <nav class="ligungi-card ligungi-learn__toc" aria-label={l.contents}>
        {SECTIONS.map((id) => (
          <a key={id} href={`#${id}`} class={id === current ? 'active' : ''} aria-current={id === current ? 'true' : undefined}>
            {titles[id]}
          </a>
        ))}
      </nav>

      <div class="ligungi-learn__body">
        <header class="ligungi-card ligungi-learn__intro">
          <h1>{l.title}</h1>
          <p>{l.lead}</p>
          <div class="ligungi-learn__links">
            <a class="button ligungi-learn__lessons" href="/lessons">
              {t.lessons.cta}
            </a>
            <a class="button button-empty" href="/learn/sheet">
              {l.sheetLink}
            </a>
          </div>
        </header>

        <section id="objective" class="ligungi-card ligungi-learn__section">
          <h2>{titles.objective}</h2>
          <p>{l.objective}</p>
        </section>

        <section id="board" class="ligungi-card ligungi-learn__section">
          <h2>{titles.board}</h2>
          <p>{l.board}</p>
        </section>

        <section id="towers" class="ligungi-card ligungi-learn__section">
          <h2>{titles.towers}</h2>
          <ul>
            {l.towers.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        <section id="pieces" class="ligungi-card ligungi-learn__section">
          <h2>{titles.pieces}</h2>
          <p>{l.piecesHint}</p>
          <div class="ligungi-learn__pieces" role="group" aria-label={titles.pieces}>
            {ROLES.map((r) => (
              <button
                key={r}
                type="button"
                class={`ligungi-learn__piece${r === role ? ' is-selected' : ''}`}
                aria-pressed={r === role}
                onClick={() => setRole(r)}
              >
                <span class="gg-palette ligungi-learn__glyph" aria-hidden="true">
                  <span class="gg-mini-piece white">
                    <PieceGlyph role={r} />
                  </span>
                </span>
                <span class="ligungi-learn__piece-text">
                  <span class="ligungi-learn__piece-name">{pieceName(r, pieceNames)}</span>
                  <span class="ligungi-learn__piece-meta">
                    <span lang="ja">{ROLE_INFO[r].kanji}</span> · ×{ROLE_INFO[r].count}
                  </span>
                </span>
              </button>
            ))}
          </div>

          <PieceTrainer
            role={role}
            head={
              <div class="ligungi-learn__nav">
                <button
                  type="button"
                  class="button button-empty"
                  data-icon={icons.JumpPrev}
                  aria-label={l.previousPiece}
                  title={l.previousPiece}
                  onClick={() => step(-1)}
                />
                <h3>
                  <span lang="ja">{ROLE_INFO[role].kanji}</span> {pieceName(role, pieceNames)}
                </h3>
                <button
                  type="button"
                  class="button button-empty"
                  data-icon={icons.JumpNext}
                  aria-label={l.nextPiece}
                  title={l.nextPiece}
                  onClick={() => step(1)}
                />
              </div>
            }
            description={notes[role] && <p>{notes[role]}</p>}
          >
            <div class="ligungi-learn__detail">
              <figure class="ligungi-learn__diagram">
                <MiniBoard position={DIAGRAMS[role].position} marks={DIAGRAMS[role].marks} label={diagramText(t, pieceNames, role)} />
                <figcaption class="ligungi-learn__legend">
                  <span class="tier-1">{l.tier(1)}</span> <span class="tier-2">{l.tier(2)}</span> <span class="tier-3">{l.tier(3)}</span>
                </figcaption>
              </figure>
            </div>
          </PieceTrainer>
        </section>

        <section id="hand" class="ligungi-card ligungi-learn__section">
          <h2>{titles.hand}</h2>
          <p>{l.hand}</p>
        </section>

        <section id="setup" class="ligungi-card ligungi-learn__section">
          <h2>{titles.setup}</h2>
          <p>{l.setup}</p>
        </section>

        <section id="modes" class="ligungi-card ligungi-learn__section">
          <h2>{titles.modes}</h2>
          <dl class="ligungi-learn__modes">
            {MODES.map((mode) => (
              <div key={mode}>
                <dt>{t.modes[mode]}</dt>
                <dd>{t.modeDescriptions[mode]}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section id="questions" class="ligungi-card ligungi-learn__section">
          <h2>{titles.questions}</h2>
          {questions !== null && (
            <div class="ligungi-faq">
              {faqItems(questions).map((item) => (
                <details key={item.q}>
                  <summary>{item.q}</summary>
                  <div class="ligungi-faq__answer">
                    <Markdown source={item.a} />
                  </div>
                </details>
              ))}
            </div>
          )}
        </section>

        <section id="sources" class="ligungi-card ligungi-learn__section">
          <h2>{titles.sources}</h2>
          {sources !== null && <Markdown source={sources} />}
        </section>
      </div>
    </main>
  );
};
