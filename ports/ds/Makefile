# SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
# SPDX-License-Identifier: AGPL-3.0-or-later

# ligungi for the Nintendo DS and DSi, built with BlocksDS (https://blocksds.skylyrac.net):
#
#   make            builds the game, build/ligungi.nds
#   make check      plays the game on this computer, with no console and no SDK
#   make test       that, then builds the test ROMs too and runs all three in an emulator
#   make dist       the game as it is published, in build/dist/ligungi-ds: the ROM, a README and the licenses
#   make dsi        runs the ROMs as a DSi, by hand, with a DSi's own files: DSI=/folder EMULATOR=/its/core (test/dsi.py)
#
# It needs BlocksDS installed (BLOCKSDS and WONDERFUL_TOOLCHAIN say where, when not in /opt), a C compiler for the
# packer of the vectors, and for the tests Python with py-desmume (PYTHON=/path/to/python when it is not the one on the
# path).

BLOCKSDS ?= /opt/blocksds/core
WONDERFUL_TOOLCHAIN ?= /opt/wonderful
# The compiler's specs file reads where the SDK is from the environment.
export BLOCKSDS

ARM = $(WONDERFUL_TOOLCHAIN)/toolchain/gcc-arm-none-eabi/bin/arm-none-eabi-
NDSTOOL = $(BLOCKSDS)/tools/ndstool/ndstool
BIN2C = $(BLOCKSDS)/tools/bin2c/bin2c
PYTHON ?= python3
CORE = ../core
VECTORS = ../conformance
CONTENT = ../content
BUILD ?= build
# What the game says of itself: the project's one version, the site's, and where the source of this build is, which
# a fork changes to its own (SOURCE=example.org/source).
VERSION := $(shell sed -n 's/^  "version": "\(.*\)",$$/\1/p' ../../package.json)
SOURCE ?= github.com/beater-studios/ligungi
# A console with this much memory keeps twice the moves the core does by itself, to take back and to keep for later.
RECORD = 1024
DEFINES = -DLG_VERSION='"$(VERSION)"' -DLG_SOURCE='"$(SOURCE)"' -DLG_PLAY_RECORD=$(RECORD)

ARCH = -mthumb -mcpu=arm946e-s+nofp
SPECS = -specs=$(BLOCKSDS)/sys/crts/ds_arm9.specs
CFLAGS = -O2 -Wall -Wextra $(ARCH) -ffunction-sections -fdata-sections $(SPECS) -D__NDS__ -D__BLOCKSDS__ -DARM9 \
	$(DEFINES) -I$(BLOCKSDS)/libs/libnds/include -I$(BUILD)
LDFLAGS = $(ARCH) -L$(BLOCKSDS)/libs/libnds/lib -Wl,--start-group -lnds9 -lc -lm -Wl,--end-group $(SPECS)
# The second processor runs the SDK's smallest program for it, which plays the sounds: the game uses no network yet.
ARM7 = $(BLOCKSDS)/sys/arm7/main_core/arm7_minimal.elf

