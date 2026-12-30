// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify, type ECDH } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ChallengeView, GameView, PushInfo } from '@ligungi/protocol';
import { describe, expect, it } from 'vitest';
import { encryptPayload, generateVapidKeys, vapidAuthorization, vapidKeys, type PushConfig } from '../src/push.ts';
import { firstMove, signup, useServer, type Client } from './helpers.ts';

const b64 = (data: Buffer): string => data.toString('base64url');

/** The device's side of RFC 8291, written apart from the server's: reads the header, derives the keys and opens the record. */
const decrypt = (body: Buffer, device: ECDH, auth: Buffer): Buffer => {
  const salt = body.subarray(0, 16);
  const idLength = body[20]!;
  const serverPublic = body.subarray(21, 21 + idLength);
  const devicePublic = device.getPublicKey();
  const shared = device.computeSecret(serverPublic);
  const ikm = Buffer.from(hkdfSync('sha256', shared, auth, Buffer.concat([Buffer.from('WebPush: info\0'), devicePublic, serverPublic]), 32));
  const key = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const sealed = body.subarray(21 + idLength);
  const decipher = createDecipheriv('aes-128-gcm', key, nonce);
  decipher.setAuthTag(sealed.subarray(sealed.length - 16));
  const plain = Buffer.concat([decipher.update(sealed.subarray(0, sealed.length - 16)), decipher.final()]);
  expect(plain[plain.length - 1]).toBe(2);
  return plain.subarray(0, plain.length - 1);
};

const newDevice = (host = 'fcm.googleapis.com') => {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = randomBytes(16);
  const endpoint = `https://${host}/fcm/send/${randomBytes(12).toString('hex')}`;
  return { ecdh, auth, endpoint, json: { endpoint, keys: { p256dh: b64(ecdh.getPublicKey()), auth: b64(auth) } } };
};

const testConfig = (): PushConfig => {
  const keys = generateVapidKeys();
  return { ...vapidKeys(keys.publicKey, keys.privateKey), subject: 'mailto:test@example.com' };
};

describe('push encryption', () => {
  it('matches the example of RFC 8291', () => {
    const device = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' };
    const body = encryptPayload(Buffer.from('When I grow up, I want to be a watermelon'), device, {
      salt: Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url'),
      serverPrivateKey: Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url'),
    });
    expect(b64(body)).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  it('gives each push its own keys, which only the device can open', () => {
    const { ecdh, auth } = newDevice();
    const device = { p256dh: b64(ecdh.getPublicKey()), auth: b64(auth) };
    const first = encryptPayload(Buffer.from('{"kind":"turn"}'), device);
    const second = encryptPayload(Buffer.from('{"kind":"turn"}'), device);
    expect(first.equals(second)).toBe(false);
    expect(decrypt(first, ecdh, auth).toString()).toBe('{"kind":"turn"}');
  });

  it('signs a VAPID token for the push service, which the public key verifies', () => {
    const config = testConfig();
    const header = vapidAuthorization(config, 'https://fcm.googleapis.com/fcm/send/abc', 1_700_000_000_000);
    const [, token, key] = header.match(/^vapid t=([^,]+), k=(.+)$/)!;
    expect(key).toBe(config.publicKey);
    const [head, claims, signature] = token!.split('.');
    expect(JSON.parse(Buffer.from(claims!, 'base64url').toString())).toEqual({
      aud: 'https://fcm.googleapis.com',
      exp: 1_700_000_000 + 12 * 3600,
      sub: 'mailto:test@example.com',
    });
    const pub = Buffer.from(config.publicKey, 'base64url');
    const publicKey = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)) }, format: 'jwk' });
    expect(verify('sha256', Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature!, 'base64url'))).toBe(true);
  });

  it('refuses keys that do not make a pair', () => {
    const one = generateVapidKeys();
    const other = generateVapidKeys();
    expect(() => vapidKeys(one.publicKey, other.privateKey)).toThrow(/does not match/);
    expect(() => vapidKeys('abc', one.privateKey)).toThrow(/P-256/);
  });
});

type Sent = { url: string; headers: Record<string, string>; body: Buffer };

