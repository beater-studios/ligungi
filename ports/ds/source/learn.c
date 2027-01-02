/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

#include "learn.h"

#include <string.h>

static struct {
  const char *lessons;
  const char *lessons_end;
  const char *practice;
  const char *practice_end;
  const char *texts;
  const char *texts_end;
  /* Where each exercise's row starts, a sum of its name, and the best stars it got. */
  uint16_t row[LG_EXERCISES_MAX];
  uint32_t name[LG_EXERCISES_MAX];
  uint8_t stars[LG_EXERCISES_MAX];
  uint8_t count;
  uint8_t first[LG_STAGES_MAX + 1];
  uint8_t stages;
  uint16_t practice_row[LG_PRACTICES_MAX];
  uint32_t practice_name[LG_PRACTICES_MAX];
  uint8_t practice_done[LG_PRACTICES_MAX];
  uint8_t practices;
  uint16_t coords[LG_COORDS_WAYS];
  bool toured;
} learn;

const char *const LG_ROLE_KEYS[LG_ROLES] = {"marshal", "general", "lieutenant", "major", "samurai", "lancer", "rider", "spy", "fortress", "soldier", "cannon", "archer", "musketeer", "tactician"};

/* FNV-1a. */
static uint32_t sum_of(const char *text, uint8_t length) {
  uint32_t sum = 2166136261u;
  uint8_t i;
  for (i = 0; i < length; i++) sum = (sum ^ (uint8_t)text[i]) * 16777619u;
  return sum;
}

void lg_learn_start(const char *lessons, const char *lessons_end, const char *practice, const char *practice_end, const char *texts, const char *texts_end) {
  lg_exercise exercise;
  lg_practice position;
  const char *row;
  const char *stage = 0;
  uint8_t stage_length = 0;
  memset(&learn, 0, sizeof learn);
  learn.lessons = lessons;
  learn.lessons_end = lessons_end;
  learn.practice = practice;
  learn.practice_end = practice_end;
  learn.texts = texts;
  learn.texts_end = texts_end;
  for (row = lg_rows_first(lessons, lessons_end); row && learn.count < LG_EXERCISES_MAX; row = lg_rows_next(row, lessons_end)) {
    if (row - lessons > 0xFFFF || !lg_exercise_open(&exercise, row, lessons_end)) continue;
    /* A stage is the exercises that follow one another with its name. */
    if (!stage || exercise.stage_length != stage_length || memcmp(exercise.stage, stage, stage_length) != 0) {
      if (learn.stages == LG_STAGES_MAX) break;
      learn.first[learn.stages++] = learn.count;
      stage = exercise.stage;
      stage_length = exercise.stage_length;
    }
    learn.row[learn.count] = (uint16_t)(row - lessons);
    learn.name[learn.count] = sum_of(exercise.id, exercise.id_length);
    learn.count++;
  }
  learn.first[learn.stages] = learn.count;
  for (row = lg_rows_first(practice, practice_end); row && learn.practices < LG_PRACTICES_MAX; row = lg_rows_next(row, practice_end)) {
    if (row - practice > 0xFFFF || !lg_practice_open(&position, row, practice_end)) continue;
    learn.practice_row[learn.practices] = (uint16_t)(row - practice);
    learn.practice_name[learn.practices] = sum_of(position.id, position.id_length);
    learn.practices++;
  }
}

uint8_t lg_learn_stages(void) { return learn.stages; }
uint8_t lg_learn_stage_first(uint8_t stage) { return stage < learn.stages ? learn.first[stage] : learn.count; }
uint8_t lg_learn_stage_size(uint8_t stage) { return stage < learn.stages ? (uint8_t)(learn.first[stage + 1] - learn.first[stage]) : 0; }
uint8_t lg_learn_exercises(void) { return learn.count; }

bool lg_learn_exercise(uint8_t index, lg_exercise *exercise) {
  return index < learn.count && lg_exercise_open(exercise, learn.lessons + learn.row[index], learn.lessons_end);
}

uint8_t lg_learn_stars(uint8_t index) { return index < learn.count ? learn.stars[index] : 0; }

uint16_t lg_learn_stage_stars(uint8_t stage) {
  uint16_t stars = 0;
  uint8_t i;
  for (i = lg_learn_stage_first(stage); stage < learn.stages && i < learn.first[stage + 1]; i++) stars = (uint16_t)(stars + learn.stars[i]);
  return stars;
}

void lg_learn_record(uint8_t index, uint8_t stars) {
  if (index < learn.count && stars <= LG_STARS_MAX && stars > learn.stars[index]) learn.stars[index] = stars;
}

uint8_t lg_learn_resume(uint8_t stage) {
  uint8_t i;
  if (stage >= learn.stages) return 0;
  for (i = learn.first[stage]; i < learn.first[stage + 1]; i++) {
    if (learn.stars[i] < LG_STARS_MAX) return i;
  }
  return learn.first[stage];
}

uint8_t lg_learn_practices(void) { return learn.practices; }

bool lg_learn_practice(uint8_t index, lg_practice *practice) {
  return index < learn.practices && lg_practice_open(practice, learn.practice + learn.practice_row[index], learn.practice_end);
}

