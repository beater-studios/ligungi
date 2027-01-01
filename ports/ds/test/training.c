/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * Checks the puzzles as the console runs them, with no screen, against what the site does:
 *
 *   training <ports/content/puzzles.tsv>
 *
 * The rating after a row of tries and the puzzle of a day are compared with what the site's own code gives
 * (apps/server/src/glicko.ts and puzzles.ts, run on a computer and written below). The next puzzle and the puzzles of
 * a run are checked against the site's rule worked out here the slow way, and what is kept comes back the same.
 */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../source/training.h"

static unsigned long failures;

static void fail(const char *what) {
  failures++;
  if (failures <= 20) fprintf(stderr, "%s\n", what);
}

static char *text;
static const char *end;

static uint16_t rating_of(uint16_t index) {
  lg_puzzle puzzle;
  if (!lg_training_open(index, &puzzle)) fail("a puzzle of the file is not read");
  return puzzle.rating;
}

/* A puzzle of a rating not tried in this test yet. */
static bool used[LG_PUZZLES_MAX];
static uint16_t unused_of(uint16_t rating) {
  uint16_t i;
  for (i = 0; i < lg_training_count(); i++) {
    if (!used[i] && rating_of(i) == rating) {
      used[i] = true;
      return i;
    }
  }
  fail("the file has too few puzzles of a rating for this check");
  return 0;
}

/* A new player's rating, deviation and volatility after each of these tries, from the site's updateRating. */
static const struct {
  uint16_t puzzle;
  bool won;
  double rating;
  double deviation;
  double volatility;
} TRIES[] = {
    {1000, 1, 1539.670163017, 317.619805215, 0.059999453862},
    {1600, 0, 1407.267608974, 252.523342276, 0.059998667297},
    {1300, 1, 1492.767016624, 217.306481364, 0.059997734371},
    {1300, 1, 1545.584766312, 196.472861376, 0.059996654391},
    {1100, 0, 1389.941633150, 188.938027328, 0.060002421880},
    {1600, 1, 1499.784579802, 175.338502772, 0.060004647605},
    {1600, 1, 1579.045378846, 162.262378318, 0.060005400708},
    {1600, 1, 1637.462345730, 151.247140404, 0.060005313546},
    {1400, 0, 1560.184203759, 144.619503452, 0.060008324143},
    {1200, 1, 1574.413395602, 140.658230613, 0.060007368603},
    {1600, 1, 1620.378195987, 133.451739769, 0.060007398185},
    {1600, 0, 1579.044956794, 127.308175538, 0.060007398185},
    {1600, 1, 1617.057801196, 122.006408491, 0.060007420385},
    {1300, 1, 1629.283598503, 119.417154789, 0.060006361240},
    {1600, 1, 1659.195317387, 115.110723890, 0.060005919259},
    {1600, 1, 1685.024725134, 111.359065714, 0.060005254470},
};

/* What is kept starts with a byte, then has the rating, its deviation and its volatility as they are in memory. */
static void kept_rating(double *rating, double *deviation, double *volatility) {
  static uint8_t kept[LG_TRAINING_KEPT_MAX];
  lg_training_keep(kept);
  memcpy(rating, kept + 1, 8);
  memcpy(deviation, kept + 9, 8);
  memcpy(volatility, kept + 17, 8);
}

