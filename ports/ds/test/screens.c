/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * Plays the game on a computer as a player would on the console, by touches and by buttons, with no console involved:
 *
 *   screens [folder for pictures]
 *
 * It goes through the opening, the settings and what the game says of itself, sets up games, plays them to the end one
 * move by touch and the next by buttons, opens the menu, takes moves back and plays against the computer from both
 * sides, checking after each step that the game is where it should be.
 * Both screens are drawn after every step, which a build with the sanitizers checks for drawing outside them. With a
 * folder, it leaves pictures of the screens there (.bmp), to look at.
 */
#include <stdio.h>
#include <string.h>

#include "../../core/ligungi_ai.h"
#include "../source/texts.h"
#include "../source/ui.h"

enum { HOME_COMPUTER, HOME_TWO, HOME_SETTINGS, HOME_ABOUT };
enum { SET_LANGUAGE, SET_PIECES, SET_BOARD, SET_COORDINATES, SET_BACK };
enum { ILLUSTRATED, KANJI };
enum { WOOD, WALNUT, SLATE, CONTRAST, BOARDS };
enum { SHOWN, HIDDEN };
enum { SETUP_MODE, SETUP_LEVEL, SETUP_SIDE, SETUP_PLAY, SETUP_BACK };
enum { MENU_RESUME, MENU_TAKE_BACK, MENU_AGAIN, MENU_NEW };

static lg_color top_pixels[LG_SCREEN_WIDTH * LG_SCREEN_HEIGHT];
static lg_color bottom_pixels[LG_SCREEN_WIDTH * LG_SCREEN_HEIGHT];
static const lg_canvas top = {top_pixels};
static const lg_canvas bottom = {bottom_pixels};
static const char *folder;
static unsigned long failures;
static unsigned long steps;

static void fail(const char *what) {
  failures++;
  if (failures <= 20) fprintf(stderr, "%s (step %lu)\n", what, steps);
}

static void frame(void) {
  steps++;
  if (lg_ui_frame()) lg_ui_draw(&top, &bottom);
}

static void touch(int16_t x, int16_t y) {
  lg_ui_touch(x, y);
  frame();
}

static void key(uint8_t pressed) {
  lg_ui_key(pressed);
  frame();
}

static void put_pixel(FILE *file, lg_color color) {
  fputc(((color >> 10) & 0x1F) * 255 / 31, file);
  fputc(((color >> 5) & 0x1F) * 255 / 31, file);
  fputc((color & 0x1F) * 255 / 31, file);
}

/* Both screens, the upper one above, as a picture. */
static void picture(const char *name) {
  static const unsigned char header[54] = {'B', 'M', 0x36, 0x80, 0x04, 0, 0, 0, 0, 0, 54, 0, 0, 0, 40, 0, 0, 0, 0, 1, 0, 0, 0x80, 1, 0, 0, 1, 0, 24, 0};
  char path[1024];
  FILE *file;
  int x;
  int y;
  lg_ui_draw(&top, &bottom);
  if (!folder) return;
  snprintf(path, sizeof path, "%s/%s.bmp", folder, name);
  file = fopen(path, "wb");
  if (!file) {
    fail("a picture cannot be written");
    return;
  }
  fwrite(header, 1, sizeof header, file);
  for (y = LG_SCREEN_HEIGHT - 1; y >= 0; y--) {
    for (x = 0; x < LG_SCREEN_WIDTH; x++) put_pixel(file, bottom_pixels[y * LG_SCREEN_WIDTH + x]);
  }
  for (y = LG_SCREEN_HEIGHT - 1; y >= 0; y--) {
    for (x = 0; x < LG_SCREEN_WIDTH; x++) put_pixel(file, top_pixels[y * LG_SCREEN_WIDTH + x]);
  }
  fclose(file);
}

static void home(uint8_t item) {
  int16_t x;
  int16_t y;
  lg_ui_where_home(item, &x, &y);
  touch(x, y);
}

static void choose(uint8_t group, uint8_t option) {
  int16_t x;
  int16_t y;
  lg_ui_where_option(group, option, &x, &y);
  touch(x, y);
}

static void back(void) {
  int16_t x;
  int16_t y;
  lg_ui_where_back(&x, &y);
  touch(x, y);
  if (lg_ui_screen() != LG_SCREEN_HOME) fail("the way back did not lead to the first screen");
}

/* One setting changed from the first screen, and back to it. With a name, a picture of the settings as they are left. */
static void set(uint8_t setting, uint8_t option, const char *name) {
  int16_t x;
  int16_t y;
  home(HOME_SETTINGS);
  if (lg_ui_screen() != LG_SCREEN_SETTINGS) fail("the first screen did not lead to the settings");
  lg_ui_where_setting(setting, option, &x, &y);
  touch(x, y);
  if (name) picture(name);
  back();
}

