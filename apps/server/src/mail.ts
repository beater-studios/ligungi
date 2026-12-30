// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { randomBytes } from 'node:crypto';
import { connect as netConnect, type Socket } from 'node:net';
import { connect as tlsConnect, type ConnectionOptions } from 'node:tls';
import { isValidEmail, MAIL_FLOWS, type MailFlow } from '@ligungi/protocol';

/**
 * An email that did not go out: refused for good (`refused`), not taken for now (`later`: no connection, or a temporary
 * answer), or lost track of after the whole message was sent (`unknown`), when it may have arrived.
 */
export class SmtpError extends Error {
  readonly outcome: 'refused' | 'later' | 'unknown';

  constructor(message: string, outcome: 'refused' | 'later' | 'unknown') {
    super(message);
    this.outcome = outcome;
  }
}

/** One email: plain text for every reader, and a minimal HTML version of the same words. */
export interface MailMessage {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

/** Where emails go: an SMTP server in production, the console in development, a list in the tests. */
export interface MailTransport {
  send(message: MailMessage): Promise<void>;
}

/**
 * How one flow sends: the mailbox it counts against (the SMTP account, or the sender without one), whose daily cap it
 * shares with every flow sending from that mailbox, and the transport.
 */
export interface MailRoute {
  readonly mailbox: string;
  readonly transport: MailTransport;
}

export type MailRoutes = Readonly<Record<MailFlow, MailRoute>>;

/** Every flow through one transport and one mailbox: development without SMTP, and the tests. */
export const oneMailbox = (transport: MailTransport, mailbox = 'default'): MailRoutes =>
  Object.fromEntries(MAIL_FLOWS.map((flow) => [flow, { mailbox, transport }])) as Record<MailFlow, MailRoute>;

export interface SmtpConfig {
  readonly host: string;
  readonly port: number;
  /**
   * `tls`: TLS from the first byte (implicit TLS, usually port 465). `starttls`: a plain connection that must upgrade
   * with STARTTLS before anything else is said; a server that does not offer it is refused, so nothing travels in clear.
   */
  readonly security: 'tls' | 'starttls';
  readonly user: string | null;
  readonly password: string | null;
  /** The sender, `address` or `Name <address>`. */
  readonly from: string;
  /** Where replies go, when not to the sender (`address` or `Name <address>`). */
  readonly replyTo?: string | null;
  /** Certificate authorities to trust instead of the system's (the tests' self-signed one). */
  readonly ca?: string;
  readonly timeoutMs?: number;
}

/** A sender as written in `MAIL_FROM`: its address, and the display name when there is one. */
export const parseSender = (from: string): { readonly name: string | null; readonly address: string } | null => {
  const match = /^\s*(?:(.*?)\s*<([^<>\s]+)>|([^<>\s]+))\s*$/.exec(from);
  const address = match?.[2] ?? match?.[3];
  if (!match || !address || !isValidEmail(address)) return null;
  const name = match[1]?.replace(/^"(.*)"$/, '$1').trim() || null;
  return name && /[\r\n]/.test(name) ? null : { name, address };
};

const ASCII_TEXT = /^[\x20-\x7e]*$/;

/** A header value in RFC 2047 encoded words when it is not plain ASCII, each word under the 75 characters allowed. */
export const encodeHeader = (value: string): string => {
  if (ASCII_TEXT.test(value)) return value;
  const words: string[] = [];
  let chunk = '';
  for (const char of value) {
    if (Buffer.byteLength(chunk + char) > 45) {
      words.push(chunk);
      chunk = '';
    }
    chunk += char;
  }
  if (chunk) words.push(chunk);
  return words.map((word) => `=?UTF-8?B?${Buffer.from(word).toString('base64')}?=`).join('\r\n ');
};

const base64Lines = (text: string): string =>
  Buffer.from(text)
    .toString('base64')
    .replace(/.{1,76}/g, '$&\r\n');

const formatSender = (from: string): string => {
  const sender = parseSender(from)!;
  if (!sender.name) return sender.address;
  const name = ASCII_TEXT.test(sender.name) && !/["\\]/.test(sender.name) ? `"${sender.name}"` : encodeHeader(sender.name);
  return `${name} <${sender.address}>`;
};

/** The whole message as sent after DATA: headers, then the text and HTML parts in base64, so no line is too long. */
export const buildMessage = (from: string, message: MailMessage, date: Date = new Date(), replyTo: string | null = null): string => {
  if ([message.to, message.subject].some((value) => /[\r\n]/.test(value))) throw new Error('mail header with a line break');
  const sender = parseSender(from)!;
  const boundary = `=_${randomBytes(12).toString('hex')}`;
  const domain = sender.address.slice(sender.address.lastIndexOf('@') + 1);
  return [
    `From: ${formatSender(from)}`,
    ...(replyTo ? [`Reply-To: ${formatSender(replyTo)}`] : []),
    `To: ${message.to}`,
    `Subject: ${encodeHeader(message.subject)}`,
    `Date: ${date.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${randomBytes(16).toString('hex')}@${domain}>`,
    'MIME-Version: 1.0',
    'Auto-Submitted: auto-generated',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64Lines(message.text),
    `--${boundary}`,
    'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64Lines(message.html),
    `--${boundary}--`,
    '',
  ].join('\r\n');
};

interface Reply {
  readonly code: number;
  readonly lines: readonly string[];
}

/** The replies of an SMTP server, read line by line: a reply ends at the line with a space (or nothing) after its code. */
class ReplyReader {
  #socket: Socket;
  #buffer = '';
  #lines: string[] = [];
  readonly #replies: Reply[] = [];
  #waiting: { resolve: (reply: Reply) => void; reject: (error: Error) => void } | null = null;
  #failure: Error | null = null;
  readonly #onData = (chunk: Buffer) => this.#read(chunk.toString('utf8'));
  readonly #onEnd = () => this.#fail(new Error('smtp connection closed'));
  readonly #onError = (error: Error) => this.#fail(error);

  constructor(socket: Socket) {
    this.#socket = socket;
    this.#listen();
  }

  #listen(): void {
    this.#socket.on('data', this.#onData).on('close', this.#onEnd).on('error', this.#onError);
  }

  /** Hands the connection to its TLS layer after STARTTLS: the plain socket says nothing more, and nothing it said counts. */
  switchTo(socket: Socket): void {
    this.#socket.off('data', this.#onData).off('close', this.#onEnd).off('error', this.#onError);
    this.#socket = socket;
    this.#buffer = '';
    this.#lines = [];
    this.#replies.length = 0;
    this.#listen();
  }

  #read(text: string): void {
    this.#buffer += text;
    if (this.#buffer.length > 64 * 1024) return this.#fail(new Error('smtp reply too long'));
    let end: number;
    while ((end = this.#buffer.indexOf('\n')) >= 0) {
      const line = this.#buffer.slice(0, end).replace(/\r$/, '');
      this.#buffer = this.#buffer.slice(end + 1);
      this.#lines.push(line);
      if (/^\d{3}(?: |$)/.test(line)) {
        this.#replies.push({ code: Number(line.slice(0, 3)), lines: this.#lines.map((entry) => entry.slice(4)) });
        this.#lines = [];
      } else if (!/^\d{3}-/.test(line)) return this.#fail(new Error('smtp reply malformed'));
    }
    this.#deliver();
  }

  #fail(error: Error): void {
    this.#failure ??= error;
    this.#deliver();
  }

  #deliver(): void {
    if (!this.#waiting) return;
    const reply = this.#replies.shift();
    const waiting = this.#waiting;
    if (reply) {
      this.#waiting = null;
      waiting.resolve(reply);
    } else if (this.#failure) {
      this.#waiting = null;
      waiting.reject(this.#failure);
    }
  }

  /** Whether the server said more than it was asked. */
  get ahead(): boolean {
    return this.#buffer !== '' || this.#lines.length > 0 || this.#replies.length > 0;
  }

  next(): Promise<Reply> {
    return new Promise((resolve, reject) => {
      this.#waiting = { resolve, reject };
      this.#deliver();
    });
  }
}

/** Waits for the connection, or its TLS handshake, no longer than `timeoutMs`. The error listener stays: a late error must not go unheard. */
const connected = (socket: Socket, event: 'connect' | 'secureConnect', timeoutMs: number): Promise<Socket> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => socket.destroy(new Error('smtp timeout')), timeoutMs);
    socket.once(event, () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    socket.once('close', () => {
      clearTimeout(timer);
      reject(new Error('smtp connection closed'));
    });
  });

