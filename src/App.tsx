import { useEffect, useRef, useState } from 'react';
import { BrowserRouter, HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { pageTitleForPath } from './components/AppShell';
import { BROWSER_EDITION } from './lib/edition';
import { Dashboard } from './pages/Dashboard';
import { Templates } from './pages/Templates';
import { Executions } from './pages/Executions';
import { WebhookLog } from './pages/WebhookLog';
import { AuditLog } from './pages/AuditLog';
import { Connections } from './pages/Connections';
import { Variables } from './pages/Variables';
import { Developers } from './pages/Developers';
import { CustomApi } from './pages/CustomApi';
import { Guide } from './pages/Guide';
import { Documentation } from './pages/Documentation';
import { Sponsors } from './pages/Sponsors';
import { Legal } from './pages/Legal';
import { WebhookTester } from './pages/WebhookTester';
import { PublicForm } from './pages/PublicForm';
import { PublicChat } from './pages/PublicChat';
import { Builder } from './builder/Builder';
import { AccessGate } from './components/AccessGate';
import { AccessibilityMenu } from './components/AccessibilityMenu';
import { Toaster } from './components/Toaster';
import './styles/accessibility-menu.css';
import './styles/pages.css';
import './styles/workspace.css';
import './styles/custom-api.css';
import './styles/local-demo.css';
import './styles/docs.css';
import './styles/sponsors.css';
import './styles/legal.css';

// The browser edition is a static site (GitHub Pages), so it uses hash routes
// that work under any sub-path without server rewrites.
const Router = BROWSER_EDITION ? HashRouter : BrowserRouter;

/** Sets the page title, moves focus to main content, and announces route changes. */
function RouteEffects() {
  const location = useLocation();
  const firstRoute = useRef(true);
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    const title = pageTitleForPath(location.pathname);
    document.title = title;
    if (firstRoute.current) {
      firstRoute.current = false;
      return;
    }
    setAnnouncement(title);
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    const focusTimer = window.setTimeout(() => {
      document.getElementById('main-content')?.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(focusTimer);
  }, [location.pathname]);

  return (
    <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {announcement}
    </div>
  );
}

export default function App() {
  return (
    <Router>
      <RouteEffects />
      <AccessGate>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/templates" element={<Templates />} />
          <Route path="/executions" element={<Executions />} />
          <Route path="/executions/:runId" element={<Executions />} />
          <Route path="/webhook-log" element={<WebhookLog />} />
          <Route path="/audit-log" element={<AuditLog />} />
          <Route path="/connections" element={<Connections />} />
          <Route path="/variables" element={<Variables />} />
          <Route path="/developers" element={<Developers />} />
          <Route path="/api-keys" element={<Navigate to="/developers" replace />} />
          <Route path="/keys" element={<Navigate to="/developers" replace />} />
          <Route path="/custom-api" element={<CustomApi />} />
          <Route path="/guide" element={<Guide />} />
          <Route path="/documentation" element={<Documentation />} />
          <Route path="/sponsors" element={<Sponsors />} />
          <Route path="/privacy" element={<Legal kind="privacy" />} />
          <Route path="/terms" element={<Legal kind="terms" />} />
          <Route path="/cookies" element={<Legal kind="cookies" />} />
          <Route path="/accessibility" element={<Legal kind="accessibility" />} />
          <Route path="/licenses" element={<Legal kind="licenses" />} />
          <Route path="/webhooks/:path" element={<WebhookTester />} />
          <Route path="/forms/:path" element={<PublicForm />} />
          <Route path="/chat/:path" element={<PublicChat />} />
          <Route path="/workflows/:id" element={<Builder />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AccessGate>
      <AccessibilityMenu />
      <Toaster />
    </Router>
  );
}
