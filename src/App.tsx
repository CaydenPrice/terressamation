import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { BROWSER_EDITION } from './lib/edition';
import { Dashboard } from './pages/Dashboard';
import { Templates } from './pages/Templates';
import { Executions } from './pages/Executions';
import { Connections } from './pages/Connections';
import { Variables } from './pages/Variables';
import { Developers } from './pages/Developers';
import { CustomApi } from './pages/CustomApi';
import { Guide } from './pages/Guide';
import { Documentation } from './pages/Documentation';
import { WebhookTester } from './pages/WebhookTester';
import { PublicForm } from './pages/PublicForm';
import { PublicChat } from './pages/PublicChat';
import { Builder } from './builder/Builder';
import { AccessGate } from './components/AccessGate';
import { Toaster } from './components/Toaster';
import './styles/pages.css';
import './styles/workspace.css';
import './styles/custom-api.css';
import './styles/local-demo.css';
import './styles/docs.css';

// The browser edition is a static site (GitHub Pages), so it uses hash routes
// that work under any sub-path without server rewrites.
const Router = BROWSER_EDITION ? HashRouter : BrowserRouter;

export default function App() {
  return (
    <Router>
      <AccessGate>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/templates" element={<Templates />} />
          <Route path="/executions" element={<Executions />} />
          <Route path="/connections" element={<Connections />} />
          <Route path="/variables" element={<Variables />} />
          <Route path="/developers" element={<Developers />} />
          <Route path="/custom-api" element={<CustomApi />} />
          <Route path="/guide" element={<Guide />} />
          <Route path="/documentation" element={<Documentation />} />
          <Route path="/webhooks/:path" element={<WebhookTester />} />
          <Route path="/forms/:path" element={<PublicForm />} />
          <Route path="/chat/:path" element={<PublicChat />} />
          <Route path="/workflows/:id" element={<Builder />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AccessGate>
      <Toaster />
    </Router>
  );
}
