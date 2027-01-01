import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  ClipboardList,
  FlaskConical,
  History,
  MessagesSquare,
  MinusCircle,
  MousePointerClick,
  PackageOpen,
  RefreshCw,
  RotateCw,
  Search,
  Terminal,
  Webhook,
  X,
  XCircle,
} from 'lucide-react';
import type { Execution, ExecutionMode, ExecutionSummary, RetentionSettings, StepStatus } from '../../shared/types';
import { explainError, preferredStepTab, splitRunError, stripStepPrefix } from '../../shared/error-help';
import { AppShell } from '../components/AppShell';
import { DataViews } from '../components/DataViews';
import { Modal } from '../components/Modal';
import { CopyButton, copyToClipboard } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { BROWSER_EDITION } from '../lib/edition';
import { runDetailPath, runDetailUrl } from '../lib/runLinks';
import { formatDateTime, formatDuration, formatRelativeTime, prettyJson, truncate } from '../lib/workflow';
import { useAppStore } from '../store/appStore';

type DetailTab = 'input' | 'output' | 'logs';
type RunStatus = 'success' | 'error';

const MODE_META: Record<ExecutionMode, { label: string; icon: typeof Webhook }> = {
  manual: { label: 'Manual', icon: MousePointerClick },
  webhook: { label: 'Webhook', icon: Webhook },
  schedule: { label: 'Schedule', icon: CalendarClock },
  test: { label: 'Test', icon: FlaskConical },
  form: { label: 'Form', icon: ClipboardList },
  chat: { label: 'Chat', icon: MessagesSquare },
  error: { label: 'Error handler', icon: AlertTriangle },
};

const DETAIL_TABS: { id: DetailTab; label: string }[] = [
  { id: 'input', label: 'Input' },
  { id: 'output', label: 'Output' },
  { id: 'logs', label: 'Logs' },
];

function StatusPill({ status, partial = false }: { status: RunStatus; partial?: boolean }) {
  if (status === 'success' && partial) {
    return (
      <span className="run-status run-status-warn">
        <AlertTriangle size={14} aria-hidden="true" />
        Finished with errors
      </span>
    );
  }
  return (
    <span className={`run-status ${status === 'success' ? 'run-status-success' : 'run-status-error'}`}>
      {status === 'success' ? (
        <CheckCircle2 size={14} aria-hidden="true" />
      ) : (
        <XCircle size={14} aria-hidden="true" />
      )}
      {status === 'success' ? 'Success' : 'Failed'}
    </span>
  );
}

function ModeBadge({ mode }: { mode: ExecutionMode }) {
  const meta = MODE_META[mode] ?? { label: mode, icon: Webhook };
  const Icon = meta.icon;
  return (
    <span className="run-mode">
      <Icon size={13} aria-hidden="true" />
      {meta.label}
    </span>
  );
}

function StepIcon({ status, className }: { status: StepStatus; className?: string }) {
  if (status === 'success') return <CheckCircle2 size={16} className={className} aria-hidden="true" />;
  if (status === 'error') return <XCircle size={16} className={className} aria-hidden="true" />;
  return <MinusCircle size={16} className={className} aria-hidden="true" />;
}

function RunRow({ run, onOpen }: { run: ExecutionSummary; onOpen: () => void }) {
  const statusLabel = run.status === 'success' ? 'success' : 'failed';
  return (
    <button
      type="button"
      className="runs-row"
      onClick={onOpen}
      aria-label={`Open run details for ${run.workflowName}, ${statusLabel}, ${formatDateTime(run.startedAt)}`}
    >
      <StatusPill status={run.status} />
      <span className="run-wf">
        <span className="run-wf-name">{run.workflowName}</span>
        {run.error && <span className="run-wf-err">{truncate(run.error, 120)}</span>}
      </span>
      <ModeBadge mode={run.mode} />
      <span className="run-started" title={formatDateTime(run.startedAt)}>
        {formatRelativeTime(run.startedAt)}
      </span>
      <span className="run-meta">
        <span className="mono">{formatDuration(run.durationMs)}</span>
        <span className="run-dot" aria-hidden="true">
          ·
        </span>
        <span>
          {run.stepCount} step{run.stepCount === 1 ? '' : 's'}
        </span>
      </span>
      <ChevronRight size={17} className="run-arrow" aria-hidden="true" />
    </button>
  );
}

