import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  ClipboardCopy,
  Info,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
  X,
} from 'lucide-react';
import { formatLintReport, type LintIssue, type LintSeverity, type LintSummary } from '../../shared/lint';
import '../styles/lint.css';

export interface LintPanelProps {
  open: boolean;
  workflowName: string;
  issues: LintIssue[];
  summary: LintSummary;
  onClose: () => void;
  onRecheck: () => void;
  /** Jump to the step a check refers to. */
  onSelectNode?: (nodeId: string) => void;
}

const GROUPS: {
  severity: LintSeverity;
  label: string;
  Icon: typeof CircleAlert;
}[] = [
  { severity: 'error', label: 'Errors', Icon: CircleAlert },
  { severity: 'warning', label: 'Warnings', Icon: TriangleAlert },
  { severity: 'info', label: 'Notes', Icon: Info },
];

async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy path.
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export function LintPanel({
  open,
  workflowName,
  issues,
  summary,
  onClose,
  onRecheck,
  onSelectNode,
}: LintPanelProps) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) setCopyState('idle');
  }, [open]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  if (!open) return null;

  async function copyReport() {
    const ok = await writeClipboard(formatLintReport(workflowName, issues));
    setCopyState(ok ? 'copied' : 'failed');
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopyState('idle'), 2400);
  }

  return (
    <div className="lint-panel" role="dialog" aria-label="Workflow checks">
      <div className="lint-head">
        <div>
          <span className="lint-eyebrow">Preflight</span>
          <strong>Workflow checks</strong>
        </div>
        <button
          type="button"
          className="tb-icon-btn lint-close"
          onClick={onClose}
          aria-label="Close workflow checks"
          title="Close workflow checks"
        >
          <X size={15} aria-hidden="true" />
        </button>
      </div>

      <div className="lint-summary" aria-live="polite">
        {summary.total === 0 ? (
          <span className="lint-pill is-ok">
            <ShieldCheck size={14} aria-hidden="true" />
            No issues found
          </span>
        ) : (
          <>
            {summary.errors > 0 && (
              <span className="lint-pill is-error">
                <CircleAlert size={13} aria-hidden="true" />
                {summary.errors} error{summary.errors === 1 ? '' : 's'}
              </span>
            )}
            {summary.warnings > 0 && (
              <span className="lint-pill is-warning">
                <TriangleAlert size={13} aria-hidden="true" />
                {summary.warnings} warning{summary.warnings === 1 ? '' : 's'}
              </span>
            )}
            {summary.infos > 0 && (
              <span className="lint-pill is-info">
                <Info size={13} aria-hidden="true" />
                {summary.infos} note{summary.infos === 1 ? '' : 's'}
              </span>
            )}
          </>
        )}
      </div>

      {issues.length === 0 ? (
        <div className="lint-empty">
          <span className="lint-empty-icon" aria-hidden="true">
            <CheckCircle2 size={24} />
          </span>
          <p>
            <strong>No issues found.</strong> This workflow looks ready to publish.
          </p>
          <p className="lint-empty-note">
            Checks cover triggers, public paths, required fields, connections between steps, and likely secrets.
          </p>
        </div>
      ) : (
        <div className="lint-body">
          {GROUPS.map(({ severity, label, Icon }) => {
            const group = issues.filter((issue) => issue.severity === severity);
            if (group.length === 0) return null;
            return (
              <section className={`lint-group is-${severity}`} key={severity} aria-label={label}>
                <h3 className="lint-group-title">
                  <Icon size={13} aria-hidden="true" />
                  {label}
                  <span className="lint-group-count">{group.length}</span>
                </h3>
                <ul className="lint-list">
                  {group.map((issue) => (
                    <li className="lint-item" key={issue.id}>
                      <p className="lint-item-message">{issue.message}</p>
                      {issue.nodeName && <span className="lint-item-node">Step: {issue.nodeName}</span>}
                      {issue.hint && <p className="lint-item-hint">{issue.hint}</p>}
                      {issue.nodeId && onSelectNode && (
                        <button
                          type="button"
                          className="lint-item-go"
                          onClick={() => onSelectNode(issue.nodeId as string)}
                          aria-label={`Go to step ${issue.nodeName ?? 'in this check'}`}
                        >
                          Go to step
                          <ArrowRight size={12} aria-hidden="true" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      <div className="lint-foot">
        <button type="button" className="lint-btn" onClick={() => void copyReport()}>
          <ClipboardCopy size={14} aria-hidden="true" />
          {copyState === 'copied' ? 'Copied' : copyState === 'failed' ? 'Copy failed' : 'Copy report'}
        </button>
        <button type="button" className="lint-btn lint-btn-primary" onClick={onRecheck}>
          <RefreshCw size={14} aria-hidden="true" />
          Re-check
        </button>
        <span className="sr-only" role="status" aria-live="polite">
          {copyState === 'copied'
            ? 'Workflow check report copied to clipboard.'
            : copyState === 'failed'
              ? 'Could not copy the report.'
              : ''}
        </span>
      </div>
    </div>
  );
}
