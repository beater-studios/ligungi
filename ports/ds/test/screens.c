/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * Plays the game on a computer as a player would on the console, by touches and by buttons, with no console involved:
 *
 *   screens <ports/content folder> [folder for pictures]
 *
 * It goes through the opening, the settings and what the game says of itself, sets up games, plays them to the end one
 * move by touch and the next by buttons, opens the menu, takes moves back and plays against the computer from both
 * sides, checking after each step that the game is where it should be and that the right sound was asked for.
 * It solves the site's puzzles as a player would: the puzzle of the day, puzzles with a rating that moves, a wrong move
 * and a solution asked for, a Streak to its first mistake and a Storm to the end of its clock.
 * It also does what the console does with what the game wants kept: it writes it into the bytes of a file after every
 * step, and then turns the game off and on again, with the file whole, cut short, damaged and written by a later game.
 * Both screens are drawn after every step, which a build with the sanitizers checks for drawing outside them. With a
 * folder, it leaves pictures of the screens there (.bmp), to look at, and the file as it is in the middle of a game
 * (ligungi.dat), to put beside the ROM and see the console take the game up.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../../core/ligungi_ai.h"
#include "../source/learn.h"
#include "../source/texts.h"
#include "../source/training.h"
#include "../source/ui.h"

enum { HOME_CONTINUE, HOME_COMPUTER, HOME_TWO, HOME_PUZZLES, HOME_LEARN, HOME_SETTINGS, HOME_ABOUT };
enum { HUB_DAILY, HUB_TRAIN, HUB_STREAK, HUB_STORM };
enum { PUZZLE_BACK, PUZZLE_SECOND, PUZZLE_THIRD };
enum { SET_LANGUAGE, SET_PIECES, SET_BOARD, SET_COORDINATES, SET_SOUND, SET_SOUND_SET, SETTINGS };
enum { PAGE_GAME, PAGE_LOOK, PAGE_SOUND };
static const uint8_t PAGE_OF[SETTINGS] = {PAGE_GAME, PAGE_LOOK, PAGE_LOOK, PAGE_LOOK, PAGE_SOUND, PAGE_SOUND};
enum { SOUND_ON, SOUND_OFF };
enum { SFX, PIANO, FUTURISTIC, NES };
/* The file's bytes as the game writes them: the number of their form, then blocks, each with what it is and its size. */
enum { KEPT_SETTINGS = 1, KEPT_GAME, KEPT_TRAINING };
#define KEPT_SETTINGS_SIZE 9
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
/* The file, what goes into it next, how many times it was written, and the last sound asked for with its set. */
static uint8_t file_bytes[LG_STORE_SIZE];
static uint8_t kept_bytes[LG_STORE_ROOM];
static unsigned long writes;
static unsigned long sounds;
static uint8_t last_sound;
static uint8_t last_set;
static bool sound_on = true;

static void fail(const char *what) {
  failures++;
  if (failures <= 20) fprintf(stderr, "%s (step %lu)\n", what, steps);
}

/* The day the console's clock is on, which the test moves. */
static uint16_t year = 2027;
static uint8_t month = 1;
static uint8_t day = 1;

/* The game started as the console starts it: with what was kept, then told the day. */
static void start(const uint8_t *kept, uint16_t size, bool keeps) {
  lg_ui_start(LG_ENGLISH, 7, kept, size, keeps);
  lg_ui_day(year, month, day);
}

