/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * The pictures of the Nintendo DS game the site shows on its page of other platforms: a game between two people a
 * few moves in, in each language, its two screens one over the other.
 *
 *   site-shot <ports/content folder> <folder for the pictures>
 *
 * It is built like the test that plays the game on a computer (test/screens.c), with this file in its place, and writes
 * ds-en.bmp, ds-pt.bmp and ds-es.bmp, which the site keeps as PNG in apps/web/src/assets/ports. SEED picks another game.
 */
#include <stdio.h>
#include <stdlib.h>

#define MOVES 1024
#ifndef SEED
#define SEED 2
#endif

#include "../../core/ligungi_ai.h"
#include "../source/texts.h"
#include "../source/ui.h"

static lg_color top_pixels[LG_SCREEN_WIDTH * LG_SCREEN_HEIGHT];
static lg_color bottom_pixels[LG_SCREEN_WIDTH * LG_SCREEN_HEIGHT];
static const lg_canvas top = {top_pixels};
static const lg_canvas bottom = {bottom_pixels};

static char *content(const char *from, const char *name, const char **end) {
  char path[1024];
  FILE *file;
  char *text;
  long size;
  snprintf(path, sizeof path, "%s/%s", from, name);
  file = fopen(path, "rb");
  if (!file || fseek(file, 0, SEEK_END) != 0 || (size = ftell(file)) <= 0 || fseek(file, 0, SEEK_SET) != 0) exit(2);
  text = malloc((size_t)size);
  if (!text || fread(text, 1, (size_t)size, file) != (size_t)size) exit(2);
  fclose(file);
  *end = text + size;
  return text;
}

static void frame(void) {
  uint8_t set;
  lg_ui_frame();
  lg_ui_sound(&set);
}

static void touch(int16_t x, int16_t y) {
  lg_ui_touch(x, y);
  frame();
}

static void put_pixel(FILE *file, lg_color color) {
  fputc(((color >> 10) & 31) * 255 / 31, file);
  fputc(((color >> 5) & 31) * 255 / 31, file);
  fputc((color & 31) * 255 / 31, file);
}

int main(int argc, char **argv) {
  static const unsigned char header[54] = {'B', 'M', 0x36, 0x80, 0x04, 0, 0, 0, 0, 0, 54, 0, 0, 0, 40, 0, 0, 0, 0, 1, 0, 0, 0x80, 1, 0, 0, 1, 0, 24, 0};
  static const char *const languages[LG_LANGUAGES] = {"en", "pt", "es"};
  static lg_move all[MOVES];
  const char *end[4];
  const char *puzzles;
  const char *lessons;
  const char *practice;
  const char *texts;
  const lg_play *play;
  char path[1024];
  FILE *file;
  uint32_t chance;
  uint16_t count;
  uint16_t i;
  uint16_t pick;
  uint8_t language;
  int16_t x;
  int16_t y;
  int turn;
  int waited;
  if (argc != 3) return 2;
  puzzles = content(argv[1], "puzzles.tsv", &end[0]);
  lessons = content(argv[1], "lessons.tsv", &end[1]);
  practice = content(argv[1], "practice.tsv", &end[2]);
  texts = content(argv[1], "texts.tsv", &end[3]);
  lg_ui_puzzles(puzzles, end[0]);
  lg_ui_content(lessons, end[1], practice, end[2], texts, end[3]);
  for (language = 0; language < LG_LANGUAGES; language++) {
    lg_ai_seed(0x51A7);
    chance = SEED;
    lg_ui_start(language, 7, 0, 0, true);
    lg_ui_day(2027, 3, 1);
    frame();
    touch(128, 96);
    for (waited = 0; waited < 600 && (lg_ui_screen() == LG_SCREEN_OPENING || lg_ui_dark()); waited++) frame();
    /* Two people, in the Introductory mode. */
    lg_ui_where_home(2, &x, &y);
    touch(x, y);
    lg_ui_where_option(0, 0, &x, &y);
    touch(x, y);
    lg_ui_where_option(3, 0, &x, &y);
    touch(x, y);
    play = lg_ui_play();
    for (turn = 0; turn < 7 && lg_ui_screen() == LG_SCREEN_GAME; turn++) {
      /* A plain move of a piece to an empty square, which asks nothing more of the player. */
      count = lg_moves(&play->game.position, all, MOVES);
      if (count > MOVES) count = MOVES;
      if (!count || play->game.outcome != LG_ONGOING) break;
      /* The Marshal stays at home, so the picture is of a quiet game. */
      for (i = 0, pick = 0; i < count; i++) {
        if (all[i].kind != LG_MOVE || LG_ACTION_OF(&all[i]) != LG_ACT_MOVE || play->game.position.height[all[i].to]) continue;
        if (LG_ROLE_OF(play->game.position.board[all[i].from][play->game.position.height[all[i].from] - 1]) == LG_MARSHAL) continue;
        all[pick++] = all[i];
      }
      count = pick;
      if (!count) break;
      chance = chance * 1664525u + 1013904223u;
      pick = (uint16_t)((chance >> 8) % count);
      lg_ui_where_square(all[pick].from, &x, &y);
      touch(x, y);
      lg_ui_where_square(all[pick].to, &x, &y);
      touch(x, y);
    }
    lg_ui_draw(&top, &bottom);
    snprintf(path, sizeof path, "%s/ds-%s.bmp", argv[2], languages[language]);
    file = fopen(path, "wb");
    if (!file) return 2;
    fwrite(header, 1, sizeof header, file);
    for (y = LG_SCREEN_HEIGHT - 1; y >= 0; y--) {
      for (x = 0; x < LG_SCREEN_WIDTH; x++) put_pixel(file, bottom_pixels[y * LG_SCREEN_WIDTH + x]);
    }
    for (y = LG_SCREEN_HEIGHT - 1; y >= 0; y--) {
      for (x = 0; x < LG_SCREEN_WIDTH; x++) put_pixel(file, top_pixels[y * LG_SCREEN_WIDTH + x]);
    }
    fclose(file);
    printf("%s: %u moves, %s%s\n", languages[language], play->recorded, play->game.outcome == LG_ONGOING ? "going on" : "over", lg_marshal_attacked(&play->game.position, play->game.position.turn) ? ", check" : "");
  }
  return 0;
}
