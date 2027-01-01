import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  AUDIT_EVENT_DEFINITIONS,
  AUDIT_LOG_LIMIT,
  auditActorLabel,
  auditEventLabel,
  type AuditActor,
  type AuditLogEntry,
  type AuditLogFilters,
  type AuditOutcome,
} from '../../shared/audit-log';
import { AppShell } from '../components/AppShell';
import { api, errorMessage } from '../lib/api';
import { BROWSER_EDITION } from '../lib/edition';
import { formatDateTime, formatRelativeTime, truncate } from '../lib/workflow';
import '../styles/audit-log.css';

function OutcomePill({ outcome }: { outcome: AuditOutcome }) {
  const ok = outcome === 'success';
  return (
    <span className={`audit-outcome audit-outcome--${ok ? 'ok' : 'bad'}`}>
      {ok ? <CheckCircle2 size={13} aria-hidden="true" /> : <AlertCircle size={13} aria-hidden="true" />}
      {ok ? 'Success' : 'Failure'}
    </span>
  );
}

function actorLabel(actor: AuditActor): string {
  return auditActorLabel(actor);
}

interface TargetInfo {
  label: string;
  to?: string;
}

function targetInfo(entry: AuditLogEntry): TargetInfo | null {
  const label = entry.targetName || entry.targetId || '';
  if (!label && !entry.targetType) return null;
  if (entry.targetType === 'workflow' && entry.targetId) {
    return { label: label || entry.targetId, to: `/workflows/${encodeURIComponent(entry.targetId)}` };
  }
  if (entry.targetType === 'apikey' || entry.targetType === 'connection') {
    return { label: label || entry.targetType, to: '/connections' };
  }
  if (entry.targetType === 'variable') {
    return { label: label || 'Variable', to: '/variables' };
  }
  return { label: label || entry.targetType || 'Event' };
}

function EntryDetails({ entry }: { entry: AuditLogEntry }) {
  return (
    <dl className="audit-details" id={`audit-entry-${entry.id}`}>
      <div>
        <dt>Event</dt>
        <dd>
          {auditEventLabel(entry.event)} <code>{entry.event}</code>
        </dd>
      </div>
      <div>
        <dt>Outcome</dt>
        <dd>{entry.outcome === 'success' ? 'Success' : 'Failure'}</dd>
      </div>
      <div>
        <dt>Actor</dt>
        <dd>
          {actorLabel(entry.actor)} <code>{entry.actor}</code>
        </dd>
      </div>
      <div>
        <dt>Time</dt>
        <dd>
          <time dateTime={entry.at}>{formatDateTime(entry.at)}</time>
        </dd>
      </div>
      {entry.targetType && (
        <div>
          <dt>Target type</dt>
          <dd>{entry.targetType}</dd>
        </div>
      )}
      {entry.targetId && (
        <div>
          <dt>Target ID</dt>
          <dd>
            <code>{entry.targetId}</code>
          </dd>
        </div>
      )}
      {entry.targetName && (
        <div>
          <dt>Target</dt>
          <dd>{entry.targetName}</dd>
        </div>
      )}
      {entry.requestId && (
        <div>
          <dt>Request ID</dt>
          <dd>
            <code>{entry.requestId}</code>
          </dd>
        </div>
      )}
      <div>
        <dt>Entry ID</dt>
        <dd>
          <code>{entry.id}</code>
        </dd>
      </div>
    </dl>
  );
}

