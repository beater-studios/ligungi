// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Messages } from '../i18n/index.ts';

/**
 * One step of a tour: the element it highlights, found by `data-tour="<id>"` (the first one shown, so a phone and a
 * computer can each mark their own), and whether the player moves on by clicking it rather than with "Next".
 */
export interface TourStep {
  readonly id: string;
  readonly action?: true;
  /** About something only an account has (the notifications, the account menu): left out for a visitor. */
  readonly account?: true;
}

export interface Tour {
  /** The page it runs on: starting it goes there first. */
  readonly path: string;
  readonly steps: readonly TourStep[];
}

export const TOUR_IDS = ['start'] as const;
export type TourId = (typeof TOUR_IDS)[number];

export const TOURS: Readonly<Record<TourId, Tour>> = {
  start: {
    path: '/',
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
  [...document.querySelectorAll<HTMLElement>(`[data-tour="${step.id}"]`)].find((element) => element.checkVisibility?.() ?? true) ?? null;
