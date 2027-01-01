/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

#include "training.h"

#include <math.h>
#include <string.h>

enum { TRIED = 1, SOLVED = 2 };

/* The site's numbers (apps/server/src/puzzles.ts): how sure a puzzle's rating is, and the pools things are drawn from. */
#define PUZZLE_DEVIATION 200.0
#define NEXT_POOL 12
#define RUN_POOL 6
#define DAILY_LOWEST 1000
#define DAILY_HIGHEST 1700
#define STORM_PUZZLES 150
#define EASY_GAP 400.0
#define PROVISIONAL_DEVIATION 110.0
#define DAYS_KEPT 7

typedef struct {
  uint16_t ever;
  /* The best of each of the last days a run was played on. */
  uint32_t day[DAYS_KEPT];
  uint16_t score[DAYS_KEPT];
} records;

static struct {
  const char *text;
  const char *end;
  uint16_t count;
  /* Where each puzzle's row starts in the text, its name as a number, its rating and what the player did with it. */
  uint32_t row[LG_PUZZLES_MAX];
  uint32_t id[LG_PUZZLES_MAX];
  uint16_t rating[LG_PUZZLES_MAX];
  uint8_t state[LG_PUZZLES_MAX];
  /* The puzzles by name, and those among them the puzzle of the day is drawn from. */
  uint16_t by_id[LG_PUZZLES_MAX];
  uint16_t daily[LG_PUZZLES_MAX];
  uint16_t daily_count;
  /* A number made of every name, which tells this set of puzzles from another. */
  uint32_t set;
  double player;
  double deviation;
  double volatility;
  uint32_t tries;
  uint32_t chance;
  /* The last day the puzzle of the day was solved, the row of days it ended, and the seven days up to it as bits. */
  uint32_t last_day;
  uint16_t days_row;
  uint16_t days_best;
  uint8_t week;
  records best[LG_RUNS];
  lg_streak streak;
} train;

static uint16_t sequence[LG_PUZZLES_MAX];
static uint16_t pool[LG_PUZZLES_MAX];
static uint16_t tie[LG_PUZZLES_MAX];

static uint32_t step(uint32_t *state) {
  *state ^= *state << 13;
  *state ^= *state >> 17;
  *state ^= *state << 5;
  return *state;
}

uint32_t lg_training_chance(void) { return step(&train.chance); }

/* FNV-1a, which is how the site turns a day into a number. */
static uint32_t hashed(uint32_t hash, const char *text, uint8_t length) {
  uint8_t i;
  for (i = 0; i < length; i++) hash = (hash ^ (uint8_t)text[i]) * 16777619u;
  return hash;
}

static bool hex(const char *text, uint32_t *value) {
  uint8_t i;
  uint8_t digit;
  *value = 0;
  for (i = 0; i < LG_PUZZLE_ID; i++) {
    if (text[i] >= '0' && text[i] <= '9') digit = (uint8_t)(text[i] - '0');
    else if (text[i] >= 'a' && text[i] <= 'f') digit = (uint8_t)(text[i] - 'a' + 10);
    else return false;
    *value = (*value << 4) | digit;
  }
  return true;
}

void lg_training_start(const char *text, const char *end, uint32_t seed) {
  lg_puzzle puzzle;
  const char *row;
  uint16_t i;
  uint16_t at;
  uint16_t moved;
  memset(&train, 0, sizeof train);
  train.text = text;
  train.end = end;
  train.chance = seed ? seed : 1;
  train.player = 1500;
  train.deviation = 350;
  train.volatility = 0.06;
  train.set = 2166136261u;
  for (row = lg_puzzle_first(text, end); row && train.count < LG_PUZZLES_MAX; row = lg_puzzle_next(row, end)) {
    if (!lg_puzzle_open(&puzzle, row, end) || !hex(puzzle.id, &train.id[train.count])) continue;
    train.row[train.count] = (uint32_t)(row - text);
    train.rating[train.count] = puzzle.rating;
    train.set = hashed(train.set, puzzle.id, LG_PUZZLE_ID);
    train.count++;
  }
  /* Eight digits sort as their number does. */
  for (i = 0; i < train.count; i++) {
    for (at = i; at > 0 && train.id[train.by_id[at - 1]] > train.id[i]; at--) train.by_id[at] = train.by_id[at - 1];
    train.by_id[at] = i;
  }
  for (i = 0; i < train.count; i++) {
    moved = train.by_id[i];
    if (train.rating[moved] >= DAILY_LOWEST && train.rating[moved] <= DAILY_HIGHEST) train.daily[train.daily_count++] = moved;
  }
}