function RunRowsSkeleton() {
  return (
    <div aria-hidden="true">
      {[0, 1, 2, 3].map((row) => (
        <div className="run-skeleton-row" key={row}>
          <span className="skeleton" style={{ height: 26, width: 86, borderRadius: 99 }} />
          <span className="skeleton" style={{ height: 14, width: `${62 - row * 8}%`, maxWidth: 280 }} />
          <span className="skeleton" style={{ height: 24, width: 82, borderRadius: 99 }} />
          <span className="skeleton" style={{ height: 12, width: 72 }} />
          <span className="skeleton" style={{ height: 12, width: 104 }} />
          <span />
        </div>
      ))}
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div role="status" aria-label="Loading run details">
      <span className="skeleton" style={{ display: 'block', height: 60, borderRadius: 16, marginBottom: 14 }} />
      <div className="run-detail-grid">
        <span className="skeleton" style={{ display: 'block', height: 250, borderRadius: 16 }} />
        <div>
          <span
            className="skeleton"
            style={{ display: 'block', height: 24, width: '42%', marginBottom: 14 }}
          />
          <span className="skeleton" style={{ display: 'block', height: 250, borderRadius: 16 }} />
        </div>
      </div>
    </div>
  );
}

interface ExecutionsLocationState {
  filters?: { query?: string; status?: string; mode?: string };
}

