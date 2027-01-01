/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/* Every text the game shows, in the languages of the site that it carries: English, Portuguese and Spanish. */
#ifndef LIGUNGI_TEXTS_H
#define LIGUNGI_TEXTS_H

#include <stdint.h>

enum { LG_ENGLISH, LG_PORTUGUESE, LG_SPANISH, LG_LANGUAGES };

enum {
  T_TAGLINE,
  T_AGAINST_COMPUTER,
  T_TWO_PLAYERS,
  T_SETTINGS,
  T_ABOUT,
  T_PIECES,
  T_ILLUSTRATED,
  T_KANJI,
  T_BOARD,
  /* The four boards of the site, by its names for them. */
  T_BOARD_NAME,
  T_COORDINATES = T_BOARD_NAME + 4,
  T_SHOW,
  T_HIDE,
  T_COORDINATES_HINT,
  T_VERSION,
  T_CONTRIBUTORS,
  T_ABOUT_FREE,
  T_ABOUT_SUPPORT,
  T_ABOUT_CREDITS,
  T_ABOUT_OWNERS,
  T_PLAY,
  /* The four modes and what each is, in the order of the rules. */
  T_MODE_NAME,
  T_MODE_ABOUT = T_MODE_NAME + 4,
  T_LEVEL = T_MODE_ABOUT + 4,
  /* The three levels of the computer, as the site names and explains them. */
  T_LEVEL_NAME,
  T_LEVEL_HINT = T_LEVEL_NAME + 3,
  T_WHITE = T_LEVEL_HINT + 3,
  T_BLACK,
  T_RANDOM,
  T_YOUR_TURN,
  T_WHITE_TO_MOVE,
  T_BLACK_TO_MOVE,
  T_THINKING,
  T_CHECK,
  T_DRAFT,
  T_MARSHAL_FIRST,
  T_MATE,
  T_NO_MOVE,
  T_CAPTURED,
  T_REPETITION,
  T_INSUFFICIENT,
  T_WHITE_WINS,
  T_BLACK_WINS,
  T_DRAW,
  T_DONE,
  T_MENU,
  T_RESUME,
  T_TAKE_BACK,
  T_PLAY_AGAIN,
  T_NEW_GAME,
  T_MOVE,
  T_CAPTURE,
  T_STACK,
  T_STACK_BETRAY,
  T_PLACE,
  T_PLACE_BETRAY,
  T_CANCEL,
  T_HAND,
  T_TOWER,
  T_LAST_MOVES,
  T_HINT_PICK,
  T_HINT_BUTTONS,
  T_CONTINUE,
  T_MOVES_ONE,
  T_MOVES_MANY,
  T_NOT_KEPT,
  T_LONG_GAME,
  /* The pages of the settings. */
  T_PAGE_NAME,
  T_SOUND = T_PAGE_NAME + 3,
  T_ON,
  T_OFF,
  T_SOUND_SET,
  /* The four sound sets of the site, by its names for them. */
  T_SOUND_SET_NAME,
  T_SOUND_HINT = T_SOUND_SET_NAME + 4,
  /* The names of the 14 pieces, in the order of the roles. */
  T_PIECE,
  T_COUNT = T_PIECE + 14
};

extern const char *const LG_LANGUAGE_NAMES[LG_LANGUAGES];

const char *lg_t(uint8_t language, uint8_t text);

#endif
