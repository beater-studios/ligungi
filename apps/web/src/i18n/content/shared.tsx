// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { DISCORD_LINK } from '@ligungi/protocol';
import type { ComponentChildren } from 'preact';
import { SOURCE_URL } from '../../source.ts';

export const CONTACT_EMAIL = 'contato@ligungi.org';
export const REPO = SOURCE_URL;
export const STUDIO = 'https://beaterstudios.com/';

export const LINKS = {
  rulebookFaq: 'https://www.universal-music.co.jp/other/hunter-gungi__qa/',
  rulebookEnglish: 'https://planetbanatt.net/docs/gungi_rulebook_en.pdf',
  gungiWeb: 'https://gungi.2410.dev/rules.html',
  spec: `${REPO}/blob/main/docs/rules.md`,
  conformance: `${REPO}/blob/main/docs/accessibility-conformance.md`,
  issues: `${REPO}/issues`,
  contributing: `${REPO}/blob/main/CONTRIBUTING.md`,
  security: `${REPO}/security/advisories/new`,
  lila: 'https://github.com/lichess-org/lila',
  lilaCopying: 'https://github.com/lichess-org/lila/blob/master/COPYING.md',
  ofl: 'https://openfontlicense.org/',
  agpl: `${REPO}/blob/main/LICENSE`,
  cloudflarePrivacy: 'https://www.cloudflare.com/privacypolicy/',
  discordPrivacy: 'https://discord.com/privacy',
  kofiPrivacy: 'https://more.ko-fi.com/privacy',
  status: 'https://beaterstudios.betteruptime.com/',
  lichess: 'https://lichess.org/',
  lishogi: 'https://lishogi.org/',
  lidraughts: 'https://lidraughts.org/',
  playstrategy: 'https://playstrategy.org/',
  libaduk: 'https://libaduk.com/',
  discord: DISCORD_LINK,
  /** An invite of its own for the home page's card, so the server's invite list counts who joined from there. */
  discordHome: 'https://discord.gg/dqp5acUdSA',
  alternativeTo: 'https://alternativeto.net/software/ligungi/about/',
  indieDb: 'https://www.indiedb.com/games/ligungi',
  twitch: 'https://www.twitch.tv/ligungi',
  x: 'https://x.com/ligungi',
  instagram: 'https://www.instagram.com/ligungi/',
  /** The studio's channel, where ligungi videos are published. */
  youtube: 'https://www.youtube.com/@BeaterStudios',
  microsoftStore: 'https://apps.microsoft.com/detail/9nf5zjpld95c',
  /** The studio's Ko-fi, whose goal covers ligungi's server and domain; the repository's Sponsor button points to it too. */
  support: 'https://ko-fi.com/beaterstudios',
  wcag: 'https://www.w3.org/TR/WCAG22/',
  axe: 'https://github.com/dequelabs/axe-core',
  anpd: 'https://www.gov.br/anpd/',
} as const;

/** External link, opened in a new tab. */
export const Ext = ({ href, children }: { href: string; children: ComponentChildren }) => (
  <a href={href} target="_blank" rel="noopener noreferrer">
    {children}
  </a>
);

export const Mail = () => <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
