# SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Runs a test ROM in the PyBoy emulator, with no window, and reports what it left in memory.

    python run.py build/conformance.gb

A test ROM keeps its results in variables named `result_...`: 16 bits each, or 32 when the name ends in `_frames`,
which is a time counted in frames of the screen. It sets `result_done` when it finishes, and passes when it checked
something (`result_checked`) and nothing was wrong (`result_failed`). The ROM's symbol file (.noi), written beside it
by the linker, says where each one is.
"""

import sys
import time

from pyboy import PyBoy

FINISHED = 0xA5
FRAMES_PER_SECOND = 59.7
# Four hours of Game Boy time: more than any of the test ROMs takes.
FRAMES_MOST = int(4 * 60 * 60 * FRAMES_PER_SECOND)
PREFIX = "_result_"


def symbols(path):
    found = {}
    with open(path, encoding="ascii") as file:
        for line in file:
            parts = line.split()
            if len(parts) == 3 and parts[0] == "DEF" and parts[1].startswith(PREFIX):
                found[parts[1][len(PREFIX) :]] = int(parts[2], 16)
    return found


def duration(frames):
    seconds = frames / FRAMES_PER_SECOND
    return f"{seconds / 60:.1f} min" if seconds >= 120 else f"{seconds:.1f} s"


def main():
    if len(sys.argv) != 2:
        sys.exit("usage: run.py <rom>")
    rom = sys.argv[1]
    where = symbols(rom.rsplit(".", 1)[0] + ".noi")
    pyboy = PyBoy(rom, window="null", sound_emulated=False)
    pyboy.set_emulation_speed(0)

    def read(name):
        size = 4 if name.endswith("_frames") else 2
        return sum(pyboy.memory[where[name] + i] << (8 * i) for i in range(size))

    started = time.time()
    frames = 0
    while read("done") != FINISHED and frames < FRAMES_MOST:
        pyboy.tick(60, False)
        frames += 60
    finished = read("done") == FINISHED
    results = {name: read(name) for name in sorted(where) if name != "done"}
    pyboy.stop(save=False)

    print(f"{rom}: {duration(frames)} of Game Boy time, {time.time() - started:.0f} s here")
    for name, value in results.items():
        print(f"  {name.replace('_', ' ')}: {duration(value) if name.endswith('_frames') else value}")
    if not finished:
        print("  the ROM did not finish")
    sys.exit(0 if finished and results["checked"] and not results["failed"] else 1)


main()