uint16_t lg_training_count(void) { return train.count; }

bool lg_training_open(uint16_t index, lg_puzzle *puzzle) { return index < train.count && lg_puzzle_open(puzzle, train.text + train.row[index], train.end); }

uint16_t lg_training_solved(void) {
  uint16_t solved = 0;
  uint16_t i;
  for (i = 0; i < train.count; i++) solved = (uint16_t)(solved + ((train.state[i] & SOLVED) ? 1 : 0));
  return solved;
}

bool lg_training_is_solved(uint16_t index) { return index < train.count && (train.state[index] & SOLVED); }

static int16_t rounded(double rating) { return (int16_t)floor(rating + 0.5); }

int16_t lg_training_rating(bool *provisional, uint32_t *tries) {
  *provisional = train.deviation > PROVISIONAL_DEVIATION;
  *tries = train.tries;
  return rounded(train.player);
}

/* Glicko-2 for one game in a rating period, as apps/server/src/glicko.ts has it. */
#define SCALE 173.7178
#define TAU 0.5
#define EPSILON 0.000001
#define PI 3.141592653589793

static double root_of(double x, double delta, double phi, double v, double a) {
  double ex = exp(x);
  double under = phi * phi + v + ex;
  return (ex * (delta * delta - phi * phi - v - ex)) / (2 * under * under) - (x - a) / (TAU * TAU);
}

static void rate(double opponent, double opponent_deviation, double score) {
  double mu = (train.player - 1500) / SCALE;
  double phi = train.deviation / SCALE;
  double mu_j = (opponent - 1500) / SCALE;
  double phi_j = opponent_deviation / SCALE;
  double g_j = 1 / sqrt(1 + (3 * phi_j * phi_j) / (PI * PI));
  double expected = 1 / (1 + exp(-g_j * (mu - mu_j)));
  double v = 1 / (g_j * g_j * expected * (1 - expected));
  double delta = v * g_j * (score - expected);
  double a = log(train.volatility * train.volatility);
  double lower = a;
  double upper;
  double f_lower;
  double f_upper;
  double c;
  double f_c;
  double star;
  double next;
  uint8_t k = 1;
  if (delta * delta > phi * phi + v) {
    upper = log(delta * delta - phi * phi - v);
  } else {
    while (root_of(a - k * TAU, delta, phi, v, a) < 0 && k < 100) k++;
    upper = a - k * TAU;
  }
  f_lower = root_of(lower, delta, phi, v, a);
  f_upper = root_of(upper, delta, phi, v, a);
  /* The site's loop has no count; this one is there so that numbers no rating has never keep the console busy. */
  for (k = 0; fabs(upper - lower) > EPSILON && k < 200; k++) {
    c = lower + ((lower - upper) * f_lower) / (f_upper - f_lower);
    f_c = root_of(c, delta, phi, v, a);
    if (f_c * f_upper <= 0) {
      lower = upper;
      f_lower = f_upper;
    } else {
      f_lower /= 2;
    }
    upper = c;
    f_upper = f_c;
  }
  train.volatility = exp(lower / 2);
  star = sqrt(phi * phi + train.volatility * train.volatility);
  next = 1 / sqrt(1 / (star * star) + 1 / v);
  train.player = (mu + next * next * g_j * (score - expected)) * SCALE + 1500;
  train.deviation = next * SCALE;
  if (train.deviation > 350) train.deviation = 350;
  if (train.deviation < 45) train.deviation = 45;
}

void lg_training_try(uint16_t index, bool won, lg_try *result) {
  int16_t before = rounded(train.player);
  memset(result, 0, sizeof *result);
  result->rating = before;
  if (index >= train.count) return;
  if (won) train.state[index] |= SOLVED;
  if (train.state[index] & TRIED) return;
  train.state[index] |= TRIED;
  result->counted = true;
  result->easy = train.deviation <= PROVISIONAL_DEVIATION && train.player - train.rating[index] >= EASY_GAP;
  train.tries++;
  if (result->easy) return;
  rate(train.rating[index], PUZZLE_DEVIATION, won ? 1 : 0);
  result->rating = rounded(train.player);
  result->change = (int16_t)(result->rating - before);
}