static void menu(uint8_t item) {
  int16_t x;
  int16_t y;
  lg_ui_where_menu(&x, &y);
  touch(x, y);
  lg_ui_where_item(item, &x, &y);
  touch(x, y);
}

static bool same_move(const lg_move *a, const lg_move *b) {
  return a->kind == b->kind && a->from == b->from && a->to == b->to && a->detail == b->detail;
}

static bool choice_of(const lg_move *move, uint8_t *index) {
  const lg_play *play = lg_ui_play();
  for (*index = 0; *index < play->choice_count; (*index)++) {
    if (same_move(&play->choices[*index], move)) return true;
  }
  return false;
}

static void touch_move(const lg_move *move) {
  const lg_play *play = lg_ui_play();
  uint8_t index;
  int16_t x;
  int16_t y;
  if (move->kind == LG_DONE) {
    lg_ui_where_done(&x, &y);
    touch(x, y);
    return;
  }
  if (move->kind == LG_DROP) lg_ui_where_hand(move->from, &x, &y);
  else lg_ui_where_square(move->from, &x, &y);
  touch(x, y);
  lg_ui_where_square(move->to, &x, &y);
  touch(x, y);
  if (play->target == LG_NO_SQUARE) return;
  if (!choice_of(move, &index)) {
    fail("a move is not among the choices offered");
    return;
  }
  lg_ui_where_item(index, &x, &y);
  touch(x, y);
}

/* The cursor goes to a corner first, since the test does not know where it is. */
static void cursor_to(uint8_t square) {
  int16_t corner_x = LG_SCREEN_WIDTH;
  int16_t corner_y = 0;
  int16_t x;
  int16_t y;
  int16_t cell;
  uint8_t i;
  lg_ui_where_square(0, &x, &y);
  lg_ui_where_square(1, &cell, &y);
  cell = (int16_t)(cell > x ? cell - x : x - cell);
  for (i = 0; i < LG_SQUARES; i++) {
    lg_ui_where_square(i, &x, &y);
    if (x < corner_x) corner_x = x;
    if (y > corner_y) corner_y = y;
  }
  for (i = 0; i < LG_BOARD_SIZE; i++) {
    key(LG_KEY_LEFT);
    key(LG_KEY_DOWN);
  }
  lg_ui_where_square(square, &x, &y);
  for (i = 0; i < (x - corner_x) / cell; i++) key(LG_KEY_RIGHT);
  for (i = 0; i < (corner_y - y) / cell; i++) key(LG_KEY_UP);
}

static void key_move(const lg_move *move) {
  const lg_play *play = lg_ui_play();
  uint8_t index;
  uint8_t tries;
  if (move->kind == LG_DONE) {
    key(LG_KEY_Y);
    return;
  }
  if (move->kind == LG_DROP) {
    for (tries = 0; tries < LG_ROLES && !(play->pick == LG_PICK_HAND && play->picked == move->from); tries++) key(LG_KEY_R);
  } else {
    key(LG_KEY_B);
    cursor_to(move->from);
    key(LG_KEY_A);
  }
  cursor_to(move->to);
  key(LG_KEY_A);
  if (play->target == LG_NO_SQUARE) return;
  if (!choice_of(move, &index)) {
    fail("a move is not among the choices offered");
    return;
  }
  for (; index; index--) key(LG_KEY_DOWN);
  key(LG_KEY_A);
}

/* One move of a person: the computer's own pick at level 1, played by touch or by buttons. */
static bool person_moves(bool by_touch) {
  const lg_play *play = lg_ui_play();
  lg_move move;
  uint16_t before = play->recorded;
  if (!lg_ai_choose(&play->game.position, 1, &move)) {
    fail("no move where the game is not over");
    return false;
  }
  if (by_touch) touch_move(&move);
  else key_move(&move);
  if (play->recorded != before + 1 || !same_move(&play->last, &move)) {
    fail(by_touch ? "a move by touch was not played" : "a move by buttons was not played");
    return false;
  }
  return true;
}

