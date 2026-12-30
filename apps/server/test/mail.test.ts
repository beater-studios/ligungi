// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer as createNetServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as createTlsServer, TLSSocket } from 'node:tls';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { openDatabase } from '../src/db.ts';
import { Emails, mailboxKey, type EmailsOptions } from '../src/emails.ts';
import { composeMail, mailLang } from '../src/mail-texts.ts';
import {
  buildMessage,
  ConsoleTransport,
  encodeHeader,
  MemoryTransport,
  oneMailbox,
  parseSender,
  SmtpError,
  SmtpTransport,
  type MailMessage,
  type MailRoutes,
  type SmtpConfig,
} from '../src/mail.ts';
import { Users } from '../src/users.ts';

/** A self-signed certificate for `localhost`, made for this run; the tests are skipped where openssl is missing. */
const certificate = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'ligungi-smtp-'));
  try {
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-keyout',
        join(dir, 'key.pem'),
        '-out',
        join(dir, 'cert.pem'),
        '-days',
        '1',
        '-subj',
        '/CN=localhost',
        '-addext',
        'subjectAltName=DNS:localhost',
      ],
      { stdio: 'ignore' },
    );
    return { key: readFileSync(join(dir, 'key.pem'), 'utf8'), cert: readFileSync(join(dir, 'cert.pem'), 'utf8') };
  } catch {
    return null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
})();

interface Session {
  /** Every line the client sent, in order, with whether it came over TLS. */
  readonly lines: Array<{ readonly line: string; readonly secure: boolean }>;
  data: string;
}

interface FakeOptions {
  readonly implicitTls: boolean;
  readonly starttls: boolean;
  readonly auth: string;
  /** A code to answer the AUTH with instead of 235. */
  readonly authReply?: number;
  /** Said in the same breath as the answer to STARTTLS. */
  readonly injected?: string;
}

/** An SMTP server just big enough for the client: EHLO, STARTTLS, AUTH PLAIN and LOGIN, MAIL, RCPT, DATA and QUIT. */
const fakeSmtp = async (options: FakeOptions): Promise<{ readonly port: number; readonly sessions: Session[]; close(): Promise<void> }> => {
  const sessions: Session[] = [];
  const serve = (plain: Socket, secureFromStart: boolean) => {
    const session: Session = { lines: [], data: '' };
    sessions.push(session);
    let socket: Socket = plain;
    let secure = secureFromStart;
    let buffer = '';
    let mode: 'command' | 'data' | 'login-user' | 'login-pass' = 'command';
    const reply = (text: string) => socket.write(`${text}\r\n`);
    const onLine = (line: string) => {
      if (mode === 'data') {
        if (line === '.') {
          mode = 'command';
          reply('250 queued');
        } else session.data += `${line.replace(/^\./, '')}\r\n`;
        return;
      }
      session.lines.push({ line, secure });
      if (mode === 'login-user') {
        mode = 'login-pass';
        return reply('334 UGFzc3dvcmQ6');
      }
      if (mode === 'login-pass') {
        mode = 'command';
        return reply(`${options.authReply ?? 235} done`);
      }
      const verb = line.split(' ')[0]!.toUpperCase();
      if (verb === 'EHLO') {
        const extensions = [...(options.starttls && !secure ? ['STARTTLS'] : []), ...(options.auth ? [`AUTH ${options.auth}`] : []), '8BITMIME'];
        return reply(['250-fake.test', ...extensions.map((ext, i) => `250${i === extensions.length - 1 ? ' ' : '-'}${ext}`)].join('\r\n'));
      }
      if (verb === 'STARTTLS') {
        reply(['220 go ahead', ...(options.injected ? [options.injected] : [])].join('\r\n'));
        socket.removeListener('data', onData);
        socket = new TLSSocket(plain, { isServer: true, key: certificate!.key, cert: certificate!.cert });
        secure = true;
        buffer = '';
        socket.on('data', onData);
        return;
      }
      if (verb === 'AUTH') {
        if (line.toUpperCase().startsWith('AUTH LOGIN')) {
          mode = 'login-user';
          return reply('334 VXNlcm5hbWU6');
        }
        return reply(`${options.authReply ?? 235} done`);
      }
      if (verb === 'MAIL' || verb === 'RCPT') return reply('250 ok');
      if (verb === 'DATA') {
        mode = 'data';
        return reply('354 go');
      }
      if (verb === 'QUIT') {
        reply('221 bye');
        socket.end();
        return;
      }
      reply('502 unknown');
    };
    const onData = (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      let end: number;
      while ((end = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        onLine(line);
      }
    };
    socket.on('data', onData);
    socket.on('error', () => undefined);
    reply('220 fake.test ESMTP');
  };
  const server: Server = options.implicitTls
    ? createTlsServer({ key: certificate!.key, cert: certificate!.cert }, (socket) => serve(socket, true))
    : createNetServer((socket) => serve(socket, false));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: (server.address() as AddressInfo).port,
    sessions,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
};

const message: MailMessage = {
  to: 'gon@example.com',
  subject: 'Confirme seu e-mail no ligungi',
  text: 'Olá, Gon.\n\nhttps://ligungi.test/x',
  html: '<p>Olá</p>',
};

const decodeParts = (data: string): string[] =>
  [...data.matchAll(/Content-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)\r\n--/g)].map((match) =>
    Buffer.from(match[1]!.replace(/\r\n/g, ''), 'base64').toString('utf8'),
  );