bool lg_training_next(uint16_t *index) {
  double distance[NEXT_POOL];
  uint16_t ties[NEXT_POOL];
  uint16_t found[NEXT_POOL];
  double far;
  uint16_t missed = 0;
  uint16_t chosen;
  uint16_t i;
  uint16_t drawn;
  uint8_t kept = 0;
  uint8_t at;
  for (i = 0; i < train.count; i++) {
    if (train.state[i] & TRIED) {
      if (!(train.state[i] & SOLVED)) missed++;
      continue;
    }
    /* The twelve closest so far, the closest first. Those as far as each other are in an order of chance. */
    far = fabs(train.rating[i] - train.player);
    drawn = (uint16_t)lg_training_chance();
    for (at = kept; at > 0 && (distance[at - 1] > far || (distance[at - 1] == far && ties[at - 1] > drawn)); at--) {
      if (at < NEXT_POOL) {
        distance[at] = distance[at - 1];
        ties[at] = ties[at - 1];
        found[at] = found[at - 1];
      }
    }
    if (at == NEXT_POOL) continue;
    distance[at] = far;
    ties[at] = drawn;
    found[at] = i;
    if (kept < NEXT_POOL) kept++;
  }
  if (kept) {
    *index = found[lg_training_chance() % kept];
    return true;
  }
  if (!missed) return false;
  /* Among all that were never solved, not the closest few: a player stuck on those would never see the others again. */
  chosen = (uint16_t)(lg_training_chance() % missed);
  for (i = 0; i < train.count; i++) {
    if ((train.state[i] & (TRIED | SOLVED)) != TRIED) continue;
    if (!chosen--) break;
  }
  *index = i;
  return true;
}

uint32_t lg_day(uint16_t year, uint8_t month, uint8_t day) {
  uint32_t y = (uint32_t)(month <= 2 ? year - 1 : year);
  uint32_t era = y / 400;
  uint32_t of_era = y - era * 400;
  uint32_t of_year = (153u * (uint32_t)(month > 2 ? month - 3 : month + 9) + 2) / 5 + day - 1;
  return era * 146097 + of_era * 365 + of_era / 4 - of_era / 100 + of_year;
}

uint16_t lg_training_daily(uint16_t year, uint8_t month, uint8_t day) {
  char text[10];
  if (!train.daily_count) return 0;
  text[0] = (char)('0' + year / 1000 % 10);
  text[1] = (char)('0' + year / 100 % 10);
  text[2] = (char)('0' + year / 10 % 10);
  text[3] = (char)('0' + year % 10);
  text[4] = '-';
  text[5] = (char)('0' + month / 10 % 10);
  text[6] = (char)('0' + month % 10);
  text[7] = '-';
  text[8] = (char)('0' + day / 10 % 10);
  text[9] = (char)('0' + day % 10);
  return train.daily[hashed(2166136261u, text, sizeof text) % train.daily_count];
}

bool lg_training_daily_is_solved(uint32_t today) { return train.last_day && train.last_day == today; }

void lg_training_daily_solved(uint32_t today) {
  uint32_t gap;
  if (!today || train.last_day == today) return;
  /* A clock put back starts the days again. */
  gap = train.last_day && today > train.last_day ? today - train.last_day : DAYS_KEPT;
  train.days_row = gap == 1 ? (uint16_t)(train.days_row + 1) : 1;
  train.week = (uint8_t)(gap < DAYS_KEPT ? ((train.week << gap) | 1) & 0x7F : 1);
  train.last_day = today;
  if (train.days_row > train.days_best) train.days_best = train.days_row;
}

void lg_training_days(uint32_t today, uint16_t *row, uint16_t *best, uint8_t *week) {
  uint32_t gap = today > train.last_day ? today - train.last_day : 0;
  *best = train.days_best;
  *row = train.last_day && gap <= 1 ? train.days_row : 0;
  *week = (uint8_t)(train.last_day && gap < DAYS_KEPT ? (train.week << gap) & 0x7F : 0);
}

