// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { MoveListPreview } from '../prefs/MoveListPreview.tsx';
import { PiecePreview } from '../prefs/PiecePreview.tsx';
import { PIECE_STYLES, PIECE_VISIBILITIES, TOWER_CONTENTS } from '@ligungi/board';
import { initialPosition, legalMoves, topOf } from '@ligungi/engine';
import { customBoardStyle, DEFAULT_CUSTOM_BOARD, type BoardWarning } from '../prefs/boardColors.ts';
import { customPieceStyle, DEFAULT_CUSTOM_PIECES, type PieceWarning } from '../prefs/pieceColors.ts';
import { Checkbox, ColorField, FieldRow, OptionCards, SettingRow, Toggle } from '../components/ui.tsx';
import { setLanguage, themeLabel, useT, type Messages } from '../i18n/index.ts';
import { languageName } from '../i18n/languages.ts';
import { Swatch, boardThemeLabel, paletteFaces, paletteLabel, shapeLabel, styleLabel } from '../prefs/appearanceOptions.tsx';
import {
  BOARD_SIZES,
  BOARD_THEMES,
  BOARD_VIEWS,
  BYOYOMI_COUNTS,
  CONFIRM_MOVES,
  PREMOVES,
  KANJI_FONTS,
  LANGS,
  OPPONENT_PIECES,
  PIECE_PALETTES,
  PIECE_SHAPES,
  SOUND_SETS,
  SPEECH_PLACES,
  SPEECH_STYLES,
  SPOKEN_MOVES,
  THEMES,
  TOWER_TAPS,
  TURN_SOUNDS,
  prefs,
  prefsKept,
  updatePrefs,
  type Prefs,
  type SpeechPlace,
} from '../prefs/prefs.ts';
import { enableNotifications, notifyPermission } from '../notify.ts';
import { playSound } from '../sound.ts';
import { speakSample } from '../blind/speech.ts';
import { goToSection } from '../core/motion.ts';
import { useStore } from '../core/store.ts';
import { useHolidayLooks } from '../holiday/looks.ts';
import { TowerTapPreview } from '../prefs/TowerTapPreview.tsx';
import { SettingsShell } from '../prefs/SettingsShell.tsx';
import { PushSetting } from '../prefs/PushSetting.tsx';

/** A titled group of settings; with a preview, the rows sit on the left and the preview on the right. */
const Group = ({
  id,
  title,
  help,
  preview,
  children,
}: {
  id: string;
  title: string;
  help?: string;
  preview?: ComponentChildren;
  children: ComponentChildren;
}) => (
  <section id={id} class={`ligungi-card ligungi-settings__card ligungi-prefs-group${preview ? ' ligungi-prefs-group--preview' : ''}`}>
    <h2>{title}</h2>
    {help && <p class="ligungi-prefs-group__help">{help}</p>}
    <div class="ligungi-prefs-group__body">
      <div class="ligungi-prefs-group__rows">{children}</div>
      {preview && <div class="ligungi-prefs-group__preview">{preview}</div>}
    </div>
  </section>
);

/** A Samurai stepping forward from the start, said in the chosen form when the player tries the voice. */
const trySpeech = (): void => {
  const start = initialPosition('beginner');
  const moves = legalMoves(start);
  const move = moves.find((m) => m.kind === 'move' && topOf(start.board[m.from]!)?.role === 'samurai' && m.action === 'move') ?? moves[0];
  if (move) speakSample(start, move);
};

/** How moves are said and where, under the spoken moves choice. */
const SpeechSettings = () => {
  const s = useT().settings;
  const { spokenStyle, spokenPlaces } = useStore(prefs);
  const toggle = (place: SpeechPlace, on: boolean) => updatePrefs({ spokenPlaces: SPEECH_PLACES.filter((p) => (p === place ? on : spokenPlaces.includes(p))) });
  return (
    <>
      <div class="ligungi-setting">
        <OptionCards
          name="pref-spokenStyle"
          legend={s.spokenStyle}
          layout="segmented"
          value={spokenStyle}
          options={SPEECH_STYLES.map((value) => ({ value, label: s.spokenStyles[value] }))}
          onChange={(value) => updatePrefs({ spokenStyle: value })}
          help={s.spokenStyleHelp}
        />
      </div>
      <div class="ligungi-setting">
        <fieldset class="ligungi-speech-places">
          <legend class="ligungi-choice__legend">{s.spokenPlaces}</legend>
          {SPEECH_PLACES.map((place) => (
            <Checkbox
              key={place}
              id={`pref-speech-${place}`}
              checked={spokenPlaces.includes(place)}
              label={s.spokenPlaceNames[place]}
              onChange={(on) => toggle(place, on)}
            />
          ))}
          <small class="form-help">{s.spokenPlacesHelp}</small>
          <button type="button" class="button button-empty" onClick={trySpeech}>
            {s.test}
          </button>
        </fieldset>
      </div>
    </>
  );
};

