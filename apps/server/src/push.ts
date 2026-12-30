// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign, type KeyObject } from 'node:crypto';
import { PUSH_DEVICES_MAX, isPushEndpoint, type PushPayload, type PushSubscriptionInput } from '@ligungi/protocol';
import { transaction, type Db } from './db.ts';

/** The VAPID keys (RFC 8292) and the contact the push services see. */
export interface PushConfig {
  readonly publicKey: string;
  readonly privateKey: KeyObject;
  readonly subject: string;
}

const b64url = (data: Buffer | string): string => Buffer.from(data).toString('base64url');

/** A new pair of VAPID keys in base64url, for `node src/cli.ts push keys`. */
export const generateVapidKeys = (): { publicKey: string; privateKey: string } => {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const privateKey = ecdh.getPrivateKey();
  // A key with leading zero bytes comes back shorter; the stored form is always 32 bytes.
  return { publicKey: b64url(ecdh.getPublicKey()), privateKey: b64url(Buffer.concat([Buffer.alloc(32 - privateKey.length), privateKey])) };
};

/** Reads the VAPID keys, refusing a pair whose public key does not belong to the private key. */
export const vapidKeys = (publicKey: string, privateKey: string): Pick<PushConfig, 'publicKey' | 'privateKey'> => {
  const pub = Buffer.from(publicKey, 'base64url');
  const priv = Buffer.from(privateKey, 'base64url');
  if (pub.length !== 65 || pub[0] !== 4 || priv.length !== 32) throw new Error('VAPID keys must be a P-256 key pair in base64url (node src/cli.ts push keys)');
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(priv);
  if (!ecdh.getPublicKey().equals(pub)) throw new Error('VAPID_PUBLIC_KEY does not match VAPID_PRIVATE_KEY');
  const key = createPrivateKey({
    key: { kty: 'EC', crv: 'P-256', d: b64url(priv), x: b64url(pub.subarray(1, 33)), y: b64url(pub.subarray(33)) },
    format: 'jwk',
  });
  return { publicKey: b64url(pub), privateKey: key };
};

