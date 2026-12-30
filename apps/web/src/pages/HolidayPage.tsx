// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect } from 'preact/hooks';
import { OptionCards, SettingRow, Toggle } from '../components/ui.tsx';
import { serverNow } from '../core/serverClock.ts';
import { useStore } from '../core/store.ts';
import { EventCard } from '../events/EventCard.tsx';
import { eventsAt } from '../events/events.ts';
import { ringBell } from '../holiday/bell.ts';
import { HOLIDAYS_END, offeredBoards, offeredPieces, type HolidayBoard, type HolidayPieces } from '../holiday/holiday.ts';
import { FestiveEmblems, FirstMate, Gifts, PuzzleCalendar } from '../holiday/Gifts.tsx';
import { HOLIDAY_BOARD_FACES, HOLIDAY_PIECE_FACES, useHolidayLooks } from '../holiday/looks.ts';
import { useHolidays } from '../holiday/useHolidays.ts';
import { holidayName } from '../holiday/looks.ts';
import { useT } from '../i18n/index.ts';
import { boardFaces, paletteFaces, Swatch } from '../prefs/appearanceOptions.tsx';
import { PiecePreview } from '../prefs/PiecePreview.tsx';
import { prefs, updatePrefs } from '../prefs/prefs.ts';

const MINE = 'mine';

/**
 * Only what the holiday brings. First how the site looks and sounds (a board, pieces, a bell and the decorations, each on
 * its own and all undone at once), then the gifts, the puzzles, the first mate of the year and the emblems.
 */
export const HolidayPage = () => {
  const t = useT();
  const h = t.holiday;
  const current = useStore(prefs);
  const { now, board, pieces } = useHolidayLooks();
  const view = useHolidays(now !== null);
  // The sections a link points at come with the answer of the server.
  useEffect(() => {
    if (view && window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [view !== null]);
  if (!now) {
    const event = eventsAt(new Date(serverNow())).find(({ id }) => id === 'holidays')!;
    return (
      <main class="ligungi-page ligungi-events">
        <EventCard event={event} heading="h1" />
      </main>
    );
  }
  const palette = current.pieceShape === 'koma' ? current.komaPalette : current.discPalette;
  return (
    <main class="ligungi-page ligungi-holiday">
      <h1>{holidayName(t, now)}</h1>
      <nav class="ligungi-chips ligungi-prefs-index" aria-label={holidayName(t, now)}>
        {(
          [
            ['holiday-dress', h.dress],
            ...(view
              ? ([
                  ['holiday-gifts', h.giftsTitle],
                  ['holiday-puzzles', h.puzzlesTitle],
                  ['holiday-first-mate', h.firstMateTitle],
                  ['holiday-emblem', h.emblemTitle],
                ] as const)
              : []),
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            class="ligungi-chip"
            onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          >
            {label}
          </button>
        ))}
      </nav>
      <section id="holiday-dress" class="ligungi-card ligungi-settings__card ligungi-prefs-group ligungi-prefs-group--preview">
        <h2>{h.titles[now]}</h2>
        <p class="ligungi-prefs-group__help">{h.intro(HOLIDAYS_END.toLocaleDateString(t.locale, { day: 'numeric', month: 'long', timeZone: 'UTC' }))}</p>
        <div class="ligungi-prefs-group__body">
          <form class="ligungi-prefs-group__rows" onSubmit={(event) => event.preventDefault()}>
            <div class="ligungi-setting">
              <OptionCards<HolidayBoard | typeof MINE>
                name="holiday-board"
                legend={h.board}
                layout="row"
                value={board ?? MINE}
                options={[
                  { value: MINE, label: h.myBoard, icon: <Swatch faces={boardFaces(current.boardTheme, current.customBoard)} /> },
                  ...offeredBoards(now).map((value) => ({ value, label: h.boards[value], icon: <Swatch faces={HOLIDAY_BOARD_FACES[value]} /> })),
                ]}
                onChange={(value) => updatePrefs({ holidayBoard: value === MINE ? null : value })}
              />
            </div>
            <div class="ligungi-setting">
              <OptionCards<HolidayPieces | typeof MINE>
                name="holiday-pieces"
                legend={h.pieces}
                layout="row"
                value={pieces ?? MINE}
                options={[
                  { value: MINE, label: h.myPieces, icon: <Swatch faces={paletteFaces(palette, current.customPieces)} /> },
                  ...offeredPieces(now).map((value) => ({ value, label: h.pieceSets[value], icon: <Swatch faces={HOLIDAY_PIECE_FACES[value]} /> })),
                ]}
                onChange={(value) => updatePrefs({ holidayPieces: value === MINE ? null : value })}
                help={h.mixHelp}
              />
            </div>
            <SettingRow title={h.bell} htmlFor="holiday-bell" help={current.sound ? h.bellHelp : h.bellMuted}>
              <div class="ligungi-setting__inline">
                <button type="button" class="button button-empty" onClick={ringBell}>
                  {t.settings.test}
                </button>
                <Toggle id="holiday-bell" checked={current.holidayBell} label={h.bell} onChange={(holidayBell) => updatePrefs({ holidayBell })} />
              </div>
            </SettingRow>
            <SettingRow title={h.decor} htmlFor="holiday-decor" help={h.decorHelp}>
              <Toggle id="holiday-decor" checked={current.holidayDecor} label={h.decor} onChange={(holidayDecor) => updatePrefs({ holidayDecor })} />
            </SettingRow>
          </form>
          <div class="ligungi-prefs-group__preview">
            <PiecePreview />
          </div>
        </div>
        <div class="ligungi-holiday__actions">
          <button
            type="button"
            class="button button-empty"
            disabled={!board && !pieces}
            onClick={() => updatePrefs({ holidayBoard: null, holidayPieces: null })}
          >
            {h.backToMine}
          </button>
          <a class="button" href="/computer">
            {h.play}
          </a>
        </div>
      </section>
      {view && (
        <>
          <Gifts view={view} />
          <PuzzleCalendar view={view} />
          <FirstMate view={view} />
          <FestiveEmblems />
        </>
      )}
    </main>
  );
};