/* A frame as the console has it: the screens when they changed, then what is to be kept, then the sound. */
static void frame(void) {
  uint16_t size;
  uint16_t offset;
  uint16_t length;
  uint8_t sound;
  uint8_t set;
  steps++;
  if (lg_ui_frame()) {
    lg_ui_draw(&top, &bottom);
    size = lg_ui_keep(kept_bytes);
    if (size > LG_STORE_ROOM) fail("what is to be kept does not fit its file");
    if (size) {
      lg_store_write(file_bytes, kept_bytes, size, &offset, &length);
      if (offset + length > LG_STORE_SIZE || (offset != 0 && offset != LG_STORE_COPY)) fail("a writing goes outside a copy of the file");
      writes++;
    }
  }
  sound = lg_ui_sound(&set);
  if (sound) {
    if (sound >= LG_SOUNDS || set >= LG_SOUND_SETS) fail("a sound that does not exist was asked for");
    last_sound = sound;
    last_set = set;
    sounds++;
  }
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
  lg_ui_where_page(PAGE_OF[setting], &x, &y);
  touch(x, y);
  lg_ui_where_setting(setting, option, &x, &y);
  touch(x, y);
  if (setting == SET_SOUND) sound_on = option == SOUND_ON;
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
/* The sound of the move just played, as the site has it: the end of the game, else a check, else a capture or a move. */
static uint8_t sound_of(const lg_play *play, uint8_t person) {
  const lg_game *game = &play->game;
  bool two = !play->computer[LG_WHITE] && !play->computer[LG_BLACK];
  if (!sound_on) return LG_SOUND_NONE;
  if (game->outcome == LG_MATE || game->outcome == LG_CAPTURE) return two || game->winner == person ? LG_SOUND_VICTORY : LG_SOUND_DEFEAT;
  if (game->outcome != LG_ONGOING) return LG_SOUND_DRAW;
  if (game->position.phase == LG_PLAY && lg_marshal_attacked(&game->position, game->position.turn)) return LG_SOUND_CHECK;
  return play->last.kind == LG_MOVE && LG_ACTION_OF(&play->last) == LG_ACT_CAPTURE ? LG_SOUND_CAPTURE : LG_SOUND_MOVE;
}

/*
 * Whether a move was played since the count of moves was `before` and the position was `position`. A game that
 * outgrew its record stops counting, so there the position tells.
 */
static bool went_on(uint16_t before, const char *position) {
  const lg_play *play = lg_ui_play();
  char now[LG_FEN_MAX];
  if (play->recorded == before + 1) return true;
  lg_write_fen(&play->game.position, now);
  return play->record_lost && play->recorded == before && strcmp(now, position) != 0;
}

static bool person_moves(bool by_touch) {
  const lg_play *play = lg_ui_play();
  lg_move move;
  char position[LG_FEN_MAX];
  uint16_t before = play->recorded;
  uint8_t person = play->game.position.turn;
  lg_write_fen(&play->game.position, position);
  if (!lg_ai_choose(&play->game.position, 1, &move)) {
    fail("no move where the game is not over");
    return false;
  }
  last_sound = LG_SOUND_NONE;
  if (by_touch) touch_move(&move);
  else key_move(&move);
  if (!went_on(before, position) || !same_move(&play->last, &move)) {
    fail(by_touch ? "a move by touch was not played" : "a move by buttons was not played");
    return false;
  }
  if (last_sound != sound_of(play, person)) fail("a move was heard as another kind of move, or not as the setting has it");
  return true;
}

/* A block of what the file keeps now, or none. */
static const uint8_t *block_of(uint8_t what, uint16_t *length) {
  const uint8_t *kept = 0;
  uint16_t size = lg_store_read(file_bytes, &kept);
  uint16_t at = 1;
  while (size && at + 3 <= size) {
    *length = (uint16_t)(kept[at + 1] | (kept[at + 2] << 8));
    if (kept[at] == what) return kept + at + 3;
    at = (uint16_t)(at + 3 + *length);
  }
  return 0;
}

/* Whether the file keeps a game, which it does while one has moves and is not over. */
static void check_game_kept(void) {
  const lg_play *play = lg_ui_play();
  uint16_t length;
  bool kept = block_of(KEPT_GAME, &length) != 0;
  if (kept != (play->recorded && !play->record_lost && play->game.outcome == LG_ONGOING)) fail(kept ? "a game that is over or has no moves is kept" : "a game that is not over is not kept");
}

static void two_players(uint8_t mode, const char *name) {
  const lg_play *play = lg_ui_play();
  char label[LG_FEN_MAX];
  char position[LG_FEN_MAX];
  bool outgrown = false;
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
    if (plies % 16 == 0) check_game_kept();
    /* A game that outgrew its record says so, is no longer kept, and is not taken back. */
    if (play->record_lost && !outgrown) {
      outgrown = true;
      snprintf(label, sizeof label, "%s-long", name);
      picture(label);
      check_game_kept();
      lg_write_fen(&play->game.position, position);
      lg_ui_where_menu(&x, &y);
      touch(x, y);
      lg_ui_where_item(MENU_TAKE_BACK, &x, &y);
      touch(x, y);
      lg_ui_where_item(MENU_RESUME, &x, &y);
      touch(x, y);
      lg_write_fen(&play->game.position, label);
      if (strcmp(label, position) != 0) fail("a game that outgrew its record was taken back");
    }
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
  check_game_kept();
  printf("%s, two players: %u moves by touch and by buttons, %s\n", name, plies, play->game.outcome == LG_ONGOING ? "unfinished" : "finished");
  menu(MENU_AGAIN);
  if (lg_ui_screen() != LG_SCREEN_GAME || play->recorded || play->game.outcome != LG_ONGOING) fail("playing again did not start a new game");
  menu(MENU_NEW);
  if (lg_ui_screen() != LG_SCREEN_HOME) fail("the menu did not go back to the first screen");
}

/* One turn against the computer: its move, which takes two frames and is heard, or the person's. */
static bool one_turn(uint8_t person) {
  const lg_play *play = lg_ui_play();
  char position[LG_FEN_MAX];
  uint16_t before = play->recorded;
  if (!lg_play_computer_to_move(play)) return person_moves(true);
  lg_write_fen(&play->game.position, position);
  last_sound = LG_SOUND_NONE;
  /* One frame says it is thinking, so the player sees it, and the next has the move. */
  frame();
  if (!went_on(before, position)) frame();
  if (!went_on(before, position)) {
    fail("the computer did not move");
    return false;
  }
  if (last_sound != sound_of(play, person)) fail("the computer's move was heard as another kind of move, or not as the setting has it");
  return true;
}

static void against_computer(uint8_t mode, uint8_t level, uint8_t side, const char *name) {
  const lg_play *play = lg_ui_play();
  char label[64];
  unsigned turns = 0;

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
    if (!one_turn(side)) return;
    turns++;
    if (turns == 12) {
      snprintf(label, sizeof label, "%s-play", name);
      picture(label);
    }
  }
  snprintf(label, sizeof label, "%s-end", name);
  picture(label);
  check_game_kept();
  printf("%s, against level %u as %s: %u turns, %s\n", name, level, side == LG_WHITE ? "White" : "Black", turns, play->game.outcome == LG_ONGOING ? "unfinished" : "finished");
  menu(MENU_NEW);
}

/* The game turned off and on again with the file as it is, and its opening sent on. */
static void turn_off_and_on(bool keeps) {
  const uint8_t *found = 0;
  uint16_t size = lg_store_read(file_bytes, &found);
  unsigned waited;
  start(found, size, keeps);
  frame();
  touch(128, 96);
  for (waited = 0; waited < 60 && (lg_ui_screen() == LG_SCREEN_OPENING || lg_ui_dark()); waited++) frame();
  if (lg_ui_screen() != LG_SCREEN_HOME) fail("the game did not come back to its first screen");
}

/* The file by itself: two copies written in turn, the newer whole one read. */
static void the_file(void) {
  static uint8_t file[LG_STORE_SIZE];
  static const uint8_t first[] = {1, 2, 3};
  static const uint8_t second[] = {4, 5, 6, 7, 8};
  static const uint8_t third[] = {9};
  const uint8_t *found = 0;
  uint16_t offset;
  uint16_t other;
  uint16_t length;
  if (lg_store_read(file, &found)) fail("an empty file is read as if it kept something");
  lg_store_write(file, first, sizeof first, &offset, &length);
  if (length != LG_STORE_HEAD + sizeof first || lg_store_read(file, &found) != sizeof first || memcmp(found, first, sizeof first) != 0) fail("what was written to the file is not read back");
  lg_store_write(file, second, sizeof second, &other, &length);
  if (other == offset || lg_store_read(file, &found) != sizeof second || memcmp(found, second, sizeof second) != 0) fail("a second writing did not go to the other copy");
  lg_store_write(file, third, sizeof third, &offset, &length);
  if (offset == other || lg_store_read(file, &found) != sizeof third || found[0] != 9) fail("a third writing did not go back to the first copy");
  /* The newer copy damaged, in its body and then in its number: the older one is read. */
  file[offset + LG_STORE_HEAD] ^= 0x10;
  if (lg_store_read(file, &found) != sizeof second || memcmp(found, second, sizeof second) != 0) fail("a damaged copy was read, or the whole one was not");
  file[offset + LG_STORE_HEAD] ^= 0x10;
  file[offset + 5] ^= 0x01;
  if (lg_store_read(file, &found) != sizeof second) fail("a copy with a changed number was read");
  file[other + 9] ^= 0x40;
  if (lg_store_read(file, &found)) fail("a file with no whole copy is read as if it kept something");
  lg_store_write(file, first, sizeof first, &offset, &length);
  if (lg_store_read(file, &found) != sizeof first) fail("a file with no whole copy does not take a new one");
}

static uint32_t chance = 0x9E3779B9;