static void check_rating(void) {
  lg_try result;
  double rating;
  double deviation;
  double volatility;
  uint32_t tries;
  uint16_t index;
  int16_t before = 1500;
  unsigned i;
  bool provisional;
  lg_training_start(text, end, 7);
  memset(used, 0, sizeof used);
  if (lg_training_rating(&provisional, &tries) != 1500 || !provisional || tries) fail("a new player does not start at 1500, unsure, with no tries");
  for (i = 0; i < sizeof TRIES / sizeof TRIES[0]; i++) {
    index = unused_of(TRIES[i].puzzle);
    lg_training_try(index, TRIES[i].won, &result);
    kept_rating(&rating, &deviation, &volatility);
    if (fabs(rating - TRIES[i].rating) > 0.00001 || fabs(deviation - TRIES[i].deviation) > 0.00001 || fabs(volatility - TRIES[i].volatility) > 0.0000001) {
      fail("the rating after a try is not the site's");
    }
    if (!result.counted || result.easy || result.rating != (int16_t)floor(TRIES[i].rating + 0.5) || result.change != result.rating - before) fail("a try is not told as it went");
    if (lg_training_is_solved(index) != TRIES[i].won) fail("a puzzle is solved when it was missed, or the other way round");
    before = result.rating;
    /* A second try never counts, and a win then marks the puzzle solved. */
    lg_training_try(index, true, &result);
    if (result.counted || result.change || result.rating != before || !lg_training_is_solved(index)) fail("a second try at a puzzle counted, or did not mark it solved");
  }
  if (lg_training_rating(&provisional, &tries) != before || !provisional || tries != sizeof TRIES / sizeof TRIES[0]) fail("the rating shown is not the one the tries left");
  /* Once the rating is sure, a puzzle 400 or more below it changes nothing, won or lost, though it is a try. */
  for (i = 0; i < 40 && provisional; i++) {
    lg_training_try(unused_of(1600), true, &result);
    lg_training_rating(&provisional, &tries);
  }
  if (provisional) fail("the rating never became sure");
  before = lg_training_rating(&provisional, &tries);
  index = unused_of(1000);
  lg_training_try(index, false, &result);
  if (!result.counted || !result.easy || result.change || lg_training_rating(&provisional, &tries) != before) fail("a puzzle far below a sure rating changed it");
  /* One less than 400 below it still counts. */
  if (before - 1600 >= 400) fail("this check needs a rating less than 400 above the hardest puzzles");
  lg_training_try(unused_of(1600), false, &result);
  if (result.easy || result.change >= 0 || lg_training_rating(&provisional, &tries) != before + result.change) fail("a missed puzzle near the rating did not lower it");
}

/* The puzzle of these days on the site, with the puzzles it has now. */
static const struct {
  uint16_t year;
  uint8_t month;
  uint8_t day;
  const char *id;
} DAYS[] = {{2026, 12, 31, "afd6b572"}, {2027, 1, 1, "0f1c3fe7"}, {2027, 1, 2, "2302931a"}, {2027, 2, 1, "4ab769fe"}, {2028, 2, 29, "d3e8d88e"}, {2030, 12, 31, "da9738af"}};

static void check_days(void) {
  lg_puzzle puzzle;
  uint32_t today = lg_day(2027, 1, 1);
  uint16_t row;
  uint16_t best;
  uint8_t week;
  unsigned i;
  lg_training_start(text, end, 7);
  for (i = 0; i < sizeof DAYS / sizeof DAYS[0]; i++) {
    if (!lg_training_open(lg_training_daily(DAYS[i].year, DAYS[i].month, DAYS[i].day), &puzzle) || memcmp(puzzle.id, DAYS[i].id, LG_PUZZLE_ID) != 0) fail("the puzzle of a day is not the site's");
  }
  if (lg_day(2027, 1, 1) - lg_day(2026, 12, 31) != 1 || lg_day(2028, 3, 1) - lg_day(2028, 2, 28) != 2 || lg_day(2027, 3, 1) - lg_day(2027, 2, 28) != 1) fail("the days are not counted as the calendar has them");
  lg_training_days(today, &row, &best, &week);
  if (row || best || week || lg_training_daily_is_solved(today)) fail("a new player has days in a row");
  /* Three days in a row, then the day after with nothing solved yet, which does not break the row, then a day missed. */
  for (i = 0; i < 3; i++) lg_training_daily_solved(today + i);
  lg_training_daily_solved(today + 2);
  lg_training_days(today + 2, &row, &best, &week);
  if (row != 3 || best != 3 || week != 0x07 || !lg_training_daily_is_solved(today + 2)) fail("three days in a row are not counted as three");
  lg_training_days(today + 3, &row, &best, &week);
  if (row != 3 || week != 0x0E || lg_training_daily_is_solved(today + 3)) fail("a day not solved yet broke the row");
  lg_training_days(today + 4, &row, &best, &week);
  if (row != 0 || best != 3 || week != 0x1C) fail("a day missed did not end the row");
  lg_training_daily_solved(today + 5);
  lg_training_days(today + 5, &row, &best, &week);
  if (row != 1 || best != 3 || week != 0x39) fail("the row did not start again after a day missed");
  lg_training_days(today + 20, &row, &best, &week);
  if (row || week || best != 3) fail("the days of long ago are still among the last seven");
}