/**
 * A small SMTP client (RFC 5321) on Node's sockets: one connection per message, always encrypted (implicit TLS or
 * STARTTLS, with the certificate checked against the host), AUTH PLAIN or LOGIN, then the message and QUIT. Errors say
 * which step failed and the server's code, never the credentials or the message.
 */
export class SmtpTransport implements MailTransport {
  readonly #config: SmtpConfig;
  readonly #sender: string;

  constructor(config: SmtpConfig) {
    const sender = parseSender(config.from);
    if (!sender) throw new Error('MAIL_FROM must be an email address, optionally as Name <address>');
    this.#config = config;
    this.#sender = sender.address;
  }

  /** The address it sends as. */
  get sender(): string {
    return this.#sender;
  }

  #tlsOptions(): ConnectionOptions {
    const { host, ca } = this.#config;
    return { host, minVersion: 'TLSv1.2', ...(ca ? { ca } : {}) };
  }

  async send(message: MailMessage): Promise<void> {
    const progress = { sent: false };
    try {
      await this.#converse(message, progress);
    } catch (error) {
      if (error instanceof SmtpError) throw error;
      throw new SmtpError(error instanceof Error ? error.message : 'unknown error', progress.sent ? 'unknown' : 'later');
    }
  }

  async #converse(message: MailMessage, progress: { sent: boolean }): Promise<void> {
    const { host, port, security, user, password, timeoutMs = 30_000 } = this.#config;
    const data = buildMessage(this.#config.from, message, new Date(), this.#config.replyTo ?? null);
    let socket =
      security === 'tls'
        ? await connected(tlsConnect({ ...this.#tlsOptions(), port }), 'secureConnect', timeoutMs)
        : await connected(netConnect({ host, port }), 'connect', timeoutMs);
    const timeout = (target: Socket) => target.setTimeout(timeoutMs, () => target.destroy(new Error('smtp timeout')));
    timeout(socket);
    const reader = new ReplyReader(socket);
    const step = async (label: string, line: string | null, expected: readonly number[]): Promise<Reply> => {
      if (line !== null) socket.write(`${line}\r\n`);
      const reply = await reader.next();
      if (!expected.includes(reply.code)) throw new SmtpError(`smtp ${label} answered ${reply.code}`, reply.code >= 500 ? 'refused' : 'later');
      return reply;
    };
    const helo = `EHLO ${this.#sender.slice(this.#sender.lastIndexOf('@') + 1)}`;
    try {
      await step('greeting', null, [220]);
      let ehlo = await step('EHLO', helo, [250]);
      if (security === 'starttls') {
        if (!ehlo.lines.some((line) => /^STARTTLS\b/i.test(line))) throw new Error('smtp server does not offer STARTTLS');
        await step('STARTTLS', 'STARTTLS', [220]);
        // Anything sent along with the answer came before the encryption, from who knows where.
        if (reader.ahead) throw new SmtpError('smtp server spoke before TLS', 'refused');
        const secure = await connected(tlsConnect({ ...this.#tlsOptions(), socket }), 'secureConnect', timeoutMs);
        reader.switchTo(secure);
        socket = secure;
        timeout(socket);
        ehlo = await step('EHLO', helo, [250]);
      }
      if (user !== null) {
        const methods =
          ehlo.lines
            .find((line) => /^AUTH\b/i.test(line))
            ?.toUpperCase()
            .split(/\s+/) ?? [];
        if (methods.includes('PLAIN')) {
          await step('AUTH PLAIN', `AUTH PLAIN ${Buffer.from(`\0${user}\0${password ?? ''}`).toString('base64')}`, [235]);
        } else if (methods.includes('LOGIN')) {
          await step('AUTH LOGIN', 'AUTH LOGIN', [334]);
          await step('AUTH LOGIN', Buffer.from(user).toString('base64'), [334]);
          await step('AUTH LOGIN', Buffer.from(password ?? '').toString('base64'), [235]);
        } else throw new Error('smtp server offers neither AUTH PLAIN nor LOGIN');
      }
      await step('MAIL FROM', `MAIL FROM:<${this.#sender}>`, [250]);
      await step('RCPT TO', `RCPT TO:<${message.to}>`, [250, 251]);
      await step('DATA', 'DATA', [354]);
      // A line starting with a dot is doubled, so it cannot end the message early (RFC 5321, 4.5.2).
      progress.sent = true;
      await step('message', `${data.replace(/^\./gm, '..')}\r\n.`, [250]);
      await step('QUIT', 'QUIT', [221]).catch(() => undefined);
    } finally {
      socket.destroy();
    }
  }
}

/** Development without an SMTP server: the message, with its link, goes to the console. */
export class ConsoleTransport implements MailTransport {
  send(message: MailMessage): Promise<void> {
    console.log(`[mail] to ${message.to}: ${message.subject}\n${message.text}`);
    return Promise.resolve();
  }
}

/** Tests: every message is kept in `outbox`, newest last. */
export class MemoryTransport implements MailTransport {
  readonly outbox: MailMessage[] = [];

  send(message: MailMessage): Promise<void> {
    this.outbox.push(message);
    return Promise.resolve();
  }
}
