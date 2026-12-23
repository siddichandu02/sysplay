/**
 * App entry point: mounts the React tree into #root and starts the
 * background helpers (new-version notice, offline support).
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { registerOffline } from './shell/offline';
import { listenForNewVersion } from './ui/newVersion';
import './styles/index.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Missing #root element in index.html');
}

listenForNewVersion();
registerOffline();

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
