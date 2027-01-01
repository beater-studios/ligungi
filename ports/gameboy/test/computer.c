/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * The computer opponent run on a Game Boy: it places an army in a draft, then plays a game at level 2 against level 1,
 * then is asked for a few moves at level 3. Every move it gives is played through the rules, which refuse an illegal
 * one, and how long each took is left in memory for the emulator (run.py), as in conformance.c.
 */
#include <gb/gb.h>
#include <gbdk/console.h>
#include <stdint.h>
#include <stdio.h>

#include "../../core/ligungi.h"
#include "../../core/ligungi_ai.h"

#define FINISHED 0xA5
#define DRAFT_PLIES 60
#define GAME_PLIES 40
#define DEEP_MOVES 2

volatile uint16_t result_done;
uint16_t result_checked;
uint16_t result_failed;
uint16_t result_draft_moves;
uint32_t result_draft_frames;
uint16_t result_level2_moves;
uint32_t result_level2_frames;
uint32_t result_level2_slowest_frames;
uint16_t result_level3_moves;
uint32_t result_level3_frames;

static lg_game game;
static lg_position start;
static lg_move move;

/* Asks a level for a move, plays it when `play`, and returns how many frames choosing took. */
static uint16_t ask(uint8_t level, uint8_t play) {
  uint16_t started = sys_time;
  uint16_t took;
  if (!lg_ai_choose(&game.position, level, &move)) {
    result_failed++;
    return 0;
  }
  took = (uint16_t)(sys_time - started);
  if (play ? !lg_game_play(&game, &move) : !lg_is_legal(&game.position, &move)) result_failed++;
  result_checked++;
  gotoxy(0, 3);
  printf("%u moves\n%u refused", result_checked, result_failed);
  return took;
}

void main(void) {
  uint16_t took;
  uint8_t ply;

  printf("ligungi\ncomputer");
  lg_ai_seed(0x1D2B);

  lg_setup(&start, LG_ADVANCED, LG_WHITE, 0, LG_AFTER_FIRST);
  lg_game_start(&game, &start);
  for (ply = 0; ply < DRAFT_PLIES && game.position.phase == LG_DRAFT && !result_failed; ply++) {
    result_draft_frames += ask(2, 1);
    result_draft_moves++;
  }

  lg_setup(&start, LG_INTRO, LG_WHITE, 0, LG_AFTER_FIRST);
  lg_game_start(&game, &start);
  for (ply = 0; ply < GAME_PLIES && game.outcome == LG_ONGOING && !result_failed; ply++) {
    if (game.position.turn == LG_BLACK) {
      ask(1, 1);
      continue;
    }
    took = ask(2, 1);
    result_level2_moves++;
    result_level2_frames += took;
    if (took > result_level2_slowest_frames) result_level2_slowest_frames = took;
  }

  for (ply = 0; ply < DEEP_MOVES && game.outcome == LG_ONGOING && !result_failed; ply++) {
    result_level3_frames += ask(3, 0);
    result_level3_moves++;
  }

  gotoxy(0, 6);
  printf(result_failed || !result_checked ? "FAILED" : "PASSED");
  result_done = FINISHED;
  for (;;) vsync();
}
