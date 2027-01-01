import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/instrument-sans';
import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource-variable/jetbrains-mono';
import './styles/tokens.css';
import './styles/base.css';
import App from './App';
import { BROWSER_EDITION } from './lib/edition';
import { initAppearance, initTheme } from './lib/theme';
import './styles/dark.css';

// Apply the saved theme before the first render so there is no light flash on reload.
initTheme();
initAppearance();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// The browser edition runs due schedules locally while this tab is open.
if (BROWSER_EDITION && typeof window !== 'undefined') {
  void import('./lib/browser/scheduler').then(({ startBrowserScheduler }) => {
    const handle = startBrowserScheduler();
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) void handle.tick();
    });
    if (import.meta.hot) import.meta.hot.dispose(() => handle.stop());
  });
}
