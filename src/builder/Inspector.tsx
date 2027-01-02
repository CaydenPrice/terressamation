import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronDown,
  CircleDot,
  ClipboardList,
  FileJson,
  FlaskConical,
  Info,
  Layers,
  MessagesSquare,
  MinusCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Webhook,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { CATEGORY_META, getNodeDefFor, getNodeType, providerLabel } from '../../shared/catalog';
import { getNodeDoc } from '../../shared/node-docs';
import { explainError } from '../../shared/error-help';
import { supportsModelDiscovery } from '../../shared/ai-models';
import { isValidTimeZone } from '../../shared/schedule';
import { COMMON_WORKFLOW_LOCALES, parseWorkflowLocaleSetting } from '../../shared/locale';
import { rotatePublicPath } from '../../shared/public-limits';
import type { FieldDef, NodeSettings, StepRun, WorkflowNode } from '../../shared/types';
import { IconForName } from '../components/home/icons';
import { useAppStore } from '../store/appStore';
import { BROWSER_EDITION } from '../lib/edition';
import { addWorkflowTag, removeWorkflowTag, sanitizeTags } from '../lib/workflowTags';
import { formatDuration } from '../lib/workflow';
import { FieldControl } from './inspector/FieldControl';
import { ModelPicker } from './inspector/ModelPicker';
import { CopyButton, JsonView } from './inspector/JsonView';
import { DataViews } from '../components/DataViews';
import type { InspectorProps } from './types';
import './inspector.css';

type InspectorTab = 'setup' | 'output';

function isFieldVisible(field: FieldDef, config: Record<string, unknown>): boolean {
  if (!field.showIf) return true;
  const actual = config[field.showIf.key];
  if (field.showIf.equals) {
    return field.showIf.equals.some((expected) => expected === actual);
  }
  if (field.showIf.notEquals) {
    return !field.showIf.notEquals.some((expected) => expected === actual);
  }
  return true;
}

function fieldValue(node: WorkflowNode, field: FieldDef): unknown {
  const config = node.config ?? {};
  if (config[field.key] !== undefined) return config[field.key];
  if (field.defaultValue !== undefined) return field.defaultValue;
  return getNodeDefFor(node)?.defaults[field.key] ?? '';
}

/* -------------------------- Public link controls ------------------------- */

function PublicLinkControls({
  node,
  onChangeNode,
}: {
  node: WorkflowNode;
  onChangeNode: InspectorProps['onChangeNode'];
}) {
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const rotateButtonRef = useRef<HTMLButtonElement>(null);
  const rotateConfirmRef = useRef<HTMLButtonElement>(null);
  const refocusRotate = useRef(false);
  const revoked = node.config?.revoked === true;
  const pathValue = String(node.config?.path ?? '').trim();

  useEffect(() => {
    setConfirmRotate(false);
    setAnnouncement('');
    refocusRotate.current = false;
  }, [node.id]);

  useEffect(() => {
    if (confirmRotate) {
      rotateConfirmRef.current?.focus();
    } else if (refocusRotate.current) {
      refocusRotate.current = false;
      rotateButtonRef.current?.focus();
    }
  }, [confirmRotate]);

  function patchConfig(patch: Record<string, unknown>, remove: string[] = []) {
    const config = { ...(node.config ?? {}), ...patch };
    for (const key of remove) delete config[key];
    onChangeNode(node.id, { config });
  }

  function restoreLink() {
    patchConfig({}, ['revoked']);
    setAnnouncement('Link restored. It accepts requests again.');
  }

  function revokeLink() {
    patchConfig({ revoked: true });
    setAnnouncement('Link revoked. Requests now get HTTP 410.');
  }

  function cancelRotate() {
    refocusRotate.current = true;
    setConfirmRotate(false);
    setAnnouncement('Rotation cancelled. The current link still works.');
  }

  function rotateLink() {
    patchConfig({ path: rotatePublicPath(node.type) }, ['revoked']);
    refocusRotate.current = true;
    setConfirmRotate(false);
    setAnnouncement('Link rotated. The old link stops working.');
  }

  return (
    <div
      className="webhook-link-controls"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && confirmRotate) {
          event.stopPropagation();
          cancelRotate();
        }
      }}
    >
      <div className="webhook-link-actions">
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={revoked ? restoreLink : revokeLink}
          disabled={!revoked && !pathValue}
          title={revoked ? 'Make this link work again' : 'Stop this link with HTTP 410 until you restore it'}
        >
          {revoked ? <RotateCcw size={13} aria-hidden="true" /> : <Ban size={13} aria-hidden="true" />}
          {revoked ? 'Restore link' : 'Revoke link'}
        </button>
        {confirmRotate ? (
          <>
            <span className="webhook-link-confirm" aria-hidden="true">
              The old link stops working.
            </span>
            <button
              ref={rotateConfirmRef}
              type="button"
              className="btn btn-primary btn-sm"
              onClick={rotateLink}
            >
              Rotate now
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={cancelRotate}>
              Cancel
            </button>
          </>
        ) : (
          <button
            ref={rotateButtonRef}
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => {
              setConfirmRotate(true);
              setAnnouncement('The old link stops working.');
            }}
            title="Replace the path with a new random one"
          >
            <RefreshCw size={13} aria-hidden="true" />
            Rotate link
          </button>
        )}
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
      {revoked && (
        <p className="webhook-link-revoked">
          <Ban size={12} aria-hidden="true" />
          <span>Link revoked — restore it or rotate to a new link to accept requests again.</span>
        </p>
      )}
    </div>
  );
}

/* ------------------------------ Webhook card ----------------------------- */

