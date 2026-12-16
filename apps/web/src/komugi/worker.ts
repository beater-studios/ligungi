// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/** The worker Komugi's engine runs in, one script for the opponent and the analysis (the server's CSP names it). */
export const createKomugiWorker = () => new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