static bool before(uint16_t a, uint16_t b) { return train.rating[a] < train.rating[b] || (train.rating[a] == train.rating[b] && tie[a] < tie[b]); }

uint16_t lg_training_run(uint8_t kind, uint32_t seed, const uint16_t **puzzles) {
  uint32_t state = seed ? seed : 1;
  uint16_t wanted = kind == LG_RUN_STREAK || train.count < STORM_PUZZLES ? train.count : STORM_PUZZLES;
  uint16_t rise = kind == LG_RUN_STREAK ? 20 : 10;
  uint16_t size = train.count;
  uint16_t count = 0;
  uint16_t above = 0;
  uint16_t from;
  uint16_t to;
  uint16_t at;
  uint16_t i;
  int32_t target;
  /* By rating, in an order of chance among those of the same rating, so none of them always comes first. */
  for (i = 0; i < size; i++) tie[i] = (uint16_t)step(&state);
  for (i = 0; i < size; i++) {
    for (at = i; at > 0 && before(i, pool[at - 1]); at--) pool[at] = pool[at - 1];
    pool[at] = i;
  }
  while (count < wanted && size) {
    target = 1000 + count * rise;
    /* The puzzles below the target, which only rises, are the first `above` of the pool. */
    while (above < size && train.rating[pool[above]] < target) above++;
    /* The closest ones are a run of neighbours around the target. */
    from = above;
    to = above;
    while (to - from < (size < RUN_POOL ? size : RUN_POOL)) {
      if (to == size || (from > 0 && target - train.rating[pool[from - 1]] <= train.rating[pool[to]] - target)) from--;
      else to++;
    }
    at = (uint16_t)(from + step(&state) % (uint32_t)(to - from));
    sequence[count++] = pool[at];
    memmove(&pool[at], &pool[at + 1], (size_t)(size - at - 1) * sizeof pool[0]);
    size--;
    if (at < above) above--;
  }
  *puzzles = sequence;
  return count;
}

uint8_t lg_storm_bonus(uint16_t combo) {
  if (combo == 5) return 3;
  if (combo == 12) return 5;
  if (combo == 20) return 7;
  return combo >= 30 && combo % 10 == 0 ? 10 : 0;
}

void lg_training_record(uint8_t kind, uint16_t score, uint32_t today) {
  records *best = &train.best[kind];
  uint8_t oldest = 0;
  uint8_t i;
  if (score > best->ever) best->ever = score;
  for (i = 0; i < DAYS_KEPT; i++) {
    if (best->day[i] == today) {
      if (score > best->score[i]) best->score[i] = score;
      return;
    }
    if (best->day[i] < best->day[oldest]) oldest = i;
  }
  best->day[oldest] = today;
  best->score[oldest] = score;
}

void lg_training_records(uint8_t kind, uint32_t today, uint16_t *of_today, uint16_t *of_week, uint16_t *ever) {
  const records *best = &train.best[kind];
  uint8_t i;
  *of_today = 0;
  *of_week = 0;
  *ever = best->ever;
  for (i = 0; i < DAYS_KEPT; i++) {
    if (!best->day[i] || best->day[i] > today || today - best->day[i] >= DAYS_KEPT) continue;
    if (best->day[i] == today) *of_today = best->score[i];
    if (best->score[i] > *of_week) *of_week = best->score[i];
  }
}

void lg_training_streak_keep(const lg_streak *streak) { memcpy(&train.streak, streak, sizeof train.streak); }
void lg_training_streak_kept(lg_streak *streak) { memcpy(streak, &train.streak, sizeof *streak); }

/* Keeping */

#define KEPT_FORM 1
#define KEPT_FIXED 142

static uint8_t *put16(uint8_t *out, uint16_t value) {
  out[0] = (uint8_t)value;
  out[1] = (uint8_t)(value >> 8);
  return out + 2;
}

static uint8_t *put32(uint8_t *out, uint32_t value) {
  out = put16(out, (uint16_t)value);
  return put16(out, (uint16_t)(value >> 16));
}

static uint8_t *put_number(uint8_t *out, double value) {
  memcpy(out, &value, sizeof value);
  return out + sizeof value;
}

