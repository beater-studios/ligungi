// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { navigate } from '../core/router.ts';
import { session } from '../core/session.ts';
import { createStore } from '../core/store.ts';
import { localJson } from '../syncedProgress.ts';
import { TOUR_IDS, TOURS, tourSteps, type TourId } from './tours.ts';

/**
 * What the tour layer shows: the offer made right after signing up, a tour at one of its steps, that a tour could not
 * start because its page showed nothing it points at, or nothing.
 */
export type TourState =
  | { readonly kind: 'offer' }
  | { readonly kind: 'running'; readonly id: TourId; readonly step: number }
  | { readonly kind: 'missed'; readonly id: TourId }
  | null;

export const tourState = createStore<TourState>(null);

const stored = localJson('ligungi.tours');
const readDone = (): readonly TourId[] => {
  const value = stored.read();
  return Array.isArray(value) ? TOUR_IDS.filter((id) => value.includes(id)) : [];
};

/** The tours this browser finished, for the "Done" mark on the tours page. */
export const doneTours = createStore<readonly TourId[]>(readDone());

/** Right after signing up: offers the first tour, which the player may start or put off. */
export const offerTour = (): void => tourState.set({ kind: 'offer' });

/** Goes to the tour's page first, unless the player is already on one it runs on (a puzzle stays the one shown). */
export const startTour = (id: TourId): void => {
  if (!TOURS[id].at.test(window.location.pathname)) navigate(TOURS[id].path);
  tourState.set({ kind: 'running', id, step: 0 });
};

export const goToStep = (step: number): void =>
  tourState.set((current) =>
    current?.kind === 'running' ? { ...current, step: Math.max(0, Math.min(step, tourSteps(current.id, session.get().user !== null).length - 1)) } : current,
  );

export const missTour = (id: TourId): void => tourState.set({ kind: 'missed', id });

export const closeTour = (): void => tourState.set(null);

export const finishTour = (id: TourId): void => {
  const done = doneTours.get().includes(id) ? doneTours.get() : [...doneTours.get(), id];
  doneTours.set(done);
  stored.write(done);
  tourState.set(null);
};
