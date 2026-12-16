// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Emblem, EmblemSymbol } from '@ligungi/protocol';

/*
 * The emblem symbols, drawn for ligungi on a 100 by 100 grid as one-color silhouettes. Shapes of class `f` take the
 * symbol's color and those of class `b` cut it out with the background's; `fs` and `bs` are the same, as strokes.
 */
const f = (d: string) => `<path class="f" d="${d}"/>`;
const b = (d: string) => `<path class="b" d="${d}"/>`;
const fs = (d: string, width: number) => `<path class="fs" stroke-width="${width}" d="${d}"/>`;
const bs = (d: string, width: number) => `<path class="bs" stroke-width="${width}" d="${d}"/>`;
const ellipse =
  (kind: 'f' | 'b') =>
  (x: number, y: number, rx: number, ry = rx, turn = 0) =>
    `<ellipse class="${kind}" cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"${turn ? ` transform="rotate(${turn} ${x} ${y})"` : ''}/>`;
const fe = ellipse('f');
const be = ellipse('b');
/** The left half and its mirror image. */
const m = (half: string) => `${half}<g transform="matrix(-1 0 0 1 100 0)">${half}</g>`;
const spin = (times: number, shape: string) =>
  Array.from({ length: times }, (_, i) => `<g transform="rotate(${(360 / times) * i} 50 50)">${shape}</g>`).join('');
const at = (cx: number, cy: number, radius: number, degrees: number): string => {
  const angle = (degrees * Math.PI) / 180;
  return `${(cx + radius * Math.sin(angle)).toFixed(2)} ${(cy - radius * Math.cos(angle)).toFixed(2)}`;
};

const fan = (): string => {
  const [cx, cy] = [50, 78];
  let shapes = '';
  for (let i = 0; i < 9; i++) {
    const from = -68 + i * 15.2;
    const to = from + 14.2;
    const middle = (from + to) / 2;
    const edge = [at(cx, cy, 58, from), at(cx, cy, 60, middle), at(cx, cy, 58, to), at(cx, cy, 27, to), at(cx, cy, 27, from)];
    shapes += f(`M${edge.join('L')}Z`) + fs(`M${cx} ${cy}L${at(cx, cy, 28, middle)}`, 2.6);
  }
  return shapes + fe(cx, cy, 4.5) + be(50, 42, 10);
};

/** The three culms, cut at each node. */
const bamboo = (): string => {
  let shapes = '';
  for (const [x, top, width] of [
    [33, 10, 8],
    [50, 16, 9],
    [67, 24, 7],
  ] as const)
    for (let y = top; y < 88; y += 19) {
      shapes += `<rect class="f" x="${x - width / 2}" y="${y}" width="${width}" height="${Math.min(17, 90 - y)}" rx="1.8"/>`;
    }
  return shapes;
};

