import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  Plug,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';
import type { ApiKeyMeta, ApiKeyScope, CredentialMeta, CredentialType } from '../../shared/types';
import { AppShell } from '../components/AppShell';
import { Modal } from '../components/Modal';
import { PrivacyNotice } from '../components/PrivacyNotice';
import { CopyButton } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { BROWSER_EDITION } from '../lib/edition';
import { formatRelativeTime } from '../lib/workflow';
import { useAppStore, type CredentialInput } from '../store/appStore';
import '../styles/connections-keys.css';

const KEY_SCOPE_ORDER: readonly ApiKeyScope[] = ['read', 'run', 'write'];
const KEY_SCOPE_LABELS: Record<ApiKeyScope, string> = { read: 'Read', run: 'Run', write: 'Write' };

/** Treat legacy keys with no stored scopes as full-access keys, like Developers does. */
export function normalizeKeyScopes(scopes: unknown): ApiKeyScope[] {
  const raw = Array.isArray(scopes) ? scopes : [];
  const picked = KEY_SCOPE_ORDER.filter((scope) => raw.includes(scope));
  return picked.length > 0 ? picked : [...KEY_SCOPE_ORDER];
}

export function keyScopeLabels(scopes: unknown): string[] {
  return normalizeKeyScopes(scopes).map((scope) => KEY_SCOPE_LABELS[scope]);
}

export function apiKeyIsExpired(item: Pick<ApiKeyMeta, 'expiresAt'>, nowMs = Date.now()): boolean {
  if (!item.expiresAt) return false;
  const ms = Date.parse(item.expiresAt);
  return Number.isFinite(ms) && ms <= nowMs;
}

