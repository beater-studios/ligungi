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
  changelog: `${REPO}/blob/main/CHANGELOG.md`,
  contributing: `${REPO}/blob/main/CONTRIBUTING.md`,
  security: `${REPO}/security/advisories/new`,
  lila: 'https://github.com/lichess-org/lila',
  lilaCopying: 'https://github.com/lichess-org/lila/blob/master/COPYING.md',
  ofl: 'https://openfontlicense.org/',
  komugi: 'https://www.npmjs.com/package/@komugi-ai/engine',
  onnxruntime: 'https://github.com/microsoft/onnxruntime',
  mit: 'https://opensource.org/license/mit',
  agpl: `${REPO}/blob/main/LICENSE`,
  cloudflarePrivacy: 'https://www.cloudflare.com/privacypolicy/',
  discordPrivacy: 'https://discord.com/privacy',
  kofiPrivacy: 'https://more.ko-fi.com/privacy',
  status: 'https://beaterstudios.betteruptime.com/',
  lichess: 'https://lichess.org/',
  lishogi: 'https://lishogi.org/',
  lidraughts: 'https://lidraughts.org/',
  playstrategy: 'https://playstrategy.org/',
  lixiangqi: 'https://lixiangqi.com/',
  libaduk: 'https://libaduk.com/',
  pychess: 'https://www.pychess.org/',
  /** A partner community that wants to make Gungi popular and host a world championship. */
  huntersTavern: 'https://discord.gg/G26QJM3hvB',
  /** A Brazilian store that makes a Gungi board, in a kanji edition and one with ligungi's illustrated pieces. */
  deOutroMundo: 'https://www.deoutromundo.com.br/',
  deOutroMundoKanji: 'https://www.deoutromundo.com.br/gungi-jogo-de-tabuleiro-do-anime-hunter-x-hunter',
  deOutroMundoIcons: 'https://www.deoutromundo.com.br/gungi-jogo-de-tabuleiro-do-anime-hunter-x-hunter-versao-ocidental',
  /** Where we published ligungi outside its own site, listed on /mentions (the full record is docs/community/listings.md). */
  bggWeblink: 'https://boardgamegeek.com/weblink/385039/ligungi-play-gungi-online-with-the-official-2022-r',
  bggThread: 'https://boardgamegeek.com/thread/3806456/ligungi-a-free-site-to-play-gungi-online-with-the',
  igdb: 'https://www.igdb.com/games/ligungi',
  productHunt: 'https://www.producthunt.com/posts/ligungi',
  libreGameWiki: 'https://libregamewiki.org/Ligungi',
  redditHunterXHunter: 'https://www.reddit.com/r/HunterXHunter/comments/1xuyjqn/gungi_now_has_its_own_lichess_ligungiorg_free_and/',
  redditAbstractGames: 'https://www.reddit.com/r/abstractgames/comments/1y1j16l/gungi_the_stacking_strategy_game_from/',
  redditWebGames: 'https://www.reddit.com/r/WebGames/comments/1y2e33f/ligungi_play_gungi_the_towerstacking_strategy/',
  redditPlayMyGame: 'https://www.reddit.com/r/playmygame/comments/1y3fe60/ligungi_an_online_version_of_gungi_the/',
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
  /** The game for the Nintendo DS, which every release carries under the same name, and what is said of it in the repository. */
  dsGame: `${SOURCE_URL}/releases/latest/download/ligungi-ds.zip`,
  dsReadme: `${SOURCE_URL}/blob/main/ports/ds/README.md`,
  portsFeatures: `${SOURCE_URL}/blob/main/ports/features.md`,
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