function WebhookEndpoint({
  node,
  active,
  onChangeNode,
}: {
  node: WorkflowNode;
  active: boolean;
  onChangeNode: InspectorProps['onChangeNode'];
}) {
  const rawPath = String(node.config.path ?? '').replace(/^\/+/, '');
  const revoked = node.config?.revoked === true;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const url = rawPath ? `${origin}/api/webhooks/${rawPath}` : '';
  const localUrl = rawPath ? `#/webhooks/${rawPath}` : '';
  const method = String(node.config.method ?? 'POST');

  if (BROWSER_EDITION) {
    return (
      <div className="webhook-card">
        <div className="webhook-head">
          <span className="webhook-label">
            <Webhook size={13} aria-hidden="true" />
            Local webhook tester
          </span>
          <span className="webhook-method">{method === 'ANY' ? 'ANY METHOD' : method}</span>
        </div>
        <div className="webhook-url-row">
          {rawPath ? (
            <>
              <code className="webhook-url" title={localUrl}>
                {localUrl}
              </code>
              <Link to={`/webhooks/${encodeURIComponent(rawPath)}`} className="btn btn-outline btn-sm">
                Open local tester
              </Link>
            </>
          ) : (
            <span className="webhook-url is-empty">Add a webhook path below to finish the link.</span>
          )}
        </div>
        <PublicLinkControls node={node} onChangeNode={onChangeNode} />
        <p className={`webhook-note${active && !revoked ? ' is-live' : ''}`}>
          <span className="webhook-dot" aria-hidden="true" />
          <span>
            {active
              ? revoked
                ? 'Live, but the link is revoked — the local tester gets HTTP 410.'
                : 'Live — open the local tester to run this workflow in this browser.'
              : 'Draft — flip Live in the top bar to use the local tester.'}
          </span>
        </p>
        <p className="webhook-public-hint">
          Local demo: test requests stay in this browser. An external webhook URL for other apps needs the server
          edition.
        </p>
      </div>
    );
  }

  return (
    <div className="webhook-card">
      <div className="webhook-head">
        <span className="webhook-label">
          <Webhook size={13} aria-hidden="true" />
          Webhook endpoint
        </span>
        <span className="webhook-method">{method === 'ANY' ? 'ANY METHOD' : method}</span>
      </div>
      <div className="webhook-url-row">
        {url ? (
          <>
            <code className="webhook-url" title={url}>
              {url}
            </code>
            <CopyButton text={url} label="Copy" title="Copy webhook URL" />
          </>
        ) : (
          <span className="webhook-url is-empty">Add a webhook path below to finish the URL.</span>
        )}
      </div>
      <PublicLinkControls node={node} onChangeNode={onChangeNode} />
      <p className={`webhook-note${active && !revoked ? ' is-live' : ''}`}>
        <span className="webhook-dot" aria-hidden="true" />
        <span>
          {active
            ? revoked
              ? 'Live, but the link is revoked — callers get HTTP 410.'
              : 'Live — requests to this URL will run this workflow.'
            : 'Draft — flip Live in the top bar to accept requests.'}
        </span>
      </p>
    </div>
  );
}

/* ------------------------- Public form / chat card ----------------------- */

function PublicTriggerCard({
  node,
  active,
  onChangeNode,
}: {
  node: WorkflowNode;
  active: boolean;
  onChangeNode: InspectorProps['onChangeNode'];
}) {
  const isForm = node.type === 'trigger.form';
  const rawPath = String(node.config.path ?? '').replace(/^\/+/, '');
  const revoked = node.config?.revoked === true;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
  const base = isForm ? 'forms' : 'chat';
  const localUrl = rawPath ? `${origin}${pathname}#/${base}/${rawPath}` : '';
  const url = rawPath ? (BROWSER_EDITION ? localUrl : `${origin}/${base}/${rawPath}`) : '';
  return (
    <div className="webhook-card webhook-card--public">
      <div className="webhook-head">
        <span className="webhook-label">
          {isForm ? <ClipboardList size={13} aria-hidden="true" /> : <MessagesSquare size={13} aria-hidden="true" />}
          {isForm
            ? BROWSER_EDITION
              ? 'Local form link'
              : 'Public form link'
            : BROWSER_EDITION
              ? 'Local chat link'
              : 'Public chat link'}
        </span>
        <span className="webhook-method">{isForm ? 'FORM' : 'CHAT'}</span>
      </div>
      <div className="webhook-url-row">
        {url ? (
          <>
            <code className="webhook-url" title={url}>
              {url}
            </code>
            {BROWSER_EDITION && (
              <a
                href={`#/${base}/${rawPath}`}
                target="_blank"
                rel="noreferrer"
                className="btn btn-outline btn-sm"
                aria-label={`Open local ${isForm ? 'form' : 'chat'} link in a new tab`}
              >
                Open
              </a>
            )}
            <CopyButton text={url} label="Copy" title={`Copy ${isForm ? 'form' : 'chat'} link`} />
          </>
        ) : (
          <span className="webhook-url is-empty">Add a path below to finish the link.</span>
        )}
      </div>
      <PublicLinkControls node={node} onChangeNode={onChangeNode} />
      <p className={`webhook-note${active && !revoked ? ' is-live' : ''}`}>
        <span className="webhook-dot" aria-hidden="true" />
        <span>
          {active
            ? revoked
              ? BROWSER_EDITION
                ? `Live, but the link is revoked — the local ${isForm ? 'form' : 'chat'} gets HTTP 410.`
                : 'Live, but the link is revoked — visitors get HTTP 410.'
              : BROWSER_EDITION
                ? `Live — open this local link in this browser to ${isForm ? 'fill in the form' : 'chat with the workflow'}.`
                : `Live — open this link to ${isForm ? 'fill in the form' : 'chat with the workflow'}.`
            : BROWSER_EDITION
              ? `Draft — flip Live in the top bar to open this local ${isForm ? 'form' : 'chat'}.`
              : `Draft — flip Live in the top bar to open this ${isForm ? 'form' : 'chat'}.`}
        </span>
      </p>
      {isForm && (
        <p className="webhook-public-hint">
          Submissions arrive as <code>{'{{ $json.body.fieldName }}'}</code>. Use a Respond to Webhook step to send a custom reply.
        </p>
      )}
      {!isForm && (
        <p className="webhook-public-hint">
          Each message arrives as <code>{'{{ $json.message }}'}</code>. Return a field called <code>reply</code> or <code>text</code> for the answer.
        </p>
      )}
      {BROWSER_EDITION && (
        <p className="webhook-public-hint">
          Local demo: this link works on this device in this browser. A public link for other people needs the
          server edition.
        </p>
      )}
    </div>
  );
}

