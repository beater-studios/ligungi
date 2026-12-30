// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createApp } from './app.ts';
import { configWarnings, loadConfig } from './config.ts';

const config = loadConfig();
for (const warning of configWarnings(config)) console.warn(`WARNING: ${warning}`);
const app = createApp(config);
if (!config.ipHashKey) console.log('IP_HASH_KEY is not set: the networks of accounts are not recorded');
if (!config.twoFactorKey) console.log('TWO_FACTOR_KEY is not set: the keys of two-step verification are stored without encryption');

app.server.listen(config.port, config.host, () => {
  console.log(`ligungi server listening on http://${config.host}:${config.port}`);
});

/** How long closing may take; the deploy waits a little longer before it ends the process by force. */
const SHUTDOWN_MS = 10_000;
let closing = false;
const shutdown = () => {
  if (closing) return;
  closing = true;
  console.log('shutting down');
  setTimeout(() => {
    console.error('shutting down took too long');
    process.exit(1);
  }, SHUTDOWN_MS).unref();
  void app.close().then(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