let fake: Awaited<ReturnType<typeof fakeSmtp>> | undefined;
afterEach(async () => {
  await fake?.close();
  fake = undefined;
});

const transport = (port: number, overrides: Partial<SmtpConfig> = {}) =>
  new SmtpTransport({
    host: 'localhost',
    port,
    security: 'tls',
    user: 'mailer',
    password: 's3cret!',
    from: 'ligungi <no-reply@ligungi.test>',
    ca: certificate?.cert ?? '',
    timeoutMs: 5000,
    ...overrides,
  });

describe.skipIf(!certificate)('the SMTP client', () => {
  it('sends over implicit TLS with AUTH PLAIN: the envelope, the headers and both parts', async () => {
    fake = await fakeSmtp({ implicitTls: true, starttls: false, auth: 'PLAIN LOGIN' });
    await transport(fake.port).send(message);
    const [session] = fake.sessions;
    const lines = session!.lines.map((entry) => entry.line);
    expect(lines[0]).toBe('EHLO ligungi.test');
    expect(lines[1]).toBe(`AUTH PLAIN ${Buffer.from('\0mailer\0s3cret!').toString('base64')}`);
    expect(lines.slice(2)).toEqual(['MAIL FROM:<no-reply@ligungi.test>', 'RCPT TO:<gon@example.com>', 'DATA', 'QUIT']);
    expect(session!.lines.every((entry) => entry.secure)).toBe(true);
    expect(session!.data).toContain('From: "ligungi" <no-reply@ligungi.test>\r\n');
    expect(session!.data).toContain('To: gon@example.com\r\n');
    expect(session!.data).toContain(`Subject: ${encodeHeader(message.subject)}\r\n`);
    expect(session!.data).toMatch(/Message-ID: <[0-9a-f]{32}@ligungi\.test>/);
    expect(decodeParts(session!.data)).toEqual([message.text, message.html]);
  });

  it('upgrades a plain connection with STARTTLS before anything else, then uses AUTH LOGIN', async () => {
    fake = await fakeSmtp({ implicitTls: false, starttls: true, auth: 'LOGIN' });
    await transport(fake.port, { security: 'starttls' }).send(message);
    const [session] = fake.sessions;
    expect(session!.lines.filter((entry) => !entry.secure).map((entry) => entry.line)).toEqual(['EHLO ligungi.test', 'STARTTLS']);
    expect(session!.lines.filter((entry) => entry.secure).map((entry) => entry.line)).toEqual([
      'EHLO ligungi.test',
      'AUTH LOGIN',
      Buffer.from('mailer').toString('base64'),
      Buffer.from('s3cret!').toString('base64'),
      'MAIL FROM:<no-reply@ligungi.test>',
      'RCPT TO:<gon@example.com>',
      'DATA',
      'QUIT',
    ]);
  });

  it('refuses to go on in clear when the server offers no STARTTLS', async () => {
    fake = await fakeSmtp({ implicitTls: false, starttls: false, auth: 'PLAIN' });
    await expect(transport(fake.port, { security: 'starttls' }).send(message)).rejects.toThrow('smtp server does not offer STARTTLS');
    expect(fake.sessions[0]!.lines.map((entry) => entry.line)).toEqual(['EHLO ligungi.test']);
  });

  it('refuses what a server says along with the answer to STARTTLS, before the encryption', async () => {
    fake = await fakeSmtp({ implicitTls: false, starttls: true, auth: 'PLAIN', injected: '250 injected' });
    await expect(transport(fake.port, { security: 'starttls' }).send(message)).rejects.toThrow('smtp server spoke before TLS');
    expect(fake.sessions[0]!.lines.map((entry) => entry.line)).toEqual(['EHLO ligungi.test', 'STARTTLS']);
  });

  it('gives up a server that accepts the connection and never finishes the TLS handshake', async () => {
    const silent = createNetServer(() => {});
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    const { port } = silent.address() as AddressInfo;
    const sending = transport(port, { host: '127.0.0.1', timeoutMs: 50 }).send(message);
    await expect(sending).rejects.toMatchObject({ message: 'smtp timeout', outcome: 'later' });
    silent.close();
  });

  it('checks the certificate', async () => {
    fake = await fakeSmtp({ implicitTls: true, starttls: false, auth: 'PLAIN' });
    // Without the test's authority, the self-signed certificate is refused.
    await expect(
      new SmtpTransport({ host: 'localhost', port: fake.port, security: 'tls', user: null, password: null, from: 'no-reply@ligungi.test' }).send(message),
    ).rejects.toThrow();
  });

  it('says which step failed and its code, never the credentials', async () => {
    fake = await fakeSmtp({ implicitTls: true, starttls: false, auth: 'PLAIN', authReply: 535 });
    const error = await transport(fake.port)
      .send(message)
      .then(
        () => null,
        (reason: unknown) => reason as Error,
      );
    expect(error?.message).toBe('smtp AUTH PLAIN answered 535');
    expect(error?.message).not.toContain('s3cret');
    await fake.close();
    const other = await fakeSmtp({ implicitTls: true, starttls: false, auth: 'CRAM-MD5' });
    fake = other;
    await expect(transport(other.port).send(message)).rejects.toThrow('smtp server offers neither AUTH PLAIN nor LOGIN');
  });

  it('sends without signing in when no user is set', async () => {
    fake = await fakeSmtp({ implicitTls: true, starttls: false, auth: '' });
    await transport(fake.port, { user: null, password: null }).send(message);
    expect(fake.sessions[0]!.lines.map((entry) => entry.line)).toEqual([
      'EHLO ligungi.test',
      'MAIL FROM:<no-reply@ligungi.test>',
      'RCPT TO:<gon@example.com>',
      'DATA',
      'QUIT',
    ]);
  });
});

