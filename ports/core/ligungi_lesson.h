/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * The site's lessons and practice positions, for the ports. A port carries ../content/lessons.tsv and practice.tsv as
 * they are, and what an exercise asks is judged here as the site judges it (packages/@ligungi/content/src/lessons.ts
 * and practice.ts), which test/lesson.c checks against plays the site itself judged.
 *
 * In every exercise but a mate the opponent does not move, so the turn comes straight back to the player. In a mate
 * the site asks a search whether a move still forces mate and for the longest defense: the row has all of that worked
 * out as its answers, so a move is looked up and nothing is searched.
 *
 * It reads positions and moves as text, so it is left out with LG_NO_TEXT.
 */
#ifndef LIGUNGI_LESSON_H
#define LIGUNGI_LESSON_H

#include "ligungi_content.h"

#ifndef LG_NO_TEXT

/*
 * What an exercise asks. Targets: end moves on every starred square. Escape: get the Marshal out of attack. Betray:
 * turn the enemy pieces of a tower with the Tactician. Mate: in that many moves, against the longest defense. Place
 * Marshal and finish draft: the draft. Build: own towers at least that tall on those squares. Trap: end the draft with
 * the opponent, who moves first, left without a move.
 */
enum { LG_GOAL_TARGETS, LG_GOAL_ESCAPE, LG_GOAL_BETRAY, LG_GOAL_MATE, LG_GOAL_PLACE_MARSHAL, LG_GOAL_FINISH_DRAFT, LG_GOAL_BUILD, LG_GOAL_TRAP };

/* The most squares a goal names. */
#define LG_GOAL_SQUARES 4
#define LG_STARS_MAX 3

typedef struct {
  /* The stage it belongs to and its own name, as the site has them, with how many characters each is. */
  const char *stage;
  const char *id;
  uint8_t stage_length;
  uint8_t id_length;
  /* The fewest moves that reach the goal: done in that many, the exercise earns three stars. */
  uint8_t par;
  uint8_t goal;
  /* The moves of a mate. */
  uint8_t moves;
  /* The squares of targets, of a betrayal and of a build, and for a build how tall each tower is to be. */
  uint8_t square_count;
  uint8_t squares[LG_GOAL_SQUARES];
  uint8_t heights[LG_GOAL_SQUARES];
  lg_position start;
  /* The right moves of a mate. */
  lg_answers answers;
} lg_exercise;

/* An exercise being played. */
typedef struct {
  lg_position position;
  uint8_t player;
  /* The starred squares reached, a bit for each of the exercise's squares. */
  uint8_t collected;
  uint8_t moves;
  /* The wrong moves of a mate, and whether the last one at least attacked the Marshal. */
  uint8_t mistakes;
  bool checked;
  lg_answers answers;
} lg_lesson;

enum {
  /* The exercise goes on. */
  LG_LESSON_PLAY,
  LG_LESSON_DONE,
  /* No move can reach the goal any more: the exercise has to start over. */
  LG_LESSON_STUCK,
  /* A trap whose draft ended with the opponent still able to move: it has to start over. */
  LG_LESSON_MISSED,
  /* A mate: the move was right and the opponent answers with the reply, already played on the lesson's position. */
  LG_LESSON_REPLY,
  /* A mate: the move does not force mate in the moves left. It was not played, and costs a star. */
  LG_LESSON_WRONG
};

/* Reads a row of lessons.tsv. It says no to a row that is not written as the file's are. */
bool lg_exercise_open(lg_exercise *exercise, const char *row, const char *end);
void lg_lesson_start(lg_lesson *lesson, const lg_exercise *exercise);
/* Whether declaring done is offered: only in the exercise about it, since elsewhere it would leave no move. */
bool lg_lesson_offers_done(const lg_exercise *exercise);
/* A move of the player, legal on the lesson's position: it is played there, and what came of it is told. */
uint8_t lg_lesson_play(lg_lesson *lesson, const lg_exercise *exercise, const lg_move *move, lg_move *reply);
/* The squares still to reach, which are shown starred: at most LG_GOAL_SQUARES, and how many. */
uint8_t lg_lesson_targets(const lg_lesson *lesson, const lg_exercise *exercise, uint8_t *squares);
/* The stars of a finished exercise: three at par, two up to two moves over it, one beyond; in a mate, one less a wrong move. */
uint8_t lg_lesson_stars(const lg_lesson *lesson, const lg_exercise *exercise);

/* What a practice position asks, against the computer: a mate, a win in any way, or still being in the game, after that many moves. */
enum { LG_PRACTICE_MATE, LG_PRACTICE_WIN, LG_PRACTICE_SURVIVE };
enum { LG_PRACTICE_PLAYING, LG_PRACTICE_WON, LG_PRACTICE_FAILED };

typedef struct {
  const char *section;
  const char *id;
  uint8_t section_length;
  uint8_t id_length;
  uint8_t goal;
  uint8_t moves;
  lg_position start;
} lg_practice;

/* Reads a row of practice.tsv. */
bool lg_practice_open(lg_practice *practice, const char *row, const char *end);
/* How a practice game stands after the player's latest move or the computer's reply, with the player's moves so far. */
uint8_t lg_practice_result(const lg_practice *practice, const lg_game *game, uint16_t player_moves, uint8_t player);

#endif

#endif
