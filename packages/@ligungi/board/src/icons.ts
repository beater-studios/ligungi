// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Role } from '@ligungi/engine';

/**
 * Illustrated piece set: one icon per role, drawn for ligungi (no artwork from the series), after the arms and armor of
 * Sengoku-era Japan; the players chose the set in a vote in December 2026. Inner SVG markup in a 100-unit disc centered
 * on 0, kept inside radius 22 so the movement indicators (from radius 25) never overlap it. One visual language: solid
 * silhouettes, details in a `gg-cut` group (drawn in the disc's color by the stylesheet, so they show on both sides).
 */
export const PIECE_ICONS: Readonly<Record<Role, string>> = {
  // kabuto, the commander's helmet, with kuwagata horns
  marshal: `<path d="M-2.4 -10 C-5.8 -12 -8.4 -15 -8.6 -19.8 L-5.8 -19.6 C-5.6 -16 -3.8 -13.8 -0.6 -12.4 Z"/><path d="M2.4 -10 C5.8 -12 8.4 -15 8.6 -19.8 L5.8 -19.6 C5.6 -16 3.8 -13.8 0.6 -12.4 Z"/><circle cx="0" cy="-11" r="2.6"/><path d="M-11 2 C-11 -6 -6 -10 0 -10 C6 -10 11 -6 11 2 Z"/><path d="M-12.5 3 H12.5 L18.5 11.5 Q0 17 -18.5 11.5 Z"/><path d="M-11 -2 L-17.5 -6.5 L-16.5 3 Z"/><path d="M11 -2 L17.5 -6.5 L16.5 3 Z"/><g class="gg-cut"><rect x="-11" y="-1.4" width="22" height="2.4"/><path d="M-4 -8.6 V-3 M4 -8.6 V-3" fill="none" stroke="#fff" stroke-linecap="round" stroke-width="1.3"/><path d="M-14.6 8.4 Q0 12.2 14.6 8.4" fill="none" stroke="#fff" stroke-linecap="round" stroke-width="1.5"/></g>`,
  // three rank stars
  general: `<polygon points="0.0,-17.5 2.5,-11.5 9.0,-10.9 4.1,-6.7 5.6,-0.3 0.0,-3.7 -5.6,-0.3 -4.1,-6.7 -9.0,-10.9 -2.5,-11.5"/><polygon points="-10.0,-2.0 -7.5,4.0 -1.0,4.6 -5.9,8.8 -4.4,15.2 -10.0,11.8 -15.6,15.2 -14.1,8.8 -19.0,4.6 -12.5,4.0"/><polygon points="10.0,-2.0 12.5,4.0 19.0,4.6 14.1,8.8 15.6,15.2 10.0,11.8 4.4,15.2 5.9,8.8 1.0,4.6 7.5,4.0"/>`,
  // two rank stars
  lieutenant: `<polygon points="-9.0,-10.5 -6.2,-3.8 1.0,-3.2 -4.5,1.5 -2.8,8.5 -9.0,4.7 -15.2,8.5 -13.5,1.5 -19.0,-3.2 -11.8,-3.8"/><polygon points="9.0,-10.5 11.8,-3.8 19.0,-3.2 13.5,1.5 15.2,8.5 9.0,4.7 2.8,8.5 4.5,1.5 -1.0,-3.2 6.2,-3.8"/>`,
  // one rank star
  major: `<polygon points="0.0,-15.0 4.2,-4.8 15.2,-3.9 6.8,3.2 9.4,13.9 0.0,8.2 -9.4,13.9 -6.8,3.2 -15.2,-3.9 -4.2,-4.8"/>`,
  // katana: an even, curved blade with its kissaki, habaki, tsuba and wrapped grip
  samurai: `<g transform="rotate(-45) scale(0.9) translate(-10.25 1.8)"><path d="M0 -2.1 Q15.5 -2.1 31 -5.93 L37.5 -7.7 Q36.6 -2.43 31 -1.73 Q15.5 2.1 0 2.1 Z"/><rect x="-1.8" y="-2.7" width="2.4" height="5.4" rx="0.6"/><rect x="-4.6" y="-6.6" width="2.8" height="13.2" rx="1.4"/><rect x="-16.6" y="-2.9" width="12.4" height="5.8" rx="1.6"/><rect x="-18" y="-3.2" width="2" height="6.4" rx="0.9"/><g class="gg-cut"><path d="M31 -5.93 L31 -1.73" fill="none" stroke="#fff" stroke-linecap="round" stroke-width="0.9"/><path d="M-15 0 L-13.4 -1.8 L-11.8 0 L-13.4 1.8 Z"/><path d="M-10.6 0 L-9 -1.8 L-7.4 0 L-9 1.8 Z"/></g></g>`,
  // jūmonji yari, the cross-bladed spear
  lancer: `<path d="M0 -21.5 L3.4 -13.6 L2.4 -10 L-2.4 -10 L-3.4 -13.6 Z"/><path d="M-2 -12.8 Q-8.6 -12.8 -11.4 -18.4 L-7.8 -12.4 Q-6.2 -9.4 -2 -8.8 Z"/><path d="M2 -12.8 Q8.6 -12.8 11.4 -18.4 L7.8 -12.4 Q6.2 -9.4 2 -8.8 Z"/><rect x="-2.8" y="-10.6" width="5.6" height="2.8" rx="0.8"/><rect x="-1.8" y="-8.4" width="3.6" height="26.4" rx="1.4"/><rect x="-2.6" y="16.6" width="5.2" height="3.6" rx="1.2"/><g class="gg-cut"><path d="M0 -19.4 V-12" fill="none" stroke="#fff" stroke-linecap="round" stroke-width="1.1"/></g>`,
  // horse head with a full, wavy mane and a bridle
  rider: `<path d="M1.5 -21 L5.5 -14 Q12.5 -16 11 -11 Q16.5 -11 14.6 -6 Q20 -4.8 16.8 -0.6 Q20.8 2.6 17 6.4 Q20 10 15.6 12.8 Q16 16.6 12 17.4 Q4.5 19.6 -3 17 C-1.5 13 -1 9 -2 6 C-5 6 -9 5.5 -14.5 6 C-17.5 6.2 -19.5 3.5 -18.5 0.5 C-17.5 -2.5 -14 -5.5 -10 -10 C-7 -13.5 -3.5 -16 -0.8 -16.5 Z"/><path d="M5.4 -19.8 L8.4 -13 L4.6 -13.6 Z"/><g class="gg-cut"><ellipse cx="-6" cy="-8.2" rx="1.9" ry="1.4"/><circle cx="-15.6" cy="2" r="1.1"/><path d="M-12.8 -1.6 L-6 -5 L-1.5 4.5" fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></g>`,
  // shuriken
  spy: `<path fill-rule="evenodd" d="M0 -18 L5 -5 L18 0 L5 5 L0 18 L-5 5 L-18 0 L-5 -5 Z M0 -3.4 A3.4 3.4 0 1 0 0.01 -3.4 Z"/>`,
  // yagura, a watchtower on a stone base
  fortress: `<rect x="-6.5" y="-19.5" width="13" height="4" rx="1"/><path d="M-20 -5.5 Q-12.5 -8.5 -9 -15.5 H9 Q12.5 -8.5 20 -5.5 Z"/><rect x="-12.5" y="-6" width="25" height="10.5"/><path d="M-13.5 6 H13.5 L16 15 H-16 Z"/><g class="gg-cut"><rect x="-8.5" y="-3" width="4.5" height="4.5"/><rect x="4" y="-3" width="4.5" height="4.5"/><path d="M-12 10.3 H12 M-4 6.2 V10.3 M5 10.3 V14.6 M-9 10.3 V14.6" fill="none" stroke="#fff" stroke-width="1.4"/></g>`,
  // jingasa, the conical hat of the ashigaru foot soldiers, with its band
  soldier: `<path d="M-19 5 L0 -12 L19 5 Q0 9.5 -19 5 Z"/><circle cx="0" cy="-12" r="2.6"/><path d="M-10 7.5 Q0 18 10 7.5" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round"/><g class="gg-cut"><path d="M-11.4 -1.6 L11.4 -1.6 L13.6 0.4 L-13.6 0.4 Z"/></g>`,
  // ōzutsu, a bronze cannon on a wooden stand
  cannon: `<g transform="translate(0 -2) rotate(-14)"><polygon points="-14,-5 12,-3.6 12,3.6 -14,5"/><rect x="11" y="-5" width="4.2" height="10" rx="1"/><circle cx="-15.6" cy="0" r="3.2"/></g><path d="M-12 6 L8 3 L11 15 L4.5 15 L3 9.5 L-6 10.5 L-7.5 15 L-14 15 Z"/><g class="gg-cut"><path d="M-9 12.2 H5" fill="none" stroke="#fff" stroke-linecap="round" stroke-width="1.3"/></g>`,
  // a drawn bow with its arrow
  archer: `<path d="M0 -20 Q21 0 0 20 L-2.2 16.2 Q12.6 0 -2.2 -16.2 Z"/><path d="M-0.6 -17.6 L-12 0 L-0.6 17.6" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.4"/><rect x="-15" y="-1.8" width="29" height="3.6" rx="1.8"/><polygon points="20.5,0 12.5,-5.2 12.5,5.2"/><path d="M-15 0 L-19 -4 L-12.5 -4 Z M-15 0 L-19 4 L-12.5 4 Z"/>`,
  // tanegashima, the Japanese matchlock: long barrel, short cheek stock and the serpentine
  musketeer: `<g transform="scale(0.92) rotate(-26)"><rect x="-7" y="-2.6" width="30" height="4.8" rx="1"/><rect x="20.6" y="-3.4" width="2.8" height="6.4" rx="0.7"/><path d="M-8 1.6 L17 1.6 L15.4 4.6 L-8 4.6 Z"/><path d="M-7 -2.6 L-11 -2.6 Q-14.5 -2.2 -18.5 2 L-17.2 7.4 Q-13 4.8 -9 4.6 L-7 4.6 Z"/><path d="M-12.2 4.2 L-11.4 8 L-9.6 7.6 L-10.2 4.2 Z"/><path d="M-7.2 -2.2 C-7.4 -5.6 -10 -7.8 -12.6 -7 L-12.2 -4.8 C-10.6 -5.2 -9.6 -4 -9.6 -2.2 Z"/><circle cx="-12.6" cy="-5.8" r="1.9"/><g class="gg-cut"><rect x="-11.6" y="-0.6" width="4.4" height="3" rx="0.6"/><path d="M-5 3.3 H14.5" fill="none" stroke="#fff" stroke-linecap="round" stroke-width="1.1"/></g></g>`,
  // compass
  tactician: `<path fill-rule="evenodd" d="M0 -17 A17 17 0 1 0 0.01 -17 Z M0 -13 A13 13 0 1 1 -0.01 -13 Z"/><polygon points="0,-11.5 5,0 0,3 -5,0"/><polygon points="0,11.5 5,0 0,-3 -5,0" opacity="0.4"/><circle cx="0" cy="0" r="2"/>`,
};

