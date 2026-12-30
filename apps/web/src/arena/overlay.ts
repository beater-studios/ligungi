// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ArenaList, ArenaPlayerLook, ArenaView } from '@ligungi/protocol';
import { useCallback, useEffect, useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { serverNow } from '../core/serverClock.ts';

/** How long the result of an Arena stays on the overlay before the countdown to the next one. */
export const RESULT_MS = 30 * 60_000;
/** How long a finished game stays on screen, with its result, before the next one. */
export const NEXT_GAME_MS = 10_000;
/** How often the overlay looks for the Arena to show: it may be left open from one week to the next. */
export const CHECK_MS = 60_000;
/** How long each page of a long list stays. */
const PAGE_MS = 10_000;

/** The Arena to show: the one running, the one that ended a while ago, or else the next. */
export const overlayArena = ({ current, recent }: ArenaList, now: number): string | null => {
  const latest = recent[0];
  if (current?.status !== 'started' && latest?.finishedAt && now - latest.finishedAt < RESULT_MS) return latest.id;
  return current?.id ?? latest?.id ?? null;
};

export interface Followed {
  /** The game on screen. */
  readonly game: string | null;
  /** When the game on screen was first seen over. */
  readonly overAt: number | null;
  /** The one before it. */
  readonly last: string | null;
}

export const NO_GAME: Followed = { game: null, overAt: null, last: null };

/**
 * The game to show among the ones being played, strongest first: each stays until it ends, even if a stronger one
 * starts, and its result stays for a moment.
 */
export const followGames = (state: Followed, games: readonly string[], now: number): Followed => {
  if (state.game === null) return games[0] ? { ...state, game: games[0] } : state;
  if (games.includes(state.game)) return state.overAt === null ? state : { ...state, overAt: null };
  const overAt = state.overAt ?? now;
  if (now - overAt < NEXT_GAME_MS) return overAt === state.overAt ? state : { ...state, overAt };
  return { game: games[0] ?? null, overAt: null, last: state.game };
};

/** The game after `game` in the list, around its end: what a click on the small board brings up, so clicks go through them all. */
export const gameAfter = (games: readonly string[], game: string | null): string | null => {
  const at = game === null ? -1 : games.indexOf(game);
  const next = games[(at + 1) % games.length];
  return next && next !== game ? next : null;
};

/** The part of a long list on screen now, one page after the other. */
export const pageOf = <T>(list: readonly T[], size: number, now: number): readonly T[] => {
  const pages = Math.max(1, Math.ceil(list.length / size));
  const page = Math.floor(now / PAGE_MS) % pages;
  return list.slice(page * size, (page + 1) * size);
};

/** Which Arena the overlay shows (`id` names one for good), when the next one starts, and a way to ask again at once. */
export const useOverlayArena = (id: string | null): { readonly arena: string | null; readonly next: number | null; readonly check: () => void } => {
  const [found, setFound] = useState<{ arena: string | null; next: number | null }>({ arena: id, next: null });
  const check = useCallback(
    () =>
      void api
        .get<ArenaList>('/api/arena')
        .then((list) => setFound({ arena: id ?? overlayArena(list, serverNow()), next: list.current?.status === 'created' ? list.current.startsAt : null }))
        .catch(() => undefined),
    [id],
  );
  useEffect(() => {
    check();
    const timer = setInterval(check, CHECK_MS);
    return () => clearInterval(timer);
  }, [check]);
  return { ...found, check };
};

/**
 * The emblem, title and country of the Arena's players, by user id, asked again when someone new joins and when the
 * Arena ends, as the gold color leaves the last champion at that moment.
 */
export const usePlayerLooks = (view: ArenaView | null): ReadonlyMap<string, ArenaPlayerLook> => {
  const [looks, setLooks] = useState<ReadonlyMap<string, ArenaPlayerLook>>(new Map());
  const arena = view?.id;
  const players = view?.standings
    .map((s) => s.user.id)
    .sort()
    .join(' ');
  useEffect(() => {
    if (!arena || !players) return;
    let live = true;
    void api
      .get<ArenaPlayerLook[]>(`/api/arena/${arena}/players`)
      .then((list) => live && setLooks(new Map(list.map((player) => [player.user.id, player]))))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [arena, players, view?.status]);
  return looks;
};