describe('the message', () => {
  it('reads the sender as written in MAIL_FROM', () => {
    expect(parseSender('no-reply@ligungi.test')).toEqual({ name: null, address: 'no-reply@ligungi.test' });
    expect(parseSender('"ligungi" <no-reply@ligungi.test>')).toEqual({ name: 'ligungi', address: 'no-reply@ligungi.test' });
    expect(parseSender('ligungi')).toBeNull();
    expect(() => new SmtpTransport({ host: 'x', port: 465, security: 'tls', user: null, password: null, from: 'nobody' })).toThrow('MAIL_FROM');
  });

  it('encodes what is not ASCII and refuses line breaks in headers', () => {
    expect(encodeHeader('Hello')).toBe('Hello');
    const long = encodeHeader('Ação '.repeat(20));
    expect(long.split('\r\n ').every((word) => /^=\?UTF-8\?B\?[\w+/=]+\?=$/.test(word) && word.length <= 75)).toBe(true);
    const built = buildMessage('Árbitro <a@b.co>', message, new Date(Date.UTC(2026, 11, 22, 12)));
    expect(built).toContain('From: =?UTF-8?B?');
    expect(built).toContain('Date: Tue, 22 Dec 2026 12:00:00 +0000');
    expect(() => buildMessage('a@b.co', { ...message, to: 'gon@example.com\r\nBcc: x@y.co' })).toThrow();
  });

  it('is written in the language asked, else the browser one, else English', () => {
    expect(mailLang('pt', 'es')).toBe('pt');
    expect(mailLang('fr', 'fr-FR, es;q=0.8')).toBe('es');
    expect(mailLang(undefined, 'pt-BR,pt;q=0.9')).toBe('pt');
    expect(mailLang(undefined, 'es;q=0.3, pt;q=0.8')).toBe('pt');
    expect(mailLang(42, undefined)).toBe('en');
    const mail = composeMail('reset', 'es', 'a@b.co', 'Gon', 'https://ligungi.test/account/reset?token=x&y=<z>', 'https://ligungi.test');
    expect(mail.text).toContain('Hola, Gon:\n\nPara elegir');
    expect(mail.html).toContain('href="https://ligungi.test/account/reset?token=x&amp;y=&lt;z&gt;"');
    // The button, its label in the language, and the logo from the site.
    expect(mail.html).toContain('>Elegir nueva contraseña</a>');
    expect(mail.html).toContain('src="https://ligungi.test/email/logo.png"');
    // A notice has no link to act on, only the site's own in the footer.
    const notice = composeMail('changeNotice', 'en', 'a@b.co', 'Gon', null, 'https://ligungi.test');
    expect(notice.text).not.toContain('token=');
    expect(notice.html).not.toContain('Choose a new password');
  });
});

