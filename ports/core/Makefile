# SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
# SPDX-License-Identifier: AGPL-3.0-or-later

# Builds the C rules and the computer opponent for the computer and checks them against the conformance vectors:
#
#   make test                 every vector of ../conformance
#   make test SETS=rulebook   the official rules only
#   make test SANITIZE=1      the same, stopping at any invalid memory access or undefined behaviour

CC ?= cc
CFLAGS ?= -std=c99 -pedantic -O2 -Wall -Wextra -Wconversion -Wshadow -Wstrict-prototypes -Wmissing-prototypes -Werror
# The tests ask the rules for checks of their own shortcuts, which a port leaves out.
DEFINES = -DLG_TEST
BUILD ?= build
VECTORS ?= ../conformance
CONTENT ?= ../content
SETS ?=

# A build with the sanitizers goes to a folder of its own, so it never passes for the plain one or the other way round.
ifdef SANITIZE
CFLAGS += -g -fsanitize=address,undefined -fno-sanitize-recover=all
BUILD := $(BUILD)/sanitized
endif

.PHONY: test clean

# The vectors are packed on every run, so the pack is always of the sets asked for.
test: $(BUILD)/conformance $(BUILD)/ai $(BUILD)/play $(BUILD)/puzzle $(BUILD)/lesson $(BUILD)/search $(BUILD)/analysis $(BUILD)/packed $(BUILD)/pack
	$(BUILD)/conformance $(VECTORS) $(SETS)
	$(BUILD)/pack $(VECTORS) $(BUILD)/vectors.bin $(SETS)
	$(BUILD)/packed $(BUILD)/vectors.bin
	$(BUILD)/ai $(VECTORS)
	$(BUILD)/play $(VECTORS) $(SETS)
	$(BUILD)/puzzle $(CONTENT)/puzzles.tsv
	$(BUILD)/lesson $(CONTENT)
	$(BUILD)/search $(VECTORS)
	$(BUILD)/analysis $(VECTORS)

$(BUILD)/conformance: ligungi.c ligungi.h test/conformance.c
	mkdir -p $(BUILD)
	$(CC) $(DEFINES) $(CFLAGS) -o $@ ligungi.c test/conformance.c

$(BUILD)/ai: ligungi.c ligungi.h ligungi_ai.c ligungi_ai.h test/ai.c
	mkdir -p $(BUILD)
	$(CC) $(DEFINES) $(CFLAGS) -o $@ ligungi.c ligungi_ai.c test/ai.c

$(BUILD)/play: ligungi.c ligungi.h ligungi_ai.c ligungi_ai.h ligungi_play.c ligungi_play.h ligungi_search.c ligungi_search.h test/play.c
	mkdir -p $(BUILD)
	$(CC) $(DEFINES) $(CFLAGS) -o $@ ligungi.c ligungi_ai.c ligungi_play.c ligungi_search.c test/play.c

$(BUILD)/puzzle: ligungi.c ligungi.h ligungi_content.c ligungi_content.h ligungi_puzzle.c ligungi_puzzle.h test/puzzle.c
	mkdir -p $(BUILD)
	$(CC) $(DEFINES) $(CFLAGS) -o $@ ligungi.c ligungi_content.c ligungi_puzzle.c test/puzzle.c

$(BUILD)/lesson: ligungi.c ligungi.h ligungi_ai.c ligungi_ai.h ligungi_play.c ligungi_play.h ligungi_search.c ligungi_search.h ligungi_content.c ligungi_content.h ligungi_lesson.c ligungi_lesson.h test/lesson.c
	mkdir -p $(BUILD)
	$(CC) $(DEFINES) $(CFLAGS) -o $@ ligungi.c ligungi_ai.c ligungi_play.c ligungi_search.c ligungi_content.c ligungi_lesson.c test/lesson.c

$(BUILD)/search: ligungi.c ligungi.h ligungi_ai.c ligungi_ai.h ligungi_play.c ligungi_play.h ligungi_content.c ligungi_content.h ligungi_search.c ligungi_search.h test/search.c
	mkdir -p $(BUILD)
	$(CC) $(DEFINES) $(CFLAGS) -o $@ ligungi.c ligungi_ai.c ligungi_play.c ligungi_content.c ligungi_search.c test/search.c

$(BUILD)/analysis: ligungi.c ligungi.h ligungi_content.c ligungi_content.h ligungi_analysis.c ligungi_analysis.h test/analysis.c
	mkdir -p $(BUILD)
	$(CC) $(DEFINES) $(CFLAGS) -o $@ ligungi.c ligungi_content.c ligungi_analysis.c test/analysis.c

# The vectors packed for a console (test/packed.h), and the check a console runs on them, run here first.
$(BUILD)/pack: ligungi.h test/packed.h test/pack.c
	mkdir -p $(BUILD)
	$(CC) $(DEFINES) $(CFLAGS) -o $@ test/pack.c

$(BUILD)/packed: ligungi.c ligungi.h test/packed.c test/packed.h test/packed_host.c
	mkdir -p $(BUILD)
	$(CC) $(DEFINES) $(CFLAGS) -o $@ ligungi.c test/packed.c test/packed_host.c

clean:
	rm -rf $(BUILD)
