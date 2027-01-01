import { LockKeyhole, ShieldCheck } from 'lucide-react';
import { BROWSER_EDITION } from '../lib/edition';

interface PrivacyNoticeProps {
  /** Shorter version for cards and page sections. */
  compact?: boolean;
  className?: string;
}

/**
 * Plain-language privacy statement shown across the studio. Browser edition:
 * everything stays in this browser. Server edition: everything stays on the
 * user's own server. Neither edition sends work data to GitHub.
 */
export function PrivacyNotice({ compact = false, className = '' }: PrivacyNoticeProps) {
  const title = BROWSER_EDITION ? 'Your work stays yours.' : 'Your work stays on your server.';
  const body = BROWSER_EDITION
    ? compact
      ? 'Workflows, runs, folders, saved provider keys, API keys, form replies, and chat messages stay in this browser on this device. They are never sent to GitHub or any Terressamation server. Only workflow steps and connection tests send data to the services you choose. No cookies are used for work data.'
      : 'Workflows, runs, folders, custom nodes, saved provider keys, API keys, form replies, and chat messages stay in this browser on this device. They are never sent to GitHub or any Terressamation server. Only workflow steps and connection tests that call outside APIs send data to those APIs. No cookies are used for your work data: cookies would travel to the web server with every request, while local browser storage stays on the device.'
    : 'Workflows, runs, folders, custom nodes, saved provider keys, API keys, form replies, and chat messages stay in your own server data folder. They are never sent to GitHub or any third-party Terressamation server. Only workflow steps and connection tests that call outside APIs send data to those APIs. No cookies are used for your work data.';

  return (
    <aside
      className={`privacy-notice${compact ? ' is-compact' : ''}${className ? ` ${className}` : ''}`}
      aria-label="Privacy statement"
    >
      <span className="privacy-notice-icon" aria-hidden="true">
        {compact ? <LockKeyhole size={16} strokeWidth={2.2} /> : <ShieldCheck size={20} strokeWidth={2.1} />}
      </span>
      <div className="privacy-notice-copy">
        <strong>{title}</strong>
        <p>{body}</p>
      </div>
    </aside>
  );
}
