// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/** The information pages, by their address (`InfoPage.tsx` shows them, loaded when one is opened). */
export const INFO_KINDS = [
  'about',
  'news',
  'faq',
  'contact',
  'costs',
  'lag',
  'platforms',
  'sites',
  'mentions',
  'press',
  'terms',
  'privacy',
  'accessibility',
] as const;
export type InfoKind = (typeof INFO_KINDS)[number];

export const isInfoKind = (value: string): value is InfoKind => (INFO_KINDS as readonly string[]).includes(value);