uint8_t lg_learn_practice_done(uint8_t index) { return index < learn.practices ? learn.practice_done[index] : 0; }

void lg_learn_practice_record(uint8_t index, uint8_t moves) {
  if (index < learn.practices && moves && (!learn.practice_done[index] || moves < learn.practice_done[index])) learn.practice_done[index] = moves;
}

uint16_t lg_learn_coords_best(uint8_t way) { return way < LG_COORDS_WAYS ? learn.coords[way] : 0; }

bool lg_learn_coords_record(uint8_t way, uint16_t score) {
  if (way >= LG_COORDS_WAYS || score <= learn.coords[way]) return false;
  learn.coords[way] = score;
  return true;
}

bool lg_learn_toured(void) { return learn.toured; }
void lg_learn_tour_done(void) { learn.toured = true; }

uint16_t lg_learn_text(const char *key, uint8_t language, char *out, uint16_t capacity) {
  const char *column[4];
  const char *stop[4];
  const char *row = capacity ? lg_rows_find(learn.texts, learn.texts_end, key) : 0;
  const char *at;
  uint16_t length = 0;
  if (capacity) out[0] = 0;
  if (!row || language > 2 || lg_row_columns(row, learn.texts_end, column, stop, 4) != 4) return 0;
  /* A line break is written \n in the file, and a backslash \\. */
  for (at = column[language + 1]; at < stop[language + 1] && length + 1 < capacity; at++) {
    if (*at == '\\' && at + 1 < stop[language + 1]) {
      at++;
      out[length++] = *at == 'n' ? '\n' : *at;
    } else {
      out[length++] = *at;
    }
  }
  out[length] = 0;
  return length;
}

uint16_t lg_learn_text_of(const char *before, const char *name, uint8_t name_length, const char *after, uint8_t language, char *out, uint16_t capacity) {
  char key[96];
  size_t before_length = strlen(before);
  size_t after_length = strlen(after);
  if (capacity) out[0] = 0;
  if (before_length + name_length + after_length >= sizeof key) return 0;
  memcpy(key, before, before_length);
  memcpy(key + before_length, name, name_length);
  memcpy(key + before_length + name_length, after, after_length + 1);
  return lg_learn_text(key, language, out, capacity);
}

/* Keeping */

#define KEPT_FORM 1

static uint8_t *put16(uint8_t *out, uint16_t value) {
  out[0] = (uint8_t)value;
  out[1] = (uint8_t)(value >> 8);
  return out + 2;
}

static uint8_t *put32(uint8_t *out, uint32_t value) {
  out = put16(out, (uint16_t)value);
  return put16(out, (uint16_t)(value >> 16));
}

static uint16_t get16(const uint8_t *in) { return (uint16_t)(in[0] | (in[1] << 8)); }
static uint32_t get32(const uint8_t *in) { return get16(in) | ((uint32_t)get16(in + 2) << 16); }

/* The form, the best rounds of the coordinates and the tour, then what was done: how many, each a name and a number. */
#define KEPT_FIXED (1 + 2 * LG_COORDS_WAYS + 1 + 2)

static uint8_t *put_done(uint8_t *out, const uint32_t *name, const uint8_t *value, uint8_t count) {
  uint8_t *many = out++;
  uint8_t i;
  *many = 0;
  for (i = 0; i < count; i++) {
    if (!value[i]) continue;
    out = put32(out, name[i]);
    *out++ = value[i];
    (*many)++;
  }
  return out;
}

uint16_t lg_learn_keep(uint8_t *out) {
  uint8_t *at = out;
  uint8_t way;
  *at++ = KEPT_FORM;
  for (way = 0; way < LG_COORDS_WAYS; way++) at = put16(at, learn.coords[way]);
  *at++ = learn.toured ? 1 : 0;
  at = put_done(at, learn.name, learn.stars, learn.count);
  at = put_done(at, learn.practice_name, learn.practice_done, learn.practices);
  return (uint16_t)(at - out);
}

void lg_learn_restore(const uint8_t *in, uint16_t size) {
  const uint8_t *at = in + 1;
  const uint8_t *end = in + size;
  uint32_t name;
  uint8_t way;
  uint8_t many;
  uint8_t i;
  uint8_t index;
  if (size < KEPT_FIXED || in[0] != KEPT_FORM) return;
  for (way = 0; way < LG_COORDS_WAYS; way++, at += 2) learn.coords[way] = get16(at);
  learn.toured = *at++ == 1;
  many = *at++;
  for (i = 0; i < many && end - at >= 5; i++, at += 5) {
    name = get32(at);
    for (index = 0; index < learn.count && learn.name[index] != name; index++) {}
    if (index < learn.count && at[4] <= LG_STARS_MAX) learn.stars[index] = at[4];
  }
  if (i < many || at == end) return;
  many = *at++;
  for (i = 0; i < many && end - at >= 5; i++, at += 5) {
    name = get32(at);
    for (index = 0; index < learn.practices && learn.practice_name[index] != name; index++) {}
    if (index < learn.practices) learn.practice_done[index] = at[4];
  }
}
