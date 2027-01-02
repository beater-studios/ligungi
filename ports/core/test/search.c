/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * Checks the stronger computer against what the site's own answers:
 *
 *   search <ports/conformance folder>
 *
 * Every position of computer/weighed.tsv is weighed to the site's score. Every row of computer/searched.tsv is
 * searched to its depth and gives the site's move and its score, and its count of positions looked at, which only the
 * same moves looked at in the same order can give. That count may be a hair off in a few rows: the site adds its
 * weights up in floating point, so two positions worth exactly the same here can be a rounding apart there, and one
 * more or one less line is cut short. Thinking a few positions at a time comes to the same as thinking at once, and a
 * search cut short by its count of positions still has a legal move. Then the fourth level plays the third through
 * the layer a port plays through, thinking in steps, and has to win more games than it loses. And two games that think
 * in turns, as a port has when one is left in the middle of the computer's move for another, each get a move of their own.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../ligungi_content.h"
#include "../ligungi_play.h"
#include "../ligungi_search.h"

static unsigned long failures;

static void fail(const char *what, const char *row) {
  failures++;
  if (failures <= 20) fprintf(stderr, "%s: %.70s\n", what, row);
}

static char *read_file(const char *folder, const char *name, const char **end) {
  char path[1024];
  FILE *file;
  char *text;
  long size;
  snprintf(path, sizeof path, "%s/%s", folder, name);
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

static bool read_position(lg_position *position, const char *at, const char *stop) {
  char fen[LG_FEN_MAX];
  if ((size_t)(stop - at) >= sizeof fen) return false;
  memcpy(fen, at, (size_t)(stop - at));
  fen[stop - at] = 0;
  return lg_parse_fen(position, fen);
}

/* A whole number that may be below none, as a score is. */
static long read_number(const char *at, const char *stop) {
  char digits[16];
  if ((size_t)(stop - at) >= sizeof digits) return 0;
  memcpy(digits, at, (size_t)(stop - at));
  digits[stop - at] = 0;
  return strtol(digits, 0, 10);
}

static lg_game game;
static lg_play play;

/* Games between two levels of the computer, each side in turn, as a port plays them. Returns wins less losses of `level`. */
static int match(uint8_t level, uint8_t other, unsigned games) {
  lg_position start;
  unsigned i;
  unsigned plies;
  unsigned steps = 0;
  int won = 0;
  uint8_t side;
  for (i = 0; i < games; i++) {
    side = (uint8_t)(i % 2);
    lg_setup(&start, LG_INTRO, LG_WHITE, 0, LG_AFTER_FIRST);
    lg_play_start(&play, &start, side == LG_WHITE ? level : other, side == LG_WHITE ? other : level);
    for (plies = 0; plies < 300 && play.game.outcome == LG_ONGOING; plies++) {
      /* A few positions at a time, as between two drawings of a screen. */
      while (!lg_play_computer_think(&play, 50)) {
        steps++;
        if (!play.thinking) {
          failures++;
          fprintf(stderr, "a level of the computer has no move in a game that goes on\n");
          return 0;
        }
      }
    }
    if (play.game.outcome == LG_MATE || play.game.outcome == LG_CAPTURE) won += play.game.winner == side ? 1 : -1;
  }
  if (!steps) {
    failures++;
    fprintf(stderr, "the stronger level never thought in steps\n");
  }
  return won;
}

static lg_play other;

/*
 * Two games with the computer to move in both. The search is one for all of them, so a game that comes back to its move
 * after another thought of its own starts thinking again: it does not take what the search was left with.
 */
static void two_games(void) {
  lg_position start;
  unsigned steps;
  lg_setup(&start, LG_INTRO, LG_WHITE, 0, LG_AFTER_FIRST);
  lg_play_start(&play, &start, 4, 0);
  lg_play_start(&other, &start, 4, 0);
  if (lg_play_computer_think(&play, 50) || !play.thinking) fail("a game did not start thinking in steps", "");
  for (steps = 0; steps < 100000 && !lg_play_computer_think(&other, 50); steps++) {}
  if (other.recorded != 1) fail("a second game did not think its move through", "");
  if (lg_play_computer_think(&play, 50) || !play.thinking || play.recorded) fail("a game took up the search another game had thought with", "");
  for (steps = 0; steps < 100000 && !lg_play_computer_think(&play, 50); steps++) {}
  if (play.recorded != 1) fail("the first game did not think its own move through", "");
}

int main(int argc, char **argv) {
  const char *column[5];
  const char *stop[5];
  const char *end;
  const char *row;
  char *text;
  char written[LG_MOVE_TEXT_MAX];
  lg_position position;
  lg_move move;
  lg_move again;
  int32_t score;
  int32_t score_again;
  uint32_t nodes;
  uint32_t nodes_again;
  uint8_t depth;
  unsigned long weighed = 0;
  unsigned long searched = 0;
  unsigned long looked = 0;
  unsigned long same = 0;
  long wanted;
  long apart;
  int won;
  if (argc != 2) {
    fprintf(stderr, "usage: %s <ports/conformance folder>\n", argv[0]);
    return 2;
  }
  text = read_file(argv[1], "computer/weighed.tsv", &end);
  for (row = lg_rows_first(text, end); row; row = lg_rows_next(row, end)) {
    if (lg_row_columns(row, end, column, stop, 5) != 2 || !read_position(&position, column[0], stop[0])) {
      fail("a weighed position is not read", row);
      continue;
    }
    weighed++;
    if (lg_search_evaluate(&position) != read_number(column[1], stop[1])) {
      if (failures < 20) fprintf(stderr, "  the site says %ld and this says %ld\n", read_number(column[1], stop[1]), (long)lg_search_evaluate(&position));
      fail("a position is not weighed as the site weighs it", row);
    }
  }
  free(text);

  text = read_file(argv[1], "computer/searched.tsv", &end);
  for (row = lg_rows_first(text, end); row; row = lg_rows_next(row, end)) {
    if (lg_row_columns(row, end, column, stop, 5) != 5 || !read_position(&position, column[0], stop[0])) {
      fail("a searched position is not read", row);
      continue;
    }
    searched++;
    lg_game_start(&game, &position);
    lg_search_start(&game, (uint8_t)read_number(column[1], stop[1]), 0, 0);
    while (!lg_search_step(100000)) {}
    if (!lg_search_best(&move, &score, &depth, &nodes)) {
      fail("a search found no move", row);
      continue;
    }
    looked += nodes;
    lg_write_move(&move, written);
    wanted = read_number(column[4], stop[4]);
    apart = (long)nodes > wanted ? (long)nodes - wanted : wanted - (long)nodes;
    if (!apart) same++;
    if ((size_t)(stop[2] - column[2]) != strlen(written) || memcmp(column[2], written, strlen(written)) != 0 || score != read_number(column[3], stop[3]) || apart > (wanted / 200 > 4 ? wanted / 200 : 4)) {
      if (failures < 20) fprintf(stderr, "  the site: %.*s, and this: %s %ld %lu\n", (int)(stop[4] - column[2]), column[2], written, (long)score, (unsigned long)nodes);
      fail("a search does not find what the site's finds", row);
      continue;
    }
    if (!lg_is_legal(&position, &move)) fail("a search gives a move that is not legal", row);
    /* A few positions at a time, as a port thinks between two drawings of its screen: the same answer. */
    if (nodes < 20000) {
      lg_search_start(&game, (uint8_t)read_number(column[1], stop[1]), 0, 0);
      while (!lg_search_step(7)) {}
      lg_search_best(&again, &score_again, &depth, &nodes_again);
      if (memcmp(&again, &move, sizeof move) != 0 || score_again != score || nodes_again != nodes) fail("thinking in steps does not come to the same", row);
    }
    /* Cut short by its count of positions, and with its moves shuffled: still a legal move. */
    lg_search_start(&game, LG_SEARCH_DEPTH, 150, (uint16_t)(searched * 7919 + 1));
    while (!lg_search_step(64)) {}
    if (!lg_search_best(&again, &score_again, &depth, &nodes_again) || !lg_is_legal(&position, &again) || nodes_again > 150) fail("a search cut short has no legal move, or went on", row);
  }
  free(text);
  lg_ai_seed(0x51A7);
  lg_play_thinking(4, 1500);
  two_games();
  won = match(4, 3, 8);
  if (won <= 0) {
    fprintf(stderr, "the fourth level does not beat the third: %d games ahead in 8\n", won);
    failures++;
  }
  if (!weighed || !searched) {
    fprintf(stderr, "the vectors of the computer are missing\n");
    failures++;
  }
  if (failures > 20) fprintf(stderr, "... and %lu more\n", failures - 20);
  /* Most rows have the very count of the site, or something other than rounding is apart. */
  if (same * 10 < searched * 9) {
    fprintf(stderr, "only %lu of %lu searches look at as many positions as the site's\n", same, searched);
    failures++;
  }
  printf("%lu positions weighed and %lu searched as the site does, %lu of them through the very same count of positions, %lu in all\n", weighed, searched, same, looked);
  printf("level 4 against level 3, 8 games: %d ahead\n", won);
  return failures ? 1 : 0;
}