static uint32_t next_chance(void) {
  chance ^= chance << 13;
  chance ^= chance >> 17;
  chance ^= chance << 5;
  return chance;
}

/*
 * What the game keeps, through turning it off: the settings and a game in its middle come back, a writing cut short
 * costs one move, and a file that is damaged, cut, random or written by a later game never breaks anything.
 */
static void kept_for_another_day(void) {
  static const uint8_t wanted[KEPT_SETTINGS_SIZE] = {LG_PORTUGUESE, KANJI, WALNUT, HIDDEN, SOUND_ON, NES, LG_INTERMEDIATE, 1, LG_BLACK};
  static const uint8_t later[] = {1, KEPT_SETTINGS, 12, 0, LG_SPANISH, 7, SLATE, HIDDEN, SOUND_ON, 9, LG_ADVANCED, 2, LG_BLACK, 0xEE, 0xEE, 0xEE, 9, 2, 0, 0xAB, 0xCD};
  static uint8_t before_move[LG_STORE_SIZE];
  static uint8_t whole[LG_STORE_ROOM];
  static uint8_t odd[LG_STORE_ROOM];
  const lg_play *play = lg_ui_play();
  const uint8_t *block;
  const uint8_t *found = 0;
  FILE *kept_file;
  char fen[LG_FEN_MAX];
  char again[LG_FEN_MAX];
  unsigned long written;
  unsigned turn;
  uint16_t recorded;
  uint16_t length;
  uint16_t size;
  uint16_t offset;
  uint16_t at;
  int16_t x;
  int16_t y;

  set(SET_LANGUAGE, LG_PORTUGUESE, 0);
  set(SET_PIECES, KANJI, 0);
  set(SET_BOARD, WALNUT, 0);
  set(SET_COORDINATES, HIDDEN, 0);
  set(SET_SOUND, SOUND_ON, 0);
  last_sound = LG_SOUND_NONE;
  set(SET_SOUND_SET, NES, "settings-sound-set");
  if (last_sound != LG_SOUND_MOVE || last_set != NES) fail("choosing a sound set was not heard in that set");
  /* The set chosen again plays its next sound each time, all six of them and then the first again, by touch and by A. */
  home(HOME_SETTINGS);
  for (turn = 0; turn < 2 * (LG_SOUNDS - 1); turn++) {
    last_sound = LG_SOUND_NONE;
    if (turn % 2) {
      key(LG_KEY_A);
    } else {
      lg_ui_where_setting(SET_SOUND_SET, NES, &x, &y);
      touch(x, y);
    }
    if (last_sound != (turn + 1) % (LG_SOUNDS - 1) + 1 || last_set != NES) fail("choosing the same sound set again did not play its next sound");
  }
  lg_ui_where_setting(SET_SOUND_SET, PIANO, &x, &y);
  touch(x, y);
  if (last_sound != LG_SOUND_MOVE || last_set != PIANO) fail("another sound set did not start from its first sound");
  lg_ui_where_setting(SET_SOUND_SET, NES, &x, &y);
  touch(x, y);
  back();
  home(HOME_COMPUTER);
  choose(SETUP_MODE, LG_INTERMEDIATE);
  choose(SETUP_LEVEL, 1);
  choose(SETUP_SIDE, LG_BLACK);
  choose(SETUP_PLAY, 0);
  for (turn = 0; turn < 17; turn++) {
    if (!one_turn(LG_BLACK)) return;
  }
  if (lg_play_computer_to_move(play) && !one_turn(LG_BLACK)) return;
  block = block_of(KEPT_SETTINGS, &length);
  if (!block || length != KEPT_SETTINGS_SIZE || memcmp(block, wanted, sizeof wanted) != 0) fail("the settings are not in the file as they were chosen");
  lg_write_fen(&play->game.position, fen);
  recorded = play->recorded;
  written = writes;
  if (folder) {
    snprintf(again, sizeof again, "%s/ligungi.dat", folder);
    kept_file = fopen(again, "wb");
    if (!kept_file || fwrite(file_bytes, 1, sizeof file_bytes, kept_file) != sizeof file_bytes) fail("the file cannot be written");
    if (kept_file) fclose(kept_file);
    printf("ligungi.dat: a game against level 2 left after %u moves\n", recorded);
  }

  turn_off_and_on(true);
  if (writes != written) fail("turning the game on wrote to the file though nothing had changed");
  picture("home-unfinished");
  key(LG_KEY_A);
  lg_write_fen(&play->game.position, again);
  if (lg_ui_screen() != LG_SCREEN_GAME || strcmp(fen, again) != 0 || play->recorded != recorded || play->computer[LG_WHITE] != 2 || play->computer[LG_BLACK]) {
    fail("the game that was not over did not come back as it was");
    return;
  }
  picture("unfinished-back");
  /* The game goes on, is taken back, and a move after it the settings are still the ones chosen before. */
  if (!one_turn(LG_BLACK) || !one_turn(LG_BLACK)) return;
  menu(MENU_TAKE_BACK);
  if (play->recorded != recorded || !lg_play_person_to_move(play)) fail("a game that came back is not taken back to the person's turn");
  memcpy(before_move, file_bytes, sizeof before_move);
  if (!person_moves(false)) return;
  block = block_of(KEPT_SETTINGS, &length);
  if (!block || memcmp(block, wanted, sizeof wanted) != 0) fail("the settings did not come back as they were kept");
  size = lg_store_read(file_bytes, &found);
  memcpy(whole, found, size);

  /* The writing of that move, cut short: the file still has the game as it was before it. */
  for (offset = 0; offset < LG_STORE_SIZE && before_move[offset] == file_bytes[offset]; offset++) {}
  offset = (uint16_t)(offset / LG_STORE_COPY * LG_STORE_COPY);
  memset(file_bytes + offset + LG_STORE_HEAD + 40, 0, LG_STORE_COPY - LG_STORE_HEAD - 40);
  turn_off_and_on(true);
  home(HOME_CONTINUE);
  if (lg_ui_screen() != LG_SCREEN_GAME || play->recorded != recorded) fail("a writing cut short cost more than the move being written");
  menu(MENU_NEW);
  if (lg_ui_screen() != LG_SCREEN_HOME) fail("the menu did not leave the game that came back");
  picture("home-unfinished-left");
  /* Another game takes its place, and once that one is over none is kept. */
  two_players(LG_INTRO, "after");

  /* The bytes kept, cut at every length and with every bit of one byte in five changed: nothing breaks. */
  for (at = 0; at <= size; at++) {
    start(whole, at, true);
    frame();
  }
  for (at = 0; at < size; at += 5) {
    memcpy(odd, whole, size);
    odd[at] = (uint8_t)(odd[at] ^ (1 << (at % 8)));
    start(odd, size, true);
    frame();
    touch(128, 96);
    frame();
    frame();
    key(LG_KEY_A);
    if (lg_ui_screen() == LG_SCREEN_GAME && play->game.outcome != LG_ONGOING) fail("changed bytes brought back a game that is over");
    if (lg_ui_screen() == LG_SCREEN_GAME && !lg_play_computer_to_move(play)) person_moves(true);
  }
  /* Bytes of chance, half of them starting as what is kept starts. */
  for (turn = 0; turn < 3000; turn++) {
    length = (uint16_t)(next_chance() % 300);
    for (at = 0; at < length; at++) odd[at] = (uint8_t)next_chance();
    if (turn % 2 && length > 4) {
      odd[0] = 1;
      odd[1] = (uint8_t)(1 + next_chance() % 3);
      odd[2] = (uint8_t)(next_chance() % (length - 3));
      odd[3] = 0;
    }
    start(odd, length, true);
    frame();
  }

  /*
   * What a later game wrote: settings with values and with more of them than this game knows, and a block it does not
   * know at all. The values it knows are taken, the others leave the setting alone, and the block is written back.
   */
  start(later, sizeof later, true);
  frame();
  touch(128, 96);
  for (turn = 0; turn < 60 && (lg_ui_screen() == LG_SCREEN_OPENING || lg_ui_dark()); turn++) frame();
  set(SET_COORDINATES, SHOWN, 0);
  size = lg_store_read(file_bytes, &found);
  block = block_of(KEPT_SETTINGS, &length);
  if (!block || block[0] != LG_SPANISH || block[1] != ILLUSTRATED || block[2] != SLATE || block[3] != SHOWN || block[5] != SFX || block[6] != LG_ADVANCED || block[7] != 2 || block[8] != LG_BLACK) {
    fail("the settings a later game wrote were not taken as far as this one knows them");
  }
  if (size < 5 || memcmp(found + size - 5, later + sizeof later - 5, 5) != 0) fail("a block this game does not know was not written back");

  /* A file with nothing whole in it, and a console with no card: the game starts as new, and says it keeps nothing. */
  memset(file_bytes, 0xA5, sizeof file_bytes);
  turn_off_and_on(false);
  picture("home-no-card");
  set(SET_BOARD, SLATE, 0);
  block = block_of(KEPT_SETTINGS, &length);
  if (!block || block[0] != LG_ENGLISH || block[2] != SLATE || block[5] != SFX) fail("a file with nothing whole in it did not leave the game as new");
}

