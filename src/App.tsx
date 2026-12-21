/**
 * Root component: sets up hash-based routing (GitHub Pages has no server
 * rewrites), wraps every page in the app shell and mounts the toast stack.
 */
import { HashRouter, Route, Routes } from 'react-router-dom';
import { BuildPage } from './pages/BuildPage';
import { HomePage } from './pages/HomePage';
import { PathPage } from './pages/PathPage';
import { KitPage } from './pages/KitPage';
import { LessonsPage } from './pages/LessonsPage';
import { ProgressPage } from './pages/ProgressPage';
import { AchievementNews } from './pages/progress/AchievementNews';
import { ScenarioPage } from './pages/ScenarioPage';
import { LessonPage } from './lessons/page/LessonPage';
import { AppShell } from './shell/AppShell';
import { CommandPalette } from './shell/CommandPalette';
import { useGlobalKeys } from './shell/globalKeys';
import { ShortcutSheet } from './shell/ShortcutSheet';
import { LEARNING_PATH, PROGRESS_PATH } from './shell/routes';
import { Toaster } from './ui/Toaster';

/** The application with all top-level routes. */
export function App() {
  useGlobalKeys();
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
            <Route path="*" element={<HomePage />} />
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
