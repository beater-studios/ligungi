// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useT } from '../i18n/index.ts';
import { PRESS_ASSETS, PRESS_GROUPS } from './pressAssets.ts';

/** The press kit's images, by group, each with its size and a download link. */
export const PressAssets = () => {
  const t = useT();
  return (
    <>
      {PRESS_GROUPS.map((group) => (
        <section key={group} class="ligungi-press__group">
          <h2>{t.press.groups[group]}</h2>
          <p>{t.press.intros[group]}</p>
          <ul class="ligungi-press__grid">
            {PRESS_ASSETS.filter((item) => item.group === group).map((item) => {
              const name = item.theme ? t.press.themed(t.press.names[item.name], t.press.themes[item.theme]) : t.press.names[item.name];
              const src = `/press/${item.thumb ? 'thumbs/' : ''}${item.file}`;
              const type = item.file.endsWith('.png') ? 'PNG' : 'JPEG';
              const size = `${item.width} × ${item.height}`;
              return (
                <li key={item.file} class="ligungi-press__item">
                  <div class={`ligungi-press__preview${item.backdrop ? ` ligungi-press__preview--${item.backdrop}` : ''}`}>
                    <img src={src} alt="" width={item.width} height={item.height} loading="lazy" decoding="async" />
                  </div>
                  <span class="ligungi-press__name">{name}</span>
                  <span class="ligungi-press__size">
                    {size} · {type}
                  </span>
                  <a
                    class="button button-empty ligungi-press__download"
                    href={`/press/${item.file}`}
                    download={`ligungi-${item.file}`}
                    aria-label={t.press.downloadLabel(name, size)}
                  >
                    {t.press.download}
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
};