/* The button beside the board that acts on the puzzle: where a game has "done". */
static void act(void) {
  int16_t x;
  int16_t y;
  lg_ui_where_done(&x, &y);
  touch(x, y);
}

static void frames(unsigned count) {
  while (count--) frame();
}

/* The next move of the solution, played by touch or by buttons, and the opponent's answer waited for. */
static bool solve_move(bool by_touch) {
  lg_move move;
  if (!lg_puzzle_solution(lg_ui_puzzle(), &move)) return false;
  if (by_touch) touch_move(&move);
  else key_move(&move);
  frames(60);
  return true;
}

static void solve(void) {
  uint8_t moves = lg_ui_puzzle()->moves;
  uint8_t i;
  for (i = 0; i < moves; i++) solve_move(i % 2 == 0);
}

/* A legal move the puzzle does not take, played by touch. */
static bool miss(void) {
  static lg_move all[1024];
  const lg_play *play = lg_ui_play();
  lg_puzzle copy;
  lg_move reply;
  uint16_t count = lg_moves(&play->game.position, all, 1024);
  uint16_t i;
  for (i = 0; i < count && i < 1024; i++) {
    memcpy(&copy, lg_ui_puzzle(), sizeof copy);
    if (lg_puzzle_answer(&copy, &all[i], &reply) != LG_ANSWER_WRONG) continue;
    touch_move(&all[i]);
    return true;
  }
  fail("a puzzle has no wrong move");
  return false;
}

static uint16_t puzzle_on_screen(void) {
  lg_puzzle other;
  uint16_t i;
  for (i = 0; i < lg_training_count(); i++) {
    if (lg_training_open(i, &other) && memcmp(other.id, lg_ui_puzzle()->id, LG_PUZZLE_ID) == 0) return i;
  }
  fail("the puzzle on the screen is not one of the file");
  return 0;
}

static void hub(uint8_t item) {
  int16_t x;
  int16_t y;
  if (lg_ui_screen() != LG_SCREEN_PUZZLES) fail("the screen of the puzzles is not up");
  lg_ui_where_puzzles(item, &x, &y);
  touch(x, y);
}

/* The menu of a puzzle and one of its items, counted from the way back to the puzzle. */
static void puzzle_menu(uint8_t item) {
  int16_t x;
  int16_t y;
  lg_ui_where_menu(&x, &y);
  touch(x, y);
  lg_ui_where_item(item, &x, &y);
  touch(x, y);
}

/* The files of the site's content, each exactly its bytes, with nothing after them. */
static char *puzzles;
static char *lessons;
static char *practice;
static char *texts;
static const char *texts_end;
static char *plays;
static const char *plays_end;

static char *content(const char *from, const char *name, const char **end) {
  char path[1024];
  FILE *file;
  char *text;
  long size;
  snprintf(path, sizeof path, "%s/%s", from, name);
  file = fopen(path, "rb");
  if (!file || fseek(file, 0, SEEK_END) != 0 || (size = ftell(file)) <= 0 || fseek(file, 0, SEEK_SET) != 0) {
    fprintf(stderr, "cannot read %s\n", path);
    exit(2);
  }
  text = malloc((size_t)size);
  if (!text || fread(text, 1, (size_t)size, file) != (size_t)size) {
    fprintf(stderr, "cannot read %s\n", path);
    exit(2);
  }
  fclose(file);
  *end = text + size;
  return text;
}

