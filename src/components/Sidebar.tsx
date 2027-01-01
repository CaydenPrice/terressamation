import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  BookOpen,
  Braces,
  Code2,
  FileText,
  Globe,
  Heart,
  History,
  Inbox,
  LayoutGrid,
  Library,
  Moon,
  Plus,
  Plug,
  Server,
  ShieldCheck,
  Sun,
  Variable,
  X,
} from 'lucide-react';
import { Logo } from './Logo';
import { useAppStore } from '../store/appStore';
import { workflowTriggerLabel } from '../lib/workflow';
import { BROWSER_EDITION } from '../lib/edition';
import {
  THEME_STORAGE_KEY,
  applyTheme,
  loadTheme,
  parseTheme,
  saveTheme,
  toggleTheme,
  type Theme,
} from '../lib/theme';

type ShellSection =
  | 'studio'
  | 'templates'
  | 'executions'
  | 'webhook-log'
  | 'audit-log'
  | 'connections'
  | 'variables'
  | 'developers'
  | 'custom'
  | 'guide'
  | 'docs'
  | 'sponsors'
  | 'legal';

interface SidebarProps {
  active: ShellSection;
  mobileOpen: boolean;
  onClose: () => void;
}

const NAV_ITEMS: { id: ShellSection; label: string; to: string; icon: typeof LayoutGrid }[] = [
  { id: 'studio', label: 'Studio', to: '/', icon: LayoutGrid },
  { id: 'templates', label: 'Templates', to: '/templates', icon: Library },
  { id: 'executions', label: 'Runs', to: '/executions', icon: History },
  { id: 'webhook-log', label: 'Webhook log', to: '/webhook-log', icon: Inbox },
  { id: 'audit-log', label: 'Audit log', to: '/audit-log', icon: ShieldCheck },
  { id: 'connections', label: 'Connections', to: '/connections', icon: Plug },
  { id: 'variables', label: 'Variables', to: '/variables', icon: Variable },
  { id: 'developers', label: 'Developers', to: '/developers', icon: Braces },
  { id: 'custom', label: 'Custom API', to: '/custom-api', icon: Code2 },
  { id: 'sponsors', label: 'Sponsors', to: '/sponsors', icon: Heart },
  { id: 'guide', label: 'Guide', to: '/guide', icon: BookOpen },
  { id: 'docs', label: 'Documentation', to: '/documentation', icon: FileText },
];