RULES = ligungi ligungi_ai ligungi_search ligungi_analysis ligungi_play ligungi_content ligungi_puzzle ligungi_lesson
GAME = main ui ui_learn ui_analysis canvas texts store training learn glyphs_latin glyphs_kanji glyphs_pieces glyphs_shapes sounds_sfx sounds_piano sounds_futuristic sounds_nes
HEADERS = $(wildcard $(CORE)/*.h $(CORE)/test/*.h source/*.h) ../../package.json

.PHONY: all roms check test run dsi dist clean

# A ROM whose last step failed is not left behind to pass for a built one.
.DELETE_ON_ERROR:

all: $(BUILD)/ligungi.nds

roms: $(BUILD)/ligungi.nds $(BUILD)/conformance.nds $(BUILD)/computer.nds

# The game played on this computer, by touches and buttons, with no console: the screens are drawn in memory.
check: $(BUILD)/training $(BUILD)/screens $(BUILD)/screens-long
	$(BUILD)/training $(CONTENT)/puzzles.tsv
	$(BUILD)/screens $(CONTENT)
	$(BUILD)/screens-long $(CONTENT)

test: check roms
	$(MAKE) run

# The ROMs as they are, run in the emulator: for where they were built elsewhere, as the workflow does in a container.
run:
	$(PYTHON) test/run.py $(BUILD)/conformance.nds
	$(PYTHON) test/run.py $(BUILD)/computer.nds
	$(PYTHON) test/play.py $(BUILD)/ligungi.nds

# As a DSi, which only another emulator imitates, and only with files of a real one that no workflow can have: it is
# run by hand (test/dsi.py says with what).
dsi:
	$(PYTHON) test/dsi.py "$(DSI)" "$(EMULATOR)" $(BUILD)

# The rules and the computer are where the processor's time goes: they are built as its full instructions and not
# as the short ones of the rest, which are smaller and slower.
$(BUILD)/core/%.o: $(CORE)/%.c $(HEADERS) Makefile
	mkdir -p $(@D)
	$(ARM)gcc $(CFLAGS) -marm -c -o $@ $<

$(BUILD)/game/%.o: source/%.c $(HEADERS) Makefile
	mkdir -p $(@D)
	$(ARM)gcc $(CFLAGS) -c -o $@ $<

# The drawing goes pixel by pixel, which the processor's longer instructions do faster.
$(BUILD)/game/canvas.o: source/canvas.c $(HEADERS) Makefile
	mkdir -p $(@D)
	$(ARM)gcc $(CFLAGS) -marm -O3 -c -o $@ $<

$(BUILD)/test/%.o: test/%.c $(HEADERS) $(BUILD)/vectors_bin.h Makefile
	mkdir -p $(@D)
	$(ARM)gcc $(CFLAGS) -c -o $@ $<

# The packer runs on this computer, built by its own compiler. Its warnings are looked at where ../core is tested.
$(BUILD)/pack: $(CORE)/test/pack.c $(CORE)/test/packed.h $(CORE)/ligungi.h
	mkdir -p $(BUILD)
	$(CC) -std=c99 -O2 -o $@ $(CORE)/test/pack.c

# The sounds are only played by the console.
HOST = $(CORE)/ligungi.c $(CORE)/ligungi_ai.c $(CORE)/ligungi_search.c $(CORE)/ligungi_analysis.c $(CORE)/ligungi_play.c $(CORE)/ligungi_content.c $(CORE)/ligungi_puzzle.c $(CORE)/ligungi_lesson.c $(filter-out source/main.c source/sounds_%.c,$(wildcard source/*.c)) test/screens.c

# The same game with room for few moves, so that every game of the test outgrows it, as a very long one would.
$(BUILD)/screens-long: RECORD = 48

$(BUILD)/screens $(BUILD)/screens-long: $(HOST) $(HEADERS) Makefile
	mkdir -p $(BUILD)
	$(CC) -std=c99 -O1 -g -Wall -Wextra -fsanitize=address,undefined -fno-sanitize-recover=all $(DEFINES) -o $@ $(HOST) -lm

# The puzzles as the console runs them, with no screen, against what the site does.
$(BUILD)/training: $(CORE)/ligungi.c $(CORE)/ligungi_content.c $(CORE)/ligungi_puzzle.c source/training.c test/training.c $(HEADERS) Makefile
	mkdir -p $(BUILD)
	$(CC) -std=c99 -O1 -g -Wall -Wextra -fsanitize=address,undefined -fno-sanitize-recover=all -o $@ $(CORE)/ligungi.c $(CORE)/ligungi_content.c $(CORE)/ligungi_puzzle.c source/training.c test/training.c -lm

$(BUILD)/vectors.bin: $(BUILD)/pack $(wildcard $(VECTORS)/*/*.tsv)
	$(BUILD)/pack $(VECTORS) $@

# One run of the SDK's tool writes the pack as C and its header: the first hangs on the second, so it runs once.
$(BUILD)/vectors_bin.h: $(BUILD)/vectors.bin
	$(BIN2C) $< $(BUILD)

$(BUILD)/vectors_bin.c: $(BUILD)/vectors_bin.h ;