/* How far the puzzle `wanted` places from the closest is from a target among those not `taken`, the slow way. */
static uint16_t distance_of_place(const bool *taken, double target, unsigned wanted) {
  static uint16_t all[LG_PUZZLES_MAX];
  unsigned count = 0;
  unsigned i;
  unsigned at;
  uint16_t distance;
  for (i = 0; i < lg_training_count(); i++) {
    if (taken[i]) continue;
    distance = (uint16_t)fabs(rating_of((uint16_t)i) - target);
    for (at = count; at > 0 && all[at - 1] > distance; at--) all[at] = all[at - 1];
    all[at] = distance;
    count++;
  }
  return all[wanted < count ? wanted : count - 1];
}

static void check_run(uint8_t kind, uint16_t rise, uint16_t length) {
  static bool taken[LG_PUZZLES_MAX];
  static uint16_t first[LG_PUZZLES_MAX];
  const uint16_t *puzzles;
  uint16_t count = lg_training_run(kind, 1234, &puzzles);
  uint16_t i;
  memset(taken, 0, sizeof taken);
  if (count != length) fail("a run has another count of puzzles than the site's");
  for (i = 0; i < count; i++) {
    if (puzzles[i] >= lg_training_count() || taken[puzzles[i]]) {
      fail("a run has a puzzle twice, or one that is not there");
      return;
    }
    /* Each one is among the six closest to where the curve is, of those the run has not used. */
    if ((uint16_t)abs(rating_of(puzzles[i]) - (1000 + i * rise)) > distance_of_place(taken, 1000 + i * rise, 5)) fail("a puzzle of a run is not among the six closest to the curve");
    taken[puzzles[i]] = true;
  }
  memcpy(first, puzzles, count * sizeof first[0]);
  if (lg_training_run(kind, 1234, &puzzles) != count || memcmp(first, puzzles, count * sizeof first[0]) != 0) fail("the same chance gave another run");
  lg_training_run(kind, 99, &puzzles);
  if (memcmp(first, puzzles, count * sizeof first[0]) == 0) fail("another chance gave the same run");
}

static void check_next(void) {
  static bool tried[LG_PUZZLES_MAX];
  static bool seen[LG_PUZZLES_MAX];
  lg_try result;
  uint32_t tries;
  uint16_t index;
  uint16_t count;
  unsigned different = 0;
  unsigned i;
  bool provisional;
  lg_training_start(text, end, 7);
  count = lg_training_count();
  memset(tried, 0, sizeof tried);
  memset(seen, 0, sizeof seen);
  /* Asked many times with nothing tried, it gives more than one puzzle, each among the twelve closest to 1500. */
  for (i = 0; i < 200; i++) {
    if (!lg_training_next(&index) || index >= count) {
      fail("a new player is given no puzzle");
      return;
    }
    if ((uint16_t)abs(rating_of(index) - 1500) > distance_of_place(tried, 1500, 11)) fail("the next puzzle is not among the twelve closest to the rating");
    if (!seen[index]) different++;
    seen[index] = true;
  }
  if (different < 6) fail("the next puzzle is nearly always the same");
  /* Every puzzle tried and missed in turn, each the next one given: none comes twice, and each is among the closest. */
  for (i = 0; i < count; i++) {
    if (!lg_training_next(&index) || tried[index]) {
      fail("a puzzle already tried is given while others were not");
      return;
    }
    if (fabs(rating_of(index) - (double)lg_training_rating(&provisional, &tries)) > distance_of_place(tried, lg_training_rating(&provisional, &tries), 11) + 1.0) fail("the next puzzle is not among the closest to the rating as it moves");
    tried[index] = true;
    lg_training_try(index, i % 3 == 0, &result);
    if (!result.counted) fail("the first try at a puzzle did not count");
  }
  /* Then the missed ones come back, in any order, until each is solved, and then there is none. */
  for (i = 0; i < count; i++) {
    if (lg_training_solved() == count) break;
    if (!lg_training_next(&index) || lg_training_is_solved(index)) {
      fail("a solved puzzle is given while others were missed");
      return;
    }
    lg_training_try(index, true, &result);
    if (result.counted || result.change) fail("a puzzle tried before counted again");
  }
  if (lg_training_solved() != count || lg_training_next(&index)) fail("a puzzle is given with every one solved");
}