export const DRAWINGS: Readonly<Record<EmblemSymbol, string>> = {
  fox:
    m(f('M50 86L31 66Q19 54 19 42L21 13L41 30Q46 28.5 50.2 28.5V86Z')) +
    m(b('M50.2 80L34 63Q26 55 24 48Q38 47 45 60L50.2 70Z') + b('M26 22L36 31L26 39Z') + b('M31 42Q40 40 43 49Q34 50 31 42Z')) +
    fe(50, 79, 5, 4),
  tiger:
    m(fe(27, 25, 10) + f('M50.2 20C30 20 17 33 18 52C18 72 32 86 50.2 86Z')) +
    m(
      be(27, 25, 4.5) +
        b('M50.2 24H46.5L50.2 40Z') +
        b('M36 25L42 23.5L43.5 37Z') +
        b('M16 48L32 52L17 56Z') +
        b('M18 62L32 60L22 70Z') +
        be(36, 46, 5, 4, 18) +
        b('M50.2 56Q44 54 42 60Q31 62 33 71Q36 80 50.2 79Z'),
    ) +
    m(fe(37, 46, 2) + fs('M50 66V71Q45 76 40 72', 2.4)) +
    f('M43 58H57L50 67Z'),
  owl:
    m(f('M50.2 88C30 88 21 72 21 52V16Q32 24 50.2 24Z')) +
    m(be(38, 41, 11.5) + fe(39.5, 41, 5.5) + bs('M27 60Q27 76 38 83', 2.4)) +
    b('M50 46L55 53L50 61L45 53Z') +
    bs('M41 66q3 4 6 0M53 66q3 4 6 0M47 74q3 4 6 0M38 74q2 3 5 1M57 75q3 2 5-1', 2.2),
  rabbit:
    m(fe(38, 28, 8, 20, -8) + f('M50.2 41C32 41 25 53 25 65C25 79 36 87 50.2 87Z')) +
    m(be(38, 29, 3.4, 14, -8) + be(39, 61, 3.6, 4.6) + bs('M50 74Q45 79 41 75', 2.4)) +
    b('M45.5 68H54.5L50 74Z'),
  cat:
    fs('M66 78Q86 78 82 60Q79 51 85 44', 6.5) +
    m(f('M50.2 40C36 46 30 62 32 86H50.2Z') + f('M31 13L43 21H50.2V50C38 50 30 43 30 32Z')) +
    m(b('M35.5 31Q42 28 45 34Q38 37 35.5 31Z') + bs('M43 86V74', 2.4)) +
    b('M47 39H53L50 42.5Z'),
  crane:
    fs('M54 66V90M63 64V78L55 82M49 90H56', 2.6) +
    fs('M45 55C28 48 30 37 37 31C43 25 41 16 34 17', 5.5) +
    fe(34, 18.5, 5.5, 5) +
    f('M31 15L11 22L31 23Z') +
    f('M39 54C43 41 58 37 70 46C78 52 84 60 90 73C78 72 73 71 66 71C50 72 37 68 39 54Z') +
    bs('M51 53Q65 52 79 66M51 60Q62 60 70 67', 2.4) +
    be(33, 17.5, 1.3),
  carp:
    f('M12 36C13 60 33 80 57 78C66 77 72 73 76 67Q84 76 95 77Q88 66 88 56Q89 45 95 35Q80 40 71 54C62 58 54 52 49 41C42 24 22 16 12 36Z') +
    f('M48 32C56 25 72 31 71 49L62 52C56 49 52 43 48 32Z') +
    f('M31 67Q21 77 24 91Q40 88 45 77Z') +
    bs('M49 35Q53 47 63 53', 2.4) +
    fs('M13 38Q5 42 7 51M17 46Q11 51 14 59', 2.6) +
    be(24, 34, 2.8) +
    bs('M36 27Q41 42 27 56', 2.6) +
    bs('M41 45q-1 7-7 8M48 51q-1 7-7 8M55 57q-1 6-7 7M42 60q-1 6-7 6M50 65q-1 6-6 6M62 61q0 6-6 7M69 60q0 5-5 7', 2.2) +
    bs('M78 62L88 69M78 57L88 46', 2) +
    bs('M29 80L36 74', 2),
  turtle:
    fe(50, 17, 8, 9.5) +
    m(f('M33 34Q19 20 11 29Q10 40 28 46Z') + f('M31 68Q19 72 19 84Q30 88 40 78Z')) +
    f('M46 80L50 93L54 80Z') +
    fe(50, 54, 26, 29) +
    bs('M50 39L62 46V61L50 68L38 61V46Z', 2.6) +
    bs('M50 39V25M62 46L74 39M62 61L73 69M50 68V83M38 61L27 69M38 46L26 39', 2.6) +
    be(46.5, 14, 1.4) +
    be(53.5, 14, 1.4),
  butterfly:
    m(f('M48 48C42 25 19 11 11 20C6 36 20 54 48 52Z') + f('M48 54C28 54 17 64 22 77C30 91 46 76 48.5 60Z') + fs('M49 36Q45 22 37 18', 2.2)) +
    m(be(24, 31, 5.5, 5) + bs('M44 47Q37 37 30 36', 2) + be(31, 71, 4.5)) +
    fe(50, 52, 3.4, 18),
  dragonfly:
    m(f('M48 35C36 21 14 18 9 25C10 34 30 40 48 40Z') + f('M48 43C32 42 14 49 13 57C21 63 38 54 48 47Z') + bs('M44 36Q30 28 18 27M44 45Q32 47 22 54', 1.6)) +
    fe(46, 23, 5) +
    fe(54, 23, 5) +
    fe(50, 36, 5.5, 11) +
    f('M47 46H53L52 90Q50 93 48 90Z') +
    bs('M46 56H54M46 65H54M46 74H54M46 82H54', 1.8),
  wave:
    f('M8 80C9 44 32 17 62 20C79 22 89 34 88 47C82 39 76 37 70 40C77 45 78 53 73 60C69 51 62 48 55 52C47 58 53 72 92 74V80Z') +
    bs('M19 74C21 51 36 31 59 30M31 74C32 58 41 42 58 40M43 75C41 64 44 54 52 49', 2.6) +
    fe(81, 22, 3.2) +
    fe(90, 32, 2.4) +
    fe(84, 62, 2.6) +
    f('M8 84Q20 78 30 84T52 84T74 84T92 84V90H8Z'),
  moon:
    f('M56 12A38 38 0 1 0 88 60A31 31 0 1 1 56 12Z') +
    f('M72 18L75.5 28.5L86 32L75.5 35.5L72 46L68.5 35.5L58 32L68.5 28.5Z') +
    f('M90 10L91.8 15.2L97 17L91.8 18.800L90 24L88.2 18.800L83 17L88.2 15.2Z'),
  mountain: fe(76, 26, 11) + f('M4 84L37 29Q43 20 49 29L92 84Z') + bs('M22 47L31 54L37 46L43 56L49 46L56 54L66 49', 3.6),
  bamboo:
    bamboo() +
    f('M70 41Q84 30 92 34Q84 45 70 43Z') +
    f('M70 43Q86 46 88 56Q76 55 70 45Z') +
    f('M30 47Q16 36 8 41Q16 51 30 49Z') +
    f('M30 49Q15 53 13 63Q25 62 30 51Z') +
    f('M54 34Q62 20 73 18Q70 31 55 36Z'),
  pine:
    f('M46 50H54L57 91H43Z') +
    [
      [50, 24, 1],
      [50, 45, 1.35],
      [50, 67, 1.65],
    ]
      .map(
        ([x, y, k]) =>
          `<g transform="translate(${x} ${y}) scale(${k})"><path class="b" d="M-24 9C-27-2-17-8-13-5C-12-17 12-17 13-5C17-8 27-2 24 9Z"/><path class="f" d="M-21 7C-24-1-16-6-12-3C-11-14 11-14 12-3C16-6 24-1 21 7Z"/><path class="bs" stroke-width="1.5" d="M0 3V-5M-5 3L-8-2M5 3L8-2"/></g>`,
      )
      .join(''),
  blossom: spin(5, f('M50 50C32 36 34 16 43 10L50 17L57 10C66 16 68 36 50 50Z') + bs('M50 46V31', 1.8) + be(50, 29, 2.4)) + be(50, 50, 5) + fe(50, 50, 2.6),
  ginkgo:
    f(
      'M50 68C36 66 18 60 9 45C13 41 14 38 18 35C20 30 25 29 28 25C33 24 37 19 46 18Q50 30 50 42Q50 30 54 18C63 19 67 24 72 25C75 29 80 30 82 35C86 38 87 41 91 45C82 60 64 66 50 68Z',
    ) +
    fs('M50 66Q50 82 58 91', 4) +
    bs('M47 60Q36 52 23 47M48 57Q40 46 32 36M49 53Q46 42 41 32M53 60Q64 52 77 47M52 57Q60 46 68 36M51 53Q54 42 59 32', 1.8),
  snow: spin(6, fs('M50 50V11M50 24L41 16M50 24L59 16M50 36L41 28M50 36L59 28', 4)) + be(50, 50, 3),
  kitsune:
    m(f('M50.2 89C40 86 34 74 29 66C21 54 22 42 25 34L23 8Q36 14 41 26Q46 24 50.2 24Z') + fs('M24 50Q13 56 14 72M14 72L10 84M14 72L18 84', 2.4)) +
    m(b('M28 16Q35 20 36 28L29 33Z') + bs('M29 49Q37 42 44 51', 3.4) + bs('M29 60L39 63M32 68L40 68', 2.2)) +
    b('M50 30Q56 38 50 46Q44 38 50 30Z') +
    b('M46.5 74H53.5L50 79Z') +
    bs('M44 81Q50 86 56 81', 2),
  oni:
    m(f('M27 35Q15 24 19 7Q27 19 40 25Z') + f('M50.2 24C30 24 20 36 20 52C20 64 24 70 28 74C32 84 40 90 50.2 90Z') + fe(18, 54, 5, 7)) +
    m(b('M26 41L45 49V53Q32 51 26 45Z') + be(36, 55.5, 5.5, 4.5) + fe(37, 56, 2) + b('M50.2 70Q36 68 30 72Q33 83 50.2 83Z')) +
    m(f('M33 70L38 70L36 79Z') + fs('M43 70V84', 1.8)) +
    be(45.5, 63, 2.2, 1.7) +
    be(54.5, 63, 2.2, 1.7) +
    bs('M46 32Q50 38 54 32', 2.4),
  tengu:
    f('M44 24C60 14 84 24 86 48C88 70 76 88 56 88C46 88 41 82 41 76L45 72L40 68L43 61L12 54Q5 51 7 46Q9 41 16 42L42 45Q39 33 44 24Z') +
    f('M52 18L60 7L73 13L70 22Z') +
    b('M44 37Q52 30 63 34L60 40Q52 37 46 42Z') +
    be(54, 47, 5, 3.4, -8) +
    fe(53, 47, 1.8) +
    bs('M43 70Q52 72 58 65', 2.6) +
    bs('M64 88Q60 76 66 66M74 82Q70 72 74 60', 2.4) +
    be(74, 46, 3, 5),
  noh:
    m(f('M50.2 8C24 8 13 28 15 54C16 70 22 80 28 86Q34 80 33 70L50.2 40Z')) +
    m(b('M50.2 20C33 25 24 38 25 54C26 78 40 93 50.2 93Z')) +
    m(f('M50.2 25C36 29 28 40 29 54C30 76 42 89 50.2 89Z')) +
    bs('M50 6V24', 2.6) +
    m(be(40, 41, 4.6, 2.6, -12) + bs('M34 54Q40 49 46 54', 4)) +
    bs('M47 64Q50 67 53 64', 2.6) +
    b('M40 73Q45 69.5 50 72Q55 69.5 60 73Q50 82 40 73Z'),
  fan: fan(),
  lantern:
    fs('M50 6V14', 3) +
    `<rect class="f" x="37" y="13" width="26" height="7" rx="2"/><rect class="f" x="37" y="73" width="26" height="7" rx="2"/>` +
    fe(50, 46.5, 29, 27) +
    bs('M25 33Q50 39 75 33M21 43Q50 49 79 43M21 53Q50 59 79 53M27 63Q50 69 73 63', 2.2) +
    fs('M50 80V93M44 81V89M56 81V89', 2.6),
  bell: fs('M50 26C38 20 37 8 50 8C63 8 62 20 50 26', 4.5) + fe(50, 57, 30) + bs('M20 53H80M20 59H80', 2.6) + bs('M50 70V88', 4) + be(50, 69, 5),
  umbrella:
    fs('M50 46V84Q50 91 43 90', 4) +
    f('M50 12L54 18C76 21 90 36 93 54Q85 48 77 54Q69 47 60 54Q50 47 40 54Q31 47 23 54Q15 48 7 54C10 36 24 21 46 18Z') +
    bs('M50 20V49M48 20Q33 32 24 52M52 20Q67 32 76 52M49 20Q42 34 40 52M51 20Q58 34 60 52', 1.9) +
    bs('M20 38Q50 28 80 38', 1.9),
  kettle:
    fs('M27 42C25 4 75 4 73 42', 4.5) +
    `<rect class="f" x="45" y="27" width="10" height="6" rx="3"/>` +
    f('M36 38Q50 29 64 38Z') +
    f('M26 41H74C88 52 86 76 72 85H28C20 80 16 72 16 64L5 50Q4 45 9 45L21 50Q22 45 26 41Z') +
    bs('M24 47H76', 2.2) +
    [
      [34, 58],
      [44, 58],
      [54, 58],
      [64, 58],
      [39, 67],
      [49, 67],
      [59, 67],
      [69, 67],
      [34, 76],
      [44, 76],
      [54, 76],
      [64, 76],
    ]
      .map(([x, y]) => be(x!, y!, 1.9))
      .join(''),
  daruma:
    f('M50 9C76 9 88 32 87 54C86 78 72 90 50 90C28 90 14 78 13 54C12 32 24 9 50 9Z') +
    b('M50 26C62 20 76 26 76 41C76 57 64 63 50 63C36 63 24 57 24 41C24 26 38 20 50 26Z') +
    m(f('M29 34Q36 25 46 33Q38 33 31 39Z') + fe(38.5, 43, 5.5) + be(38.5, 43, 2.2) + fs('M47 55Q38 53 34 58', 2.2)) +
    fs('M46 57H54', 2.4) +
    m(bs('M30 70Q38 82 47 83M22 64Q26 78 36 84', 2.4)),
  beetle:
    f('M47 34V20Q47 14 38 8L43 6Q50 9 50 13Q50 9 57 6L62 8Q53 14 53 20V34Z') +
    m(
      fs('M32 44L18 37L13 27M28 58H13L7 66M32 71L19 80L18 91', 4) +
        f('M50.2 29Q35 30 33 42Q40 46 50.2 46Z') +
        f('M48.8 49Q36 49 29 46Q23 60 30 75Q38 89 48.8 90Z'),
    ) +
    m(bs('M40 55Q35 66 42 80', 2.2)) +
    be(43, 38, 1.8) +
    be(57, 38, 1.8),
  flame:
    f('M52 6C56 24 80 34 80 60C80 79 67 91 50 91C33 91 20 79 20 61C20 48 28 40 32 28C39 32 41 38 41 44C49 36 53 22 52 6Z') +
    b('M51 44C54 54 66 58 66 70C66 79 59 85 50 85C41 85 34 79 34 70C34 63 38 59 40 54C44 56 45 59 45 62C49 57 51 51 51 44Z') +
    f('M50 64C52 69 57 71 57 76C57 80 54 82 50 82C46 82 43 80 43 76C43 71 49 70 50 64Z'),
  dragon:
    m(
      fs('M40 32Q36 20 23 15M33 22Q35 13 32 7', 4.5) +
        f('M32 38L12 30L21 44L7 48L21 57L10 67L27 67L23 79L38 70Z') +
        f('M50.2 28Q36 28 31 40L29 54L38 66L39 80Q43 89 50.2 89Z') +
        fs('M38 78Q24 80 22 92', 2.6),
    ) +
    m(b('M32 45L46 53Q39 58 33 52Z') + be(45, 76, 2.4, 1.8) + bs('M41 63Q46 60 48 66', 2)) +
    b('M50 32L54 40L50 48L46 40Z') +
    bs('M42 83Q50 79 58 83', 2.2),
  phoenix:
    m(
      f('M48 46C37 42 22 28 10 10C6 25 11 35 18 41L8 38C10 48 17 54 26 56L18 58C26 66 38 65 48 59Z') +
        bs('M43 48Q28 40 18 26M42 54Q30 51 20 45', 1.9) +
        fs('M48 62Q44 76 30 82', 3.6) +
        fe(27, 82, 5.5, 4.5, -20) +
        be(27, 82, 2),
    ) +
    fs('M50 60V82', 3.8) +
    fe(50, 86, 5, 6.5) +
    be(50, 86, 2) +
    f('M50 24C58 30 58 56 50 66C42 56 42 30 50 24Z') +
    fe(50, 24, 6.5) +
    f('M45 22L36 27L46 28Z') +
    fs('M50 18Q48 10 52 6M54 19Q56 12 61 10', 2.4) +
    be(48, 23, 1.4),
};