/**
 * The trace piece style draws the icons above as outlines. These pieces have thin parts (shafts, barrels, strings, the
 * horns) or cut details that would turn into double lines or clutter, so they get a version drawn with single strokes;
 * the others are outlined as is.
 */
export const TRACE_ICONS: Readonly<Partial<Record<Role, string>>> = {
  // kabuto: the horns as single lines, the bowl, the neck guard and the side flaps as outlines
  marshal: `<path d="M-1.8 -11.6 C-5.6 -13 -7.8 -15.6 -7.4 -19.4"/><path d="M1.8 -11.6 C5.6 -13 7.8 -15.6 7.4 -19.4"/><path d="M-11 2 C-11 -6 -6 -10 0 -10 C6 -10 11 -6 11 2 Z"/><path d="M-12.5 3 H12.5 L18.5 11.5 Q0 17 -18.5 11.5 Z"/><path d="M-11 -2 L-17 -6 L-16.4 3"/><path d="M11 -2 L17 -6 L16.4 3"/>`,
  // katana: the blade and the grip as outlines, one line for the tsuba
  samurai: `<g transform="rotate(-45) scale(0.9) translate(-10.25 1.8)"><path d="M0 -2.1 Q15.5 -2.1 31 -5.93 L37.5 -7.7 Q36.6 -2.43 31 -1.73 Q15.5 2.1 0 2.1 Z"/><path d="M-3.2 -6 V6"/><rect x="-16.6" y="-2.9" width="12.4" height="5.8" rx="1.6"/></g>`,
  // jūmonji yari: the head as an outline, one line for each side blade and for the shaft
  lancer: `<path d="M0 -21 L3.2 -13.6 L2.2 -10.5 H-2.2 L-3.2 -13.6 Z"/><path d="M-2.4 -11.4 Q-8 -11.6 -11 -17.6"/><path d="M2.4 -11.4 Q8 -11.6 11 -17.6"/><path d="M0 -10.5 V17.5"/><path d="M-2.6 18.6 H2.6"/>`,
  // drawn bow, string and arrow as single lines
  archer: `<path d="M0 -19 Q20 0 0 19"/><path d="M0 -19 L-11 0 L0 19"/><path d="M-15 0 H18"/><path d="M13 -4.5 L19.5 0 L13 4.5"/><path d="M-15 0 L-18.5 -3.5 M-15 0 L-18.5 3.5 M-11.5 0 L-15 -3.5 M-11.5 0 L-15 3.5"/>`,
  // tanegashima: one line for the barrel, the stock as an outline, the serpentine as a curve
  musketeer: `<g transform="scale(0.92) rotate(-26)"><path d="M-7 0 H23"/><path d="M22.5 -2.6 V2.6"/><path d="M-7 -2.6 L-11 -2.6 Q-14.5 -2.2 -18.5 2 L-17.2 7.4 Q-13 4.8 -9 4.6 L-7 4.6 Z"/><path d="M-7 4.6 H15.5"/><path d="M-11 4.8 L-10.4 8"/><path d="M-8.6 -2.6 C-8.8 -5.4 -10.6 -6.8 -12.6 -6.2"/></g>`,
};