/** The groups of the page, in order, for the index at the top. */
const GROUPS: ReadonlyArray<readonly [string, (s: Messages['settings']) => string]> = [
  ['prefs-appearance', (s) => s.groupAppearance],
  ['prefs-game', (s) => s.groupGame],
  ['prefs-record', (s) => s.groupRecord],
  ['prefs-accessibility', (s) => s.groupAccessibility],
];

type BooleanPref = { [K in keyof Prefs]: Prefs[K] extends boolean ? K : never }[keyof Prefs];

/** The custom piece palette: face and symbol colors of each side, with what would make the pieces hard to read. */
const CustomPieceColors = () => {
  const s = useT().settings;
  const { customPieces } = useStore(prefs);
  const { warnings } = customPieceStyle(customPieces);
  const set = (patch: Partial<Prefs['customPieces']>) => updatePrefs({ customPieces: { ...customPieces, ...patch } });
  const text: Record<PieceWarning, string> = {
    whiteInk: s.customWarnWhiteInk,
    blackInk: s.customWarnBlackInk,
    sidesAlike: s.customWarnSidesAlike,
  };
  const changed = (Object.keys(DEFAULT_CUSTOM_PIECES) as Array<keyof Prefs['customPieces']>).some((key) => customPieces[key] !== DEFAULT_CUSTOM_PIECES[key]);
  return (
    <div class="ligungi-custom-board">
      <FieldRow>
        <ColorField id="pref-white-face" label={s.customWhiteFace} value={customPieces.whiteFace} onChange={(whiteFace) => set({ whiteFace })} />
        <ColorField id="pref-white-ink" label={s.customWhiteInk} value={customPieces.whiteInk} onChange={(whiteInk) => set({ whiteInk })} />
      </FieldRow>
      <FieldRow>
        <ColorField id="pref-black-face" label={s.customBlackFace} value={customPieces.blackFace} onChange={(blackFace) => set({ blackFace })} />
        <ColorField id="pref-black-ink" label={s.customBlackInk} value={customPieces.blackInk} onChange={(blackInk) => set({ blackInk })} />
      </FieldRow>
      <p class="ligungi-custom-board__help">{s.customPiecesHelp}</p>
      {warnings.length > 0 && (
        <ul class="ligungi-warnings" role="status">
          {warnings.map((warning) => (
            <li key={warning}>{text[warning]}</li>
          ))}
        </ul>
      )}
      {changed && (
        <button type="button" class="button button-empty" onClick={() => updatePrefs({ customPieces: DEFAULT_CUSTOM_PIECES })}>
          {s.customReset}
        </button>
      )}
    </div>
  );
};

/** The colors of the custom board theme, with what would make that board hard to read. */
const CustomBoardColors = () => {
  const s = useT().settings;
  const { customBoard, customPieces, pieceShape, komaPalette, discPalette } = useStore(prefs);
  const { warnings } = customBoardStyle(customBoard, paletteFaces(pieceShape === 'koma' ? komaPalette : discPalette, customPieces));
  const set = (patch: Partial<Prefs['customBoard']>) => updatePrefs({ customBoard: { ...customBoard, ...patch } });
  const text: Record<BoardWarning, string> = {
    lines: s.customWarnLines,
    whitePieces: s.customWarnWhitePieces,
    blackPieces: s.customWarnBlackPieces,
    marks: s.customWarnMarks,
  };
  const changed = customBoard.board !== DEFAULT_CUSTOM_BOARD.board || customBoard.line !== DEFAULT_CUSTOM_BOARD.line;
  return (
    <div class="ligungi-custom-board">
      <FieldRow>
        <ColorField id="pref-board-color" label={s.customBoardColor} value={customBoard.board} onChange={(board) => set({ board })} />
        <ColorField id="pref-line-color" label={s.customLineColor} value={customBoard.line} onChange={(line) => set({ line })} />
      </FieldRow>
      <p class="ligungi-custom-board__help">{s.customBoardHelp}</p>
      {warnings.length > 0 && (
        <ul class="ligungi-warnings" role="status">
          {warnings.map((warning) => (
            <li key={warning}>{text[warning]}</li>
          ))}
        </ul>
      )}
      {changed && (
        <button type="button" class="button button-empty" onClick={() => updatePrefs({ customBoard: DEFAULT_CUSTOM_BOARD })}>
          {s.customReset}
        </button>
      )}
    </div>
  );
};

