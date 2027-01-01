# SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Runs a test ROM in the DeSmuME emulator, with no window, and reports what it left in memory.

    python run.py build/conformance.nds

A test ROM keeps its results in variables named `result_...`, 32 bits each; one whose name ends in `_frames` is a time
counted in frames of the screen. It sets `result_done` when it finishes, and passes when it checked something
(`result_checked`) and nothing was wrong (`result_failed`). The symbol file (.sym) written beside the ROM when it is
built says where each one is.
"""

import os
import sys
import time

# The emulator starts SDL, which needs neither a screen nor a sound card for this.
os.environ.setdefault("SDL_VIDEODRIVER", "dummy")
os.environ.setdefault("SDL_AUDIODRIVER", "dummy")

from desmume.emulator import DeSmuME  # noqa: E402

FINISHED = 0xA5
FRAMES_PER_SECOND = 59.8
# Half an hour of the console's time: more than any of the test ROMs takes.
FRAMES_MOST = int(30 * 60 * FRAMES_PER_SECOND)
PREFIX = "result_"


def symbols(path):
    found = {}
    with open(path, encoding="ascii") as file:
        for line in file:
            parts = line.split()
            if len(parts) == 3 and parts[2].startswith(PREFIX):
                found[parts[2][len(PREFIX) :]] = int(parts[0], 16)
    return found


def duration(frames):
    seconds = frames / FRAMES_PER_SECOND
    return f"{seconds / 60:.1f} min" if seconds >= 120 else f"{seconds:.2f} s"


def main():
    if len(sys.argv) != 2:
        sys.exit("usage: run.py <rom>")
    rom = sys.argv[1]
    where = symbols(rom.rsplit(".", 1)[0] + ".sym")
    emulator = DeSmuME()
    emulator.open(rom)

    def read(name):
        return emulator.memory.unsigned.read_long(where[name])

    started = time.time()
    frames = 0
    while read("done") != FINISHED and frames < FRAMES_MOST:
        emulator.cycle(False)
        frames += 1
    finished = read("done") == FINISHED
    results = {name: read(name) for name in sorted(where) if name != "done"}
    emulator.destroy()

    print(f"{rom}: {duration(frames)} of the console's time, {time.time() - started:.0f} s here")
    for name, value in results.items():
        print(f"  {name.replace('_', ' ')}: {duration(value) if name.endswith('_frames') else value}")
    if not finished:
        print("  the ROM did not finish")
    sys.exit(0 if finished and results["checked"] and not results["failed"] else 1)


main()
