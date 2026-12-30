// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/** The size a slide is laid out at; the picture is `SCALE` times it, 1080×1920 as a story wants. */
export const SLIDE = { width: 360, height: 640 } as const;
const SCALE = 3;
const XHTML = 'http://www.w3.org/1999/xhtml';

const inlined = new Map<string, Promise<string>>();

/** A file as a `data:` address, so the picture needs nothing from the network once drawn. */
const asData = (url: string): Promise<string> => {
  let found = inlined.get(url);
  if (!found) {
    found = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`${res.status} ${url}`);
        return res.blob();
      })
      .then(
        (blob) =>
          new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
          }),
      );
    // A failed file is tried again for the next picture.
    found.catch(() => inlined.delete(url));
    inlined.set(url, found);
  }
  return found;
};

const unquote = (name: string): string =>
  name
    .trim()
    .replace(/^["']|["']$/g, '')
    .toLowerCase();

/** Pseudo-elements and states left out to test whether a rule reaches an element of the slide. */
const PSEUDO =
  /::?(before|after|marker|placeholder|selection|backdrop|hover|focus-visible|focus-within|focus|active|visited|-webkit-[a-z-]+|-moz-[a-z-]+)(\([^)]*\))?/g;

/** The selectors of a list, split at the commas outside parentheses and brackets (`:is(a, b)` stays whole). */
export const splitSelectors = (list: string): string[] => {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < list.length; i++) {
    const char = list[i];
    if (char === '(' || char === '[') depth++;
    else if (char === ')' || char === ']') depth--;
    else if (char === ',' && depth === 0) {
      out.push(list.slice(start, i));
      start = i + 1;
    }
  }
  out.push(list.slice(start));
  return out.map((part) => part.trim()).filter(Boolean);
};

