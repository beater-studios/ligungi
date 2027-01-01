/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * The computer opponent run on a Nintendo DS: it places both armies of an Advanced game, then level 3 plays level 2
 * from there, with the hands still full of pieces to place, which is where a move takes longest. Every move goes
 * through the rules, which refuse an illegal one, and how long each level took is left in memory for the emulator
 * (run.py), as in conformance.c.
 */
#include <nds.h>
#include <stdio.h>

#include "../../core/ligungi.h"
#include "../../core/ligungi_ai.h"

#define FINISHED 0xA5
#define DRAFT_PLIES 80
#define GAME_PLIES 40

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

static volatile uint32_t frames;
static lg_game game;
static lg_position start;
static lg_move move;

static void count_frame(void) { frames++; }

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

  printf("%lu moves\n%lu refused\n", (unsigned long)result_checked, (unsigned long)result_failed);
  printf(result_failed || !result_checked ? "FAILED\n" : "PASSED\n");
  result_done = FINISHED;
  for (;;) swiWaitForVBlank();
}