/* ---------------------------- Reliability card --------------------------- */

function ReliabilitySection({
  node,
  onChangeNode,
}: {
  node: WorkflowNode;
  onChangeNode: InspectorProps['onChangeNode'];
}) {
  const settings = node.settings ?? {};
  const retryOn = settings.retryOnFail === true;
  const onError = settings.onError ?? '';
  const baseId = useId();

  function patch(next: Partial<NodeSettings>) {
    const merged: NodeSettings = {
      ...(retryOn ? { retryOnFail: true, maxTries: settings.maxTries ?? 2, retryWaitMs: settings.retryWaitMs ?? 500 } : {}),
      ...(onError ? { onError } : {}),
      ...next,
    };
    const cleaned: NodeSettings = {};
    if (merged.retryOnFail) {
      cleaned.retryOnFail = true;
      cleaned.maxTries = Math.min(10, Math.max(1, Math.trunc(Number(merged.maxTries ?? 2)) || 2));
      cleaned.retryWaitMs = Math.min(60_000, Math.max(0, Math.trunc(Number(merged.retryWaitMs ?? 500)) || 0));
    }
    if (merged.onError === 'stop' || merged.onError === 'continue' || merged.onError === 'errorOutput') {
      cleaned.onError = merged.onError;
    }
    onChangeNode(node.id, { settings: Object.keys(cleaned).length > 0 ? cleaned : undefined });
  }

  return (
    <section className="insp-adv insp-reliability is-plain" aria-label="Step reliability">
      <div className="insp-reliability-head">
        <span className="insp-adv-icon">
          <ShieldCheck size={14} aria-hidden="true" />
        </span>
        <span className="insp-adv-copy">
          <span className="insp-adv-title">Reliability</span>
          <span className="insp-adv-sub">Retry this step, keep the run going, or send failures to an error branch.</span>
        </span>
      </div>

      <div className="insp-toggle insp-rel-toggle">
        <div className="insp-toggle-copy">
          <span className="insp-label" id={`${baseId}-retry-label`}>
            Retry on fail
          </span>
          <span className="insp-help">Try again before the step counts as failed. Good for flaky APIs.</span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={retryOn}
          aria-labelledby={`${baseId}-retry-label`}
          className={`insp-switch${retryOn ? ' is-on' : ''}`}
          onClick={() => patch({ retryOnFail: !retryOn, maxTries: settings.maxTries ?? 2, retryWaitMs: settings.retryWaitMs ?? 500 })}
        >
          <span className="insp-switch-thumb" aria-hidden="true" />
        </button>
      </div>

      {retryOn && (
        <div className="insp-rel-grid">
          <div className="insp-field">
            <label className="insp-label" htmlFor={`${baseId}-tries`}>
              Max tries
            </label>
            <input
              id={`${baseId}-tries`}
              className="insp-input"
              type="number"
              min={1}
              max={10}
              value={settings.maxTries ?? 2}
              onChange={(event) => patch({ maxTries: event.target.valueAsNumber })}
            />
          </div>
          <div className="insp-field">
            <label className="insp-label" htmlFor={`${baseId}-wait`}>
              Wait between tries (ms)
            </label>
            <input
              id={`${baseId}-wait`}
              className="insp-input"
              type="number"
              min={0}
              max={60000}
              step={100}
              value={settings.retryWaitMs ?? 500}
              onChange={(event) => patch({ retryWaitMs: event.target.valueAsNumber })}
            />
          </div>
        </div>
      )}

      <div className="insp-field insp-rel-error">
        <label className="insp-label" htmlFor={`${baseId}-on-error`}>
          If this step fails
        </label>
        <select
          id={`${baseId}-on-error`}
          className="insp-select"
          value={onError}
          onChange={(event) => patch({ onError: (event.target.value || undefined) as NodeSettings['onError'] })}
        >
          <option value="">Use the workflow setting</option>
          <option value="stop">Stop the workflow</option>
          <option value="continue">Continue with an error field</option>
          <option value="errorOutput">Send to error output</option>
        </select>
        {onError === 'errorOutput' && (
          <p className="insp-help">
            This step gains an Error port on the canvas. Connect it to the step that should handle failures.
            When this step fails, its input items go there with an error field, and the normal output stays empty.
          </p>
        )}
      </div>
    </section>
  );
}

/* ----------------------------- Output view ------------------------------- */

