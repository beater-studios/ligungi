// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

// First, so the token of a link sent by email leaves the address before anything else runs.
import './core/linkToken.ts';
import './styles/fonts.css';
import './styles/site.scss';
import './styles/pages.scss';
import '@ligungi/board/gungiground.css';
import './styles/ligungi.scss';
import { render } from 'preact';
import { App } from './app.tsx';
import { isOverlay, loadRoute, watchLinks } from './routes.tsx';
import { showConsoleNotice } from './consoleNotice.ts';
import { watchIncoming } from './game/challenges.ts';
import { watchConnection } from './core/connection.ts';
import { goToTarget } from './core/router.ts';
import { inActivity, startActivity } from './discord/activity.ts';
import { startHolidays } from './holiday/holiday.ts';
import { loadPages, opensLongPage } from './i18n/content/index.ts';
import { loadLanguage } from './i18n/index.ts';
import { LATEST, loadNews, newsSeen, RELEASES } from './news/news.ts';
import { NEWS_SHOWN } from './news/NewsList.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { registerServiceWorker, rememberOfflineLang } from './offline.ts';
import { watchPush } from './push.ts';
import { recordVisit } from './pages/home/SupportCard.tsx';
import { prefs, resolveLang } from './prefs/prefs.ts';
import { loadSession, loadSessionSoon, openUnanswered, session } from './core/session.ts';
import { socket } from './core/socket.ts';

const root = document.getElementById('app')!;
const lang = resolveLang(prefs.get().lang);
// Opened without a connection (a page the service worker kept), the session is read again once the connection is back.
watchConnection(window, () => {
  socket.probe();
  void loadSession().catch(() => undefined);
});
// A phone cuts the connections of a page left for another app, and may only find out minutes after coming back.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') socket.probe();
});
if (inActivity) document.body.classList.add('ligungi-discord');
else recordVisit();
// Inside Discord the page lives only as long as the call, so nothing is kept for offline use.
if (import.meta.env.PROD && !inActivity) {
  registerServiceWorker();
  rememberOfflineLang(lang);
  prefs.subscribe(() => rememberOfflineLang(resolveLang(prefs.get().lang)));
}
// The long pages are loaded when first shown; the ones opened directly are waited for, like the language.
const longPage = opensLongPage(window.location.pathname);
// The news page's texts too, and the home page's card, so nothing under it moves when it shows.
const { pathname } = window.location;
const news = pathname === '/news' ? RELEASES.slice(0, NEWS_SHOWN) : pathname === '/' && !newsSeen() ? [LATEST] : null;

// Inside Discord the page opens at once, signed out, and its card says it is connecting: the sign-in waits for Discord's
// handshake and, the first time, for the player to authorize the app. The session and the socket follow the sign-in.
// Elsewhere it waits for the server to say who is signed in, and without an answer (offline) opens all the same: the
// computer, the lessons and the analysis board need no account, and results stay in the browser until the account is back.
if (inActivity) session.set({ loaded: true, user: null, moderator: false, unknown: true });
const opening = inActivity ? Promise.resolve(undefined) : loadSessionSoon().catch(openUnanswered);
Promise.all([
  // Without the server, nobody can say the holidays are off.
  opening.then((me) => startHolidays(me?.holidays ?? true)),
  loadLanguage(lang),
  longPage ? loadPages(lang) : undefined,
  news ? loadNews(lang, news) : undefined,
  // The page takes over the HTML the server sent only once its code is here; one that fails says so by itself.
  loadRoute(pathname).catch(() => undefined),
])
  .catch(() => undefined)
  .finally(() => {
    watchIncoming();
    if (import.meta.env.PROD && !inActivity) watchPush();
    socket.watch(isOverlay(window.location.pathname));
    socket.connect();
    // The pages have their own; this one is for the parts around them.
    render(
      <ErrorBoundary at="">
        <App />
      </ErrorBoundary>,
      root,
    );
    goToTarget();
    watchLinks();
    if (import.meta.env.PROD) showConsoleNotice();
  });
if (inActivity) {
  void startActivity()
    .then(loadSession)
    .then(() => {
      socket.reset();
      socket.connect();
    })
    .catch(openUnanswered);
}
