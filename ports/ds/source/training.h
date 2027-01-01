/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * The puzzles as the site runs them, with no screen: which one comes next, the player's puzzle rating, the puzzle of
 * the day and its days in a row, the puzzles of a Streak and of a Storm, and the records. Whatever the site works out
 * by a rule is worked out here by the same rule (apps/server/src/puzzles.ts and glicko.ts), so the puzzle of a day is
 * the site's while both have the same puzzles. What the site keeps on its server for an account is kept here for the
 * one player of the console, and each puzzle keeps the rating the site starts it with.
 *
 * It knows nothing of the console: it is given the text of ../../content/puzzles.tsv, the day and chance.
 */
#ifndef LIGUNGI_TRAINING_H
#define LIGUNGI_TRAINING_H

#include <stdbool.h>
#include <stdint.h>

#include "../../core/ligungi_puzzle.h"

/* The most puzzles the file may have. */
#define LG_PUZZLES_MAX 1024

enum { LG_RUN_STREAK, LG_RUN_STORM, LG_RUNS };

/* Storm, as on the site: 3 minutes, 10 seconds off for a wrong move, and time back for runs of right moves. */
#define LG_STORM_MS 180000
#define LG_STORM_PENALTY_MS 10000

/* What a try at a puzzle did to the player's rating. */
typedef struct {
  /* Only the first try at a puzzle counts. */
  bool counted;
  /* The puzzle is far below the player's rating: won or lost, it changes nothing. */
  bool easy;
  /* The rating after it, as it is shown, and how much that is more or less than before. */
  int16_t rating;
  int16_t change;
} lg_try;

/* Reads the file, whose text goes from `text` up to `end` and stays where it is, and starts with nothing tried. */
void lg_training_start(const char *text, const char *end, uint32_t seed);
uint16_t lg_training_count(void);
bool lg_training_open(uint16_t index, lg_puzzle *puzzle);
uint16_t lg_training_solved(void);
bool lg_training_is_solved(uint16_t index);

/* The player's rating as it is shown, whether it is still unsure, and how many tries counted for it. */
int16_t lg_training_rating(bool *provisional, uint32_t *tries);

/*
 * The next puzzle to try: one of the twelve closest to the player's rating among those not tried yet and, once all
 * were tried, any that was never solved. No when every puzzle is solved.
 */
bool lg_training_next(uint16_t *index);
/*
 * A puzzle was solved or missed. The first try at it moves the rating; a win at any time marks it solved. A puzzle
 * whose solution the player asked to see is a miss, and is not told here as solved afterwards.
 */
void lg_training_try(uint16_t index, bool won, lg_try *result);

/* A day as a count of days, for telling days in a row. */
uint32_t lg_day(uint16_t year, uint8_t month, uint8_t day);
/* The puzzle of a day, the site's own draw. */
uint16_t lg_training_daily(uint16_t year, uint8_t month, uint8_t day);
void lg_training_daily_solved(uint32_t today);
bool lg_training_daily_is_solved(uint32_t today);
/*
 * The days in a row with the puzzle of the day solved, which today's still to solve does not break, the longest such
 * row ever, and the last seven days: bit 0 is today and bit 6 six days ago.
 */
void lg_training_days(uint32_t today, uint16_t *row, uint16_t *best, uint8_t *week);

/*
 * The puzzles of a run, in order, along the site's curve: harder and harder, each drawn among the six closest to where
 * the curve is. A Streak has every puzzle and a Storm 150. The same `seed` gives the same run. Returns how many.
 */
uint16_t lg_training_run(uint8_t kind, uint32_t seed, const uint16_t **puzzles);
/* How many seconds a Storm gets back when a run of right moves reaches `combo`. */
uint8_t lg_storm_bonus(uint16_t combo);
/* A finished run, and the best ones: of today, of the last seven days, and ever. */
void lg_training_record(uint8_t kind, uint16_t score, uint32_t today);
void lg_training_records(uint8_t kind, uint32_t today, uint16_t *of_today, uint16_t *of_week, uint16_t *ever);

/* A Streak left in its middle, which is taken up again: the chance it was made from and how far it went. */
typedef struct {
  bool on;
  uint32_t seed;
  uint16_t at;
  uint16_t score;
  bool skipped;
} lg_streak;
void lg_training_streak_keep(const lg_streak *streak);
void lg_training_streak_kept(lg_streak *streak);

/* A number of chance, for the port around it too. */
uint32_t lg_training_chance(void);

/*
 * What is kept for another day, as bytes: at most LG_TRAINING_KEPT_MAX of them. The puzzles tried are kept by their
 * names, so they are still the right ones when a later game has other puzzles.
 */
#define LG_TRAINING_KEPT_MAX (160 + 5 * LG_PUZZLES_MAX)
uint16_t lg_training_keep(uint8_t *out);
void lg_training_restore(const uint8_t *in, uint16_t size);

#endif
