// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { COMMON_EMAIL_DOMAINS, editDistance, isValidEmail, suggestEmail } from '../src/index.ts';

describe('editDistance', () => {
  it('counts insertions, deletions, changes and swaps of two neighbors as one edit each', () => {
    expect(editDistance('gmail.com', 'gmail.com')).toBe(0);
    expect(editDistance('gmial.com', 'gmail.com')).toBe(1);
    expect(editDistance('gmai.com', 'gmail.com')).toBe(1);
    expect(editDistance('gmaill.com', 'gmail.com')).toBe(1);
    expect(editDistance('gnail.com', 'gmail.com')).toBe(1);
    expect(editDistance('', 'abc')).toBe(3);
    expect(editDistance('ca', 'abc')).toBe(3);
  });
});

describe('suggestEmail', () => {
  it('fixes a domain one or two edits away from a common one, keeping the name as typed', () => {
    expect(suggestEmail('gon@gmial.com')).toBe('gon@gmail.com');
    expect(suggestEmail('gon@hotmial.com')).toBe('gon@hotmail.com');
    expect(suggestEmail('gon@outlok.com')).toBe('gon@outlook.com');
    expect(suggestEmail('gon@yaho.com.br')).toBe('gon@yahoo.com.br');
    expect(suggestEmail('Gon.Freecss@GMIAL.COM')).toBe('Gon.Freecss@gmail.com');
    expect(suggestEmail('gon@hotmail.co')).toBe('gon@hotmail.com');
    expect(suggestEmail('gon@qq.co')).toBe('gon@qq.com');
  });

  it('fixes common slips of the top-level domain, on any domain', () => {
    expect(suggestEmail('gon@gmail.con')).toBe('gon@gmail.com');
    expect(suggestEmail('gon@hotmail.cm')).toBe('gon@hotmail.com');
    expect(suggestEmail('gon@uol.con.br')).toBe('gon@uol.com.br');
    expect(suggestEmail('gon@ligungi.xom')).toBe('gon@ligungi.com');
    expect(suggestEmail('gon@ligungi.nte')).toBe('gon@ligungi.net');
    expect(suggestEmail('gon@example.com.bt')).toBe('gon@example.com.br');
  });

  it('suggests a valid address for one that is not yet, and drops a country from a worldwide domain', () => {
    expect(isValidEmail('gon@uol.com.b')).toBe(false);
    expect(suggestEmail('gon@uol.com.b')).toBe('gon@uol.com.br');
    expect(suggestEmail('gon@gmail.c')).toBe('gon@gmail.com');
    expect(suggestEmail('gon@gmail.com.br')).toBe('gon@gmail.com');
  });

  it('leaves alone real domains near a common one: short names, and the same provider elsewhere', () => {
    for (const domain of [
      'oi.com.br',
      'tim.com.br',
      'cox.net',
      'tuta.com',
      'hey.com',
      'nate.com',
      'live.ca',
      'live.nl',
      'live.com.br',
      'sina.cn',
      'vip.com',
      'msi.com',
      'uel.com.br',
      'gmx.ch',
      'gmx.fr',
      'mail.de',
      'aon.com',
      'bbq.com',
      'ufo.com.br',
      'mac.org',
    ]) {
      expect(suggestEmail(`gon@${domain}`), domain).toBeNull();
    }
    expect(suggestEmail('gon@protonmial.com')).toBe('gon@protonmail.com');
    expect(suggestEmail('gon@htmal.com')).toBeNull();
    expect(suggestEmail('gon@icoud.com')).toBe('gon@icloud.com');
    expect(suggestEmail('gon@gmai.con')).toBe('gon@gmail.com');
  });

  it('leaves alone common domains, other domains, other countries and what is not an address', () => {
    for (const domain of COMMON_EMAIL_DOMAINS) expect(suggestEmail(`gon@${domain}`), domain).toBeNull();
    for (const address of [
      'gon@gmx.com',
      'gon@proton.me',
      'gon@ligungi.org',
      'gon@example.co',
      'gon@example.com',
      'gon@live.it',
      'gon@yahoo.com.sg',
      'gon@hotmail.co.jp',
      'gon@outlook.com.mx',
      'gon@sapo.pt',
      'gon@terra.com',
      'gon',
      '@gmial.com',
      'gon@gmial',
      'g on@gmial.com',
    ]) {
      expect(suggestEmail(address), address).toBeNull();
    }
  });
});