export function Sidebar({ active, mobileOpen, onClose }: SidebarProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const workflows = useAppStore((state) => state.workflows);
  const workflowsLoaded = useAppStore((state) => state.workflowsLoaded);
  const workflowsLoading = useAppStore((state) => state.workflowsLoading);
  const loadWorkflows = useAppStore((state) => state.loadWorkflows);
  const createWorkflow = useAppStore((state) => state.createWorkflow);
  const toast = useAppStore((state) => state.toast);
  const [creating, setCreating] = useState(false);
  const [theme, setThemeState] = useState<Theme>(() => loadTheme());

  useEffect(() => {
    void loadWorkflows();
  }, [loadWorkflows]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY) return;
      setThemeState(applyTheme(parseTheme(event.newValue)));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const handleThemeToggle = () => {
    const next = toggleTheme(theme);
    setThemeState(applyTheme(next));
    saveTheme(next);
  };

  const handleNewWorkflow = async () => {
    if (creating) return;
    setCreating(true);
    const workflow = await createWorkflow();
    setCreating(false);
    if (workflow) {
      toast('New workflow ready', 'success');
      onClose();
      navigate(`/workflows/${workflow.id}`);
    }
  };

  const recent = workflows.slice(0, 5);
  const showSkeletons = (workflowsLoading || !workflowsLoaded) && recent.length === 0;

  return (
    <aside id="app-sidebar" className={`sidebar ${mobileOpen ? 'is-open' : ''}`.trim()} aria-label="Primary navigation">
      <div className="sidebar-inner">
        <div className="sidebar-head">
          <Link to="/" className="sidebar-brand" onClick={onClose} aria-label="Terressamation home">
            <Logo size={32} />
          </Link>
          <button type="button" className="icon-btn sidebar-close" onClick={onClose} aria-label="Close menu">
            <X size={19} aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          className="btn btn-primary sidebar-new"
          onClick={() => void handleNewWorkflow()}
          disabled={creating}
        >
          {creating ? (
            <>
              <span className="spinner spinner-sm" aria-hidden="true" />
              Creating…
            </>
          ) : (
            <>
              <Plus size={17} aria-hidden="true" />
              New workflow
            </>
          )}
        </button>

        <nav className="sidebar-nav" aria-label="Workspace">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.id;
            return (
              <Link
                key={item.id}
                to={item.to}
                className={`sidebar-link ${isActive ? 'is-active' : ''}`.trim()}
                aria-current={isActive ? 'page' : undefined}
                onClick={onClose}
              >
                <Icon size={17} strokeWidth={2} aria-hidden="true" />
                <span>{item.label}</span>
                {isActive && <span className="sidebar-link-dot" aria-hidden="true" />}
              </Link>
            );
          })}
        </nav>

        <div className="sidebar-recent">
          <div className="sidebar-section-head">
            <span className="sidebar-section-label">Recent workflows</span>
            {workflows.length > 0 && <span className="sidebar-count">{workflows.length}</span>}
          </div>

          <div className="sidebar-recent-list">
            {showSkeletons &&
              [0, 1, 2].map((i) => (
                <div className="recent-skeleton" key={i} aria-hidden="true">
                  <span className="skeleton" style={{ width: 7, height: 7, borderRadius: 99 }} />
                  <span style={{ flex: 1 }}>
                    <span className="skeleton" style={{ width: `${68 - i * 9}%`, height: 10, marginBottom: 6 }} />
                    <span className="skeleton" style={{ width: '44%', height: 8 }} />
                  </span>
                </div>
              ))}

            {!showSkeletons && recent.length === 0 && (
              <div className="recent-empty">
                <p>Nothing here yet.</p>
                <span>Your workflows will show up here.</span>
              </div>
            )}

            {recent.map((workflow) => (
              <button
                key={workflow.id}
                type="button"
                className="recent-item"
                onClick={() => {
                  onClose();
                  navigate(`/workflows/${workflow.id}`);
                }}
                title={workflow.name}
                aria-current={location.pathname === `/workflows/${workflow.id}` ? 'page' : undefined}
              >
                <span
                  className={`recent-dot ${workflow.active ? 'is-live' : ''}`.trim()}
                  title={workflow.active ? 'Live' : 'Draft'}
                  aria-hidden="true"
                />
                <span className="recent-text">
                  <span className="recent-name">{workflow.name}</span>
                  <span className="recent-sub">
                    {workflowTriggerLabel(workflow)} · {workflow.nodes.length} node
                    {workflow.nodes.length === 1 ? '' : 's'}
                  </span>
                </span>
                <ArrowUpRight size={14} className="recent-arrow" aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>

        <nav className="sidebar-legal" aria-label="Legal and accessibility">
          <Link to="/privacy" onClick={onClose} aria-current={location.pathname === '/privacy' ? 'page' : undefined}>
            Privacy
          </Link>
          <Link to="/terms" onClick={onClose} aria-current={location.pathname === '/terms' ? 'page' : undefined}>
            Terms
          </Link>
          <Link
            to="/accessibility"
            onClick={onClose}
            aria-current={location.pathname === '/accessibility' ? 'page' : undefined}
          >
            Accessibility
          </Link>
          <Link to="/cookies" onClick={onClose} aria-current={location.pathname === '/cookies' ? 'page' : undefined}>
            Cookies
          </Link>
          <Link to="/licenses" onClick={onClose} aria-current={location.pathname === '/licenses' ? 'page' : undefined}>
            Licenses
          </Link>
        </nav>

        <button
          type="button"
          className="sidebar-theme"
          onClick={handleThemeToggle}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          aria-pressed={theme === 'dark'}
          title={theme === 'dark' ? 'Switch to the warm paper light theme' : 'Switch to the dark theme'}
        >
          {theme === 'dark' ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
          <span>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</span>
        </button>

        <div className="sidebar-promo">
          <div className="promo-top">
            <Logo size={26} markOnly />
            <span className="promo-title">Always free</span>
            <span className="promo-badge">v1.10</span>
          </div>
          <p className="promo-copy">No account. No seat limits. No paywall. Every run is yours.</p>
          <div className="promo-foot">
            {BROWSER_EDITION ? (
              <Globe size={13} aria-hidden="true" />
            ) : (
              <Server size={13} aria-hidden="true" />
            )}
            <span>{BROWSER_EDITION ? 'Runs in your browser' : 'Self-hosted on your machine'}</span>
          </div>
        </div>
      </div>
    </aside>
  );
}
