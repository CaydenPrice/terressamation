import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Braces,
  CheckCircle2,
  ClipboardList,
  Clock3,
  Copy,
  Eye,
  KeyRound,
  LockKeyhole,
  MessagesSquare,
  Plus,
  Send,
  ShieldCheck,
  Terminal,
  Trash2,
  Webhook,
} from 'lucide-react';
import type { ApiKeyCreated, ApiKeyMeta, ApiKeyScope } from '../../shared/types';
import { AppShell } from '../components/AppShell';
import { PrivacyNotice } from '../components/PrivacyNotice';
import { CopyButton } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { BROWSER_EDITION } from '../lib/edition';
import { formatRelativeTime } from '../lib/workflow';
import { useAppStore } from '../store/appStore';

const SCOPE_OPTIONS: { value: ApiKeyScope; label: string; description: string }[] = [
  { value: 'read', label: 'Read', description: 'View workflows, runs, templates, and nodes' },
  { value: 'run', label: 'Run', description: 'Trigger workflows and retry runs' },
  { value: 'write', label: 'Write', description: 'Create, edit, delete, and publish workflows' },
];
const EXPIRY_OPTIONS: { value: string; label: string }[] = [
  { value: 'never', label: 'Never expires' },
  { value: '1', label: '1 day' },
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '365', label: '365 days' },
];

function formatKeyDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function keyIsExpired(item: ApiKeyMeta, nowMs = Date.now()): boolean {
  if (!item.expiresAt) return false;
  const ms = Date.parse(item.expiresAt);
  return Number.isFinite(ms) && ms <= nowMs;
}

const ENDPOINTS: { method: string; path: string; note: string }[] = [
  { method: 'GET', path: '/api/v1/workflows', note: 'List every workflow' },
  { method: 'POST', path: '/api/v1/workflows', note: 'Create from a template or a full workflow object' },
  { method: 'GET', path: '/api/v1/workflows/:id', note: 'Read one workflow with its nodes and links' },
  { method: 'PUT', path: '/api/v1/workflows/:id', note: 'Update name, nodes, links, tags, or settings' },
  { method: 'DELETE', path: '/api/v1/workflows/:id', note: 'Delete a workflow and its runs' },
  { method: 'POST', path: '/api/v1/workflows/:id/activate', note: 'Publish so triggers go live' },
  { method: 'POST', path: '/api/v1/workflows/:id/deactivate', note: 'Move a workflow back to draft' },
  { method: 'POST', path: '/api/v1/workflows/:id/run', note: 'Run now and wait for the execution record' },
  { method: 'GET', path: '/api/v1/executions', note: 'List runs. Filter with status, mode, workflowId, or q' },
  { method: 'GET', path: '/api/v1/executions/:id', note: 'Read step inputs, outputs, and logs' },
  { method: 'POST', path: '/api/v1/executions/:id/retry', note: 'Retry a run with its saved input' },
  { method: 'GET', path: '/api/v1/templates', note: 'List starter blueprints' },
  { method: 'GET', path: '/api/v1/nodes', note: 'List every node type and its fields' },
];

