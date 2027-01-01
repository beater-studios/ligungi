# SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Draws the letters, the kanji and the shapes of the game as small pictures and writes them as C.

    python glyphs.py <Noto Sans, variable> <Noto Serif JP, variable> <folder of the C files>

A console has no fonts, so each character the game shows is kept as a picture: 4 bits of coverage per pixel, which the
game blends with a color. It writes `glyphs_latin.c` (Noto Sans: the texts), `glyphs_kanji.c` (Noto Serif JP: the
pieces and the marks of the rulebook notation) and `glyphs_shapes.c` (the discs of the pieces and the marks on the
board, drawn here). The C files are kept in the repository, so building the game needs neither this script nor the
fonts. It needs Pillow, fontTools and brotli.

Noto Sans is the site's own file, apps/web/src/assets/font/noto-sans-latin.woff2. Noto Serif JP, whole, is
`ofl/notoserifjp/NotoSerifJP[wght].ttf` of https://github.com/google/fonts.
"""

import io
import sys

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from PIL import Image, ImageDraw, ImageFont

PIECES = "帥大中小侍槍馬忍砦兵砲弓筒謀"
# Placed from the hand, captures, betrays, and "done" declared: the marks of the rulebook notation.
MARKS = "新取返済み"
LATIN = "".join(chr(code) for code in list(range(0x20, 0x7F)) + list(range(0xA1, 0x100))) + "…"

HEADER = """/* SPDX-FileCopyrightText: {copyright} */
/* SPDX-License-Identifier: {license} */

/* Written by tools/glyphs.py from {source}: do not edit. */
#include "glyphs.h"
"""


def instance(path, weight):
    font = instantiateVariableFont(TTFont(path), {"wght": weight})
    font.flavor = None
    data = io.BytesIO()
    font.save(data)
    data.seek(0)
    return data


def packed(image):
    """The rows of a picture, two pixels a byte, the left one in the high half."""
    out = []
    for y in range(image.height):
        row = [min(15, (image.getpixel((x, y)) + 8) // 17) for x in range(image.width)]
        if len(row) % 2:
            row.append(0)
        out.extend((row[i] << 4) | row[i + 1] for i in range(0, len(row), 2))
    return out


class Set:
    def __init__(self, name, height, ascent):
        self.name = name
        self.height = height
        self.ascent = ascent
        self.glyphs = []
        self.pixels = []

    def add(self, code, image, left, top, advance):
        box = image.getbbox()
        if box:
            image = image.crop(box)
            left += box[0]
            top += box[1]
        else:
            image = Image.new("L", (0, 0))
        if not (-128 <= left <= 127 and -128 <= top <= 127 and len(self.pixels) < 65536):
            sys.exit(f"{self.name}: a glyph does not fit the numbers it is kept in")
        self.glyphs.append((code, image.width, image.height, left, top, advance, len(self.pixels)))
        self.pixels.extend(packed(image))

    def text(self, source, weight, size, characters):
        font = ImageFont.truetype(instance(source, weight), size)
        for character in sorted(set(characters)):
            width = int(font.getlength(character) + 0.5)
            image = Image.new("L", (size * 3, size * 3), 0)
            ImageDraw.Draw(image).text((size, size), character, font=font, fill=255, anchor="ls")
            self.add(ord(character), image, -size, -size, width)
        return self

    def centered(self, source, weight, size, characters):
        """Kanji are placed by their middle, so one sits in the middle of a disc whatever its own shape."""
        font = ImageFont.truetype(instance(source, weight), size)
        for character in sorted(set(characters)):
            image = Image.new("L", (size * 3, size * 3), 0)
            ImageDraw.Draw(image).text((size * 3 // 2, size * 3 // 2), character, font=font, fill=255, anchor="mm")
            self.add(ord(character), image, -(size * 3 // 2), -(size * 3 // 2), size)
        return self

    def shape(self, code, size, draw):
        """A shape drawn eight times larger and brought down, for smooth edges, placed by its middle."""
        large = Image.new("L", (size * 8, size * 8), 0)
        draw(ImageDraw.Draw(large), size * 8)
        self.add(code, large.resize((size, size), Image.LANCZOS), -(size // 2), -(size // 2), size)
        return self

    def write(self, out):
        out.write(f"\nstatic const uint8_t {self.name}_PIXELS[] = {{")
        for at in range(0, len(self.pixels), 24):
            out.write("\n    " + " ".join(f"0x{byte:02X}," for byte in self.pixels[at : at + 24]))
        out.write("\n};\n")
        out.write(f"\nstatic const lg_glyph {self.name}_GLYPHS[] = {{\n")
        for code, width, height, left, top, advance, offset in sorted(self.glyphs):
            out.write(f"    {{0x{code:04X}, {width}, {height}, {left}, {top}, {advance}, {offset}}},\n")
        out.write("};\n")
        out.write(f"\nconst lg_font LG_FONT_{self.name} = {{{self.name}_GLYPHS, {len(self.glyphs)}, {self.name}_PIXELS, {self.height}, {self.ascent}}};\n")


def disc(draw, size):
    draw.ellipse((0, 0, size - 1, size - 1), fill=255)


def ring(width):
    def drawn(draw, size):
        draw.ellipse((0, 0, size - 1, size - 1), fill=255)
        draw.ellipse((width * 8, width * 8, size - 1 - width * 8, size - 1 - width * 8), fill=0)

    return drawn


def main():
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    sans, serif, folder = sys.argv[1:]

    with open(f"{folder}/glyphs_latin.c", "w", encoding="ascii") as out:
        out.write(HEADER.format(copyright="2022 The Noto Project Authors (https://github.com/notofonts/latin-greek-cyrillic)", license="OFL-1.1", source="Noto Sans"))
        Set("TEXT", 13, 10).text(sans, 500, 11, LATIN).write(out)
        Set("BOLD", 13, 10).text(sans, 700, 11, LATIN).write(out)
        Set("TITLE", 26, 20).text(sans, 700, 22, LATIN).write(out)

    with open(f"{folder}/glyphs_kanji.c", "w", encoding="ascii") as out:
        out.write(HEADER.format(copyright="2017-2024 Adobe (http://www.adobe.com/)", license="OFL-1.1", source="Noto Serif JP"))
        Set("KANJI", 14, 12).centered(serif, 700, 14, PIECES).write(out)
        Set("KANJI_BOARD", 13, 11).centered(serif, 700, 13, PIECES).write(out)
        Set("KANJI_SMALL", 12, 10).centered(serif, 700, 12, PIECES + MARKS).write(out)
        Set("KANJI_LARGE", 28, 24).centered(serif, 700, 28, PIECES).write(out)

    with open(f"{folder}/glyphs_shapes.c", "w", encoding="ascii") as out:
        out.write(HEADER.format(copyright="2026 Beater Studios and the ligungi contributors", license="AGPL-3.0-or-later", source="its own drawings"))
        shapes = Set("SHAPES", 0, 0)
        for code, size in ((1, 19), (2, 17), (3, 37)):
            shapes.shape(code * 2 - 1, size, disc)
            shapes.shape(code * 2, size, ring(1))
        shapes.shape(7, 7, disc)
        shapes.shape(8, 19, ring(2))
        shapes.write(out)


main()
