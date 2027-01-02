/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * A game as a player handles it, for the ports: a tower or a piece in hand is picked, the squares it can go to are
 * marked, and picking one of them plays the move, or offers the moves that go there when there are several. A port
 * draws what this holds and turns its own input (a touch, a cursor and a button) into the calls below, so every port
 * plays the same way.
 *
 * It also keeps the moves played, to take them back, knows which side the computer plays, and writes a game as bytes
 * to be kept for another day.
 */
#ifndef LIGUNGI_PLAY_H
#define LIGUNGI_PLAY_H

#include "ligungi.h"
#include "ligungi_ai.h"

/* The moves of one piece, or the placements of one role, looked at when something is picked. */
#ifndef LG_PLAY_MOVES
#define LG_PLAY_MOVES 170
#endif

/* How many moves of a game are kept to take back. A longer game goes on, without taking back. */
#ifndef LG_PLAY_RECORD
#define LG_PLAY_RECORD 512
#endif

/* The most moves that go from one pick to one square: the actions, each with its betrayals and with done declared. */
#define LG_PLAY_CHOICES 16

/* What a call changed, so the port knows what to draw again. */
enum {
  LG_PLAY_NOTHING,
  /* The pick changed: another tower or role, or none. */
  LG_PLAY_PICKED,
  /* Several moves go to the square: `choices` has them, and lg_play_choose plays one. */
  LG_PLAY_CHOICE,
  LG_PLAY_MOVED
};

enum { LG_PICK_NONE, LG_PICK_SQUARE, LG_PICK_HAND };

/* What the pick can do on a square (lg_play.marks). */
#define LG_MARK_MOVE 0x01
#define LG_MARK_STACK 0x02
#define LG_MARK_CAPTURE 0x04
#define LG_MARK_BETRAY 0x08

typedef struct {
  lg_game game;
  lg_position start;
  /* The computer's level for each color, 0 for a person. */
  uint8_t computer[2];
  uint8_t pick;
  /* The square picked, or the role picked from the hand of the side to move. */
  uint8_t picked;
  uint8_t marks[LG_SQUARES];
  /* The square a choice is asked for, or LG_NO_SQUARE. */
  uint8_t target;
  uint8_t choice_count;
  lg_move choices[LG_PLAY_CHOICES];
  /* The last move played and how the rulebook writes it, while `moved` is set. */
  bool moved;
  lg_move last;
  lg_rulebook last_parts;
  uint8_t last_color;
  uint16_t recorded;
  /* Set when the game outgrew the record, which ends taking back. */
  bool record_lost;
  /* Set by lg_play_study: the position is no game, so nothing ends it and no move is kept. */
  bool study;
  /* Set while a level that thinks in steps is in the middle of its move. */
  bool thinking;
  lg_move record[LG_PLAY_RECORD];
} lg_play;

void lg_play_start(lg_play *play, const lg_position *start, uint8_t white_level, uint8_t black_level);
/*
 * A position to handle pieces on outside a game, as a lesson or a piece on its own has: two people's, with nothing
 * that ends it, whatever is on the board, and no move kept to take back. lg_play_set puts another position there and
 * keeps the last move to show, as after a move the opponent does not answer, when the turn comes back.
 */
void lg_play_study(lg_play *play, const lg_position *position);
void lg_play_set(lg_play *play, const lg_position *position);

/*
 * A square picked by the player. Any tower can be picked, to look at it; the marks are there when it is the turn of a
 * person and the tower's top piece is theirs to move.
 */
uint8_t lg_play_pick_square(lg_play *play, uint8_t square);
/* A role picked from the hand of the side to move. */
uint8_t lg_play_pick_hand(lg_play *play, uint8_t role);
/* Drops the pick and any choice being asked. */
void lg_play_unpick(lg_play *play);
/* Plays one of the `choices`. */
bool lg_play_choose(lg_play *play, uint8_t index);
/* Declares done in a draft, when the rules allow it and a person is to move. */
bool lg_play_declare_done(lg_play *play);

/* Whether a person is to move in a game that is not over. */
bool lg_play_person_to_move(const lg_play *play);
/* Whether the computer is, and its move: it can take long, so a port says it is thinking before asking. */
bool lg_play_computer_to_move(const lg_play *play);
bool lg_play_computer_move(lg_play *play);
/*
 * The computer's levels: those of ligungi_ai.c and, above them, the site's levels 4 and 5 (ligungi_search.c), which
 * look much further and so think in steps. lg_play_computer_think thinks through at most `nodes` positions more and
 * says whether the move was played; the lower levels play theirs at once. A port calls it between two drawings of its
 * screen, so that it goes on listening to the player meanwhile, and lg_play_computer_move when it can wait. The search
 * is one for every game: a game whose thinking another game's interrupted thinks its move again from the start. In the
 * draft the stronger levels place as level 3 does. With LG_NO_SEARCH the levels are only those of ligungi_ai.c.
 */
#ifdef LG_NO_SEARCH
#define LG_PLAY_LEVELS LG_AI_LEVELS
#else
#define LG_PLAY_LEVELS 5
#endif
bool lg_play_computer_think(lg_play *play, uint32_t nodes);
/*
 * How many positions a stronger level may look at for one move, which is how long it takes: the site stops them by
 * its clock, at 0.8 and 2.5 seconds, and a port sets what its own machine gets through in the time it gives them.
 */
void lg_play_thinking(uint8_t level, uint32_t nodes);
/* Plays a move that comes from elsewhere, as the answer a puzzle has for the solver's move: it says no to one that is not legal. */
bool lg_play_move(lg_play *play, const lg_move *move);

/* Takes back to the last turn of a person, which undoes the computer's answer with it. */
bool lg_play_can_take_back(const lg_play *play);
bool lg_play_take_back(lg_play *play);

/*
 * A game as bytes, for a port to keep wherever its machine keeps things: how it was set up, the computer's levels and
 * its moves, three bytes each. lg_play_save returns how many bytes it wrote, at most LG_PLAY_SAVED_MAX, or 0 for a game
 * it cannot write: one that outgrew its record, or that started from a position lg_setup does not give.
 *
 * lg_play_load plays the moves again through the rules, so bytes that were damaged never become a position the rules
 * do not allow: it says no, and the game it was given is then not to be used.
 */
#define LG_PLAY_SAVED_MAX (9 + LG_PLAY_RECORD * 3)
uint16_t lg_play_save(const lg_play *play, uint8_t *out);
bool lg_play_load(lg_play *play, const uint8_t *in, uint16_t size);

#endif