function KeyCard({
  item,
  confirming,
  removing,
  onAskDelete,
  onCancelDelete,
  onDelete,
}: {
  item: ApiKeyMeta;
  confirming: boolean;
  removing: boolean;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onDelete: () => void;
}) {
  const expired = keyIsExpired(item);
  const scopes = item.scopes && item.scopes.length > 0 ? item.scopes : ['read', 'run', 'write'];
  return (
    <article className="dev-key-card">
      <span className="dev-key-icon" aria-hidden="true">
        <KeyRound size={17} />
      </span>
      <div className="dev-key-main">
        <div className="dev-key-top">
          <strong>{item.name}</strong>
          <code className="dev-key-prefix">{item.prefix}…</code>
          {expired && (
            <span
              className="dev-key-prefix"
              style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}
            >
              Expired
            </span>
          )}
        </div>
        <div
          className="dev-key-scopes"
          aria-label={`Scopes: ${scopes.map((scope) => SCOPE_OPTIONS.find((option) => option.value === scope)?.label ?? scope).join(', ')}`}
          style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}
        >
          {scopes.map((scope) => {
            const meta = SCOPE_OPTIONS.find((option) => option.value === scope);
            return (
              <span
                key={scope}
                className="dev-key-prefix"
                title={meta?.description}
                style={{ fontFamily: 'inherit', textTransform: 'uppercase', letterSpacing: '0.04em' }}
              >
                {meta?.label ?? scope}
              </span>
            );
          })}
        </div>
        <p className="dev-key-meta">
          Created {formatRelativeTime(item.createdAt)}
          <span aria-hidden="true"> · </span>
          {item.lastUsedAt ? `Last used ${formatRelativeTime(item.lastUsedAt)}` : 'Not used yet'}
          <span aria-hidden="true"> · </span>
          {item.expiresAt
            ? `${expired ? 'Expired' : 'Expires'} ${formatKeyDate(item.expiresAt)}`
            : 'Never expires'}
        </p>
        {confirming && (
          <div className="dev-key-confirm" role="alert">
            <span>Revoke <strong>{item.name}</strong>? Apps using it will get 401 errors.</span>
            <div className="dev-key-confirm-actions">
              <button type="button" className="btn btn-danger btn-sm" onClick={onDelete} disabled={removing}>
                {removing ? 'Revoking…' : 'Revoke key'}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={onCancelDelete}>
                Keep key
              </button>
            </div>
          </div>
        )}
      </div>
      <button
        type="button"
        className="icon-btn dev-key-delete"
        onClick={onAskDelete}
        aria-label={`Revoke API key ${item.name}`}
        title="Revoke key"
        disabled={confirming || removing}
      >
        <Trash2 size={16} aria-hidden="true" />
      </button>
    </article>
  );
}

