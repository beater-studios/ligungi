/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * What the site's analysis board and board editor ask of the rules, for the ports that have them: whether a position
 * set up by hand is one a game can be in (packages/@ligungi/engine/src/validate.ts), and the search for a forced mate
 * (packages/@ligungi/bot/src/mate.ts, and how the analysis uses it). test/analysis.c checks both against what the
 * site answers for the vectors of ../conformance/analysis.
 *
 * The mate search looks in steps, a few positions at a time, so the port goes on drawing and listening while it does.
 * It has no recursion and no memory of its own asked for: one search at a time, in about 40 KB of its own.
 */
#ifndef LIGUNGI_ANALYSIS_H
#define LIGUNGI_ANALYSIS_H

#include "ligungi.h"

/* What keeps a position past its draft from being one a game can be in, each a bit. */
#define LG_PROBLEM_MARSHAL_COUNT 0x01
#define LG_PROBLEM_MARSHAL_IN_HAND 0x02
#define LG_PROBLEM_TOO_MANY 0x04
#define LG_PROBLEM_TOO_HIGH 0x08
#define LG_PROBLEM_MARSHAL_COVERED 0x10
#define LG_PROBLEM_MARSHAL_STACKED 0x20
#define LG_PROBLEM_WAITING_IN_CHECK 0x40

/* How many pieces of each role a player has in a mode, on the board and in the hand together: LG_ROLES of them. */
void lg_piece_limits(uint8_t mode, uint8_t *limits);
/*
 * The problems of a position past its draft, or 0 for one a game can be in. The Marshals are looked for here, so the
 * board may have been changed by hand with no call to lg_find_marshals.
 */
uint8_t lg_position_problems(const lg_position *position);

/* The most moves of the attacking side a mate is looked for in. */
#define LG_MATE_DEPTH 3
/* The most moves a line has, of both sides: the attacker's, and the defender's replies between them. */
#define LG_MATE_LINE (2 * LG_MATE_DEPTH - 1)

enum { LG_MATE_LOOKING, LG_MATE_FOUND, LG_MATE_NONE };

/*
 * How many moves the site looks ahead from a position: fewer the fuller the hands, since each piece in them adds
 * dozens of placements to every move. 0 before the draft is over, where there is no mate to look for.
 */
uint8_t lg_mate_reach(const lg_position *position);
/*
 * Starts looking for the shortest mate the side to move forces within `depth` moves of its own, every one of them an
 * attack on the Marshal, as in a tsume problem: a mate that needs a quiet move is not found.
 */
void lg_mate_start(const lg_position *position, uint8_t depth);
/* Looks on, through at most `positions` more, and says where it is: still looking, found, or there is none. */
uint8_t lg_mate_step(uint32_t positions);
/*
 * The mate found: how many moves of the attacker it takes, and its line into `line`, which has room for LG_MATE_LINE
 * moves, with the defense that holds out longest. It returns how many moves the line has, 0 when none was found.
 */
uint8_t lg_mate_line(lg_move *line, uint8_t *moves);

#endif
