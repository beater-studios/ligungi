// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ARENA, nextArenaStart, nextSwissStart, tournamentClock, type ArenaList, type ArenaView } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { arenaName, arenaPerks, arenaTime, countdown, useNow } from '../../arena/arena.ts';
import { Trophy } from '../../arena/Trophy.tsx';
import { api } from '../../core/api.ts';
import { usePageVisible } from '../../core/usePageVisible.ts';
import { speedText, useT } from '../../i18n/index.ts';
import { swissNext } from '../../swiss/swiss.ts';

/** How often the home page asks again, so the box turns from "next" to "in progress" on its own. */
const REFRESH_MS = 60_000;

/**
 * The weekly Arena on the home page: when the next one starts, or that one is running, with a button to it; below, one
 * line with the next Swiss tournament and its clock, worked out from its schedule.
 */
export const NextArena = () => {
  const t = useT();
  const a = t.arena;
  // undefined while the first answer is on its way; null when there is no Arena to show.
  const [arena, setArena] = useState<ArenaView | null | undefined>(undefined);
  const visible = usePageVisible();
  useEffect(() => {
    if (!visible) return;
    let live = true;
    const load = () =>
      api
        .get<ArenaList>('/api/arena')
        .then((list) => live && setArena(list.current))
        .catch(() => live && setArena((current) => current ?? null));
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [visible]);
  const now = useNow(Boolean(arena) && visible);
  if (arena === null) return null;
  // Until the answer arrives (and in the prerendered page), the card keeps its place with the next weekly Arena's fixed
  // settings, its lines hidden, so nothing below it moves when they fill in.
  const pending = arena === undefined;
  const running = arena?.status === 'started';
  const joined = arena?.standings.length ?? 0;
  const startsAt = arena?.startsAt ?? nextArenaStart(now);
  const lines = pending ? 'ligungi-home__pending' : undefined;
  const perks = arenaPerks(t, startsAt);
  return (
    <section class={`ligungi-card ligungi-home__arena${running ? ' is-live' : ''}`} aria-busy={pending}>
      <div class="ligungi-home__arena-head">
        <Trophy kind="arenaChampion" size={36} />
        <div>
          <span class="ligungi-home__arena-label">{running ? a.homeLive : a.homeNext}</span>
          <h2>{arenaName(t, startsAt)}</h2>
        </div>
      </div>
      <p class={lines}>
        {running && arena.endsAt !== null
          ? `${a.homeEnds(countdown(arena.endsAt - now))} · ${a.homePlaying(arena.standings.filter((s) => s.state === 'playing').length)}`
          : `${arenaTime(t, startsAt)} · ${a.homeStarts(countdown(startsAt - now))}`}
      </p>
      <p class={`ligungi-home__arena-meta${lines ? ` ${lines}` : ''}`}>
        {[
          t.modes[arena?.mode ?? ARENA.mode],
          speedText(t, { timeControl: arena?.timeControl ?? tournamentClock('arena', startsAt), daysPerMove: null }),
          a.minutes(arena?.durationMinutes ?? ARENA.durationMinutes),
          t.rated,
          a.homeJoined(joined),
        ].join(' · ')}
      </p>
      {perks && <p class="ligungi-arena__perks">{perks}</p>}
      <a class={`button${running ? ' ligungi-button-good' : ''}`} href={arena ? `/arena/${arena.id}` : '/arena'}>
        {running ? a.enterNow : arena?.you?.joined ? a.open : a.join}
      </a>
      <p class={`ligungi-home__swiss${lines ? ` ${lines}` : ''}`}>
        <a href="/swiss">{swissNext(t, nextSwissStart(now))}</a>
      </p>
    </section>
  );
};
