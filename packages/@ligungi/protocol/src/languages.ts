// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/** A language on offer: its code and, when it says more than the code, its BCP 47 tag (`pt`, `pt-BR`). */
export interface OfferedLanguage {
  readonly code: string;
  readonly locale?: string;
}

/** The offered language for a language tag: the same tag, else the first one with the same base ("pt-PT" gets "pt"). */
export const matchLang = <T extends OfferedLanguage>(tag: string, offered: readonly T[]): T | undefined => {
  const lower = tag.toLowerCase();
  const base = lower.split('-')[0];
  return (
    offered.find(({ code, locale }) => code.toLowerCase() === lower || locale?.toLowerCase() === lower) ??
    offered.find(({ code }) => code.toLowerCase().split('-')[0] === base)
  );
};

/** How many languages of an `Accept-Language` header are looked at; browsers send a handful. */
const ACCEPTED_MAX = 20;

/** The offered language a browser prefers, by the order and the weights of its `Accept-Language` header. */
export const acceptedLang = <T extends OfferedLanguage>(acceptLanguage: string | undefined, offered: readonly T[]): T | undefined => {
  const ranked = (acceptLanguage ?? '')
    .split(',', ACCEPTED_MAX)
    .map((part) => {
      const [tag = '', ...params] = part.split(';').map((piece) => piece.trim());
      const q = Number(params.find((param) => param.startsWith('q='))?.slice(2) ?? 1);
      return { tag, q: Number.isFinite(q) ? q : 0 };
    })
    .filter(({ tag, q }) => q > 0 && tag !== '*')
    .sort((a, b) => b.q - a.q);
  for (const { tag } of ranked) {
    const lang = matchLang(tag, offered);
    if (lang) return lang;
  }
  return undefined;
};