static void two_players(uint8_t mode, const char *name) {
  const lg_play *play = lg_ui_play();
  char label[64];
  int16_t x;
  int16_t y;
  unsigned plies = 0;
  uint16_t before;
  uint8_t square;
  bool shown = false;
  bool taken = false;

  home(HOME_TWO);
  if (lg_ui_screen() != LG_SCREEN_SETUP) fail("the first screen did not lead to the setup of a game");
  choose(SETUP_MODE, mode);
  snprintf(label, sizeof label, "%s-setup", name);
  picture(label);
  choose(SETUP_PLAY, 0);
  if (lg_ui_screen() != LG_SCREEN_GAME || play->recorded || play->computer[LG_WHITE] || play->computer[LG_BLACK]) fail("the game did not start");
  snprintf(label, sizeof label, "%s-start", name);
  picture(label);
  while (play->game.outcome == LG_ONGOING && plies < 500) {
    if (!person_moves(plies % 2 == 0)) return;
    plies++;
    if (plies == 9 && play->game.position.hands[play->game.position.turn][LG_SOLDIER]) {
      lg_ui_where_hand(LG_SOLDIER, &x, &y);
      touch(x, y);
      if (play->pick != LG_PICK_HAND || play->picked != LG_SOLDIER) fail("touching a piece of the hand did not pick it");
      snprintf(label, sizeof label, "%s-hand", name);
      picture(label);
      touch(x, y);
    }
    /* The first tower of two or three pieces is picked, to see how it shows. */
    for (square = 0; !shown && plies > 30 && square < LG_SQUARES; square++) {
      if (play->game.position.height[square] < 2 || play->pick != LG_PICK_NONE) continue;
      lg_ui_where_square(square, &x, &y);
      touch(x, y);
      snprintf(label, sizeof label, "%s-tower", name);
      picture(label);
      touch(x, y);
      if (play->pick != LG_PICK_NONE) fail("touching a picked tower again did not drop it");
      shown = true;
    }
    if (plies == 40 && !taken) {
      taken = true;
      before = play->recorded;
      lg_ui_where_menu(&x, &y);
      touch(x, y);
      snprintf(label, sizeof label, "%s-menu", name);
      picture(label);
      lg_ui_where_item(MENU_TAKE_BACK, &x, &y);
      touch(x, y);
      if (play->recorded != before - 1) fail("the menu did not take a move back");
      plies--;
    }
  }
  snprintf(label, sizeof label, "%s-end", name);
  picture(label);
  printf("%s, two players: %u moves by touch and by buttons, %s\n", name, plies, play->game.outcome == LG_ONGOING ? "unfinished" : "finished");
  menu(MENU_AGAIN);
  if (lg_ui_screen() != LG_SCREEN_GAME || play->recorded || play->game.outcome != LG_ONGOING) fail("playing again did not start a new game");
  menu(MENU_NEW);
  if (lg_ui_screen() != LG_SCREEN_HOME) fail("the menu did not go back to the first screen");
}

static void against_computer(uint8_t mode, uint8_t level, uint8_t side, const char *name) {
  const lg_play *play = lg_ui_play();
  char label[64];
  unsigned turns = 0;
  uint16_t before;

  home(HOME_COMPUTER);
  choose(SETUP_MODE, mode);
  choose(SETUP_LEVEL, (uint8_t)(level - 1));
  choose(SETUP_SIDE, side);
  snprintf(label, sizeof label, "%s-setup", name);
  picture(label);
  choose(SETUP_PLAY, 0);
  if (lg_ui_screen() != LG_SCREEN_GAME) fail("the game against the computer did not start");
  if (play->computer[side == LG_WHITE ? LG_BLACK : LG_WHITE] != level) fail("the computer plays at another level than the one chosen");
  if (!play->computer[side == LG_WHITE ? LG_BLACK : LG_WHITE] || play->computer[side]) fail("the computer plays the wrong side");
  while (play->game.outcome == LG_ONGOING && turns < 120) {
    before = play->recorded;
    if (lg_play_computer_to_move(play)) {
      /* One frame says it is thinking, so the player sees it, and the next has the move. */
      frame();
      if (play->recorded == before) frame();
      if (play->recorded != before + 1) fail("the computer did not move");
    } else if (!person_moves(true)) {
      return;
    }
    turns++;
    if (turns == 12) {
      snprintf(label, sizeof label, "%s-play", name);
      picture(label);
    }
  }
  snprintf(label, sizeof label, "%s-end", name);
  picture(label);
  printf("%s, against level %u as %s: %u turns, %s\n", name, level, side == LG_WHITE ? "White" : "Black", turns, play->game.outcome == LG_ONGOING ? "unfinished" : "finished");
  menu(MENU_NEW);
}

