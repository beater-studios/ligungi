// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ComponentType, VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useT } from './i18n/index.ts';
import { INFO_KINDS, isInfoKind } from './pages/infoKinds.ts';
import { GamePage } from './pages/GamePage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { ActivityHub } from './discord/Hub.tsx';
import { activityTab, inActivity } from './discord/activity.ts';
import { MODES, type Mode } from '@ligungi/engine';
import { SHORT_LINKS, TV_CHANNELS, type TvChannel } from '@ligungi/protocol';
import { LESSON_STAGE_IDS } from '@ligungi/content';
import { pageOnDemand, type PageOnDemand } from './core/page.tsx';
import { matchRoute, navigate, type Route } from './core/router.ts';
import { useStore } from './core/store.ts';

// Each page comes when it is opened. The home page and the game page stay with the site's own code: the first is where most
// visits start, and a game that starts must show at once.
const AccountPage = pageOnDemand(
  () => import('./pages/AccountPage.tsx'),
  (module) => module.AccountPage,
);
const AchievementsPage = pageOnDemand(
  () => import('./pages/AchievementsPage.tsx'),
  (module) => module.AchievementsPage,
);
const AnalysisPage = pageOnDemand(
  () => import('./pages/AnalysisPage.tsx'),
  (module) => module.AnalysisPage,
);
const ArenaOverlayPage = pageOnDemand(
  () => import('./pages/ArenaOverlayPage.tsx'),
  (module) => module.ArenaOverlayPage,
);
const ArenaPage = pageOnDemand(
  () => import('./pages/ArenaPage.tsx'),
  (module) => module.ArenaPage,
);
const AuthPage = pageOnDemand(
  () => import('./pages/AuthPage.tsx'),
  (module) => module.AuthPage,
);
const ChallengePage = pageOnDemand(
  () => import('./pages/ChallengePage.tsx'),
  (module) => module.ChallengePage,
);
const ComputerPage = pageOnDemand(
  () => import('./pages/ComputerPage.tsx'),
  (module) => module.ComputerPage,
);
const CoordinatesPage = pageOnDemand(
  () => import('./pages/CoordinatesPage.tsx'),
  (module) => module.CoordinatesPage,
);
const EditorPage = pageOnDemand(
  () => import('./pages/EditorPage.tsx'),
  (module) => module.EditorPage,
);
const ForgotPage = pageOnDemand(
  () => import('./pages/EmailPages.tsx'),
  (module) => module.ForgotPage,
);
const ResetPage = pageOnDemand(
  () => import('./pages/EmailPages.tsx'),
  (module) => module.ResetPage,
);
const VerifyPage = pageOnDemand(
  () => import('./pages/EmailPages.tsx'),
  (module) => module.VerifyPage,
);
const EventsPage = pageOnDemand(
  () => import('./pages/EventsPage.tsx'),
  (module) => module.EventsPage,
);
const ExplorerPage = pageOnDemand(
  () => import('./pages/ExplorerPage.tsx'),
  (module) => module.ExplorerPage,
);
const FriendsPage = pageOnDemand(
  () => import('./pages/FriendsPage.tsx'),
  (module) => module.FriendsPage,
);
const GameSearchPage = pageOnDemand(
  () => import('./pages/GameSearchPage.tsx'),
  (module) => module.GameSearchPage,
);
const HolidayPage = pageOnDemand(
  () => import('./pages/HolidayPage.tsx'),
  (module) => module.HolidayPage,
);
const InfoPage = pageOnDemand(
  () => import('./pages/InfoPage.tsx'),
  (module) => module.InfoPage,
);
const InsightsPage = pageOnDemand(
  () => import('./pages/InsightsPage.tsx'),
  (module) => module.InsightsPage,
);
const LearnPage = pageOnDemand(
  () => import('./pages/LearnPage.tsx'),
  (module) => module.LearnPage,
);
const LessonsPage = pageOnDemand(
  () => import('./pages/LessonsPage.tsx'),
  (module) => module.LessonsPage,
);
const ModPage = pageOnDemand(
  () => import('./pages/ModPage.tsx'),
  (module) => module.ModPage,
);
const OverlayPage = pageOnDemand(
  () => import('./pages/OverlayPage.tsx'),
  (module) => module.OverlayPage,
);
const PlayersPage = pageOnDemand(
  () => import('./pages/PlayersPage.tsx'),
  (module) => module.PlayersPage,
);
const PracticePage = pageOnDemand(
  () => import('./pages/PracticePage.tsx'),
  (module) => module.PracticePage,
);
const ProfilePage = pageOnDemand(
  () => import('./pages/ProfilePage.tsx'),
  (module) => module.ProfilePage,
);
const PuzzleDashboardPage = pageOnDemand(
  () => import('./pages/PuzzleDashboardPage.tsx'),
  (module) => module.PuzzleDashboardPage,
);
const PuzzleRankingPage = pageOnDemand(
  () => import('./pages/PuzzleRankingPage.tsx'),
  (module) => module.PuzzleRankingPage,
);
const PuzzleRunPage = pageOnDemand(
  () => import('./pages/PuzzleRunPage.tsx'),
  (module) => module.PuzzleRunPage,
);
const PuzzlesPage = pageOnDemand(
  () => import('./pages/PuzzlesPage.tsx'),
  (module) => module.PuzzlesPage,
);
const RacePage = pageOnDemand(
  () => import('./pages/RacePage.tsx'),
  (module) => module.RacePage,
);
const RacerPage = pageOnDemand(
  () => import('./pages/RacerPage.tsx'),
  (module) => module.RacerPage,
);
const RankingPage = pageOnDemand(
  () => import('./pages/RankingPage.tsx'),
  (module) => module.RankingPage,
);
const ScheduledPage = pageOnDemand(
  () => import('./pages/ScheduledPage.tsx'),
  (module) => module.ScheduledPage,
);
const SeasonPage = pageOnDemand(
  () => import('./pages/SeasonPage.tsx'),
  (module) => module.SeasonPage,
);
const SettingsPage = pageOnDemand(
  () => import('./pages/SettingsPage.tsx'),
  (module) => module.SettingsPage,
);
const SheetPage = pageOnDemand(
  () => import('./pages/SheetPage.tsx'),
  (module) => module.SheetPage,
);
const StudiesPage = pageOnDemand(
  () => import('./pages/StudiesPage.tsx'),
  (module) => module.StudiesPage,
);
const StudyPage = pageOnDemand(
  () => import('./pages/StudyPage.tsx'),
  (module) => module.StudyPage,
);
const SwissPage = pageOnDemand(
  () => import('./pages/SwissPage.tsx'),
  (module) => module.SwissPage,
);
const TourPage = pageOnDemand(
  () => import('./pages/TourPage.tsx'),
  (module) => module.TourPage,
);
const TvChannelPage = pageOnDemand(
  () => import('./pages/TvChannelPage.tsx'),
  (module) => module.TvChannelPage,
);
const TvPage = pageOnDemand(
  () => import('./pages/TvPage.tsx'),
  (module) => module.TvPage,
);
const WrappedPage = pageOnDemand(
  () => import('./pages/WrappedPage.tsx'),
  (module) => module.WrappedPage,
);

