// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Messages } from '../i18n/messages.ts';

export const PRESS_GROUPS = ['logos', 'art', 'banners', 'screenshots'] as const;
export type PressGroup = (typeof PRESS_GROUPS)[number];
type PressName = keyof Messages['press']['names'];

export interface PressAsset {
  readonly group: PressGroup;
  readonly name: PressName;
  readonly theme?: 'dark' | 'light';
  /** In `public/press`. */
  readonly file: string;
  readonly width: number;
  readonly height: number;
  /** A smaller copy with the same name in `public/press/thumbs`, shown in the gallery instead of the large file. */
  readonly thumb?: boolean;
  /** What the preview sits on: the logos need a background that shows them, the rest have their own. */
  readonly backdrop?: 'dark' | 'light';
}

const asset = (group: PressGroup, name: PressName, file: string, width: number, height: number, extra: Partial<PressAsset> = {}): PressAsset => ({
  group,
  name,
  file,
  width,
  height,
  ...extra,
});

const banner = (name: PressName, size: string, theme: 'dark' | 'light'): PressAsset => {
  const [width = 0, height = 0] = size.split('x').map(Number);
  return asset('banners', name, `${name === 'button' ? 'button' : 'banner'}-${size}-${theme}.png`, width, height, { theme });
};

/** Rendered from `apps/web/brand` and screenshots of the site (see its README). */
export const PRESS_ASSETS: readonly PressAsset[] = [
  asset('logos', 'logoColor', 'logo-color-1600x480.png', 1600, 480, { thumb: true, backdrop: 'light' }),
  asset('logos', 'logoWhite', 'logo-white-1600x480.png', 1600, 480, { thumb: true, backdrop: 'dark' }),
  asset('logos', 'logoBlack', 'logo-black-1600x480.png', 1600, 480, { thumb: true, backdrop: 'light' }),
  asset('logos', 'icon', 'icon-1024.png', 1024, 1024, { thumb: true, backdrop: 'light' }),
  asset('art', 'keyartLogo', 'keyart-logo-1920x1080.jpg', 1920, 1080, { thumb: true }),
  asset('art', 'keyart', 'keyart-1920x1080.jpg', 1920, 1080, { thumb: true }),
  asset('art', 'cover', 'cover-1200x1600.jpg', 1200, 1600, { thumb: true }),
  asset('art', 'coverSquare', 'cover-square-1024x1024.jpg', 1024, 1024, { thumb: true }),
  asset('art', 'infographic', 'infographic-1920x1080.jpg', 1920, 1080, { thumb: true }),
  banner('banner', '728x90', 'dark'),
  banner('banner', '728x90', 'light'),
  banner('banner', '468x60', 'dark'),
  banner('banner', '468x60', 'light'),
  banner('banner', '300x250', 'dark'),
  banner('banner', '300x250', 'light'),
  banner('button', '88x31', 'dark'),
  banner('button', '88x31', 'light'),
  asset('banners', 'header', 'header-1500x500.jpg', 1500, 500, { thumb: true }),
  asset('banners', 'wideBanner', 'banner-680x240.png', 680, 240),
  ...(['home', 'puzzle', 'lessons', 'rules', 'practice', 'tv'] as const).map((shot) =>
    asset('screenshots', shot, `screenshot-${shot}-1920x1080.jpg`, 1920, 1080, { thumb: true }),
  ),
];
