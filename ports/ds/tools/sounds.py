# SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Turns the site's sounds into what the console plays and writes them as C.

    python sounds.py <the site's sound folder> <folder of the C files>

The console's sound hardware plays IMA ADPCM by itself: 4 bits a sample, a quarter of the room of plain 16 bits, which
is what lets the four sound sets of the site fit in the ROM. Each sound is brought to one channel at 22,050 samples a
second, loses the silence before and after it, and is written as the 32 bits the hardware starts from (the first
sample and the first step) followed by the samples, the earlier one of each byte in its low half.

ADPCM follows a tone well and a square wave or a noise badly. What the hardware would play is made here and measured
against the sound, and a sound it gets too far from is written as plain 8 bits a sample instead, twice the room.

It writes one `sounds_<set>.c` for each set, kept in the repository, so building the game needs neither this script
nor the sounds. It needs ffmpeg on the path. The site's folder is apps/web/src/assets/sound.
"""

import subprocess
import sys

RATE = 22050
# The sets in the order of the site's setting, and the sounds in the order of ui.h, from LG_SOUND_MOVE.
SETS = ["sfx", "piano", "futuristic", "nes"]
SOUNDS = ["Move", "Capture", "Check", "Victory", "Defeat", "Draw", "GenericNotify"]
# Below this a sample is taken for silence: about 56 dB under the loudest.
QUIET = 48
# How many times the sound must be louder than what ADPCM gets wrong in it: 20 dB.
FAITHFUL = 100
ADPCM, PLAIN = 0, 1

STEPS = [
    7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209,
    230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749,
    3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385,
    24623, 27086, 29794, 32767,
]  # fmt: skip
INDEX = [-1, -1, -1, -1, 2, 4, 6, 8]

HEADER = """/* SPDX-FileCopyrightText: Enigmahack <https://github.com/Enigmahack> */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/* Written by tools/sounds.py from the site's "{name}" sound set: do not edit. */
#include "sounds.h"
"""


def samples(path):
    """A sound as 16-bit samples, one channel, with no silence around it."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(RATE), "-f", "s16le", "-"], check=True, capture_output=True).stdout
    values = [int.from_bytes(raw[at : at + 2], "little", signed=True) for at in range(0, len(raw) - 1, 2)]
    loud = [at for at, value in enumerate(values) if abs(value) >= QUIET]
    if not loud:
        sys.exit(f"{path}: the sound is silent")
    return values[loud[0] : loud[-1] + 1]


def step(value, index, code):
    """One sample as the hardware makes it from the one before and 4 bits."""
    size = STEPS[index]
    change = size >> 3
    if code & 1:
        change += size >> 2
    if code & 2:
        change += size >> 1
    if code & 4:
        change += size
    value = max(value - change, -0x7FFF) if code & 8 else min(value + change, 0x7FFF)
    return value, min(max(index + INDEX[code & 7], 0), 88)


def encoded(values):
    """The 32 bits the hardware starts from and the 4 bits of each sample after the first, as whole 32-bit words."""
    value = max(min(values[0], 0x7FFF), -0x7FFF)
    index = 0
    # The first step is the smallest one, so the upper half of the first word stays 0.
    words = [value & 0xFFFF]
    codes = []
    rest = values[1:]
    # The last sample is held to the end of a word.
    rest += [rest[-1] if rest else value] * (-len(rest) % 8)
    for wanted in rest:
        size = STEPS[index]
        change = wanted - value
        code = 8 if change < 0 else 0
        change = abs(change)
        if change >= size:
            code |= 4
            change -= size
        if change >= size >> 1:
            code |= 2
            change -= size >> 1
        if change >= size >> 2:
            code |= 1
        value, index = step(value, index, code)
        codes.append(code)
    for at in range(0, len(codes), 8):
        words.append(sum(code << (4 * place) for place, code in enumerate(codes[at : at + 8])))
    return words


def decoded(words):
    """What the hardware plays from the words, to measure how far it is from the sound."""
    value = words[0] & 0xFFFF
    value -= 0x10000 if value & 0x8000 else 0
    index = (words[0] >> 16) & 0x7F
    out = [value]
    for word in words[1:]:
        for place in range(8):
            value, index = step(value, index, (word >> (4 * place)) & 0xF)
            out.append(value)
    return out


def plain(values):
    """The samples as 8 bits each, four to a word."""
    codes = [min(max((value + 128) >> 8, -128), 127) for value in values]
    codes += [0] * (-len(codes) % 4)
    words = [sum((code & 0xFF) << (8 * place) for place, code in enumerate(codes[at : at + 4])) for at in range(0, len(codes), 4)]
    return words, [code << 8 for code in codes]


def faithful(values, played):
    return sum(a * a for a in values) / (sum((a - b) ** 2 for a, b in zip(values, played)) or 1)


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    source, folder = sys.argv[1:]
    if len(STEPS) != 89:
        sys.exit("the table of steps is not the hardware's")
    for name in SETS:
        total = 0
        forms = []
        with open(f"{folder}/sounds_{name}.c", "w", encoding="ascii") as out:
            out.write(HEADER.format(name=name))
            for sound in SOUNDS:
                values = samples(f"{source}/{name}/{sound}.ogg")
                words = encoded(values)
                form = ADPCM
                if faithful(values, decoded(words)) < FAITHFUL:
                    words, played = plain(values)
                    form = PLAIN
                    if faithful(values, played) < FAITHFUL:
                        sys.exit(f"{name}/{sound}: what the console would play is too far from the sound")
                forms.append(form)
                total += len(words) * 4
                out.write(f"\nstatic const uint32_t {name.upper()}_{sound.upper()}[] = {{")
                for at in range(0, len(words), 12):
                    out.write("\n    " + " ".join(f"0x{word:08X}," for word in words[at : at + 12]))
                out.write("\n};\n")
            out.write(f"\nconst lg_sound LG_SOUNDS_{name.upper()}[] = {{\n")
            for sound, form in zip(SOUNDS, forms):
                out.write(f"    {{{name.upper()}_{sound.upper()}, sizeof {name.upper()}_{sound.upper()}, {RATE}, {'LG_SOUND_ADPCM' if form == ADPCM else 'LG_SOUND_PLAIN'}}},\n")
            out.write("};\n")
        print(f"{name}: {total} bytes, {forms.count(PLAIN)} of {len(forms)} sounds as plain 8 bits")


if __name__ == "__main__":
    main()