/** A short link reached inside the site (the server redirects it on a full page load): leave for its target. */
const ShortLink = ({ to }: { to: string }) => {
  const t = useT();
  useEffect(() => window.location.replace(to), [to]);
  return (
    <main class="ligungi-page">
      <p class="ligungi-notice">{t.common.loading}</p>
    </main>
  );
};

/** Inside Discord the home page starts on the call's rooms; the header switch goes back to the site's lobby. */
const Home = () => {
  const tab = useStore(activityTab);
  return inActivity && tab === 'call' ? <ActivityHub /> : <HomePage />;
};

/**
 * The design page (every component, color and pattern) is for building the site: it exists only in development
 * (`npm run dev`), loaded when opened, so none of it reaches the production bundle.
 */
const DevDesignPage = () => {
  const [Page, setPage] = useState<ComponentType | null>(null);
  useEffect(() => {
    void import('./pages/DesignPage.tsx').then((module) => setPage(() => module.DesignPage));
  }, []);
  return Page ? <Page /> : <main class="ligungi-page" />;
};

/** The streaming overlays, a player's and the weekly Arena's: pages with nothing around them, for streaming software. */
const PLAYER_OVERLAY = /^\/@\/([A-Za-z0-9_-]+)\/overlay$/;
const ARENA_OVERLAY = /^\/arena(?:\/[A-Za-z0-9]{8})?\/overlay$/;
export const isOverlay = (path: string): boolean => PLAYER_OVERLAY.test(path) || ARENA_OVERLAY.test(path);