export function Developers() {
  const toast = useAppStore((state) => state.toast);
  const [keys, setKeys] = useState<ApiKeyMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<ApiKeyScope[]>(['read', 'run', 'write']);
  const [expiryDays, setExpiryDays] = useState('never');
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [created, setCreated] = useState<ApiKeyCreated | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [consoleKey, setConsoleKey] = useState('');
  const [consoleMethod, setConsoleMethod] = useState<'GET' | 'POST' | 'PUT' | 'DELETE'>('GET');
  const [consolePath, setConsolePath] = useState('/api/v1/workflows');
  const [consoleBody, setConsoleBody] = useState('{}');
  const [consoleBusy, setConsoleBusy] = useState(false);
  const [consoleResult, setConsoleResult] = useState<{ ok: boolean; status: number; body: string } | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const hashBase = typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : origin;

  useEffect(() => {
    let active = true;
    api
      .listApiKeys()
      .then((list) => {
        if (active) setKeys(list);
      })
      .catch((err) => {
        if (active) setLoadError(errorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const sampleKey = created?.key ?? 'trm_your_key_here';
  const curlList = useMemo(
    () => `curl -H "Authorization: Bearer ${sampleKey}" \\\n  ${origin}/api/v1/workflows`,
    [origin, sampleKey],
  );
  const curlRun = useMemo(
    () =>
      `curl -X POST ${origin}/api/v1/workflows/WORKFLOW_ID/run \\\n  -H "Authorization: Bearer ${sampleKey}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"triggerData":{"message":"Hello"}}'`,
    [origin, sampleKey],
  );

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating) return;
    setFormError(null);
    const trimmed = name.trim();
    if (!trimmed) {
      setFormError('Give this key a name so you know where it is used.');
      return;
    }
    if (scopes.length === 0) {
      setFormError('Pick at least one scope: read, run, or write.');
      return;
    }
    setCreating(true);
    try {
      const orderedScopes = SCOPE_OPTIONS.map((option) => option.value).filter((scope) => scopes.includes(scope));
      const result = await api.createApiKey(trimmed, {
        scopes: orderedScopes,
        expiresInDays: expiryDays === 'never' ? null : Number(expiryDays),
      });
      setCreated(result);
      setConsoleKey(result.key);
      setConsoleResult(null);
      setKeys((previous) => [result.meta, ...previous]);
      setName('');
      setScopes(['read', 'run', 'write']);
      setExpiryDays('never');
      toast(`Secret “${result.meta.name}” created`, 'success');
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(id: string) {
    if (removingId) return;
    setRemovingId(id);
    try {
      await api.deleteApiKey(id);
      setKeys((previous) => previous.filter((item) => item.id !== id));
      if (created?.meta.id === id) setCreated(null);
      setConfirmId(null);
      toast('Secret revoked', 'success');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setRemovingId(null);
    }
  }

  async function handleConsoleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (consoleBusy) return;
    const key = consoleKey.trim();
    if (!key) {
      setConsoleResult({ ok: false, status: 0, body: 'Paste a secret first. Create one above and copy it.' });
      return;
    }
    let parsedBody: unknown;
    if (consoleMethod !== 'GET' && consoleBody.trim()) {
      try {
        parsedBody = JSON.parse(consoleBody);
      } catch {
        setConsoleResult({ ok: false, status: 0, body: 'The request body must be valid JSON.' });
        return;
      }
    }
    const rawPath = consolePath.trim();
    const path = rawPath.startsWith('/api/v1') ? rawPath : `/api/v1/${rawPath.replace(/^\/+/, '')}`;
    setConsoleBusy(true);
    setConsoleResult(null);
    try {
      if (BROWSER_EDITION) {
        const { browserRequest } = await import('../lib/browser/backend');
        const data = await browserRequest(consoleMethod, path, parsedBody, {
          headers: { Authorization: `Bearer ${key}` },
        });
        setConsoleResult({ ok: true, status: 200, body: JSON.stringify(data, null, 2) });
      } else {
        const response = await fetch(path, {
          method: consoleMethod,
          headers: {
            Authorization: `Bearer ${key}`,
            ...(parsedBody !== undefined ? { 'Content-Type': 'application/json' } : {}),
          },
          ...(parsedBody !== undefined ? { body: JSON.stringify(parsedBody) } : {}),
        });
        const text = await response.text();
        let body = text;
        try {
          body = JSON.stringify(JSON.parse(text), null, 2);
        } catch {
          // Plain text response: show it as-is.
        }
        setConsoleResult({ ok: response.ok, status: response.status, body });
      }
    } catch (err) {
      const status =
        typeof (err as { status?: unknown })?.status === 'number' ? (err as { status: number }).status : 0;
      setConsoleResult({ ok: false, status, body: errorMessage(err) });
    } finally {
      setConsoleBusy(false);
    }
  }

  return (
    <AppShell active="developers">
      <div className="page ws-page dev-page">
        <header className="page-head ws-head">
          <div className="page-head-copy">
            <p className="eyebrow">
              <Braces size={14} aria-hidden="true" />
              Developers
            </p>
            <h1 className="display">
              {BROWSER_EDITION ? (
                <>
                  Build on Terressamation. <em className="hl">Local demo.</em>
                </>
              ) : (
                <>
                  Build on Terressamation. <em className="hl">No limits.</em>
                </>
              )}
            </h1>
            <p className="page-lede">
              {BROWSER_EDITION
                ? 'Create local secrets (API keys) and try them with the in-browser API console below. Secrets are stored as SHA-256 hashes in this browser, shown once, and never sent to GitHub or any server. For external apps and real HTTP API keys, run the server edition.'
                : 'Create a secret, call the REST API, and connect your own apps to every workflow and run. Secrets work only on this server, and you can revoke them at any time.'}
            </p>
          </div>
          <div className="page-head-actions">
            <Link to="/guide" className="btn btn-outline">
              Read the guide
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </header>

        <PrivacyNotice />

        <div className="ws-layout dev-layout">
          <section className="ws-main" aria-label="Secrets">
            <div className="card dev-create-card">
              <div className="dev-create-head">
                <span className="dev-create-icon" aria-hidden="true">
                  <KeyRound size={18} />
                </span>
                <div>
                  <h2>Create a secret</h2>
                  <p>Use a separate key for each app or script so you can revoke one without breaking the rest.</p>
                </div>
              </div>
              <form
                className="dev-create-form"
                onSubmit={(event) => void handleCreate(event)}
                noValidate
                style={{ flexDirection: 'column', alignItems: 'stretch', gap: 12 }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                    <label className="field-help" htmlFor="api-key-name" style={{ display: 'block', marginBottom: 4 }}>
                      Secret name
                    </label>
                    <input
                      id="api-key-name"
                      className="input"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      placeholder="e.g. CI deploy script"
                      maxLength={60}
                      autoComplete="off"
                    />
                  </div>
                  <div style={{ flex: '0 1 170px', minWidth: 0 }}>
                    <label className="field-help" htmlFor="api-key-expiry" style={{ display: 'block', marginBottom: 4 }}>
                      Expiry
                    </label>
                    <select
                      id="api-key-expiry"
                      className="select"
                      value={expiryDays}
                      onChange={(event) => setExpiryDays(event.target.value)}
                    >
                      {EXPIRY_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <fieldset style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
                  <legend className="field-help" style={{ padding: 0, marginBottom: 4 }}>
                    Scopes
                  </legend>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 18px' }}>
                    {SCOPE_OPTIONS.map((option) => {
                      const checked = scopes.includes(option.value);
                      return (
                        <label
                          key={option.value}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}
                          title={option.description}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setScopes((previous) =>
                                checked ? previous.filter((scope) => scope !== option.value) : [...previous, option.value],
                              )
                            }
                          />
                          <span>
                            {option.label}{' '}
                            <span className="field-help">— {option.description}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  <p className="field-help" style={{ marginTop: 6, marginBottom: 0 }}>
                    Each key can only do what its scopes allow. A key that expires stops working after its expiry date.
                  </p>
                </fieldset>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button type="submit" className="btn btn-primary" disabled={creating}>
                    {creating ? (
                      <>
                        <span className="spinner spinner-sm" aria-hidden="true" />
                        Creating…
                      </>
                    ) : (
                      <>
                        <Plus size={16} aria-hidden="true" />
                        Create secret
                      </>
                    )}
                  </button>
                </div>
              </form>
              {formError && (
                <div className="form-error" role="alert">
                  <AlertCircle size={15} aria-hidden="true" />
                  <span>{formError}</span>
                </div>
              )}
            </div>

            {created && (
              <div className="dev-reveal" role="status" aria-live="polite">
                <div className="dev-reveal-head">
                  <span className="dev-reveal-icon" aria-hidden="true">
                    <Eye size={16} />
                  </span>
                  <div>
                    <strong>Copy your key now</strong>
                    <p>
                      This is the only time Terressamation shows the full key. Only a hash is kept{' '}
                      {BROWSER_EDITION ? 'in this browser' : 'on disk'}.
                    </p>
                  </div>
                </div>
                <div className="dev-reveal-key">
                  <code>{created.key}</code>
                  <CopyButton text={created.key} label="Copy key" copiedLabel="Copied" />
                </div>
                <button type="button" className="dev-reveal-dismiss" onClick={() => setCreated(null)}>
                  I saved it — hide the key
                </button>
              </div>
            )}

            <div className="section-row dev-keys-row">
              <div className="section-heading">
                <h2 className="section-title">Secrets</h2>
                <span className="count-badge">{keys.length}</span>
              </div>
              <span className="dev-keys-note">Up to 20 secrets</span>
            </div>

            {loading ? (
              <div className="card ws-empty" aria-busy="true">
                <span className="spinner" aria-hidden="true" />
                <p>Loading secrets…</p>
              </div>
            ) : loadError ? (
              <div className="card ws-empty" role="alert">
                <AlertCircle size={22} aria-hidden="true" />
                <h3>Could not load secrets</h3>
                <p>{loadError}</p>
              </div>
            ) : keys.length === 0 ? (
              <div className="card ws-empty dev-keys-empty">
                <span className="ws-empty-icon" aria-hidden="true">
                  <LockKeyhole size={22} />
                </span>
                <h3>No secrets yet</h3>
                <p>Create one above. Then send it as a Bearer token or in an X-API-Key header to /api/v1.</p>
              </div>
            ) : (
              <div className="dev-key-list">
                {keys.map((item) => (
                  <KeyCard
                    key={item.id}
                    item={item}
                    confirming={confirmId === item.id}
                    removing={removingId === item.id}
                    onAskDelete={() => setConfirmId(item.id)}
                    onCancelDelete={() => setConfirmId(null)}
                    onDelete={() => void handleDelete(item.id)}
                  />
                ))}
              </div>
            )}

            {BROWSER_EDITION && (
              <div className="dev-console" role="region" aria-labelledby="dev-console-title">
                <div className="dev-console-head">
                  <span className="dev-key-icon" aria-hidden="true">
                    <Terminal size={17} />
                  </span>
                  <div>
                    <h3 id="dev-console-title">Try it locally</h3>
                    <p>
                      Send a request to the in-browser API with a local key. Everything runs in this browser
                      and stays here. No request leaves this device.
                    </p>
                  </div>
                </div>
                <form className="dev-console-form" onSubmit={(event) => void handleConsoleSubmit(event)} noValidate>
                  <div className="dev-console-field">
                    <label htmlFor="dev-console-key">Secret</label>
                    <input
                      id="dev-console-key"
                      className="input mono"
                      type="password"
                      value={consoleKey}
                      onChange={(event) => setConsoleKey(event.target.value)}
                      placeholder="trm_… paste a local key"
                      autoComplete="off"
                      spellCheck={false}
                    />
                  </div>
                  <div className="dev-console-row">
                    <div className="dev-console-field">
                      <label htmlFor="dev-console-method">Method</label>
                      <select
                        id="dev-console-method"
                        value={consoleMethod}
                        onChange={(event) =>
                          setConsoleMethod(event.target.value as 'GET' | 'POST' | 'PUT' | 'DELETE')
                        }
                      >
                        {['GET', 'POST', 'PUT', 'DELETE'].map((method) => (
                          <option key={method} value={method}>
                            {method}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="dev-console-field">
                      <label htmlFor="dev-console-path">Path</label>
                      <input
                        id="dev-console-path"
                        className="mono"
                        value={consolePath}
                        onChange={(event) => setConsolePath(event.target.value)}
                        placeholder="/api/v1/workflows"
                        spellCheck={false}
                      />
                    </div>
                  </div>
                  {consoleMethod !== 'GET' && (
                    <div className="dev-console-field">
                      <label htmlFor="dev-console-body">JSON body</label>
                      <textarea
                        id="dev-console-body"
                        rows={4}
                        value={consoleBody}
                        onChange={(event) => setConsoleBody(event.target.value)}
                        spellCheck={false}
                      />
                    </div>
                  )}
                  <div className="dev-console-actions">
                    <button type="submit" className="btn btn-primary" disabled={consoleBusy}>
                      {consoleBusy ? (
                        <>
                          <span className="spinner spinner-sm" aria-hidden="true" />
                          Sending…
                        </>
                      ) : (
                        <>
                          <Send size={15} aria-hidden="true" />
                          Send local request
                        </>
                      )}
                    </button>
                    <span className="dev-console-hint">
                      Try <code>GET /api/v1/workflows</code>, or{' '}
                      <code>POST /api/v1/workflows/&lt;id&gt;/run</code> with {'{"triggerData":{}}'}.
                    </span>
                  </div>
                </form>
                {consoleResult && (
                  <div
                    className={`dev-console-result ${consoleResult.ok ? 'is-ok' : 'is-error'}`}
                    role="status"
                    aria-live="polite"
                  >
                    <div className="dev-console-result-head">
                      <span>Response</span>
                      <span className={`dev-console-status ${consoleResult.ok ? 'is-ok' : 'is-error'}`}>
                        {consoleResult.ok ? 'OK' : 'Error'}
                        {consoleResult.status ? ` · HTTP ${consoleResult.status}` : ''}
                      </span>
                    </div>
                    <pre>{consoleResult.body}</pre>
                  </div>
                )}
              </div>
            )}

            <section className="dev-section" aria-labelledby="dev-endpoints">
              <div className="section-heading">
                <h2 className="section-title" id="dev-endpoints">
                  REST API v1
                </h2>
                <span className="count-badge">{ENDPOINTS.length}</span>
              </div>
              <p className="dev-section-lede">
                Send your key in <code className="ws-inline-code">Authorization: Bearer &lt;key&gt;</code> or{' '}
                <code className="ws-inline-code">X-API-Key: &lt;key&gt;</code>. Every response is JSON.
                {BROWSER_EDITION
                  ? ' In the browser edition, try the workflow paths from the local API console above with a local key. The full REST API runs on the server edition.'
                  : ''}
              </p>
              <div className="dev-table-wrap">
                <table className="dev-endpoint-table">
                  <thead>
                    <tr>
                      <th scope="col">Method</th>
                      <th scope="col">Path</th>
                      <th scope="col">What it does</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ENDPOINTS.map((endpoint) => (
                      <tr key={`${endpoint.method}-${endpoint.path}`}>
                        <td>
                          <span className={`dev-method is-${endpoint.method.toLowerCase()}`}>{endpoint.method}</span>
                        </td>
                        <td>
                          <code>{endpoint.path}</code>
                        </td>
                        <td>{endpoint.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="dev-section" aria-labelledby="dev-public">
              <div className="section-heading">
                <h2 className="section-title" id="dev-public">
                  {BROWSER_EDITION ? 'Local trigger links' : 'Public trigger URLs'}
                </h2>
              </div>
              <p className="dev-section-lede">
                {BROWSER_EDITION
                  ? 'In the browser edition, triggers work on this device in this browser: webhooks run through the local webhook tester, and forms and chat open from local links. Public URLs for other people need the server edition.'
                  : 'Publish a workflow to make its triggers reachable from other apps or from a browser.'}
              </p>
              <div className="dev-trigger-grid">
                <article className="dev-trigger-card">
                  <span className="dev-trigger-icon accent-coral" aria-hidden="true">
                    <Webhook size={17} />
                  </span>
                  <h3>Webhook</h3>
                  <code>
                    {BROWSER_EDITION ? 'Local tester: #/webhooks/<path>' : `${origin}/api/webhooks/<path>`}
                  </code>
                  <p>
                    {BROWSER_EDITION
                      ? 'Open the local webhook tester from the Webhook trigger settings or the link above. It runs the workflow inside this browser.'
                      : 'Send any method and JSON body. Add shared-secret header auth in the trigger settings. Use a Respond to Webhook step for a custom reply.'}
                  </p>
                </article>
                <article className="dev-trigger-card">
                  <span className="dev-trigger-icon accent-teal" aria-hidden="true">
                    <ClipboardList size={17} />
                  </span>
                  <h3>Form</h3>
                  <code>{BROWSER_EDITION ? `${hashBase}#/forms/<path>` : `${origin}/forms/<path>`}</code>
                  <p>
                    {BROWSER_EDITION ? 'A local form page that runs in this browser only. ' : 'A hosted form page with your fields. '}
                    Submissions arrive in the workflow as{' '}
                    <code>{'{{ $json.body.field }}'}</code>.
                  </p>
                </article>
                <article className="dev-trigger-card">
                  <span className="dev-trigger-icon accent-iris" aria-hidden="true">
                    <MessagesSquare size={17} />
                  </span>
                  <h3>Chat</h3>
                  <code>{BROWSER_EDITION ? `${hashBase}#/chat/<path>` : `${origin}/chat/<path>`}</code>
                  <p>
                    {BROWSER_EDITION ? 'A local chat page that runs in this browser only. ' : 'A clean chat page for any workflow. '}
                    Messages arrive as <code>{'{{ $json.message }}'}</code>; return <code>reply</code> or{' '}
                    <code>text</code> for the answer.
                  </p>
                </article>
              </div>
            </section>
          </section>

          <aside className="ws-side dev-side" aria-label="Quick start">
            {!BROWSER_EDITION ? (
              <div className="card dev-curl-card">
                <p className="eyebrow">
                  <Terminal size={14} aria-hidden="true" />
                  Quick start
                </p>
                <h2 className="ws-form-title">Your first call</h2>
                <p className="dev-curl-lede">List all workflows with one request.</p>
                <div className="cmd-block dev-cmd">
                  <div className="cmd-head">
                    <span className="cmd-label">
                      <Terminal size={12} aria-hidden="true" />
                      cURL
                    </span>
                    <CopyButton text={curlList} compact label="Copy command" />
                  </div>
                  <code className="cmd-code">{curlList}</code>
                </div>

                <p className="dev-curl-lede">Run a workflow with your own data.</p>
                <div className="cmd-block dev-cmd">
                  <div className="cmd-head">
                    <span className="cmd-label">
                      <Send size={12} aria-hidden="true" />
                      Run now
                    </span>
                    <CopyButton text={curlRun} compact label="Copy command" />
                  </div>
                  <code className="cmd-code">{curlRun}</code>
                </div>

                <div className="dev-security-list">
                  <p>
                    <ShieldCheck size={15} aria-hidden="true" />
                    Keys are stored as SHA-256 hashes, never as plain text.
                  </p>
                  <p>
                    <Clock3 size={15} aria-hidden="true" />
                    API calls show up in Runs like any other execution.
                  </p>
                  <p>
                    <CheckCircle2 size={15} aria-hidden="true" />
                    The management UI on this machine stays open for local use.
                  </p>
                </div>
              </div>
            ) : (
              <div className="card dev-curl-card">
                <p className="eyebrow">
                  <Terminal size={14} aria-hidden="true" />
                  Local demo
                </p>
                <h2 className="ws-form-title">How local keys work</h2>
                <p className="dev-curl-lede">
                  Local keys work with the in-browser API and the local API console above. They do not work as
                  remote HTTP keys on this static site.
                </p>
                <div className="dev-security-list">
                  <p>
                    <ShieldCheck size={15} aria-hidden="true" />
                    Keys are stored as SHA-256 hashes in this browser, never as plain text, and never sent to
                    GitHub or any server.
                  </p>
                  <p>
                    <Clock3 size={15} aria-hidden="true" />
                    Local API calls show up in Runs like any other execution.
                  </p>
                  <p>
                    <CheckCircle2 size={15} aria-hidden="true" />
                    For remote HTTP endpoints and keys for other apps, run the server edition.
                  </p>
                </div>
              </div>
            )}

            <div className="card ws-tip-card">
              <span className="ws-tip-icon" aria-hidden="true">
                <Copy size={17} />
              </span>
              <h3>More detail</h3>
              <p className="ws-tip-copy">
                Endpoint examples, field notes, and limits live in the project docs and the in-app guide.
              </p>
              <Link to="/guide" className="section-link">
                Open the guide
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>
          </aside>
        </div>
      </div>
    </AppShell>
  );
}
