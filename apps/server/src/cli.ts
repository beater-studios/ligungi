// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ChatHolds, chatCommand } from './chatHold.ts';
import { loadConfig } from './config.ts';
import { contributorCommand } from './contributors.ts';
import { openDatabase } from './db.ts';
import { DiscordLinks } from './discord.ts';
import { Moderation, moderatorCommand } from './moderation.ts';
import { generateVapidKeys } from './push.ts';
import { Users } from './users.ts';

/** Maintenance commands run on the server, next to the running app (same database). See docs/moderation.md. */
const args = process.argv.slice(2);
if (args[0] === 'push') {
  // Prints a new pair of VAPID keys for the server's environment (the private one stays secret); needs no database.
  if (args[1] !== 'keys') {
    console.log('usage: push keys');
    process.exitCode = 2;
  } else {
    const { publicKey, privateKey } = generateVapidKeys();
    console.log(`VAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey}`);
  }
  process.exit();
}
const config = loadConfig();
const db = openDatabase(config.databasePath);
if (args[0] === 'discord') {
  // Registers the Linked Roles fields with Discord; run once after setting the Discord variables, and when they change.
  if (args[1] !== 'metadata') {
    console.log('usage: discord metadata');
    process.exitCode = 2;
  } else {
    try {
      await new DiscordLinks(db, new Users(db, config.now), { config: config.discord, fetch: config.fetch, now: config.now }).registerMetadata();
      console.log('Linked Roles fields registered');
    } catch (error) {
      console.log(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  }
} else {
  // The app may be writing to the same database.
  db.exec('pragma busy_timeout = 5000');
  const users = new Users(db, config.now);
  const result =
    args[0] === 'chat'
      ? chatCommand(new ChatHolds(db, users, config.now), args)
      : args[0] === 'contributor'
        ? contributorCommand(users, args)
        : moderatorCommand(new Moderation(db, config.now), users, args);
  console.log(result.output);
  process.exitCode = result.code;
}
db.close();
