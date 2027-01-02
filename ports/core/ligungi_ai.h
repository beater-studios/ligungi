/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * A computer opponent for the ports, after the first three levels of the site's own (packages/@ligungi/bot): level 1
 * plays at random, level 2 takes the move that leaves the best position, level 3 also weighs the opponent's answer.
 * All three capture a Marshal they can capture, and levels 2 and 3 mate when one move does it.
 *
 * It never holds the whole list of moves: it walks them one piece and one role at a time, so it fits where the rules do.
 */
#ifndef LIGUNGI_AI_H
#define LIGUNGI_AI_H

#include "ligungi.h"

#define LG_AI_LEVELS 3

/* The moves of one piece, or the placements of one role, weighed at a time. A smaller buffer only leaves some out. */
#ifndef LG_AI_MOVES
#define LG_AI_MOVES 170
#endif

/* Any value but 0: the same seed plays the same game. */
void lg_ai_seed(uint16_t seed);

/* Picks a move for the side to move, at a level from 1 to LG_AI_LEVELS. False when there is no legal move. */
bool lg_ai_choose(const lg_position *position, uint8_t level, lg_move *out);

/*
 * The move that wins at once, when there is one: a Marshal to capture, or a move that mates. Every level from the
 * second looks for it first, and so does whoever thinks deeper than these levels (ligungi_search.h) before it starts.
 */
bool lg_ai_wins(const lg_position *position, lg_move *out);
/* A number of chance from the same source as the levels', for whoever plays beside them. */
uint16_t lg_ai_chance(void);

/*
 * What a position is worth to a color in the eyes of levels 2 and 3: twice the site's shallow evaluation, which keeps
 * it in whole numbers.
 */
int16_t lg_ai_evaluate(const lg_position *position, uint8_t color);

#endif