static void the_puzzles(void) {
  const lg_play *play = lg_ui_play();
  lg_streak streak;
  uint32_t today = lg_day(year, month, day);
  uint32_t tries;
  uint32_t before;
  uint16_t daily = lg_training_daily(year, month, day);
  uint16_t index;
  uint16_t of_today;
  uint16_t of_week;
  uint16_t ever;
  uint16_t row;
  uint16_t best;
  uint16_t solved;
  int16_t rating;
  unsigned i;
  uint8_t week;
  bool provisional;

  memset(file_bytes, 0, sizeof file_bytes);
  turn_off_and_on(true);
  set(SET_SOUND, SOUND_ON, 0);
  home(HOME_PUZZLES);
  picture("puzzles");
  /* The puzzle of the day, solved at the first try: the day counts, the rating goes up, and it is heard. */
  hub(HUB_DAILY);
  if (lg_ui_screen() != LG_SCREEN_PUZZLE || puzzle_on_screen() != daily || play->recorded) fail("the puzzle of the day is not the one of the day");
  picture("puzzle-daily");
  last_sound = LG_SOUND_NONE;
  solve();
  play = lg_ui_play();
  if (!lg_training_is_solved(daily) || !lg_training_daily_is_solved(today)) fail("solving the puzzle of the day did not solve it, or did not count the day");
  if (last_sound != LG_SOUND_VICTORY) fail("a solved puzzle was not heard as one");
  rating = lg_training_rating(&provisional, &tries);
  if (rating <= 1500 || tries != 1) fail("the first try at a puzzle did not move the rating");
  picture("puzzle-solved");
  /* On to a puzzle of training. A wrong move is heard, stays a while and is taken back, and the rating pays for it. */
  act();
  index = puzzle_on_screen();
  if (lg_ui_screen() != LG_SCREEN_PUZZLE || index == daily || lg_ui_play()->recorded) fail("the next puzzle did not come");
  last_sound = LG_SOUND_NONE;
  if (!miss()) return;
  if (last_sound != LG_SOUND_NOTIFY || lg_ui_play()->recorded != 1) fail("a wrong move was not played and heard as wrong");
  picture("puzzle-wrong");
  frames(70);
  if (lg_ui_play()->recorded) fail("a wrong move was not taken back");
  if (lg_training_rating(&provisional, &tries) >= rating || tries != 2 || lg_training_is_solved(index)) fail("a wrong move did not count as a missed try");
  rating = lg_training_rating(&provisional, &tries);
  solve();
  if (!lg_training_is_solved(index) || lg_training_rating(&provisional, &tries) != rating || tries != 2) fail("a puzzle solved after a miss is not solved, or moved the rating again");
  picture("puzzle-solved-after");
  /* The next one has its solution asked for: it is played, it counts as a miss, and solving it then does not solve it. */
  act();
  index = puzzle_on_screen();
  act();
  frames(400);
  if (lg_ui_play()->recorded != (unsigned)lg_ui_puzzle()->moves * 2 - 1) fail("the solution was not played to its end");
  before = tries;
  lg_training_rating(&provisional, &tries);
  if (lg_training_is_solved(index) || tries != before + 1) fail("asking for the solution did not count as a miss");
  picture("puzzle-solution");
  puzzle_menu(PUZZLE_SECOND);
  if (lg_ui_play()->recorded || puzzle_on_screen() != index) fail("starting over did not start the same puzzle over");
  solve();
  if (lg_training_is_solved(index)) fail("a puzzle is told as solved after its solution was shown");
  puzzle_menu(PUZZLE_THIRD);
  if (lg_ui_screen() != LG_SCREEN_PUZZLES) fail("leaving a puzzle did not lead to the screen of the puzzles");
  picture("puzzles-after");

  /* A Streak: three solved, one skipped, one more solved, and a wrong move ends it. */
  hub(HUB_STREAK);
  picture("streak-start");
  for (i = 0; i < 3; i++) solve();
  act();
  solve();
  picture("streak");
  lg_training_streak_kept(&streak);
  if (!streak.on || streak.score != 4 || streak.at != 5 || !streak.skipped) fail("a Streak is not kept as far as it went");
  /* Left and taken up again, after turning the console off. */
  puzzle_menu(PUZZLE_SECOND);
  turn_off_and_on(true);
  home(HOME_PUZZLES);
  picture("puzzles-streak-kept");
  hub(HUB_STREAK);
  lg_training_streak_kept(&streak);
  if (lg_ui_screen() != LG_SCREEN_PUZZLE || !streak.on || streak.score != 4) fail("a Streak left in its middle was not taken up");
  last_sound = LG_SOUND_NONE;
  if (!miss()) return;
  lg_training_records(LG_RUN_STREAK, today, &of_today, &of_week, &ever);
  lg_training_streak_kept(&streak);
  if (of_today != 4 || ever != 4 || streak.on || last_sound != LG_SOUND_NOTIFY) fail("a wrong move did not end the Streak with its score as the record");
  picture("streak-over");
  puzzle_menu(PUZZLE_SECOND);
  frames(400);
  picture("streak-solution");
  act();
  lg_training_streak_kept(&streak);
  if (!streak.on || streak.score || lg_ui_play()->recorded) fail("playing again did not start a new Streak");
  puzzle_menu(PUZZLE_SECOND);

  /* A Storm: the clock starts with the first move, a wrong move costs time and goes on, and the clock ends it. */
  hub(HUB_STORM);
  picture("storm-start");
  frames(300);
  for (i = 0; i < 6; i++) solve();
  picture("storm");
  if (!miss()) return;
  frames(40);
  solve();
  for (i = 0; i < 12000 && (lg_training_records(LG_RUN_STORM, today, &of_today, &of_week, &ever), !ever); i++) frame();
  if (of_today != 7 || i < 8000 || i > 10500) fail("a Storm did not end by its clock, with its score and the time a wrong move costs");
  picture("storm-over");
  act();
  if (lg_ui_play()->recorded) fail("playing again did not start a new Storm");
  puzzle_menu(PUZZLE_SECOND);
  lg_training_streak_kept(&streak);
  if (!streak.on) fail("a Storm ended the Streak that was left in its middle");
  back();

  /* All of it is kept: the rating, what was solved, the day and the records. */
  solved = lg_training_solved();
  rating = lg_training_rating(&provisional, &tries);
  turn_off_and_on(true);
  lg_training_days(today, &row, &best, &week);
  lg_training_records(LG_RUN_STORM, today, &of_today, &of_week, &ever);
  if (lg_training_solved() != solved || lg_training_rating(&provisional, &tries) != rating || row != 1 || week != 1 || ever != 7) fail("what was done with the puzzles did not come back");
  /* The next day the row of days is still one, and the day after that it is none. */
  day = 2;
  lg_ui_day(year, month, day);
  lg_training_days(lg_day(year, month, day), &row, &best, &week);
  if (row != 1 || lg_training_daily_is_solved(lg_day(year, month, day))) fail("a new day did not keep the row of days");
  home(HOME_PUZZLES);
  picture("puzzles-next-day");
  hub(HUB_DAILY);
  if (puzzle_on_screen() == daily) fail("a new day has the puzzle of the day before");
  solve();
  lg_training_days(lg_day(year, month, day), &row, &best, &week);
  if (row != 2 || week != 3) fail("two days in a row are not two");
  puzzle_menu(PUZZLE_THIRD);
  back();
  printf("puzzles: %u of %u solved, rating %d, a Streak of 4 and a Storm of 7\n", (unsigned)lg_training_solved(), (unsigned)lg_training_count(), lg_training_rating(&provisional, &tries));
}