describe('sending', () => {
  const restore: Array<() => void> = [];
  afterEach(() => restore.splice(0).forEach((undo) => undo()));

  const DAY = 24 * 60 * 60_000;
  /** An account and an `Emails` on a fresh database, at a time the test moves; the mailboxes are `mail`. */
  const setup = (mail: MailRoutes, options: Partial<EmailsOptions> = {}) => {
    const db = openDatabase(':memory:');
    const user = new Users(db, Date.now).create('Gon', 'x')!;
    const clock = { now: Date.UTC(2026, 11, 23, 12) };
    const make = () => new Emails(db, { now: () => clock.now, mail, origin: 'https://ligungi.test', ...options });
    const count = () => (db.prepare('select count(*) as n from mail_sends').get() as { n: number }).n;
    return { db, user, clock, make, count };
  };
  /** One transport, a mailbox per flow unless `shared` puts several in one. */
  const split = (transport = new MemoryTransport(), shared: Partial<Record<'signup' | 'password' | 'email', string>> = {}): MailRoutes => ({
    signup: { mailbox: shared.signup ?? 'signup@ligungi.test', transport },
    password: { mailbox: shared.password ?? 'password@ligungi.test', transport },
    email: { mailbox: shared.email ?? 'email@ligungi.test', transport },
  });

  it('counts the emails of each mailbox in the database, so a restart does not start the cap over, and lets them back after a day', () => {
    const { db, user, clock, make } = setup(oneMailbox(new MemoryTransport()), { dailyCap: 1, resetReserve: 0 });
    make().issue(user.id, 'verify', 'gon@example.com', 'en');
    const restarted = make();
    expect(restarted.available('signup')).toBe(false);
    clock.now += DAY;
    expect(restarted.available('signup')).toBe(true);
    db.close();
  });

  it('records the flow and the mailbox of each email, never whom it went to, and forgets them after 30 days', () => {
    const { db, user, clock, make, count } = setup(split());
    const emails = make();
    emails.issue(user.id, 'verify', 'gon@example.com', 'en');
    emails.issue(user.id, 'reset', 'gon@example.com', 'en');
    clock.now += DAY;
    emails.issue(user.id, 'change', 'gon2@example.com', 'en');
    expect(
      db
        .prepare('select * from mail_sends order by at, flow')
        .all()
        .map((row) => ({ ...row })),
    ).toEqual([
      { at: clock.now - DAY, flow: 'password', mailbox: 'password@ligungi.test', failed: 0 },
      { at: clock.now - DAY, flow: 'signup', mailbox: 'signup@ligungi.test', failed: 0 },
      { at: clock.now, flow: 'email', mailbox: 'email@ligungi.test', failed: 0 },
    ]);
    expect(JSON.stringify(db.prepare('select * from mail_sends').all())).not.toContain('gon');
    clock.now += 29 * DAY - 1;
    emails.sweep();
    expect(count()).toBe(3);
    clock.now += 1;
    emails.sweep();
    expect(count()).toBe(1);
    db.close();
  });

  it('gives each mailbox its own cap: one flow at its cap does not stop the others', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    restore.push(() => warned.mockRestore());
    const transport = new MemoryTransport();
    const { db, user, make } = setup(split(transport), { dailyCap: 2 });
    const emails = make();
    emails.issue(user.id, 'verify', 'gon@example.com', 'en');
    expect(emails.available('signup')).toBe(true);
    // Room for one more, not for the two emails of a change.
    emails.issue(user.id, 'change', 'gon2@example.com', 'en');
    expect(emails.available('email', 2)).toBe(false);
    expect(emails.available('email')).toBe(true);
    emails.issue(user.id, 'verify', 'gon@example.com', 'en');
    expect(emails.available('signup')).toBe(false);
    expect(emails.available('password')).toBe(true);
    expect(emails.available('email')).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(transport.outbox).toHaveLength(3);
    db.close();
  });

  it('keeps a reserve for password resets only in a mailbox the password flow shares', () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    restore.push(() => warned.mockRestore());
    const shared = setup(split(new MemoryTransport(), { signup: 'one@ligungi.test', password: 'one@ligungi.test' }), { dailyCap: 3, resetReserve: 1 });
    const emails = shared.make();
    emails.issue(shared.user.id, 'verify', 'gon@example.com', 'en');
    emails.issue(shared.user.id, 'verify', 'gon@example.com', 'en');
    expect(emails.available('signup')).toBe(false);
    expect(emails.available('password')).toBe(true);
    // The email flow has its own mailbox, with no reserve to keep.
    expect(emails.usage().map(({ address, flows, cap, reserve, sent }) => ({ address, flows, cap, reserve, sent }))).toEqual([
      { address: 'one@ligungi.test', flows: ['signup', 'password'], cap: 3, reserve: 1, sent: 2 },
      { address: 'email@ligungi.test', flows: ['email'], cap: 3, reserve: 0, sent: 0 },
    ]);
    shared.db.close();
    // Signup and email share a mailbox without the password flow: no reserve, the whole cap for both.
    const apart = setup(split(new MemoryTransport(), { signup: 'one@ligungi.test', email: 'one@ligungi.test' }), { dailyCap: 3, resetReserve: 1 });
    const other = apart.make();
    for (let i = 0; i < 2; i++) other.issue(apart.user.id, 'verify', 'gon@example.com', 'en');
    expect(other.available('email')).toBe(true);
    expect(other.usage()[0]!.reserve).toBe(0);
    apart.db.close();
  });

  it("uses the plan's caps unless given, and logs the first refusal of each hour per mailbox", () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    restore.push(() => warned.mockRestore());
    const { db, user, clock, make } = setup(oneMailbox(new MemoryTransport(), 'all@ligungi.test'));
    const free = make();
    expect(free.usage()[0]).toMatchObject({ cap: 95, reserve: 10 });
    expect(new Emails(db, { now: () => clock.now, mail: oneMailbox(new MemoryTransport()), origin: 'x', plan: 'business' }).usage()[0]).toMatchObject({
      cap: 980,
      reserve: 80,
    });
    for (let i = 0; i < 85; i++) free.issue(user.id, 'verify', 'gon@example.com', 'en');
    expect(free.available('signup')).toBe(false);
    expect(free.available('email')).toBe(false);
    expect(free.available('password')).toBe(true);
    expect(warned).toHaveBeenCalledTimes(1);
    expect(warned.mock.calls[0]![0]).toBe('mail daily cap reached for all@ligungi.test: 85 emails in the last 24 hours (signup)');
    clock.now += 60 * 60_000;
    expect(free.available('signup')).toBe(false);
    expect(warned).toHaveBeenCalledTimes(2);
    db.close();
  });

  it('shows the moderators one number per day of the last 30, in UTC days, oldest first', () => {
    const { db, user, clock, make } = setup(split());
    const emails = make();
    emails.issue(user.id, 'reset', 'gon@example.com', 'en');
    clock.now += DAY;
    emails.issue(user.id, 'reset', 'gon@example.com', 'en');
    emails.issue(user.id, 'reset', 'gon@example.com', 'en');
    const password = emails.usage().find((mailbox) => mailbox.flows.includes('password'))!;
    expect(password.sent).toBe(2);
    expect(password.days).toHaveLength(30);
    expect(password.days.slice(-3)).toEqual([
      { day: '2026-12-22', sent: 0 },
      { day: '2026-12-23', sent: 1 },
      { day: '2026-12-24', sent: 2 },
    ]);
    expect(password.days[0]!.day).toBe('2026-11-25');
    db.close();
  });

  it('never fails the request: a mail server that fails is only logged, without the address', async () => {
    const db = openDatabase(':memory:');
    const user = new Users(db, Date.now).create('Gon', 'x')!;
    const failing = { send: () => Promise.reject(new SmtpError('smtp RCPT TO answered 550', 'refused')) };
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    restore.push(() => logged.mockRestore());
    new Emails(db, { now: Date.now, mail: oneMailbox(failing), origin: 'https://ligungi.test' }).issue(user.id, 'verify', 'gon@example.com', 'en');
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(logged).toHaveBeenCalledWith('mail not sent (verify): smtp RCPT TO answered 550');
    expect(JSON.stringify(logged.mock.calls)).not.toContain('gon@example.com');
    db.close();
  });

  it('tries again what the server could not take for now, and leaves out of the cap what never went out', async () => {
    vi.useFakeTimers();
    restore.push(() => vi.useRealTimers());
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    restore.push(() => logged.mockRestore());
    const answers: Array<Error | null> = [];
    let tries = 0;
    const transport = {
      send: () => {
        tries++;
        const answer = answers.shift() ?? null;
        return answer ? Promise.reject(answer) : Promise.resolve();
      },
    };
    const { db, user, make } = setup(oneMailbox(transport), { dailyCap: 1, resetReserve: 0 });
    const emails = make();
    const state = () => ({ tries, sent: emails.usage()[0]!.sent, failed: emails.usage()[0]!.failed });

    answers.push(new SmtpError('busy', 'later'), new SmtpError('busy', 'later'));
    emails.issue(user.id, 'verify', 'gon@example.com', 'en');
    await vi.advanceTimersByTimeAsync(29_000);
    expect(state()).toEqual({ tries: 1, sent: 1, failed: 0 });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(tries).toBe(2);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(state()).toEqual({ tries: 3, sent: 1, failed: 0 });

    db.exec('delete from mail_sends');
    answers.push(...Array.from({ length: 3 }, () => new SmtpError('busy', 'later')));
    emails.issue(user.id, 'verify', 'gon@example.com', 'en');
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(state()).toEqual({ tries: 6, sent: 0, failed: 1 });
    expect(emails.available('signup')).toBe(true);

    // It may have arrived: it counts, and is not sent twice.
    answers.push(new SmtpError('smtp timeout', 'unknown'));
    emails.issue(user.id, 'verify', 'gon@example.com', 'en');
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(state()).toEqual({ tries: 7, sent: 1, failed: 1 });

    // A link that no longer works is not sent late.
    answers.push(new SmtpError('busy', 'later'));
    emails.issue(user.id, 'verify', 'gon@example.com', 'en');
    await vi.advanceTimersByTimeAsync(0);
    emails.dropLinks(user.id);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(state()).toEqual({ tries: 8, sent: 1, failed: 2 });
    db.close();
  });

  it('waits for the email on its way before closing, and gives up the ones waiting to be tried again', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    restore.push(() => logged.mockRestore());
    let finish = () => {};
    let refuse = true;
    const transport = { send: () => (refuse ? Promise.reject(new Error('no route')) : new Promise<void>((resolve) => (finish = resolve))) };
    const { db, user, make } = setup(oneMailbox(transport));
    const emails = make();
    emails.issue(user.id, 'verify', 'gon@example.com', 'en');
    await new Promise((resolve) => setTimeout(resolve, 5));
    refuse = false;
    emails.issue(user.id, 'verify', 'gon@example.com', 'en');
    let closed = false;
    const closing = emails.close().then(() => (closed = true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(closed).toBe(false);
    finish();
    await closing;
    expect(emails.usage()[0]).toMatchObject({ sent: 1, failed: 1 });
    db.close();
  });

  it('knows the mailbox behind an address, whatever tag or dots it is written with', () => {
    expect(['Gon.Freecss+site@Gmail.com', 'gonfreecss@googlemail.com', 'g.o.n.freecss+2@gmail.com'].map(mailboxKey)).toEqual(
      Array<string>(3).fill('gonfreecss@gmail.com'),
    );
    expect(['gon.f+a@example.com', 'gon.f@example.com', 'gonf@example.com', '+tag@example.com'].map(mailboxKey)).toEqual([
      'gon.f@example.com',
      'gon.f@example.com',
      'gonf@example.com',
      '+tag@example.com',
    ]);
  });

  it('prints the message in development', async () => {
    const printed = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    restore.push(() => printed.mockRestore());
    await new ConsoleTransport().send(message);
    expect(printed.mock.calls[0]![0]).toContain('https://ligungi.test/x');
    const memory = new MemoryTransport();
    await memory.send(message);
    expect(memory.outbox).toEqual([message]);
  });
});

