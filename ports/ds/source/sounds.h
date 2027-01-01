/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * The site's four sound sets, by Enigmahack, as the console's sound hardware plays them, which tools/sounds.py writes
 * from the site's files: IMA ADPCM, or plain 8 bits a sample for the sounds ADPCM does not follow well. Each set has
 * its sounds in the order of ui.h, from LG_SOUND_MOVE.
 */
#ifndef LIGUNGI_SOUNDS_H
#define LIGUNGI_SOUNDS_H

#include <stdint.h>

typedef struct {
  const uint32_t *data;
  /* In bytes. */
  uint32_t size;
  /* Samples a second. */
  uint16_t rate;
  uint8_t form;
} lg_sound;

enum { LG_SOUND_ADPCM, LG_SOUND_PLAIN };

extern const lg_sound LG_SOUNDS_SFX[];
extern const lg_sound LG_SOUNDS_PIANO[];
extern const lg_sound LG_SOUNDS_FUTURISTIC[];
extern const lg_sound LG_SOUNDS_NES[];

#endif
