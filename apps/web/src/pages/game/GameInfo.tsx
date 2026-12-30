// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { opposite, type Outcome } from '@ligungi/engine';
import { speedOf, type GameView } from '@ligungi/protocol';
import { useRef } from 'preact/hooks';
import { ONE_COLUMN, useMediaQuery } from '../../core/useMediaQuery.ts';
import { EndSeal } from '../../game/EndSeal.tsx';
import { ExportGame } from '../../game/ExportGame.tsx';
import { BookmarkPanel } from '../../game/BookmarkPanel.tsx';
import { speedText, useT } from '../../i18n/index.ts';
import { icons } from '../../icons.ts';
import { ReportButton } from '../../mod/ReportButton.tsx';
import { VoidGame } from '../../mod/VoidGame.tsx';
import { session } from '../../core/session.ts';
import { useStore } from '../../core/store.ts';

/**
 * How a game ended: the winner (or a draw) and why, with a disc in the winner's color and the seal of its ending.
 * Rendered during the game too, with nothing to show, so it knows a game that ends here from one that was over already.
 */
export const OutcomeBlock = ({ outcome, plies }: { outcome: Outcome | null; plies: number }) => {
  const t = useT();
  const wentOn = useRef(false);
  if (!outcome) {
    wentOn.current = true;
    return null;
  }
  const { winner, reason } = outcome;
  return (
    <div class="ligungi-game-info__block ligungi-game-info__result">
      <span class={`ligungi-game-info__disc is-${winner ?? 'draw'}`} aria-hidden="true" />
      <div>
        <p class="ligungi-game-info__status">{winner ? t.game.winTitle(winner) : t.game.drawTitle}</p>
        <p class="ligungi-game-info__reason">
          {t.game.byReason(t.reasons[reason])} · {t.profile.moves(plies)}
        </p>
      </div>
      <EndSeal reason={reason} stamped={wentOn.current} />
    </div>
  );
};

/** On a phone the card is below the board and its buttons, so the result goes above the buttons instead. */
export const useResultAbove = (): boolean => useMediaQuery(ONE_COLUMN);

/** How the game ended, once it has. */
export const GameResult = ({ view }: { view: GameView }) => {
  const t = useT();
  if (view.status === 'aborted') {
    return (
      <div class="ligungi-game-info__block ligungi-game-info__result">
        <p class="ligungi-game-info__status">{t.aborted}</p>
      </div>
    );
  }
  return <OutcomeBlock outcome={view.status === 'started' ? null : view.outcome} plies={view.moves.length} />;
};

/**
 * The game's card beside the board: what game it is, how many watch it, how it ended, its notices, then export,
 * bookmark, report and void.
 */
export const GameInfo = ({
  view,
  notice,
  premove,
  spectators = 0,
  chat = false,
}: {
  view: GameView;
  notice: string | null;
  /** The queued premove, in the viewer's notation. */
  premove: string | null;
  /** People watching besides the players; the line is left out at 0. */
  spectators?: number;
  /** The viewer has a chat with their opponent here, which a report takes along. */
  chat?: boolean;
}) => {
  const t = useT();
  const { user, moderator } = useStore(session);
  const above = useResultAbove();
  const opponent = view.you ? opposite(view.you) : null;
  const speed = speedOf(view.timeControl, view.daysPerMove);
  // A player can report their opponent from the game; a moderator can void a finished rated one.
  const rival = opponent ? view.players[opponent].user : null;
  const canVoid = moderator && view.status === 'ended' && view.rated && !view.voided;
  const notices = [
    view.fullDraft ? t.create.rules.draftFullHelp : null,
    view.blindDraft ? t.game.blind.notice : view.freeDraft ? t.freeDraftHint : null,
    view.afterDraft !== 'first' ? t.create.rules.afterHelp[view.afterDraft] : null,
    view.doneWithLast ? t.game.doneWithLastNotice : null,
    view.partialBetrayal ? t.create.rules.betrayalPartialHelp : null,
    view.firstPlayer === 'black' ? t.game.blackStarts : null,
    notice,
    premove ? t.game.premove(premove) : null,
  ].filter((text): text is string => text !== null);
  return (
    <section class="ligungi-card ligungi-game-info">
      <div class="ligungi-game-info__block">
        <div class="ligungi-game-info__head">
          <span class="ligungi-game-info__icon" data-icon={icons.Clock} aria-hidden="true" />
          <div>
            <h2 class="ligungi-game-info__mode">{t.modes[view.mode]}</h2>
            <p class="ligungi-game-info__setup">
              {[speedText(t, view), speed && speed !== 'correspondence' ? t.speeds[speed] : null, view.rated ? t.rated : t.casual].filter(Boolean).join(' · ')}
            </p>
          </div>
        </div>
        {spectators > 0 && (
          <p class="ligungi-game-info__spectators" data-icon={icons.Eye}>
            {t.game.spectators(spectators)}
          </p>
        )}
        {view.arena && (
          <a class="ligungi-game-info__arena" href={`/arena/${view.arena}`} data-icon={icons.Trophy}>
            {t.arena.title}
          </a>
        )}
        {view.swiss && (
          <a class="ligungi-game-info__arena" href={`/swiss/${view.swiss}`} data-icon={icons.Trophy}>
            {t.swiss.title}
          </a>
        )}
        {notices.map((text) => (
          <p key={text} class="ligungi-notice">
            {text}
          </p>
        ))}
        {view.voided && <p class="ligungi-notice ligungi-game-info__voided">{t.mod.voided}</p>}
      </div>
      {!above && <GameResult key={view.id} view={view} />}
      <div class="ligungi-game-info__block ligungi-game-info__actions">
        <ExportGame gameId={view.id} />
        {user && <BookmarkPanel gameId={view.id} />}
        {canVoid && <VoidGame gameId={view.id} />}
        {user && rival && <ReportButton username={rival.name} gameId={view.id} chat={chat} iconOnly />}
      </div>
    </section>
  );
};
