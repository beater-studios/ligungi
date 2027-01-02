/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * The Nintendo DS around the game: it reads the pen and the buttons, lets ui.c draw both screens in memory and copies
 * them to the screens when they change, plays the sound ui.c asks for, and keeps what ui.c wants kept in a file on the
 * memory card, beside the ROM: the SD card of a DSi, or the card of whatever started the game on a DS.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#include <fat.h>
#include <nds.h>

#include "learn.h"
#include "lessons_tsv.h"
#include "practice_tsv.h"
#include "puzzles_tsv.h"
#include "sounds.h"
#include "store.h"
#include "texts.h"
#include "texts_tsv.h"
#include "training.h"
#include "ui.h"

#define FILE_NAME "ligungi.dat"
/* The positions a move of levels 4 and 5 looks at on a DS. */
#define LEVEL_4_POSITIONS 3000
#define LEVEL_5_POSITIONS 10000

/* What the emulator's test reads to know how far the game went (test/play.py). */
volatile uint32_t state_screen;
volatile uint32_t state_recorded;
volatile uint32_t state_outcome;
volatile uint32_t state_frames;
/* The longest the screens took to draw, in frames of the screen. */
volatile uint32_t state_slowest_draw;
/*
 * Whether there is a card to keep on, how many times there was something new to keep, how many of those were written
 * to the card, and how many sounds played.
 */
volatile uint32_t state_card;
volatile uint32_t state_kept;
volatile uint32_t state_written;
volatile uint32_t state_sounds;
/* How many puzzles the game has. */
volatile uint32_t state_puzzles;
/* How many exercises the lessons have, and how many moves were made in the one on the screen. */
volatile uint32_t state_exercises;
volatile uint32_t state_lesson_moves;

static lg_color top_pixels[LG_SCREEN_WIDTH * LG_SCREEN_HEIGHT];
static lg_color bottom_pixels[LG_SCREEN_WIDTH * LG_SCREEN_HEIGHT];

static const struct {
  uint32_t button;
  uint8_t key;
} KEYS[] = {
    {KEY_UP, LG_KEY_UP}, {KEY_DOWN, LG_KEY_DOWN}, {KEY_LEFT, LG_KEY_LEFT},   {KEY_RIGHT, LG_KEY_RIGHT},   {KEY_A, LG_KEY_A}, {KEY_B, LG_KEY_B},
    {KEY_X, LG_KEY_X},   {KEY_Y, LG_KEY_Y},       {KEY_L, LG_KEY_L},         {KEY_R, LG_KEY_R},           {KEY_START, LG_KEY_START}, {KEY_SELECT, LG_KEY_SELECT},
};

static const lg_sound *const SOUND_SETS[LG_SOUND_SETS] = {LG_SOUNDS_SFX, LG_SOUNDS_PIANO, LG_SOUNDS_FUTURISTIC, LG_SOUNDS_NES};

/* The file as it is on the card, and what goes into it next. */
static uint8_t file_bytes[LG_STORE_SIZE];
static uint8_t kept[LG_STORE_ROOM];
static bool card;
/* Whether the file has its whole size, which it is given the first time it is written. */
static bool file_whole;

/*
 * The file goes a sector of the card at a time, through a buffer of its own: asked for all at once into the game's
 * memory, it came back empty from an emulated card.
 */
static uint8_t sector[512];

static uint32_t read_sectors(FILE *file, uint8_t *to, uint32_t size) {
  uint32_t done = 0;
  size_t now;
  while (done < size) {
    now = fread(sector, 1, size - done < sizeof sector ? size - done : sizeof sector, file);
    if (!now) break;
    memcpy(to + done, sector, now);
    done += now;
  }
  return done;
}

static bool write_sectors(FILE *file, const uint8_t *from, uint32_t size) {
  uint32_t done = 0;
  size_t now;
  while (done < size) {
    now = size - done < sizeof sector ? size - done : sizeof sector;
    memcpy(sector, from + done, now);
    if (fwrite(sector, 1, now, file) != now) return false;
    done += now;
  }
  return true;
}

static void read_file(void) {
  FILE *file;
  char *folder;
  card = fatInitDefault();
  if (!card) return;
  folder = fatGetDefaultCwd();
  if (folder) {
    chdir(folder);
    free(folder);
  }
  file = fopen(FILE_NAME, "rb");
  if (!file) return;
  file_whole = read_sectors(file, file_bytes, sizeof file_bytes) == sizeof file_bytes;
  fclose(file);
}

/*
 * Only the copy that changed is written, so the other one stays whole whatever happens meanwhile. A file that is not
 * there yet, or is short, is written whole, over what it has and never emptied first.
 */
static bool write_file(uint16_t offset, uint16_t length) {
  FILE *file = fopen(FILE_NAME, "r+b");
  bool written;
  if (!file && !file_whole) file = fopen(FILE_NAME, "wb");
  if (!file) return false;
  if (file_whole) written = fseek(file, offset, SEEK_SET) == 0 && write_sectors(file, file_bytes + offset, length);
  else written = write_sectors(file, file_bytes, sizeof file_bytes);
  written = fclose(file) == 0 && written;
  if (!file_whole) file_whole = written;
  return written;
}

