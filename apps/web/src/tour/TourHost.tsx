// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useRef, useState } from 'preact/hooks';
import { Modal } from '../components/Modal.tsx';
import { useLocation } from '../core/router.ts';
import { session } from '../core/session.ts';
import { useStore } from '../core/store.ts';
import { useT } from '../i18n/index.ts';
import { icons } from '../icons.ts';
import { closeTour, finishTour, goToStep, startTour, tourState } from './tour.ts';
import { TOURS, stepTarget, stepText, tourSteps, type TourId } from './tours.ts';

/**
 * How long a step waits for its element before the tour moves past it: the first, while the page loads; the others only
 * for what a click just opened, since a page in another state (an Arena under way) shows other blocks.
 */
const FIRST_WAIT_MS = 3000;
const WAIT_MS = 1000;
/** Room the card needs above or below the element; with less on both sides (a tall section) it sits at the bottom. */
const CARD_ROOM = 230;
/** Room around the highlighted element, and between it and the card. */
const PAD = 6;
const GAP = 14;
const CARD_WIDTH = 400;
/** Below this width the card sits at the top or bottom of the screen, as a phone leaves no room beside the element. */
const DOCKED_BELOW = 640;

interface Box {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

const reducedMotion = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));
/** Lengths in pixels as CSS text: Preact 11 sets numbers as they are, which CSS takes only for 0. */
const px = (lengths: Readonly<Record<string, number>>): Record<string, string> =>
  Object.fromEntries(Object.entries(lengths).map(([name, value]) => [name, `${value}px`]));

/** Where the card goes: under or over the element, on the side with more room, its arrow pointing at the element. */
const cardPlace = (box: Box) => {
  const width = window.innerWidth;
  const height = window.innerHeight;
  if (width < DOCKED_BELOW) {
    const lower = box.top + box.height / 2 > height / 2;
    return { style: lower ? { top: 12, left: 12, right: 12 } : { bottom: 12, left: 12, right: 12 }, arrow: null };
  }
  const cardWidth = Math.min(CARD_WIDTH, width - 24);
  const left = clamp(box.left + box.width / 2 - cardWidth / 2, 12, width - cardWidth - 12);
  const arrowLeft = clamp(box.left + box.width / 2 - left, 20, cardWidth - 20);
  const room = height - (box.top + box.height);
  if (room < CARD_ROOM && box.top < CARD_ROOM) return { style: { bottom: 12, right: 24, width: cardWidth }, arrow: null };
  return room >= CARD_ROOM || room > box.top
    ? { style: { top: box.top + box.height + GAP, left, width: cardWidth }, arrow: { side: 'top', left: arrowLeft } }
    : { style: { bottom: height - box.top + GAP, left, width: cardWidth }, arrow: { side: 'bottom', left: arrowLeft } };
};

/**
 * The tour layer: the offer after signing up, then each step of a tour, with the page dimmed around the element it is
 * about. Clicks outside that element are held back; an action step lets the player click it to move on.
 */
export const TourHost = () => {
  const state = useStore(tourState);
  const { path } = useLocation();
  const { user } = useStore(session);
  const running = state?.kind === 'running' ? state : null;
  // Leaving the tour's page (a link in the page, the browser's back button) ends it.
  useEffect(() => {
    if (running && !TOURS[running.id].at.test(path)) closeTour();
  }, [path]);
  // Signing in or out changes which steps there are, so the one shown would no longer be the same.
  useEffect(() => {
    if (running) closeTour();
  }, [user?.id]);
  if (state?.kind === 'offer') return <Offer />;
  if (running && tourSteps(running.id, user !== null)[running.step]) return <Step key={`${running.id}:${running.step}`} id={running.id} step={running.step} />;
  return null;
};

const Offer = () => {
  const t = useT();
  const { user } = useStore(session);
  return (
    <Modal title={t.tour.offer.title(user?.name ?? '')} onClose={closeTour}>
      <div class="ligungi-tour-offer" onClick={(event) => (event.target as HTMLElement).closest('a') && closeTour()}>
        <p class="ligungi-tour-offer__eyebrow">{t.tour.offer.eyebrow}</p>
        <p>{t.tour.offer.text}</p>
        <div class="ligungi-tour__buttons">
          <button type="button" class="button" onClick={() => startTour('start')}>
            {t.tour.offer.start}
          </button>
          <button type="button" class="button button-empty" onClick={closeTour}>
            {t.tour.offer.later}
          </button>
        </div>
        <p class="ligungi-tour-offer__note">{t.tour.offer.note}</p>
      </div>
    </Modal>
  );
};

