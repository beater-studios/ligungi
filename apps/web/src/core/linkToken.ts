// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/** The pages a link sent by email opens, with its token in `?token=`. */
const LINK_PAGES = /^\/account\/(?:verify|reset)\/?$/;

let kept = '';

const read = (): void => {
  const { pathname, search } = window.location;
  if (!LINK_PAGES.test(pathname)) return;
  const token = new URLSearchParams(search).get('token');
  if (token === null) return;
  kept = token;
  window.history.replaceState(window.history.state, '', pathname);
};

// As the module loads, which the site does first of all: nothing else on the page ever sees the token in the address.
read();

/** The token of the link that opened the page, given only once; empty without one. */
export const takeLinkToken = (): string => {
  read();
  const token = kept;
  kept = '';
  return token;
};