export const SettingsPage = () => {
  const t = useT();
  const s = t.settings;
  const current = useStore(prefs);
  const permission = useStore(notifyPermission);
  const worn = useHolidayLooks();
  const kept = useStore(prefsKept);
  const [languageFailed, setLanguageFailed] = useState(false);
  /** The holiday's board or pieces cover the player's own, so none of these is the current one; picking one takes them off. */
  const covered = (
    <>
      {s.holidayWorn} <a href="/holidays">{s.holidayWornLink}</a>
    </>
  );
  const choice = <K extends keyof Prefs>(
    key: K,
    title: string,
    options: Array<[Prefs[K], string]>,
    extra: { help?: ComponentChildren; layout?: 'row' | 'segmented'; covered?: boolean; onChange?: (value: Prefs[K]) => void } = {},
  ) => (
    <div class="ligungi-setting">
      <OptionCards
        name={`pref-${key}`}
        legend={title}
        layout={extra.layout ?? 'segmented'}
        value={extra.covered ? null : current[key]}
        options={options.map(([value, label]) => ({ value, label }))}
        onChange={(value) => (extra.onChange ? extra.onChange(value) : updatePrefs({ [key]: value } as Partial<Prefs>))}
        {...(extra.help !== undefined ? { help: extra.help } : {})}
      />
    </div>
  );
  const toggle = (key: BooleanPref, title: string, help?: string) => (
    <SettingRow title={title} htmlFor={`pref-${key}`} {...(help ? { help } : {})}>
      <Toggle id={`pref-${key}`} checked={current[key]} label={title} onChange={(value) => updatePrefs({ [key]: value })} />
    </SettingRow>
  );

  return (
    <SettingsShell active="settings" title={s.title}>
      <nav class="ligungi-chips ligungi-prefs-index" aria-label={s.groupsIndex}>
        {GROUPS.map(([id, label]) => (
          <button key={id} type="button" class="ligungi-chip" onClick={() => goToSection(id)}>
            {label(s)}
          </button>
        ))}
      </nav>
      <form class="form3 ligungi-prefs" onSubmit={(e) => e.preventDefault()}>
        <Group id="prefs-appearance" title={s.groupAppearance} help={s.groupAppearanceHelp} preview={<PiecePreview />}>
          {choice('lang', s.language, [['auto', s.auto], ...LANGS.map((lang): [Prefs['lang'], string] => [lang, languageName(lang)])], {
            onChange: (lang) => void setLanguage(lang).then((done) => setLanguageFailed(!done)),
          })}
          {languageFailed && (
            <p class="error" role="alert">
              {s.languageFailed}
            </p>
          )}
          {choice(
            'theme',
            s.theme,
            THEMES.map((theme) => [theme, themeLabel(t, theme)]),
          )}
          {choice(
            'boardView',
            s.boardView,
            BOARD_VIEWS.map((view) => [view, s.boardViews[view]]),
            { help: s.boardViewHelp },
          )}
          {choice(
            'boardTheme',
            s.boardTheme,
            BOARD_THEMES.map((name) => [name, boardThemeLabel(s, name)]),
            { help: worn.board ? covered : s.boardThemeHelp, layout: 'row', covered: worn.board !== null },
          )}
          {current.boardTheme === 'custom' && <CustomBoardColors />}
          {choice(
            'pieceShape',
            s.pieceShape,
            PIECE_SHAPES.map((shape) => [shape, shapeLabel(s, shape)]),
            { help: s.pieceShapeHelp },
          )}
          {choice(
            'pieceStyle',
            s.pieceStyle,
            PIECE_STYLES.map((style) => [style, styleLabel(s, style)]),
            { help: s.pieceStyleHelp },
          )}
          {current.pieceStyle === 'kanji' && (
            <div class="ligungi-setting">
              <OptionCards
                name="pref-kanjiFont"
                legend={s.kanjiFont}
                layout="row"
                value={current.kanjiFont}
                options={KANJI_FONTS.map((font) => ({
                  value: font,
                  label: { system: s.kanjiFontSystem, brush: s.kanjiFontBrush, serif: s.kanjiFontSerif, gothic: s.kanjiFontGothic, pop: s.kanjiFontPop }[font],
                  icon: (
                    <span class={`ligungi-font-sample ligungi-font-sample--${font}`} aria-hidden="true">
                      帥
                    </span>
                  ),
                }))}
                onChange={(kanjiFont) => updatePrefs({ kanjiFont })}
                help={s.kanjiFontHelp}
              />
            </div>
          )}
          {(current.pieceStyle === 'kanji' || current.pieceStyle === 'letters') &&
            choice(
              'opponentPieces',
              s.opponentPieces,
              OPPONENT_PIECES.map((value) => [value, value === 'turned' ? s.opponentPiecesTurned : s.opponentPiecesUpright]),
              { help: s.opponentPiecesHelp },
            )}
          <div class="ligungi-setting">
            {current.pieceShape === 'koma' ? (
              <OptionCards
                name="pref-komaPalette"
                legend={s.pieceColors}
                layout="row"
                value={worn.pieces ? null : current.komaPalette}
                help={worn.pieces ? covered : undefined}
                options={PIECE_PALETTES.koma.map((palette) => ({
                  value: palette,
                  label: paletteLabel(s, palette),
                  icon: <Swatch faces={paletteFaces(palette, current.customPieces)} />,
                }))}
                onChange={(komaPalette) => updatePrefs({ komaPalette })}
              />
            ) : (
              <OptionCards
                name="pref-discPalette"
                legend={s.pieceColors}
                layout="row"
                value={worn.pieces ? null : current.discPalette}
                help={worn.pieces ? covered : undefined}
                options={PIECE_PALETTES.disc.map((palette) => ({
                  value: palette,
                  label: paletteLabel(s, palette),
                  icon: <Swatch faces={paletteFaces(palette, current.customPieces)} />,
                }))}
                onChange={(discPalette) => updatePrefs({ discPalette })}
              />
            )}
          </div>
          {(current.pieceShape === 'koma' ? current.komaPalette : current.discPalette) === 'custom' && <CustomPieceColors />}
          <SettingRow title={s.moveGuides} htmlFor="pref-moveGuides" help={current.pieceShape === 'koma' ? s.moveGuidesKoma : s.moveGuidesHelp}>
            <Toggle
              id="pref-moveGuides"
              checked={current.moveGuides && current.pieceShape === 'disc'}
              disabled={current.pieceShape === 'koma'}
              label={s.moveGuides}
              onChange={(moveGuides) => updatePrefs({ moveGuides })}
            />
          </SettingRow>
          {choice(
            'towerContents',
            s.towerContents,
            TOWER_CONTENTS.map((mode) => [mode, s.towerContentsModes[mode]]),
            { help: s.towerContentsHelp },
          )}
          {toggle('coordinates', s.coordinates, s.coordinatesHelp)}
          {choice(
            'zoom',
            s.boardSize,
            [
              [BOARD_SIZES[0], s.sizeSmall],
              [BOARD_SIZES[1], s.sizeMedium],
              [BOARD_SIZES[2], s.sizeLarge],
              [BOARD_SIZES[3], s.sizeMax],
            ],
            {
              help: (
                <a href="/analysis" target="_blank" rel="noopener">
                  {s.viewOnBoard}
                </a>
              ),
            },
          )}
        </Group>

        <Group id="prefs-game" title={s.groupGame} help={s.groupGameHelp}>
          {choice(
            'confirmMove',
            s.confirmMove,
            CONFIRM_MOVES.map((value) => [value, s.confirmMoves[value]]),
            { help: s.confirmMoveHelp },
          )}
          {choice(
            'premoves',
            s.premoves,
            PREMOVES.map((value) => [value, s.premoveChoices[value]]),
            { help: s.premovesHelp },
          )}
          {toggle('keyboardMove', s.keyboardMove, s.keyboardMoveHelp)}
          {toggle('zen', s.zen, s.zenHelp)}
          {toggle('zenKey', s.zenKey, s.zenKeyHelp)}
          <SettingRow title={s.sound} htmlFor="pref-sound" help={s.soundHelp}>
            <div class="ligungi-setting__inline">
              <button type="button" class="button button-empty" onClick={() => playSound('move')}>
                {s.test}
              </button>
              <Toggle id="pref-sound" checked={current.sound} label={s.sound} onChange={(sound) => updatePrefs({ sound })} />
            </div>
          </SettingRow>
          <div class="ligungi-setting">
            <OptionCards
              name="pref-soundSet"
              legend={s.soundSet}
              layout="segmented"
              value={current.soundSet}
              options={SOUND_SETS.map((value) => ({ value, label: s.soundSets[value] }))}
              onChange={(soundSet) => {
                updatePrefs({ soundSet });
                playSound('move');
              }}
              help={s.soundSetHelp}
            />
          </div>
          {choice(
            'turnSound',
            s.turnSound,
            TURN_SOUNDS.map((value) => [value, s.turnSounds[value]]),
            {
              help: s.turnSoundHelp,
              onChange: (turnSound) => {
                updatePrefs({ turnSound });
                if (turnSound !== 'off') playSound('notify');
              },
            },
          )}
          {choice(
            'byoyomiCount',
            s.byoyomiCount,
            BYOYOMI_COUNTS.map((value) => [value, s.byoyomiCounts[value]]),
            { help: s.byoyomiCountHelp },
          )}
          {choice(
            'spokenMoves',
            s.spokenMoves,
            SPOKEN_MOVES.map((value) => [value, s.spokenMovesOptions[value]]),
            { help: s.spokenMovesHelp },
          )}
          {current.spokenMoves !== 'off' && <SpeechSettings />}
          <SettingRow
            title={s.notifications}
            htmlFor="pref-notifications"
            help={permission === 'unsupported' ? s.notificationsUnsupported : permission === 'denied' ? s.notificationsBlocked : s.notificationsHelp}
          >
            <Toggle
              id="pref-notifications"
              checked={current.notifications && permission === 'granted'}
              disabled={permission === 'unsupported'}
              label={s.notifications}
              onChange={(on) => {
                if (on) void enableNotifications({ title: s.notifications, body: s.notificationsSample });
                else updatePrefs({ notifications: false });
              }}
            />
          </SettingRow>
          <PushSetting />
          <div class="ligungi-setting ligungi-tap-setting">
            <OptionCards
              name="pref-towerTap"
              legend={s.towerTap}
              layout="row"
              value={current.towerTap}
              options={TOWER_TAPS.map((value) => ({ value, label: s.towerTaps[value] }))}
              onChange={(towerTap) => updatePrefs({ towerTap })}
              help={s.towerTapHelp}
            />
            <TowerTapPreview mode={current.towerTap} />
          </div>
          {toggle('hoverReach', s.hoverReach, s.hoverReachHelp)}
          {toggle('animation', s.animation, s.animationHelp)}
          {choice(
            'pieceVisibility',
            s.pieceVisibility,
            PIECE_VISIBILITIES.map((value) => [value, s.pieceVisibilities[value]]),
            { help: s.pieceVisibilityHelp },
          )}
          {current.pieceVisibility !== 'shown' && toggle('peekPieces', s.peekPieces, s.peekPiecesHelp)}
        </Group>

        <Group id="prefs-record" title={s.groupRecord} help={s.groupRecordHelp} preview={<MoveListPreview />}>
          {choice(
            'pieceNames',
            s.pieceNames,
            [
              ['local', s.pieceNamesLocal],
              ['ja', s.pieceNamesJapanese],
            ],
            { help: s.pieceNamesHelp },
          )}
          {choice(
            'notation',
            s.notation,
            [
              ['named', s.notationNamed],
              ['rulebook', s.notationRulebook],
              ['machine', s.notationMachine],
            ],
            { help: s.notationHelp },
          )}
        </Group>

        <Group id="prefs-accessibility" title={s.groupAccessibility} help={s.groupAccessibilityHelp}>
          {toggle('screenReader', t.blind.setting, t.blind.settingHelp)}
        </Group>
      </form>
      {kept ? (
        <p class="ligungi-notice">{s.saved}</p>
      ) : (
        <p class="error" role="alert">
          {s.notSaved}
        </p>
      )}
    </SettingsShell>
  );
};
