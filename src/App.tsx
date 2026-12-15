/**
 * Root component: sets up hash-based routing (GitHub Pages has no server
 * rewrites), maps routes to pages and mounts the global toast stack.
 */
import { HashRouter, Route, Routes } from 'react-router-dom';
import { HomePage } from './pages/HomePage';
import { KitPage } from './pages/KitPage';
import { Toaster } from './ui/Toaster';

/** The application shell with all top-level routes. */
export function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/kit" element={<KitPage />} />
        <Route path="*" element={<HomePage />} />
      </Routes>
      <Toaster />
    </HashRouter>
  );
}
