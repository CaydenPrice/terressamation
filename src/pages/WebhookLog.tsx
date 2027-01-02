import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Inbox,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Webhook,
} from 'lucide-react';
import type { WebhookLogEntry, WebhookOutcome } from '../../shared/webhook-log';
import { WEBHOOK_LOG_LIMIT } from '../../shared/webhook-log';
import { AppShell } from '../components/AppShell';
import { CopyButton } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { BROWSER_EDITION } from '../lib/edition';
import { formatDateTime, formatRelativeTime, prettyJson, truncate } from '../lib/workflow';
import { useAppStore } from '../store/appStore';
import '../styles/webhook-log.css';

interface OutcomeMeta {
  label: string;
  tone: 'ok' | 'warn' | 'bad' | 'muted';
}

const OUTCOME_META: Record<WebhookOutcome, OutcomeMeta> = {
  accepted: { label: 'Accepted', tone: 'ok' },
  not_found: { label: 'Not found', tone: 'warn' },
  method_not_allowed: { label: 'Wrong method', tone: 'warn' },
  auth_failed: { label: 'Auth failed', tone: 'bad' },
  expired: { label: 'Expired', tone: 'warn' },
  revoked: { label: 'Revoked', tone: 'warn' },
  limit_reached: { label: 'Limit reached', tone: 'warn' },
  invalid: { label: 'Invalid request', tone: 'bad' },
  failed: { label: 'Failed', tone: 'bad' },
};

const OUTCOME_OPTIONS: { value: '' | WebhookOutcome; label: string }[] = [
  { value: '', label: 'All outcomes' },
  { value: 'accepted', label: 'Accepted' },
  { value: 'auth_failed', label: 'Auth failed' },
  { value: 'method_not_allowed', label: 'Wrong method' },
  { value: 'not_found', label: 'Not found' },
  { value: 'expired', label: 'Expired' },
  { value: 'revoked', label: 'Revoked' },
  { value: 'limit_reached', label: 'Limit reached' },
  { value: 'invalid', label: 'Invalid request' },
  { value: 'failed', label: 'Failed' },
];

