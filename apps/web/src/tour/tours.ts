// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Messages } from '../i18n/index.ts';

/**
 * One step of a tour: the element it highlights, found by `data-tour="<id>"` or by `selector` (the first one shown, so
 * a phone and a computer can each have their own, and a page in several states can offer one per state), and whether
 * the player moves on by clicking it rather than with "Next". A step whose element the page does not show is skipped.
 */
export interface TourStep {
  readonly id: string;
  readonly selector?: string;
  readonly action?: true;
  /** About something only an account has (the notifications, the account menu): left out for a visitor. */
  readonly account?: true;
}

export interface Tour {
  /** Where it starts: starting it goes there first. */
  readonly path: string;
  /** The addresses it runs on (a page may move to another, as the puzzles do to the puzzle shown); leaving them ends it. */
  readonly at: RegExp;
  readonly steps: readonly TourStep[];
  /** Ends with a link to the lessons, for a tour meant for someone new to the game. */
  readonly lessons?: true;
}

export const TOUR_IDS = ['start', 'game', 'train', 'analysis', 'arena', 'settings'] as const;
export type TourId = (typeof TOUR_IDS)[number];

export const TOURS: Readonly<Record<TourId, Tour>> = {
  start: {
    path: '/',
    at: /^\/$/,
    lessons: true,
    steps: [
      { id: 'quick' },
      { id: 'create' },
      { id: 'open', action: true },
      { id: 'menu' },
      { id: 'bell', account: true },
      { id: 'account', account: true },
      { id: 'tours' },
    ],
  },
  // A game against the computer: the same screen as a game against a person, without making anyone wait.
  game: {
    path: '/computer',
    at: /^\/computer$/,
    lessons: true,
    steps: [
      { id: 'level', selector: 'fieldset:has(input[name="ai-level"])' },
      { id: 'mode', selector: 'fieldset:has(input[name="ai-mode"])' },
      { id: 'play', selector: '.ligungi-computer__form .ligungi-submit', action: true },
      { id: 'board', selector: '.round .round__app__board' },
      { id: 'hand', selector: '.round .pocket-bottom' },
      { id: 'panels', selector: '.round .ligungi-panels' },
      { id: 'moves', selector: '.round .rmoves' },
      { id: 'controls', selector: '.round .rcontrols' },
    ],
  },
  train: {
    path: '/puzzles',
    at: /^\/puzzles(\/[0-9a-f]{8})?$/,
    steps: [
      { id: 'task', selector: '.ligungi-drill .ligungi-game-info__result' },
      { id: 'board', selector: '.round .round__app__board' },
      { id: 'controls', selector: '.round .rcontrols' },
      { id: 'filters', selector: '.ligungi-drill__filters' },
      { id: 'runs', selector: '.ligungi-drill .ligungi-side__links' },
    ],
  },
  analysis: {
    path: '/analysis',
    at: /^\/analysis$/,
    steps: [
      { id: 'board', selector: '.analyse__board' },
      { id: 'moves', selector: '.analyse__moves' },
      { id: 'controls', selector: '.analyse__controls' },
      { id: 'tools', selector: '.ligungi-tools' },
    ],
  },
  // The Arena page shows other blocks before, during and after an Arena: each step takes the one shown.
  arena: {
    path: '/arena',
    at: /^\/arena$/,
    steps: [
      { id: 'info', selector: '.ligungi-arena__info, .ligungi-arena__head' },
      { id: 'how', selector: '.ligungi-arena__how' },
      { id: 'join', selector: '.ligungi-arena__countdown, .ligungi-arena__bar' },
      { id: 'facts', selector: '.ligungi-arena__facts' },
      { id: 'players', selector: '.ligungi-arena__table, .ligungi-arena__joined' },
    ],
  },
  settings: {
    path: '/settings',
    at: /^\/settings$/,
    steps: [
      { id: 'menu', selector: '.ligungi-settings__menu' },
      { id: 'appearance', selector: '#prefs-appearance' },
      { id: 'game', selector: '#prefs-game' },
      { id: 'record', selector: '#prefs-record' },
      { id: 'accessibility', selector: '#prefs-accessibility' },
    ],
  },
};

/** The steps a player goes through: all of them with an account, those that need none for a visitor. */
export const tourSteps = (id: TourId, signedIn: boolean): readonly TourStep[] => TOURS[id].steps.filter((step) => signedIn || !step.account);

export interface StepText {
  readonly title: string;
  readonly text: string;
  readonly hint?: string;
}

/** The words of a step in the player's language; `test/tour.test.tsx` checks every step has them. */
export const stepText = (t: Messages, id: TourId, step: TourStep): StepText | undefined => {
  const steps: Readonly<Record<string, StepText>> = t.tour.tours[id].steps;
  return steps[step.id];
};

/** The element a step highlights: the first one marked with its id that the browser shows. */
export const stepTarget = (step: TourStep): HTMLElement | null =>
  [...document.querySelectorAll<HTMLElement>(step.selector ?? `[data-tour="${step.id}"]`)].find((element) => element.checkVisibility?.() ?? true) ?? null;