static void check_records(void) {
  uint32_t today = lg_day(2027, 1, 10);
  uint16_t of_today;
  uint16_t of_week;
  uint16_t ever;
  uint8_t day;
  lg_training_start(text, end, 7);
  lg_training_records(LG_RUN_STORM, today, &of_today, &of_week, &ever);
  if (of_today || of_week || ever) fail("a new player has records");
  lg_training_record(LG_RUN_STORM, 12, today - 9);
  lg_training_record(LG_RUN_STORM, 7, today - 3);
  lg_training_record(LG_RUN_STORM, 4, today);
  lg_training_record(LG_RUN_STORM, 5, today);
  lg_training_record(LG_RUN_STORM, 2, today);
  lg_training_record(LG_RUN_STREAK, 30, today);
  lg_training_records(LG_RUN_STORM, today, &of_today, &of_week, &ever);
  if (of_today != 5 || of_week != 7 || ever != 12) fail("the records of today, of seven days and of ever are not the best of each");
  lg_training_records(LG_RUN_STREAK, today, &of_today, &of_week, &ever);
  if (of_today != 30 || of_week != 30 || ever != 30) fail("the records of one kind of run are mixed with the other's");
  /* More days than are kept: the oldest goes, and the best ever stays. */
  for (day = 1; day <= 9; day++) lg_training_record(LG_RUN_STORM, day, today + day);
  lg_training_records(LG_RUN_STORM, today + 9, &of_today, &of_week, &ever);
  if (of_today != 9 || of_week != 9 || ever != 12) fail("the records lost the best ever, or kept a day too old");
  if (lg_storm_bonus(4) || lg_storm_bonus(5) != 3 || lg_storm_bonus(12) != 5 || lg_storm_bonus(20) != 7 || lg_storm_bonus(30) != 10 || lg_storm_bonus(35) || lg_storm_bonus(40) != 10 || lg_storm_bonus(41)) {
    fail("the time a Storm gives back is not the site's");
  }
}

static uint32_t chance = 0x2545F491;
static uint32_t next_chance(void) {
  chance ^= chance << 13;
  chance ^= chance >> 17;
  chance ^= chance << 5;
  return chance;
}

