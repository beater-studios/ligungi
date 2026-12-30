// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { FIRST_MATE_GAMES, FIRST_MATE_MOVES, HOLIDAY_GAME_MOVES, HOLIDAY_GAMES_A_DAY, type HolidaysView } from '@ligungi/protocol';
import { session } from '../core/session.ts';
import { useStore } from '../core/store.ts';
import { EmblemPicture } from '../emblems/Emblem.tsx';
import { useT } from '../i18n/index.ts';
import { ACHIEVEMENT_PICTURES } from '../players/Achievement.tsx';

/** The eight gifts: what each asks, how far the player is and what it gives. */
export const Gifts = ({ view }: { readonly view: HolidaysView }) => {
  const t = useT();
  const h = t.holiday;
  const { user } = useStore(session);
  const open = view.gifts.filter((gift) => view.earned.includes(gift.id)).length;
  return (
    <section id="holiday-gifts" class="ligungi-card ligungi-settings__card">
      <div class="ligungi-holiday__head">
        <h2>{h.giftsTitle}</h2>
        {user && <span>{h.giftsCount(open, view.gifts.length)}</span>}
      </div>
      <p>
        {h.giftsIntro} {!user && h.signIn}
      </p>
      <ul class="ligungi-gifts">
        {view.gifts.map(({ id, done, goal }) => {
          const { title, how, reward } = t.achievements.list[id];
          const has = view.earned.includes(id);
          return (
            <li key={id} class={has ? 'is-open' : undefined}>
              <EmblemPicture emblem={ACHIEVEMENT_PICTURES[id]} size={64} />
              <span>
                <strong>{title}</strong>
                <span>{how}</span>
                <small>{h.gives(reward)}</small>
                {has ? (
                  <span class="ligungi-tag">{h.giftOpen}</span>
                ) : (
                  user && (
                    <small class="ligungi-gifts__progress">
                      <i aria-hidden="true" style={{ '--done': done / goal }} /> {h.giftProgress(done, goal)}
                    </small>
                  )
                )}
              </span>
            </li>
          );
        })}
      </ul>
      <p class="form-help">{h.gamesNote(HOLIDAY_GAME_MOVES, HOLIDAY_GAMES_A_DAY)}</p>
    </section>
  );
};

/** One door for each of the twelve days of Christmas, opening into its puzzle. */
export const PuzzleCalendar = ({ view }: { readonly view: HolidaysView }) => {
  const t = useT();
  const h = t.holiday;
  const { reward } = t.achievements.list.twelvePuzzles;
  return (
    <section id="holiday-puzzles" class="ligungi-card ligungi-settings__card">
      <div class="ligungi-holiday__head">
        <h2>{h.puzzlesTitle}</h2>
        <span>{h.gives(reward)}</span>
      </div>
      <p>{h.puzzlesIntro}</p>
      <ol class="ligungi-doors">
        {view.puzzles.map(({ opensAt, id, solved }, index) => {
          const name = h.puzzleDay(index + 1);
          // The puzzles open at midnight UTC, so the day is said in UTC too.
          const date = new Date(opensAt).toLocaleDateString(t.locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
          return (
            <li key={opensAt} class={solved ? 'is-solved' : id ? 'is-open' : undefined}>
              {id ? (
                <a href={`/puzzles/${id}`}>
                  <span class="ligungi-sr-only">{`${name}, ${solved ? h.puzzleSolved : date}`}</span>
                  <strong aria-hidden="true">{index + 1}</strong>
                  <small aria-hidden="true">{solved ? h.puzzleSolved : date}</small>
                </a>
              ) : (
                <span role="img" aria-label={`${name}, ${h.puzzleOpens(date)}`}>
                  <strong>{index + 1}</strong>
                  <small>{date}</small>
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
};

/** The one prize only one player gets. */
export const FirstMate = ({ view }: { readonly view: HolidaysView }) => {
  const h = useT().holiday;
  const { player, pending } = view.firstMate;
  return (
    <section id="holiday-first-mate" class="ligungi-card ligungi-settings__card ligungi-holiday__prize">
      <EmblemPicture emblem={ACHIEVEMENT_PICTURES.firstMate} size={84} />
      <div>
        <h2>{h.firstMateTitle}</h2>
        {player && (
          <p>
            <a href={`/@/${player.name}`}>{h.firstMateWon(player.name)}</a>
          </p>
        )}
        {pending && <p>{h.firstMatePending}</p>}
        <p>{h.firstMateText(FIRST_MATE_MOVES, FIRST_MATE_GAMES)}</p>
      </div>
    </section>
  );
};

/** The emblem parts open to everyone meanwhile, shown by a few. */
export const FestiveEmblems = () => {
  const t = useT();
  const { user } = useStore(session);
  const show = [
    { symbol: 'tree', color: 'fir', pattern: 'plain', frame: 'frosted' },
    { symbol: 'deer', color: 'ginger', pattern: 'plain', frame: 'plain' },
    { symbol: 'mochi', color: 'vermilion', pattern: 'plain', frame: 'plain' },
    { symbol: 'mitten', color: 'frost', pattern: 'plain', frame: 'plain' },
    { symbol: 'ume', color: 'rice', pattern: 'plain', frame: 'plain' },
  ] as const;
  return (
    <section id="holiday-emblem" class="ligungi-card ligungi-settings__card">
      <h2>{t.holiday.emblemTitle}</h2>
      <p>{t.holiday.emblemText}</p>
      <p class="ligungi-holiday__emblems">
        {show.map((emblem) => (
          <EmblemPicture key={emblem.symbol} emblem={emblem} size={56} />
        ))}
      </p>
      <a class="button button-empty" href={user ? '/account' : '/signup'}>
        {user ? t.holiday.emblemLink : t.nav.signUp}
      </a>
    </section>
  );
};