/* The day by the console's clock, which the puzzle of the day and the records of a day go by. */
static void tell_day(void) {
  time_t now = time(NULL);
  const struct tm *day = localtime(&now);
  if (day) lg_ui_day((uint16_t)(day->tm_year + 1900), (uint8_t)(day->tm_mon + 1), (uint8_t)day->tm_mday);
}

static volatile uint32_t vblanks;

static void count_vblank(void) { vblanks++; }

int main(int argc, char **argv) {
  const lg_canvas top = {top_pixels};
  const lg_canvas bottom = {bottom_pixels};
  touchPosition pen;
  uint16_t *top_screen;
  uint16_t *bottom_screen;
  const lg_sound *sound;
  const uint8_t *found = 0;
  uint32_t down;
  uint32_t started;
  uint16_t size;
  uint16_t offset;
  uint16_t length;
  uint8_t dark = 16;
  uint8_t set;
  uint8_t i;
  (void)argc;
  (void)argv;

  videoSetMode(MODE_5_2D);
  videoSetModeSub(MODE_5_2D);
  vramSetBankA(VRAM_A_MAIN_BG);
  vramSetBankC(VRAM_C_SUB_BG);
  top_screen = bgGetGfxPtr(bgInit(3, BgType_Bmp16, BgSize_B16_256x256, 0, 0));
  bottom_screen = bgGetGfxPtr(bgInitSub(3, BgType_Bmp16, BgSize_B16_256x256, 0, 0));
  lcdMainOnTop();
  irqSet(IRQ_VBLANK, count_vblank);
  keysSetRepeat(24, 6);

  setBrightness(3, -16);
  soundEnable();
  read_file();
  state_card = card;
  size = lg_store_read(file_bytes, &found);
  lg_ui_puzzles((const char *)puzzles_tsv, (const char *)puzzles_tsv + puzzles_tsv_size);
  lg_ui_content((const char *)lessons_tsv, (const char *)lessons_tsv + lessons_tsv_size, (const char *)practice_tsv, (const char *)practice_tsv + practice_tsv_size, (const char *)texts_tsv,
                (const char *)texts_tsv + texts_tsv_size);
  /*
   * The console looks at some 1,900 positions a second (test/computer.c measures it): the two stronger levels get
   * what that makes of about 2 and 6 seconds, thought through a little every frame.
   */
  lg_play_thinking(4, LEVEL_4_POSITIONS);
  lg_play_thinking(5, LEVEL_5_POSITIONS);
  lg_ui_thinking(28);
  /*
   * A DSi runs its processor at twice the speed, and starts a game like this one that way; it is asked for all the
   * same. A setting then says what the stronger levels make of it.
   */
  if (isDSiMode()) {
    setCpuClock(true);
    lg_ui_fast(LEVEL_4_POSITIONS, LEVEL_5_POSITIONS);
  }
  /* The console knows Spanish and not Portuguese, which is chosen in the game. */
  lg_ui_start(PersonalData->language == 5 ? LG_SPANISH : LG_ENGLISH, (uint16_t)(PersonalData->rtcOffset ^ REG_VCOUNT), found, size, card);
  tell_day();
  state_puzzles = lg_training_count();
  state_exercises = lg_learn_exercises();
  for (;;) {
    swiWaitForVBlank();
    if (state_frames % 64 == 0) tell_day();
    scanKeys();
    down = keysDown();
    if (down & KEY_TOUCH) {
      touchRead(&pen);
      lg_ui_touch((int16_t)pen.px, (int16_t)pen.py);
    }
    /* Holding a direction keeps the cursor moving. */
    down |= keysDownRepeat() & (KEY_UP | KEY_DOWN | KEY_LEFT | KEY_RIGHT);
    for (i = 0; i < sizeof KEYS / sizeof KEYS[0]; i++) {
      if (down & KEYS[i].button) lg_ui_key(KEYS[i].key);
    }
    if (lg_ui_frame()) {
      started = vblanks;
      lg_ui_draw(&top, &bottom);
      dmaCopy(top_pixels, top_screen, sizeof top_pixels);
      dmaCopy(bottom_pixels, bottom_screen, sizeof bottom_pixels);
      if (vblanks - started > state_slowest_draw) state_slowest_draw = vblanks - started;
      /* After the screens, so a slow card never holds back what the player sees. */
      size = lg_ui_keep(kept);
      if (size) {
        state_kept++;
        if (card) {
          lg_store_write(file_bytes, kept, size, &offset, &length);
          if (write_file(offset, length)) state_written++;
        }
      }
    }
    i = lg_ui_sound(&set);
    if (i) {
      sound = &SOUND_SETS[set][i - 1];
      soundPlaySample(sound->data, sound->form == LG_SOUND_ADPCM ? SoundFormat_ADPCM : SoundFormat_8Bit, sound->size, sound->rate, 127, 64, false, 0);
      state_sounds++;
    }
    if (lg_ui_dark() != dark) {
      dark = lg_ui_dark();
      setBrightness(3, -dark);
    }
    state_screen = lg_ui_screen();
    state_recorded = lg_ui_play()->recorded;
    state_lesson_moves = lg_ui_lesson()->moves;
    state_outcome = lg_ui_play()->game.outcome;
    state_frames++;
  }
}