int main(int argc, char **argv) {
  static const char *const languages[LG_LANGUAGES] = {"en", "pt", "es"};
  char label[64];
  unsigned waited;
  uint8_t language;
  uint8_t board;
  folder = argc > 1 ? argv[1] : 0;
  lg_ai_seed(0x51A7);

  lg_ui_start(LG_ENGLISH, 1);
  frame();
  if (lg_ui_screen() != LG_SCREEN_OPENING || lg_ui_dark() != 15) fail("the game does not open on its opening, coming out of black");
  /* The opening stays for a while and goes by itself; the second start is sent on by a touch. */
  for (waited = 0; waited < 600 && lg_ui_screen() == LG_SCREEN_OPENING; waited++) {
    frame();
    if (waited == 30) {
      if (lg_ui_dark()) fail("the opening did not come out of black");
      picture("opening");
    }
  }
  if (lg_ui_screen() != LG_SCREEN_HOME || waited < 100) fail("the opening did not stay and then lead to the first screen");
  lg_ui_start(LG_ENGLISH, 1);
  for (waited = 0; waited < 40; waited++) frame();
  touch(128, 96);
  for (waited = 0; waited < 40 && (lg_ui_screen() == LG_SCREEN_OPENING || lg_ui_dark()); waited++) frame();
  if (lg_ui_screen() != LG_SCREEN_HOME || lg_ui_dark()) fail("a touch did not send the opening on to the first screen");
  if (!lg_ui_texts_fit()) fail("a label does not fit where it is drawn in some language");
  for (language = 0; language < LG_LANGUAGES; language++) {
    snprintf(label, sizeof label, "settings-%s", languages[language]);
    set(SET_LANGUAGE, language, label);
    snprintf(label, sizeof label, "home-%s", languages[language]);
    picture(label);
    home(HOME_ABOUT);
    if (lg_ui_screen() != LG_SCREEN_ABOUT) fail("the first screen did not lead to what the game is");
    snprintf(label, sizeof label, "about-%s", languages[language]);
    picture(label);
    back();
  }
  for (board = 0; board < BOARDS; board++) {
    snprintf(label, sizeof label, "board-%u", board);
    set(SET_BOARD, board, label);
  }
  set(SET_COORDINATES, HIDDEN, "settings-plain");
  set(SET_COORDINATES, SHOWN, 0);
  set(SET_BOARD, WOOD, 0);
  /* By the buttons, which are on the settings: into them, down to the pieces, to kanji and back, and out. */
  key(LG_KEY_A);
  if (lg_ui_screen() != LG_SCREEN_SETTINGS) fail("the buttons did not lead to the settings");
  key(LG_KEY_DOWN);
  key(LG_KEY_RIGHT);
  picture("settings-buttons");
  key(LG_KEY_LEFT);
  key(LG_KEY_B);
  if (lg_ui_screen() != LG_SCREEN_HOME) fail("the buttons did not leave the settings");
  key(LG_KEY_RIGHT);
  key(LG_KEY_A);
  if (lg_ui_screen() != LG_SCREEN_ABOUT) fail("the buttons did not lead to what the game is");
  key(LG_KEY_B);
  if (lg_ui_screen() != LG_SCREEN_HOME) fail("the buttons did not leave what the game is");
  key(LG_KEY_UP);
  key(LG_KEY_UP);
  /* By the buttons: down to the second way to play, into its setup, and back. */
  key(LG_KEY_DOWN);
  picture("home-buttons");
  key(LG_KEY_A);
  if (lg_ui_screen() != LG_SCREEN_SETUP) fail("the buttons did not lead to the setup of a game");
  key(LG_KEY_UP);
  key(LG_KEY_UP);
  key(LG_KEY_RIGHT);
  picture("setup-buttons");
  key(LG_KEY_B);
  if (lg_ui_screen() != LG_SCREEN_HOME) fail("the buttons did not go back to the first screen");

  set(SET_LANGUAGE, LG_ENGLISH, 0);
  two_players(LG_ADVANCED, "advanced");
  set(SET_LANGUAGE, LG_PORTUGUESE, 0);
  two_players(LG_INTRO, "intro");
  /* The pieces as kanji on the dark wood, with no numbers around the board, which makes its squares larger. */
  set(SET_PIECES, KANJI, 0);
  set(SET_BOARD, WALNUT, 0);
  set(SET_COORDINATES, HIDDEN, 0);
  two_players(LG_INTERMEDIATE, "kanji");
  set(SET_PIECES, ILLUSTRATED, 0);
  two_players(LG_ADVANCED, "plain");
  set(SET_COORDINATES, SHOWN, 0);
  set(SET_BOARD, CONTRAST, 0);
  against_computer(LG_BEGINNER, 2, LG_WHITE, "beginner");
  set(SET_BOARD, SLATE, 0);
  set(SET_LANGUAGE, LG_SPANISH, 0);
  against_computer(LG_ADVANCED, 3, LG_BLACK, "black");
  set(SET_BOARD, WOOD, 0);
  against_computer(LG_INTRO, 1, LG_BLACK, "easy");

  if (failures > 20) fprintf(stderr, "... and %lu more\n", failures - 20);
  printf("%lu steps, %lu wrong\n", steps, failures);
  return failures ? 1 : 0;
}