const waves = [0, 5, 10, 15, 20]
  .flatMap((y, row) => (row % 2 ? [-10, 10, 30] : [0, 20]).map((x) => [x, y + 5] as const))
  .map(([x, y]) => `<circle class="b" cx="${x}" cy="${y}" r="10"/>${[9.2, 6, 2.8].map((r) => `<circle class="ps" cx="${x}" cy="${y}" r="${r}"/>`).join('')}`)
  .join('');
/** The hemp leaf pattern of Japanese textiles: six-pointed stars sharing their points. */
const stars = [
  [0, 0],
  [20, 0],
  [10, 17.32],
  [0, 34.64],
  [20, 34.64],
]
  .flatMap(([x, y]) =>
    [0, 60, 120, 180, 240, 300].map((turn) => {
      const near = at(x!, y!, 11.547, turn);
      const right = at(x!, y!, 20, turn + 30);
      return `<path class="ps" d="M${x} ${y}L${near}M${x} ${y}L${right}M${near}L${right}M${near}L${at(x!, y!, 20, turn - 30)}"/>`;
    }),
  )
  .join('');
const rings = [
  [0, 0],
  [20, 0],
  [0, 20],
  [20, 20],
  [10, 10],
]
  .map(([x, y]) => `<circle class="ps" cx="${x}" cy="${y}" r="10"/>`)
  .join('');

