// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ServerMessage, Topic } from '@ligungi/protocol';
import type { WebSocket } from 'ws';
import type { Player } from './games.ts';
import { SOCKET_BUFFER_MAX } from './limits.ts';

export interface Client {
  readonly socket: WebSocket;
  readonly player: Player;
  /** The network it connects from (`limitKeyOf`), for the limit of connections per network. */
  readonly network: string;
  readonly topics: Set<Topic>;
  /**
   * Opened by a streaming overlay (`/ws?watch=1`): it only watches, so it never makes its player present in a game, on
   * the Arena page or in the lobby, even in a browser where the player is signed in.
   */
  readonly watching: boolean;
  alive: boolean;
  /** Messages received in the current window (`SOCKET_MESSAGES`), and when the window ends. */
  messages: { count: number; reset: number };
}

const index = <K>(map: Map<K, Set<Client>>, key: K, client: Client): void => {
  const set = map.get(key);
  if (set) set.add(client);
  else map.set(key, new Set([client]));
};

const drop = <K>(map: Map<K, Set<Client>>, key: K, client: Client): void => {
  const set = map.get(key);
  set?.delete(client);
  if (set?.size === 0) map.delete(key);
};

/** Topic-based fan-out over WebSocket clients. */
export class Hub {
  readonly #clients = new Set<Client>();
  readonly #topics = new Map<Topic, Set<Client>>();
  readonly #bySession = new Map<string, Set<Client>>();
  readonly #byUser = new Map<string, Set<Client>>();

  add(client: Client): void {
    this.#clients.add(client);
    index(this.#bySession, client.player.sessionId, client);
    if (client.player.userId !== null) index(this.#byUser, client.player.userId, client);
  }

  /** Removes the client and returns the topics it was subscribed to. */
  remove(client: Client): Topic[] {
    this.#clients.delete(client);
    drop(this.#bySession, client.player.sessionId, client);
    if (client.player.userId !== null) drop(this.#byUser, client.player.userId, client);
    const topics = [...client.topics];
    for (const topic of topics) this.unsubscribe(client, topic);
    return topics;
  }

  subscribe(client: Client, topic: Topic): void {
    client.topics.add(topic);
    index(this.#topics, topic, client);
  }

  unsubscribe(client: Client, topic: Topic): void {
    client.topics.delete(topic);
    drop(this.#topics, topic, client);
  }

  subscribers(topic: Topic): Client[] {
    return [...(this.#topics.get(topic) ?? [])];
  }

  clients(): Client[] {
    return [...this.#clients];
  }

  /** Every page an account has open, on any device. */
  ofUser(userId: string): Client[] {
    return [...(this.#byUser.get(userId) ?? [])];
  }

  /** Whether the session has a page open that is not only watching. */
  hasSession(sessionId: string): boolean {
    return [...(this.#bySession.get(sessionId) ?? [])].some((client) => !client.watching);
  }

  /** Distinct sessions connected right now. */
  onlineCount(): number {
    return this.#bySession.size;
  }

  send(client: Client, message: ServerMessage): void {
    const { socket } = client;
    if (socket.readyState !== socket.OPEN) return;
    // What a client does not read waits in memory: past this much it is gone or not reading, and its page reconnects.
    if (socket.bufferedAmount > SOCKET_BUFFER_MAX) socket.terminate();
    else socket.send(JSON.stringify(message));
  }

  publish(topic: Topic, build: (client: Client) => ServerMessage): void {
    for (const client of this.subscribers(topic)) this.send(client, build(client));
  }

  toSession(sessionId: string, userId: string | null, message: ServerMessage): void {
    const theirs = new Set([...(this.#bySession.get(sessionId) ?? []), ...(userId === null ? [] : this.ofUser(userId))]);
    for (const client of theirs) this.send(client, message);
  }
}
