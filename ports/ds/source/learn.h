/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * What the player learns from, with no screen: the site's lessons by stage, its practice positions and its texts, as
 * the files of ../../content have them, and what the player did with them, which the site keeps for an account and
 * this keeps for the one player of the console.
 *
 * It knows nothing of the console: it is given the text of lessons.tsv, practice.tsv and texts.tsv.
 */
#ifndef LIGUNGI_LEARN_H
#define LIGUNGI_LEARN_H

#include <stdbool.h>
#include <stdint.h>

#include "../../core/ligungi_lesson.h"

/* The most the files may have. */
#define LG_EXERCISES_MAX 128
#define LG_STAGES_MAX 16
#define LG_PRACTICES_MAX 32
/* The longest text of the site a screen shows at once, with the 0 that ends it. */
#define LG_TEXT_MAX 1024

/* The pieces by the names the site's texts are kept under, in the order of the roles: `learn.notes.marshal`. */
extern const char *const LG_ROLE_KEYS[LG_ROLES];

/* Reads the files, whose texts stay where they are, and starts with nothing done. */
void lg_learn_start(const char *lessons, const char *lessons_end, const char *practice, const char *practice_end, const char *texts, const char *texts_end);

/* The stages in the site's order, each a run of exercises: where it starts among all of them and how many it has. */
uint8_t lg_learn_stages(void);
uint8_t lg_learn_stage_first(uint8_t stage);
uint8_t lg_learn_stage_size(uint8_t stage);
uint8_t lg_learn_exercises(void);
bool lg_learn_exercise(uint8_t index, lg_exercise *exercise);
/* The best stars of an exercise, none while it was never done, and those of a stage together. A result keeps the best. */
uint8_t lg_learn_stars(uint8_t index);
uint16_t lg_learn_stage_stars(uint8_t stage);
void lg_learn_record(uint8_t index, uint8_t stars);
/* Where a stage is taken up: its first exercise without three stars, or its first. */
uint8_t lg_learn_resume(uint8_t stage);

uint8_t lg_learn_practices(void);
bool lg_learn_practice(uint8_t index, lg_practice *practice);
/* The fewest moves a practice position was done in, or 0 while it never was. */
uint8_t lg_learn_practice_done(uint8_t index);
void lg_learn_practice_record(uint8_t index, uint8_t moves);

/* The best rounds of the coordinates, by what a round asks: to find the square named, or to name the one lit. */
enum { LG_COORDS_FIND, LG_COORDS_NAME, LG_COORDS_WAYS };
uint16_t lg_learn_coords_best(uint8_t way);
/* A finished round: it says whether it is the new best. */
bool lg_learn_coords_record(uint8_t way, uint16_t score);

/* Whether the tour of the game's own screens was gone through. */
bool lg_learn_toured(void);
void lg_learn_tour_done(void);

/*
 * A text of the site by its key, in a language (0 English, 1 Portuguese, 2 Spanish), written to `out` with a 0 after
 * it and its line breaks as line feeds. Returns how many bytes it has, 0 when there is no such text.
 */
uint16_t lg_learn_text(const char *key, uint8_t language, char *out, uint16_t capacity);
/* The same for a key made of what comes before a name, the name and what comes after: `lessons.stages.` `pieces` `.title`. */
uint16_t lg_learn_text_of(const char *before, const char *name, uint8_t name_length, const char *after, uint8_t language, char *out, uint16_t capacity);

/*
 * What is kept for another day, as bytes: at most LG_LEARN_KEPT_MAX of them. Exercises and positions are kept by a
 * sum of their names, so they are still the right ones when a later game has others.
 */
#define LG_LEARN_KEPT_MAX (16 + 5 * (LG_EXERCISES_MAX + LG_PRACTICES_MAX))
uint16_t lg_learn_keep(uint8_t *out);
void lg_learn_restore(const uint8_t *in, uint16_t size);

#endif
