/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * The computer opponent run on a Nintendo DS: it places both armies of an Advanced game, then level 3 plays level 2
 * from there, with the hands still full of pieces to place, which is where a move takes longest. Every move goes
 * through the rules, which refuse an illegal one, and how long each level took is left in memory for the emulator
 * (run.py), as in conformance.c. Then the stronger levels' search looks at a count of positions from where that game
 * got to, which says how many the console gets through in a second. On a DSi it also times that search at the plain
 * speed and at twice it, which is what the game's setting for a DSi goes by.
 */
#include <nds.h>
#include <stdio.h>

#include "../../core/ligungi.h"
#include "../../core/ligungi_ai.h"
#include "../../core/ligungi_analysis.h"
#include "../../core/ligungi_search.h"

#define FINISHED 0xA5
#define DRAFT_PLIES 80
#define GAME_PLIES 40
#define SEARCH_NODES 3000

volatile uint32_t result_done;
volatile uint32_t result_checked;
volatile uint32_t result_failed;
volatile uint32_t result_draft_moves;
volatile uint32_t result_draft_frames;
volatile uint32_t result_level2_moves;
volatile uint32_t result_level2_frames;
volatile uint32_t result_level2_slowest_frames;
volatile uint32_t result_level3_moves;
volatile uint32_t result_level3_frames;
volatile uint32_t result_level3_slowest_frames;
volatile uint32_t result_search_nodes;
volatile uint32_t result_search_frames;
volatile uint32_t result_search_depth;
/* The same from the start of an Introductory game, where the hands are nearly empty and a position is lighter. */
volatile uint32_t result_search_intro_frames;
volatile uint32_t result_search_intro_depth;
/* The search for a mate of the analysis board: a mate in 2 found, and none found looking 3 moves ahead, 64 positions a step. */
volatile uint32_t result_mate_moves;
volatile uint32_t result_mate_frames;
volatile uint32_t result_mate_steps;
volatile uint32_t result_no_mate_frames;
volatile uint32_t result_no_mate_steps;
/*
 * On a DSi, whose processor runs at twice the speed of a DS: whether the ROM runs as one, and the same search from the
 * start of an Introductory game at the speed of a DS and at its own.
 */
volatile uint32_t result_dsi;
volatile uint32_t result_plain_speed_frames;
volatile uint32_t result_twice_speed_frames;

static volatile uint32_t frames;
static lg_game game;
static lg_position start;
static lg_move move;

static void count_frame(void) { frames++; }

/* The search of SEARCH_NODES positions from the start of an Introductory game, and how many frames it took. */
static uint32_t search_from_the_start(void) {
  int32_t score;
  uint32_t nodes;
  uint32_t started;
  uint8_t depth;
  lg_setup(&start, LG_INTRO, LG_WHITE, 0, LG_AFTER_FIRST);
  lg_game_start(&game, &start);
  started = frames;
  lg_search_start(&game, LG_SEARCH_DEPTH_5, SEARCH_NODES, 1);
  while (!lg_search_step(64)) {}
  if (!lg_search_best(&move, &score, &depth, &nodes) || !lg_is_legal(&game.position, &move)) result_failed++;
  result_checked++;
  return frames - started;
}

/* Asks a level for a move, plays it, and returns how many frames choosing took. */
static uint32_t ask(uint8_t level) {
  uint32_t started = frames;
  uint32_t took;
  if (!lg_ai_choose(&game.position, level, &move)) {
    result_failed++;
    return 0;
  }
  took = frames - started;
  if (!lg_game_play(&game, &move)) result_failed++;
  result_checked++;
  return took;
}

