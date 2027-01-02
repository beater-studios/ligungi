# SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Draws the letters, the kanji, the pieces and the shapes of the game as small pictures and writes them as C.

    python glyphs.py <Noto Sans, variable> <Noto Sans beyond Latin, variable> <Noto Serif JP, variable> <the site's icons.ts> <the site's logo.svg> <the studio's mark> <the content's texts.tsv> <folder of the C files>

A console has no fonts, so each character the game shows is kept as a picture: 4 bits of coverage per pixel, which the
game blends with a color. It writes `glyphs_latin.c` (Noto Sans: the texts, with the long vowels of the pieces'
Japanese readings, and the characters of the site's texts in ../../content/texts.tsv that are not Latin, as the kanji
the rules name, from Noto Serif JP), `glyphs_kanji.c`
(Noto Serif JP: the pieces as kanji and the marks of the rulebook notation), `glyphs_pieces.c` (the site's illustrated pieces and its
logo) and `glyphs_shapes.c` (the discs and the koma of the pieces, the marks on the board and the stars, drawn here, and the
studio's mark).
The C files are kept in the repository, so building the game needs neither this script nor the fonts. It needs Pillow,
fontTools, brotli and resvg-py.

Noto Sans is the site's own files, apps/web/src/assets/font/noto-sans-latin.woff2 and, for what is beyond Latin,
noto-sans-latin-ext.woff2 beside it. Noto Serif JP, whole, is
`ofl/notoserifjp/NotoSerifJP[wght].ttf` of https://github.com/google/fonts. The illustrated pieces are
packages/@ligungi/board/src/icons.ts, the logo is apps/web/src/assets/logo.svg and the studio's mark, its monogram
over its name, white on black, is ../studio.png.
"""

import io
import math
import re
import sys
import tempfile

import resvg_py
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from PIL import Image, ImageDraw, ImageFont

PIECES = "帥大中小侍槍馬忍砦兵砲弓筒謀"
# Placed from the hand, captures, betrays, and "done" declared: the marks of the rulebook notation.
MARKS = "新取返済み"
# What the game writes that no text of the site has: the long vowels of the Japanese readings of the pieces, and the
# mark of a betrayal in the moves written with names.
READINGS = "ŌōŪū"
BETRAYAL = "⇄"
LATIN = "".join(chr(code) for code in list(range(0x20, 0x7F)) + list(range(0xA1, 0x100))) + "…‹›"
ROLES = ["marshal", "general", "lieutenant", "major", "samurai", "lancer", "rider", "spy", "fortress", "soldier", "cannon", "archer", "musketeer", "tactician"]

HEADER = """{copyright}
/* SPDX-License-Identifier: {license} */

/* Written by tools/glyphs.py from {source}: do not edit. */
#include "glyphs.h"
"""

NOTO_SANS = "2022 The Noto Project Authors (https://github.com/notofonts/latin-greek-cyrillic)"
NOTO_SERIF = "2017-2024 Adobe (http://www.adobe.com/)"
OURS = "2026 Beater Studios and the ligungi contributors"


def header(copyrights, license, source):
    return HEADER.format(copyright="\n".join(f"/* SPDX-FileCopyrightText: {holder} */" for holder in copyrights), license=license, source=source)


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
        """`advance` is how far the next glyph goes, in pixels: it is kept in quarters of one."""
        advance = int(advance * 4 + 0.5)
        box = image.getbbox()
        if box:
            image = image.crop(box)
            left += box[0]
            top += box[1]
        else:
            image = Image.new("L", (0, 0))
        if not (-128 <= left <= 127 and -128 <= top <= 127 and advance <= 255 and len(self.pixels) < 65536):
            sys.exit(f"{self.name}: a glyph does not fit the numbers it is kept in")
        self.glyphs.append((code, image.width, image.height, left, top, advance, len(self.pixels)))
        self.pixels.extend(packed(image))

    def text(self, source, weight, size, characters):
        font = ImageFont.truetype(instance(source, weight), size)
        for character in sorted(set(characters)):
            image = Image.new("L", (size * 3, size * 3), 0)
            ImageDraw.Draw(image).text((size, size), character, font=font, fill=255, anchor="ls")
            self.add(ord(character), image, -size, -size, font.getlength(character))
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


def drawn(svg, size, **options):
    """An SVG drawn eight times larger and brought down, as the shapes are."""
    png = resvg_py.svg_to_bytes(svg_string=svg, width=size * 8, height=size * 8, **options)
    return Image.open(io.BytesIO(bytes(png))).convert("RGBA").resize((size, size), Image.LANCZOS)


def pieces(source):
    """The illustrated pieces of the site, role by role: the inner markup of each icon, in a disc of 100 units."""
    text = open(source, encoding="utf-8").read()
    text = text[text.index("export const PIECE_ICONS") : text.index("export const TRACE_ICONS")]
    found = dict(re.findall(r"^\s+(\w+): `(.*?)`,$", text, re.M | re.S))
    return [found[role] for role in ROLES]


def piece(markup, size, scale):
    """The ink of an icon as coverage: its details are cut out of it, so the disc shows through on both sides."""
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-50 -50 100 100"><style>.gg-cut{fill:#000} .gg-cut [stroke]{stroke:#000}</style>'
        f'<rect x="-50" y="-50" width="100" height="100" fill="#000"/><g fill="#fff" transform="scale({scale})">{markup}</g></svg>'
    )
    return drawn(svg, size).convert("L")


def write_image(out, name, image):
    """A picture in color: 15 bits a pixel, and its coverage kept as a glyph's is."""
    data = image.tobytes()
    colors = [(data[at + 2] >> 3) << 10 | (data[at + 1] >> 3) << 5 | (data[at] >> 3) | 0x8000 for at in range(0, len(data), 4)]
    cover = packed(image.getchannel("A"))
    out.write(f"\nstatic const uint16_t {name}_COLORS[] = {{")
    for at in range(0, len(colors), 16):
        out.write("\n    " + " ".join(f"0x{value:04X}," for value in colors[at : at + 16]))
    out.write("\n};\n")
    out.write(f"\nstatic const uint8_t {name}_COVER[] = {{")
    for at in range(0, len(cover), 24):
        out.write("\n    " + " ".join(f"0x{byte:02X}," for byte in cover[at : at + 24]))
    out.write("\n};\n")
    out.write(f"\nconst lg_image LG_IMAGE_{name} = {{{image.width}, {image.height}, {name}_COLORS, {name}_COVER}};\n")


def disc(draw, size):
    draw.ellipse((0, 0, size - 1, size - 1), fill=255)


def ring(width):
    def drawn(draw, size):
        draw.ellipse((0, 0, size - 1, size - 1), fill=255)
        draw.ellipse((width * 8, width * 8, size - 1 - width * 8, size - 1 - width * 8), fill=0)

    return drawn


def koma(down, inset=0):
    """The wooden piece of shogi, which points at the opponent: five corners, or their edge alone with an inset."""
    corners = ((0.5, 0.02), (0.87, 0.26), (0.96, 0.98), (0.04, 0.98), (0.13, 0.26))

    def points(size, by):
        middle = size / 2
        found = []
        for x, y in corners:
            x, y = x * size, (1 - y if down else y) * size
            # Towards the middle by so many pixels, which is close enough to an edge of even width at these sizes.
            reach = math.hypot(x - middle, y - middle)
            found.append((x + (middle - x) * by / reach, y + (middle - y) * by / reach))
        return found

    def drawn(draw, size):
        draw.polygon(points(size, 0), fill=255)
        if inset:
            draw.polygon(points(size, inset * 8 * 1.4), fill=0)

    return drawn


def star(draw, size):
    points = []
    for corner in range(10):
        reach = (size / 2 - 4) * (1 if corner % 2 == 0 else 0.45)
        angle = math.pi * (corner / 5 - 0.5)
        points.append((size / 2 + reach * math.cos(angle), size / 2 + 2 + reach * math.sin(angle)))
    draw.polygon(points, fill=255)


def beyond_latin(texts, sans):
    """The characters of the site's texts that the Latin set lacks: those Noto Sans has, and the others."""
    found = sorted(set(open(texts, encoding="utf-8").read()) - set(LATIN) - set(READINGS) - set("\t\n"))
    known = TTFont(sans).getBestCmap()
    return "".join(c for c in found if ord(c) in known), "".join(c for c in found if ord(c) not in known)


def main():
    if len(sys.argv) != 9:
        sys.exit(__doc__)
    sans, wider, serif, icons, logo, studio, texts, folder = sys.argv[1:]
    more, other = beyond_latin(texts, sans)
    other = "".join(sorted(set(other + BETRAYAL)))

    with open(f"{folder}/glyphs_latin.c", "w", encoding="ascii") as out:
        out.write(header([NOTO_SANS, NOTO_SERIF], "OFL-1.1", "Noto Sans and, for what the site's texts have beyond Latin, Noto Serif JP"))
        # What the site's texts have beyond Latin is drawn with the font of the pieces, a little smaller to sit in a line.
        Set("TEXT", 14, 11).text(sans, 500, 12, LATIN + more).text(wider, 500, 12, READINGS).text(serif, 500, 11, other).write(out)
        Set("BOLD", 14, 11).text(sans, 700, 12, LATIN + more).text(wider, 700, 12, READINGS).text(serif, 700, 11, other).write(out)
        Set("HEAD", 18, 14).text(sans, 700, 15, LATIN + more).text(wider, 700, 15, READINGS).text(serif, 700, 14, other).write(out)
        Set("TITLE", 28, 22).text(sans, 700, 24, LATIN).write(out)

    with open(f"{folder}/glyphs_kanji.c", "w", encoding="ascii") as out:
        out.write(header([NOTO_SERIF], "OFL-1.1", "Noto Serif JP"))
        Set("KANJI", 14, 12).centered(serif, 700, 14, PIECES).write(out)
        Set("KANJI_BOARD", 13, 11).centered(serif, 700, 13, PIECES).write(out)
        Set("KANJI_SMALL", 12, 10).centered(serif, 700, 12, PIECES + MARKS).write(out)
        Set("KANJI_LARGE", 28, 24).centered(serif, 700, 28, PIECES).write(out)

    with open(f"{folder}/glyphs_pieces.c", "w", encoding="ascii") as out:
        out.write(header([OURS], "AGPL-3.0-or-later", "the site's illustrated pieces and logo"))
        markup = pieces(icons)
        # The icons are drawn for a disc with the movement guides around them, so alone they are made larger.
        for name, size, scale in (("ICON", 19, 2.1), ("ICON_BOARD", 17, 2.2), ("ICON_LARGE", 37, 2.0)):
            pictures = Set(name, 0, 0)
            for role, inner in enumerate(markup):
                pictures.add(role + 1, piece(inner, size, scale), -(size // 2), -(size // 2), size)
            pictures.write(out)
        # The kanji of the logo is drawn with the same font as the pieces, whatever fonts this computer has.
        with tempfile.NamedTemporaryFile(suffix=".ttf") as font:
            font.write(instance(serif, 700).read())
            font.flush()
            svg = open(logo, encoding="utf-8").read()
            write_image(out, "LOGO", drawn(svg, 56, skip_system_fonts=True, font_files=[font.name], serif_family="Noto Serif JP"))
            write_image(out, "LOGO_SMALL", drawn(svg, 16, skip_system_fonts=True, font_files=[font.name], serif_family="Noto Serif JP"))

    with open(f"{folder}/glyphs_shapes.c", "w", encoding="ascii") as out:
        out.write(header([OURS], "AGPL-3.0-or-later", "its own drawings and the studio's mark"))
        shapes = Set("SHAPES", 0, 0)
        for code, size in ((1, 19), (2, 17), (3, 37)):
            shapes.shape(code * 2 - 1, size, disc)
            shapes.shape(code * 2, size, ring(1))
        shapes.shape(7, 7, disc)
        shapes.shape(8, 19, ring(2))
        shapes.shape(9, 11, disc)
        shapes.shape(10, 11, ring(1))
        # The studio's mark is coverage as the shapes are, so it takes whatever color it is drawn in. It is drawn
        # alone, so it says nothing of where a next glyph would go.
        mark = Image.open(studio).convert("L")
        mark = mark.resize((216, round(mark.height * 216 / mark.width)), Image.LANCZOS)
        shapes.add(11, mark, -(mark.width // 2), -(mark.height // 2), 0)
        shapes.shape(12, 11, star)
        shapes.shape(13, 15, star)
        # The koma in the three sizes of a piece: whole and its edge, pointing up the board and then down it.
        for index, size in enumerate((19, 17, 37)):
            for turn, down in enumerate((False, True)):
                shapes.shape(14 + index * 4 + turn * 2, size, koma(down))
                shapes.shape(15 + index * 4 + turn * 2, size, koma(down, 1))
        shapes.write(out)


main()
