import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Menu } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { SkipLink } from './SkipLink';
import { Logo } from './Logo';
import { IosInstallHint } from './IosInstallHint';
import { BROWSER_EDITION } from '../lib/edition';
import '../styles/a11y.css';

export type ShellSection =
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

interface AppShellProps {
  children: ReactNode;
  active: ShellSection;
}

const PAGE_TITLES: Record<string, string> = {
  '/': 'Studio',
  '/templates': 'Templates',
  '/executions': 'Runs',
  '/webhook-log': 'Webhook log',
  '/audit-log': 'Audit log',
  '/connections': 'Connections',
  '/variables': 'Variables',
  '/developers': 'Developers',
  '/custom-api': 'Custom API',
  '/sponsors': 'Sponsors',
  '/guide': 'Guide',
  '/documentation': 'Documentation',
  '/privacy': 'Privacy Policy',
  '/terms': 'Terms of Use',
  '/cookies': 'Cookie Policy',
  '/accessibility': 'Accessibility Statement',
  '/licenses': 'Licenses',
};

/** Page title for a route. Only static labels are used, never user text. */
export function pageTitleForPath(pathname: string): string {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const known = PAGE_TITLES[clean];
  if (known) return `${known} · Terressamation`;
  if (clean.startsWith('/executions/')) return 'Run details · Terressamation';
  if (clean.startsWith('/workflows/')) return 'Workflow builder · Terressamation';
  if (clean.startsWith('/webhooks/')) return 'Local webhook tester · Terressamation';
  if (clean.startsWith('/forms/')) return 'Form · Terressamation';
  if (clean.startsWith('/chat/')) return 'Chat · Terressamation';
  return 'Terressamation — free AI automation studio';
}

export function AppShell({ children, active }: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileOpen(false);
        menuBtnRef.current?.focus({ preventScroll: true });
        return;
      }
      if (event.key !== 'Tab') return;
      const sidebar = document.getElementById('app-sidebar');
      if (!sidebar) return;
      const focusables = Array.from(
        sidebar.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !sidebar.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !sidebar.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };
    const focusTimer = window.setTimeout(() => {
      const first = document.querySelector<HTMLElement>(
        '#app-sidebar .sidebar-close, #app-sidebar a[href], #app-sidebar button:not([disabled])',
      );
      first?.focus({ preventScroll: true });
    }, 60);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileOpen]);

  const closeMenuAndFocus = () => {
    setMobileOpen(false);
    menuBtnRef.current?.focus({ preventScroll: true });
  };

  return (
    <div className="app-shell">
      <SkipLink />
      <Sidebar active={active} mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
      {mobileOpen && (
        <button
          type="button"
          className="sidebar-scrim"
          aria-label="Close menu"
          tabIndex={-1}
          onClick={closeMenuAndFocus}
        />
      )}

      <div className="app-main">
        <header className="mobile-topbar">
          <button
            ref={menuBtnRef}
            type="button"
            className="icon-btn mobile-menu-btn"
            onClick={() => setMobileOpen((open) => !open)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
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
        <main
          id="main-content"
          ref={mainRef}
          tabIndex={-1}
          className="app-content"
          aria-hidden={mobileOpen || undefined}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
