import { useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Menu } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { Logo } from './Logo';
import { IosInstallHint } from './IosInstallHint';
import { BROWSER_EDITION } from '../lib/edition';

export type ShellSection =
  | 'studio'
  | 'templates'
  | 'executions'
  | 'connections'
  | 'variables'
  | 'developers'
  | 'custom'
  | 'guide'
  | 'docs';

interface AppShellProps {
  children: ReactNode;
  active: ShellSection;
}

export function AppShell({ children, active }: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileOpen]);

  return (
    <div className="app-shell">
      <Sidebar active={active} mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
      {mobileOpen && (
        <button
          type="button"
          className="sidebar-scrim"
          aria-label="Close menu"
          tabIndex={-1}
          onClick={() => setMobileOpen(false)}
        />
      )}

      <div className="app-main">
        <header className="mobile-topbar">
          <button
            type="button"
            className="icon-btn mobile-menu-btn"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
            aria-controls="app-sidebar"
            aria-expanded={mobileOpen}
          >
            <Menu size={21} aria-hidden="true" />
          </button>
          <Logo size={27} />
        </header>
        <IosInstallHint />
        {BROWSER_EDITION && (
          <div className="browser-edition-bar" role="note">
            <strong>Browser edition.</strong> Runs in this browser with Demo AI. Workflows, runs, saved
            provider keys, API keys, and form or chat replies stay in this browser and are never sent to
            GitHub or any server. Local webhooks, forms, chat, and schedules work on this device; public
            links for other people and always-on schedules need the server edition.
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
