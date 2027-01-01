# SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
# SPDX-License-Identifier: AGPL-3.0-or-later

# The shared C rules and computer opponent proved on a Game Boy: two test ROMs, run in an emulator.
#
#   make test GBDK_HOME=/path/to/gbdk   builds both ROMs and runs them
#   make roms GBDK_HOME=/path/to/gbdk   builds build/conformance.gb and build/computer.gb only
#
# It needs GBDK-2020 (https://github.com/gbdk-2020/gbdk-2020), a C compiler for the packer, and Python with PyBoy to run
# the ROMs (PYTHON=/path/to/python when it is not the one on the path).

GBDK_HOME ?= $(error set GBDK_HOME to the folder of GBDK-2020)
LCC = $(GBDK_HOME)/bin/lcc
PYTHON ?= python3
CORE = ../core
VECTORS = ../conformance
BUILD ?= build
PACK = $(BUILD)/vectors.bin

# The pack starts at bank 2 and the ROM has 16 banks of 16 KiB, so this much room is left for it.
PACK_BANK = 2
PACK_ROOM = 229376

# The console has 8 KiB of memory: a game remembers fewer positions than on a computer, and the computer opponent
# weighs fewer moves of one piece at a time.
DEFINES = -DLG_HISTORY=64 -DLG_AI_MOVES=96
# An MBC5 cartridge with 16 banks and no cartridge memory.
CARTRIDGE = -Wm-yt0x19 -Wm-yo16 -Wm-ya0

.PHONY: roms test clean

# A ROM whose pack did not fit is not left behind to pass for a built one.
.DELETE_ON_ERROR:

roms: $(BUILD)/conformance.gb $(BUILD)/computer.gb

test: roms
	$(PYTHON) test/run.py $(BUILD)/conformance.gb
	$(PYTHON) test/run.py $(BUILD)/computer.gb

# The packer runs on this computer, built by its own compiler. Its warnings are looked at where ../core is tested.
$(BUILD)/pack: $(CORE)/test/pack.c $(CORE)/test/packed.h $(CORE)/ligungi.h
	mkdir -p $(BUILD)
	$(CC) -std=c99 -O2 -o $@ $(CORE)/test/pack.c

$(PACK): $(BUILD)/pack $(wildcard $(VECTORS)/*/*.tsv)
	$(BUILD)/pack $(VECTORS) $@

# The rules go to bank 1 whole, so the code of bank 0 calls them as long as bank 1 is the one in place.
$(BUILD)/ligungi.o: $(CORE)/ligungi.c $(CORE)/ligungi.h Makefile
	mkdir -p $(BUILD)
	$(LCC) $(DEFINES) -Wf-bo1 -c -o $@ $(CORE)/ligungi.c

$(BUILD)/ligungi_ai.o: $(CORE)/ligungi_ai.c $(CORE)/ligungi_ai.h $(CORE)/ligungi.h Makefile
	mkdir -p $(BUILD)
	$(LCC) $(DEFINES) -c -o $@ $(CORE)/ligungi_ai.c

$(BUILD)/packed.o: $(CORE)/test/packed.c $(CORE)/test/packed.h $(CORE)/ligungi.h Makefile
	mkdir -p $(BUILD)
	$(LCC) $(DEFINES) -c -o $@ $(CORE)/test/packed.c

$(BUILD)/conformance.o: test/conformance.c $(CORE)/test/packed.h $(CORE)/ligungi.h Makefile
	mkdir -p $(BUILD)
	$(LCC) $(DEFINES) -c -o $@ test/conformance.c

$(BUILD)/computer.o: test/computer.c $(CORE)/ligungi_ai.h $(CORE)/ligungi.h Makefile
	mkdir -p $(BUILD)
	$(LCC) $(DEFINES) -c -o $@ test/computer.c

# Every vector, checked by the rules as the console's compiler built them.
$(BUILD)/conformance.gb: $(BUILD)/conformance.o $(BUILD)/packed.o $(BUILD)/ligungi.o $(PACK)
	$(LCC) $(CARTRIDGE) -Wm-yn"LIGUNGIRULES" -Wl-j -Wl-m -o $@ $(BUILD)/conformance.o $(BUILD)/packed.o $(BUILD)/ligungi.o
	test "$$(wc -c < $(PACK))" -le $(PACK_ROOM)
	dd if=$(PACK) of=$@ bs=16384 seek=$(PACK_BANK) conv=notrunc 2>/dev/null

# The computer opponent playing, with how long each move takes.
$(BUILD)/computer.gb: $(BUILD)/computer.o $(BUILD)/ligungi_ai.o $(BUILD)/ligungi.o
	$(LCC) $(CARTRIDGE) -Wm-yn"LIGUNGIAI" -Wl-j -Wl-m -o $@ $(BUILD)/computer.o $(BUILD)/ligungi_ai.o $(BUILD)/ligungi.o

clean:
	rm -rf $(BUILD)