static void check_kept(void) {
  static uint8_t kept[LG_TRAINING_KEPT_MAX];
  static uint8_t again[LG_TRAINING_KEPT_MAX];
  static uint8_t odd[LG_TRAINING_KEPT_MAX];
  lg_streak streak = {true, 4242, 17, 15, true};
  lg_streak back;
  lg_try result;
  char *fewer;
  const char *row;
  uint32_t today = lg_day(2027, 1, 10);
  uint16_t size;
  uint16_t solved;
  uint16_t whole;
  uint16_t i;
  uint16_t index;
  /* A player with a history: tries, days, records and a Streak in its middle. */
  lg_training_start(text, end, 7);
  for (i = 0; i < 60; i++) {
    if (lg_training_next(&index)) lg_training_try(index, i % 4 != 0, &result);
  }
  lg_training_daily_solved(today - 1);
  lg_training_daily_solved(today);
  lg_training_record(LG_RUN_STREAK, 21, today);
  lg_training_record(LG_RUN_STORM, 9, today - 2);
  lg_training_streak_keep(&streak);
  size = lg_training_keep(kept);
  solved = lg_training_solved();
  if (!size || size > LG_TRAINING_KEPT_MAX) fail("what is kept of the puzzles does not fit");
  lg_training_start(text, end, 99);
  lg_training_restore(kept, size);
  if (lg_training_keep(again) != size || memcmp(kept, again, size) != 0) fail("what is kept of the puzzles does not come back the same");
  lg_training_streak_kept(&back);
  if (!back.on || back.seed != 4242 || back.at != 17 || back.score != 15 || !back.skipped) fail("a Streak left in its middle does not come back");
  /* Cut short at every length and with bytes of chance: nothing breaks, and the rating stays one a player can have. */
  for (i = 0; i <= size; i++) {
    lg_training_start(text, end, 99);
    lg_training_restore(kept, i);
  }
  for (i = 0; i < 2000; i++) {
    memcpy(odd, kept, size);
    for (index = 0; index < 1 + i % 40; index++) odd[next_chance() % size] = (uint8_t)next_chance();
    if (i % 2) odd[0] = 1;
    lg_training_start(text, end, 99);
    lg_training_restore(odd, size);
    lg_training_keep(again);
    if (lg_training_next(&index) && index >= lg_training_count()) fail("bytes of chance gave a puzzle that is not there");
    lg_training_try(index, true, &result);
    if (result.rating < -100 || result.rating > 4100) fail("bytes of chance gave a rating no player has");
  }
  /* A game with other puzzles: the first forty rows gone. What was solved among the rest still is, by its name. */
  row = lg_puzzle_first(text, end);
  for (i = 0; i < 40; i++) row = lg_puzzle_next(row, end);
  fewer = malloc((size_t)(end - row));
  memcpy(fewer, row, (size_t)(end - row));
  lg_training_start(text, end, 99);
  lg_training_restore(kept, size);
  index = 0;
  for (i = 40; i < lg_training_count(); i++) index = (uint16_t)(index + (lg_training_is_solved(i) ? 1 : 0));
  whole = lg_training_count();
  lg_training_start(fewer, fewer + (end - row), 99);
  lg_training_restore(kept, size);
  if (lg_training_count() + 40 != whole) fail("the shorter file is not read");
  if (lg_training_solved() != index || solved < index) fail("the puzzles solved are not the same ones in a game with other puzzles");
  lg_training_streak_kept(&back);
  if (back.on) fail("a Streak made from other puzzles is taken up");
  free(fewer);
}

int main(int argc, char **argv) {
  FILE *file;
  long size;
  if (argc != 2) {
    fprintf(stderr, "usage: %s <puzzles.tsv>\n", argv[0]);
    return 2;
  }
  file = fopen(argv[1], "rb");
  if (!file || fseek(file, 0, SEEK_END) != 0 || (size = ftell(file)) <= 0 || fseek(file, 0, SEEK_SET) != 0) {
    fprintf(stderr, "cannot read %s\n", argv[1]);
    return 2;
  }
  text = malloc((size_t)size);
  if (!text || fread(text, 1, (size_t)size, file) != (size_t)size) {
    fprintf(stderr, "cannot read %s\n", argv[1]);
    return 2;
  }
  fclose(file);
  end = text + size;
  lg_training_start(text, end, 7);
  if (lg_training_count() < 100) fail("the file has too few puzzles");
  check_rating();
  check_days();
  lg_training_start(text, end, 7);
  check_run(LG_RUN_STREAK, 20, lg_training_count());
  check_run(LG_RUN_STORM, 10, 150);
  check_next();
  check_records();
  check_kept();
  lg_training_start(text, end, 7);
  printf("%u puzzles: the rating, the puzzle of the day, the runs, the next puzzle, the records and what is kept, %lu wrong\n", (unsigned)lg_training_count(), failures);
  free(text);
  if (failures > 20) fprintf(stderr, "... and %lu more\n", failures - 20);
  return failures ? 1 : 0;
}