export function formatApiKeyDate(iso: string | null | undefined): string {
  if (!iso) return 'Unknown';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatApiKeySummary(keys: Pick<ApiKeyMeta, 'expiresAt'>[], nowMs = Date.now()): string {
  const expired = keys.filter((key) => apiKeyIsExpired(key, nowMs)).length;
  const active = keys.length - expired;
  const activeLabel = `${active} active ${active === 1 ? 'key' : 'keys'}`;
  return expired > 0 ? `${activeLabel} · ${expired} expired` : activeLabel;
}

export function sortApiKeys(keys: ApiKeyMeta[]): ApiKeyMeta[] {
  return [...keys].sort((a, b) => {
    const aMs = Date.parse(a.createdAt);
    const bMs = Date.parse(b.createdAt);
    const aValid = Number.isFinite(aMs);
    const bValid = Number.isFinite(bMs);
    if (aValid && bValid && aMs !== bMs) return bMs - aMs;
    if (aValid !== bValid) return aValid ? -1 : 1;
    return (a.name || '').localeCompare(b.name || '');
  });
}

function normalizeApiKeyList(raw: unknown): ApiKeyMeta[] {
  if (!Array.isArray(raw)) return [];
  const keys = raw.filter((item): item is ApiKeyMeta => {
    if (!item || typeof item !== 'object') return false;
    const record = item as Partial<ApiKeyMeta>;
    return typeof record.id === 'string' && typeof record.name === 'string';
  });
  return sortApiKeys(keys);
}

function ApiKeySkeletons() {
  return (
    <div className="ck-skeletons" aria-hidden="true">
      {[0, 1].map((i) => (
        <div className="ck-skeleton-row" key={i}>
          <span className="skeleton" style={{ width: 30, height: 30, borderRadius: 9, flex: 'none' }} />
          <div className="ck-skeleton-lines">
            <span className="skeleton" style={{ width: '42%', height: 12 }} />
            <span className="skeleton" style={{ width: '64%', height: 9 }} />
          </div>
          <span className="skeleton" style={{ width: 58, height: 20, borderRadius: 999 }} />
        </div>
      ))}
    </div>
  );
}

function ApiKeyList() {
  const [keys, setKeys] = useState<ApiKeyMeta[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  const loadKeys = async () => {
    setLoading(true);
    setError(null);
    try {
      const next = normalizeApiKeyList(await api.listApiKeys());
      if (!mountedRef.current) return;
      setKeys(next);
      setLoaded(true);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(errorMessage(err));
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    void loadKeys();
    return () => {
      mountedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const firstLoad = loading && !loaded;
  const expiredCount = keys.filter((key) => apiKeyIsExpired(key)).length;

  return (
    <section className="ck-section" aria-labelledby="ck-heading" aria-busy={loading}>
      <div className="section-row ck-head">
        <div className="ck-head-copy">
          <div className="section-heading">
            <h2 className="section-title" id="ck-heading">
              Secrets
            </h2>
            <span className="count-badge" aria-label={`${keys.length} ${keys.length === 1 ? 'secret' : 'secrets'}`}>
              {keys.length}
            </span>
          </div>
          <p className="ck-lede">
            {BROWSER_EDITION
              ? 'Secrets for the local REST API, saved in this browser on this device. Other browsers and devices cannot see them.'
              : 'Secrets for this server\'s REST API. Only someone with studio access to this server can list or manage them.'}
          </p>
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={() => void loadKeys()}
          disabled={loading}
          aria-label="Refresh secrets"
          title="Refresh secrets"
        >
          <RefreshCw size={16} className={loading ? 'spin' : ''} aria-hidden="true" />
        </button>
      </div>

      {error && (!loaded || keys.length === 0) ? (
        <div className="ck-error" role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <div className="ck-error-copy">
            <strong>Could not load secrets.</strong>
            <p>{error}</p>
          </div>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => void loadKeys()} disabled={loading}>
            <RefreshCw size={14} aria-hidden="true" />
            Try again
          </button>
        </div>
      ) : firstLoad ? (
        <>
          <span className="sr-only" role="status">
            Loading secrets…
          </span>
          <ApiKeySkeletons />
        </>
      ) : (
        <>
          {error && (
            <div className="ck-inline-error" role="alert">
              <AlertCircle size={15} aria-hidden="true" />
              <span>Could not refresh secrets. {error}</span>
              <button type="button" className="ck-link-btn" onClick={() => void loadKeys()} disabled={loading}>
                Try again
              </button>
            </div>
          )}

          {keys.length === 0 ? (
            <div className="ck-empty">
              <span className="ck-empty-icon" aria-hidden="true">
                <KeyRound size={20} />
              </span>
              <div>
                <h3>No secrets yet</h3>
                <p>
                  {BROWSER_EDITION
                    ? 'REST secrets stay in this browser on this device. Other browsers and devices cannot see or use them. Create a secret in Developers to call the local API.'
                    : 'Secrets created for this server show here with their scopes and expiry. Create a secret in Developers to call the REST API.'}
                </p>
              </div>
            </div>
          ) : (
            <>
              {expiredCount > 0 && (
                <p className="ck-expired-note">
                  {expiredCount === 1 ? '1 expired key is listed below.' : `${expiredCount} expired keys are listed below.`}{' '}
                  Expired keys no longer work; revoke them in Developers when you no longer need them.
                </p>
              )}
              <ul className="ck-list" aria-label="Secrets on this page">
                {keys.map((item) => {
                  const expired = apiKeyIsExpired(item);
                  const scopes = normalizeKeyScopes(item.scopes);
                  const labels = scopes.map((scope) => KEY_SCOPE_LABELS[scope]);
                  const name = item.name || 'Unnamed key';
                  return (
                    <li className={`ck-item${expired ? ' is-expired' : ''}`} key={item.id}>
                      <div className="ck-item-main">
                        <div className="ck-item-title-row">
                          <span className="ck-item-icon" aria-hidden="true">
                            <KeyRound size={16} />
                          </span>
                          <h3 className="ck-item-name" title={name}>
                            {name}
                          </h3>
                          {item.prefix ? (
                            <code
                              className="ck-prefix"
                              title="Key prefix. The full key is shown only when you create it."
                            >
                              {item.prefix}…
                            </code>
                          ) : null}
                          <span className={`ck-status ${expired ? 'is-expired' : 'is-active'}`}>
                            {expired ? 'Expired' : 'Active'}
                          </span>
                        </div>
                        <div className="ck-scopes" role="group" aria-label={`Scopes: ${labels.join(', ')}`}>
                          {scopes.map((scope) => (
                            <span className="ck-scope" key={scope}>
                              {KEY_SCOPE_LABELS[scope]}
                            </span>
                          ))}
                        </div>
                      </div>
                      <dl className="ck-meta">
                        <div className="ck-meta-pair">
                          <dt>Created</dt>
                          <dd>
                            {item.createdAt ? (
                              <time dateTime={item.createdAt}>{formatApiKeyDate(item.createdAt)}</time>
                            ) : (
                              'Unknown'
                            )}
                          </dd>
                        </div>
                        <div className="ck-meta-pair">
                          <dt>Last used</dt>
                          <dd>
                            {item.lastUsedAt ? (
                              <time dateTime={item.lastUsedAt}>{formatApiKeyDate(item.lastUsedAt)}</time>
                            ) : (
                              'Not used yet'
                            )}
                          </dd>
                        </div>
                        <div className="ck-meta-pair">
                          <dt>Expiry</dt>
                          <dd>
                            {item.expiresAt ? (
                              <>
                                {expired ? 'Expired ' : 'Expires '}
                                <time dateTime={item.expiresAt}>{formatApiKeyDate(item.expiresAt)}</time>
                              </>
                            ) : (
                              'Never expires'
                            )}
                          </dd>
                        </div>
                      </dl>
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          <div className="ck-foot">
            <p className="ck-foot-note">
              {keys.length > 0 ? `${formatApiKeySummary(keys)}. ` : ''}
              Only secret metadata is listed. A full secret is shown once, when you create it.
            </p>
            <Link to="/developers" className="btn btn-outline btn-sm">
              Manage secrets in Developers
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </>
      )}
    </section>
  );
}

type IconComponent = typeof Cpu;

interface KindMeta {
  type: CredentialType;
  label: string;
  kicker: string;
  badge: string;
  description: string;
  icon: IconComponent;
  tone: 'teal' | 'iris' | 'amber';
  defaultName: string;
}

const KINDS: KindMeta[] = [
  {
    type: 'ai-ollama',
    label: 'Ollama',
    kicker: 'Free · local',
    badge: 'Local AI',
    description: 'Run open models on this machine. No API key, no usage bill, and your prompts stay at home.',
    icon: Cpu,
    tone: 'teal',
    defaultName: 'Ollama (local)',
  },
  {
    type: 'ai-openai',
    label: 'OpenAI-compatible',
    kicker: 'API key',
    badge: 'API key',
    description: 'Connect OpenAI, Groq, OpenRouter, Together, or any endpoint that speaks the OpenAI chat format.',
    icon: Sparkles,
    tone: 'iris',
    defaultName: 'OpenAI-compatible',
  },
  {
    type: 'http',
    label: 'HTTP headers',
    kicker: 'Header auth',
    badge: 'Header auth',
    description: 'Store reusable headers for HTTP Request nodes. Send them without pasting tokens into each workflow.',
    icon: KeyRound,
    tone: 'amber',
    defaultName: 'HTTP headers',
  },
];

const KIND_MAP = Object.fromEntries(KINDS.map((kind) => [kind.type, kind])) as Record<CredentialType, KindMeta>;

function CommandBlock({ label, command }: { label: string; command: string }) {
  return (
    <div className="cmd-block">
      <div className="cmd-head">
        <span className="cmd-label">
          <Terminal size={12} aria-hidden="true" />
          {label}
        </span>
        <CopyButton text={command} compact label={`Copy ${label.toLowerCase()} command`} />
      </div>
      <code className="cmd-code">{command}</code>
    </div>
  );
}

function ConnectionSkeletons() {
  return (
    <div className="conn-list" aria-hidden="true">
      {[0, 1].map((i) => (
        <div className="cred-card cred-card-skeleton" key={i}>
          <span className="skeleton" style={{ width: 44, height: 44, borderRadius: 14 }} />
          <div style={{ flex: 1 }}>
            <span className="skeleton" style={{ width: '38%', height: 14, marginBottom: 10 }} />
            <span className="skeleton" style={{ width: '58%', height: 10, marginBottom: 8 }} />
            <span className="skeleton" style={{ width: '26%', height: 9 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

interface CredentialCardProps {
  credential: CredentialMeta;
  testing: boolean;
  result?: { ok: boolean; message: string };
  confirming: boolean;
  removing: boolean;
  testDisabled: boolean;
  onTest: () => void;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onDelete: () => void;
}

function CredentialCard({
  credential,
  testing,
  result,
  confirming,
  removing,
  testDisabled,
  onTest,
  onAskDelete,
  onCancelDelete,
  onDelete,
}: CredentialCardProps) {
  const meta = KIND_MAP[credential.type];
  const Icon = meta.icon;
  const TestIcon = Sparkles;

  return (
    <article className="cred-card">
      <span className={`cred-icon tone-${meta.tone}`} aria-hidden="true">
        <Icon size={20} />
      </span>

      <div className="cred-main">
        <div className="cred-top">
          <h3 className="cred-name">{credential.name}</h3>
          <span className="chip chip-outline">{meta.badge}</span>
        </div>
        <p className="cred-type">
          {meta.label} <span className="cred-sep" aria-hidden="true">·</span>{' '}
          <span className="mono cred-hint">{credential.hint}</span>
        </p>
        <p className="cred-added">Added {formatRelativeTime(credential.createdAt)}</p>

        {result && (
          <div className={`cred-test-result ${result.ok ? 'is-ok' : 'is-fail'}`} role="status">
            {result.ok ? (
              <CheckCircle2 size={15} aria-hidden="true" />
            ) : (
              <AlertCircle size={15} aria-hidden="true" />
            )}
            <span>{result.message}</span>
          </div>
        )}

        {confirming && (
          <div className="cred-confirm" role="alert">
            <span>
              Remove <strong>{credential.name}</strong>? Workflows that use it will need another connection.
            </span>
            <div className="cred-confirm-actions">
              <button type="button" className="btn btn-danger btn-sm" onClick={onDelete} disabled={removing}>
                {removing ? (
                  <>
                    <span className="spinner spinner-sm" aria-hidden="true" />
                    Removing…
                  </>
                ) : (
                  'Remove'
                )}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={onCancelDelete} disabled={removing}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="cred-actions">
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={onTest}
          disabled={testing || testDisabled || removing}
        >
          {testing ? (
            <>
              <span className="spinner spinner-sm" aria-hidden="true" />
              Testing…
            </>
          ) : (
            <>
              <TestIcon size={14} aria-hidden="true" />
              Test
            </>
          )}
        </button>
        <button
          type="button"
          className="icon-btn cred-delete"
          onClick={onAskDelete}
          aria-label={`Remove connection ${credential.name}`}
          title="Remove connection"
          disabled={removing || confirming}
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}

export function Connections() {
  const credentials = useAppStore((state) => state.credentials);
  const credentialsLoaded = useAppStore((state) => state.credentialsLoaded);
  const credentialsLoading = useAppStore((state) => state.credentialsLoading);
  const loadCredentials = useAppStore((state) => state.loadCredentials);
  const addCredential = useAppStore((state) => state.addCredential);
  const removeCredential = useAppStore((state) => state.removeCredential);
  const toast = useAppStore((state) => state.toast);

  const [modalOpen, setModalOpen] = useState(false);
  const [formType, setFormType] = useState<CredentialType>('ai-ollama');
  const [name, setName] = useState(KIND_MAP['ai-ollama'].defaultName);
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [headersJson, setHeadersJson] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadAttempted, setLoadAttempted] = useState(false);

  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; message: string }>>({});
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    void loadCredentials().finally(() => {
      if (mounted) setLoadAttempted(true);
    });
    return () => {
      mounted = false;
    };
  }, [loadCredentials]);

  const openModal = (type: CredentialType = 'ai-ollama') => {
    setFormType(type);
    setName(KIND_MAP[type].defaultName);
    setBaseUrl('');
    setApiKey('');
    setShowKey(false);
    setHeadersJson('');
    setFormError(null);
    setSaving(false);
    setModalOpen(true);
  };

  const closeModal = () => {
    if (saving) return;
    setModalOpen(false);
    setFormError(null);
  };

  const selectType = (next: CredentialType) => {
    if (next === formType) return;
    if (!name.trim() || name === KIND_MAP[formType].defaultName) {
      setName(KIND_MAP[next].defaultName);
    }
    setFormType(next);
    setFormError(null);
    setShowKey(false);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setFormError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('Give this connection a name.');
      return;
    }

    const trimmedBase = baseUrl.trim().replace(/\/+$/, '');
    if (trimmedBase && !/^https?:\/\//i.test(trimmedBase)) {
      setFormError('Base URL must start with http:// or https://.');
      return;
    }

    let input: CredentialInput;

    if (formType === 'ai-ollama') {
      input = {
        name: trimmedName,
        type: 'ai-ollama',
        data: trimmedBase ? { baseUrl: trimmedBase } : {},
      };
    } else if (formType === 'ai-openai') {
      const trimmedKey = apiKey.trim();
      if (!trimmedKey) {
        setFormError('Add an API key for this connection.');
        return;
      }
      input = {
        name: trimmedName,
        type: 'ai-openai',
        data: trimmedBase ? { apiKey: trimmedKey, baseUrl: trimmedBase } : { apiKey: trimmedKey },
      };
    } else {
      let parsed: unknown;
      try {
        parsed = JSON.parse(headersJson.trim() || '{}');
      } catch {
        setFormError('Headers must be valid JSON, like {"Authorization": "Bearer your-token"}.');
        return;
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setFormError('Headers must be a JSON object of names and text values.');
        return;
      }
      const entries = Object.entries(parsed as Record<string, unknown>);
      if (entries.length === 0) {
        setFormError('Add at least one header.');
        return;
      }
      const headers: Record<string, string> = {};
      for (const [key, value] of entries) {
        if (!key.trim()) {
          setFormError('Header names cannot be empty.');
          return;
        }
        if (typeof value !== 'string') {
          setFormError(`Header "${key}" must have a text value.`);
          return;
        }
        headers[key.trim()] = value;
      }
      input = { name: trimmedName, type: 'http', data: { headers } };
    }

    setSaving(true);
    const created = await addCredential(input);
    setSaving(false);

    if (created) {
      toast(`Connection “${created.name}” saved`, 'success');
      setModalOpen(false);
    } else {
      setFormError('Could not save this connection. Check the fields and try again.');
    }
  };

  const handleTest = async (credential: CredentialMeta) => {
    if (testingId) return;
    setTestingId(credential.id);
    setTestResults((previous) => {
      const next = { ...previous };
      delete next[credential.id];
      return next;
    });
    try {
      const result = await api.testCredential(credential.id);
      setTestResults((previous) => ({ ...previous, [credential.id]: result }));
    } catch (err) {
      setTestResults((previous) => ({
        ...previous,
        [credential.id]: { ok: false, message: errorMessage(err) },
      }));
    } finally {
      setTestingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (removingId) return;
    setRemovingId(id);
    const ok = await removeCredential(id);
    setRemovingId(null);
    setConfirmId(null);
    if (ok) {
      toast('Connection removed', 'success');
      setTestResults((previous) => {
        const next = { ...previous };
        delete next[id];
        return next;
      });
    }
  };

  const showLoading = credentialsLoading && credentials.length === 0;
  const showSkeletons = showLoading || (!credentialsLoaded && !loadAttempted && credentials.length === 0);

  return (
    <AppShell active="connections">
      <div className="page connections-page">
        <header className="page-head connections-head">
          <div className="page-head-copy">
            <p className="eyebrow">
              <ShieldCheck size={14} aria-hidden="true" />
              Connections
            </p>
            <h1 className="display">
              {BROWSER_EDITION ? (
                <>
                  Your keys, <em className="hl">kept in this browser.</em>
                </>
              ) : (
                <>
                  Your keys, <em className="hl">locked on your server.</em>
                </>
              )}
            </h1>
            <p className="page-lede">
              {BROWSER_EDITION
                ? 'Bring your own model or run one locally for free. Saved connections stay in this browser on this device and are never sent to GitHub or any Terressamation server. A provider is contacted only when you click Test or run a workflow.'
                : 'Bring your own model or run one locally for free. Connections are encrypted at rest, and the API only ever returns a masked hint of what you saved.'}
            </p>
          </div>
          <div className="page-head-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={() => openModal('ai-ollama')}>
              <Plus size={18} aria-hidden="true" />
              Add connection
            </button>
          </div>
        </header>

        <PrivacyNotice />

        <div className="connections-layout">
          <section className="connections-main" aria-label="Saved connections">
            <div className="section-row">
              <div className="section-heading">
                <h2 className="section-title">Saved connections</h2>
                <span className="count-badge">{credentials.length}</span>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => void loadCredentials(true)}
                disabled={credentialsLoading}
                aria-label="Refresh connections"
                title="Refresh connections"
              >
                <RefreshCw size={16} className={credentialsLoading ? 'spin' : ''} aria-hidden="true" />
              </button>
            </div>

            {showSkeletons ? (
              <ConnectionSkeletons />
            ) : credentials.length === 0 ? (
              <div className="card empty-state conn-empty">
                <span className="empty-state-icon" aria-hidden="true">
                  <Plug size={23} />
                </span>
                <h3>No connections yet</h3>
                <p>
                  Demo AI already works offline. Add Ollama for free local models, or connect any
                  OpenAI-compatible key when you are ready.
                </p>
                <button type="button" className="btn btn-dark" onClick={() => openModal('ai-ollama')}>
                  <Plus size={16} aria-hidden="true" />
                  Add your first connection
                </button>
              </div>
            ) : (
              <div className="conn-list">
                {credentials.map((credential) => (
                  <CredentialCard
                    key={credential.id}
                    credential={credential}
                    testing={testingId === credential.id}
                    testDisabled={testingId !== null && testingId !== credential.id}
                    result={testResults[credential.id]}
                    confirming={confirmId === credential.id}
                    removing={removingId === credential.id}
                    onTest={() => void handleTest(credential)}
                    onAskDelete={() => setConfirmId(credential.id)}
                    onCancelDelete={() => setConfirmId(null)}
                    onDelete={() => void handleDelete(credential.id)}
                  />
                ))}
              </div>
            )}

            <div className="security-note">
              <ShieldCheck size={18} aria-hidden="true" />
              <p>
                {BROWSER_EDITION ? (
                  <>
                    <strong>Local to this browser.</strong> Saved connections and REST secrets stay in this
                    browser on this device. Other browsers and devices cannot see them. Anyone who uses this
                    browser profile on this device can open them, so use test or limited keys on a shared
                    computer and clear this site's browser data to remove them. They are never uploaded to
                    GitHub or any server, never encrypted with a server key, and never written into
                    downloaded workflows.
                  </>
                ) : (
                  <>
                    <strong>Private by default.</strong> Secrets are encrypted with AES-256-GCM before they touch
                    disk. They stay on this server and are never written into exported workflows. Only people
                    who can unlock this server can open them.
                  </>
                )}
              </p>
            </div>

            <ApiKeyList />
          </section>

          <aside className="connections-side" aria-label="How free AI works">
            <div className="card conn-keys-card">
              <p className="eyebrow">
                <KeyRound size={14} aria-hidden="true" />
                Secrets
              </p>
              <h2 className="conn-keys-title">
                Secrets, <em>kept separate.</em>
              </h2>
              <p className="conn-keys-lede">
                {BROWSER_EDITION
                  ? 'REST secrets are managed in Developers. They stay in this browser on this device, so other browsers and devices cannot see or use them.'
                  : 'REST secrets are managed in Developers. They stay on this server, and each secret can be limited by scope and expiry.'}
              </p>
              <Link to="/developers" className="btn btn-outline btn-sm">
                Open Developers
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>

            <div className="card free-ai-card">
              <div className="free-ai-glow" aria-hidden="true" />
              <p className="eyebrow">
                <Sparkles size={14} aria-hidden="true" />
                Zero-cost starter pack
              </p>
              <h2 className="free-ai-title">
                Free AI, <em>three ways.</em>
              </h2>
              <p className="free-ai-lede">
                No subscription needed to build and test. Pick the path that fits your machine.
              </p>

              <ol className="ai-steps">
                <li className="ai-step">
                  <span className="step-num" aria-hidden="true">
                    01
                  </span>
                  <div className="step-body">
                    <div className="step-title-row">
                      <h3>Demo AI</h3>
                      <span className="chip chip-lime">On now</span>
                    </div>
                    <p>
                      Built into every AI node. It runs offline and makes every template testable without a key
                      or a bill.
                    </p>
                  </div>
                </li>

                <li className="ai-step">
                  <span className="step-num" aria-hidden="true">
                    02
                  </span>
                  <div className="step-body">
                    <div className="step-title-row">
                      <h3>Ollama</h3>
                      <span className="chip chip-muted">Free · local</span>
                    </div>
                    <p>Run open models on your machine. No key, no usage bill, and your prompts stay at home.</p>
                    <div className="cmd-list">
                      <CommandBlock label="Install Ollama" command="curl -fsSL https://ollama.com/install.sh | sh" />
                      <CommandBlock label="Pull a model" command="ollama pull gemma4:e2b" />
                    </div>
                    <p className="step-foot">
                      Add an Ollama connection (the default URL is <code>http://127.0.0.1:11434</code>), then
                      choose <strong>Ollama</strong> as the provider in any AI node.
                    </p>
                  </div>
                </li>

                <li className="ai-step">
                  <span className="step-num" aria-hidden="true">
                    03
                  </span>
                  <div className="step-body">
                    <div className="step-title-row">
                      <h3>AI Horde</h3>
                      <span className="chip chip-muted">No key</span>
                    </div>
                    <p>
                      Choose <strong>AI Horde</strong> as the provider in any AI node. No connection is needed.
                      It is community-run and best-effort, so keep confidential data on Ollama.
                    </p>
                  </div>
                </li>
              </ol>
            </div>
          </aside>
        </div>
      </div>

      <Modal open={modalOpen} onClose={closeModal} eyebrow="New connection" title="Add a connection" width={640}>
        <form className="conn-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
          <div className="field">
            <span className="label" id="conn-type-label">
              Connection type
            </span>
            <div className="conn-type-grid" role="radiogroup" aria-labelledby="conn-type-label">
              {KINDS.map((kind) => {
                const Icon = kind.icon;
                const selected = formType === kind.type;
                return (
                  <button
                    key={kind.type}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`conn-type-option ${selected ? 'is-selected' : ''}`.trim()}
                    onClick={() => selectType(kind.type)}
                  >
                    <span className={`type-icon tone-${kind.tone}`} aria-hidden="true">
                      <Icon size={17} />
                    </span>
                    <span className="type-text">
                      <span className="type-name">{kind.label}</span>
                      <span className="type-kicker">{kind.kicker}</span>
                    </span>
                    {selected && (
                      <span className="type-check" aria-hidden="true">
                        <Check size={12} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <p className="conn-type-blurb">{KIND_MAP[formType].description}</p>
          </div>

          <div className="field">
            <label className="label" htmlFor="conn-name">
              Connection name
            </label>
            <input
              id="conn-name"
              className="input"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Ollama on my laptop"
              maxLength={80}
              autoComplete="off"
              data-autofocus="true"
            />
          </div>

          {formType === 'ai-ollama' && (
            <>
              <div className="field">
                <label className="label" htmlFor="conn-base">
                  Base URL <span className="label-optional">optional</span>
                </label>
                <input
                  id="conn-base"
                  className="input mono"
                  value={baseUrl}
                  onChange={(event) => setBaseUrl(event.target.value)}
                  placeholder="http://127.0.0.1:11434"
                  autoComplete="off"
                  spellCheck={false}
                />
                <p className="field-help">Leave blank to use the local default. Ollama needs no API key.</p>
              </div>
              <div className="modal-note">
                <Terminal size={15} aria-hidden="true" />
                <span>
                  Start Ollama on this machine and pull a model with <code>ollama pull gemma4:e2b</code>, then
                  press Test.
                  {BROWSER_EDITION
                    ? ' On the HTTPS website, your browser may block calls to http://127.0.0.1. If that happens, use an OpenAI-compatible HTTPS endpoint or the server edition.'
                    : ''}
                </span>
              </div>
            </>
          )}

          {formType === 'ai-openai' && (
            <>
              <div className="field">
                <label className="label" htmlFor="conn-key">
                  API key
                </label>
                <div className="password-field">
                  <input
                    id="conn-key"
                    className="input mono"
                    type={showKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(event) => setApiKey(event.target.value)}
                    placeholder="sk-… or gsk_…"
                    autoComplete="new-password"
                    spellCheck={false}
                  />
                  <button
                    type="button"
                    className="icon-btn password-toggle"
                    onClick={() => setShowKey((value) => !value)}
                    aria-label={showKey ? 'Hide API key' : 'Show API key'}
                    title={showKey ? 'Hide API key' : 'Show API key'}
                  >
                    {showKey ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
                  </button>
                </div>
                <p className="field-help">
                  Works with OpenAI, Groq, OpenRouter, Together, or your own gateway key.
                </p>
              </div>
              <div className="field">
                <label className="label" htmlFor="conn-base-openai">
                  Base URL <span className="label-optional">optional</span>
                </label>
                <input
                  id="conn-base-openai"
                  className="input mono"
                  value={baseUrl}
                  onChange={(event) => setBaseUrl(event.target.value)}
                  placeholder="https://api.openai.com/v1"
                  autoComplete="off"
                  spellCheck={false}
                />
                <p className="field-help">
                  Leave blank for OpenAI. Change it for any OpenAI-compatible API.
                </p>
              </div>
              <div className="modal-note">
                <ShieldCheck size={15} aria-hidden="true" />
                <span>
                  {BROWSER_EDITION
                    ? "The key stays in this browser's local storage and goes only to the API endpoint you choose. It is never sent to GitHub or any Terressamation server, and it is never shown again."
                    : 'The key goes straight to this Terressamation server and is stored encrypted. It is never shown again.'}
                </span>
              </div>
            </>
          )}

          {formType === 'http' && (
            <div className="field">
              <label className="label" htmlFor="conn-headers">
                Headers (JSON)
              </label>
              <textarea
                id="conn-headers"
                className="textarea mono"
                rows={5}
                value={headersJson}
                onChange={(event) => setHeadersJson(event.target.value)}
                placeholder={'{\n  "Authorization": "Bearer your-token"\n}'}
                spellCheck={false}
              />
              <p className="field-help">
                Sent with every HTTP Request node that selects this connection. Headers set on the node take
                priority.
              </p>
            </div>
          )}

          {BROWSER_EDITION && (
            <div className="conn-browser-note">
              Saved in this browser's local storage, not encrypted with a server key, and never uploaded.
              Do not use production keys on a shared computer. Only the Test button and workflow runs send
              the key to the provider you entered.
            </div>
          )}

          {formError && (
            <div className="form-error" role="alert">
              <AlertCircle size={16} aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={closeModal} disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? (
                <>
                  <span className="spinner spinner-sm" aria-hidden="true" />
                  Saving…
                </>
              ) : (
                <>
                  <Plus size={16} aria-hidden="true" />
                  Save connection
                </>
              )}
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
