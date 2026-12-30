/**
 * Root component: sets up hash-based routing (GitHub Pages has no server
 * rewrites), wraps every page in the app shell and mounts the toast stack.
 *
 * Home and the lesson list come with the first download; the other pages
 * load in their own chunks (see shell/lazyPage.tsx).
 */
import { useEffect } from 'react';
import { HashRouter, Route, Routes } from 'react-router-dom';
import { HomePage } from './pages/HomePage';
import { LessonsPage } from './pages/LessonsPage';
import { AchievementNews } from './pages/progress/AchievementNews';
import { AppShell } from './shell/AppShell';
import { CommandPalette } from './shell/CommandPalette';
import { useGlobalKeys } from './shell/globalKeys';
import { lazyPage, preloadWhenIdle } from './shell/lazyPage';
import { NotFoundPage } from './shell/NotFound';
import { ShortcutSheet } from './shell/ShortcutSheet';
import { LEARNING_PATH, PROGRESS_PATH } from './shell/routes';
import { Toaster } from './ui/Toaster';

const lessonPage = lazyPage(
  () => import('./lessons/page/LessonPage'),
  (module) => module.LessonPage,
);
const buildPage = lazyPage(
  () => import('./pages/BuildPage'),
  (module) => module.BuildPage,
);
const scenarioPage = lazyPage(
  () => import('./pages/ScenarioPage'),
  (module) => module.ScenarioPage,
);
const pathPage = lazyPage(
  () => import('./pages/PathPage'),
  (module) => module.PathPage,
);
const progressPage = lazyPage(
  () => import('./pages/ProgressPage'),
  (module) => module.ProgressPage,
);
const kitPage = lazyPage(
  () => import('./pages/KitPage'),
  (module) => module.KitPage,
);

/** Fetched in the background in this order: the pages people open most come first. */
const PRELOAD_ORDER = [lessonPage, buildPage, pathPage, progressPage, scenarioPage, kitPage];

const LessonPage = lessonPage.Page;
const BuildPage = buildPage.Page;
const ScenarioPage = scenarioPage.Page;
const PathPage = pathPage.Page;
const ProgressPage = progressPage.Page;
const KitPage = kitPage.Page;

/** The application with all top-level routes. */
export function App() {
  useGlobalKeys();
  useEffect(() => preloadWhenIdle(PRELOAD_ORDER), []);
  return (
    <HashRouter>
      <AppShell>
        {(location) => (
          <Routes location={location}>
            <Route path="/learn" element={<LessonsPage />} />
            <Route path={PROGRESS_PATH} element={<ProgressPage />} />
            <Route path={LEARNING_PATH} element={<PathPage />} />
            <Route path="/learn/:lessonId" element={<LessonPage />} />
            <Route path="/build" element={<BuildPage />} />
            <Route path="/build/:scenarioId" element={<ScenarioPage />} />
            <Route path="/kit" element={<KitPage />} />
            <Route path="/" element={<HomePage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        )}
      </AppShell>
      <CommandPalette />
      <ShortcutSheet />
      <AchievementNews />
      <Toaster />
    </HashRouter>
  );
}