function OutcomePill({ outcome }: { outcome: WebhookOutcome }) {
  const meta = OUTCOME_META[outcome] ?? { label: outcome, tone: 'muted' as const };
  return (
    <span className={`wh-outcome wh-outcome--${meta.tone}`}>
      {meta.tone === 'ok' ? (
        <CheckCircle2 size={13} aria-hidden="true" />
      ) : (
        <AlertCircle size={13} aria-hidden="true" />
      )}
      {meta.label}
    </span>
  );
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="wh-detail-row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function EntryDetails({ entry }: { entry: WebhookLogEntry }) {
  const headerRows = Object.entries(entry.headers ?? {});
  const queryRows = Object.entries(entry.query ?? {});
  const bodyText = entry.body === undefined ? null : prettyJson(entry.body);
  return (
    <div className="wh-details" id={`webhook-entry-${entry.id}`}>
      <dl className="wh-detail-grid">
        <DetailRow label="Time">{formatDateTime(entry.at)}</DetailRow>
        <DetailRow label="Status code">{entry.status}</DetailRow>
        <DetailRow label="Method">{entry.method}</DetailRow>
        <DetailRow label="Path">
          <code>/api/webhooks/{entry.path || '(missing path)'}</code>
        </DetailRow>
        {entry.workflowName && (
          <DetailRow label="Workflow">
            {entry.workflowId ? (
              <Link to={`/workflows/${encodeURIComponent(entry.workflowId)}`}>{entry.workflowName}</Link>
            ) : (
              entry.workflowName
            )}
          </DetailRow>
        )}
        {entry.nodeName && <DetailRow label="Trigger">{entry.nodeName}</DetailRow>}
        {entry.executionId && (
          <DetailRow label="Run">
            <Link to={`/executions/${encodeURIComponent(entry.executionId)}`}>
              Open run {truncate(entry.executionId, 18)}
            </Link>
          </DetailRow>
        )}
        {entry.replayedFrom && (
          <DetailRow label="Replay of">
            <code>{entry.replayedFrom}</code>
          </DetailRow>
        )}
      </dl>

      <div className="wh-detail-section">
        <h3>Headers</h3>
        {headerRows.length > 0 ? (
          <dl className="wh-pairs">
            {headerRows.map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd className={value === '[redacted]' ? 'is-redacted' : undefined}>{value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="wh-muted">No headers were kept for this request.</p>
        )}
      </div>

      {queryRows.length > 0 && (
        <div className="wh-detail-section">
          <h3>Query</h3>
          <dl className="wh-pairs">
            {queryRows.map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd className={value === '[redacted]' ? 'is-redacted' : undefined}>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      <div className="wh-detail-section">
        <div className="wh-detail-head">
          <h3>Body</h3>
          {bodyText && <CopyButton text={bodyText} label="Copy body" copiedLabel="Copied" compact />}
        </div>
        {bodyText ? (
          <pre className="wh-body">{bodyText}</pre>
        ) : (
          <p className="wh-muted">No body was kept for this request.</p>
        )}
      </div>
    </div>
  );
}

export function WebhookLog() {
  const toast = useAppStore((state) => state.toast);
  const [entries, setEntries] = useState<WebhookLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pathInput, setPathInput] = useState('');
  const [appliedPath, setAppliedPath] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState<'' | WebhookOutcome>('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [replayingId, setReplayingId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const clearButtonRef = useRef<HTMLButtonElement>(null);
  const cancelClearRef = useRef<HTMLButtonElement>(null);
  const refocusClear = useRef(false);

  useEffect(() => {
    if (confirmClear) {
      cancelClearRef.current?.focus();
    } else if (refocusClear.current) {
      refocusClear.current = false;
      clearButtonRef.current?.focus();
    }
  }, [confirmClear]);

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true);
      setLoadError(null);
      try {
        const list = await api.listWebhookLog({
          ...(appliedPath.trim() ? { path: appliedPath.trim() } : {}),
          ...(outcomeFilter ? { outcome: outcomeFilter } : {}),
          limit: WEBHOOK_LOG_LIMIT,
        });
        setEntries(list);
        setLoaded(true);
      } catch (err) {
        setLoadError(errorMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [appliedPath, outcomeFilter],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const filtersActive = appliedPath.trim().length > 0 || outcomeFilter !== '';
  const summary = useMemo(() => {
    const accepted = entries.filter((entry) => entry.outcome === 'accepted').length;
    return `${entries.length} request${entries.length === 1 ? '' : 's'} · ${accepted} accepted`;
  }, [entries]);

  function applyPathFilter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAppliedPath(pathInput.trim());
  }

  function resetFilters() {
    setPathInput('');
    setAppliedPath('');
    setOutcomeFilter('');
  }

  function cancelClearConfirm() {
    refocusClear.current = true;
    setConfirmClear(false);
  }

  async function handleClear() {
    if (clearing) return;
    setClearing(true);
    try {
      await api.clearWebhookLog();
      setEntries([]);
      setConfirmClear(false);
      setExpandedId(null);
      toast('Webhook log cleared', 'success');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setClearing(false);
    }
  }

  async function handleReplay(entry: WebhookLogEntry) {
    if (replayingId) return;
    setReplayingId(entry.id);
    try {
      const result = await api.replayWebhookLog(entry.id);
      toast(
        result.execution.status === 'success' ? 'Webhook request replayed' : 'Replay ran, but the workflow failed',
        result.execution.status === 'success' ? 'success' : 'error',
      );
      await load(true);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setReplayingId(null);
    }
  }

  return (
    <AppShell active="webhook-log">
      <div className="page wh-page">
        <header className="page-head wh-head">
          <div className="page-head-copy">
            <p className="eyebrow">
              <Webhook size={14} aria-hidden="true" />
              Inbound requests
            </p>
            <h1 className="display">
              Webhook <em className="hl">requests.</em>
            </h1>
            <p className="page-lede">
              Review recent attempts against Live webhook triggers. Sensitive headers, query values, and body
              fields are redacted before they are saved. Replay any request to run the workflow again with the
              saved redacted data.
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
            <button
              ref={clearButtonRef}
              type="button"
              className="btn btn-outline wh-clear-btn"
              onClick={() => setConfirmClear(true)}
              disabled={entries.length === 0 || clearing}
            >
              <Trash2 size={15} aria-hidden="true" />
              Clear log
            </button>
          </div>
        </header>

        <div className="wh-callout" role="note">
          <ShieldCheck size={17} aria-hidden="true" />
          <p>
            {BROWSER_EDITION ? (
              <>
                <strong>Local to this browser.</strong> Requests from the local webhook tester stay in this
                browser and are never uploaded. Up to {WEBHOOK_LOG_LIMIT} recent attempts are kept; clear site
                data to remove them.
              </>
            ) : (
              <>
                <strong>Redacted before saving.</strong> The last {WEBHOOK_LOG_LIMIT} attempts are kept in{' '}
                <code>webhook-log.json</code> on this server with owner-only permissions. Replay needs studio
                access and skips public auth, revocation, expiry, and submission caps.
              </>
            )}
          </p>
        </div>

        {confirmClear && (
          <div
            className="wh-confirm"
            role="alert"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation();
                cancelClearConfirm();
              }
            }}
          >
            <span>
              Clear all {entries.length} logged webhook request{entries.length === 1 ? '' : 's'}? This cannot
              be undone.
            </span>
            <div className="wh-confirm-actions">
              <button type="button" className="btn btn-danger btn-sm" onClick={() => void handleClear()} disabled={clearing}>
                {clearing ? 'Clearing…' : 'Clear log'}
              </button>
              <button ref={cancelClearRef} type="button" className="btn btn-ghost btn-sm" onClick={cancelClearConfirm}>
                Cancel
              </button>
            </div>
          </div>
        )}

        <div className="wh-toolbar">
          <form className="wh-filters" onSubmit={applyPathFilter}>
            <div className="wh-filter-field">
              <label htmlFor="wh-path-filter">Webhook path</label>
              <div className="wh-search-wrap">
                <Search size={14} aria-hidden="true" />
                <input
                  id="wh-path-filter"
                  className="input wh-path-input"
                  value={pathInput}
                  onChange={(event) => setPathInput(event.target.value)}
                  placeholder="e.g. incoming-lead"
                  maxLength={200}
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
            </div>
            <div className="wh-filter-field">
              <label htmlFor="wh-outcome-filter">Outcome</label>
              <select
                id="wh-outcome-filter"
                className="select wh-outcome-select"
                value={outcomeFilter}
                onChange={(event) => setOutcomeFilter(event.target.value as '' | WebhookOutcome)}
              >
                {OUTCOME_OPTIONS.map((option) => (
                  <option key={option.value || 'all'} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="wh-filter-actions">
              <button type="submit" className="btn btn-outline btn-sm">
                Filter by path
              </button>
              {filtersActive && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={resetFilters}>
                  Reset filters
                </button>
              )}
            </div>
          </form>
          <span className="wh-summary" aria-live="polite">
            {loaded ? summary : 'Loading…'}
          </span>
        </div>

        {loadError ? (
          <div className="card wh-empty" role="alert">
            <AlertCircle size={22} aria-hidden="true" />
            <h2>Could not load webhook requests</h2>
            <p>{loadError}</p>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => void load()}>
              Try again
            </button>
          </div>
        ) : loading && entries.length === 0 ? (
          <div className="wh-list" role="status" aria-busy="true" aria-label="Loading webhook requests">
            {[0, 1, 2].map((index) => (
              <div className="card wh-row-skeleton" key={index} aria-hidden="true">
                <span className="skeleton" style={{ width: 86, height: 24, borderRadius: 99 }} />
                <span className="skeleton" style={{ width: '44%', height: 14 }} />
                <span className="skeleton" style={{ width: 90, height: 14 }} />
              </div>
            ))}
          </div>
        ) : entries.length === 0 ? (
          <div className="card wh-empty">
            <span className="wh-empty-icon" aria-hidden="true">
              <Inbox size={24} />
            </span>
            <h2>{filtersActive ? 'No requests match these filters' : 'No webhook requests yet'}</h2>
            <p>
              {filtersActive
                ? 'Try another path or outcome, or reset the filters to see every request.'
                : 'Send a request to a Live webhook, or use the local webhook tester, to see it here with its status and redacted details.'}
            </p>
            {filtersActive ? (
              <button type="button" className="btn btn-outline btn-sm" onClick={resetFilters}>
                Reset filters
              </button>
            ) : (
              <Link to="/" className="btn btn-outline btn-sm">
                Go to Studio
              </Link>
            )}
          </div>
        ) : (
          <div className="wh-list" role="list">
            {entries.map((entry) => {
              const expanded = expandedId === entry.id;
              const replaying = replayingId === entry.id;
              return (
                <article className={`card wh-entry ${expanded ? 'is-open' : ''}`.trim()} key={entry.id} role="listitem">
                  <div className="wh-entry-top">
                    <div className="wh-entry-main">
                      <OutcomePill outcome={entry.outcome} />
                      <span className="wh-method">{entry.method}</span>
                      <code className="wh-path">/api/webhooks/{entry.path || '(missing path)'}</code>
                      <span className="wh-status">HTTP {entry.status}</span>
                    </div>
                    <div className="wh-entry-side">
                      <span className="wh-time" title={formatDateTime(entry.at)}>
                        {formatRelativeTime(entry.at)}
                      </span>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm wh-replay-btn"
                        onClick={() => void handleReplay(entry)}
                        disabled={replayingId !== null && !replaying}
                        aria-busy={replaying || undefined}
                        aria-label={`Replay ${entry.method} ${entry.path} from ${formatDateTime(entry.at)}`}
                      >
                        <RotateCcw size={14} className={replaying ? 'spin' : ''} aria-hidden="true" />
                        {replaying ? 'Replaying…' : 'Replay'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm wh-details-btn"
                        onClick={() => setExpandedId(expanded ? null : entry.id)}
                        aria-expanded={expanded}
                        aria-controls={`webhook-entry-${entry.id}`}
                        aria-label={`${expanded ? 'Hide' : 'Show'} details for ${entry.method} ${entry.path}`}
                      >
                        {expanded ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
                        Details
                      </button>
                    </div>
                  </div>
                  {(entry.workflowName || entry.executionId || entry.replayedFrom) && (
                    <div className="wh-entry-meta">
                      {entry.workflowName && (
                        <span>
                          Workflow:{' '}
                          {entry.workflowId ? (
                            <Link to={`/workflows/${encodeURIComponent(entry.workflowId)}`}>{entry.workflowName}</Link>
                          ) : (
                            entry.workflowName
                          )}
                        </span>
                      )}
                      {entry.nodeName && <span>Trigger: {entry.nodeName}</span>}
                      {entry.executionId && (
                        <Link to={`/executions/${encodeURIComponent(entry.executionId)}`}>Open run</Link>
                      )}
                      {entry.replayedFrom && <span className="wh-replay-tag">Replay</span>}
                    </div>
                  )}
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
