// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

interface Waiting<A> {
  readonly id: number;
  readonly answer: (answer: A) => void;
  readonly failed: () => void;
}

/**
 * The page's side of a dedicated worker that answers one question at a time, each answer with the question's `id`. A
 * search given up on ends with its worker: a worker looks at the next question only once it is through with the one
 * before. One that fails (its script did not load, or the search threw) says so instead of leaving the page waiting.
 */
export class WorkerDesk<Q extends object, A extends object> {
  readonly #create: () => Worker;
  #worker: Worker | null = null;
  #waiting: Waiting<A> | null = null;
  #asked = 0;

  constructor(create: () => Worker) {
    this.#create = create;
  }

  /** Loads the worker ahead of the first question. */
  prepare(): void {
    try {
      this.#worker ??= this.#start();
    } catch {
      // Said when it is asked something.
    }
  }

  /** Asks, giving up on what was asked before. */
  ask(question: Q, answer: (answer: A) => void, failed: () => void): void {
    this.cancel();
    const id = ++this.#asked;
    this.#waiting = { id, answer, failed };
    try {
      this.#worker ??= this.#start();
      this.#worker.postMessage({ ...question, id });
    } catch {
      this.#fail();
    }
  }

  cancel(): void {
    if (this.#waiting) this.end();
  }

  end(): void {
    this.#waiting = null;
    this.#worker?.terminate();
    this.#worker = null;
  }

  #start(): Worker {
    const worker = this.#create();
    const mine = (handle: () => void) => () => worker === this.#worker && handle();
    worker.addEventListener('message', (event: MessageEvent<A & { readonly id: number }>) => {
      if (event.data.id !== this.#waiting?.id) return;
      const { answer } = this.#waiting;
      this.#waiting = null;
      answer(event.data);
    });
    worker.addEventListener(
      'error',
      mine(() => this.#fail()),
    );
    worker.addEventListener(
      'messageerror',
      mine(() => this.#fail()),
    );
    return worker;
  }

  #fail(): void {
    const waiting = this.#waiting;
    this.end();
    waiting?.failed();
  }
}