enum { LEARN_LESSONS, LEARN_PRACTICE, LEARN_RULES, LEARN_PIECES, LEARN_COORDS, LEARN_TOUR };

static void learn(uint8_t item) {
  int16_t x;
  int16_t y;
  if (lg_ui_screen() != LG_SCREEN_LEARN) fail("the screen of what is learned from is not up");
  lg_ui_where_learn(item, &x, &y);
  touch(x, y);
}

/* The way back of a screen that does not lead to the first one, and the two ends of the pages of a list. */
static void leave(void) {
  int16_t x;
  int16_t y;
  lg_ui_where_back(&x, &y);
  touch(x, y);
}

static void page(bool forwards) { touch(forwards ? 228 : 28, 182); }

static void row(uint8_t which) {
  int16_t x;
  int16_t y;
  if (lg_ui_screen() != LG_SCREEN_LIST) fail("a list is not up");
  lg_ui_where_row(which, &x, &y);
  touch(x, y);
}

/* The play of an exercise in the site's file that ends as asked: its moves, as the text between two places. */
static bool play_of(const lg_exercise *exercise, const char *ending, const char **from, const char **to) {
  const char *column[3];
  const char *stop[3];
  const char *at;
  const char *last;
  for (at = lg_rows_first(plays, plays_end); at; at = lg_rows_next(at, plays_end)) {
    if (lg_row_columns(at, plays_end, column, stop, 3) != 3 || (size_t)(stop[0] - column[0]) != exercise->id_length || memcmp(column[0], exercise->id, exercise->id_length) != 0) continue;
    for (last = stop[2]; last > column[2] && last[-1] != ' '; last--) {}
    if ((size_t)(stop[2] - last) < strlen(ending) || memcmp(last, ending, strlen(ending)) != 0) continue;
    *from = column[1];
    *to = stop[1];
    return true;
  }
  return false;
}

/* The moves of a play, by touch and by buttons in turn. */
static void play_moves(const char *from, const char *to) {
  lg_move move;
  char word[LG_MOVE_TEXT_MAX];
  const char *stop;
  unsigned played = 0;
  while (from < to) {
    for (stop = from; stop < to && *stop != ' '; stop++) {}
    if ((size_t)(stop - from) >= sizeof word) return;
    memcpy(word, from, (size_t)(stop - from));
    word[stop - from] = 0;
    if (!lg_parse_move(&move, word)) {
      fail("a move of the site's plays is not read");
      return;
    }
    if (played++ % 2) key_move(&move);
    else touch_move(&move);
    frame();
    from = stop < to ? stop + 1 : stop;
  }
}

/* The exercise on the screen done in its fewest moves: the site's own play of it, or the first right moves of a mate. */
static void do_exercise(void) {
  const lg_exercise *exercise = lg_ui_exercise();
  const char *from;
  const char *to;
  lg_move move;
  uint8_t i;
  if (exercise->goal != LG_GOAL_MATE) {
    if (!play_of(exercise, "done=3", &from, &to)) fail("the site's plays do not have an exercise done");
    else play_moves(from, to);
    return;
  }
  for (i = 0; i < exercise->moves; i++) {
    if (!lg_answers_first(&lg_ui_lesson()->answers, &move)) return;
    if (i % 2) key_move(&move);
    else touch_move(&move);
    frames(40);
  }
}

/* Every character of the site's texts has its picture in the font, so none is left out of a line. */
static void every_character_is_drawn(void) {
  const char *at = texts;
  char one[5];
  unsigned length;
  unsigned missing = 0;
  while (at < texts_end) {
    length = (unsigned char)*at < 0x80 ? 1 : (unsigned char)*at < 0xE0 ? 2 : (unsigned char)*at < 0xF0 ? 3 : 4;
    if ((unsigned char)*at >= 0x20 && at + length <= texts_end) {
      memcpy(one, at, length);
      one[length] = 0;
      if (!lg_text_width(&LG_FONT_TEXT, one) || !lg_text_width(&LG_FONT_BOLD, one) || !lg_text_width(&LG_FONT_HEAD, one)) missing++;
    }
    at += length;
  }
  if (missing) fail("a character of the site's texts has no picture in the font");
}

