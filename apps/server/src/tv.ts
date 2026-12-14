// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { TV_CHANNELS, type TvChannel, type TvChannelView } from '@ligungi/protocol';
import type { Games } from './games.ts';
import type { GameRoom } from './room.ts';

/** How long a channel stays on a game that just ended, so viewers see the result before the next one. */
export const TV_LINGER_MS = 8_000;

const strength = (room: GameRoom) => (room.seats.white.rating ?? 1200) + (room.seats.black.rating ?? 1200);

/**
 * Live games for watching, strongest first, and the channels built on them. A channel keeps its game while it is played
 * and shortly after it ends, as on lichess: a stronger game starting elsewhere does not pull viewers away mid-game.
 */
export class Tv {
  readonly #games: Games;
  readonly #now: () => number;
  readonly #current = new Map<TvChannel, string>();

  constructor(games: Games, now: () => number) {
    this.#games = games;
    this.#now = now;
  }

  /** Games played live with at least one move (`Games.live`: no correspondence, untimed ones only while moving), strongest first. */
  live(): GameRoom[] {
    return this.#games
      .live()
      .filter((room) => room.plies > 0)
      .sort((a, b) => strength(b) - strength(a) || b.createdAt - a.createdAt);
  }

  /** Correspondence games with at least one move, the most recently moved first: their moves come days apart. */
  correspondence(): GameRoom[] {
    return this.#games
      .ongoing()
      .filter((room) => room.daysPerMove !== null && room.plies > 0)
      .sort((a, b) => b.lastMoveAt - a.lastMoveAt);
  }

  channels(): TvChannelView[] {
    const live = this.live();
    const correspondence = this.correspondence();
    return TV_CHANNELS.map((channel) => {
      const room =
        this.#keep(channel) ?? (channel === 'correspondence' ? correspondence[0] : live.find((candidate) => channel === 'best' || candidate.mode === channel));
      if (room) this.#current.set(channel, room.id);
      else this.#current.delete(channel);
      return { channel, game: room ? room.summary() : null };
    });
  }

  #keep(channel: TvChannel): GameRoom | undefined {
    const id = this.#current.get(channel);
    const room = id === undefined ? undefined : this.#games.get(id);
    if (!room || (room.daysPerMove !== null) !== (channel === 'correspondence')) return undefined;
    // An untimed game nobody moves in any more leaves its channel, as it leaves the live list.
    if (room.status === 'started') return channel === 'correspondence' || room.liveAt(this.#now()) ? room : undefined;
    if (room.status === 'ended' && room.endedAt !== null && this.#now() - room.endedAt < TV_LINGER_MS) return room;
    return undefined;
  }
}