static uint16_t get16(const uint8_t *in) { return (uint16_t)(in[0] | (in[1] << 8)); }
static uint32_t get32(const uint8_t *in) { return get16(in) | ((uint32_t)get16(in + 2) << 16); }

static double get_number(const uint8_t *in) {
  double value;
  memcpy(&value, in, sizeof value);
  return value;
}

uint16_t lg_training_keep(uint8_t *out) {
  uint8_t *at = out;
  uint8_t *count;
  uint16_t tried = 0;
  uint16_t i;
  uint8_t kind;
  *at++ = KEPT_FORM;
  at = put_number(at, train.player);
  at = put_number(at, train.deviation);
  at = put_number(at, train.volatility);
  at = put32(at, train.tries);
  at = put32(at, train.last_day);
  at = put16(at, train.days_row);
  at = put16(at, train.days_best);
  *at++ = train.week;
  for (kind = 0; kind < LG_RUNS; kind++) {
    at = put16(at, train.best[kind].ever);
    for (i = 0; i < DAYS_KEPT; i++) {
      at = put32(at, train.best[kind].day[i]);
      at = put16(at, train.best[kind].score[i]);
    }
  }
  *at++ = train.streak.on;
  at = put32(at, train.streak.seed);
  at = put16(at, train.streak.at);
  at = put16(at, train.streak.score);
  *at++ = train.streak.skipped;
  at = put32(at, train.set);
  count = at;
  at += 2;
  for (i = 0; i < train.count; i++) {
    if (!train.state[i]) continue;
    at = put32(at, train.id[i]);
    *at++ = train.state[i];
    tried++;
  }
  put16(count, tried);
  return (uint16_t)(at - out);
}

/* The puzzle of a name, or the count of puzzles when this game has none by it. */
static uint16_t named(uint32_t id) {
  uint16_t low = 0;
  uint16_t high = train.count;
  uint16_t middle;
  while (low < high) {
    middle = (uint16_t)((low + high) / 2);
    if (train.id[train.by_id[middle]] < id) low = (uint16_t)(middle + 1);
    else high = middle;
  }
  return low < train.count && train.id[train.by_id[low]] == id ? train.by_id[low] : train.count;
}

void lg_training_restore(const uint8_t *in, uint16_t size) {
  const uint8_t *at = in + 1;
  double player;
  double deviation;
  double volatility;
  uint16_t tried;
  uint16_t i;
  uint16_t index;
  uint8_t kind;
  if (size < KEPT_FIXED || in[0] != KEPT_FORM) return;
  player = get_number(at);
  deviation = get_number(at + 8);
  volatility = get_number(at + 16);
  /* Numbers no rating has, as a damaged file may bring, leave the rating as new. */
  if (player >= 0 && player <= 4000 && deviation >= 45 && deviation <= 350 && volatility > 0.0001 && volatility < 1) {
    train.player = player;
    train.deviation = deviation;
    train.volatility = volatility;
    train.tries = get32(at + 24);
  }
  at += 28;
  train.last_day = get32(at);
  train.days_row = get16(at + 4);
  train.days_best = get16(at + 6);
  train.week = at[8] & 0x7F;
  if (train.days_row > train.days_best) train.days_best = train.days_row;
  at += 9;
  for (kind = 0; kind < LG_RUNS; kind++) {
    train.best[kind].ever = get16(at);
    at += 2;
    for (i = 0; i < DAYS_KEPT; i++) {
      train.best[kind].day[i] = get32(at);
      train.best[kind].score[i] = get16(at + 4);
      at += 6;
    }
  }
  train.streak.on = at[0] == 1;
  train.streak.seed = get32(at + 1);
  train.streak.at = get16(at + 5);
  train.streak.score = get16(at + 7);
  train.streak.skipped = at[9] == 1;
  /* A Streak made from other puzzles than these cannot be taken up. */
  if (get32(at + 10) != train.set || train.streak.at >= train.count) train.streak.on = false;
  at += 14;
  tried = get16(at);
  at += 2;
  if (tried > (size - KEPT_FIXED) / 5) tried = (uint16_t)((size - KEPT_FIXED) / 5);
  for (i = 0; i < tried; i++, at += 5) {
    index = named(get32(at));
    if (index < train.count) train.state[index] = at[4] & (TRIED | SOLVED);
  }
}
