// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ScheduledGameView } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { speedText, useT } from '../i18n/index.ts';
import { RankTag } from '../players/Rank.tsx';
import { attendanceText, scheduledShort } from './scheduled.ts';

/** A scheduled game in the home page's list: when, who proposed it, the settings, and signing up (or opening one's own). */
export const ScheduledRow = ({ game, onJoin }: { game: ScheduledGameView; onJoin: ((game: ScheduledGameView) => void) | null }) => {
  const t = useT();
  const { settings, creator } = game;
  const when = scheduledShort(t, game.startsAt);
  const mode = `${t.modes[settings.mode]}${settings.freeDraft ? ` (${t.freeDraftTag})` : ''}`;
  const kind = settings.rated ? t.rated : t.casual;
  const attendance = attendanceText(t, creator);
  const mine = game.role !== null;
  // Once someone signed up, who plays whom: the opponent sees the creator, everyone else the opponent.
  const other = game.opponent && (game.role === 'opponent' ? game.creator : game.opponent);
  const against = other ? t.scheduled.against(other.name) : null;
  return (
    <li class={`ligungi-seek ligungi-seek--scheduled${mine ? ' ligungi-seek--mine' : ''}`}>
      <span class="ligungi-seek__player">
        <span class={`is is2 color-icon ${settings.color}`} title={t.colorChoices[settings.color]} />
        <span class="ligungi-seek__name">{creator.name}</span>
        <RankTag rating={creator.rating} provisional={creator.provisional} />
        {creator.rating !== null && <span class="ligungi-seek__rating">{creator.rating}</span>}
        {attendance && <small class="ligungi-seek__attendance">{attendance}</small>}
        {against && <span class="ligungi-seek__against">{against}</span>}
      </span>
      <time class="ligungi-seek__time" dateTime={new Date(game.startsAt).toISOString()}>
        {when}
      </time>
      <span class="ligungi-seek__mode">
        {mode} · {speedText(t, settings)}
      </span>
      <span class="ligungi-seek__kind">{kind}</span>
      <span class="ligungi-seek__meta">{[...(against ? [against] : []), when, mode, speedText(t, settings), kind].join(' · ')}</span>
      {mine || !onJoin ? (
        <a class="button button-empty ligungi-seek__action" href={`/scheduled/${game.id}`}>
          {t.home.see}
        </a>
      ) : (
        <button type="button" class="button ligungi-button-good ligungi-seek__action" onClick={() => onJoin(game)}>
          {t.home.join}
        </button>
      )}
    </li>
  );
};

/** A player's proposed scheduled games still open, on their profile; nothing when there are none. */
export const ProfileScheduled = ({ name }: { name: string }) => {
  const t = useT();
  const [games, setGames] = useState<readonly ScheduledGameView[]>([]);
  useEffect(() => {
    let alive = true;
    api
      .get<ScheduledGameView[]>(`/api/users/${encodeURIComponent(name)}/scheduled`)
      .then((list) => alive && setGames(list))
      .catch(() => alive && setGames([]));
    return () => {
      alive = false;
    };
  }, [name]);
  if (games.length === 0) return null;
  return (
    <section class="ligungi-card ligungi-profile__scheduled">
      <h2>{t.scheduled.profileTitle}</h2>
      <ul class="ligungi-seeks">
        {games.map((game) => (
          <ScheduledRow key={game.id} game={game} onJoin={null} />
        ))}
      </ul>
    </section>
  );
};
