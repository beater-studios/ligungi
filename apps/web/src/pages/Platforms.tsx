// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import screensEn from '../assets/ports/ds-en.png';
import screensEs from '../assets/ports/ds-es.png';
import screensPt from '../assets/ports/ds-pt.png';
import { Ext, LINKS } from '../i18n/content/shared.tsx';
import { useT } from '../i18n/index.ts';

/** The two screens of the Nintendo DS game in the languages it has; any other language shows the English ones. */
const SCREENS: Readonly<Record<string, string>> = { en: screensEn, pt: screensPt, es: screensEs };

/**
 * Where ligungi plays besides the site in a browser, where the page of other platforms has `{platforms}`: the games for
 * consoles, each with what it is and where to get it, and the ways to have the site as an app.
 */
export const Platforms = () => {
  const t = useT();
  const p = t.platforms;
  return (
    <>
      <h2>{p.consoles}</h2>
      <section class="ligungi-platform ligungi-platform--wide">
        <img class="ligungi-platform__screens" src={SCREENS[t.locale.slice(0, 2)] ?? screensEn} width={256} height={384} alt={p.screens} />
        <div class="ligungi-platform__text">
          <h3>{p.ds.title}</h3>
          <p>{p.ds.lead}</p>
          <ul>
            <li>{p.ds.computer}</li>
            <li>{p.ds.puzzles}</li>
            <li>{p.ds.learn}</li>
            <li>{p.ds.languages}</li>
          </ul>
          <p class="ligungi-platform__actions">
            <a class="button" href={LINKS.dsGame}>
              {p.ds.download}
            </a>
            <Ext href={LINKS.dsReadme}>{p.ds.how}</Ext>
            <Ext href={LINKS.portsFeatures}>{p.ds.what}</Ext>
          </p>
          <p class="ligungi-platform__meta">{p.ds.meta}</p>
        </div>
      </section>
      <p class="ligungi-note">{p.ds.note}</p>
      <section class="ligungi-platform">
        <h3>
          {p.gameBoy.title}
          <span class="ligungi-platform__tag">{p.gameBoy.state}</span>
        </h3>
        <p>{p.gameBoy.text}</p>
      </section>
      <h2>{p.apps}</h2>
      <div class="ligungi-platforms">
        <section class="ligungi-platform">
          <h3>{p.install.title}</h3>
          <p>{p.install.text}</p>
          <p class="ligungi-platform__actions">
            <a href="/faq">{p.install.more}</a>
          </p>
        </section>
        <section class="ligungi-platform">
          <h3>{p.windows.title}</h3>
          <p>{p.windows.text}</p>
          <p class="ligungi-platform__actions">
            <Ext href={LINKS.microsoftStore}>{p.windows.open}</Ext>
          </p>
        </section>
        <section class="ligungi-platform">
          <h3>{p.discord.title}</h3>
          <p>{p.discord.text}</p>
          <p class="ligungi-platform__actions">
            <Ext href={LINKS.discord}>{p.discord.open}</Ext>
          </p>
        </section>
      </div>
    </>
  );
};