export function AuditLog() {
  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [eventFilter, setEventFilter] = useState<'' | AuditLogFilters['event']>('');
  const [outcomeFilter, setOutcomeFilter] = useState<'' | AuditOutcome>('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const load = useCallback(
    async (showSpinner = false) => {
      if (showSpinner) setLoading(true);
      try {
        const filters: AuditLogFilters = { limit: AUDIT_LOG_LIMIT };
        if (eventFilter) filters.event = eventFilter;
        if (outcomeFilter) filters.outcome = outcomeFilter;
        const next = await api.listAuditLog(filters);
        setEntries(next);
        setError(null);
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [eventFilter, outcomeFilter],
  );

  useEffect(() => {
    void load(true);
  }, [load]);

  const hasFilters = Boolean(eventFilter || outcomeFilter);

  return (
    <AppShell active="audit-log">
      <div className="page audit-page">
        <header className="page-head audit-head">
          <div className="page-head-copy">
            <p className="eyebrow">
              <ShieldCheck size={14} aria-hidden="true" />
              Security
            </p>
            <h1 className="display">
              Audit <em className="hl">log.</em>
            </h1>
            <p className="page-lede">
              Review security-relevant actions on this workspace. Entries show what happened, who did it,
              and when. Secret values, API key strings, connection details, and variable values are never
              recorded.
            </p>
          </div>
          <div className="page-head-actions">
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => void load(true)}
              disabled={loading}
            >
              <RefreshCw size={15} className={loading ? 'spin' : ''} aria-hidden="true" />
              Refresh
            </button>
          </div>
        </header>

        <div className="audit-callout" role="note">
          <ShieldCheck size={17} aria-hidden="true" />
          <p>
            {BROWSER_EDITION ? (
              <>
                <strong>Local to this browser.</strong> Audit entries stay in this browser and are never
                uploaded. The newest {AUDIT_LOG_LIMIT} entries are kept; clearing site data removes them.
              </>
            ) : (
              <>
                <strong>Local to this server.</strong> The newest {AUDIT_LOG_LIMIT} entries are kept in{' '}
                <code>audit-log.json</code> with owner-only permissions. Reading the log needs studio
                access. Entries are append-only in the app and capped at {AUDIT_LOG_LIMIT}; anyone who can
                edit the data directory can change the file.
              </>
            )}
          </p>
        </div>

        <div className="audit-toolbar">
          <div className="audit-filters">
            <div className="audit-filter-field">
              <label htmlFor="audit-event-filter">Event</label>
              <select
                id="audit-event-filter"
                className="select audit-select"
                value={eventFilter}
                onChange={(event) => setEventFilter(event.target.value as '' | AuditLogFilters['event'])}
              >
                <option value="">All events</option>
                {AUDIT_EVENT_DEFINITIONS.map((item) => (
                  <option key={item.event} value={item.event}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="audit-filter-field">
              <label htmlFor="audit-outcome-filter">Outcome</label>
              <select
                id="audit-outcome-filter"
                className="select audit-select"
                value={outcomeFilter}
                onChange={(event) => setOutcomeFilter(event.target.value as '' | AuditOutcome)}
              >
                <option value="">All outcomes</option>
                <option value="success">Success</option>
                <option value="failure">Failure</option>
              </select>
            </div>
          </div>
          <span className="audit-summary" aria-live="polite">
            {loading
              ? 'Loading audit events…'
              : `Showing ${entries.length} event${entries.length === 1 ? '' : 's'}${
                  hasFilters ? ' matching these filters' : ''
                }.`}
          </span>
        </div>

        {error ? (
          <div className="card audit-empty" role="alert">
            <span className="audit-empty-icon" aria-hidden="true">
              <AlertCircle size={22} />
            </span>
            <h2>Could not load the audit log</h2>
            <p>{error}</p>
            <button type="button" className="btn btn-outline" onClick={() => void load(true)}>
              Try again
            </button>
          </div>
        ) : loading ? (
          <div className="audit-list" aria-busy="true" aria-label="Loading audit events">
            {[0, 1, 2].map((index) => (
              <div className="card audit-row-skeleton" key={index} aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
            ))}
          </div>
        ) : entries.length === 0 ? (
          <div className="card audit-empty">
            <span className="audit-empty-icon" aria-hidden="true">
              <ShieldCheck size={22} />
            </span>
            <h2>{hasFilters ? 'No matching audit events' : 'No audit events yet'}</h2>
            <p>
              {hasFilters
                ? 'Try a different event or outcome filter.'
                : 'Actions like creating a workflow, publishing it, adding an API key, or saving a connection show up here.'}
            </p>
            {hasFilters && (
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  setEventFilter('');
                  setOutcomeFilter('');
                }}
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <div className="audit-list" role="list">
            {entries.map((entry) => {
              const expanded = expandedId === entry.id;
              const target = targetInfo(entry);
              return (
                <article
                  className={`card audit-entry ${expanded ? 'is-open' : ''}`.trim()}
                  key={entry.id}
                  role="listitem"
                >
                  <div className="audit-entry-top">
                    <div className="audit-entry-main">
                      <OutcomePill outcome={entry.outcome} />
                      <span className="audit-event-label">{auditEventLabel(entry.event)}</span>
                      {target &&
                        (target.to ? (
                          <Link className="audit-target-link" to={target.to}>
                            {truncate(target.label, 64)}
                          </Link>
                        ) : (
                          <span className="audit-target">{truncate(target.label, 64)}</span>
                        ))}
                    </div>
                    <div className="audit-entry-side">
                      <time className="audit-time" dateTime={entry.at} title={formatDateTime(entry.at)}>
                        {formatRelativeTime(entry.at)}
                      </time>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm audit-details-btn"
                        onClick={() => setExpandedId(expanded ? null : entry.id)}
                        aria-expanded={expanded}
                        aria-controls={`audit-entry-${entry.id}`}
                        aria-label={`${expanded ? 'Hide' : 'Show'} details for ${auditEventLabel(entry.event)}${
                          entry.targetName ? `: ${entry.targetName}` : ''
                        }`}
                      >
                        {expanded ? (
                          <ChevronDown size={15} aria-hidden="true" />
                        ) : (
                          <ChevronRight size={15} aria-hidden="true" />
                        )}
                        Details
                      </button>
                    </div>
                  </div>

                  <div className="audit-entry-meta">
                    <span className="audit-actor">{actorLabel(entry.actor)}</span>
                    {entry.detail && <span className="audit-detail-text">{entry.detail}</span>}
                    <span className="audit-abs-time" title={formatDateTime(entry.at)}>
                      <time dateTime={entry.at}>{formatDateTime(entry.at)}</time>
                    </span>
                    {entry.requestId && (
                      <span className="audit-reqid" title={entry.requestId}>
                        Request {truncate(entry.requestId, 16)}
                      </span>
                    )}
                  </div>

                  {expanded && <EntryDetails entry={entry} />}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