int main(int argc, char **argv) {
  uint32_t took;
  uint8_t ply;
  (void)argc;
  (void)argv;

  consoleDemoInit();
  irqSet(IRQ_VBLANK, count_frame);
  printf("ligungi\ncomputer\n");
  lg_ai_seed(0x1D2B);

  lg_setup(&start, LG_ADVANCED, LG_WHITE, 0, LG_AFTER_FIRST);
  lg_game_start(&game, &start);
  for (ply = 0; ply < DRAFT_PLIES && game.position.phase == LG_DRAFT && !result_failed; ply++) {
    result_draft_frames += ask(2);
    result_draft_moves++;
  }
  for (ply = 0; ply < GAME_PLIES && game.outcome == LG_ONGOING && !result_failed; ply++) {
    if (game.position.turn == LG_WHITE) {
      took = ask(3);
      result_level3_moves++;
      result_level3_frames += took;
      if (took > result_level3_slowest_frames) result_level3_slowest_frames = took;
    } else {
      took = ask(2);
      result_level2_moves++;
      result_level2_frames += took;
      if (took > result_level2_slowest_frames) result_level2_slowest_frames = took;
    }
  }

  if (game.outcome == LG_ONGOING && !result_failed) {
    int32_t score;
    uint32_t nodes;
    uint32_t started = frames;
    uint8_t depth;
    lg_search_start(&game, LG_SEARCH_DEPTH_5, SEARCH_NODES, 1);
    while (!lg_search_step(64)) {}
    result_search_frames = frames - started;
    if (!lg_search_best(&move, &score, &depth, &nodes) || !lg_game_play(&game, &move)) result_failed++;
    result_search_nodes = nodes;
    result_search_depth = depth;
    result_checked++;
    lg_setup(&start, LG_INTRO, LG_WHITE, 0, LG_AFTER_FIRST);
    lg_game_start(&game, &start);
    started = frames;
    lg_search_start(&game, LG_SEARCH_DEPTH_5, SEARCH_NODES, 1);
    while (!lg_search_step(64)) {}
    result_search_intro_frames = frames - started;
    if (!lg_search_best(&move, &score, &depth, &nodes) || !lg_game_play(&game, &move)) result_failed++;
    result_search_intro_depth = depth;
    result_checked++;
  }
  if (!result_failed) {
    lg_move line[LG_MATE_LINE];
    uint32_t started = frames;
    uint8_t moves = 0;
    if (!lg_parse_fen(&start, "9/8(fRm)/9/9/5(Py)(PCL)2/9/6M2/9/9 w - advanced p w")) result_failed++;
    lg_mate_start(&start, lg_mate_reach(&start));
    while (lg_mate_step(64) == LG_MATE_LOOKING) result_mate_steps++;
    result_mate_frames = frames - started;
    if (!lg_mate_line(line, &moves) || moves != 2) result_failed++;
    result_mate_moves = moves;
    result_checked++;
    /* The start of a game, with its few pieces in hand: no mate, and every attack looked at three moves deep. */
    lg_setup(&start, LG_INTRO, LG_WHITE, 0, LG_AFTER_FIRST);
    started = frames;
    lg_mate_start(&start, LG_MATE_DEPTH);
    while (lg_mate_step(64) == LG_MATE_LOOKING) result_no_mate_steps++;
    result_no_mate_frames = frames - started;
    if (lg_mate_line(line, &moves)) result_failed++;
    result_checked++;
  }
  if (isDSiMode() && !result_failed) {
    /* A DSi starts a game like this one at twice the speed already, so the plain speed is asked for too. */
    bool was = setCpuClock(false);
    result_dsi = 1;
    result_plain_speed_frames = search_from_the_start();
    setCpuClock(true);
    result_twice_speed_frames = search_from_the_start();
    setCpuClock(was);
    printf("DSi: %lu positions in\n%lu frames, and in %lu at\ntwice the speed\n", (unsigned long)SEARCH_NODES, (unsigned long)result_plain_speed_frames, (unsigned long)result_twice_speed_frames);
  } else {
    printf("not a DSi\n");
  }
  printf("search: %lu frames\n", (unsigned long)result_search_frames);
  printf("%lu moves\n%lu refused\n", (unsigned long)result_checked, (unsigned long)result_failed);
  printf(result_failed || !result_checked ? "FAILED\n" : "PASSED\n");
  result_done = FINISHED;
  for (;;) swiWaitForVBlank();
}
