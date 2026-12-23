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
import { Emails } from '../src/emails.ts';
import { composeMail, mailLang } from '../src/mail-texts.ts';
import { buildMessage, ConsoleTransport, encodeHeader, MemoryTransport, parseSender, SmtpTransport, type MailMessage, type SmtpConfig } from '../src/mail.ts';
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
        reply('220 go ahead');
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
  afterAll(() => restore.forEach((undo) => undo()));

  it('never fails the request: a mail server that fails is only logged, without the address', async () => {
    const db = openDatabase(':memory:');
    const user = new Users(db, Date.now).create('Gon', 'x')!;
    const failing = { send: () => Promise.reject(new Error('smtp RCPT TO answered 550')) };
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    restore.push(() => logged.mockRestore());
    new Emails(db, { now: Date.now, transport: failing, origin: 'https://ligungi.test' }).issue(user.id, 'verify', 'gon@example.com', 'en');
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(logged).toHaveBeenCalledWith('mail not sent (verify): smtp RCPT TO answered 550');
    expect(JSON.stringify(logged.mock.calls)).not.toContain('gon@example.com');
    db.close();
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
  it('reads the SMTP server and the site address from the environment', () => {
    expect(loadConfig({}).mail).toBeInstanceOf(ConsoleTransport);
    expect(loadConfig({}).siteOrigin).toBe('http://localhost:5173');
    const smtp = { SMTP_HOST: 'smtp.example.org', MAIL_FROM: 'ligungi <no-reply@example.org>', SITE_ORIGIN: 'https://example.org' };
    expect(loadConfig(smtp).mail).toBeInstanceOf(SmtpTransport);
    expect(loadConfig({ ...smtp, SMTP_PORT: '587' }).mail).toBeInstanceOf(SmtpTransport);
    expect(() => loadConfig({ ...smtp, MAIL_FROM: undefined })).toThrow('MAIL_FROM');
    expect(() => loadConfig({ ...smtp, SITE_ORIGIN: undefined })).toThrow('SITE_ORIGIN');
    expect(() => loadConfig({ ...smtp, SMTP_PORT: 'x' })).toThrow('SMTP_PORT');
    expect(() => loadConfig({ ...smtp, SMTP_SECURITY: 'none' })).toThrow('SMTP_SECURITY');
    expect(() => loadConfig({ SITE_ORIGIN: 'https://example.org/path' })).toThrow('SITE_ORIGIN');
    expect(() => loadConfig({ SITE_ORIGIN: 'ftp://example.org' })).toThrow('SITE_ORIGIN');
    expect(loadConfig({ SITE_ORIGIN: 'https://example.org/' }).siteOrigin).toBe('https://example.org');
  });
});
