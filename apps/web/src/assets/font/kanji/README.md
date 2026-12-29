# Kanji fonts for the pieces

Subsets of four fonts from [Google Fonts](https://github.com/google/fonts), each cut down to the 14 kanji of the Gungi pieces (帥大中小侍槍馬忍砦兵砲弓筒謀) and saved as WOFF2. The variable fonts were fixed at one weight first. Every subset was renamed in its name table (`ligungi kanji ...`) because it is a modified version; the copyright and license notices inside the files are kept.

All four are licensed under the [SIL Open Font License 1.1](https://openfontlicense.org), which allows bundling them with ligungi (AGPL-3.0-or-later). The full license of each font is in the `OFL-*.txt` file next to it.

| File | Font | Weight | Copyright | License |
|---|---|---|---|---|
| `kanji-brush.woff2` | Yuji Syuku | 400 | 2021 The Yuji Project Authors (https://github.com/Kinutafontfactory/Yuji) | [OFL-yuji-syuku.txt](OFL-yuji-syuku.txt) |
| `kanji-serif.woff2` | Noto Serif JP | 700 | 2012 Google Inc. | [OFL-noto-serif-jp.txt](OFL-noto-serif-jp.txt) |
| `kanji-gothic.woff2` | Noto Sans JP | 900 | 2014-2021 Adobe, with Reserved Font Name 'Source' | [OFL-noto-sans-jp.txt](OFL-noto-sans-jp.txt) |
| `kanji-pop.woff2` | Potta One | 400 | 2020 The Potta Project Authors (https://github.com/go108go/Potta) | [OFL-potta-one.txt](OFL-potta-one.txt) |

To rebuild a subset, use `pyftsubset` from fontTools with `--text` set to the 14 kanji and `--flavor=woff2`, after `fontTools.varLib.instancer` for the variable fonts.

## The seals of how a game ended

`src/game/endSeals.ts` has the outlines of five words (詰み, 投了, 時間切れ, 千日手 and 引き分け) taken from Noto Serif JP at weight 900, as SVG paths, under the same license as the subset above ([OFL-noto-serif-jp.txt](OFL-noto-serif-jp.txt)). To make them again: fix the font at that weight with `fontTools.varLib.instancer`, then draw each character with `SVGPathPen` through a `TransformPen` that turns the em box (from 0.12 below the baseline to 0.88 above it) into a cell 27 units wide and high, in a seal 72 units high with a margin of 6. Two characters go in one column, four in two columns read from the right, and the three of 千日手 in one column of cells 25.5 wide and 21.5 high.
