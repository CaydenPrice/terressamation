import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  FileJson,
  History,
  Keyboard,
  LoaderCircle,
  Play,
  Redo2,
  RotateCcw,
  TriangleAlert,
  Undo2,
  Workflow as WorkflowGlyph,
  X,
} from 'lucide-react';
import type { Execution, ExecutionSummary, Workflow, WorkflowVersionSummary } from '../../shared/types';
import { api, errorMessage } from '../lib/api';
import { BROWSER_EDITION } from '../lib/edition';
import { formatDuration, formatRelativeTime } from '../lib/workflow';
import { useAppStore } from '../store/appStore';
import { Logo } from '../components/Logo';
import { ImportWorkflowButton } from '../components/ImportWorkflowButton';
import '../styles/import-export.css';
import type { SaveStatus } from './useEditor';
import type { WorkflowFileFormat } from '../lib/n8n';

export interface BuilderTopbarProps {
  workflow: Workflow;
  saveStatus: SaveStatus;
  canUndo: boolean;
  canRedo: boolean;
  running: boolean;
  onBack: () => void;
  onRename: (name: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onRun: () => void;
  onToggleActive: () => void;
  onExport: (format?: WorkflowFileFormat) => void;
  onOpenExecution: (execution: Execution) => void;
  onBeforeNavigate: () => Promise<void>;
  onShowShortcuts: () => void;
  onRestored: () => void | Promise<void>;
}

function saveStatusLabel(status: SaveStatus): string {
  switch (status) {
    case 'saved':
      return 'Saved';
    case 'saving':
      return 'Saving…';
    case 'unsaved':
      return 'Unsaved';
    case 'error':
      return 'Save failed';
  }
}

export function BuilderTopbar({
  workflow,
  saveStatus,
  canUndo,
  canRedo,
  running,
  onBack,
  onRename,
  onUndo,
  onRedo,
  onRun,
  onToggleActive,
  onExport,
  onOpenExecution,
  onBeforeNavigate,
  onShowShortcuts,
  onRestored,
}: BuilderTopbarProps) {
  const navigate = useNavigate();
  const toast = useAppStore((state) => state.toast);
  const isMac =
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');
  const mod = isMac ? '⌘' : 'Ctrl';

  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [runs, setRuns] = useState<ExecutionSummary[]>([]);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const historyWrapRef = useRef<HTMLDivElement>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const exportWrapRef = useRef<HTMLDivElement>(null);

  const [versionsOpen, setVersionsOpen] = useState(false);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [versionsError, setVersionsError] = useState<string | null>(null);
  const [versions, setVersions] = useState<WorkflowVersionSummary[]>([]);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const versionsWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setHistoryOpen(false);
    setExportOpen(false);
    setVersionsOpen(false);
    setRuns([]);
    setHistoryError(null);
    setVersions([]);
    setVersionsError(null);
    setConfirmRestoreId(null);
  }, [workflow.id]);

  useEffect(() => {
    if (!versionsOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (versionsWrapRef.current && !versionsWrapRef.current.contains(event.target as Node)) {
        setVersionsOpen(false);
        setConfirmRestoreId(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setVersionsOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [versionsOpen]);

  const toggleVersions = async () => {
    setExportOpen(false);
    setHistoryOpen(false);
    if (versionsOpen) {
      setVersionsOpen(false);
      return;
    }
    setVersionsOpen(true);
    setVersionsLoading(true);
    setVersionsError(null);
    setConfirmRestoreId(null);
    try {
      await onBeforeNavigate();
      setVersions(await api.listVersions(workflow.id));
    } catch (err) {
      setVersionsError(errorMessage(err));
    } finally {
      setVersionsLoading(false);
    }
  };

  const restoreVersion = async (version: WorkflowVersionSummary) => {
    if (restoringId) return;
    if (confirmRestoreId !== version.id) {
      setConfirmRestoreId(version.id);
      return;
    }
    setRestoringId(version.id);
    setVersionsError(null);
    try {
      await onBeforeNavigate();
      await api.restoreVersion(workflow.id, version.id);
      setVersionsOpen(false);
      setConfirmRestoreId(null);
      await onRestored();
      toast(`Restored “${version.name}”. The state before restore is saved in Versions.`, 'success');
    } catch (err) {
      setVersionsError(errorMessage(err));
    } finally {
      setRestoringId(null);
    }
  };

  useEffect(() => {
    if (!exportOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (exportWrapRef.current && !exportWrapRef.current.contains(event.target as Node)) {
        setExportOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExportOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [exportOpen]);

  useEffect(() => {
    if (!historyOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (historyWrapRef.current && !historyWrapRef.current.contains(event.target as Node)) {
        setHistoryOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setHistoryOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [historyOpen]);

  const toggleHistory = async () => {
    setExportOpen(false);
    setVersionsOpen(false);
    if (historyOpen) {
      setHistoryOpen(false);
      return;
    }
    setHistoryOpen(true);
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const list = await api.listWorkflowExecutions(workflow.id, 6);
      setRuns(list);
    } catch (err) {
      setHistoryError(errorMessage(err));
    } finally {
      setHistoryLoading(false);
    }
  };

  const openRun = async (runId: string) => {
    if (openingId) return;
    setOpeningId(runId);
    setHistoryError(null);
    try {
      const execution = await api.getExecution(runId);
      setHistoryOpen(false);
      onOpenExecution(execution);
    } catch (err) {
      setHistoryError(errorMessage(err));
    } finally {
      setOpeningId(null);
    }
  };

  const goToAllRuns = async () => {
    setHistoryOpen(false);
    await onBeforeNavigate();
    navigate('/executions');
  };

  const liveTitle = workflow.active
    ? BROWSER_EDITION
      ? 'Live: local form and chat links, the webhook tester, and schedules while this tab is open are active. Click to move to draft.'
      : 'Live: webhooks and schedules are active. Click to move to draft.'
    : BROWSER_EDITION
      ? 'Draft: local triggers are paused. Publish to use the webhook tester, local links, and schedules.'
      : 'Draft: triggers are paused. Publish to accept webhooks and schedules.';

  return (
    <header className="builder-topbar">
      <div className="tb-left">
        <button
          type="button"
          className="tb-icon-btn tb-back"
          onClick={onBack}
          aria-label="Back to studio"
          title="Back to studio"
        >
          <ArrowLeft size={18} />
        </button>
        <span className="tb-brand" aria-hidden="true">
          <Logo size={27} markOnly />
        </span>
        <span className="tb-divider" aria-hidden="true" />
        <div className="tb-title">
          <input
            className="tb-name"
            type="text"
            value={workflow.name}
            onChange={(event) => onRename(event.target.value)}
            onBlur={(event) => {
              if (!event.target.value.trim()) onRename('Untitled workflow');
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
            aria-label="Workflow name"
            placeholder="Untitled workflow"
            maxLength={90}
            spellCheck={false}
            autoComplete="off"
            style={{ width: `${Math.min(44, Math.max(14, workflow.name.length + 2))}ch` }}
          />
          <span
            className={`tb-save tb-save-${saveStatus}`}
            role="status"
            aria-live="polite"
            title={
              saveStatus === 'error'
                ? 'Could not save. Your latest edits are still in this tab.'
                : 'Changes save automatically'
            }
          >
            {saveStatus === 'saved' && <Check size={12} strokeWidth={2.6} aria-hidden="true" />}
            {saveStatus === 'saving' && (
              <LoaderCircle size={12} className="tb-spin" aria-hidden="true" />
            )}
            {saveStatus === 'unsaved' && <span className="tb-save-dot" aria-hidden="true" />}
            {saveStatus === 'error' && <TriangleAlert size={12} aria-hidden="true" />}
            <span>{saveStatusLabel(saveStatus)}</span>
          </span>
        </div>
      </div>

      <div className="tb-right">
        <div className="tb-group" role="group" aria-label="Edit history">
          <button
            type="button"
            className="tb-icon-btn"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo"
            title={`Undo (${mod}Z)`}
          >
            <Undo2 size={16} />
          </button>
          <button
            type="button"
            className="tb-icon-btn"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo"
            title={`Redo (${mod}⇧Z)`}
          >
            <Redo2 size={16} />
          </button>
        </div>

        <div className="tb-export-wrap" ref={exportWrapRef}>
          <button
            type="button"
            className={`tb-soft-btn tb-export ${exportOpen ? 'is-active' : ''}`}
            onClick={() => {
              setHistoryOpen(false);
              setVersionsOpen(false);
              setExportOpen((open) => !open);
            }}
            title="Import or export workflow JSON"
            aria-label="Import or export workflow"
            aria-haspopup="menu"
            aria-expanded={exportOpen}
          >
            <Download size={15} />
            <span className="tb-btn-label">Export</span>
            <ChevronDown size={13} className="tb-export-caret" aria-hidden="true" />
          </button>

          {exportOpen && (
            <div className="tb-export-menu" role="menu" aria-label="Import and export">
              <span className="tb-export-kicker">Export workflow</span>
              <button
                type="button"
                role="menuitem"
                className="tb-export-item"
                onClick={() => {
                  setExportOpen(false);
                  onExport('terressamation');
                }}
              >
                <span className="tb-export-item-icon is-lime" aria-hidden="true">
                  <FileJson size={15} strokeWidth={2.2} />
                </span>
                <span className="tb-export-item-text">
                  <strong>Terressamation JSON</strong>
                  <small>Full graph, nodes, and settings</small>
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="tb-export-item"
                onClick={() => {
                  setExportOpen(false);
                  onExport('n8n');
                }}
              >
                <span className="tb-export-item-icon is-iris" aria-hidden="true">
                  <WorkflowGlyph size={15} strokeWidth={2.2} />
                </span>
                <span className="tb-export-item-text">
                  <strong>n8n JSON</strong>
                  <small>Export this flow for n8n</small>
                </span>
              </button>
              <div className="tb-export-sep" role="separator" />
              <span className="tb-export-kicker">Bring one in</span>
              <ImportWorkflowButton
                variant="ghost"
                label="Import JSON file"
                className="tb-export-import"
                onImported={() => setExportOpen(false)}
              />
              <p className="tb-export-note">
                Accepts Terressamation and n8n workflow exports. Credentials never travel in files.
              </p>
            </div>
          )}
        </div>

        <div className="tb-history-wrap" ref={historyWrapRef}>
          <button
            type="button"
            className={`tb-soft-btn ${historyOpen ? 'is-active' : ''}`}
            onClick={() => void toggleHistory()}
            aria-label="Run history"
            aria-haspopup="dialog"
            aria-expanded={historyOpen}
            title="Recent runs"
          >
            <History size={15} />
            <span className="tb-btn-label">History</span>
          </button>

          {historyOpen && (
            <div className="tb-history" role="dialog" aria-label="Workflow run history">
              <div className="tb-history-head">
                <div>
                  <span className="tb-history-eyebrow">Run history</span>
                  <strong>Latest runs</strong>
                </div>
                <button
                  type="button"
                  className="tb-icon-btn tb-history-close"
                  onClick={() => setHistoryOpen(false)}
                  aria-label="Close run history"
                >
                  <X size={15} />
                </button>
              </div>

              {historyLoading ? (
                <div className="tb-history-loading" aria-label="Loading runs">
                  <span className="skeleton tb-skel" />
                  <span className="skeleton tb-skel" />
                  <span className="skeleton tb-skel" />
                </div>
              ) : historyError ? (
                <div className="tb-history-msg is-error" role="alert">
                  <TriangleAlert size={15} />
                  <span>{historyError}</span>
                </div>
              ) : runs.length === 0 ? (
                <div className="tb-history-msg">
                  <History size={16} />
                  <span>No runs yet. Press Run workflow and it will show up here.</span>
                </div>
              ) : (
                <ul className="tb-history-list">
                  {runs.map((run) => (
                    <li key={run.id}>
                      <button
                        type="button"
                        className="tb-history-row"
                        onClick={() => void openRun(run.id)}
                        disabled={Boolean(openingId)}
                      >
                        <span
                          className={`tb-history-dot ${run.status === 'success' ? 'is-ok' : 'is-err'}`}
                          aria-hidden="true"
                        >
                          {run.status === 'success' ? <Check size={12} strokeWidth={2.7} /> : <X size={12} strokeWidth={2.7} />}
                        </span>
                        <span className="tb-history-text">
                          <span className="tb-history-name">
                            {run.mode} run
                            <span className="tb-history-time">{formatRelativeTime(run.startedAt)}</span>
                          </span>
                          <span className="tb-history-sub">
                            {run.status === 'success' ? 'Succeeded' : 'Failed'} · {run.stepCount} step
                            {run.stepCount === 1 ? '' : 's'} · {formatDuration(run.durationMs)}
                          </span>
                        </span>
                        {openingId === run.id ? (
                          <LoaderCircle size={14} className="tb-spin" aria-hidden="true" />
                        ) : (
                          <ChevronRight size={14} className="tb-history-arrow" aria-hidden="true" />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <button type="button" className="tb-history-all" onClick={() => void goToAllRuns()}>
                <span>View all runs</span>
                <ArrowUpRight size={14} />
              </button>
            </div>
          )}
        </div>

        <div className="tb-history-wrap tb-versions-wrap" ref={versionsWrapRef}>
          <button
            type="button"
            className={`tb-soft-btn ${versionsOpen ? 'is-active' : ''}`}
            onClick={() => void toggleVersions()}
            aria-label="Workflow versions"
            aria-haspopup="dialog"
            aria-expanded={versionsOpen}
            title="Version history"
          >
            <RotateCcw size={15} />
            <span className="tb-btn-label">Versions</span>
          </button>

          {versionsOpen && (
            <div className="tb-history tb-versions" role="dialog" aria-label="Workflow version history">
              <div className="tb-history-head">
                <div>
                  <span className="tb-history-eyebrow">Version history</span>
                  <strong>Earlier saves</strong>
                </div>
                <button
                  type="button"
                  className="tb-icon-btn tb-history-close"
                  onClick={() => setVersionsOpen(false)}
                  aria-label="Close version history"
                >
                  <X size={15} />
                </button>
              </div>

              {versionsLoading ? (
                <div className="tb-history-loading" aria-label="Loading versions">
                  <span className="skeleton tb-skel" />
                  <span className="skeleton tb-skel" />
                  <span className="skeleton tb-skel" />
                </div>
              ) : versionsError ? (
                <div className="tb-history-msg is-error" role="alert">
                  <TriangleAlert size={15} />
                  <span>{versionsError}</span>
                </div>
              ) : versions.length === 0 ? (
                <div className="tb-history-msg">
                  <RotateCcw size={16} />
                  <span>No earlier versions yet. After your next edit, the previous state shows up here.</span>
                </div>
              ) : (
                <ul className="tb-history-list">
                  {versions.map((version) => {
                    const confirming = confirmRestoreId === version.id;
                    return (
                      <li key={version.id}>
                        <div className="tb-version-row">
                          <span className="tb-history-dot is-version" aria-hidden="true">
                            <RotateCcw size={11} strokeWidth={2.6} />
                          </span>
                          <span className="tb-history-text">
                            <span className="tb-history-name">
                              {version.name}
                              <span className="tb-history-time">{formatRelativeTime(version.savedAt)}</span>
                            </span>
                            <span className="tb-history-sub">
                              {version.label} · {version.nodeCount} node{version.nodeCount === 1 ? '' : 's'}
                            </span>
                          </span>
                          <button
                            type="button"
                            className={`tb-version-restore${confirming ? ' is-confirm' : ''}`}
                            onClick={() => void restoreVersion(version)}
                            disabled={Boolean(restoringId)}
                            title={confirming ? 'Click again to replace the current draft' : 'Restore this version'}
                          >
                            {restoringId === version.id ? (
                              <LoaderCircle size={13} className="tb-spin" aria-hidden="true" />
                            ) : confirming ? (
                              'Confirm'
                            ) : (
                              'Restore'
                            )}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="tb-versions-note">The last 30 saves are kept. Restoring saves your current draft first.</p>
            </div>
          )}
        </div>

        <button
          type="button"
          className="tb-icon-btn tb-shortcuts-btn"
          onClick={onShowShortcuts}
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
        >
          <Keyboard size={16} />
        </button>

        <button
          type="button"
          className={`tb-live ${workflow.active ? 'is-live' : ''}`}
          role="switch"
          aria-checked={workflow.active}
          aria-label={workflow.active ? 'Workflow is live. Click to move to draft.' : 'Workflow is a draft. Click to publish.'}
          onClick={onToggleActive}
          title={liveTitle}
        >
          <span className="tb-live-dot" aria-hidden="true" />
          <span>{workflow.active ? 'Live' : 'Draft'}</span>
        </button>

        <button
          type="button"
          className="tb-run"
          onClick={onRun}
          disabled={running}
          title={`Run workflow (${mod}+Enter)`}
          aria-label={running ? 'Workflow is running' : 'Run workflow'}
          aria-keyshortcuts="Control+Enter Meta+Enter"
        >
          {running ? (
            <LoaderCircle size={16} className="tb-spin" aria-hidden="true" />
          ) : (
            <Play size={15} fill="currentColor" aria-hidden="true" />
          )}
          <span className="tb-run-label-long">{running ? 'Running…' : 'Run workflow'}</span>
          <span className="tb-run-label-short" aria-hidden="true">
            {running ? 'Running' : 'Run'}
          </span>
          <kbd className="tb-run-kbd" aria-hidden="true">
            {mod}↵
          </kbd>
        </button>
      </div>
    </header>
  );
}
