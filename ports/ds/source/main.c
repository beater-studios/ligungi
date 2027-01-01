/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * The Nintendo DS around the game: it reads the pen and the buttons, lets ui.c draw both screens in memory, and copies
 * them to the screens when they change.
 */
#include <nds.h>

#include "texts.h"
#include "ui.h"

/* What the emulator's test reads to know how far the game went (test/play.py). */
volatile uint32_t state_screen;
volatile uint32_t state_recorded;
volatile uint32_t state_outcome;
volatile uint32_t state_frames;
/* The longest the screens took to draw, in frames of the screen. */
volatile uint32_t state_slowest_draw;

static lg_color top_pixels[LG_SCREEN_WIDTH * LG_SCREEN_HEIGHT];
static lg_color bottom_pixels[LG_SCREEN_WIDTH * LG_SCREEN_HEIGHT];

static const struct {
  uint32_t button;
  uint8_t key;
} KEYS[] = {
    {KEY_UP, LG_KEY_UP}, {KEY_DOWN, LG_KEY_DOWN}, {KEY_LEFT, LG_KEY_LEFT},   {KEY_RIGHT, LG_KEY_RIGHT},   {KEY_A, LG_KEY_A}, {KEY_B, LG_KEY_B},
    {KEY_X, LG_KEY_X},   {KEY_Y, LG_KEY_Y},       {KEY_L, LG_KEY_L},         {KEY_R, LG_KEY_R},           {KEY_START, LG_KEY_START}, {KEY_SELECT, LG_KEY_SELECT},
};

static volatile uint32_t vblanks;

static void count_vblank(void) { vblanks++; }

int main(int argc, char **argv) {
  const lg_canvas top = {top_pixels};
  const lg_canvas bottom = {bottom_pixels};
  touchPosition pen;
  uint16_t *top_screen;
  uint16_t *bottom_screen;
  uint32_t down;
  uint32_t started;
  uint8_t dark = 16;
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
  /* The console knows Spanish and not Portuguese, which is chosen in the game. */
  lg_ui_start(PersonalData->language == 5 ? LG_SPANISH : LG_ENGLISH, (uint16_t)(PersonalData->rtcOffset ^ REG_VCOUNT));
  for (;;) {
    swiWaitForVBlank();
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
    }
    if (lg_ui_dark() != dark) {
      dark = lg_ui_dark();
      setBrightness(3, -dark);
    }
    state_screen = lg_ui_screen();
    state_recorded = lg_ui_play()->recorded;
    state_outcome = lg_ui_play()->game.outcome;
    state_frames++;
  }
}
