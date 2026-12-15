/**
 * Root component: sets up hash-based routing (GitHub Pages has no server
 * rewrites), wraps every page in the app shell and mounts the toast stack.
 */
import { HashRouter, Route, Routes } from 'react-router-dom';
import { HomePage } from './pages/HomePage';
import { KitPage } from './pages/KitPage';
import { AppShell } from './shell/AppShell';
import { Toaster } from './ui/Toaster';

/** The application with all top-level routes. */
export function App() {
  return (
    <HashRouter>
      <AppShell>
        {(location) => (
          <Routes location={location}>
            <Route path="/kit" element={<KitPage />} />
            <Route path="*" element={<HomePage />} />
          </Routes>
        )}
      </AppShell>
      <Toaster />
    </HashRouter>
  );
}
