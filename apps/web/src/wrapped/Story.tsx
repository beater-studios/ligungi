// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { WRAPPED } from '@ligungi/protocol';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useMediaQuery } from '../core/useMediaQuery.ts';
import { useT } from '../i18n/index.ts';
import { icons } from '../icons.ts';
import { captureSlide, shareFiles, SLIDE } from './capture.ts';
import type { Slide } from './slides.tsx';

/** How long a screen stays before the next one, unless paused. */
const SLIDE_MS = 9000;
/** A press longer than this pauses instead of moving on. */
const HOLD_MS = 300;

/** The scale that fits a slide in the window, with room for the controls. */
const useFit = (): number => {
  const measure = () => Math.min((window.innerWidth - 24) / SLIDE.width, (window.innerHeight - 190) / SLIDE.height, 1.35);
  const [scale, setScale] = useState(measure);
  useEffect(() => {
    const onResize = () => setScale(measure());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return Math.max(0.5, scale);
};

/**
 * The year in review as a story: one screen at a time, moving on by itself, with the arrows, a tap or a click; held
 * down or with Space it pauses, and it never moves by itself for whoever prefers less motion. Each screen can be shared
 * as a picture, and from the last one all of them.
 */
export const Story = ({ slides, onClose }: { slides: readonly Slide[]; onClose: () => void }) => {
  const t = useT();
  const w = t.wrapped;
  const still = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(still);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const scale = useFit();
  const refs = useRef<Array<HTMLElement | null>>([]);
  const pictures = useRef(new Map<number, Promise<Blob | null>>());
  const pressed = useRef(0);
  const root = useRef<HTMLElement>(null);
  const last = slides.length - 1;

  const go = (to: number) => {
    setFailed(false);
    setIndex(Math.max(0, Math.min(last, to)));
  };
  useEffect(() => {
    if (still) setPaused(true);
  }, [still]);
  useEffect(() => {
    root.current?.focus();
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = overflow;
    };
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'ArrowRight') go(index + 1);
      else if (event.key === 'ArrowLeft') go(index - 1);
      else if (event.key === 'Escape') onClose();
      else if (event.key === ' ' && !(event.target instanceof HTMLButtonElement || event.target instanceof HTMLAnchorElement)) setPaused(!paused);
      else return;
      event.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const picture = (i: number): Promise<Blob | null> => {
    let found = pictures.current.get(i);
    const slide = refs.current[i];
    if (!found && slide) {
      found = captureSlide(slide).catch(() => null);
      pictures.current.set(i, found);
    }
    return found ?? Promise.resolve(null);
  };
  // The picture of a screen is made while it is read, so sharing it is at once: phones only open the share sheet right
  // after the tap.
  // On the last screen the ones skipped too fast are made too, one at a time, for "share all".
  useEffect(() => {
    let stop = false;
    const timer = setTimeout(async () => {
      await picture(index);
      if (index !== last) return;
      for (let i = 0; i < last && !stop; i++) await picture(i);
    }, 900);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [index]);

  const share = async (all: boolean) => {
    // The screen stays put under the share sheet.
    setPaused(true);
    setBusy(true);
    setFailed(false);
    try {
      const wanted = all ? slides.map((_, i) => i) : [index];
      const blobs = await Promise.all(wanted.map(picture));
      const files = blobs.flatMap((blob, i) =>
        blob
          ? [
              new File([blob], `ligungi-wrapped-${WRAPPED.year}-${String(wanted[i]! + 1).padStart(2, '0')}-${slides[wanted[i]!]!.id}.png`, {
                type: 'image/png',
              }),
            ]
          : [],
      );
      if (files.length === 0) setFailed(true);
      else await shareFiles(files, `${w.shareText(WRAPPED.year)} · ligungi.org/wrapped`);
    } finally {
      setBusy(false);
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    if ((event.target as Element).closest('a, button')) return;
    pressed.current = Date.now();
    setPaused(true);
  };
  const onPointerCancel = () => {
    pressed.current = 0;
    if (!still) setPaused(false);
  };
  const onPointerUp = (event: PointerEvent) => {
    if (!pressed.current) return;
    const held = Date.now() - pressed.current;
    pressed.current = 0;
    if (!still) setPaused(false);
    if (held >= HOLD_MS) return;
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    go(event.clientX - box.left < box.width / 3 ? index - 1 : index + 1);
  };

  return (
    <section
      class={`ligungi-wrapped is-${slides[index]!.tone.split(' ')[0]}`}
      ref={root}
      tabIndex={-1}
      aria-roledescription="carousel"
      aria-label={w.label}
      style={{ '--scale': String(scale) }}
    >
      <div class="ligungi-wrapped__backdrop" aria-hidden="true" />
      <header class="ligungi-wrapped__top">
        <a class="ligungi-wrapped__logo" href="/">
          ligungi<span>.org</span>
        </a>
        <button type="button" class="ligungi-wrapped__icon" data-icon={icons.X} aria-label={w.close} title={w.close} onClick={onClose} />
      </header>
      <div class="ligungi-wrapped__progress" aria-hidden="true">
        {slides.map((slide, i) => (
          <i key={slide.id} class={i < index ? 'is-done' : i === index ? 'is-on' : undefined}>
            {i === index && (
              <b
                key={index}
                class={paused ? 'is-paused' : undefined}
                style={{ animationDuration: `${SLIDE_MS}ms` }}
                onAnimationEnd={() => (index < last ? go(index + 1) : setPaused(true))}
              />
            )}
          </i>
        ))}
      </div>
      <div class="ligungi-wrapped__stage" onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}>
        <div class="ligungi-wrapped__track" aria-live={paused ? 'polite' : 'off'}>
          {slides.map((slide, i) => {
            const offset = i - index;
            return (
              <div
                key={slide.id}
                ref={(element) => {
                  refs.current[i] = element;
                }}
                class={`ligungi-wrapped__slide is-${slide.tone.split(' ').join(' is-')}${offset === 0 ? ' is-current' : Math.abs(offset) === 1 ? ' is-side' : ''}`}
                style={{ '--offset': String(offset) }}
                role="group"
                aria-roledescription="slide"
                aria-label={w.slideOf(i + 1, slides.length)}
                aria-hidden={offset === 0 ? undefined : 'true'}
                inert={offset !== 0}
              >
                <p class="ligungi-wrapped__brand">
                  ligungi<span>.org</span> · {w.title(WRAPPED.year)}
                </p>
                {slide.body}
              </div>
            );
          })}
        </div>
        <button
          type="button"
          class="ligungi-wrapped__nav is-prev"
          data-icon={icons.JumpPrev}
          aria-label={w.previous}
          disabled={index === 0}
          onClick={() => go(index - 1)}
        />
        <button
          type="button"
          class="ligungi-wrapped__nav is-next"
          data-icon={icons.JumpNext}
          aria-label={w.next}
          disabled={index === last}
          onClick={() => go(index + 1)}
        />
      </div>
      <footer class="ligungi-wrapped__controls">
        <button type="button" class="button button-empty" {...(paused ? { 'data-icon': icons.PlayTriangle } : {})} onClick={() => setPaused(!paused)}>
          {paused ? w.resume : w.pause}
        </button>
        <button type="button" class="button" data-icon={icons.Download} disabled={busy} onClick={() => void share(false)}>
          {busy ? w.sharing : w.share}
        </button>
        {index === last && slides.length > 1 && (
          <button type="button" class="button button-empty" disabled={busy} onClick={() => void share(true)}>
            {w.shareAll}
          </button>
        )}
      </footer>
      {failed && (
        <p class="ligungi-wrapped__failed" role="alert">
          {w.shareFailed}
        </p>
      )}
      <p class="ligungi-wrapped__hint">{w.hint}</p>
    </section>
  );
};