function StepOutputView({
  step,
  isTesting,
  onTestStep,
}: {
  step?: StepRun | null;
  isTesting: boolean;
  onTestStep: () => void;
}) {
  if (!step) {
    return (
      <div className="insp-empty">
        <span className="insp-empty-icon">
          <FileJson size={22} aria-hidden="true" />
        </span>
        <h3>No output yet</h3>
        <p>Run the workflow to inspect this step. You will see every item it received and produced.</p>
        <button type="button" className="btn btn-dark btn-sm" onClick={onTestStep} disabled={isTesting}>
          {isTesting ? (
            <span className="spinner spinner-sm" aria-hidden="true" />
          ) : (
            <FlaskConical size={14} aria-hidden="true" />
          )}
          {isTesting ? 'Running…' : 'Test workflow'}
        </button>
      </div>
    );
  }

  const def = getNodeType(step.nodeType);
  const statusLabel = step.status === 'success' ? 'Succeeded' : step.status === 'error' ? 'Failed' : 'Skipped';
  const entries = Object.entries(step.output ?? {});
  const input = step.input ?? [];
  const totalOut = entries.reduce(
    (sum, [, items]) => sum + (Array.isArray(items) ? items.length : 0),
    0,
  );

  return (
    <div className="insp-out">
      <div className="insp-out-top">
        <span className={`insp-status insp-status--${step.status}`}>
          {step.status === 'success' && <CheckCircle2 size={13} aria-hidden="true" />}
          {step.status === 'error' && <XCircle size={13} aria-hidden="true" />}
          {step.status === 'skipped' && <MinusCircle size={13} aria-hidden="true" />}
          {statusLabel}
        </span>
        <span className="insp-meta">
          {formatDuration(step.durationMs)} · {input.length} in · {totalOut} out
        </span>
      </div>

      {step.error && (
        <div className="insp-callout insp-callout--danger" role="alert">
          <AlertTriangle size={15} aria-hidden="true" />
          <div>
            <strong>Step error</strong>
            {step.error}
            {explainError(step.error).length > 0 && (
              <ul className="run-error-help" aria-label="What to try next">
                {explainError(step.error).map((hint) => (
                  <li key={hint}>{hint}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {step.status === 'skipped' && (
        <div className="insp-callout insp-callout--muted">
          <MinusCircle size={15} aria-hidden="true" />
          <div>
            This step was skipped.{' '}
            {input.length > 0 ? 'Its items passed through unchanged.' : 'No items reached it.'}
          </div>
        </div>
      )}

      <div className="insp-json-block">
        <div className="insp-json-head">
          <span className="insp-out-section-label">Output</span>
          <span className="insp-meta">
            {totalOut} item{totalOut === 1 ? '' : 's'}
          </span>
        </div>
        {entries.length === 0 ? (
          <div className="json-empty">
            {step.status === 'error'
              ? 'This step failed, so it returned no output. Check the Input tab below and the error above.'
              : 'This step returned no outputs.'}
          </div>
        ) : (
          entries.map(([handle, items]) => {
            const safeItems = Array.isArray(items) ? items : [];
            const label = handle === 'error' ? 'Error' : (def?.outputs.find((output) => output.id === handle)?.label ?? handle);
            return (
              <div className="insp-json-block" key={handle}>
                <div className="insp-json-subhead">
                  <span className="insp-json-handle">{label}</span>
                  <span className="insp-meta">
                    {safeItems.length} item{safeItems.length === 1 ? '' : 's'}
                  </span>
                </div>
                <DataViews
                  value={safeItems}
                  label={`${step.nodeName} output ${label}`}
                  maxHeight={220}
                  copyLabel="Copy JSON"
                  emptyText="No items on this path."
                  compact
                />
              </div>
            );
          })
        )}
      </div>

      <div className="insp-json-block">
        <div className="insp-json-head">
          <span className="insp-out-section-label">Input</span>
          <span className="insp-meta">
            {input.length} item{input.length === 1 ? '' : 's'}
          </span>
        </div>
        <DataViews
          value={input}
          label={`${step.nodeName} input`}
          maxHeight={170}
          copyLabel="Copy input"
          emptyText="No input items reached this step."
          compact
        />
      </div>

      {step.logs && step.logs.length > 0 && (
        <div className="insp-json-block">
          <div className="insp-json-head">
            <span className="insp-out-section-label">Logs</span>
            <span className="insp-meta">{step.logs.length} line{step.logs.length === 1 ? '' : 's'}</span>
          </div>
          <JsonView text={step.logs.join('\n')} maxHeight={150} copyLabel="Copy logs" />
        </div>
      )}
    </div>
  );
}

/* --------------------------- Workflow settings --------------------------- */

const WORKFLOW_TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Kolkata',
  'Asia/Tokyo',
  'Australia/Sydney',
];

function WorkflowSettingsView({
  workflow,
  onChangeWorkflow,
  onClose,
}: Pick<InspectorProps, 'workflow' | 'onChangeWorkflow' | 'onClose'>) {
  const baseId = useId();
  const descriptionId = `${baseId}-description`;
  const errorId = `${baseId}-error`;
  const errorHandlerId = `${baseId}-error-workflow`;
  const timeoutId = `${baseId}-timeout`;
  const tagsId = `${baseId}-tags`;
  const timezoneId = `${baseId}-timezone`;
  const timezoneListId = `${baseId}-timezones`;
  const localeId = `${baseId}-locale`;
  const localeListId = `${baseId}-locales`;
  const timezone = workflow.settings?.timezone ?? '';
  const timezoneInvalid = Boolean(timezone.trim()) && !isValidTimeZone(timezone);
  const savedLocale = workflow.settings?.locale ?? '';
  const [localeInput, setLocaleInput] = useState(savedLocale);
  const localeResult = parseWorkflowLocaleSetting(localeInput);
  const localeError = localeResult.ok ? null : localeResult.error;
  useEffect(() => {
    setLocaleInput(savedLocale);
  }, [workflow.id, savedLocale]);
  const savedTimeoutMs = workflow.settings?.timeoutMs;
  const workflowTags = sanitizeTags(workflow.tags);
  const [tagInput, setTagInput] = useState('');
  const [tagError, setTagError] = useState<string | null>(null);
  useEffect(() => {
    setTagInput('');
    setTagError(null);
  }, [workflow.id]);
  const [timeoutInput, setTimeoutInput] = useState(
    typeof savedTimeoutMs === 'number' && savedTimeoutMs > 0 ? String(savedTimeoutMs / 1000) : '',
  );
  useEffect(() => {
    setTimeoutInput(
      typeof workflow.settings?.timeoutMs === 'number' && workflow.settings.timeoutMs > 0
        ? String(workflow.settings.timeoutMs / 1000)
        : '',
    );
  }, [workflow.id, workflow.settings?.timeoutMs]);
  const trimmedTimeout = timeoutInput.trim();
  const parsedTimeout = trimmedTimeout === '' ? null : Number(trimmedTimeout);
  const timeoutInvalid =
    trimmedTimeout !== '' &&
    (parsedTimeout === null ||
      !Number.isFinite(parsedTimeout) ||
      !Number.isInteger(parsedTimeout) ||
      parsedTimeout < 1 ||
      parsedTimeout > 600);
  const triggerNodes = workflow.nodes.filter((node) => getNodeType(node.type)?.trigger);
  const errorMode = workflow.settings?.errorMode ?? 'stop';
  const workflows = useAppStore((state) => state.workflows);
  const loadWorkflows = useAppStore((state) => state.loadWorkflows);
  useEffect(() => {
    void loadWorkflows();
  }, [loadWorkflows]);
  const errorWorkflowId = workflow.settings?.errorWorkflowId ?? '';
  const handlerCandidates = workflows.filter((entry) => entry.id !== workflow.id);

  function commitTag() {
    const result = addWorkflowTag(workflow.tags, tagInput);
    if (result.error) {
      setTagError(result.error);
      return;
    }
    onChangeWorkflow({ tags: result.tags });
    setTagInput('');
    setTagError(null);
  }

  function removeTag(tag: string) {
    onChangeWorkflow({ tags: removeWorkflowTag(workflow.tags, tag) });
    setTagError(null);
  }

  return (
    <aside className="inspector" aria-label="Workflow settings">
      <header className="insp-head">
        <div className="insp-top">
          <span className="insp-avatar tone-ink">
            <Settings2 size={19} aria-hidden="true" />
          </span>
          <div className="insp-top-copy">
            <span className="insp-cat">Canvas · Settings</span>
            <h2 className="insp-settings-title">Workflow settings</h2>
          </div>
          <button
            type="button"
            className="insp-close"
            onClick={onClose}
            aria-label="Close inspector"
            title="Close inspector"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="insp-scroll">
        <div className="insp-field">
          <label className="insp-label" htmlFor={descriptionId}>
            Description
          </label>
          <textarea
            id={descriptionId}
            className="insp-textarea"
            rows={4}
            placeholder="What does this workflow do, and who is it for?"
            value={workflow.description ?? ''}
            onChange={(event) => onChangeWorkflow({ description: event.target.value })}
          />
          <p className="insp-help">A short note for future you. It appears on the workflow card in Studio.</p>
        </div>

        <div className="insp-field tag-editor-field">
          <span className="insp-label" id={`${tagsId}-label`}>
            Tags <span className="insp-optional">optional</span>
          </span>
          {workflowTags.length > 0 ? (
            <ul className="tag-editor-list" aria-labelledby={`${tagsId}-label`}>
              {workflowTags.map((tag) => (
                <li className="tag-chip" key={tag}>
                  <span className="tag-chip-label">{tag}</span>
                  <button
                    type="button"
                    className="tag-chip-remove"
                    aria-label={`Remove tag ${tag}`}
                    title={`Remove tag ${tag}`}
                    onClick={() => removeTag(tag)}
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="tag-editor-empty">No tags yet.</p>
          )}
          <div className="tag-editor-add">
            <input
              id={tagsId}
              className="insp-input"
              value={tagInput}
              placeholder="e.g. support, newsletter"
              maxLength={40}
              autoComplete="off"
              aria-labelledby={`${tagsId}-label`}
              aria-invalid={Boolean(tagError)}
              aria-describedby={tagError ? `${tagsId}-error ${tagsId}-help` : `${tagsId}-help`}
              onChange={(event) => {
                setTagInput(event.target.value);
                if (tagError) setTagError(null);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  commitTag();
                }
              }}
            />
            <button type="button" className="tag-editor-add-btn" onClick={commitTag}>
              <Plus size={14} aria-hidden="true" />
              Add
            </button>
          </div>
          {tagError ? (
            <p id={`${tagsId}-error`} className="tag-editor-error" role="alert">
              {tagError}
            </p>
          ) : null}
          <p id={`${tagsId}-help`} className="insp-help">
            Up to 12 tags, 40 characters each. Use tags to filter workflows on the Studio page.
          </p>
        </div>

        <div className="insp-field">
          <label className="insp-label" htmlFor={timezoneId}>
            Timezone <span className="insp-optional">optional</span>
          </label>
          <input
            id={timezoneId}
            className="insp-input"
            list={timezoneListId}
            value={timezone}
            placeholder="Server/browser local time"
            maxLength={64}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            aria-invalid={timezoneInvalid}
            aria-describedby={`${timezoneId}-help`}
            onChange={(event) => {
              const value = event.target.value.trim().slice(0, 64);
              onChangeWorkflow({
                settings: {
                  ...(workflow.settings ?? {}),
                  timezone: value.trim(),
                },
              });
            }}
          />
          <datalist id={timezoneListId}>
            {WORKFLOW_TIMEZONES.map((zone) => (
              <option key={zone} value={zone} />
            ))}
          </datalist>
          <p id={`${timezoneId}-help`} className="insp-help">
            {timezoneInvalid
              ? 'This timezone is not recognized. Daily and cron schedules use local time until it is fixed. Use an IANA name such as America/New_York or UTC.'
              : 'Daily at-times and cron schedules use this timezone. Leave blank to use server/browser local time.'}
          </p>
        </div>

        <div className="insp-field">
          <label className="insp-label" htmlFor={localeId}>
            Locale <span className="insp-optional">optional</span>
          </label>
          <input
            id={localeId}
            className="insp-input"
            list={localeListId}
            value={localeInput}
            placeholder="Runtime default"
            maxLength={35}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            aria-invalid={Boolean(localeError)}
            aria-describedby={`${localeId}-help`}
            onChange={(event) => {
              const next = event.target.value.slice(0, 35);
              setLocaleInput(next);
              const parsed = parseWorkflowLocaleSetting(next);
              if (parsed.ok) {
                onChangeWorkflow({
                  settings: {
                    ...(workflow.settings ?? {}),
                    locale: parsed.value,
                  },
                });
              }
            }}
            onBlur={() => {
              const parsed = parseWorkflowLocaleSetting(localeInput);
              if (parsed.ok) {
                setLocaleInput(parsed.value);
                onChangeWorkflow({
                  settings: {
                    ...(workflow.settings ?? {}),
                    locale: parsed.value,
                  },
                });
              }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
          />
          <datalist id={localeListId}>
            {COMMON_WORKFLOW_LOCALES.map((locale) => (
              <option key={locale} value={locale} />
            ))}
          </datalist>
          <p id={`${localeId}-help`} className="insp-help" role={localeError ? 'alert' : undefined}>
            {localeError ??
              'BCP 47 language tag for dates in Date & Time output, such as de-DE or en-GB. Month and weekday names use it. Leave blank for the browser or server default.'}
          </p>
        </div>

        <div className="insp-field">
          <label className="insp-label" htmlFor={timeoutId}>
            Workflow timeout <span className="insp-optional">optional</span>
          </label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              id={timeoutId}
              type="number"
              inputMode="numeric"
              min={1}
              max={600}
              step={1}
              className="insp-input"
              value={timeoutInput}
              placeholder="No limit"
              aria-invalid={timeoutInvalid}
              aria-describedby={`${timeoutId}-help`}
              onChange={(event) => {
                const next = event.target.value;
                setTimeoutInput(next);
                const trimmed = next.trim();
                if (trimmed === '') {
                  onChangeWorkflow({
                    settings: {
                      ...(workflow.settings ?? {}),
                      timeoutMs: 0,
                    },
                  });
                  return;
                }
                const seconds = Number(trimmed);
                if (Number.isInteger(seconds) && seconds >= 1 && seconds <= 600) {
                  onChangeWorkflow({
                    settings: {
                      ...(workflow.settings ?? {}),
                      timeoutMs: seconds * 1000,
                    },
                  });
                }
              }}
            />
            <span style={{ fontSize: 12, color: 'var(--muted)', flexShrink: 0 }}>seconds</span>
          </div>
          <p id={`${timeoutId}-help`} className="insp-help">
            {timeoutInvalid
              ? 'Enter a whole number of seconds from 1 to 600, or leave blank for no limit.'
              : 'Stop the whole workflow if it runs longer than this. Leave blank for no limit. 1 to 600 seconds.'}
          </p>
        </div>

        <div className="insp-field">
          <label className="insp-label" htmlFor={errorId}>
            If a step fails
          </label>
          <select
            id={errorId}
            className="insp-select"
            value={errorMode}
            onChange={(event) =>
              onChangeWorkflow({
                settings: {
                  ...(workflow.settings ?? {}),
                  errorMode: event.target.value as 'stop' | 'continue',
                },
              })
            }
          >
            <option value="stop">Stop the workflow (recommended)</option>
            <option value="continue">Continue with an error item</option>
          </select>
          <p className="insp-help">
            {errorMode === 'continue'
              ? 'A failed step adds an error field to its items and passes them on. Use this only when later steps can handle the gap.'
              : 'A failed step stops the run and tells you exactly which node failed and why.'}
          </p>
        </div>

        <div className="insp-field">
          <label className="insp-label" htmlFor={errorHandlerId}>
            If this workflow fails, run
          </label>
          <select
            id={errorHandlerId}
            className="insp-select"
            value={errorWorkflowId}
            onChange={(event) =>
              onChangeWorkflow({
                settings: {
                  ...(workflow.settings ?? {}),
                  errorWorkflowId: event.target.value,
                },
              })
            }
          >
            <option value="">None — just record the failed run</option>
            {handlerCandidates.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
          <p className="insp-help">
            An alert or cleanup workflow. Its first step receives the error message, workflow name, failed step, and run ID.
          </p>
        </div>

        <div className="insp-overview" aria-label="Workflow overview">
          <div className="insp-overview-row">
            <span className="insp-overview-key">
              <CircleDot size={14} aria-hidden="true" />
              Status
            </span>
            <span className={`insp-overview-val ${workflow.active ? 'is-live' : 'is-draft'}`}>
              {workflow.active ? 'Live' : 'Draft'}
            </span>
          </div>
          <div className="insp-overview-row">
            <span className="insp-overview-key">
              <Layers size={14} aria-hidden="true" />
              Steps on canvas
            </span>
            <span className="insp-overview-val">{workflow.nodes.length}</span>
          </div>
          <div className="insp-overview-row">
            <span className="insp-overview-key">
              <Zap size={14} aria-hidden="true" />
              Triggers
            </span>
            <span className="insp-overview-val">
              {triggerNodes.length > 0
                ? triggerNodes.map((trigger) => trigger.name).join(', ')
                : 'None yet'}
            </span>
          </div>
          <div className="insp-overview-row">
            <span className="insp-overview-key">
              <ShieldCheck size={14} aria-hidden="true" />
              Runs on
            </span>
            <span className="insp-overview-val">This server</span>
          </div>
        </div>

        {triggerNodes.length === 0 && (
          <div className="insp-callout insp-callout--muted">
            <Info size={15} aria-hidden="true" />
            <div>
              This workflow has no trigger yet. Add a Manual, Webhook, or Schedule trigger from the
              Nodes panel so it can start on its own.
            </div>
          </div>
        )}

        <div className="insp-hint">
          <Sparkles size={14} aria-hidden="true" />
          <div>
            <strong>Expression tip</strong>
            Use <code className="insp-inline-code">{'{{ $json.field }}'}</code> to read the previous step and{' '}
            <code className="insp-inline-code">{'{{ $vars.name }}'}</code> to read a variable. Select a node on the canvas to edit its settings.
          </div>
        </div>
      </div>
    </aside>
  );
}

/* -------------------------------- Inspector ------------------------------ */

export function Inspector({
  node,
  workflow,
  credentials,
  latestStep,
  isTesting = false,
  onChangeNode,
  onDeleteNode,
  onClose,
  onTestStep,
  onChangeWorkflow,
  onOpenConnections,
}: InspectorProps) {
  const [tab, setTab] = useState<InspectorTab>('setup');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const baseId = useId();

  useEffect(() => {
    setTab('setup');
    const currentDef = node ? getNodeDefFor(node) : undefined;
    setAdvancedOpen(currentDef?.category === 'ai');
  }, [node?.id, node?.type]);

  if (!node) {
    return (
      <WorkflowSettingsView workflow={workflow} onChangeWorkflow={onChangeWorkflow} onClose={onClose} />
    );
  }

  const def = getNodeDefFor(node);
  const nodeDoc = getNodeDoc(node.type);
  const categoryMeta = def ? CATEGORY_META[def.category] : null;
  const accent = def?.accent ?? 'ink';
  const config = node.config ?? {};
  const fields = def?.fields ?? [];
  const visibleFields = fields.filter((field) => isFieldVisible(field, config));
  const basicFields = visibleFields.filter((field) => !field.advanced);
  const advancedFields = visibleFields.filter((field) => field.advanced);
  const isAI = def?.category === 'ai';
  const provider = providerLabel(config.provider);
  const isDisabled = Boolean(node.disabled);
  const hasModelPicker =
    fields.some((field) => field.key === 'provider') && fields.some((field) => field.key === 'model');

  const setupTabId = `${baseId}-tab-setup`;
  const outputTabId = `${baseId}-tab-output`;
  const setupPanelId = `${baseId}-panel-setup`;
  const outputPanelId = `${baseId}-panel-output`;
  const advancedId = `${baseId}-advanced`;
  const notesId = `${baseId}-notes`;

  function updateConfig(key: string, value: unknown) {
    if (!node) return;
    onChangeNode(node.id, { config: { ...(node.config ?? {}), [key]: value } });
  }

  function renderField(field: FieldDef) {
    const showPicker =
      hasModelPicker && field.key === 'model' && supportsModelDiscovery(config.provider);
    return (
      <Fragment key={field.key}>
        <FieldControl
          field={field}
          node={node!}
          value={fieldValue(node!, field)}
          credentials={credentials}
          onChange={updateConfig}
          onOpenConnections={onOpenConnections}
        />
        {showPicker && (
          <ModelPicker
            provider={String(config.provider ?? '')}
            credentialId={String(config.credentialId ?? '')}
            currentModel={String(config.model ?? '')}
            onSelect={(model) => updateConfig('model', model)}
          />
        )}
      </Fragment>
    );
  }

  return (
    <aside className="inspector" aria-label="Node inspector">
      <header className="insp-head">
        <div className="insp-top">
          <span className={`insp-avatar tone-${accent}`}>
            <IconForName name={def?.icon ?? 'Boxes'} size={19} />
          </span>
          <div className="insp-top-copy">
            <span className="insp-cat">
              {(() => {
                const categoryWord = categoryMeta ? categoryMeta.label.replace(/s$/, '') : 'Node';
                const typeLabel = def?.label ?? node.type;
                const tail = typeLabel.replace(
                  new RegExp(`^${categoryWord}\\s+|\\s+${categoryWord}$`, 'i'),
                  '',
                );
                return `${categoryWord} · ${tail}`;
              })()}
            </span>
          </div>
          <button
            type="button"
            className="insp-close"
            onClick={onClose}
            aria-label="Close inspector"
            title="Close inspector"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <input
          className="insp-name"
          aria-label="Node name"
          value={node.name}
          placeholder="Node name"
          onChange={(event) => onChangeNode(node.id, { name: event.target.value })}
          spellCheck={false}
        />
        <p className="insp-desc">{def?.description ?? 'Custom node'}</p>

        <div className="insp-enable">
          <div className="insp-enable-copy">
            <strong>{isDisabled ? 'Step is disabled' : 'Step is active'}</strong>
            <span>
              {isDisabled
                ? 'Items pass through this step without running it.'
                : 'Runs whenever items arrive here.'}
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={!isDisabled}
            aria-label={isDisabled ? 'Enable step' : 'Disable step'}
            className={`insp-switch${!isDisabled ? ' is-on' : ''}`}
            onClick={() => onChangeNode(node.id, { disabled: !isDisabled })}
          >
            <span className="insp-switch-thumb" aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="insp-tabs" role="tablist" aria-label="Inspector sections">
        <button
          type="button"
          role="tab"
          id={setupTabId}
          aria-selected={tab === 'setup'}
          aria-controls={setupPanelId}
          className={`insp-tab${tab === 'setup' ? ' is-active' : ''}`}
          onClick={() => setTab('setup')}
        >
          <SlidersHorizontal size={14} aria-hidden="true" />
          Setup
        </button>
        <button
          type="button"
          role="tab"
          id={outputTabId}
          aria-selected={tab === 'output'}
          aria-controls={outputPanelId}
          className={`insp-tab${tab === 'output' ? ' is-active' : ''}`}
          onClick={() => setTab('output')}
        >
          <FileJson size={14} aria-hidden="true" />
          Output
          {latestStep && (
            <span
              className={`insp-tab-dot${latestStep.status === 'error' ? ' is-error' : latestStep.status === 'skipped' ? ' is-skipped' : ''}`}
              aria-hidden="true"
            />
          )}
        </button>
      </div>

      <div
        className="insp-scroll"
        id={tab === 'setup' ? setupPanelId : outputPanelId}
        role="tabpanel"
        aria-labelledby={tab === 'setup' ? setupTabId : outputTabId}
      >
        {tab === 'setup' ? (
          <>
            {nodeDoc && (
              <details className="insp-easy">
                <summary>What does this step do?</summary>
                <p className="insp-easy-summary">{nodeDoc.summary}</p>
                <p>{nodeDoc.howItWorks}</p>
                {nodeDoc.tips?.slice(0, 2).map((tip) => (
                  <p key={tip} className="insp-easy-tip">
                    <strong>Tip:</strong> {tip}
                  </p>
                ))}
                <Link className="insp-easy-link" to="/documentation" onClick={onClose}>
                  Read the full guide
                </Link>
              </details>
            )}

            {node.type === 'trigger.webhook' && (
              <WebhookEndpoint node={node} active={workflow.active} onChangeNode={onChangeNode} />
            )}
            {(node.type === 'trigger.form' || node.type === 'trigger.chat') && (
              <PublicTriggerCard node={node} active={workflow.active} onChangeNode={onChangeNode} />
            )}

            {latestStep?.status === 'error' && latestStep.error && (
              <div className="insp-callout insp-callout--danger" role="alert">
                <AlertTriangle size={15} aria-hidden="true" />
                <div>
                  <strong>Last run failed</strong>
                  {latestStep.error}
                  {explainError(latestStep.error).length > 0 && (
                    <ul className="run-error-help" aria-label="What to try next">
                      {explainError(latestStep.error).map((hint) => (
                        <li key={hint}>{hint}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {latestStep?.status === 'skipped' && (
              <div className="insp-callout insp-callout--muted">
                <MinusCircle size={15} aria-hidden="true" />
                <div>
                  Skipped in the last run — no items reached this step or it was disabled.
                </div>
              </div>
            )}

            <div className="insp-form">
              {basicFields.map(renderField)}

              {advancedFields.length > 0 && (
                <section className={`insp-adv${isAI ? '' : ' is-plain'}`}>
                  <button
                    type="button"
                    className="insp-adv-toggle"
                    aria-expanded={advancedOpen}
                    aria-controls={advancedId}
                    onClick={() => setAdvancedOpen((open) => !open)}
                  >
                    <span className="insp-adv-icon">
                      {isAI ? (
                        <Sparkles size={14} aria-hidden="true" />
                      ) : (
                        <Settings2 size={14} aria-hidden="true" />
                      )}
                    </span>
                    <span className="insp-adv-copy">
                      <span className="insp-adv-title">
                        {isAI ? 'AI provider & model' : 'Advanced settings'}
                        {isAI && <span className="insp-provider-chip">{provider}</span>}
                      </span>
                      <span className="insp-adv-sub">
                        {isAI
                          ? config.provider === 'demo'
                            ? 'Demo AI runs offline. Switch for real models with Ollama or an API.'
                            : 'Pick a connection, model, and creativity level.'
                          : `${advancedFields.length} optional setting${advancedFields.length === 1 ? '' : 's'}`}
                      </span>
                    </span>
                    <ChevronDown size={16} className="insp-adv-chev" aria-hidden="true" />
                  </button>
                  {advancedOpen && (
                    <div className="insp-adv-body" id={advancedId}>
                      {advancedFields.map(renderField)}
                    </div>
                  )}
                </section>
              )}

              {fields.length === 0 && (
                <p className="kv-empty">This step has no settings to configure.</p>
              )}

              {def?.outputHint && (
                <div className="insp-hint">
                  <Info size={14} aria-hidden="true" />
                  <div>
                    <strong>What comes out</strong>
                    {def.outputHint}
                  </div>
                </div>
              )}

              {def && !def.trigger && (
                <ReliabilitySection node={node} onChangeNode={onChangeNode} />
              )}

              <div className="insp-field">
                <label className="insp-label" htmlFor={notesId}>
                  Notes <span className="insp-optional">optional</span>
                </label>
                <textarea
                  id={notesId}
                  className="insp-textarea"
                  rows={3}
                  placeholder="Why this step exists, edge cases, or a reminder…"
                  value={node.notes ?? ''}
                  onChange={(event) => onChangeNode(node.id, { notes: event.target.value })}
                />
              </div>
            </div>
          </>
        ) : (
          <StepOutputView
            step={latestStep}
            isTesting={isTesting}
            onTestStep={() => onTestStep(node.id)}
          />
        )}
      </div>

      <footer className="insp-footer">
        <button
          type="button"
          className="insp-test-btn"
          onClick={() => onTestStep(node.id)}
          disabled={isTesting}
        >
          {isTesting ? (
            <span className="spinner spinner-sm" aria-hidden="true" />
          ) : (
            <FlaskConical size={15} aria-hidden="true" />
          )}
          {isTesting ? 'Running workflow…' : 'Test workflow from start'}
        </button>
        <button
          type="button"
          className="insp-delete"
          onClick={() => onDeleteNode(node.id)}
          title="Delete this node"
        >
          <Trash2 size={14} aria-hidden="true" />
          <span>Delete</span>
        </button>
        <p className="insp-foot-hint">Runs from the start and highlights this step.</p>
      </footer>
    </aside>
  );
}
