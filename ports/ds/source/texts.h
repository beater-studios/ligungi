/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/* Every text the game shows, in the languages of the site that it carries: English, Portuguese and Spanish. */
#ifndef LIGUNGI_TEXTS_H
#define LIGUNGI_TEXTS_H

#include <stdint.h>

enum { LG_ENGLISH, LG_PORTUGUESE, LG_SPANISH, LG_LANGUAGES };

enum {
  T_TAGLINE,
  T_MODE,
  T_OPPONENT,
  T_SIDE,
  T_LANGUAGE,
  T_PLAY,
  /* The four modes and what each is, in the order of the rules. */
  T_MODE_NAME,
  T_MODE_ABOUT = T_MODE_NAME + 4,
  /* The three levels of the computer. */
  T_COMPUTER = T_MODE_ABOUT + 4,
  T_TWO_PLAYERS = T_COMPUTER + 3,
  T_WHITE,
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
  /* The names of the 14 pieces, in the order of the roles. */
  T_PIECE,
  T_COUNT = T_PIECE + 14
};

extern const char *const LG_LANGUAGE_NAMES[LG_LANGUAGES];

const char *lg_t(uint8_t language, uint8_t text);

#endif
