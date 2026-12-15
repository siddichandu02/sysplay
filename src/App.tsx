/**
 * Root component: sets up hash-based routing (GitHub Pages has no server
 * rewrites) and maps routes to pages.
 */
import { HashRouter, Route, Routes } from 'react-router-dom';
import { HomePage } from './pages/HomePage';

/** The application shell with all top-level routes. */
export function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="*" element={<HomePage />} />
      </Routes>
    </HashRouter>
  );
}
