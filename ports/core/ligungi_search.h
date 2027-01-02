/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * The site's stronger computer opponent, its levels 4 and 5, for the ports whose machine has the speed and the memory
 * for it: the search of packages/@ligungi/bot/src/search.ts, move for move. It looks ahead by alpha-beta, deeper and
 * deeper, goes on through captures and betrayals where the depth ends, takes a position seen before as a draw, and
 * weighs a position with the site's tuned weights, which count how safe each Marshal is and how much each side reaches
 * (eval.ts). test/search.c checks it against what the site's own search answers for the vectors of
 * ../conformance/computer: the same score, the same move and the same count of positions looked at.
 *
 * Where the site stops by its clock, this stops by a count of positions, so a machine of any speed plays the same. It
 * thinks in steps, a few positions at a time, so the port goes on drawing and listening while it does. Scores are
 * whole numbers, in thousandths of the site's points. It has no recursion and no memory of its own asked for: one
 * search at a time, in about 60 KB of its own.
 *
 * It only plays once the draft is over, and it does not look first for a Marshal to capture or a move that mates, as
 * the levels of ligungi_ai.c do: a port asks those for the draft and for such a move, and this for the rest.
 */
#ifndef LIGUNGI_SEARCH_H
#define LIGUNGI_SEARCH_H

#include "ligungi.h"

/* The deepest a search looks, in moves, before the captures it goes on through. The site's level 5 has 12. */
#ifndef LG_SEARCH_DEPTH
#define LG_SEARCH_DEPTH 12
#endif

/* The site's limits of depth for its levels 4 and 5. Its limits of time are the port's to turn into positions. */
#define LG_SEARCH_DEPTH_4 6
#define LG_SEARCH_DEPTH_5 12

/* A won position, less a thousand a move it is away. */
#define LG_SEARCH_WIN INT32_C(100000000)

/* What a position is worth to the side to move, as the search weighs it. */
int32_t lg_search_evaluate(const lg_position *position);

/*
 * Starts thinking about the game's position, which has a legal move and is past its draft. `max_depth` is how deep to
 * look at most and `max_nodes` how many positions, 0 for as many as it takes. `seed` shuffles the moves that are as
 * good as each other, so games differ; 0 leaves them in the order the rules list them.
 */
void lg_search_start(const lg_game *game, uint8_t max_depth, uint32_t max_nodes, uint16_t seed);
/* Thinks on, through at most `nodes` positions more, and says whether it is done. */
bool lg_search_step(uint32_t nodes);
/*
 * The best move found so far, with its score, how deep the last search that finished went and how many positions were
 * looked at. It says no before any move is known, which is only before the first step.
 */
bool lg_search_best(lg_move *move, int32_t *score, uint8_t *depth, uint32_t *nodes);

#endif