export function Executions() {
  const navigate = useNavigate();
  const location = useLocation();
  const { runId } = useParams<{ runId?: string }>();
  const detailId = runId || null;
  const detailOpen = Boolean(detailId);

  const executions = useAppStore((state) => state.executions);
  const executionsLoading = useAppStore((state) => state.executionsLoading);
  const loadExecutions = useAppStore((state) => state.loadExecutions);
  const recordExecution = useAppStore((state) => state.recordExecution);
  const toast = useAppStore((state) => state.toast);

  const incomingFilters = (location.state as ExecutionsLocationState | null)?.filters;
  const initialQuery = typeof incomingFilters?.query === 'string' ? incomingFilters.query : '';
  const [query, setQuery] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery.trim());
  const [status, setStatus] = useState(typeof incomingFilters?.status === 'string' ? incomingFilters.status : 'all');
  const [mode, setMode] = useState(typeof incomingFilters?.mode === 'string' ? incomingFilters.mode : 'all');

  const [detailNonce, setDetailNonce] = useState(0);
  const [detail, setDetail] = useState<Execution | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState('final');
  const [detailTab, setDetailTab] = useState<DetailTab>('output');
  const [rerunning, setRerunning] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const copyTimer = useRef<number | null>(null);

  const [retentionOpen, setRetentionOpen] = useState(false);
  const [retention, setRetention] = useState<RetentionSettings>({ maxRuns: 500, maxAgeDays: null });
  const [retentionRuns, setRetentionRuns] = useState('500');
  const [retentionAge, setRetentionAge] = useState('');
  const [retentionSaving, setRetentionSaving] = useState(false);
  const [retentionError, setRetentionError] = useState<string | null>(null);
  const [retentionLoaded, setRetentionLoaded] = useState(false);

  useEffect(
    () => () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  useEffect(() => {
    setLinkCopied(false);
    if (copyTimer.current) {
      window.clearTimeout(copyTimer.current);
      copyTimer.current = null;
    }
  }, [detailId]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 260);
    return () => window.clearTimeout(timer);
  }, [query]);

  const filters = useMemo(
    () => ({
      q: debouncedQuery || undefined,
      status: status === 'all' ? undefined : status,
      mode: mode === 'all' ? undefined : mode,
      limit: 100,
    }),
    [debouncedQuery, status, mode],
  );

  useEffect(() => {
    void loadExecutions(filters);
  }, [filters, loadExecutions]);

  useEffect(() => {
    let cancelled = false;
    api
      .getRetention()
      .then((saved) => {
        if (!cancelled) setRetention(saved);
      })
      .catch(() => {
        // Keep the documented defaults if the setting cannot be read; saving will try again.
      })
      .finally(() => {
        if (!cancelled) setRetentionLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!detailId) {
      setDetail(null);
      setDetailError(null);
      setDetailLoading(false);
      return;
    }
    let cancelled = false;
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    api
      .getExecution(detailId)
      .then((execution) => {
        if (cancelled) return;
        setDetail(execution);
        const failed = execution.steps.find((step) => step.status === 'error');
        setSelectedKey(failed ? failed.nodeId : 'final');
        setDetailTab(preferredStepTab(failed));
      })
      .catch((err: unknown) => {
        if (!cancelled) setDetailError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [detailId, detailNonce]);

  const hasFilters = Boolean(query.trim() || status !== 'all' || mode !== 'all');
  const hasAppliedFilters = Boolean(debouncedQuery || status !== 'all' || mode !== 'all');

  const selectedStep = useMemo(
    () => detail?.steps.find((step) => step.nodeId === selectedKey) ?? null,
    [detail, selectedKey],
  );

  const displayedJson =
    selectedStep && detailTab === 'input'
      ? selectedStep.input
      : selectedStep && detailTab === 'output'
        ? selectedStep.output
        : detail?.output ?? [];

  const logsText = (selectedStep?.logs ?? []).join('\n');
  const showingLogs = Boolean(selectedStep) && detailTab === 'logs';
  const copyText = showingLogs
    ? logsText
    : prettyJson(selectedStep ? (detailTab === 'input' ? selectedStep.input : selectedStep.output) : (detail?.output ?? []));
  const ariaViewLabel = selectedStep
    ? `${selectedStep.nodeName} ${detailTab} data`
    : 'Final output data';

  const clearFilters = () => {
    setQuery('');
    setDebouncedQuery('');
    setStatus('all');
    setMode('all');
  };

  const refresh = () => {
    void loadExecutions(filters);
  };

  const filterState = { filters: { query, status, mode } };

  const openDetail = (id: string) => {
    navigate(runDetailPath(id), { state: filterState });
  };

  const closeDetail = () => {
    if (rerunning) return;
    navigate('/executions', { state: filterState });
  };

  const copyDetailLink = async () => {
    if (!detail) return;
    const url = runDetailUrl(detail.id, {
      browserEdition: BROWSER_EDITION,
      origin: typeof window !== 'undefined' ? window.location.origin : '',
      pathname: typeof window !== 'undefined' ? window.location.pathname : '/',
      search: typeof window !== 'undefined' ? window.location.search : '',
    });
    const ok = await copyToClipboard(url);
    if (!ok) {
      toast('Could not copy the run link.', 'error');
      return;
    }
    setLinkCopied(true);
    toast('Run link copied', 'success');
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setLinkCopied(false), 1800);
  };

  const selectStep = (key: string) => {
    setSelectedKey(key);
    const step = detail?.steps.find((entry) => entry.nodeId === key) ?? null;
    setDetailTab(preferredStepTab(step));
  };

  const handleRerun = async () => {
    if (!detail || rerunning) return;
    setRerunning(true);
    try {
      const execution = await api.retryExecution(detail.id);
      recordExecution(execution);
      const info = splitRunError(execution);
      toast(
        execution.status !== 'success'
          ? 'Workflow finished with an error'
          : info.partial
            ? `Workflow finished with ${info.failedSteps.length} failed step${info.failedSteps.length === 1 ? '' : 's'}`
            : 'Workflow ran successfully',
        execution.status !== 'success' ? 'error' : info.partial ? 'info' : 'success',
      );
      navigate(runDetailPath(execution.id), { replace: true, state: filterState });
      setDetailNonce((value) => value + 1);
      void loadExecutions(filters);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setRerunning(false);
    }
  };

  const openWorkflow = () => {
    if (!detail) return;
    navigate(`/workflows/${detail.workflowId}`);
  };

  const openRetention = () => {
    setRetentionRuns(String(retention.maxRuns));
    setRetentionAge(retention.maxAgeDays === null ? '' : String(retention.maxAgeDays));
    setRetentionError(null);
    setRetentionOpen(true);
  };

  const closeRetention = () => {
    if (retentionSaving) return;
    setRetentionOpen(false);
    setRetentionError(null);
  };

  const saveRetention = async () => {
    if (retentionSaving) return;
    setRetentionError(null);
    const maxRuns = Number(retentionRuns);
    if (!Number.isInteger(maxRuns) || maxRuns < 10 || maxRuns > 5000) {
      setRetentionError('Keep last must be a whole number between 10 and 5,000.');
      return;
    }
    let maxAgeDays: number | null = null;
    if (retentionAge !== '') {
      const parsed = Number(retentionAge);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 3650) {
        setRetentionError('Delete runs older than must be a whole number of days between 1 and 3,650, or Forever.');
        return;
      }
      maxAgeDays = parsed;
    }
    setRetentionSaving(true);
    try {
      const result = await api.updateRetention({ maxRuns, maxAgeDays });
      setRetention(result.retention);
      setRetentionOpen(false);
      toast(
        result.removed > 0
          ? `Retention saved. Removed ${result.removed} old run${result.removed === 1 ? '' : 's'}.`
          : 'Retention saved.',
        'success',
      );
      void loadExecutions(filters);
      if (result.removed > 0 && detailId) {
        try {
          await api.getExecution(detailId);
          setDetailNonce((value) => value + 1);
        } catch {
          navigate('/executions', { replace: true, state: filterState });
        }
      }
    } catch (err) {
      setRetentionError(errorMessage(err));
    } finally {
      setRetentionSaving(false);
    }
  };

  const retentionAgeOptions = Array.from(
    new Set([7, 30, 90, 180, 365, ...(retention.maxAgeDays !== null ? [retention.maxAgeDays] : [])]),
  ).sort((a, b) => a - b);

  const failedStepCount = detail ? detail.steps.filter((step) => step.status === 'error').length : 0;
  const runErrorInfo = splitRunError(detail);
  const partialRun = runErrorInfo.partial;
  const runErrorHints = detail?.error ? explainError(detail.error) : [];

  return (
    <AppShell active="executions">
      <div className="page executions-page">
        <header className="page-head exec-head">
          <div className="page-head-copy">
            <p className="eyebrow">
              <History size={14} aria-hidden="true" />
              Run history
            </p>
            <h1 className="display">
              Every run. Every detail. <em className="hl">Always free.</em>
            </h1>
            <p className="page-lede">
              Search every execution, inspect each step’s input and output, and read the full error text.
              No paywall, no seat limits.{' '}
              {BROWSER_EDITION
                ? 'History stays in this browser on this device.'
                : 'History stays on your server.'}
            </p>
          </div>
          <div className="page-head-actions">
            <button type="button" className="btn btn-outline" onClick={openRetention}>
              <Archive size={16} aria-hidden="true" />
              Retention
            </button>
          </div>
        </header>

        <div className="exec-toolbar" role="search" aria-label="Filter runs">
          <div className="search-field">
            <Search size={17} aria-hidden="true" />
            <input
              className="input"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search by workflow, error, step, or output…"
              aria-label="Search runs"
            />
            {query && (
              <button
                type="button"
                className="search-clear"
                onClick={() => setQuery('')}
                aria-label="Clear search"
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="toolbar-select-wrap">
            <select
              className="select toolbar-select"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              aria-label="Filter by status"
            >
              <option value="all">All statuses</option>
              <option value="success">Success</option>
              <option value="error">Failed</option>
            </select>
          </div>

          <div className="toolbar-select-wrap">
            <select
              className="select toolbar-select"
              value={mode}
              onChange={(event) => setMode(event.target.value)}
              aria-label="Filter by trigger"
            >
              <option value="all">All triggers</option>
              <option value="manual">Manual</option>
              <option value="webhook">Webhook</option>
              <option value="schedule">Schedule</option>
              <option value="form">Form</option>
              <option value="chat">Chat</option>
              <option value="test">Test</option>
              <option value="error">Error handler</option>
            </select>
          </div>

          {hasFilters && (
            <button type="button" className="btn btn-ghost btn-sm toolbar-clear" onClick={clearFilters}>
              <X size={14} aria-hidden="true" />
              Clear
            </button>
          )}

          <button
            type="button"
            className="icon-btn toolbar-refresh"
            onClick={refresh}
            disabled={executionsLoading}
            aria-label="Refresh runs"
            title="Refresh runs"
          >
            <RefreshCw size={17} className={executionsLoading ? 'spin' : ''} aria-hidden="true" />
          </button>
        </div>

        <div className="runs-meta-bar">
          <div className="runs-meta-left">
            <p className="results-meta">
              <strong>{executions.length}</strong>{' '}
              {hasAppliedFilters
                ? `run${executions.length === 1 ? '' : 's'} found`
                : `run${executions.length === 1 ? '' : 's'} in history`}
            </p>
            {retentionLoaded && (
              <p className="retention-summary">
                Keeping the last {retention.maxRuns} run{retention.maxRuns === 1 ? '' : 's'}
                {retention.maxAgeDays !== null ? ` · deleting runs older than ${retention.maxAgeDays} days` : ''}
              </p>
            )}
          </div>
          {executionsLoading && executions.length > 0 && (
            <span className="refreshing">
              <span className="spinner spinner-sm" aria-hidden="true" />
              Updating…
            </span>
          )}
        </div>

        {executionsLoading && executions.length === 0 ? (
          <div className="runs-card" aria-label="Loading runs">
            <RunRowsSkeleton />
          </div>
        ) : executions.length === 0 ? (
          <div className="card empty-state exec-empty">
            <span className="empty-state-icon" aria-hidden="true">
              {hasAppliedFilters ? <Search size={22} /> : <History size={22} />}
            </span>
            <h3>{hasAppliedFilters ? 'No runs match these filters' : 'No runs yet'}</h3>
            <p>
              {hasAppliedFilters
                ? 'Try a different search or status, or clear the filters to see everything.'
                : 'Open a workflow and press Run. Every execution and its step data lands here, free forever.'}
            </p>
            {hasAppliedFilters ? (
              <button type="button" className="btn btn-outline" onClick={clearFilters}>
                Clear filters
              </button>
            ) : (
              <button type="button" className="btn btn-dark" onClick={() => navigate('/')}>
                Open Studio
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        ) : (
          <div className={`runs-card ${executionsLoading ? 'is-loading' : ''}`.trim()} aria-busy={executionsLoading}>
            <div className="runs-row runs-head" aria-hidden="true">
              <span>Status</span>
              <span>Workflow</span>
              <span>Trigger</span>
              <span>Started</span>
              <span>Time · steps</span>
              <span />
            </div>
            {executions.map((run) => (
              <RunRow key={run.id} run={run} onOpen={() => openDetail(run.id)} />
            ))}
          </div>
        )}
      </div>

      <Modal open={detailOpen} onClose={closeDetail} eyebrow="Execution log" title="Run details" width={1020}>
        {detailLoading && <DetailSkeleton />}

        {!detailLoading && detailError && (
          <div className="run-detail-error" role="alert">
            <div className="run-error-box">
              <AlertTriangle size={18} aria-hidden="true" />
              <div>
                <strong>Couldn’t load this run.</strong>
                <p>{detailError}</p>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setDetailNonce((value) => value + 1)}
            >
              <RefreshCw size={14} aria-hidden="true" />
              Try again
            </button>
          </div>
        )}

        {!detailLoading && !detailError && detail && (
          <div className="run-detail">
            <div className="run-summary">
              <div className="run-summary-facts">
                <StatusPill status={detail.status} partial={partialRun} />
                <span className="summary-wf">{detail.workflowName}</span>
                <ModeBadge mode={detail.mode} />
                <span className="summary-fact">{formatDateTime(detail.startedAt)}</span>
                <span className="summary-fact">{formatDuration(detail.durationMs)}</span>
                <span className="summary-fact">
                  {detail.steps.length} step{detail.steps.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className="run-summary-actions">
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => void copyDetailLink()}
                  aria-label={linkCopied ? 'Run link copied' : 'Copy link to this run'}
                  title="Copy a shareable link to this run"
                >
                  {linkCopied ? (
                    <>
                      <Check size={14} aria-hidden="true" />
                      <span aria-live="polite">Link copied</span>
                    </>
                  ) : (
                    <>
                      <Copy size={14} aria-hidden="true" />
                      <span>Copy link</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => void handleRerun()}
                  disabled={rerunning}
                >
                  {rerunning ? (
                    <>
                      <span className="spinner spinner-sm" aria-hidden="true" />
                      Running…
                    </>
                  ) : (
                    <>
                      <RotateCw size={14} aria-hidden="true" />
                      Retry run
                    </>
                  )}
                </button>
                <button type="button" className="btn btn-dark btn-sm" onClick={openWorkflow} disabled={rerunning}>
                  <ArrowUpRight size={14} aria-hidden="true" />
                  Open workflow
                </button>
              </div>
            </div>

            {detail.error && (
              <div className="run-error-box" role="alert">
                <AlertTriangle size={18} aria-hidden="true" />
                <div>
                  <strong>
                    {runErrorInfo.stoppedAt
                      ? `Stopped at “${runErrorInfo.stoppedAt.nodeName}”`
                      : 'Run failed'}
                    {failedStepCount > 1 ? ` · ${failedStepCount} steps failed` : ''}
                  </strong>
                  <p>
                    {runErrorInfo.stoppedAt
                      ? stripStepPrefix(detail.error, runErrorInfo.stoppedAt.nodeName)
                      : detail.error}
                  </p>
                  {runErrorHints.length > 0 && (
                    <ul className="run-error-help" aria-label="What to try next">
                      {runErrorHints.map((hint) => (
                        <li key={hint}>{hint}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {partialRun && !detail.error && (
              <div className="run-error-box is-partial" role="status">
                <AlertTriangle size={18} aria-hidden="true" />
                <div>
                  <strong>
                    Finished with {failedStepCount} failed step{failedStepCount === 1 ? '' : 's'}
                  </strong>
                  <p>
                    Continue on error is on, so the run kept going after the failure. Open the failed
                    step to see its error. Add Check for Errors to split failed items from good ones.
                  </p>
                </div>
              </div>
            )}

            <div className="run-detail-grid">
              <nav className="step-timeline" aria-label="Steps in this run">
                <p className="timeline-title">Timeline</p>

                <button
                  type="button"
                  className={`timeline-item ${!selectedStep ? 'is-active' : ''}`.trim()}
                  onClick={() => selectStep('final')}
                  aria-pressed={!selectedStep}
                >
                  <PackageOpen size={16} className="timeline-icon is-final" aria-hidden="true" />
                  <span className="timeline-text">
                    <span className="timeline-name">Final output</span>
                    <span className="timeline-sub">
                      {detail.output.length} item{detail.output.length === 1 ? '' : 's'} · end of run
                    </span>
                  </span>
                </button>

                {detail.steps.map((step, index) => {
                  const active = selectedStep?.nodeId === step.nodeId;
                  return (
                    <button
                      key={`${step.nodeId}-${index}`}
                      type="button"
                      className={`timeline-item ${active ? 'is-active' : ''}`.trim()}
                      onClick={() => selectStep(step.nodeId)}
                      aria-pressed={active}
                    >
                      <StepIcon status={step.status} className={`timeline-icon is-${step.status}`} />
                      <span className="timeline-text">
                        <span className="timeline-name">{step.nodeName}</span>
                        <span className="timeline-sub">
                          Step {String(index + 1).padStart(2, '0')} · {formatDuration(step.durationMs)}
                          {step.logs && step.logs.length > 0
                            ? ` · ${step.logs.length} log${step.logs.length === 1 ? '' : 's'}`
                            : ''}
                        </span>
                      </span>
                    </button>
                  );
                })}

                {detail.steps.length === 0 && (
                  <p className="timeline-empty">No steps ran in this execution.</p>
                )}
              </nav>

              <section className="step-detail" aria-label="Step data">
                <div className="step-head">
                  <div className="step-head-copy">
                    <h3 className="step-head-title">{selectedStep ? selectedStep.nodeName : 'Final output'}</h3>
                    <p className="step-head-sub">
                      {selectedStep
                        ? `${selectedStep.nodeType} · ${formatDuration(selectedStep.durationMs)}`
                        : `${detail.output.length} item${detail.output.length === 1 ? '' : 's'} left the workflow`}
                    </p>
                  </div>
                  <div className="step-head-meta">
                    {selectedStep && (
                      <span className={`step-status-chip is-${selectedStep.status}`}>
                        {selectedStep.status === 'success'
                          ? 'Success'
                          : selectedStep.status === 'error'
                            ? 'Failed'
                            : 'Skipped'}
                      </span>
                    )}
                    <CopyButton text={copyText} label={showingLogs ? 'Copy logs' : 'Copy JSON'} />
                  </div>
                </div>

                {selectedStep?.error && (
                  <div className="step-error-box" role="alert">
                    <AlertTriangle size={15} aria-hidden="true" />
                    <div>
                      <strong>Error in this step</strong>
                      <p>{selectedStep.error}</p>
                      {explainError(selectedStep.error).length > 0 && (
                        <ul className="run-error-help" aria-label="What to try next">
                          {explainError(selectedStep.error).map((hint) => (
                            <li key={hint}>{hint}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}

                {selectedStep && (
                  <div className="detail-tabs" role="tablist" aria-label="Step data type">
                    {DETAIL_TABS.map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={detailTab === tab.id}
                        className={`detail-tab ${detailTab === tab.id ? 'is-active' : ''}`.trim()}
                        onClick={() => setDetailTab(tab.id)}
                      >
                        {tab.label}
                        {tab.id === 'logs' && selectedStep.logs && selectedStep.logs.length > 0 && (
                          <span className="tab-count">{selectedStep.logs.length}</span>
                        )}
                      </button>
                    ))}
                  </div>
                )}

                {showingLogs && logsText.length === 0 ? (
                  <div className="detail-placeholder">
                    <Terminal size={19} aria-hidden="true" />
                    <p>No console output for this step.</p>
                    <span>Use console.log() inside a Code node to see messages here.</span>
                  </div>
                ) : showingLogs ? (
                  <pre className="json-view" tabIndex={0} aria-label={ariaViewLabel}>
                    {logsText}
                  </pre>
                ) : (
                  <DataViews
                    value={displayedJson}
                    label={ariaViewLabel}
                    showCopy={false}
                    maxHeight={336}
                    emptyText={
                      selectedStep
                        ? detailTab === 'input'
                          ? 'No input items reached this step.'
                          : selectedStep.status === 'error'
                            ? 'This step failed, so it returned no output. Read the error above and check the Input tab.'
                            : 'This step returned no output.'
                        : 'This run returned no items.'
                    }
                  />
                )}
              </section>
            </div>

            <p className="run-id-line mono">Run ID · {detail.id}</p>
          </div>
        )}
      </Modal>

      <Modal open={retentionOpen} onClose={closeRetention} eyebrow="Automatic cleanup" title="Run retention" width={520}>
        <form
          className="retention-form"
          onSubmit={(event) => {
            event.preventDefault();
            void saveRetention();
          }}
          noValidate
        >
          <p className="retention-intro">
            Keep your run history small. Cleanup runs after each new run and when you save.
          </p>
          <div className="field">
            <label className="label" htmlFor="retention-max-runs">
              Keep last
            </label>
            <div className="retention-input-row">
              <input
                id="retention-max-runs"
                className="input"
                type="number"
                min={10}
                max={5000}
                step={1}
                inputMode="numeric"
                value={retentionRuns}
                onChange={(event) => setRetentionRuns(event.target.value)}
                aria-describedby="retention-max-runs-help"
                data-autofocus="true"
              />
              <span className="retention-unit">runs</span>
            </div>
            <p className="field-help" id="retention-max-runs-help">
              Between 10 and 5,000 runs. Oldest runs are removed first.
            </p>
          </div>
          <div className="field">
            <label className="label" htmlFor="retention-max-age">
              Delete runs older than
            </label>
            <select
              id="retention-max-age"
              className="select"
              value={retentionAge}
              onChange={(event) => setRetentionAge(event.target.value)}
              aria-describedby="retention-max-age-help"
            >
              <option value="">Forever</option>
              {retentionAgeOptions.map((days) => (
                <option key={days} value={String(days)}>
                  {days} days
                </option>
              ))}
            </select>
            <p className="field-help" id="retention-max-age-help">
              Age is counted from when the run started.
            </p>
          </div>
          <div className="modal-note">
            <Archive size={15} aria-hidden="true" />
            <span>
              {BROWSER_EDITION
                ? 'Saved in this browser on this device. Old runs are removed from local storage.'
                : 'Saved on this server. Old runs are removed from the data folder.'}
            </span>
          </div>
          {retentionError && (
            <div className="form-error" role="alert">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>{retentionError}</span>
            </div>
          )}
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={closeRetention} disabled={retentionSaving}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={retentionSaving}>
              {retentionSaving ? (
                <>
                  <span className="spinner spinner-sm" aria-hidden="true" />
                  Saving…
                </>
              ) : (
                <>
                  <Archive size={16} aria-hidden="true" />
                  Save retention
                </>
              )}
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