/** The tile each background pattern repeats; `plain` has none. */
export const PATTERNS: Readonly<Record<Emblem['pattern'], { readonly width: number; readonly height: number; readonly tile: string } | null>> = {
  plain: null,
  waves: { width: 20, height: 20, tile: waves },
  stars: { width: 20, height: 34.64, tile: stars },
  scales: { width: 16, height: 14, tile: '<path class="pf" d="M0 14L8 0L16 14Z"/>' },
  checks: { width: 20, height: 20, tile: '<path class="pf" d="M0 0H10V10H0ZM10 10H20V20H10Z"/>' },
  rings: { width: 20, height: 20, tile: rings },
};

/** Background and symbol colors, each pair over 6 to 1 in contrast. `shine`: the light and dark ends of a gradient. */
export const COLORS: Readonly<
  Record<Emblem['color'], { readonly ground: string; readonly symbol: string; readonly shine?: readonly [light: string, dark: string] }>
> = {
  indigo: { ground: '#1f3a5f', symbol: '#f2e9d8' },
  carmine: { ground: '#8f2438', symbol: '#f8e6d4' },
  moss: { ground: '#3d5a34', symbol: '#f0ecd0' },
  plum: { ground: '#54325f', symbol: '#f3dff0' },
  charcoal: { ground: '#2c2b2a', symbol: '#e9e2d5' },
  teal: { ground: '#12555a', symbol: '#dff3ea' },
  sand: { ground: '#ead9b5', symbol: '#5a3320' },
  rose: { ground: '#f4cfd4', symbol: '#7c2140' },
  sky: { ground: '#c3dcee', symbol: '#1d4468' },
  saffron: { ground: '#e8ab3a', symbol: '#3b2410' },
  gold: { ground: '#dfae3c', symbol: '#2f1d05', shine: ['#fff3b8', '#a8700f'] },
  night: { ground: '#191233', symbol: '#cdbcff', shine: ['#4a3590', '#0a0717'] },
};

/** The face and the edge of each metal frame. */
export const METALS = { bronze: ['#e3a46c', '#8a4f22'], silver: ['#eef1f4', '#8b929b'], gold: ['#f8d969', '#a97812'] } as const;
