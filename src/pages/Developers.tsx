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
import type { ApiKeyCreated, ApiKeyMeta } from '../../shared/types';
import { AppShell } from '../components/AppShell';
import { CopyButton } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { formatRelativeTime } from '../lib/workflow';
import { useAppStore } from '../store/appStore';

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
  return (
    <article className="dev-key-card">
      <span className="dev-key-icon" aria-hidden="true">
        <KeyRound size={17} />
      </span>
      <div className="dev-key-main">
        <div className="dev-key-top">
          <strong>{item.name}</strong>
          <code className="dev-key-prefix">{item.prefix}…</code>
        </div>
        <p className="dev-key-meta">
          Created {formatRelativeTime(item.createdAt)}
          <span aria-hidden="true"> · </span>
          {item.lastUsedAt ? `Last used ${formatRelativeTime(item.lastUsedAt)}` : 'Not used yet'}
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
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [created, setCreated] = useState<ApiKeyCreated | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';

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
    setCreating(true);
    try {
      const result = await api.createApiKey(trimmed);
      setCreated(result);
      setKeys((previous) => [result.meta, ...previous]);
      setName('');
      toast(`API key “${result.meta.name}” created`, 'success');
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
      toast('API key revoked', 'success');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setRemovingId(null);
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
              Build on Terressamation. <em className="hl">No limits.</em>
            </h1>
            <p className="page-lede">
              Create a key, call the REST API, and connect your own apps to every workflow and run. Keys
              work only on this server, and you can revoke them at any time.
            </p>
          </div>
          <div className="page-head-actions">
            <Link to="/guide" className="btn btn-outline">
              Read the guide
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </header>

        <div className="ws-layout dev-layout">
          <section className="ws-main" aria-label="API keys">
            <div className="card dev-create-card">
              <div className="dev-create-head">
                <span className="dev-create-icon" aria-hidden="true">
                  <KeyRound size={18} />
                </span>
                <div>
                  <h2>Create an API key</h2>
                  <p>Use a separate key for each app or script so you can revoke one without breaking the rest.</p>
                </div>
              </div>
              <form className="dev-create-form" onSubmit={(event) => void handleCreate(event)} noValidate>
                <label className="sr-only" htmlFor="api-key-name">
                  Key name
                </label>
                <input
                  id="api-key-name"
                  className="input"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="e.g. CI deploy script"
                  maxLength={80}
                  autoComplete="off"
                />
                <button type="submit" className="btn btn-primary" disabled={creating}>
                  {creating ? (
                    <>
                      <span className="spinner spinner-sm" aria-hidden="true" />
                      Creating…
                    </>
                  ) : (
                    <>
                      <Plus size={16} aria-hidden="true" />
                      Create key
                    </>
                  )}
                </button>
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
                    <p>This is the only time Terressamation shows the full key. Only a hash is kept on disk.</p>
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
                <h2 className="section-title">Active keys</h2>
                <span className="count-badge">{keys.length}</span>
              </div>
              <span className="dev-keys-note">Up to 20 keys</span>
            </div>

            {loading ? (
              <div className="card ws-empty" aria-busy="true">
                <span className="spinner" aria-hidden="true" />
                <p>Loading keys…</p>
              </div>
            ) : loadError ? (
              <div className="card ws-empty" role="alert">
                <AlertCircle size={22} aria-hidden="true" />
                <h3>Could not load API keys</h3>
                <p>{loadError}</p>
              </div>
            ) : keys.length === 0 ? (
              <div className="card ws-empty dev-keys-empty">
                <span className="ws-empty-icon" aria-hidden="true">
                  <LockKeyhole size={22} />
                </span>
                <h3>No API keys yet</h3>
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
                  Public trigger URLs
                </h2>
              </div>
              <p className="dev-section-lede">
                Publish a workflow to make its triggers reachable from other apps or from a browser.
              </p>
              <div className="dev-trigger-grid">
                <article className="dev-trigger-card">
                  <span className="dev-trigger-icon accent-coral" aria-hidden="true">
                    <Webhook size={17} />
                  </span>
                  <h3>Webhook</h3>
                  <code>{origin}/api/webhooks/&lt;path&gt;</code>
                  <p>
                    Send any method and JSON body. Add shared-secret header auth in the trigger settings.
                    Use a Respond to Webhook step for a custom reply.
                  </p>
                </article>
                <article className="dev-trigger-card">
                  <span className="dev-trigger-icon accent-teal" aria-hidden="true">
                    <ClipboardList size={17} />
                  </span>
                  <h3>Form</h3>
                  <code>{origin}/forms/&lt;path&gt;</code>
                  <p>
                    A hosted form page with your fields. Submissions arrive in the workflow as{' '}
                    <code>{'{{ $json.body.field }}'}</code>.
                  </p>
                </article>
                <article className="dev-trigger-card">
                  <span className="dev-trigger-icon accent-iris" aria-hidden="true">
                    <MessagesSquare size={17} />
                  </span>
                  <h3>Chat</h3>
                  <code>{origin}/chat/&lt;path&gt;</code>
                  <p>
                    A clean chat page for any workflow. Messages arrive as <code>{'{{ $json.message }}'}</code>;
                    return <code>reply</code> or <code>text</code> for the answer.
                  </p>
                </article>
              </div>
            </section>
          </section>

          <aside className="ws-side dev-side" aria-label="Quick start">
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
