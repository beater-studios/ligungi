// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ComponentType, VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useT } from './i18n/index.ts';
import { AnalysisPage } from './pages/AnalysisPage.tsx';
import { ArenaOverlayPage } from './pages/ArenaOverlayPage.tsx';
import { ArenaPage } from './pages/ArenaPage.tsx';
import { SeasonPage } from './pages/SeasonPage.tsx';
import { SwissPage } from './pages/SwissPage.tsx';
import { AuthPage } from './pages/AuthPage.tsx';
import { ChallengePage } from './pages/ChallengePage.tsx';
import { ScheduledPage } from './pages/ScheduledPage.tsx';
import { ComputerPage } from './pages/ComputerPage.tsx';
import { CoordinatesPage } from './pages/CoordinatesPage.tsx';
import { FriendsPage } from './pages/FriendsPage.tsx';
import { GameSearchPage } from './pages/GameSearchPage.tsx';
import { InsightsPage } from './pages/InsightsPage.tsx';
import { OverlayPage } from './pages/OverlayPage.tsx';
import { INFO_KINDS, InfoPage, isInfoKind } from './pages/InfoPage.tsx';
import { TourPage } from './pages/TourPage.tsx';
import { EventsPage } from './pages/EventsPage.tsx';
import { GamePage } from './pages/GamePage.tsx';
import { HolidayPage } from './pages/HolidayPage.tsx';
import { WrappedPage } from './pages/WrappedPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { ActivityHub } from './discord/Hub.tsx';
import { activityTab, inActivity } from './discord/activity.ts';
import { LearnPage } from './pages/LearnPage.tsx';
import { SheetPage } from './pages/SheetPage.tsx';
import { LessonsPage } from './pages/LessonsPage.tsx';
import { PracticePage } from './pages/PracticePage.tsx';
import { PuzzleDashboardPage } from './pages/PuzzleDashboardPage.tsx';
import { PuzzleRankingPage } from './pages/PuzzleRankingPage.tsx';
import { PuzzleRunPage } from './pages/PuzzleRunPage.tsx';
import { RacePage } from './pages/RacePage.tsx';
import { RacerPage } from './pages/RacerPage.tsx';
import { PuzzlesPage } from './pages/PuzzlesPage.tsx';
import { ProfilePage } from './pages/ProfilePage.tsx';
import { PlayersPage } from './pages/PlayersPage.tsx';
import { RankingPage } from './pages/RankingPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { StudiesPage } from './pages/StudiesPage.tsx';
import { StudyPage } from './pages/StudyPage.tsx';
import { ForgotPage, ResetPage, VerifyPage } from './pages/EmailPages.tsx';
import { AccountPage } from './pages/AccountPage.tsx';
import { AchievementsPage } from './pages/AchievementsPage.tsx';
import { ModPage } from './pages/ModPage.tsx';
import { EditorPage } from './pages/EditorPage.tsx';
import { ExplorerPage } from './pages/ExplorerPage.tsx';
import { TvChannelPage } from './pages/TvChannelPage.tsx';
import { TvPage } from './pages/TvPage.tsx';
import { MODES, type Mode } from '@ligungi/engine';
import { SHORT_LINKS, TV_CHANNELS, type TvChannel } from '@ligungi/protocol';
import { LESSON_STAGE_IDS } from '@ligungi/content';
import { navigate, type Route } from './core/router.ts';
import { useStore } from './core/store.ts';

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
  { pattern: new RegExp(`^/ranking/(${MODES.join('|')})$`), render: ([mode]) => <RankingPage mode={mode as Mode} /> },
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
