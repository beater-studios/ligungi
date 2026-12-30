// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Secrets the server has to read back (Discord's tokens, the keys of the authenticator apps) are stored encrypted with
 * AES-256-GCM (iv, tag, ciphertext) under a key kept outside the database, so a leaked backup gives none of them away.
 */
export const seal = (key: Buffer, text: string): string => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
};

/** Throws when the text was sealed with another key, or changed. */
export const unseal = (key: Buffer, sealed: string): string => {
  const raw = Buffer.from(sealed, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
};