static void the_learning(void) {
  const lg_exercise *exercise = lg_ui_exercise();
  const lg_lesson *lesson = lg_ui_lesson();
  const char *from;
  const char *to;
  lg_move all[64];
  lg_move move;
  char name[48];
  uint16_t score;
  uint16_t count;
  uint16_t stars = 0;
  unsigned i;
  unsigned turn;
  int16_t x;
  int16_t y;
  uint8_t target;
  uint8_t square;

  every_character_is_drawn();
  memset(file_bytes, 0, sizeof file_bytes);
  turn_off_and_on(true);
  set(SET_SOUND, SOUND_ON, 0);
  home(HOME_LEARN);
  if (lg_ui_screen() != LG_SCREEN_LEARN) fail("the first screen did not lead to what is learned from");
  picture("learn");

  /* The lessons: every exercise of every stage done in its fewest moves, which earns every star. */
  learn(LEARN_LESSONS);
  picture("lessons");
  row(0);
  if (lg_ui_screen() != LG_SCREEN_LESSON || exercise->id_length != 14 || memcmp(exercise->id, "pieces-marshal", 14) != 0) fail("the first stage did not open on its first exercise");
  picture("lesson");
  act();
  picture("lesson-hint");
  for (i = 0; i < lg_learn_exercises(); i++) {
    if (lg_ui_screen() != LG_SCREEN_LESSON) {
      fail("an exercise did not lead to the next one");
      break;
    }
    last_sound = LG_SOUND_NONE;
    do_exercise();
    if (lg_learn_stars((uint8_t)i) != LG_STARS_MAX || last_sound != LG_SOUND_VICTORY) {
      fprintf(stderr, "  %.*s\n", exercise->id_length, exercise->id);
      fail("an exercise done in its fewest moves did not earn three stars, or was not heard");
    }
    if (i == 0 || exercise->goal == LG_GOAL_TRAP || (exercise->goal == LG_GOAL_MATE && exercise->moves == 3) || exercise->goal == LG_GOAL_BUILD) {
      snprintf(name, sizeof name, "lesson-%.*s", exercise->id_length, exercise->id);
      picture(name);
    }
    act();
  }
  if (lg_ui_screen() != LG_SCREEN_LIST) fail("the last exercise did not lead back to the stages");
  for (i = 0; i < lg_learn_stages(); i++) stars = (uint16_t)(stars + lg_learn_stage_stars((uint8_t)i));
  if (stars != lg_learn_exercises() * LG_STARS_MAX) fail("every exercise done does not add up to every star");
  picture("lessons-done");

  /* A piece placed where the goal cannot be reached from: the exercise says so and starts over at the button. */
  page(false);
  row(2);
  if (!play_of(exercise, "stuck", &from, &to)) {
    fail("the site's plays have no play of this exercise that gets stuck");
  } else {
    last_sound = LG_SOUND_NONE;
    play_moves(from, to);
    if (last_sound != LG_SOUND_NOTIFY || !lesson->moves) fail("a move that leaves the goal out of reach was not heard as one");
    picture("lesson-stuck");
    lg_ui_where_square(LG_SQUARE(4, 4), &x, &y);
    touch(x, y);
    if (lg_ui_play()->pick != LG_PICK_NONE) fail("a piece was picked in an exercise that has to start over");
    act();
    if (lesson->moves || lg_ui_play()->moved) fail("the button did not start the exercise over");
  }
  /* From its menu: the next exercise, the one before, and the stages. */
  puzzle_menu(2);
  i = exercise->id_length == 9 && memcmp(exercise->id, "hand-zone", 9) == 0;
  puzzle_menu(2);
  puzzle_menu(1);
  if (lg_ui_screen() != LG_SCREEN_LESSON || !i || exercise->id_length != 9 || memcmp(exercise->id, "hand-drop", 9) != 0) fail("the menu of an exercise did not go through the exercises");
  puzzle_menu(3);
  if (lg_ui_screen() != LG_SCREEN_LIST) fail("the menu of an exercise did not lead to the stages");

  /* A mate: a move that does not force it stays a while, is taken back and costs a star. */
  page(true);
  row(6);
  if (exercise->goal != LG_GOAL_MATE) {
    fail("the seventh stage is not the one of the mates");
  } else {
    count = lg_moves(&lesson->position, all, 64);
    for (i = 0; i < count && i < 64; i++) {
      lg_answers answers = lesson->answers;
      if (all[i].kind == LG_MOVE && lg_answers_judge(&answers, &all[i], &move) == LG_ANSWER_WRONG) break;
    }
    last_sound = LG_SOUND_NONE;
    touch_move(&all[i < 64 ? i : 0]);
    if (lesson->mistakes != 1 || last_sound != LG_SOUND_NOTIFY || !lg_ui_play()->moved) fail("a move that does not mate was not shown and heard as wrong");
    picture("lesson-mate-wrong");
    frames(70);
    if (lg_ui_play()->moved || memcmp(&lg_ui_play()->game.position, &exercise->start, sizeof exercise->start) != 0) fail("a move that does not mate was not taken back");
    do_exercise();
    picture("lesson-mate-two-stars");
    if (lg_learn_stars(lg_learn_stage_first(6)) != LG_STARS_MAX) fail("a worse result took the place of a better one");
  }
  puzzle_menu(3);
  leave();

  /* The practice positions: one failed by moving at random, started over, and the list of them. */
  learn(LEARN_PRACTICE);
  picture("practice");
  row(0);
  if (lg_ui_screen() != LG_SCREEN_GAME || lg_ui_practice() != LG_PRACTICE_PLAYING) fail("a practice position did not open as a game");
  picture("practice-game");
  for (turn = 0; turn < 40 && lg_ui_practice() == LG_PRACTICE_PLAYING; turn++) {
    if (!lg_play_person_to_move(lg_ui_play())) {
      frames(4);
      continue;
    }
    count = lg_moves(&lg_ui_play()->game.position, all, 64);
    if (!count) break;
    touch_move(&all[next_chance() % (count < 64 ? count : 64)]);
    frames(4);
  }
  if (lg_ui_practice() != LG_PRACTICE_FAILED || lg_learn_practice_done(0)) fail("a practice position played at random was not failed");
  picture("practice-failed");
  lg_ui_where_square(LG_SQUARE(4, 2), &x, &y);
  touch(x, y);
  if (lg_ui_play()->pick != LG_PICK_NONE) fail("a piece was picked in a practice position that is over");
  act();
  if (lg_ui_practice() != LG_PRACTICE_PLAYING || lg_ui_play()->recorded) fail("the button did not start the practice position over");
  puzzle_menu(2);
  if (lg_ui_screen() != LG_SCREEN_LIST) fail("the menu of a practice position did not lead to the positions");
  /* One that asks to hold on, played by the computer's own choice of move, which holds on. */
  page(true);
  row(6);
  for (turn = 0; turn < 200 && lg_ui_practice() == LG_PRACTICE_PLAYING; turn++) {
    if (lg_play_person_to_move(lg_ui_play()) && lg_ai_choose(&lg_ui_play()->game.position, 3, &move)) {
      if (turn % 2) key_move(&move);
      else touch_move(&move);
    }
    frames(4);
  }
  if (lg_ui_practice() != LG_PRACTICE_WON || lg_learn_practice_done(6) != 20) fail("a practice position held on to the end was not done");
  picture("practice-won");
  puzzle_menu(2);
  picture("practice-done");
  leave();

  /* The rules: each part read, the long ones page by page. */
  learn(LEARN_RULES);
  picture("rules");
  row(3);
  picture("rules-towers");
  row(3);
  picture("rules-towers-2");
  page(true);
  picture("rules-glossary");
  row(1);
  picture("rules-sheet");
  leave();

  /* A piece on its own: moved about with the turn always its own, at each level, with other pieces, and the next piece. */
  learn(LEARN_PIECES);
  if (lg_ui_screen() != LG_SCREEN_PIECE || lg_ui_play()->game.position.height[LG_SQUARE(4, 4)] != 1) fail("a piece on its own is not on the middle of the board");
  picture("piece");
  for (turn = 0; turn < 3; turn++) {
    for (square = 0; square < LG_SQUARES && !lg_ui_play()->game.position.height[square]; square++) {}
    lg_ui_where_square(square, &x, &y);
    touch(x, y);
    for (target = 0; target < LG_SQUARES && !lg_ui_play()->marks[target]; target++) {}
    if (target == LG_SQUARES) break;
    lg_ui_where_square(target, &x, &y);
    touch(x, y);
    if (lg_ui_play()->game.position.turn != LG_WHITE || !lg_ui_play()->game.position.height[target]) fail("a piece on its own did not move and keep the turn");
  }
  touch(245, 27);
  if (lg_ui_play()->game.position.height[LG_SQUARE(4, 4)] != 3) fail("the third level did not put the piece on a tower of three");
  touch(224, 80);
  if (!lg_ui_play()->game.position.height[LG_SQUARE(6, 4)]) fail("the other pieces did not come");
  picture("piece-others");
  touch(240, 121);
  key(LG_KEY_R);
  key(LG_KEY_SELECT);
  key(LG_KEY_X);
  if (LG_ROLE_OF(lg_ui_play()->game.position.board[LG_SQUARE(4, 4)][0]) != LG_LIEUTENANT || lg_ui_play()->game.position.height[LG_SQUARE(6, 4)]) fail("the buttons did not go on to another piece, level and board");
  picture("piece-next");
  puzzle_menu(1);

  /* The coordinates: a round of finding, with a wrong square in it, to the end of its clock, and one of naming. */
  learn(LEARN_COORDS);
  picture("coordinates");
  touch(96, 148);
  if (lg_ui_coords(&score) == LG_NO_SQUARE) fail("a round of the coordinates did not start");
  for (i = 0; i < 6; i++) {
    target = lg_ui_coords(&score);
    if (i == 3) target = (uint8_t)((target + 1) % LG_SQUARES);
    lg_ui_where_square(target, &x, &y);
    touch(x, y);
    if (i == 1) picture("coordinates-find");
  }
  lg_ui_coords(&score);
  if (score != 5) fail("the squares found were not counted, or a wrong one was");
  for (i = 0; i < 2000 && lg_ui_coords(&score) != LG_NO_SQUARE; i++) frame();
  if (i < 1600 || i > 1800 || lg_learn_coords_best(LG_COORDS_FIND) != 5) fail("a round of the coordinates did not end by its clock and keep its score");
  picture("coordinates-over");
  touch(96, 71);
  touch(96, 148);
  for (i = 0; i < 4; i++) {
    target = lg_ui_coords(&score);
    touch(209, (int16_t)(16 + (LG_BOARD_SIZE - lg_file_of[target] - 1) * 17 + 7));
    if (i == 1) picture("coordinates-name");
    touch(239, (int16_t)(16 + (LG_BOARD_SIZE - lg_rank_of[target] - 1) * 17 + 7));
  }
  lg_ui_coords(&score);
  if (score != 4) fail("the squares named were not counted");
  puzzle_menu(1);
  if (lg_ui_screen() != LG_SCREEN_LEARN) fail("the menu of the coordinates did not leave them");

  /* The tour: each step at a touch, and then it is told as gone through. */
  learn(LEARN_TOUR);
  for (i = 0; i < 7; i++) {
    if (lg_ui_screen() != LG_SCREEN_GAME || lg_learn_toured()) fail("the tour ended before its last step");
    snprintf(name, sizeof name, "tour-%u", i + 1);
    picture(name);
    if (i == 2) {
      key(LG_KEY_B);
      key(LG_KEY_A);
    }
    touch(128, 96);
  }
  if (lg_ui_screen() != LG_SCREEN_LEARN || !lg_learn_toured()) fail("the tour did not end where it started");
  picture("learn-done");
  back();

  /* All of it is kept. */
  turn_off_and_on(true);
  if (lg_learn_stage_stars(0) != lg_learn_stage_size(0) * LG_STARS_MAX || lg_learn_practice_done(6) != 20 || lg_learn_coords_best(LG_COORDS_FIND) != 5 || !lg_learn_toured()) fail("what was learned did not come back");
  set(SET_LANGUAGE, LG_PORTUGUESE, 0);
  home(HOME_LEARN);
  picture("learn-pt");
  learn(LEARN_LESSONS);
  row(10);
  picture("lesson-pt");
  act();
  picture("lesson-hint-pt");
  puzzle_menu(3);
  leave();
  back();
  set(SET_LANGUAGE, LG_ENGLISH, 0);
  printf("learning: %u exercises with %u stars, the practice positions, the rules, the pieces, the coordinates and the tour\n", (unsigned)lg_learn_exercises(), (unsigned)stars);
}

