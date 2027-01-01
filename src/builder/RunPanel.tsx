import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Flag,
  Info,
  LoaderCircle,
  MinusCircle,
  Pin,
  PinOff,
  Play,
  RotateCcw,
  X,
  XCircle,
} from 'lucide-react';
import { getNodeType } from '../../shared/catalog';
import { explainError, preferredStepTab, splitRunError, stripStepPrefix } from '../../shared/error-help';
import { isNodePinned } from '../../shared/pin-data';
import type { Execution, Item, StepRun, StepStatus } from '../../shared/types';
import { formatClock, formatDuration, prettyJson } from '../lib/workflow';
import { CopyButton, JsonView } from './inspector/JsonView';
import { DataViews } from '../components/DataViews';
import type { RunPanelProps } from './types';
import './inspector.css';
import '../styles/pin-data.css';

type Selection = 'final' | string;
type DetailTab = 'input' | 'output' | 'logs';
type PanelState = 'running' | 'error' | 'success' | 'idle';

const MODE_LABEL: Record<Execution['mode'], string> = {
  manual: 'Manual run',
  webhook: 'Webhook',
  schedule: 'Schedule',
  test: 'Test run',
  form: 'Form submission',
  chat: 'Chat message',
  error: 'Error handler',
};

function pickSelection(execution: Execution | null, focusNodeId?: string | null): Selection {
  if (!execution) return 'final';
  if (focusNodeId && execution.steps.some((step) => step.nodeId === focusNodeId)) {
    return focusNodeId;
  }
  const failed = execution.steps.find((step) => step.status === 'error');
  if (failed) return failed.nodeId;
  return 'final';
}

function statusWord(status: StepStatus): string {
  if (status === 'success') return 'Succeeded';
  if (status === 'error') return 'Failed';
  return 'Skipped';
}

/** Pinned output uses the node's first output handle (the main output for most steps). */
function stepPinItems(step: StepRun): Item[] | null {
  const output = step.output as unknown;
  if (!output || typeof output !== 'object' || Array.isArray(output)) return null;
  const def = getNodeType(step.nodeType);
  const firstHandle = def?.outputs?.[0]?.id ?? Object.keys(output as Record<string, unknown>)[0];
  if (!firstHandle) return null;
  const items = (output as Record<string, unknown>)[firstHandle];
  return Array.isArray(items) ? (items as Item[]) : null;
}

function StepIcon({ status, size = 16 }: { status: StepStatus; size?: number }) {
  if (status === 'success') return <CheckCircle2 size={size} aria-hidden="true" />;
  if (status === 'error') return <XCircle size={size} aria-hidden="true" />;
  return <MinusCircle size={size} aria-hidden="true" />;
}

function HeaderGlyph({ state }: { state: PanelState }) {
  if (state === 'running') return <LoaderCircle size={19} className="run-spin" aria-hidden="true" />;
  if (state === 'error') return <XCircle size={19} aria-hidden="true" />;
  if (state === 'success') return <CheckCircle2 size={19} aria-hidden="true" />;
  return <Play size={17} aria-hidden="true" />;
}