describe('push notifications', () => {
  const { start, client } = useServer();

  /** A server with push on, whose push services answer `status` and record what they got. */
  const startWithPush = async (status = 201, databasePath = ':memory:') => {
    const sent: Sent[] = [];
    const server = await start({
      databasePath,
      push: testConfig(),
      fetch: async (input, init) => {
        sent.push({ url: String(input), headers: init?.headers as Record<string, string>, body: Buffer.from(init?.body as Uint8Array) });
        return new Response(null, { status });
      },
    });
    return { server, sent };
  };

  const until = async (check: () => boolean): Promise<void> => {
    for (let i = 0; i < 100 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 10));
    expect(check()).toBe(true);
  };

  it('says whether push is on and turns it on only for a signed-in player on a push service', async () => {
    await start();
    const off = client();
    expect((await off.request<PushInfo>('GET', '/api/push')).data).toEqual({ publicKey: null });
    await signup(off, 'Gon');
    expect((await off.request('POST', '/api/push/subscribe', newDevice().json)).data).toMatchObject({ code: 'pushDisabled' });
  });

  it('accepts only push services, over HTTPS, with keys of the right size', async () => {
    const { server } = await startWithPush();
    const anon = client();
    expect((await anon.request<PushInfo>('GET', '/api/push')).data.publicKey).toMatch(/^[A-Za-z0-9_-]{87}$/);
    expect((await anon.request('POST', '/api/push/subscribe', newDevice().json)).data).toMatchObject({ code: 'loginRequired' });
    const a = client();
    await signup(a, 'Killua');
    const bad = (json: object) => a.request('POST', '/api/push/subscribe', json).then((r) => r.data);
    const device = newDevice();
    for (const endpoint of [
      'https://example.com/push',
      'http://fcm.googleapis.com/fcm/send/x',
      'https://fcm.googleapis.com:8443/x',
      'https://fcm.googleapis.com.evil.com/x',
      'https://user@fcm.googleapis.com/x',
    ]) {
      expect(await bad({ ...device.json, endpoint })).toMatchObject({ code: 'invalidPushSubscription' });
    }
    expect(await bad({ ...device.json, keys: { ...device.json.keys, auth: 'short' } })).toMatchObject({ code: 'invalidPushSubscription' });
    expect(await bad({ endpoint: device.endpoint })).toMatchObject({ code: 'invalidPushSubscription' });
    for (const host of ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'wns2-par02p.notify.windows.com', 'web.push.apple.com']) {
      expect((await a.request('POST', '/api/push/subscribe', newDevice(host).json)).data).toEqual({ ok: true });
    }
    const count = () => (server.app.db.prepare('select count(*) as n from push_subscriptions').get() as { n: number }).n;
    expect(count()).toBe(4);
    await a.request('POST', '/api/push/unsubscribe', { endpoint: device.endpoint });
    expect(count()).toBe(4);
  });

  it('keeps a device through a new password and forgets it on signing out', async () => {
    const { server } = await startWithPush();
    const a = client();
    await signup(a, 'Kurapika');
    expect((await a.request('POST', '/api/push/subscribe', newDevice().json)).data).toEqual({ ok: true });
    const count = () => (server.app.db.prepare('select count(*) as n from push_subscriptions').get() as { n: number }).n;
    expect((await a.request('POST', '/api/account/password', { current: 'segredo123', next: 'outrasenha1' })).status).toBe(200);
    expect(count()).toBe(1);
    const exported = (await a.request<{ pushDevices: unknown }>('GET', '/api/account/export')).data;
    expect(exported.pushDevices).toEqual([{ service: 'fcm.googleapis.com', since: expect.any(String) }]);
    await a.request('POST', '/api/logout');
    expect(count()).toBe(0);
  });

  it('tells a player away from the site that it is their move in a correspondence game', async () => {
    const { sent } = await startWithPush();
    const a = client();
    const b = client();
    await signup(a, 'Leorio');
    await signup(b, 'Pakunoda');
    const device = newDevice();
    expect((await b.request('POST', '/api/push/subscribe', device.json)).data).toEqual({ ok: true });
    // Pakunoda accepts without a page of the site open; Leorio, who plays first, watches the game.
    const created = await a.request<ChallengeView>('POST', '/api/challenges', {
      mode: 'intro',
      rated: false,
      timeControl: null,
      daysPerMove: 3,
      color: 'white',
    });
    const id = (await b.request<{ gameId: string }>('POST', `/api/challenges/${created.data.id}/accept`)).data.gameId;
    await a.connect();
    a.send({ t: 'sub', topic: `game:${id}` });
    const view = await a.waitGame(id);
    expect(sent).toEqual([]);
    a.send({ t: 'move', game: id, move: firstMove(view), ply: 0 });
    await a.waitGame(id, (game: GameView) => game.moves.length === 1);
    await until(() => sent.length === 1);
    const [push] = sent;
    expect(push!.url).toBe(device.endpoint);
    expect(push!.headers).toMatchObject({ 'content-encoding': 'aes128gcm', ttl: String(3 * 86_400), urgency: 'normal', topic: `turn-${id}` });
    expect(push!.headers.authorization).toMatch(/^vapid t=.+, k=.+$/);
    expect(JSON.parse(decrypt(push!.body, device.ecdh, device.auth).toString())).toEqual({ kind: 'turn', path: `/${id}`, name: 'Leorio', mode: 'intro' });
  });

  it('does not tell a turn again after a restart, when the game is only opened', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ligungi-push-'));
    const databasePath = join(dir, 'test.db');
    try {
      const first = await startWithPush(201, databasePath);
      const a = client();
      const b = client();
      await signup(a, 'Shalnark');
      await signup(b, 'Shizuku');
      await b.request('POST', '/api/push/subscribe', newDevice().json);
      const created = await a.request<ChallengeView>('POST', '/api/challenges', {
        mode: 'intro',
        rated: false,
        timeControl: null,
        daysPerMove: 1,
        color: 'white',
      });
      const id = (await b.request<{ gameId: string }>('POST', `/api/challenges/${created.data.id}/accept`)).data.gameId;
      await a.connect();
      a.send({ t: 'sub', topic: `game:${id}` });
      const view = await a.waitGame(id);
      a.send({ t: 'move', game: id, move: firstMove(view), ply: 0 });
      await until(() => first.sent.length === 1);
      a.disconnect();
      await first.server.close();

      const second = await startWithPush(201, databasePath);
      const back = client();
      back.cookie = a.cookie;
      await back.connect();
      // Opening the game changes Shalnark's presence, which goes out to the game like any other change.
      back.send({ t: 'sub', topic: `game:${id}` });
      expect((await back.waitGame(id)).moves).toHaveLength(1);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(second.sent).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('sends a challenge from a profile to a player away from the site, and forgets a device its push service no longer knows', async () => {
    const { server, sent } = await startWithPush(410);
    const a = client();
    const b = client();
    await signup(a, 'Hisoka');
    await signup(b, 'Illumi');
    const device = newDevice();
    await b.request('POST', '/api/push/subscribe', device.json);
    // A challenge from a profile needs its sender connected.
    await a.connect();
    const challenge = (
      await a.request<ChallengeView>('POST', '/api/challenges', {
        mode: 'advanced',
        rated: false,
        timeControl: null,
        daysPerMove: 7,
        color: 'white',
        to: 'illumi',
      })
    ).data;
    await until(() => sent.length === 1);
    expect(sent[0]!.headers).toMatchObject({ urgency: 'high', ttl: String(7 * 86_400), topic: `challenge-${challenge.id}`.slice(0, 32) });
    expect(JSON.parse(decrypt(sent[0]!.body, device.ecdh, device.auth).toString())).toEqual({
      kind: 'challenge',
      path: `/challenge/${challenge.id}`,
      name: 'Hisoka',
      mode: 'advanced',
    });
    // The push service answered 410: the device is gone.
    await until(() => (server.app.db.prepare('select count(*) as n from push_subscriptions').get() as { n: number }).n === 0);
  });

  it('sends one push for the challenges in a row from the same player, and one for those of another', async () => {
    const { server, sent } = await startWithPush();
    const [a, b, c] = [client(), client(), client()];
    await signup(a, 'Hisoka');
    await signup(b, 'Illumi');
    await signup(c, 'Gon');
    await b.request('POST', '/api/push/subscribe', newDevice().json);
    await a.connect();
    await c.connect();
    const challenge = async (from: Client) => {
      const body = { mode: 'intro', rated: false, timeControl: { initial: 600, increment: 5 }, color: 'white', to: 'illumi' };
      const response = await from.request<ChallengeView>('POST', '/api/challenges', body);
      expect(response.status).toBe(200);
      return response.data;
    };
    const first = await challenge(a);
    await until(() => sent.length === 1);
    expect((await a.request('DELETE', `/api/challenges/${first.id}`)).status).toBe(200);
    const second = await challenge(a);
    await challenge(c);
    await until(() => sent.length === 2);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sent).toHaveLength(2);
    // The one without a push still reaches the player.
    expect(server.app.lobby.challenge(second.id)?.status).toBe('open');
  });

  it('sends nothing to a player with a page of the site open', async () => {
    const { sent } = await startWithPush();
    const a = client();
    const b = client();
    await signup(a, 'Biscuit');
    await signup(b, 'Wing');
    await b.request('POST', '/api/push/subscribe', newDevice().json);
    await b.connect();
    await a.connect();
    expect(
      (await a.request('POST', '/api/challenges', { mode: 'intro', rated: false, timeControl: { initial: 600, increment: 5 }, color: 'white', to: 'wing' }))
        .status,
    ).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sent).toEqual([]);
  });
});
