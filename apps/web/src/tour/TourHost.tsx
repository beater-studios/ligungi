// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RefObject } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { FOCUSABLE, Modal } from '../components/Modal.tsx';
import { useLocation } from '../core/router.ts';
import { session } from '../core/session.ts';
import { reducedMotion } from '../core/motion.ts';
import { useStore } from '../core/store.ts';
import { useT } from '../i18n/index.ts';
import { icons } from '../icons.ts';
import { closeTour, finishTour, goToStep, missTour, startTour, tourState } from './tour.ts';
import { TOURS, stepTarget, stepText, tourSteps, type TourId } from './tours.ts';

/**
 * How long a step waits for its element before the tour moves past it. Once the tour has shown a step, only for what a
 * click just opened, since a page in another state (an Arena under way) shows other blocks. Before that the page may
 * still be loading: a little when it already shows something else of the tour, and far longer when it shows nothing.
 */
const WAIT_MS = 1000;
const FIRST_WAIT_MS = 3000;
const PAGE_WAIT_MS = 15_000;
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
  /** Whether the tour under way has shown any step yet. */
  const shown = useRef(false);
  // Leaving the tour's page (a link in the page, the browser's back button) ends it.
  useEffect(() => {
    if (running && !TOURS[running.id].at.test(path)) closeTour();
  }, [path]);
  // The focus goes back where it was, or to the page when the tour started on another one. A player who has already
  // moved it, such as to the element a step asked to click, keeps it there.
  const under = running !== null;
  useEffect(() => {
    if (!under) return;
    const opener = document.activeElement;
    return () => {
      shown.current = false;
      if (document.activeElement && document.activeElement !== document.body) return;
      const back = opener instanceof HTMLElement && opener !== document.body && opener.isConnected ? opener : document.querySelector<HTMLElement>('main');
      if (!back) return;
      if (back.tabIndex < 0) back.tabIndex = -1;
      back.focus({ preventScroll: true });
    };
  }, [under]);
  // Signing in or out changes which steps there are, so the one shown would no longer be the same.
  useEffect(() => {
    if (running) closeTour();
  }, [user?.id]);
  if (state?.kind === 'offer') return <Offer />;
  if (state?.kind === 'missed') return <Missed id={state.id} />;
  if (running && tourSteps(running.id, user !== null)[running.step])
    return <Step key={`${running.id}:${running.step}`} id={running.id} step={running.step} shown={shown} />;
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

/** The page never showed what the tour points at: said, instead of a tour that opens and vanishes. */
const Missed = ({ id }: { id: TourId }) => {
  const t = useT();
  return (
    <Modal title={t.tour.missed.title} onClose={closeTour}>
      <p>{t.tour.missed.text}</p>
      <div class="ligungi-modal__actions">
        <button type="button" class="button button-empty" onClick={closeTour}>
          {t.common.close}
        </button>
        <button type="button" class="button" onClick={() => startTour(id)}>
          {t.connection.retry}
        </button>
      </div>
    </Modal>
  );
};

/** Whether the element a step lit is gone or no longer drawn: a page that changes state replaces its blocks. */
const isLost = (element: HTMLElement): boolean => !element.isConnected || element.checkVisibility?.() === false;

const Step = ({ id, step, shown }: { id: TourId; step: number; shown: RefObject<boolean> }) => {
  const t = useT();
  const { user } = useStore(session);
  const steps = tourSteps(id, user !== null);
  const current = steps[step]!;
  const text = stepText(t, id, current);
  const last = step === steps.length - 1;
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [waiting, setWaiting] = useState(false);
  const primary = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLElement>(null);

  // Looks for the element until it shows, and again when the page takes it away.
  const missing = target === null;
  useEffect(() => {
    if (!missing) return;
    const began = Date.now();
    let timer = 0;
    // A step not on this page while the page already shows a later one is passed over; the header and the footer are there from the start.
    const pageShows = () => steps.some((item) => stepTarget(item)?.closest('#top, footer') === null);
    const giveUp = () => {
      if (shown.current) return last ? closeTour() : goToStep(step + 1);
      const next = steps.findIndex((item, index) => index > step && stepTarget(item) !== null);
      if (next < 0) missTour(id);
      else goToStep(next);
    };
    const look = () => {
      const found = stepTarget(current);
      if (found) {
        // Centred when it fits; a tall element (a whole section) shows from its top, under the sticky header.
        const rect = found.getBoundingClientRect();
        const tall = rect.height > window.innerHeight * 0.55;
        const top = window.scrollY + rect.top - (tall ? 72 : (window.innerHeight - rect.height) / 2);
        window.scrollTo({ top: Math.max(0, top), behavior: reducedMotion() ? 'auto' : 'smooth' });
        shown.current = true;
        setWaiting(false);
        setTarget(found);
        return;
      }
      const waited = Date.now() - began;
      if (waited > (shown.current ? WAIT_MS : pageShows() ? FIRST_WAIT_MS : PAGE_WAIT_MS)) return giveUp();
      if (waited > WAIT_MS) setWaiting(true);
      timer = window.setTimeout(look, 50);
    };
    look();
    return () => window.clearTimeout(timer);
  }, [missing]);

  useEffect(() => {
    // Tab stays in the card, plus the element an action step asks to click; a dialog the page opened keeps its own.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') return closeTour();
      if (event.key !== 'Tab' || !card.current || document.querySelector('.ligungi-modal')) return;
      const inCard = [...card.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const stops = current.action && target ? [target, ...inCard] : inCard;
      const at = stops.indexOf(document.activeElement as HTMLElement);
      const next = at < 0 ? (event.shiftKey ? stops.length - 1 : 0) : (at + (event.shiftKey ? -1 : 1) + stops.length) % stops.length;
      event.preventDefault();
      stops[next]?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const update = () => {
      if (isLost(target)) {
        setBox(null);
        setTarget(null);
        return;
      }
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
    const changes = new MutationObserver(() => isLost(target) && update());
    changes.observe(document.body, { childList: true, subtree: true });
    // An action step goes on once the player does what it asks; the click still does its own work first.
    const onClick = () => window.setTimeout(() => goToStep(step + 1));
    if (current.action) target.addEventListener('click', onClick);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
      observer?.disconnect();
      changes.disconnect();
      target.removeEventListener('click', onClick);
    };
  }, [target]);

  // Once the card shows: a keyboard reaches the element to click straight away; other steps start on their main button.
  const lit = box !== null;
  useEffect(() => {
    if (!lit && !waiting) return;
    if (lit && current.action) target?.focus({ preventScroll: true });
    else primary.current?.focus({ preventScroll: true });
  }, [lit, waiting]);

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
        {target ? `${progress}. ${text.title}. ${text.text}${current.action && text.hint ? ` ${text.hint}` : ''}` : waiting ? t.common.loading : ''}
      </p>
      {!place && waiting && (
        <section class="ligungi-tour__card ligungi-tour__card--waiting" role="dialog" aria-modal="true" aria-labelledby="tour-waiting" ref={card}>
          <p id="tour-waiting">{t.common.loading}</p>
          <button type="button" class="button button-empty" ref={primary} onClick={closeTour}>
            {t.tour.skip}
          </button>
        </section>
      )}
      {place && (
        <section
          class="ligungi-tour__card"
          role="dialog"
          aria-modal={current.action ? undefined : 'true'}
          aria-labelledby="tour-step-title"
          aria-describedby="tour-step-text"
          style={px(place.style)}
          ref={card}
        >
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