const Step = ({ id, step }: { id: TourId; step: number }) => {
  const t = useT();
  const { user } = useStore(session);
  const steps = tourSteps(id, user !== null);
  const current = steps[step]!;
  const text = stepText(t, id, current);
  const last = step === steps.length - 1;
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const primary = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const began = Date.now();
    let timer = 0;
    const look = () => {
      const found = stepTarget(current);
      if (found) {
        // Centred when it fits; a tall element (a whole section) shows from its top, under the sticky header.
        const rect = found.getBoundingClientRect();
        const tall = rect.height > window.innerHeight * 0.55;
        const top = window.scrollY + rect.top - (tall ? 72 : (window.innerHeight - rect.height) / 2);
        window.scrollTo({ top: Math.max(0, top), behavior: reducedMotion() ? 'auto' : 'smooth' });
        setTarget(found);
      } else if (Date.now() - began > (step === 0 ? FIRST_WAIT_MS : WAIT_MS)) {
        if (last) closeTour();
        else goToStep(step + 1);
      } else timer = window.setTimeout(look, 50);
    };
    look();
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && closeTour();
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    if (!target) return;
    const update = () => {
      // Kept inside the screen, so the ring of an element at its edge (the menu, the bell) is drawn whole.
      const rect = target.getBoundingClientRect();
      const top = Math.max(2, rect.top - PAD);
      const left = Math.max(2, rect.left - PAD);
      const bottom = Math.min(window.innerHeight - 2, rect.bottom + PAD);
      const right = Math.min(document.documentElement.clientWidth - 2, rect.right + PAD);
      setBox({ top, left, width: Math.max(0, right - left), height: Math.max(0, bottom - top) });
    };
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(target);
    // An action step goes on once the player does what it asks; the click still does its own work first.
    const onClick = () => window.setTimeout(() => goToStep(step + 1));
    if (current.action) target.addEventListener('click', onClick);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
      observer?.disconnect();
      target.removeEventListener('click', onClick);
    };
  }, [target]);

  // Once the card shows: a keyboard reaches the element to click straight away; other steps start on their main button.
  const shown = box !== null;
  useEffect(() => {
    if (!shown) return;
    if (current.action) target?.focus({ preventScroll: true });
    else primary.current?.focus({ preventScroll: true });
  }, [shown]);

  if (!text) return null;
  const place = box ? cardPlace(box) : null;
  // Back goes to the last earlier step still on the page: one the page no longer shows (the form of a game that has
  // started, a block of an Arena in another state) would only skip forward again.
  let previous = step - 1;
  while (previous >= 0 && stepTarget(steps[previous]!) === null) previous--;
  const progress = t.tour.progress(step + 1, steps.length);
  return (
    <div class="ligungi-tour">
      {box ? (
        <>
          <div class="ligungi-tour__shade" style={px({ top: 0, left: 0, right: 0, height: Math.max(0, box.top) })} />
          <div class="ligungi-tour__shade" style={px({ top: box.top + box.height, left: 0, right: 0, bottom: 0 })} />
          <div class="ligungi-tour__shade" style={px({ top: box.top, left: 0, width: Math.max(0, box.left), height: box.height })} />
          <div class="ligungi-tour__shade" style={px({ top: box.top, left: box.left + box.width, right: 0, height: box.height })} />
          <div class={`ligungi-tour__ring${current.action ? '' : ' ligungi-tour__ring--closed'}`} style={px({ ...box })} />
        </>
      ) : (
        <div class="ligungi-tour__shade" style={{ inset: '0' }} />
      )}
      <p class="ligungi-sr-only" role="status">
        {target ? `${progress}. ${text.title}. ${text.text}${current.action && text.hint ? ` ${text.hint}` : ''}` : ''}
      </p>
      {place && (
        <section class="ligungi-tour__card" role="dialog" aria-labelledby="tour-step-title" aria-describedby="tour-step-text" style={px(place.style)}>
          {place.arrow && (
            <span class={`ligungi-tour__arrow ligungi-tour__arrow--${place.arrow.side}`} style={px({ left: place.arrow.left })} aria-hidden="true" />
          )}
          <button type="button" class="ligungi-tour__close" aria-label={t.tour.close} title={t.tour.close} data-icon={icons.X} onClick={closeTour} />
          <div class="ligungi-tour__progress">
            <span class="ligungi-tour__dots" aria-hidden="true">
              {steps.map((item, index) => (
                <span key={item.id} class={index === step ? 'is-current' : index < step ? 'is-past' : ''} />
              ))}
            </span>
            {progress}
          </div>
          <h2 id="tour-step-title">{text.title}</h2>
          <p id="tour-step-text">{text.text}</p>
          {current.action && text.hint && <p class="ligungi-tour__hint">{text.hint}</p>}
          <div class="ligungi-tour__buttons">
            {previous >= 0 && (
              <button type="button" class="button button-empty" onClick={() => goToStep(previous)}>
                {t.tour.back}
              </button>
            )}
            {last ? (
              <>
                {TOURS[id].lessons && (
                  <a class="button" href="/lessons" onClick={() => finishTour(id)}>
                    {t.tour.lessons}
                  </a>
                )}
                <button type="button" class={TOURS[id].lessons ? 'button button-empty' : 'button'} ref={primary} onClick={() => finishTour(id)}>
                  {t.tour.finish}
                </button>
              </>
            ) : current.action ? (
              <button type="button" class="button button-empty ligungi-tour__skip" onClick={closeTour}>
                {t.tour.skip}
              </button>
            ) : (
              <button type="button" class="button" ref={primary} onClick={() => goToStep(step + 1)}>
                {t.tour.next}
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
