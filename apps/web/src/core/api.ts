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

const extraHeaders: Record<string, string> = {};

/** Adds a header to every request from now on, as the Discord Activity does to say where the page runs. */
export const addRequestHeader = (name: string, value: string): void => {
  extraHeaders[name] = value;
};

const request = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: {
      ...(method === 'GET' ? {} : { 'content-type': 'application/json' }),
      ...extraHeaders,
    },
    ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok) {
    const { code, error } = (data ?? {}) as { code?: ErrorCode; error?: string };
    throw new ApiError(res.status, code ?? null, errorText(getT(), code, error), (data ?? {}) as Record<string, unknown>);
  }
  return data as T;
};

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  delete: <T>(path: string) => request<T>('DELETE', path),
};