export function RunPanel({
  open,
  workflow,
  execution,
  running,
  error,
  focusNodeId,
  onSelectNode,
  onClose,
  onRunAgain,
  onPinNode,
}: RunPanelProps) {
  const [selected, setSelected] = useState<Selection>('final');
  const [tab, setTab] = useState<DetailTab>('output');

  const executionId = execution?.id ?? null;

  useEffect(() => {
    const picked = pickSelection(execution, focusNodeId);
    setSelected(picked);
    const pickedStep =
      picked !== 'final' ? execution?.steps.find((entry) => entry.nodeId === picked) ?? null : null;
    setTab(pickedStep && pickedStep.status === 'error' ? preferredStepTab(pickedStep) : 'output');
    // Only reset when a different run (or focused node) arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [executionId, focusNodeId]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const steps = execution?.steps ?? [];
  const errorText = running
    ? null
    : error ?? (execution?.status === 'error' ? execution.error ?? 'The workflow stopped before finishing.' : null);

  const { failedSteps, routedSteps, partial } = splitRunError(running ? null : execution);
  const stoppedAt = splitRunError(running ? null : execution).stoppedAt;
  const errorHints = errorText ? explainError(errorText) : [];

  const panelState: PanelState = running
    ? 'running'
    : error || execution?.status === 'error' || partial
      ? 'error'
      : execution
        ? 'success'
        : 'idle';

  const heading = running
    ? 'Running workflow…'
    : error
      ? execution
        ? 'Run failed'
        : 'Run could not start'
      : execution
        ? execution.status === 'success'
          ? partial
            ? 'Run finished with errors'
            : 'Run complete'
          : 'Run failed'
        : 'Ready when you are';

  const selectedStep =
    execution && selected !== 'final'
      ? execution.steps.find((step) => step.nodeId === selected) ?? null
      : null;
  const effectiveSelection: Selection = selectedStep ? selectedStep.nodeId : 'final';

  const availableTabs: DetailTab[] = selectedStep?.logs?.length
    ? ['input', 'output', 'logs']
    : ['input', 'output'];
  const activeTab: DetailTab = availableTabs.includes(tab) ? tab : 'output';

  let detailValue: unknown = execution?.output ?? [];
  let detailRaw: string | undefined;
  if (selectedStep) {
    if (activeTab === 'input') detailValue = selectedStep.input ?? [];
    else if (activeTab === 'logs') detailRaw = (selectedStep.logs ?? []).join('\n');
    else detailValue = selectedStep.output ?? {};
  }
  const detailCopyText = detailRaw ?? prettyJson(detailValue);
  const copyLabel = selectedStep
    ? activeTab === 'logs'
      ? 'Copy logs'
      : activeTab === 'input'
        ? 'Copy input'
        : 'Copy output'
    : 'Copy output';

  const runningNodes = workflow.nodes;
  const pinnedNodes = workflow.nodes.filter((node) => isNodePinned(node));
  const selectedStepNode = selectedStep
    ? workflow.nodes.find((node) => node.id === selectedStep.nodeId) ?? null
    : null;
  const selectedStepItems = selectedStep ? stepPinItems(selectedStep) : null;
  const selectedNodeIsPinned = isNodePinned(selectedStepNode);
  const canPinSelected = Boolean(
    onPinNode && selectedStepNode && (selectedStepItems !== null || selectedNodeIsPinned),
  );
  const pinSelected = () => {
    if (!onPinNode || !selectedStepNode) return;
    if (selectedNodeIsPinned) onPinNode(selectedStepNode.id, null);
    else if (selectedStepItems !== null) onPinNode(selectedStepNode.id, selectedStepItems);
  };

  return (
    <section className="run-panel" role="region" aria-label="Run results">
      <header className="run-head">
        <span className={`run-state-icon is-${panelState}`}>
          <HeaderGlyph state={panelState} />
        </span>
        <div className="run-head-copy">
          <h2 className="run-title">{heading}</h2>
          <div className="run-sub">
            <span className="run-sub-name">{workflow.name}</span>
            {running && (
              <>
                <span className="run-dot" aria-hidden="true">
                  ·
                </span>
                <span>Executing on your server</span>
              </>
            )}
            {!running && execution && (
              <>
                <span className="run-dot" aria-hidden="true">
                  ·
                </span>
                <span className="run-mode">{MODE_LABEL[execution.mode] ?? execution.mode}</span>
                <span className="run-dot" aria-hidden="true">
                  ·
                </span>
                <span>{formatDuration(execution.durationMs)}</span>
                <span className="run-dot" aria-hidden="true">
                  ·
                </span>
                <span>
                  {execution.steps.length} step{execution.steps.length === 1 ? '' : 's'}
                </span>
              </>
            )}
            {!running && !execution && (
              <>
                <span className="run-dot" aria-hidden="true">
                  ·
                </span>
                <span>Run to inspect every step</span>
              </>
            )}
          </div>
        </div>
        <div className="run-head-actions">
          <button
            type="button"
            className="run-again"
            onClick={onRunAgain}
            disabled={running}
          >
            {running ? (
              <LoaderCircle size={14} className="run-spin" aria-hidden="true" />
            ) : (
              <RotateCcw size={14} aria-hidden="true" />
            )}
            {running ? 'Running…' : 'Run again'}
          </button>
          <button
            type="button"
            className="run-close"
            onClick={onClose}
            aria-label="Close run results"
            title="Close run results"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      </header>

      {errorText && !running && (
        <div className="run-error" role="alert">
          <AlertTriangle size={15} aria-hidden="true" />
          <div>
            <strong>
              {execution
                ? stoppedAt
                  ? `Stopped at “${stoppedAt.nodeName}”. `
                  : 'The run stopped. '
                : 'Could not start the run. '}
            </strong>
            {stoppedAt ? stripStepPrefix(errorText, stoppedAt.nodeName) : errorText}
            {errorHints.length > 0 && (
              <ul className="run-error-help" aria-label="What to try next">
                {errorHints.map((hint) => (
                  <li key={hint}>{hint}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {routedSteps.length > 0 && !partial && !errorText && !running && (
        <div className="run-error is-partial" role="status">
          <Info size={15} aria-hidden="true" />
          <div>
            <strong>
              {routedSteps.length} step{routedSteps.length === 1 ? '' : 's'} failed and sent the error to the error output.{' '}
            </strong>
            The error branch ran and the rest of the workflow kept going.
          </div>
        </div>
      )}

      {partial && !errorText && !running && (
        <div className="run-error is-partial" role="status">
          <AlertTriangle size={15} aria-hidden="true" />
          <div>
            <strong>
              {failedSteps.length} step{failedSteps.length === 1 ? '' : 's'} failed, but the run kept
              going.{' '}
            </strong>
            Continue on error is on, so failed items carry an error field. Add Check for Errors to
            split them from the good items.
          </div>
        </div>
      )}

      {pinnedNodes.length > 0 && (
        <div className="pin-banner" role="status">
          <Pin size={15} aria-hidden="true" />
          <div className="pin-banner-copy">
            <strong>
              {pinnedNodes.length} node{pinnedNodes.length === 1 ? '' : 's'} use pinned test data.
            </strong>{' '}
            Manual tests use it. Live webhooks, forms, chats, and schedules ignore it.
          </div>
          <ul className="pin-banner-list" aria-label="Pinned nodes">
            {pinnedNodes.map((node) => (
              <li key={node.id}>
                <span>{node.name}</span>
                {onPinNode && (
                  <button
                    type="button"
                    className="pin-banner-unpin"
                    onClick={() => onPinNode(node.id, null)}
                    aria-label={`Unpin output of ${node.name}`}
                    title={`Unpin output of ${node.name}`}
                  >
                    <PinOff size={12} aria-hidden="true" />
                    Unpin
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {running ? (
        <div className="run-body run-body--running">
          <div className="run-timeline" aria-label="Steps in progress">
            <p className="run-col-label">
              Progress
              <span className="run-col-count">{runningNodes.length}</span>
            </p>
            {runningNodes.length === 0 && <p className="run-timeline-empty">No nodes yet.</p>}
            {runningNodes.map((node, index) => (
              <div className="run-step is-waiting" key={node.id}>
                <span
                  className="run-step-pulse"
                  style={{ animationDelay: `${Math.min(index, 8) * 110}ms` }}
                  aria-hidden="true"
                />
                <span className="run-step-text">
                  <span className="run-step-name">{node.name}</span>
                  <span className="run-step-sub">Step {index + 1}</span>
                </span>
              </div>
            ))}
          </div>
          <div className="run-running-pane">
            <div className="run-orbit" aria-hidden="true">
              <span className="run-orbit-core">
                <LoaderCircle size={24} />
              </span>
            </div>
            <h3>Running steps on your server</h3>
            <p>Each node runs in order. Results appear here as soon as the run ends.</p>
            <div className="run-progress-track" aria-hidden="true">
              <span />
            </div>
          </div>
        </div>
      ) : !execution ? (
        <div className="run-body run-body--empty">
          <div className="run-empty">
            <span className="run-empty-icon">
              <Play size={19} aria-hidden="true" />
            </span>
            <h3>Ready when you are</h3>
            <p>Run the workflow to see every step, input, and output here. Every detail stays free.</p>
            <button type="button" className="run-again" onClick={onRunAgain}>
              <Play size={13} aria-hidden="true" />
              Run workflow
            </button>
          </div>
        </div>
      ) : (
        <div className="run-body">
          <div className="run-timeline" aria-label="Run timeline">
            <p className="run-col-label">
              Timeline
              <span className="run-col-count">{steps.length + 1}</span>
            </p>
            <button
              type="button"
              className={`run-step${effectiveSelection === 'final' ? ' is-active' : ''}`}
              aria-pressed={effectiveSelection === 'final'}
              onClick={() => {
                setSelected('final');
                setTab('output');
              }}
            >
              <span className="run-step-ico run-step-ico--final">
                <Flag size={15} aria-hidden="true" />
              </span>
              <span className="run-step-text">
                <span className="run-step-name">Final output</span>
                <span className="run-step-sub">
                  {execution.output.length} item{execution.output.length === 1 ? '' : 's'}
                </span>
              </span>
              <ChevronRight size={14} className="run-step-chevron" aria-hidden="true" />
            </button>

            {steps.length > 0 && <div className="run-timeline-sep" role="presentation" />}
            {steps.length === 0 && <p className="run-timeline-empty">No steps ran.</p>}

            {steps.map((step, index) => {
              const active = effectiveSelection === step.nodeId;
              return (
                <button
                  key={`${step.nodeId}-${index}`}
                  type="button"
                  className={`run-step${active ? ' is-active' : ''}`}
                  aria-pressed={active}
                  onClick={() => {
                    setSelected(step.nodeId);
                    setTab(step.status === 'error' ? preferredStepTab(step) : 'output');
                    onSelectNode(step.nodeId);
                  }}
                >
                  <span className={`run-step-ico is-${step.status}`}>
                    <StepIcon status={step.status} size={16} />
                  </span>
                  <span className="run-step-text">
                    <span className="run-step-name">{step.nodeName}</span>
                    <span className="run-step-sub">
                      {step.pinned
                        ? `Pinned · ${formatDuration(step.durationMs)}`
                        : step.status === 'skipped'
                          ? 'Skipped'
                          : step.status === 'error'
                            ? `Failed · ${formatDuration(step.durationMs)}${step.attempts && step.attempts > 1 ? ` · ${step.attempts} tries` : ''}`
                            : `${formatDuration(step.durationMs)}${step.attempts && step.attempts > 1 ? ` · ${step.attempts} tries` : ''}`}
                    </span>
                  </span>
                  <ChevronRight size={14} className="run-step-chevron" aria-hidden="true" />
                </button>
              );
            })}
          </div>

          <div className="run-detail-pane">
            <div className="run-detail-head">
              <div className="run-detail-title-wrap">
                <div className="run-detail-title">
                  {selectedStep ? selectedStep.nodeName : 'Final output'}
                  {selectedStep && (
                    <span className={`run-chip is-${selectedStep.status}`}>
                      {statusWord(selectedStep.status)}
                    </span>
                  )}
                  {selectedStep?.pinned && <span className="run-chip pin-chip">Pinned</span>}
                </div>
                <span className="run-detail-sub">
                  {selectedStep
                    ? `${getNodeType(selectedStep.nodeType)?.label ?? selectedStep.nodeType} · ${formatDuration(selectedStep.durationMs)}`
                    : `${execution.output.length} item${execution.output.length === 1 ? '' : 's'} returned · ${formatClock(execution.finishedAt)}`}
                </span>
              </div>
              <div className="run-detail-tools">
                {canPinSelected && selectedStepNode && (
                  <button
                    type="button"
                    className={`pin-btn${selectedNodeIsPinned ? ' is-pinned' : ''}`}
                    onClick={pinSelected}
                    aria-label={`${selectedNodeIsPinned ? 'Unpin' : 'Pin'} output of ${selectedStepNode.name}`}
                    title={
                      selectedNodeIsPinned
                        ? 'Remove pinned test data from this node'
                        : 'Pin this output for manual test runs. Live runs ignore it.'
                    }
                  >
                    {selectedNodeIsPinned ? (
                      <PinOff size={13} aria-hidden="true" />
                    ) : (
                      <Pin size={13} aria-hidden="true" />
                    )}
                    {selectedNodeIsPinned ? 'Unpin' : 'Pin output'}
                  </button>
                )}
                <CopyButton text={detailCopyText} label={copyLabel} />
              </div>
            </div>

            {selectedStep ? (
              <>
                <div className="run-tabs-row">
                  <div className="run-tabs" role="tablist" aria-label="Step data">
                    {(['input', 'output', 'logs'] as DetailTab[]).map((item) => {
                      if (item === 'logs' && !(selectedStep.logs?.length)) return null;
                      const active = activeTab === item;
                      return (
                        <button
                          key={item}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          className={`run-tab${active ? ' is-active' : ''}`}
                          onClick={() => setTab(item)}
                        >
                          {item === 'input' ? 'Input' : item === 'output' ? 'Output' : 'Logs'}
                          {item === 'logs' && (
                            <span className="run-tab-count">{selectedStep.logs?.length ?? 0}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {selectedStep.error && activeTab !== 'logs' && (
                  <div className="run-detail-note is-error" role="alert">
                    <AlertTriangle size={14} aria-hidden="true" />
                    <div>
                      <span>{selectedStep.error}</span>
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

                {selectedStep.pinned && activeTab !== 'logs' && (
                  <div className="run-detail-note pin-note">
                    <Pin size={14} aria-hidden="true" />
                    <span>Used pinned data; this node did not run.</span>
                  </div>
                )}

                {selectedStep.status === 'skipped' && activeTab !== 'logs' && !selectedStep.error && (
                  <div className="run-detail-note is-muted">
                    <Info size={14} aria-hidden="true" />
                    <span>
                      {activeTab === 'input'
                        ? 'No input items reached this step.'
                        : 'This step was skipped. Any output shown here passed through unchanged.'}
                    </span>
                  </div>
                )}

                {activeTab === 'logs' ? (
                  <JsonView
                    text={(selectedStep.logs ?? []).join('\n')}
                    showCopy={false}
                    maxHeight={225}
                    emptyText="No logs were written by this step."
                  />
                ) : (
                  <DataViews
                    value={activeTab === 'input' ? selectedStep.input ?? [] : selectedStep.output ?? {}}
                    label={`${selectedStep.nodeName} ${activeTab}`}
                    showCopy={false}
                    maxHeight={225}
                    emptyText={
                      activeTab === 'input'
                        ? 'No input items reached this step.'
                        : selectedStep.status === 'error'
                          ? 'This step failed, so it returned no output. Read the error above and check the Input tab.'
                          : 'This step returned no output.'
                    }
                    compact
                  />
                )}
              </>
            ) : (
              <>
                {steps.length === 0 && execution.status === 'error' && (
                  <div className="run-detail-note is-muted">
                    <Info size={14} aria-hidden="true" />
                    <span>
                      The run stopped before any step could finish. Read the error above, fix the
                      workflow, then run again.
                    </span>
                  </div>
                )}
                <DataViews
                  value={execution.output}
                  label="Final output"
                  showCopy={false}
                  maxHeight={235}
                  emptyText="This run returned no items."
                  compact
                />
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
