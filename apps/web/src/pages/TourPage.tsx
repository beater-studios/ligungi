// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useStore } from '../core/store.ts';
import { useT } from '../i18n/index.ts';
import { icons } from '../icons.ts';
import { doneTours, startTour } from '../tour/tour.ts';
import { TOUR_IDS, tourSteps } from '../tour/tours.ts';
import { session } from '../core/session.ts';

/** The site tours, each started from here on its own page, with a mark on the ones this browser finished. */
export const TourPage = () => {
  const t = useT();
  const done = useStore(doneTours);
  const { user } = useStore(session);
  return (
    <main class="ligungi-page ligungi-tours">
      <section class="ligungi-card ligungi-tours__head">
        <h1>{t.tour.page.title}</h1>
        <p>{t.tour.page.intro}</p>
      </section>
      <ul class="ligungi-tours__list">
        {TOUR_IDS.map((id) => {
          const tour = t.tour.tours[id];
          const finished = done.includes(id);
          return (
            <li key={id} class="ligungi-card ligungi-tours__item">
              <div class="ligungi-tours__item-head">
                <h2>{tour.title}</h2>
                {finished && (
                  <span class="ligungi-tours__done" data-icon={icons.Checkmark}>
                    {t.tour.page.done}
                  </span>
                )}
              </div>
              <p>{tour.text}</p>
              <p class="ligungi-tours__meta">{t.tour.page.meta(tourSteps(id, user !== null).length, tour.page)}</p>
              <button type="button" class="button" onClick={() => startTour(id)}>
                {finished ? t.tour.page.again : t.tour.page.start}
              </button>
            </li>
          );
        })}
      </ul>
    </main>
  );
};
