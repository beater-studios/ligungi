// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { isValidEmail } from './account.ts';

/**
 * Mail domains the site's players use (the Americas, Europe and Asia), the most used first, which wins a tie. Typed
 * exactly, they never get a suggestion, which is also why real domains close to a bigger one (mail.com, ymail.com,
 * yahoo.com.ar) are listed.
 */
export const COMMON_EMAIL_DOMAINS: readonly string[] = [
  'gmail.com',
  'googlemail.com',
  'hotmail.com',
  'outlook.com',
  'live.com',
  'msn.com',
  'yahoo.com',
  'ymail.com',
  'rocketmail.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'aim.com',
  'mail.com',
  'email.com',
  'proton.me',
  'protonmail.com',
  'protonmail.ch',
  'pm.me',
  'tutanota.com',
  'tuta.io',
  'tuta.com',
  'hey.com',
  'fastmail.com',
  'duck.com',
  'zoho.com',
  'gmx.com',
  'gmx.net',
  'gmx.de',
  'gmx.at',
  'web.de',
  't-online.de',
  'yandex.com',
  'yandex.ru',
  'mail.ru',
  'qq.com',
  'foxmail.com',
  '163.com',
  '126.com',
  '139.com',
  'sohu.com',
  'yeah.net',
  'sina.com',
  'sina.cn',
  'netvigator.com',
  'yahoo.com.hk',
  'yahoo.com.tw',
  'yahoo.co.jp',
  'naver.com',
  'nate.com',
  'hanmail.net',
  'daum.net',
  'uol.com.br',
  'bol.com.br',
  'terra.com.br',
  'ig.com.br',
  'oi.com.br',
  'tim.com.br',
  'zipmail.com.br',
  'globo.com',
  'r7.com',
  'yahoo.com.br',
  'hotmail.com.br',
  'outlook.com.br',
  'live.com.mx',
  'yahoo.com.mx',
  'prodigy.net.mx',
  'yahoo.com.ar',
  'hotmail.com.ar',
  'live.com.ar',
  'hotmail.es',
  'yahoo.es',
  'outlook.es',
  'hotmail.fr',
  'yahoo.fr',
  'outlook.fr',
  'live.fr',
  'orange.fr',
  'free.fr',
  'hotmail.it',
  'yahoo.it',
  'libero.it',
  'hotmail.de',
  'yahoo.de',
  'outlook.de',
  'yahoo.co.uk',
  'hotmail.co.uk',
  'live.co.uk',
  'btinternet.com',
  'yahoo.ca',
  'hotmail.ca',
  'live.ca',
  'comcast.net',
  'cox.net',
  'charter.net',
  'att.net',
  'verizon.net',
  'sbcglobal.net',
];

const KNOWN = new Set(COMMON_EMAIL_DOMAINS);

/** Domains with no version per country, often typed with one anyway (gmail.com.br). */
const WORLDWIDE = new Set(['gmail.com', 'googlemail.com', 'icloud.com', 'me.com', 'mac.com', 'protonmail.com']);

/** Top-level domains a slip of the finger often gives instead of `com`, `net`, `org` and `br`. */
const TLD_TYPOS: Readonly<Record<string, string>> = {
  con: 'com',
  cmo: 'com',
  comm: 'com',
  coom: 'com',
  cm: 'com',
  om: 'com',
  vom: 'com',
  xom: 'com',
  cpm: 'com',
  cim: 'com',
  ocm: 'com',
  nte: 'net',
  ner: 'net',
  nett: 'net',
  nrt: 'net',
  ogr: 'org',
  orgg: 'org',
  prg: 'org',
  bt: 'br',
  brr: 'br',
};

/** Edits from `a` to `b` (optimal string alignment): inserting, deleting or changing a letter, or swapping two neighbors. */
export const editDistance = (a: string, b: string): number => {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(rows[i - 1]![j]! + 1, rows[i]![j - 1]! + 1, rows[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) best = Math.min(best, rows[i - 2]![j - 2]! + 1);
      rows[i]![j] = best;
    }
  }
  return rows[a.length]![b.length]!;
};

const lastDot = (domain: string): number => domain.lastIndexOf('.');

/** The domain with its last label fixed when it is a common slip (`gmail.con`), else as it is. */
const fixTld = (domain: string): string => {
  const fixed = TLD_TYPOS[domain.slice(lastDot(domain) + 1)];
  return fixed ? `${domain.slice(0, lastDot(domain))}.${fixed}` : domain;
};

/** A country code; `co` is taken as `com` cut short, by far the most common reason to type it. */
const isCountry = (label: string): boolean => label.length === 2 && label !== 'co';

/**
 * Two domains that differ only in where they are, by country code (live.it and live.fr) or with a worldwide one (sina.cn
 * and sina.com): both exist, and neither is a typo.
 */
const otherCountry = (a: string, b: string): boolean => {
  if (a.slice(0, lastDot(a)) !== b.slice(0, lastDot(b))) return false;
  const [one, other] = [a.slice(lastDot(a) + 1), b.slice(lastDot(b) + 1)];
  const place = (label: string) => isCountry(label) || label === 'com' || label === 'net';
  return place(one) && place(other) && (isCountry(one) || isCountry(other));
};

/**
 * Slips allowed in a provider's name: a short one is a letter or two away from many others, so up to 3 letters it must be
 * right (tim and uol, cox and gmx), up to 6 it may have one slip and above that two.
 */
const nameSlips = (length: number): number => (length <= 3 ? 0 : length <= 6 ? 1 : 2);

/** The common domain `domain` most likely is a slip of, judging its name and its ending apart; on a tie, the most used one. */
const closest = (domain: string): string | null => {
  const split = (value: string) => [value.slice(0, value.indexOf('.')), value.slice(value.indexOf('.') + 1)] as const;
  const [name, ending] = split(domain);
  let best: string | null = null;
  let bestDistance = 3;
  for (const known of COMMON_EMAIL_DOMAINS) {
    if (otherCountry(domain, known)) continue;
    const [knownName, knownEnding] = split(known);
    const nameDistance = editDistance(name, knownName);
    if (nameDistance > nameSlips(Math.min(name.length, knownName.length))) continue;
    const endingDistance = editDistance(ending, knownEnding);
    if (endingDistance > 1 && ending !== knownEnding.slice(0, 1)) continue;
    const distance = nameDistance + endingDistance;
    if (distance < bestDistance) [best, bestDistance] = [known, distance];
  }
  return best;
};

/** The domain the player most likely meant, or null when it looks right. */
const suggestDomain = (domain: string): string | null => {
  if (KNOWN.has(domain)) return null;
  const fixed = fixTld(domain);
  if (KNOWN.has(fixed)) return fixed;
  const near = closest(domain) ?? closest(fixed);
  if (near) return near;
  const parent = domain.slice(0, lastDot(domain));
  if (WORLDWIDE.has(parent)) return parent;
  return fixed === domain ? null : fixed;
};

/**
 * The address with a likely typo of its domain fixed (`gon@gmial.com` gives `gon@gmail.com`), or null when the domain
 * looks right. Only a hint for the player, who may keep the address: nothing is refused because of it. The address may
 * still be invalid (`uol.com.b`), but the suggestion never is.
 */
export const suggestEmail = (address: string): string | null => {
  const at = address.lastIndexOf('@');
  if (at <= 0) return null;
  const domain = address.slice(at + 1).toLowerCase();
  if (!domain.includes('.')) return null;
  const fix = suggestDomain(domain);
  const suggestion = fix && `${address.slice(0, at)}@${fix}`;
  return suggestion && isValidEmail(suggestion) ? suggestion : null;
};