describe('the mail settings', () => {
  const smtp = { SMTP_HOST: 'smtp.example.org', MAIL_FROM: 'ligungi <no-reply@example.org>', SITE_ORIGIN: 'https://example.org' };
  /** Each flow's mailbox, and the address its transport sends as. */
  const routes = (env: NodeJS.ProcessEnv) =>
    Object.fromEntries(
      Object.entries(loadConfig(env).mail).map(([flow, { mailbox, transport }]) => [
        flow,
        [mailbox, transport instanceof SmtpTransport ? transport.sender : 'console'],
      ]),
    );

  it('reads the SMTP server and the site address from the environment', () => {
    expect(Object.values(loadConfig({}).mail).every(({ transport }) => transport instanceof ConsoleTransport)).toBe(true);
    expect(loadConfig({}).siteOrigin).toBe('http://localhost:5173');
    expect(Object.values(loadConfig(smtp).mail).every(({ transport }) => transport instanceof SmtpTransport)).toBe(true);
    expect(loadConfig({ ...smtp, SMTP_PORT: '587' }).mail.signup.transport).toBeInstanceOf(SmtpTransport);
    expect(() => loadConfig({ ...smtp, MAIL_FROM: undefined })).toThrow('MAIL_FROM');
    expect(() => loadConfig({ ...smtp, MAIL_FROM: 'nobody' })).toThrow('MAIL_FROM must be an email address');
    expect(() => loadConfig({ ...smtp, SITE_ORIGIN: undefined })).toThrow('SITE_ORIGIN');
    expect(() => loadConfig({ ...smtp, SMTP_PORT: 'x' })).toThrow('SMTP_PORT');
    expect(() => loadConfig({ ...smtp, SMTP_SECURITY: 'none' })).toThrow('SMTP_SECURITY');
    expect(() => loadConfig({ ...smtp, MAIL_REPLY_TO: 'nobody' })).toThrow('MAIL_REPLY_TO');
    expect(() => loadConfig({ SITE_ORIGIN: 'https://example.org/path' })).toThrow('SITE_ORIGIN');
    expect(() => loadConfig({ SITE_ORIGIN: 'ftp://example.org' })).toThrow('SITE_ORIGIN');
    expect(loadConfig({ SITE_ORIGIN: 'https://example.org/' }).siteOrigin).toBe('https://example.org');
  });

  it('sends each flow from its own account when set, else from the default one, and counts a shared account once', () => {
    const user = { ...smtp, SMTP_USER: 'No-Reply@example.org', SMTP_PASSWORD: 'secret' };
    expect(routes(smtp)).toEqual({
      signup: ['no-reply@example.org', 'no-reply@example.org'],
      password: ['no-reply@example.org', 'no-reply@example.org'],
      email: ['no-reply@example.org', 'no-reply@example.org'],
    });
    const perFlow = {
      ...user,
      SMTP_SIGNUP_USER: 'noreply-signup@example.org',
      SMTP_SIGNUP_PASSWORD: 'one',
      MAIL_SIGNUP_FROM: 'ligungi <noreply-signup@example.org>',
      SMTP_PASSWORD_USER: 'noreply-password@example.org',
      SMTP_PASSWORD_PASSWORD: 'two',
      MAIL_PASSWORD_FROM: 'noreply-password@example.org',
    };
    expect(routes(perFlow)).toEqual({
      signup: ['noreply-signup@example.org', 'noreply-signup@example.org'],
      password: ['noreply-password@example.org', 'noreply-password@example.org'],
      email: ['no-reply@example.org', 'no-reply@example.org'],
    });
    // Two flows on one account (even written in another case, or with another sender) are one mailbox.
    const same = { ...perFlow, SMTP_PASSWORD_USER: 'NOREPLY-SIGNUP@example.org', SMTP_PASSWORD_PASSWORD: 'one', MAIL_PASSWORD_FROM: undefined };
    expect(routes(same).password).toEqual(['noreply-signup@example.org', 'no-reply@example.org']);
    expect(() => loadConfig({ ...same, SMTP_PASSWORD_PASSWORD: 'other' })).toThrow(
      'the flows sending as noreply-signup@example.org must use the same password',
    );
    expect(() => loadConfig({ ...user, SMTP_EMAIL_USER: 'noreply-email@example.org' })).toThrow('SMTP_EMAIL_PASSWORD must be set with SMTP_EMAIL_USER');
    expect(() => loadConfig({ ...user, SMTP_EMAIL_PASSWORD: 'x' })).toThrow('SMTP_EMAIL_PASSWORD needs SMTP_EMAIL_USER');
    expect(() => loadConfig({ ...user, MAIL_EMAIL_FROM: 'Name <broken' })).toThrow('MAIL_EMAIL_FROM must be an email address');
    expect(() => loadConfig({ ...smtp, MAIL_FROM: undefined, MAIL_SIGNUP_FROM: 'a@example.org' })).toThrow('MAIL_FROM (or MAIL_PASSWORD_FROM)');
    // In development, the console stands in for every account, which still keeps the flows apart.
    expect(routes({ MAIL_SIGNUP_FROM: 'a@example.org' })).toEqual({
      signup: ['a@example.org', 'console'],
      password: ['console', 'console'],
      email: ['console', 'console'],
    });
  });

  it('caps each mailbox by the plan, free unless set, and lets MAIL_DAILY_CAP override it', () => {
    expect(loadConfig({})).toMatchObject({ mailPlan: 'free', mailDailyCap: 95, mailResetReserve: 10 });
    expect(loadConfig({ MAIL_PLAN: 'business' })).toMatchObject({ mailPlan: 'business', mailDailyCap: 980, mailResetReserve: 80 });
    expect(loadConfig({ MAIL_PLAN: 'business', MAIL_DAILY_CAP: '500' })).toMatchObject({ mailDailyCap: 500, mailResetReserve: 80 });
    expect(loadConfig({ MAIL_DAILY_CAP: '50' }).mailDailyCap).toBe(50);
    expect(() => loadConfig({ MAIL_PLAN: 'premium' })).toThrow('MAIL_PLAN');
    expect(() => loadConfig({ MAIL_DAILY_CAP: '0' })).toThrow('MAIL_DAILY_CAP');
  });
});
