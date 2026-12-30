// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { WRAPPED } from '@ligungi/protocol';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useScrollLock } from '../core/scrollLock.ts';
import { useT } from '../i18n/index.ts';
import { icons } from '../icons.ts';
import { captureSlide, shareFiles, SLIDE } from './capture.ts';
import { Drift } from './pieces.tsx';
import { COUNT_MS, SlideNow, type Slide } from './slides.tsx';

/** How long a screen stays before the next one, unless paused. */
const SLIDE_MS = 9000;
/** A press longer than this pauses instead of moving on. */
const HOLD_MS = 300;

/** A phone lying down: the controls go beside the slide instead of under it. The same as in `_wrapped.scss`. */
const LYING = '(max-height: 520px) and (min-aspect-ratio: 1/1)';

/** The scale that fits a slide in the window, with room for the controls. */
const useFit = (): number => {
  const measure = () => {
    const controls = window.matchMedia?.(LYING).matches ? 36 : 190;
    return Math.min((window.innerWidth - 24) / SLIDE.width, (window.innerHeight - controls) / SLIDE.height, 1.35);
  };
  const [scale, setScale] = useState(measure);
  useEffect(() => {
    const onResize = () => setScale(measure());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return Math.max(0.4, scale);
};

/** Gives the page a moment between two pictures, which keep it busy, so the story goes on moving. */
const breathe = (): Promise<void> =>
  new Promise((resolve) => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout: 500 });
    else setTimeout(resolve, 50);
  });

/** Not `disabled` while the picture is made: a focused button would drop the focus, and the keys of the story with it. */
const ShareButton = (props: {
  readonly icon?: string;
  readonly empty?: boolean;
  readonly preparing: boolean;
  readonly onClick: () => void;
  readonly children: string;
}) => {
  const { sharing } = useT().wrapped;
  return (
    <button
      type="button"
      class={`button${props.empty ? ' button-empty' : ''}${props.preparing ? ' disabled' : ''}`}
      data-icon={props.icon}
      aria-disabled={props.preparing}
      onClick={() => !props.preparing && props.onClick()}
    >
      {props.preparing ? sharing : props.children}
    </button>
  );
};

/**
 * The year in review as a story: one screen at a time, moving on by itself, with the arrows, a tap or a click; held
 * down or with Space it pauses. It moves the same with reduced motion: a year in review is meant to be watched, and it
 * can be paused at any time. Each screen can be shared as a picture, and from the last one all of them.
 */
export const Story = ({ slides, onClose }: { slides: readonly Slide[]; onClose: () => void }) => {
  const t = useT();
  const w = t.wrapped;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** The picture of each screen made so far, `null` for one that failed. */
  const [made, setMade] = useState<ReadonlyMap<number, Blob | null>>(new Map());
  const scale = useFit();
  const refs = useRef<Array<HTMLElement | null>>([]);
  const pictures = useRef(new Map<number, Promise<Blob | null>>());
  /** One picture at a time: each keeps the page busy. */
  const line = useRef<Promise<unknown>>(Promise.resolve());
  /** The press under way: since when, and whether the story was paused before it. */
  const pressed = useRef<{ readonly at: number; readonly paused: boolean } | null>(null);
  const root = useRef<HTMLElement>(null);
  const last = slides.length - 1;

  const go = (to: number) => {
    setNotice(null);
    setIndex(Math.max(0, Math.min(last, to)));
  };
  useEffect(() => {
    root.current?.focus();
  }, []);
  useScrollLock();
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
      found = line.current.then(() => captureSlide(slide)).catch(() => null);
      line.current = found.then(breathe);
      pictures.current.set(i, found);
      void found.then((blob) => {
        // One that failed (a phone out of memory) is tried again the next time it is asked for.
        if (!blob) pictures.current.delete(i);
        setMade((before) => new Map(before).set(i, blob));
      });
    }
    return found ?? Promise.resolve(null);
  };
  // The picture of a screen is made while it is read, so sharing it is at once: phones only open the share sheet right
  // after the tap, and the button waits for it. The ones skipped too fast are made next, for "share all".
  // It waits for the numbers to count up.
  useEffect(() => {
    let stop = false;
    const timer = setTimeout(async () => {
      if (shareable(index)) await picture(index);
      for (let i = 0; i < index && !stop; i++) if (shareable(i)) await picture(i);
    }, COUNT_MS + 500);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [index]);

  const shareable = (i: number) => slides[i]?.share !== false;
  const all = slides.flatMap((_, i) => (shareable(i) ? [i] : []));

  const share = async (wanted: readonly number[]) => {
    // The screen stays put under the share sheet.
    setPaused(true);
    setBusy(true);
    setNotice(null);
    try {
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
      const shared = files.length === 0 ? 'failed' : await shareFiles(files, `${w.shareText(WRAPPED.year)} · ligungi.org/wrapped`);
      if (shared === 'failed') setNotice(w.shareFailed);
      else if (shared === 'late') setNotice(w.shareAgain);
      else if (files.length < wanted.length) setNotice(w.shareMissing(wanted.length - files.length));
    } finally {
      setBusy(false);
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || (event.target as Element).closest('a, button')) return;
    pressed.current = { at: Date.now(), paused };
    // A mouse let go outside the stage still ends the press here.
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    setPaused(true);
  };
  /** Ends the press, leaving the story paused only if it was before it. */
  const release = () => {
    const press = pressed.current;
    pressed.current = null;
    if (press) setPaused(press.paused);
    return press;
  };
  const onPointerUp = (event: PointerEvent) => {
    const press = release();
    const stage = event.currentTarget as HTMLElement;
    const box = stage.getBoundingClientRect();
    if (!press || Date.now() - press.at >= HOLD_MS || event.clientY < box.top || event.clientY > box.bottom) return;
    go(event.clientX - box.left < box.width / 3 ? index - 1 : index + 1);
  };

  const preparing = (wanted: readonly number[]): boolean => busy || !wanted.every((i) => made.has(i));
  return (
    <section
      class={`ligungi-wrapped is-${slides[index]!.tone.split(' ')[0]}${paused ? ' is-paused' : ''}`}
      ref={root}
      tabIndex={-1}
      aria-roledescription={w.carousel}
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
                style={{ '--wrapped-slide-ms': `${SLIDE_MS}ms` }}
                onAnimationEnd={() => index < last && go(index + 1)}
              />
            )}
          </i>
        ))}
      </div>
      <div class="ligungi-wrapped__stage" onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerCancel={release}>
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
                aria-roledescription={w.screen}
                aria-label={w.slideOf(i + 1, slides.length)}
                aria-hidden={offset === 0 ? undefined : 'true'}
                inert={offset !== 0}
              >
                <Drift seed={i + 1} />
                <p class="ligungi-wrapped__brand">
                  ligungi<span>.org</span> · {w.title(WRAPPED.year)}
                </p>
                <SlideNow.Provider value={offset === 0}>{slide.body}</SlideNow.Provider>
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
        {shareable(index) && (
          <ShareButton icon={icons.Download} preparing={preparing([index])} onClick={() => void share([index])}>
            {w.shareThis}
          </ShareButton>
        )}
        {index === last && all.length > 1 && (
          <ShareButton empty preparing={preparing(all)} onClick={() => void share(all)}>
            {w.shareAll}
          </ShareButton>
        )}
      </footer>
      {notice && (
        <p class="ligungi-wrapped__failed" role="alert">
          {notice}
        </p>
      )}
      <p class="ligungi-wrapped__hint">{w.hint}</p>
    </section>
  );
};
