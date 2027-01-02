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
 *
 * It says what is to be kept for the next day (the settings and a game that is not over) and which sound to play, and
 * leaves the keeping and the playing to the console.
 */
#ifndef LIGUNGI_UI_H
#define LIGUNGI_UI_H

#include <stdbool.h>
#include <stdint.h>

#include "../../core/ligungi_lesson.h"
#include "../../core/ligungi_play.h"
#include "../../core/ligungi_puzzle.h"
#include "canvas.h"
#include "store.h"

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

enum {
  LG_SCREEN_HOME,
  LG_SCREEN_SETUP,
  LG_SCREEN_GAME,
  LG_SCREEN_SETTINGS,
  LG_SCREEN_ABOUT,
  LG_SCREEN_OPENING,
  LG_SCREEN_PUZZLES,
  LG_SCREEN_PUZZLE,
  /* What is learned from: its ways, a list of one of them, an exercise of a lesson, a piece on its own, the coordinates. */
  LG_SCREEN_LEARN,
  LG_SCREEN_LIST,
  LG_SCREEN_LESSON,
  LG_SCREEN_PIECE,
  LG_SCREEN_COORDS,
  /* The casual rule options of a game, from its setup. */
  LG_SCREEN_RULES,
  /* The board editor. The analysis board is the game's own screen. */
  LG_SCREEN_EDITOR,
  /* The achievements a player earns alone. */
  LG_SCREEN_FEATS
};

/* The sounds, in the order each sound set has them, and the site's four sets. */
enum { LG_SOUND_NONE, LG_SOUND_MOVE, LG_SOUND_CAPTURE, LG_SOUND_CHECK, LG_SOUND_VICTORY, LG_SOUND_DEFEAT, LG_SOUND_DRAW, LG_SOUND_NOTIFY, LG_SOUNDS };
#define LG_SOUND_SETS 4

/*
 * `seed` is anything that differs from one start of the console to the next, for the computer's choices. `kept` is what
 * lg_ui_keep gave on another day, `kept_size` bytes of it, or none: the settings are taken from it, and a game that
 * was not over is offered again. `language` is for a console that kept nothing. `keeps` says whether the console has
 * where to keep, which the player is told when it has not.
 */
void lg_ui_start(uint8_t language, uint16_t seed, const uint8_t *kept, uint16_t kept_size, bool keeps);
/*
 * The site's puzzles, as the text of ../../content/puzzles.tsv from `text` up to `end`, which stays where it is. Given
 * before lg_ui_start, which reads what was kept of them.
 */
void lg_ui_puzzles(const char *text, const char *end);
/*
 * How many positions the two stronger levels of the computer look at between two frames, which is about what the
 * console gets through in one: they think while the screens go on being drawn. Given before lg_ui_start.
 */
void lg_ui_thinking(uint16_t nodes);
/*
 * A console whose processor runs at twice the speed, as a DSi: the stronger levels look at twice the positions between
 * two frames, and a setting that only such a console shows says what they make of it, the same move in half the time
 * or twice the positions in the time it took. `level4` and `level5` are the positions a move of each looks at on a
 * console that does not, as given to lg_play_thinking; 0 for a console at the plain speed. Given before lg_ui_start.
 */
void lg_ui_fast(uint32_t level4, uint32_t level5);
/* The site's lessons, practice positions and texts, as the text of lessons.tsv, practice.tsv and texts.tsv, given the same way. */
void lg_ui_content(const char *lessons, const char *lessons_end, const char *practice, const char *practice_end, const char *texts, const char *texts_end);
/* The day, by the console's clock: the puzzle of the day and the records of a day go by it. Told again when it changes. */
void lg_ui_day(uint16_t year, uint8_t month, uint8_t day);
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
/*
 * What is to be kept, written into `out`, which has room for LG_STORE_ROOM bytes. Returns how many bytes it is when it
 * changed since it was last asked, and 0 when there is nothing new to write, or while a move waits to be confirmed.
 */
uint16_t lg_ui_keep(uint8_t *out);
/* The sound to play now, asked once a frame, and the set it is from: LG_SOUND_NONE most of the time. */
uint8_t lg_ui_sound(uint8_t *set);

/* For the tests: which screen is up, the game being played, and where to touch. */
uint8_t lg_ui_screen(void);
const lg_play *lg_ui_play(void);
void lg_ui_where_square(uint8_t square, int16_t *x, int16_t *y);
void lg_ui_where_hand(uint8_t role, int16_t *x, int16_t *y);
/*
 * An item of the first screen, from 0: the game that was not over, which is there only when there is one, against the
 * computer, two players, the puzzles, what is learned from, the analysis board, the achievements, the settings, about
 * the game.
 */