/** The document's root and body stand for the picture's two wrappers, which carry their classes. */
const rooted = (selectors: readonly string[]): string =>
  selectors
    .map((part) =>
      part
        .trim()
        .replace(/^(html|:root)(?=[.\s:[#>~+]|$)/, 'div.ligungi-capture')
        .replace(/(^|\s)body(?=[.\s:[#>~+]|$)/, '$1div.ligungi-capture-body'),
    )
    .join(', ');

interface SiteStyles {
  readonly fonts: ReadonlyArray<{ readonly family: string; readonly css: string }>;
  readonly rules: ReadonlyArray<{ readonly selectors: ReadonlyArray<{ readonly text: string; readonly plain: string }>; readonly css: string }>;
}

let read: { readonly window: string; readonly styles: SiteStyles } | null = null;

/** The site's fonts and the rules that apply to this window, read once: a year has some twenty screens to draw. */
const siteStyles = (): SiteStyles => {
  const size = `${window.innerWidth}x${window.innerHeight}/${document.styleSheets.length}`;
  if (read?.window === size) return read.styles;
  const fonts: Array<SiteStyles['fonts'][number]> = [];
  const found: Array<SiteStyles['rules'][number]> = [];
  const visit = (rules: CSSRuleList) => {
    for (const rule of rules) {
      if (rule instanceof CSSFontFaceRule) {
        fonts.push({ family: unquote(rule.style.getPropertyValue('font-family')), css: rule.cssText });
      } else if (rule instanceof CSSStyleRule) {
        const selectors = splitSelectors(rule.selectorText).map((text) => ({ text, plain: text.replace(PSEUDO, '').trim() }));
        found.push({ selectors, css: rule.style.cssText });
      } else if (rule instanceof CSSMediaRule) {
        if (matchMedia(rule.conditionText).matches) visit(rule.cssRules);
      } else if (rule instanceof CSSSupportsRule || (typeof CSSLayerBlockRule !== 'undefined' && rule instanceof CSSLayerBlockRule)) {
        visit((rule as CSSGroupingRule).cssRules);
      }
    }
  };
  for (const sheet of document.styleSheets) {
    try {
      visit(sheet.cssRules);
    } catch {
      // A sheet from another origin cannot be read; the site has none.
    }
  }
  read = { window: size, styles: { fonts, rules: found } };
  return read.styles;
};

/** The rules of the site's style sheets that reach the slide, and the fonts it uses. */
const stylesFor = (root: Element): string => {
  const families = new Set<string>();
  for (const element of [root, ...root.querySelectorAll('*')]) {
    for (const name of getComputedStyle(element).fontFamily.split(',')) families.add(unquote(name));
  }
  const reaches = (plain: string): boolean => {
    if (!plain) return false;
    try {
      return root.matches(plain) || root.querySelector(plain) !== null;
    } catch {
      return false;
    }
  };
  const { fonts, rules } = siteStyles();
  const out = fonts.filter(({ family }) => families.has(family)).map(({ css }) => css);
  for (const { selectors, css } of rules) {
    const kept = selectors.filter(({ plain }) => reaches(plain));
    if (kept.length) out.push(`${rooted(kept.map(({ text }) => text))} { ${css} }`);
  }
  return out.join('\n');
};

/** Every `url(...)` of the styles as a `data:` address. */
const inlineUrls = async (css: string): Promise<string> => {
  const urls = new Set([...css.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)].map((match) => match[2]!).filter((url) => !/^(data:|#)/.test(url)));
  let out = css;
  for (const url of urls) {
    try {
      const data = await asData(new URL(url, location.href).href);
      out = out.split(url).join(data);
    } catch {
      // A missing file leaves its place empty in the picture.
    }
  }
  return out;
};

/** Draws an SVG with HTML inside, waiting a moment more: some browsers decode it before its fonts are ready. */
const draw = async (svg: string): Promise<Blob | null> => {
  const image = new Image();
  // Not a blob: address, though lighter: some browsers refuse to read back a canvas an SVG with HTML from one was drawn on.
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = SLIDE.width * SCALE;
  canvas.height = SLIDE.height * SCALE;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  await new Promise((resolve) => setTimeout(resolve, 120));
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
};

/**
 * A slide as a picture: the element copied with the style rules that reach it into an SVG, then drawn on a canvas, all
 * in the browser. What is marked `data-capture="skip"` (the buttons) stays out.
 */
export const captureSlide = async (slide: HTMLElement): Promise<Blob | null> => {
  await document.fonts?.ready;
  const clone = slide.cloneNode(true) as HTMLElement;
  // The animations of the screen shown are tied to `is-current`; the picture shows how the screen ends.
  clone.classList.remove('is-current', 'is-side');
  clone.removeAttribute('hidden');
  clone.removeAttribute('inert');
  clone.removeAttribute('aria-hidden');
  clone.style.removeProperty('transform');
  clone.style.position = 'relative';
  clone.style.inset = 'auto';
  clone.style.opacity = '1';
  clone.style.filter = 'none';
  clone.style.display = 'flex';
  // What the slide inherits from the page, which the picture does not have.
  const inherited = getComputedStyle(slide);
  for (const property of ['font-family', 'font-size', 'line-height', 'color', 'letter-spacing', 'font-weight'])
    clone.style.setProperty(property, inherited.getPropertyValue(property));
  for (const skipped of clone.querySelectorAll('[data-capture="skip"]')) skipped.remove();
  // A number shared while it counts up shows its value, not the step it was at.
  for (const step of clone.querySelectorAll('[data-count="step"]')) step.remove();
  for (const value of clone.querySelectorAll('[data-count="value"]')) value.classList.remove('ligungi-sr-only');
  for (const image of clone.querySelectorAll('img')) {
    const src = image.getAttribute('src');
    if (src && !src.startsWith('data:')) image.setAttribute('src', await asData(new URL(src, location.href).href).catch(() => src));
    image.removeAttribute('loading');
  }
  const css = await inlineUrls(stylesFor(slide));
  const root = document.documentElement;
  const outer = document.createElementNS(XHTML, 'div');
  outer.setAttribute('class', `ligungi-capture ${root.className}`);
  outer.setAttribute('style', `${root.getAttribute('style') ?? ''};width:${SLIDE.width}px;height:${SLIDE.height}px;margin:0;overflow:hidden`);
  const style = document.createElementNS(XHTML, 'style');
  style.textContent = `${css}\n*{animation:none!important;transition:none!important}`;
  const body = document.createElementNS(XHTML, 'div');
  body.setAttribute('class', `ligungi-capture-body ${document.body.className}`);
  body.setAttribute('style', 'margin:0;background:none');
  body.append(clone);
  outer.append(style, body);
  const html = new XMLSerializer().serializeToString(outer);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SLIDE.width * SCALE}" height="${SLIDE.height * SCALE}" viewBox="0 0 ${SLIDE.width} ${SLIDE.height}">` +
    `<foreignObject x="0" y="0" width="${SLIDE.width}" height="${SLIDE.height}">${html}</foreignObject></svg>`;
  return draw(svg);
};

/** `late`: the browser opens the share sheet only right after a tap, and the pictures took longer than that. */
export type Shared = 'done' | 'closed' | 'late' | 'failed';

/** Shares the pictures where the device has a share sheet for files (phones and tablets), else downloads them. */
export const shareFiles = async (files: readonly File[], text: string): Promise<Shared> => {
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({ files: [...files] })) {
    try {
      await navigator.share({ files: [...files], text });
      return 'done';
    } catch (error) {
      const name = error instanceof DOMException ? error.name : '';
      return name === 'AbortError' ? 'closed' : name === 'NotAllowedError' ? 'late' : 'failed';
    }
  }
  for (const file of files) {
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return 'done';
};
