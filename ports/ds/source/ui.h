/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * The game's two screens and what the player does on them. It knows nothing of the console: it is told of a touch or
 * a button and draws on two pictures in memory, so it runs the same on a computer, where the tests drive it.
 *
 * After an opening, the lower screen, the one touched, has the first screen with the ways to play, the settings and
 * what the game is, the setup of a game, and then the board with the hand of whoever is to place; the upper one tells
 * whose turn it is and shows the other hand, the tower picked and the last moves. The look is the site's: its dark
 * theme, its blue for what is chosen, its pieces and its boards.
 */
#ifndef LIGUNGI_UI_H
#define LIGUNGI_UI_H

#include <stdbool.h>
#include <stdint.h>

#include "../../core/ligungi_play.h"
#include "canvas.h"

enum {
  LG_KEY_UP,
  LG_KEY_DOWN,
  LG_KEY_LEFT,
  LG_KEY_RIGHT,
  LG_KEY_A,
  LG_KEY_B,
  LG_KEY_X,
  LG_KEY_Y,
  LG_KEY_L,
  LG_KEY_R,
  LG_KEY_START,
  LG_KEY_SELECT
};

enum { LG_SCREEN_HOME, LG_SCREEN_SETUP, LG_SCREEN_GAME, LG_SCREEN_SETTINGS, LG_SCREEN_ABOUT, LG_SCREEN_OPENING };

/* `seed` is anything that differs from one start of the console to the next, for the computer's choices. */
void lg_ui_start(uint8_t language, uint16_t seed);
/* The pen going down on the lower screen. */
void lg_ui_touch(int16_t x, int16_t y);
/* A button going down. */
void lg_ui_key(uint8_t key);
/*
 * Once a frame. The computer moves from here, which can take a while. True when the screens changed and must be drawn
 * again: it says so once before the computer thinks, so that the player sees it is thinking.
 */
bool lg_ui_frame(void);
void lg_ui_draw(const lg_canvas *top, const lg_canvas *bottom);
/*
 * How dark both screens are to be shown, from 0 to 16, which is black: the opening comes out of black and goes back
 * into it. The console does it with its own brightness, so nothing is drawn again for it.
 */
uint8_t lg_ui_dark(void);

/* For the tests: which screen is up, the game being played, and where to touch. */
uint8_t lg_ui_screen(void);
const lg_play *lg_ui_play(void);
void lg_ui_where_square(uint8_t square, int16_t *x, int16_t *y);
void lg_ui_where_hand(uint8_t role, int16_t *x, int16_t *y);
/* An item of the first screen, from 0: against the computer, two players, the settings, about the game. */
void lg_ui_where_home(uint8_t item, int16_t *x, int16_t *y);
/* An option of the settings: the setting from 0 (language, pieces, board, coordinates, back) and the option in it. */
void lg_ui_where_setting(uint8_t setting, uint8_t option, int16_t *x, int16_t *y);
/* The way back to the first screen, where a screen has one. */
void lg_ui_where_back(int16_t *x, int16_t *y);
/* An option of the setup: the group from 0 (mode, level, side, play, back) and the option in it. */
void lg_ui_where_option(uint8_t group, uint8_t option, int16_t *x, int16_t *y);
/*
 * The buttons beside the board, and an item of the menu that is open: back to the game, take back, play again and new
 * game from 0, or the moves offered for a square and then giving up.
 */
void lg_ui_where_done(int16_t *x, int16_t *y);
void lg_ui_where_menu(int16_t *x, int16_t *y);
void lg_ui_where_item(uint8_t item, int16_t *x, int16_t *y);
/* Whether every label fits the button it is drawn in, in every language. */
bool lg_ui_texts_fit(void);

#endif
