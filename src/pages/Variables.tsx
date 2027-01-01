import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Braces,
  CheckCircle2,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  Trash2,
  Variable as VariableIcon,
  X,
} from 'lucide-react';
import type { Variable } from '../../shared/types';
import { AppShell } from '../components/AppShell';
import { CopyButton } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { BROWSER_EDITION } from '../lib/edition';
import { formatRelativeTime } from '../lib/workflow';
import { useAppStore } from '../store/appStore';

const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const SECRET_NAME_RE = /(SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE|CREDENTIAL)/i;

function looksSecret(name: string): boolean {
  return SECRET_NAME_RE.test(name);
}

export function Variables() {
  const toast = useAppStore((state) => state.toast);
  const [variables, setVariables] = useState<Variable[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const load = async (quiet = false) => {
    if (!quiet) setLoading(true);
    setLoadError(null);
    try {
      setVariables(await api.listVariables());
    } catch (err) {
      setLoadError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const sorted = useMemo(() => [...variables].sort((a, b) => a.name.localeCompare(b.name)), [variables]);
  const editing = editingId ? variables.find((entry) => entry.id === editingId) ?? null : null;
  const nameLooksSecret = looksSecret(name.trim());

  function resetForm() {
    setName('');
    setValue('');
    setEditingId(null);
    setFormError(null);
  }

  function startEdit(variable: Variable) {
    setEditingId(variable.id);
    setName(variable.name);
    setValue(variable.value);
    setFormError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setFormError(null);
    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('Give this variable a name.');
      return;
    }
    if (!NAME_RE.test(trimmedName)) {
      setFormError('Use letters, digits, and underscores only. Start with a letter or underscore.');
      return;
    }
    if (!value.length) {
      setFormError('Add a value for this variable.');
      return;
    }
    setSaving(true);
    try {
      const saved = editingId
        ? await api.updateVariable(editingId, { name: trimmedName, value })
        : await api.saveVariable({ name: trimmedName, value });
      setVariables((previous) => {
        const exists = previous.some((entry) => entry.id === saved.id);
        return exists ? previous.map((entry) => (entry.id === saved.id ? saved : entry)) : [...previous, saved];
      });
      toast(editingId ? `Variable ${saved.name} updated` : `Variable ${saved.name} saved`, 'success');
      resetForm();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (removingId) return;
    setRemovingId(id);
    try {
      await api.deleteVariable(id);
      setVariables((previous) => previous.filter((entry) => entry.id !== id));
      if (editingId === id) resetForm();
      setConfirmId(null);
      toast('Variable removed', 'success');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <AppShell active="variables">
      <div className="page ws-page">
        <header className="page-head ws-head">
          <div className="page-head-copy">
            <p className="eyebrow">
              <VariableIcon size={14} aria-hidden="true" />
              Workspace variables
            </p>
            <h1 className="display">
              One value. <em className="hl">Every workflow.</em>
            </h1>
            <p className="page-lede">
              Keep shared settings like a brand name, support inbox, or API base URL in one place. Read
              them in any node with <code className="ws-inline-code">{'{{ $vars.NAME }}'}</code>.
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

        <div className="ws-callout ws-callout--warn" role="note">
          <ShieldAlert size={17} aria-hidden="true" />
          <p>
            <strong>Variables are for settings, not secrets.</strong> Values are stored as plain text{' '}
            {BROWSER_EDITION ? 'in this browser on this device.' : 'in your Terressamation data folder.'}{' '}
            Keep passwords, tokens, and provider keys in <Link to="/connections">Connections</Link>. REST API
            keys are managed in <Link to="/developers">Developers</Link>.
          </p>
        </div>

        <div className="ws-layout">
          <section className="ws-main" aria-label="Saved variables">
            <div className="section-row">
              <div className="section-heading">
                <h2 className="section-title">Saved variables</h2>
                <span className="count-badge">{variables.length}</span>
              </div>
            </div>

            {loading && variables.length === 0 ? (
              <div className="card ws-empty" aria-busy="true">
                <span className="spinner" aria-hidden="true" />
                <p>Loading variables…</p>
              </div>
            ) : loadError ? (
              <div className="card ws-empty" role="alert">
                <AlertCircle size={22} aria-hidden="true" />
                <h3>Could not load variables</h3>
                <p>{loadError}</p>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => void load()}>
                  Try again
                </button>
              </div>
            ) : sorted.length === 0 ? (
              <div className="card ws-empty">
                <span className="ws-empty-icon" aria-hidden="true">
                  <Braces size={22} />
                </span>
                <h3>No variables yet</h3>
                <p>
                  Add your first variable with the form. Then use it in any text field, for example{' '}
                  <code className="ws-inline-code">{'Hi {{ $vars.BRAND }} team'}</code>.
                </p>
              </div>
            ) : (
              <div className="var-list">
                {sorted.map((variable) => {
                  const secretish = looksSecret(variable.name);
                  const reference = `{{ $vars.${variable.name} }}`;
                  return (
                    <article className="var-card" key={variable.id}>
                      <div className="var-card-top">
                        <div className="var-name-wrap">
                          <code className="var-name">{variable.name}</code>
                          <CopyButton text={reference} label="Copy use" copiedLabel="Copied" compact title={`Copy ${reference}`} />
                        </div>
                        <div className="var-actions">
                          <button
                            type="button"
                            className="icon-btn"
                            onClick={() => startEdit(variable)}
                            aria-label={`Edit variable ${variable.name}`}
                            title="Edit variable"
                          >
                            <Pencil size={15} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="icon-btn var-delete"
                            onClick={() => setConfirmId(variable.id)}
                            aria-label={`Delete variable ${variable.name}`}
                            title="Delete variable"
                            disabled={confirmId === variable.id}
                          >
                            <Trash2 size={15} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      <p className="var-value">{variable.value || <span className="var-value-empty">Empty value</span>}</p>
                      {secretish && (
                        <p className="var-secret-note">
                          <ShieldAlert size={13} aria-hidden="true" />
                          This name looks like a secret. Move it to Connections (or Developers for REST API keys).
                        </p>
                      )}
                      {confirmId === variable.id && (
                        <div className="var-confirm" role="alert">
                          <span>Delete <strong>{variable.name}</strong>? Workflows that use it will get an empty value.</span>
                          <div className="var-confirm-actions">
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => void handleDelete(variable.id)}
                              disabled={removingId === variable.id}
                            >
                              {removingId === variable.id ? 'Removing…' : 'Delete'}
                            </button>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmId(null)}>
                              Keep
                            </button>
                          </div>
                        </div>
                      )}
                      <div className="var-foot">
                        <code className="var-ref">{reference}</code>
                        <span>Updated {formatRelativeTime(variable.updatedAt)}</span>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <aside className="ws-side" aria-label="Add or edit a variable">
            <form className="card ws-form-card" onSubmit={(event) => void handleSubmit(event)} noValidate>
              <p className="eyebrow">
                {editing ? <Pencil size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
                {editing ? 'Edit variable' : 'New variable'}
              </p>
              <h2 className="ws-form-title">{editing ? editing.name : 'Add a shared value'}</h2>

              <div className="field">
                <label className="label" htmlFor="var-name">
                  Name
                </label>
                <input
                  id="var-name"
                  className="input mono"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="SUPPORT_EMAIL"
                  maxLength={48}
                  autoComplete="off"
                  spellCheck={false}
                />
                <p className="field-help">
                  Letters, digits, and underscores. Read it as{' '}
                  <code className="ws-inline-code">{'{{ $vars.' + (name.trim() || 'NAME') + ' }}'}</code>.
                </p>
              </div>

              <div className="field">
                <label className="label" htmlFor="var-value">
                  Value
                </label>
                <textarea
                  id="var-value"
                  className="textarea"
                  rows={4}
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                  placeholder="support@yourcompany.com"
                  maxLength={4000}
                />
                <p className="field-help">Up to 4,000 characters. Plain text only.</p>
              </div>

              {nameLooksSecret && !formError && (
                <div className="ws-form-warn" role="note">
                  <ShieldAlert size={15} aria-hidden="true" />
                  <span>
                    {BROWSER_EDITION
                      ? 'This looks like a secret. Use Connections or Developers instead. In this browser edition, secrets stay only in this browser on this device.'
                      : 'This looks like a secret. Use Connections instead so it stays encrypted.'}
                  </span>
                </div>
              )}

              {formError && (
                <div className="form-error" role="alert">
                  <AlertCircle size={16} aria-hidden="true" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="ws-form-actions">
                {editing && (
                  <button type="button" className="btn btn-ghost" onClick={resetForm} disabled={saving}>
                    <X size={15} aria-hidden="true" />
                    Cancel
                  </button>
                )}
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? (
                    <>
                      <span className="spinner spinner-sm" aria-hidden="true" />
                      Saving…
                    </>
                  ) : (
                    <>
                      {editing ? <Save size={15} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
                      {editing ? 'Update variable' : 'Save variable'}
                    </>
                  )}
                </button>
              </div>
            </form>

            <div className="card ws-tip-card">
              <span className="ws-tip-icon" aria-hidden="true">
                <CheckCircle2 size={17} />
              </span>
              <h3>Good uses</h3>
              <ul>
                <li>Company name and brand voice</li>
                <li>Support inbox or Slack channel name</li>
                <li>API base URLs (no keys)</li>
                <li>Default thresholds and limits</li>
              </ul>
            </div>
          </aside>
        </div>
      </div>
    </AppShell>
  );
}