int main(int argc, char **argv) {
  static const char *const languages[LG_LANGUAGES] = {"en", "pt", "es"};
  char label[64];
  unsigned long heard;
  unsigned waited;
  uint8_t language;
  uint8_t board;
  const char *end[4];
  if (argc < 2) {
    fprintf(stderr, "usage: %s <ports/content folder> [folder for pictures]\n", argv[0]);
    return 2;
  }
  puzzles = content(argv[1], "puzzles.tsv", &end[0]);
  lessons = content(argv[1], "lessons.tsv", &end[1]);
  practice = content(argv[1], "practice.tsv", &end[2]);
  texts = content(argv[1], "texts.tsv", &end[3]);
  texts_end = end[3];
  plays = content(argv[1], "lesson-plays.tsv", &plays_end);
  lg_ui_puzzles(puzzles, end[0]);
  lg_ui_content(lessons, end[1], practice, end[2], texts, end[3]);
  folder = argc > 2 ? argv[2] : 0;
  lg_ai_seed(0x51A7);

  start(0, 0, true);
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
  start(0, 0, true);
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
  /*
   * By the buttons, which are on the settings: into them, where the page of the appearance is open on the pieces, to
   * kanji and back, on to the page of the sound with R, where another set is chosen and heard, back with L, and out.
   */
  key(LG_KEY_A);
  if (lg_ui_screen() != LG_SCREEN_SETTINGS) fail("the buttons did not lead to the settings");
  key(LG_KEY_RIGHT);
  picture("settings-buttons");
  key(LG_KEY_LEFT);
  key(LG_KEY_R);
  key(LG_KEY_DOWN);
  last_sound = LG_SOUND_NONE;
  key(LG_KEY_RIGHT);
  if (last_sound != LG_SOUND_MOVE || last_set != PIANO) fail("choosing a sound set by the buttons was not heard in that set");
  picture("settings-sound");
  key(LG_KEY_LEFT);
  key(LG_KEY_UP);
  key(LG_KEY_UP);
  key(LG_KEY_LEFT);
  picture("settings-pages");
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
  /* With the sound off nothing is heard. */
  set(SET_SOUND, SOUND_OFF, "settings-sound-off");
  heard = sounds;
  against_computer(LG_INTRO, 1, LG_BLACK, "easy");
  if (sounds != heard) fail("a sound was asked for with the sound off");
  the_file();
  kept_for_another_day();
  the_puzzles();
  the_learning();

  if (failures > 20) fprintf(stderr, "... and %lu more\n", failures - 20);
  printf("%lu steps, %lu writings to the file, %lu sounds, %lu wrong, with room for %u moves a game\n", steps, writes, sounds, failures, (unsigned)LG_PLAY_RECORD);
  free(puzzles);
  free(lessons);
  free(practice);
  free(texts);
  free(plays);
  return failures ? 1 : 0;
}