void lg_ui_where_home(uint8_t item, int16_t *x, int16_t *y);
/* A way to solve puzzles on their screen, from 0: the puzzle of the day, training, a Streak, a Storm. */
void lg_ui_where_puzzles(uint8_t item, int16_t *x, int16_t *y);
/* The puzzle on the screen, where its solver is. The button that acts on it is where a game has "done". */
const lg_puzzle *lg_ui_puzzle(void);
/* Whether the moves of the game are being gone through, and how many of them the board shows. */
bool lg_ui_review(uint16_t *ply);
/*
 * A way to learn on their screen, from 0: the lessons, the practice positions, the rules, a piece on its own, the
 * coordinates, the tour. Then a row of the list one of them opens, from 0 on the page that is shown.
 */
void lg_ui_where_learn(uint8_t item, int16_t *x, int16_t *y);
void lg_ui_where_row(uint8_t row, int16_t *x, int16_t *y);
/* The exercise on the screen and how it is going. The button that acts on it is where a game has "done". */
const lg_exercise *lg_ui_exercise(void);
const lg_lesson *lg_ui_lesson(void);
/* How the practice position being played stands, as lg_practice_result says it, or 0xFF when none is. */
uint8_t lg_ui_practice(void);
/* The square a round of the coordinates asks for, or LG_NO_SQUARE when none is going, and the score of the round. */
uint8_t lg_ui_coords(uint16_t *score);
/* A page of the settings, from 0: the game, its look, the upper screen, the sound. */
void lg_ui_where_page(uint8_t page, int16_t *x, int16_t *y);
/*
 * An option of a setting of the page that is open: the setting from 0 (language, confirming a move, pieces shown, how
 * a console at twice the speed thinks; pieces, their shape, their colors, board, coordinates; theme, move list, zen,
 * piece names; sound, sound set) and the option in it.
 */
void lg_ui_where_setting(uint8_t setting, uint8_t option, int16_t *x, int16_t *y);
/*
 * The analysis board: whether it is up, where its search for a mate is (0 not asked, 1 looking, 2 found, 3 none found)
 * and in how many moves the mate it found is. The editor: its position, a piece to place by its role, and its two
 * switches, whose pieces are placed and whether they go to the hand.
 */
bool lg_ui_analysis(uint8_t *mate, uint8_t *moves);
const lg_position *lg_ui_edited(void);
void lg_ui_where_palette(uint8_t role, int16_t *x, int16_t *y);
void lg_ui_where_switch(bool target, int16_t *x, int16_t *y);
/*
 * The achievements of a game. What the winner of a finished one did in it, whatever the game, as bits: bit 1 a
 * betrayal on the way, which only a game with all its moves recorded tells, and bit 2 the mate given with the Ninja.
 * And what the player has earned so far, as the same bits, with the level of the days in a row, and where each of the
 * three is on its screen.
 */
uint8_t lg_ui_feats_of(const lg_play *play);
uint8_t lg_ui_feats(uint8_t *daily_level);
void lg_ui_where_feat(uint8_t feat, int16_t *x, int16_t *y);
/* The way back to the first screen, where a screen has one. */
void lg_ui_where_back(int16_t *x, int16_t *y);
/* An option of the setup: the group from 0 (mode, level, side, play, the casual rules, back) and the option in it. */
void lg_ui_where_option(uint8_t group, uint8_t option, int16_t *x, int16_t *y);
/*
 * A choice of a casual rule option on their screen: the draft (0), how done is declared, who moves first after the
 * draft, the betrayal, who starts, then the way back to the rulebook (5), which has one choice.
 */
void lg_ui_where_rule(uint8_t group, uint8_t option, int16_t *x, int16_t *y);
/*
 * The buttons beside the board, and an item of the menu that is open: back to the game, take back, analyze, play again
 * and new game from 0, or the moves offered for a square and then giving up.
 */
void lg_ui_where_done(int16_t *x, int16_t *y);
void lg_ui_where_menu(int16_t *x, int16_t *y);
void lg_ui_where_item(uint8_t item, int16_t *x, int16_t *y);
/* Whether every label fits the button it is drawn in, in every language. */
bool lg_ui_texts_fit(void);

#endif