export const ROUTES: Route<VNode>[] = [
  ...Object.entries(SHORT_LINKS).map(([path, to]): Route<VNode> => ({ pattern: new RegExp(`^${path}$`), render: () => <ShortLink to={to} /> })),
  { pattern: /^\/$/, render: () => <Home /> },
  { pattern: /^\/computer$/, render: () => <ComputerPage /> },
  { pattern: /^\/analysis$/, render: () => <AnalysisPage /> },
  { pattern: /^\/editor$/, render: () => <EditorPage /> },
  { pattern: /^\/learn$/, render: () => <LearnPage /> },
  { pattern: /^\/learn\/sheet$/, render: () => <SheetPage /> },
  { pattern: /^\/tour$/, render: () => <TourPage /> },
  { pattern: /^\/lessons$/, render: () => <LessonsPage /> },
  { pattern: new RegExp(`^/lessons/(${LESSON_STAGE_IDS.join('|')})$`), render: ([stage]) => <LessonsPage stage={stage!} /> },
  { pattern: new RegExp(`^/lessons/(${LESSON_STAGE_IDS.join('|')})/(\\d{1,2})$`), render: ([stage, n]) => <LessonsPage stage={stage!} exercise={Number(n)} /> },
  { pattern: /^\/coordinates$/, render: () => <CoordinatesPage /> },
  { pattern: /^\/study$/, render: () => <StudiesPage /> },
  { pattern: /^\/study\/([A-Za-z0-9]{8})$/, render: ([id]) => <StudyPage key={id} id={id!} /> },
  { pattern: /^\/explorer$/, render: () => <ExplorerPage /> },
  { pattern: /^\/games$/, render: () => <GameSearchPage /> },
  { pattern: /^\/practice$/, render: () => <PracticePage /> },
  { pattern: /^\/practice\/([a-z-]{1,40})$/, render: ([id]) => <PracticePage id={id!} /> },
  { pattern: /^\/puzzles$/, render: () => <PuzzlesPage /> },
  { pattern: /^\/streak$/, render: () => <PuzzleRunPage key="streak" kind="streak" /> },
  { pattern: /^\/storm$/, render: () => <PuzzleRunPage key="storm" kind="storm" /> },
  { pattern: /^\/arena$/, render: () => <ArenaPage /> },
  { pattern: /^\/arena\/season$/, render: () => <SeasonPage /> },
  { pattern: /^\/arena\/season\/(S0|\d{4}-Q[1-4])$/, render: ([id]) => <SeasonPage key={id} id={id!} /> },
  { pattern: /^\/arena\/([A-Za-z0-9]{8})$/, render: ([id]) => <ArenaPage key={id} id={id!} /> },
  { pattern: /^\/swiss$/, render: () => <SwissPage /> },
  { pattern: /^\/swiss\/([A-Za-z0-9]{8})$/, render: ([id]) => <SwissPage key={id} id={id!} /> },
  { pattern: /^\/racer$/, render: () => <RacerPage /> },
  { pattern: /^\/racer\/([A-Za-z0-9]{8})$/, render: ([id]) => <RacePage key={id} id={id!} /> },
  { pattern: /^\/puzzles\/daily$/, render: () => <PuzzlesPage daily /> },
  { pattern: /^\/puzzles\/dashboard$/, render: () => <PuzzleDashboardPage /> },
  { pattern: /^\/puzzles\/([0-9a-f]{8})$/, render: ([id]) => <PuzzlesPage id={id!} /> },
  // The mate problems became puzzles: old links keep working.
  { pattern: /^\/problems$/, render: () => <Redirect to="/puzzles" /> },
  { pattern: /^\/problems\/([0-9a-f]{8})$/, render: ([id]) => <Redirect to={`/puzzles/${id!}`} /> },
  { pattern: /^\/tv$/, render: () => <TvPage /> },
  { pattern: new RegExp(`^/tv/(${TV_CHANNELS.join('|')})$`), render: ([channel]) => <TvChannelPage channel={channel as TvChannel} /> },
  { pattern: /^\/settings$/, render: () => <SettingsPage /> },
  { pattern: /^\/holidays$/, render: () => <HolidayPage /> },
  { pattern: /^\/wrapped$/, render: () => <WrappedPage /> },
  { pattern: /^\/account$/, render: () => <AccountPage section="profile" /> },
  { pattern: /^\/account\/forgot$/, render: () => <ForgotPage /> },
  { pattern: /^\/account\/reset$/, render: () => <ResetPage /> },
  { pattern: /^\/account\/verify$/, render: () => <VerifyPage /> },
  {
    pattern: /^\/account\/(privacy|security|data)$/,
    render: ([section]) => <AccountPage section={section === 'security' ? 'security' : section === 'data' ? 'data' : 'privacy'} />,
  },
  { pattern: /^\/mod$/, render: () => <ModPage /> },
  { pattern: /^\/friends$/, render: () => <FriendsPage /> },
  // A tool for building the site, in development only (see DevDesignPage).
  ...(import.meta.env.DEV ? [{ pattern: /^\/design$/, render: () => <DevDesignPage /> }] : []),
  { pattern: new RegExp(`^/(${INFO_KINDS.join('|')})$`), render: ([kind]) => (isInfoKind(kind!) ? <InfoPage kind={kind} /> : <NotFound />) },
  { pattern: /^\/players$/, render: () => <PlayersPage /> },
  { pattern: /^\/achievements$/, render: () => <AchievementsPage /> },
  { pattern: /^\/events$/, render: () => <EventsPage /> },
  { pattern: /^\/ranking$/, render: () => <RankingPage /> },
  { pattern: /^\/ranking\/puzzles$/, render: () => <PuzzleRankingPage /> },
  { pattern: new RegExp(`^/ranking/(${MODES.join('|')})$`), render: ([mode]) => <RankingPage key={mode} mode={mode as Mode} /> },
  { pattern: /^\/login$/, render: () => <AuthPage signup={false} /> },
  { pattern: /^\/signup$/, render: () => <AuthPage signup /> },
  { pattern: /^\/@\/([A-Za-z0-9_-]+)$/, render: ([name]) => <ProfilePage name={name!} /> },
  { pattern: /^\/@\/([A-Za-z0-9_-]+)\/insights$/, render: ([name]) => <InsightsPage name={name!} /> },
  { pattern: PLAYER_OVERLAY, render: ([name]) => <OverlayPage name={name!} /> },
  { pattern: /^\/arena\/overlay$/, render: () => <ArenaOverlayPage /> },
  { pattern: /^\/arena\/([A-Za-z0-9]{8})\/overlay$/, render: ([id]) => <ArenaOverlayPage key={id} id={id!} /> },
  { pattern: /^\/challenge\/([A-Za-z0-9]+)$/, render: ([id]) => <ChallengePage key={id} id={id!} /> },
  { pattern: /^\/scheduled\/([A-Za-z0-9]{8})$/, render: ([id]) => <ScheduledPage key={id} id={id!} /> },
  { pattern: /^\/([A-Za-z0-9]{8})$/, render: ([id]) => <GamePage id={id!} /> },
];

/** Downloads the code of the page at `path`, if it is not in yet. */
export const loadRoute = async (path: string): Promise<void> => {
  const type: unknown = matchRoute(ROUTES, path)?.type;
  if (typeof type === 'function' && 'load' in type) await (type as unknown as PageOnDemand).load();
};

/** Starts on a link's page as the pointer or the focus reaches it, so the click finds it there. */
export const watchLinks = (): void => {
  const onLink = (event: Event) => {
    const link = event.target instanceof Element ? event.target.closest('a') : null;
    if (link && link.origin === window.location.origin) loadRoute(link.pathname).catch(() => undefined);
  };
  for (const type of ['pointerover', 'pointerdown', 'focusin']) document.addEventListener(type, onLink, { passive: true });
};

/** Sends an old address to its new place, replacing it in the history. */
const Redirect = ({ to }: { to: string }) => {
  useEffect(() => navigate(to, true), [to]);
  return null;
};

export const NotFound = () => {
  const t = useT();
  return (
    <main class="page-small box box-pad page">
      <h1 class="box__top">{t.notFound.title}</h1>
      <p>
        <a href="/">{t.notFound.back}</a>
      </p>
    </main>
  );
};