$(BUILD)/test/vectors_bin.o: $(BUILD)/vectors_bin.c Makefile
	mkdir -p $(@D)
	$(ARM)gcc $(CFLAGS) -c -o $@ $<

# The site's puzzles, lessons, practice positions and texts go into the ROM as the files they are, by the same tool.
CARRIED = puzzles lessons practice texts

$(BUILD)/%_tsv.h: $(CONTENT)/%.tsv
	mkdir -p $(BUILD)
	$(BIN2C) $< $(BUILD)

$(BUILD)/%_tsv.c: $(BUILD)/%_tsv.h ;

$(BUILD)/game/%_tsv.o: $(BUILD)/%_tsv.c Makefile
	mkdir -p $(@D)
	$(ARM)gcc $(CFLAGS) -c -o $@ $<

$(BUILD)/game/main.o: $(CARRIED:%=$(BUILD)/%_tsv.h)

$(BUILD)/ligungi.elf: $(RULES:%=$(BUILD)/core/%.o) $(GAME:%=$(BUILD)/game/%.o) $(CARRIED:%=$(BUILD)/game/%_tsv.o)
$(BUILD)/conformance.elf: $(BUILD)/core/ligungi.o $(BUILD)/core/test/packed.o $(BUILD)/test/conformance.o $(BUILD)/test/vectors_bin.o
$(BUILD)/computer.elf: $(BUILD)/core/ligungi.o $(BUILD)/core/ligungi_ai.o $(BUILD)/core/ligungi_search.o $(BUILD)/core/ligungi_analysis.o $(BUILD)/test/computer.o

# The symbols go beside each ROM, so the tests know where in memory to look.
$(BUILD)/%.elf:
	$(ARM)gcc -o $@ $^ $(LDFLAGS)
	$(ARM)nm $@ > $(BUILD)/$*.sym

# The second line of the title the console's menu shows: the game's own, and the name of a test ROM.
SUBTITLE = $*
$(BUILD)/ligungi.nds: SUBTITLE = Gungi, official 2022 rules
# What the ROM's header names it: the game by the project's name, with the code homebrew goes by (####) and 00 for
# its maker, since a code of either kind is the console maker's to give; a test ROM keeps what the tool writes. The
# number signs are escaped for make, which would take them for a comment.
HEADER =
$(BUILD)/ligungi.nds: HEADER = -g "\#\#\#\#" 00 LIGUNGI

$(BUILD)/%.nds: $(BUILD)/%.elf icon.png
	$(NDSTOOL) -c $@ -7 $(ARM7) -9 $< -b icon.png "ligungi;$(SUBTITLE);Beater Studios" $(HEADER)

# The game as a release carries it (scripts/release.ts zips this folder): the ROM, what to do with it, and the licenses
# of the game, of its letters and of the SDK it is built with. The SDK's own are copied from where it is installed.
# The ROM's header is looked at first: one that named itself wrongly would build and run all the same.
DIST = $(BUILD)/dist/ligungi-ds
SDK_LICENSES = $(wildcard $(BLOCKSDS)/licenses/*) $(wildcard $(BLOCKSDS)/libs/libnds/licenses/*) $(wildcard $(BLOCKSDS)/sys/crts/COPYING*)

dist: $(BUILD)/ligungi.nds release/README.txt ../../LICENSES/AGPL-3.0-or-later.txt ../../LICENSES/OFL-1.1.txt
	test "$$(head -c 16 $(BUILD)/ligungi.nds | tr -d '\000')" = "LIGUNGI####"
	mkdir -p $(DIST)/LICENSES/BlocksDS
	cp $(BUILD)/ligungi.nds $(DIST)/ligungi.nds
	sed -e 's|@VERSION@|$(VERSION)|g' -e 's|@SOURCE@|$(SOURCE)|g' release/README.txt > $(DIST)/README.txt
	cp ../../LICENSES/AGPL-3.0-or-later.txt ../../LICENSES/OFL-1.1.txt $(DIST)/LICENSES/
	for license in $(SDK_LICENSES); do cp "$$license" "$(DIST)/LICENSES/BlocksDS/$$(basename "$$(dirname "$$license")")-$$(basename "$$license")"; done

clean:
	rm -rf $(BUILD)
