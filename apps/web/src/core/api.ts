// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ErrorCode } from '@ligungi/protocol';
import { errorText, getT } from '../i18n/index.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode | null;
  /** The whole error body, for the fields some codes carry (when a suspension ends, for example). */
  readonly data: Readonly<Record<string, unknown>>;

  constructor(status: number, code: ErrorCode | null, message: string, data: Readonly<Record<string, unknown>> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

/** Answers that say "not now" (signed out or signed in as someone else, held back, too many requests), which may change later. */
const LATER = new Set([401, 403, 408, 429]);

/**
 * Whether the server refused what was sent for good, so asking again changes nothing. Every refusal of the server carries
 * a code: an error without one comes from something in the way.
 */
export const refusedForGood = (error: unknown): error is ApiError =>
  error instanceof ApiError && error.code !== null && error.status >= 400 && error.status < 500 && !LATER.has(error.status);

/** Whether what was asked for does not exist, rather than having failed to load. */
export const notFound = (error: unknown): boolean => error instanceof ApiError && error.status === 404;

const extraHeaders: Record<string, string> = {};

/** Adds a header to every request from now on, as the Discord Activity does to say where the page runs. */
export const addRequestHeader = (name: string, value: string): void => {
  extraHeaders[name] = value;
};

/** A request that got no answer: no connection, or the server is out of reach. The browser's own message is in English and says little. */
export const unreachable = (): ApiError => new ApiError(0, null, getT().connection.pageText);

const ask = (method: string, path: string, body?: unknown): Promise<Response> =>
  fetch(path, {
    method,
    credentials: 'same-origin',
    headers: {
      ...(method === 'GET' ? {} : { 'content-type': 'application/json' }),
      ...extraHeaders,
    },
    ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
  }).catch(() => {
    throw unreachable();
  });

const request = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
  const res = await ask(method, path, body);
  const text = await res.text().catch(() => {
    throw unreachable();
  });
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // Something else answered in the server's place, such as the sign-in page of a public network.
    if (res.ok) throw unreachable();
  }
  if (!res.ok) throw refusal(res.status, data);
  return data as T;
};

/** A wait past which it is told in hours. */
const LONG_WAIT_MINUTES = 90;

/** How long until the server takes it again, when it says so and it is longer than the "wait a minute" of the message. */
const waitText = (retryAfter: unknown): string | null => {
  if (typeof retryAfter !== 'number' || retryAfter <= 60) return null;
  const minutes = Math.ceil(retryAfter / 60);
  const { tooManyAttempts } = getT();
  return minutes > LONG_WAIT_MINUTES ? tooManyAttempts.hours(Math.ceil(minutes / 60)) : tooManyAttempts.minutes(minutes);
};

const refusal = (status: number, data: unknown): ApiError => {
  const { code, error, retryAfter } = (data ?? {}) as { code?: ErrorCode; error?: string; retryAfter?: unknown };
  return new ApiError(status, code ?? null, waitText(retryAfter) ?? errorText(getT(), code, error), (data ?? {}) as Record<string, unknown>);
};

/** A file the server makes, to save with `saveFile`. */
const file = async (path: string): Promise<Blob> => {
  const res = await ask('GET', path);
  if (!res.ok) throw refusal(res.status, await res.json().catch(() => null));
  return res.blob().catch(() => {
    throw unreachable();
  });
};

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  delete: <T>(path: string) => request<T>('DELETE', path),
  file,
};
