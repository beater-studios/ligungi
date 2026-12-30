// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect } from 'preact/hooks';
import { getT, useT } from './i18n/index.ts';
import { notify } from './notify.ts';
import { CookieBanner } from './layout/Consent.tsx';
import { ActivityFooter, useActivityChrome } from './discord/Hub.tsx';
import { inActivity } from './discord/activity.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { ConnectionToast } from './layout/ConnectionToast.tsx';
import { matchRoute, navigate, useLocation } from './core/router.ts';
import { applyHead } from './seo.ts';
import { socket } from './core/socket.ts';
import { isOverlay, NotFound, ROUTES } from './routes.tsx';
import { HolidaySky } from './holiday/Sky.tsx';
import { Header } from './layout/Header.tsx';
import { SiteFooter } from './layout/SiteFooter.tsx';
import { TourHost } from './tour/TourHost.tsx';
import { EmailGate, gatedPath, useEmailGate } from './pages/account/EmailGate.tsx';

export const App = () => {
  const { path } = useLocation();
  const t = useT();
  const routed = matchRoute(ROUTES, path);
  // The server refuses every action of an account that must confirm its email; the page says why instead of showing them.
  const gated = useEmailGate() && gatedPath(path);
  const content = gated ? <EmailGate /> : routed;
  useActivityChrome(path);
  useEffect(() => socket.watch(isOverlay(path)), [path]);
  const found = content !== undefined;
  useEffect(() => applyHead(t, path, found), [t, path, found]);
  useEffect(
    () =>
      socket.on((message) => {
        // A streaming overlay stays on its page, even in a browser where the player is signed in.
        if (message.t !== 'redirect' || isOverlay(window.location.pathname)) return;
        navigate(message.path);
        const { gameStarted, gameStartedBody } = getT().notify;
        notify({ title: gameStarted, body: gameStartedBody, tag: `start:${message.path}`, path: message.path });
      }),
    [],
  );
  // Streaming software shows the page as it is: no header, footer, cookie banner or connection notice.
  if (isOverlay(path))
    return (
      <div id="main-wrap">
        <ErrorBoundary at={path} silent>
          {content}
        </ErrorBoundary>
      </div>
    );
  return (
    <>
      {!inActivity && <HolidaySky />}
      <Header />
      <div id="main-wrap" class="is2d">
        <ErrorBoundary at={path}>{content ?? <NotFound />}</ErrorBoundary>
      </div>
      {inActivity ? <ActivityFooter /> : <SiteFooter />}
      <CookieBanner />
      <ConnectionToast />
      {!inActivity && !gated && <TourHost />}
    </>
  );
};