/** The `Authorization` header for an endpoint: a JWT signed with ES256 for the push service's origin, valid 12 hours. */
export const vapidAuthorization = (config: PushConfig, endpoint: string, now: number): string => {
  const header = b64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64url(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: config.subject }));
  const signature = sign('sha256', Buffer.from(`${header}.${claims}`), { key: config.privateKey, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${header}.${claims}.${b64url(signature)}, k=${config.publicKey}`;
};

const RECORD_SIZE = 4096;

/**
 * Encrypts a payload for one device (RFC 8291, `aes128gcm` from RFC 8188, as a single record). `salt` and
 * `serverPrivateKey` are random unless given, which only the tests do, to check the RFC's example.
 */
export const encryptPayload = (
  payload: Buffer,
  device: { readonly p256dh: string; readonly auth: string },
  fixed: { readonly salt?: Buffer; readonly serverPrivateKey?: Buffer } = {},
): Buffer => {
  const devicePublic = Buffer.from(device.p256dh, 'base64url');
  const authSecret = Buffer.from(device.auth, 'base64url');
  const ecdh = createECDH('prime256v1');
  if (fixed.serverPrivateKey) ecdh.setPrivateKey(fixed.serverPrivateKey);
  else ecdh.generateKeys();
  const serverPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(devicePublic);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), devicePublic, serverPublic]);
  const ikm = Buffer.from(hkdfSync('sha256', shared, authSecret, keyInfo, 32));
  const salt = fixed.salt ?? randomBytes(16);
  const key = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const cipher = createCipheriv('aes-128-gcm', key, nonce);
  // 0x02 marks the last (and only) record, with no padding after it.
  const sealed = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header[20] = serverPublic.length;
  return Buffer.concat([header, serverPublic, sealed]);
};

export interface PushOptions {
  /** The app's settings; null runs the site without push. */
  readonly config: PushConfig | null;
  /** Calls the push services; tests pass a fake. */
  readonly fetch: typeof fetch;
  readonly now: () => number;
}

/** How a push is delivered: how long the push service keeps it for a device that is offline, and how soon it wakes it. */
export interface PushDelivery {
  readonly ttlSeconds: number;
  readonly urgency: 'normal' | 'high';
  /** A newer push with the same topic replaces one not yet delivered (up to 32 characters of base64url). */
  readonly topic: string;
}

type Row = { endpoint: string; p256dh: string; auth: string };

const logFailure = (what: string, error: unknown): void => {
  console.warn(`push: ${what} failed: ${error instanceof Error ? error.message : String(error)}`);
};

const SEND_TIMEOUT_MS = 10_000;
/** A device is forgotten after this many refused deliveries in a row: not at the first, which may be a passing mistake in the server's own keys. */
const REFUSALS_MAX = 10;
/** The answers of a push service that refuses the message itself, not one that is busy or failing. */
const REFUSED = new Set([400, 401, 403]);

/** Whether a device's public key is a point of the P-256 curve; nothing can be encrypted for any other. */
export const isDeviceKey = (p256dh: string): boolean => {
  try {
    const ecdh = createECDH('prime256v1');
    ecdh.generateKeys();
    ecdh.computeSecret(Buffer.from(p256dh, 'base64url'));
    return true;
  } catch {
    return false;
  }
};

/**
 * The devices where each player turned on notifications with the site closed. A device belongs to the session that
 * turned it on: signing out there, or the session ending in any other way, forgets it.
 */
export class Push {
  readonly #db: Db;
  readonly #config: PushConfig | null;
  readonly #fetch: typeof fetch;
  readonly #now: () => number;

  constructor(db: Db, options: PushOptions) {
    this.#db = db;
    this.#config = options.config;
    this.#fetch = options.fetch;
    this.#now = options.now;
  }

  get publicKey(): string | null {
    return this.#config?.publicKey ?? null;
  }

  /**
   * Saves the device for the player, moving it from whoever had it before (another account in the same browser). Each
   * visit of a device saves it again, so past `PUSH_DEVICES_MAX` the ones not seen for longest go.
   */
  subscribe(userId: string, sessionId: string, device: PushSubscriptionInput): void {
    transaction(this.#db, () => {
      this.#db
        .prepare(
          `insert into push_subscriptions (endpoint, user_id, session_id, p256dh, auth, created_at) values (?, ?, ?, ?, ?, ?)
           on conflict (endpoint) do update set user_id = excluded.user_id, session_id = excluded.session_id, p256dh = excluded.p256dh, auth = excluded.auth,
             created_at = excluded.created_at,
             refused = case when p256dh = excluded.p256dh and auth = excluded.auth then refused else 0 end`,
        )
        .run(device.endpoint, userId, sessionId, device.p256dh, device.auth, this.#now());
      this.#db
        .prepare(
          'delete from push_subscriptions where user_id = ?1 and endpoint not in (select endpoint from push_subscriptions where user_id = ?1 order by created_at desc, rowid desc limit ?2)',
        )
        .run(userId, PUSH_DEVICES_MAX);
    });
  }

  unsubscribe(userId: string, endpoint: string): void {
    this.#db.prepare('delete from push_subscriptions where user_id = ? and endpoint = ?').run(userId, endpoint);
  }

  /** What the data download says about the devices: the push service and when each was turned on, never the keys. */
  exportFor(userId: string): Array<{ service: string; createdAt: number }> {
    const rows = this.#db.prepare('select endpoint, created_at from push_subscriptions where user_id = ? order by created_at').all(userId) as Array<{
      endpoint: string;
      created_at: number;
    }>;
    return rows.map((row) => ({ service: new URL(row.endpoint).hostname, createdAt: row.created_at }));
  }

  /**
   * Sends the payload to every device of the player, best effort: a device the push service no longer knows is
   * forgotten, any other failure is logged.
   */
  async send(userId: string, payload: PushPayload, delivery: PushDelivery): Promise<void> {
    const config = this.#config;
    if (!config) return;
    // Nobody waits for the result, so a failure must end here.
    try {
      const rows = this.#db.prepare('select endpoint, p256dh, auth from push_subscriptions where user_id = ?').all(userId) as Row[];
      const body = Buffer.from(JSON.stringify(payload));
      await Promise.all(rows.map((row) => this.#deliver(config, userId, row, body, delivery)));
    } catch (error) {
      logFailure('sending', error);
    }
  }

  async #deliver(config: PushConfig, userId: string, row: Row, payload: Buffer, delivery: PushDelivery): Promise<void> {
    // Checked when saved too; checked again so nothing but a push service is ever called.
    if (!isPushEndpoint(row.endpoint)) {
      this.unsubscribe(userId, row.endpoint);
      return;
    }
    let body: Buffer;
    try {
      body = encryptPayload(payload, row);
    } catch (error) {
      logFailure(`encrypting for ${new URL(row.endpoint).hostname}`, error);
      this.unsubscribe(userId, row.endpoint);
      return;
    }
    try {
      const response = await this.#fetch(row.endpoint, {
        method: 'POST',
        headers: {
          authorization: vapidAuthorization(config, row.endpoint, this.#now()),
          'content-encoding': 'aes128gcm',
          'content-type': 'application/octet-stream',
          ttl: String(delivery.ttlSeconds),
          urgency: delivery.urgency,
          topic: delivery.topic.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32),
        },
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
      // Nothing in the answer is needed; dropping it frees the connection.
      await response.body?.cancel().catch(() => undefined);
      if (response.status === 404 || response.status === 410) this.unsubscribe(userId, row.endpoint);
      else if (response.ok) this.#db.prepare('update push_subscriptions set refused = 0 where endpoint = ? and refused > 0').run(row.endpoint);
      else logFailure(`sending to ${new URL(row.endpoint).hostname}`, new Error(`HTTP ${response.status}`));
      if (REFUSED.has(response.status)) {
        this.#db.prepare('update push_subscriptions set refused = refused + 1 where endpoint = ?').run(row.endpoint);
        this.#db.prepare('delete from push_subscriptions where endpoint = ? and refused >= ?').run(row.endpoint, REFUSALS_MAX);
      }
    } catch (error) {
      logFailure(`sending to ${new URL(row.endpoint).hostname}`, error);
    }
  }
}
