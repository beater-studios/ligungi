// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The puzzles of the day as each release drew them. The date draws among the puzzles of the collection, so another
 * collection draws others for the same dates. A day on which a new release changed its puzzle has both; from
 * December 29 on, a day has the one of 0.28.0 and the one of the release after it, as the upgrade can come on any day.
 */
export const PAST_DAILY_PUZZLES: Readonly<Record<string, readonly string[]>> = {
  '2026-11-16': ['21092b17'],
  '2026-11-17': ['8e4adcbc'],
  '2026-11-18': ['9f9e82a2'],
  '2026-11-19': ['0a5b918e'],
  '2026-11-20': ['a649ca73'],
  '2026-11-21': ['3aecfdb6'],
  '2026-11-22': ['cf87b3b2'],
  '2026-11-23': ['6e463c30'],
  '2026-11-24': ['f5fe26e5'],
  '2026-11-25': ['93f0aeee'],
  '2026-11-26': ['24d92af1'],
  '2026-11-27': ['0dfe5232'],
  '2026-11-28': ['a3610b3f'],
  '2026-11-29': ['38e4fe76'],
  '2026-11-30': ['0960a1a1'],
  '2026-12-01': ['e150ace8'],
  '2026-12-02': ['4a464718'],
  '2026-12-03': ['b6679972'],
  '2026-12-04': ['c8509e09'],
  '2026-12-05': ['35dbe606'],
  '2026-12-06': ['a33cd90c'],
  '2026-12-07': ['0c90a9f5'],
  '2026-12-08': ['c9250434'],
  '2026-12-09': ['3892d102'],
  '2026-12-10': ['142ceebc'],
  '2026-12-11': ['a838cccd'],
  '2026-12-12': ['3c648bb4'],
  '2026-12-13': ['d230e6b1'],
  '2026-12-14': ['702a762f', '055e48af'],
  '2026-12-15': ['a5bc08e8'],
  '2026-12-16': ['4699c58a', '9eb06b0c'],
  '2026-12-17': ['be404b70'],
  '2026-12-18': ['ccd16c39', '4afc6fbc', 'b26e2117'],
  '2026-12-19': ['6d32bbc7'],
  '2026-12-20': ['8987aa7c'],
  '2026-12-21': ['d118bea7'],
  '2026-12-22': ['e85d142d'],
  '2026-12-23': ['3aa5a2b8', 'eb7c58ad'],
  '2026-12-24': ['4953d08b'],
  '2026-12-25': ['bf83db5d'],
  '2026-12-26': ['5fb69c2a'],
  '2026-12-27': ['cfb23393'],
  '2026-12-28': ['aa2106f8', 'e0f79a04'],
  '2026-12-29': ['eed24684', 'cc0fe67e'],
  '2026-12-30': ['b6919581', '8534ee97'],
  '2026-12-31': ['a74cc06c', '9a5020e0'],
  '2027-01-01': ['c9250434', 'a4fbd74a'],
  '2027-01-02': ['f3f56620', '6e463c30'],
  '2027-01-03': ['e680e01a', '7f0e2f9a'],
  '2027-01-04': ['1aebde25', '424dbfee'],
  '2027-01-05': ['0a58673c', '5b9853a8'],
  '2027-01-06': ['3adc9adb', '19965309'],
  '2027-01-07': ['2aebac0d', '2ef762f1'],
  '2027-01-08': ['6429fc61', '32d821c0'],
  '2027-01-09': ['4ceeea61', '461046ee'],
  '2027-01-10': ['c2ace4b2', '25e30165'],
  '2027-01-11': ['d230e6b1', '1097b777'],
  '2027-01-12': ['a4f3de9e', '4bf2debb'],
  '2027-01-13': ['b24a9283', '3a99e73b'],
  '2027-01-14': ['8627d6b1', '780bed05'],
  '2027-01-15': ['987ebeb6', '6762f7d3'],
  '2027-01-16': ['6aa7e00e', '9d4e2204'],
  '2027-01-17': ['789c4df6', '8d157de9'],
  '2027-01-18': ['456bdbf2', '85e89d54'],
  '2027-01-19': ['597da890', '73ada8b1'],
  '2027-01-20': ['7157a693', 'deaef5af'],
  '2027-01-21': ['650b1f29', 'ef5e4d80'],
  '2027-01-22': ['4f26d932', '0880bfff'],
  '2027-01-23': ['4034aa04', '1fa973cc'],
  '2027-01-24': ['aabab884', '94d7a88d'],
  '2027-01-25': ['9d4e2204', 'a412e94e'],
  '2027-01-26': ['92143167', 'b74c0219'],
  '2027-01-27': ['80394551', 'ccd16c39'],
  '2027-01-28': ['e85d142d', '41d35eed'],
  '2027-01-29': ['d9302db2', '5ac9b641'],
  '2027-01-30': ['15b08ef7', '9c664caa'],
  '2027-01-31': ['28db7db5', '8aaa0038'],
};

const drawn = Object.entries(PAST_DAILY_PUZZLES).flatMap(([day, ids]) => ids.map((id) => `('${day}', '${id}')`));

/**
 * A migration (never edit it or the list above): the first tries won on a day's puzzle before the server kept that day
 * by itself, kept as days solved.
 */
export const KEEP_PAST_DAILY_DAYS = `
  insert or ignore into daily_puzzle_days (user_id, day, puzzle_id, solved_at)
    with drawn (day, puzzle_id) as (values ${drawn.join(', ')})
    select user_id, day, puzzle_id, created_at from puzzle_attempts join drawn using (puzzle_id)
    where win = 1 and day = date(created_at / 1000, 'unixepoch');
`;
