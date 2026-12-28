// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ClientMessage, ServerMessage, Topic } from '@ligungi/protocol';
import { createStore } from './store.ts';

export type SocketStatus = 'connecting' | 'open' | 'closed';

const PING_MS = 25_000;
/** A connection that says nothing for this long after a ping, or that takes this long to open, is dead: the browser may not notice for minutes. */
const SILENCE_MS = 10_000;
/** The same after coming back to the page or to the network, when the player is about to use it. */
const PROBE_MS = 4_000;

/** Single WebSocket for the whole app, with reconnection and topic subscriptions. */
class Socket {
  readonly status = createStore<SocketStatus>('closed');
  #ws: WebSocket | null = null;
  readonly #topics = new Map<Topic, number>();
  readonly #listeners = new Set<(message: ServerMessage) => void>();
  #retry = 0;
  #ping: ReturnType<typeof setInterval> | null = null;
  #silence: ReturnType<typeof setTimeout> | null = null;
  #watching = false;
  #connection = 0;

  /** Counts the connections opened, to tell whether something was sent on the one in use. */
  get connection(): number {
    return this.#connection;
  }

  connect(): void {
    if (this.#ws) return;
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${protocol}://${window.location.host}/ws${this.#watching ? '?watch=1' : ''}`);
    this.#ws = ws;
    this.status.set('connecting');
    this.#expect(SILENCE_MS);
    ws.onopen = () => {
      this.#heard();
      this.#retry = 0;
      this.#connection++;
      this.status.set('open');
      for (const topic of this.#topics.keys()) this.#raw({ t: 'sub', topic });
      this.#ping = setInterval(() => this.#check(SILENCE_MS), PING_MS);
    };
    ws.onmessage = (event) => {
      this.#heard();
      const message = JSON.parse(String(event.data)) as ServerMessage;
      for (const listener of this.#listeners) listener(message);
    };
    ws.onclose = () => {
      this.#drop();
      const delay = Math.min(5000, 500 * 2 ** this.#retry++);
      setTimeout(() => this.connect(), delay);
    };
  }

  #heard(): void {
    if (this.#silence) clearTimeout(this.#silence);
    this.#silence = null;
  }

  /** Takes the connection for dead when nothing is heard within `ms`. */
  #expect(ms: number): void {
    this.#heard();
    this.#silence = setTimeout(() => this.reconnect(), ms);
  }

  #check(ms: number): void {
    if (this.#raw({ t: 'ping' })) this.#expect(ms);
  }

  #drop(): void {
    this.#heard();
    if (this.#ping) clearInterval(this.#ping);
    this.#ping = null;
    this.#ws = null;
    this.status.set('closed');
  }

  /** Opens another connection at once, without waiting for the browser to give up on this one. */
  reconnect(): void {
    const ws = this.#ws;
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onclose = null;
      ws.close();
      this.#drop();
    }
    this.connect();
  }

  /** The player or the network is back: connects now, or makes sure the connection that seems open still answers. */
  probe(): void {
    if (this.#ws) this.#check(PROBE_MS);
    else this.connect();
  }

  /** Reconnects so the server sees a new session cookie after login or logout. */
  reset(): void {
    this.#ws?.close();
  }

  /**
   * A streaming overlay only watches: the server never takes its connection for the player being on a page, so a
   * streamer who joined the Arena is not paired just for showing it. Reconnects at once when it changes, keeping the
   * subscriptions.
   */
  watch(on: boolean): void {
    if (this.#watching === on) return;
    this.#watching = on;
    if (this.#ws) this.reconnect();
  }

  subscribe(topic: Topic): () => void {
    const count = this.#topics.get(topic) ?? 0;
    this.#topics.set(topic, count + 1);
    if (count === 0) this.#raw({ t: 'sub', topic });
    return () => {
      const current = this.#topics.get(topic) ?? 0;
      if (current <= 1) {
        this.#topics.delete(topic);
        this.#raw({ t: 'unsub', topic });
      } else this.#topics.set(topic, current - 1);
    };
  }

  on(listener: (message: ServerMessage) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  send(message: ClientMessage): boolean {
    return this.#raw(message);
  }

  #raw(message: ClientMessage): boolean {
    if (this.#ws?.readyState !== WebSocket.OPEN) return false;
    this.#ws.send(JSON.stringify(message));
    return true;
  }
}

export const socket = new Socket();
