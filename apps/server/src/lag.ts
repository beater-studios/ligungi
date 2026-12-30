// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/** How often the wait of the event loop is sampled. */
const SAMPLE_MS = 1000;
/** How much each new sample weighs: the figure follows a slow spell within seconds, and a single hiccup barely moves it. */
const WEIGHT = 0.2;

const blend = (average: number, sample: number): number => average + (sample - average) * WEIGHT;

/**
 * How long the server takes to answer a move, for the connection page: what a message waits for its turn, since Node
 * handles one thing at a time, plus the time a move takes once its turn comes.
 */
export class ServerLag {
  #wait = 0;
  #work = 0;
  #timer: ReturnType<typeof setInterval> | null = null;

  start(): void {
    let last = performance.now();
    this.#timer = setInterval(() => {
      const now = performance.now();
      this.waited(now - last - SAMPLE_MS);
      last = now;
    }, SAMPLE_MS);
    this.#timer.unref();
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
  }

  waited(ms: number): void {
    this.#wait = blend(this.#wait, Math.max(0, ms));
  }

  worked(ms: number): void {
    this.#work = blend(this.#work, ms);
  }

  /** In whole milliseconds, never 0: an answer always takes something. */
  get ms(): number {
    return Math.max(1, Math.round(this.#wait + this.#work));
  }
}
