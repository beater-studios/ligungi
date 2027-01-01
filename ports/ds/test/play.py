# SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Plays the start of a game on the ROM in the DeSmuME emulator, with no window, by touching the lower screen.

    python play.py build/ligungi.nds

It sends the opening on with a touch, goes from the first screen into a game against the computer, moves a Soldier one
square forward, waits for the computer's answer, which like the move is heard, takes the move back from the menu,
opens the puzzle of the day and makes the first move of the first lesson, reading how far the game went from the
variables named `state_...` (the symbol file written beside the ROM when it is built says where they are). It leaves
pictures of both screens beside the ROM.
"""

import os
import sys

# The emulator starts SDL, which needs neither a screen nor a sound card for this.
os.environ.setdefault("SDL_VIDEODRIVER", "dummy")
os.environ.setdefault("SDL_AUDIODRIVER", "dummy")

from desmume.controls import Keys, keymask  # noqa: E402
from desmume.emulator import DeSmuME  # noqa: E402

HOME, SETUP, GAME, OPENING, PUZZLES, PUZZLE, LEARN, LIST, LESSON = 0, 1, 2, 5, 6, 7, 8, 9, 10
# The middle of the lower screen, of the first screen's way into a game against the computer, of the button that
# starts it, of the Soldier in front of White's Marshal, and of the square ahead.
MIDDLE = (128, 96)
AGAINST_COMPUTER = (128, 38)
PLAY = (128, 168)
SOLDIER = (90, 142)
AHEAD = (90, 122)
# The menu beside the board and its last item, which leaves the game; then the puzzles on the first screen and the
# puzzle of the day on theirs.
MENU = (224, 183)
NEW_GAME = (128, 137)
PUZZLES_ITEM = (187, 100)
DAILY = (128, 44)
# Out of a puzzle by the last item of its menu and the way back; then what is learned from on the first screen, the
# lessons on theirs, the first stage, and the Marshal of its first exercise with the starred square ahead of it.
LEAVE = (128, 122)
BACK = (14, 10)
LEARN_ITEM = (45, 162)
LESSONS = (66, 51)
FIRST_STAGE = (128, 36)
MARSHAL = (90, 162)
STAR = (90, 142)
PREFIX = "state_"


def symbols(path):
    found = {}
    with open(path, encoding="ascii") as file:
        for line in file:
            parts = line.split()
            if len(parts) == 3 and parts[2].startswith(PREFIX):
                found[parts[2][len(PREFIX) :]] = int(parts[0], 16)
    return found


def main():
    if len(sys.argv) != 2:
        sys.exit("usage: play.py <rom>")
    rom = sys.argv[1]
    folder = os.path.dirname(rom) or "."
    where = symbols(rom.rsplit(".", 1)[0] + ".sym")
    emulator = DeSmuME()
    emulator.open(rom)

    def read(name):
        return emulator.memory.unsigned.read_long(where[name])

    def frames(count):
        for _ in range(count):
            emulator.cycle(False)

    # The console takes several frames to be sure of a touch, so the pen stays down for a while.
    def touch(place):
        emulator.input.touch_set_pos(*place)
        frames(16)
        emulator.input.touch_release()
        frames(8)

    def press(key):
        emulator.input.keypad_add_key(keymask(key))
        frames(6)
        emulator.input.keypad_rm_key(keymask(key))
        frames(6)

    def expect(what, condition):
        if not condition:
            emulator.screenshot().save(os.path.join(folder, "ligungi-failed.png"))
            sys.exit(f"{rom}: {what}. Screen {read('screen')}, {read('recorded')} moves, after {read('frames')} frames.")

    frames(60)
    expect("the game did not open on its opening", read("screen") == OPENING and read("frames") > 30)
    touch(MIDDLE)
    frames(40)
    expect("a touch did not send the opening on to the first screen", read("screen") == HOME)
    touch(AGAINST_COMPUTER)
    expect("the first screen did not lead to the setup of a game", read("screen") == SETUP)
    touch(PLAY)
    expect("touching Play did not start a game", read("screen") == GAME and read("recorded") == 0)
    touch(SOLDIER)
    touch(AHEAD)
    expect("the Soldier did not move", read("recorded") >= 1)
    waited = 0
    while read("recorded") < 2 and waited < 1800:
        frames(1)
        waited += 1
    expect("the computer did not answer", read("recorded") == 2 and read("outcome") == 0)
    frames(5)
    # The emulator gives the game no memory card: it plays all the same, and still says what it would keep.
    expect("the two moves were not heard", read("sounds") == 2)
    expect("the game did not ask for its moves to be kept", read("kept") >= 2)
    card = read("card")
    emulator.screenshot().save(os.path.join(folder, "ligungi.png"))
    press(Keys.KEY_START)
    press(Keys.KEY_DOWN)
    press(Keys.KEY_A)
    expect("the menu did not take the move back", read("recorded") == 0)
    # Out of the game and into the puzzle of the day, which the ROM carries with the rest of the site's puzzles and
    # draws by the console's clock.
    touch(MENU)
    touch(NEW_GAME)
    expect("the menu did not leave the game", read("screen") == HOME)
    touch(PUZZLES_ITEM)
    expect("the first screen did not lead to the puzzles", read("screen") == PUZZLES and read("puzzles") > 500)
    touch(DAILY)
    expect("the puzzle of the day did not open", read("screen") == PUZZLE)
    frames(5)
    emulator.screenshot().save(os.path.join(folder, "ligungi-puzzle.png"))
    # Then the first lesson, which the ROM carries with the site's texts: its Marshal goes to the first star.
    touch(MENU)
    touch(LEAVE)
    touch(BACK)
    expect("the puzzles did not lead back to the first screen", read("screen") == HOME)
    touch(LEARN_ITEM)
    expect("the first screen did not lead to what is learned from", read("screen") == LEARN and read("exercises") > 50)
    touch(LESSONS)
    expect("the lessons did not open on their stages", read("screen") == LIST)
    touch(FIRST_STAGE)
    expect("the first stage did not open on an exercise", read("screen") == LESSON and read("lesson_moves") == 0)
    touch(MARSHAL)
    touch(STAR)
    expect("a move of a lesson was not played", read("lesson_moves") == 1)
    frames(5)
    emulator.screenshot().save(os.path.join(folder, "ligungi-lesson.png"))
    slowest = read("slowest_draw")
    emulator.destroy()
    print(f"{rom}: a game started, a move played by touch, the computer's answer after {waited} frames, both taken back, the puzzle of the day opened, and a move of the first lesson played")
    print(f"  slowest drawing of the screens: {slowest} frames; two sounds played; {'a' if card else 'no'} memory card to keep on")


main()
