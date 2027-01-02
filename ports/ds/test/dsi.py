# SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Runs the ROMs as a Nintendo DSi, in the melonDS DS emulator with no window: what the other tests cannot do.

    python dsi.py <folder with a DSi's own files> <the melonDS DS core> [folder of the ROMs, build by default]

DeSmuME, which run.py and play.py use, imitates a DS only. melonDS imitates a DSi too, but only with six files taken
from a real one, here under the names its libretro core looks for:

    bios7.bin, bios9.bin             the console's programs for DS games, 16,384 and 4,096 bytes
    dsi_bios7.bin, dsi_bios9.bin     the ones for DSi games, 65,536 bytes each
    dsi_firmware.bin                 its settings, 131,072 bytes
    dsi_nand.bin                     its whole memory, about 240 MB, with the footer the no$gba emulator started

Those files are Nintendo's programs and hold what the console's owner kept in it, the passwords of the networks it
knows among it. Each person runs this with the files of a console of their own, they never go into this repository,
and no workflow runs this test: it is run by hand. The emulator writes to them, so it is given copies, in a folder
that is gone when the test ends.

It needs Python with libretro.py (`pip install libretro.py`), which drives the emulator, and the emulator itself as
a libretro core (`melondsds_libretro` with the extension of the system, from the libretro project's builds).

It checks that `computer.nds` runs as a DSi and gets through the search of the stronger levels twice as fast at the
speed a DSi has as at that of a DS, that the game's settings show the one a DSi has and do not show it on a DS, and
that a game against the computer is kept on the console's SD card: it is there to continue after the console is
turned off and on.
"""

import logging
import os
import shutil
import sys
import tempfile

FINISHED = 0xA5
HOME, SETUP, GAME, SETTINGS = 0, 1, 2, 3
# On the lower screen: its middle, the settings on the first screen and the way into a game against the computer,
# the button that starts it, the Soldier in front of White's Marshal with the square ahead, and the game that was not
# over, which comes first on the first screen.
MIDDLE = (128, 96)
SETTINGS_ITEM = (68, 166)
AGAINST_COMPUTER = (128, 38)
PLAY = (128, 168)
SOLDIER = (90, 142)
AHEAD = (90, 122)
CONTINUE = (128, 22)
# Where the settings have the choices of their fourth row, which only a DSi has.
FOURTH_ROW = (96, 150, 252, 184)
FILES = {"bios7.bin": 16384, "bios9.bin": 4096, "dsi_bios7.bin": 65536, "dsi_bios9.bin": 65536, "dsi_firmware.bin": 131072, "dsi_nand.bin": None}
MAIN_MEMORY = 0x02000000
SCREEN_WIDTH, SCREEN_HEIGHT = 256, 192


def symbols(path, prefix):
    found = {}
    with open(path, encoding="ascii") as file:
        for line in file:
            parts = line.split()
            if len(parts) == 3 and parts[2].startswith(prefix):
                found[parts[2][len(prefix) :]] = int(parts[0], 16)
    return found


class Console:
    """A ROM running in the emulator as a DS or as a DSi, with its variables read by their names in its symbol file."""

    def __init__(self, core, rom, dsi, system, save, prefix):
        from libretro import ArrayVideoDriver, ExplicitPathDriver, Session
        from libretro.api.input import Pointer, PointerState

        self.rom = rom
        self.where = symbols(rom.rsplit(".", 1)[0] + ".sym", prefix)
        self.pen = None

        def pens():
            while True:
                yield PointerState(pointers=(Pointer(x=self.pen[0], y=self.pen[1], pressed=True),)) if self.pen else None

        options = {
            "melonds_console_mode": "dsi" if dsi else "ds",
            "melonds_boot_mode": "direct",
            "melonds_sysfile_mode": "native" if dsi else "builtin",
            "melonds_firmware_dsi_path": "dsi_firmware.bin",
            "melonds_dsi_nand_path": "dsi_nand.bin",
            "melonds_dsi_sdcard": "enabled",
            "melonds_jit_enable": "disabled",
            "melonds_render_mode": "software",
            "melonds_touch_mode": "touch",
            "melonds_show_bios_warnings": "disabled",
        }
        paths = ExplicitPathDriver(corepath=core, system=system, save=save)
        self.session = Session(core=core, game=rom, video=ArrayVideoDriver, options=options, path=paths, input=pens)

    def __enter__(self):
        self.session.__enter__()
        return self

    def __exit__(self, *error):
        return self.session.__exit__(*error)

    def frames(self, count):
        for _ in range(count):
            self.session.run()

    def read(self, name):
        from libretro.api.memory import RETRO_MEMORY_SYSTEM_RAM

        memory = self.session.core.get_memory(RETRO_MEMORY_SYSTEM_RAM)
        at = (self.where[name] - MAIN_MEMORY) % len(memory)
        return int.from_bytes(bytes(memory[at : at + 4]), "little")

    # The console takes several frames to be sure of a touch, so the pen stays down for a while. The emulator takes
    # the place on both screens together, one over the other, from -0x7FFF to 0x7FFF each way.
    def touch(self, place):
        x, y = place
        self.pen = (round((x / SCREEN_WIDTH * 2 - 1) * 0x7FFF), round(((SCREEN_HEIGHT + y) / (2 * SCREEN_HEIGHT) * 2 - 1) * 0x7FFF))
        self.frames(16)
        self.pen = None
        self.frames(8)

    def colors(self, box):
        """How many colors the lower screen has inside a box: one where nothing is drawn on the page."""
        shot = self.session.video.screenshot()
        data = bytes(shot.data)
        row = len(data) // shot.height
        pixel = row // shot.width
        left, top, right, bottom = box
        found = set()
        for y in range(SCREEN_HEIGHT + top, SCREEN_HEIGHT + bottom):
            for x in range(left, right):
                at = y * row + x * pixel
                found.add(data[at : at + pixel])
        return len(found)

    def expect(self, what, condition):
        if not condition:
            sys.exit(f"{self.rom}: {what}.")

    def to_the_first_screen(self):
        self.frames(60)
        self.touch(MIDDLE)
        waited = 0
        while self.read("screen") != HOME and waited < 600:
            self.frames(1)
            waited += 1
        self.expect("the game did not get to its first screen", self.read("screen") == HOME)


def own_files(folder):
    missing = [name for name, size in FILES.items() if not os.path.isfile(os.path.join(folder, name)) or (size and os.path.getsize(os.path.join(folder, name)) != size)]
    if missing:
        sys.exit(f"{folder} lacks, or has with another size, {', '.join(missing)}: see the top of this file for what a DSi's own files are.")


def main():
    if len(sys.argv) not in (3, 4):
        sys.exit(__doc__)
    files, core = sys.argv[1], sys.argv[2]
    if not files or not core:
        sys.exit(__doc__)
    roms = sys.argv[3] if len(sys.argv) == 4 else "build"
    own_files(files)
    if not os.path.isfile(core):
        sys.exit(f"{core} is not there: see the top of this file for the emulator's core.")
    # The emulator says a great deal as it goes, none of it about the game, some of it straight to the standard output:
    # only this test's own lines go there.
    logging.disable(logging.CRITICAL)
    sys.stdout.flush()
    said = os.fdopen(os.dup(1), "w")
    os.dup2(os.open(os.devnull, os.O_WRONLY), 1)

    with tempfile.TemporaryDirectory() as work:
        system, save = os.path.join(work, "system"), os.path.join(work, "save")
        os.makedirs(system)
        os.makedirs(save)
        for name in FILES:
            shutil.copyfile(os.path.join(files, name), os.path.join(system, name))

        rom = os.path.join(roms, "computer.nds")
        with Console(core, rom, True, system, save, "result_") as console:
            ran = 0
            while console.read("done") != FINISHED and ran < 20000:
                console.frames(1)
                ran += 1
            console.expect("the test ROM did not finish", console.read("done") == FINISHED)
            console.expect("the test ROM failed", console.read("checked") > 0 and console.read("failed") == 0)
            console.expect("the ROM did not run as a DSi", console.read("dsi") == 1)
            plain, twice = console.read("plain_speed_frames"), console.read("twice_speed_frames")
            console.expect(f"the search is not twice as fast at a DSi's speed: {plain} frames and {twice}", twice > 0 and abs(plain - 2 * twice) * 8 <= plain)
        print(f"{rom}: as a DSi, the search in {plain} frames at the speed of a DS and in {twice} at its own", file=said, flush=True)

        rom = os.path.join(roms, "ligungi.nds")
        with Console(core, rom, False, system, save, "state_") as console:
            console.to_the_first_screen()
            console.touch(SETTINGS_ITEM)
            console.expect("the first screen did not lead to the settings", console.read("screen") == SETTINGS)
            console.frames(8)
            console.expect("a DS has the setting that is a DSi's", console.colors(FOURTH_ROW) == 1)
        with Console(core, rom, True, system, save, "state_") as console:
            console.to_the_first_screen()
            console.expect("the DSi's SD card was not found", console.read("card") == 1)
            console.touch(SETTINGS_ITEM)
            console.expect("the first screen did not lead to the settings", console.read("screen") == SETTINGS)
            console.frames(8)
            console.expect("a DSi lacks the setting of what its speed is for", console.colors(FOURTH_ROW) > 2)
        # A game against the computer, two moves in, then the console turned off and on: the game is on the card.
        with Console(core, rom, True, system, save, "state_") as console:
            console.to_the_first_screen()
            console.touch(AGAINST_COMPUTER)
            console.expect("the first screen did not lead to the setup of a game", console.read("screen") == SETUP)
            console.touch(PLAY)
            console.expect("touching Play did not start a game", console.read("screen") == GAME and console.read("recorded") == 0)
            console.touch(SOLDIER)
            console.touch(AHEAD)
            waited = 0
            while console.read("recorded") < 2 and waited < 1800:
                console.frames(1)
                waited += 1
            console.expect("the game did not get to its second move", console.read("recorded") == 2)
            console.frames(30)
            written = console.read("written")
            console.expect("the game was not written to the SD card", written > 0)
        with Console(core, rom, True, system, save, "state_") as console:
            console.to_the_first_screen()
            console.touch(CONTINUE)
            console.expect("the game kept on the SD card did not come back", console.read("screen") == GAME and console.read("recorded") == 2)
        print(f"{rom}: as a DSi, its own setting is there and a DS has none, and a game written {written} times to the SD card came back after a restart", file=said, flush=True)


main()
