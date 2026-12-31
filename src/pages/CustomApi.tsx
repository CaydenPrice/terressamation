import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Code2,
  Globe,
  Pencil,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CustomNodeAuth,
  CustomNodeContentType,
  CustomNodeDef,
  CustomNodeFieldDef,
  CustomNodeFieldType,
  CustomNodeMethod,
} from '../../shared/types';
import { registerCustomNodeTypes } from '../../shared/catalog';
import { customNodeSlug, customNodeTypeDef } from '../../shared/custom-nodes';
import { AppShell } from '../components/AppShell';
import { formatRelativeTime } from '../lib/workflow';
import { useAppStore } from '../store/appStore';

const METHODS: CustomNodeMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

const AUTH_OPTIONS: { value: CustomNodeAuth; label: string }[] = [
  { value: 'none', label: 'No authentication' },
  { value: 'bearer', label: 'Bearer token (Authorization: Bearer …)' },
  { value: 'header', label: 'API key header (for example X-API-Key)' },
  { value: 'basic', label: 'Basic auth (username and password)' },
];

const CONTENT_TYPES: { value: CustomNodeContentType; label: string }[] = [
  { value: 'json', label: 'JSON' },
  { value: 'form', label: 'Form URL encoded' },
  { value: 'none', label: 'No body' },
];

const FIELD_TYPES: { value: CustomNodeFieldType; label: string }[] = [
  { value: 'text', label: 'Text' },
  { value: 'textarea', label: 'Long text' },
  { value: 'number', label: 'Number' },
  { value: 'boolean', label: 'True / false' },
  { value: 'json', label: 'JSON' },
  { value: 'select', label: 'Select list' },
];

const FIELD_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED_KEYS = new Set(['token', 'username', 'password']);
const ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
const MAX_FIELDS = 20;

interface FieldRow {
  key: string;
  label: string;
  type: CustomNodeFieldType;
  defaultValue: string;
  placeholder: string;
  required: boolean;
  options: string;
}

const EMPTY_FIELD: FieldRow = {
  key: '',
  label: '',
  type: 'text',
  defaultValue: '',
  placeholder: '',
  required: false,
  options: '',
};

function toFieldRows(fields: CustomNodeFieldDef[]): FieldRow[] {
  return fields.map((field) => ({
    key: field.key,
    label: field.label,
    type: field.type ?? 'text',
    defaultValue:
      field.type === 'boolean'
        ? String(field.defaultValue === true)
        : field.defaultValue === undefined || field.defaultValue === null
          ? ''
          : String(field.defaultValue),
    placeholder: field.placeholder ?? '',
    required: field.required === true,
    options: (field.options ?? []).join(', '),
  }));
}

function rowToDef(row: FieldRow): CustomNodeFieldDef {
  const type = row.type;
  const def: CustomNodeFieldDef = {
    key: row.key.trim(),
    label: row.label.trim(),
    type,
  };
  if (type === 'boolean') def.defaultValue = row.defaultValue === 'true';
  else if (type === 'number') def.defaultValue = row.defaultValue.trim() === '' ? 0 : Number(row.defaultValue);
  else def.defaultValue = row.defaultValue;
  if (row.placeholder.trim()) def.placeholder = row.placeholder.trim();
  if (row.required) def.required = true;
  if (type === 'select') {
    def.options = row.options
      .split(',')
      .map((option) => option.trim())
      .filter(Boolean);
  }
  return def;
}

function checkJsonObject(text: string, label: string): string | null {
  if (!text.trim()) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return `${label} is not valid JSON: ${err instanceof Error ? err.message : String(err)}`;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return `${label} must be a JSON object, for example {"Accept":"application/json"}.`;
  }
  return null;
}

interface FormSnapshot {
  name: string;
  editingId: string | null;
  id: string;
  description: string;
  url: string;
  resultKey: string;
  headers: string;
  query: string;
  body: string;
  fields: FieldRow[];
}

function validateForm(input: FormSnapshot): string | null {
  const name = input.name.trim();
  if (!name) return 'Give this custom node a name.';
  if (name.length > 80) return 'Name must be 80 characters or fewer.';

  const id = input.editingId ?? (input.id.trim() || customNodeSlug(name));
  if (!ID_RE.test(id)) {
    return 'Node ID must use lowercase letters, digits, and dashes (max 48 characters), for example my-crm.';
  }
  if (input.description.trim().length > 400) return 'Description must be 400 characters or fewer.';

  const url = input.url.trim();
  if (!url) return 'Add the API URL.';
  if (!/^https?:\/\//i.test(url)) return 'API URL must start with http:// or https://.';
  if (url.length > 2000) return 'API URL must be 2,000 characters or fewer.';
  if (input.resultKey.trim().length > 120) return 'Result key must be 120 characters or fewer.';

  const headerError = checkJsonObject(input.headers, 'Headers');
  if (headerError) return headerError;
  const queryError = checkJsonObject(input.query, 'Query');
  if (queryError) return queryError;

  const body = input.body.trim();
  if (body) {
    if (body.length > 8000) return 'Body must be 8,000 characters or fewer.';
    try {
      const parsed = JSON.parse(body) as unknown;
      if (typeof parsed !== 'object' || parsed === null) return 'Body must be a JSON object or array.';
    } catch (err) {
      return `Body is not valid JSON: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  if (input.fields.length > MAX_FIELDS) return `A custom node can have at most ${MAX_FIELDS} fields.`;
  const seen = new Set<string>();
  for (let i = 0; i < input.fields.length; i += 1) {
    const row = input.fields[i];
    const key = row.key.trim();
    const position = i + 1;
    if (!key) return `Field ${position} needs a key.`;
    if (!FIELD_KEY_RE.test(key)) {
      return `Field key "${key}" must start with a letter or underscore and use only letters, digits, and underscores.`;
    }
    if (RESERVED_KEYS.has(key)) return `Field key "${key}" is reserved for auth. Use the Auth setting instead.`;
    if (seen.has(key)) return `Field key "${key}" is used more than once.`;
    seen.add(key);
    const label = row.label.trim();
    if (!label) return `Field "${key}" needs a label.`;
    if (label.length > 80) return `Field "${key}" label must be 80 characters or fewer.`;
    if (row.type === 'select') {
      const options = row.options
        .split(',')
        .map((option) => option.trim())
        .filter(Boolean);
      if (options.length === 0) return `Field "${key}" is a select field and needs at least one option.`;
    }
    if (row.type === 'number' && row.defaultValue.trim() !== '' && !Number.isFinite(Number(row.defaultValue))) {
      return `Field "${key}" default value must be a number.`;
    }
    if (row.type === 'json' && row.defaultValue.trim()) {
      try {
        JSON.parse(row.defaultValue);
      } catch {
        return `Field "${key}" default value must be valid JSON.`;
      }
    }
  }
  return null;
}

export function CustomApi() {
  const customNodes = useAppStore((state) => state.customNodes);
  const customNodesLoaded = useAppStore((state) => state.customNodesLoaded);
  const loadCustomNodes = useAppStore((state) => state.loadCustomNodes);
  const saveCustomNode = useAppStore((state) => state.saveCustomNode);
  const deleteCustomNode = useAppStore((state) => state.deleteCustomNode);
  const toast = useAppStore((state) => state.toast);

  const [name, setName] = useState('');
  const [nodeId, setNodeId] = useState('');
  const [idTouched, setIdTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [method, setMethod] = useState<CustomNodeMethod>('GET');
  const [url, setUrl] = useState('');
  const [resultKey, setResultKey] = useState('');
  const [auth, setAuth] = useState<CustomNodeAuth>('none');
  const [authHeader, setAuthHeader] = useState('X-API-Key');
  const [headers, setHeaders] = useState('');
  const [query, setQuery] = useState('');
  const [contentType, setContentType] = useState<CustomNodeContentType>('json');
  const [body, setBody] = useState('');
  const [fields, setFields] = useState<FieldRow[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    void loadCustomNodes();
  }, [loadCustomNodes]);

  useEffect(() => {
    registerCustomNodeTypes(customNodes.map(customNodeTypeDef));
  }, [customNodes]);

  const sorted = useMemo(
    () => [...customNodes].sort((a, b) => a.name.localeCompare(b.name)),
    [customNodes],
  );
  const shownId = nodeId;
  const isEditing = Boolean(editingId);

  function resetForm() {
    setName('');
    setNodeId('');
    setIdTouched(false);
    setDescription('');
    setMethod('GET');
    setUrl('');
    setResultKey('');
    setAuth('none');
    setAuthHeader('X-API-Key');
    setHeaders('');
    setQuery('');
    setContentType('json');
    setBody('');
    setFields([]);
    setEditingId(null);
    setConfirmId(null);
    setFormError(null);
  }

  function startEdit(def: CustomNodeDef) {
    setEditingId(def.id);
    setName(def.name);
    setNodeId(def.id);
    setIdTouched(true);
    setDescription(def.description ?? '');
    setMethod(def.method);
    setUrl(def.url);
    setResultKey(def.resultKey ?? '');
    setAuth(def.auth ?? 'none');
    setAuthHeader(def.authHeader || 'X-API-Key');
    setHeaders(def.headers ?? '');
    setQuery(def.query ?? '');
    setContentType(def.contentType ?? (def.body ? 'json' : 'none'));
    setBody(def.body ?? '');
    setFields(toFieldRows(def.fields ?? []));
    setConfirmId(null);
    setFormError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleNameChange(value: string) {
    setName(value);
    if (!editingId && !idTouched) {
      setNodeId(value.trim() ? customNodeSlug(value) : '');
    }
  }

  function addField() {
    if (fields.length >= MAX_FIELDS) return;
    setFields((previous) => [...previous, { ...EMPTY_FIELD }]);
  }

  function updateField(index: number, patch: Partial<FieldRow>) {
    setFields((previous) => previous.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function removeField(index: number) {
    setFields((previous) => previous.filter((_, i) => i !== index));
  }

  function changeFieldType(index: number, type: CustomNodeFieldType) {
    setFields((previous) =>
      previous.map((row, i) => {
        if (i !== index) return row;
        const defaultValue = type === 'boolean' ? (row.defaultValue === 'true' ? 'true' : 'false') : row.defaultValue;
        return { ...row, type, defaultValue };
      }),
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setFormError(null);
    const error = validateForm({
      name,
      editingId,
      id: nodeId,
      description,
      url,
      resultKey,
      headers,
      query,
      body,
      fields,
    });
    if (error) {
      setFormError(error);
      return;
    }
    const trimmedName = name.trim();
    const resolvedId = editingId ?? (nodeId.trim() || customNodeSlug(trimmedName));
    const payload: CustomNodeDef = {
      id: resolvedId,
      name: trimmedName,
      description: description.trim(),
      method,
      url: url.trim(),
      headers: headers.trim(),
      query: query.trim(),
      body: contentType === 'none' ? '' : body.trim(),
      contentType,
      auth,
      authHeader: authHeader.trim() || 'X-API-Key',
      resultKey: resultKey.trim(),
      fields: fields.map(rowToDef),
    };
    setSaving(true);
    const saved = await saveCustomNode(payload);
    setSaving(false);
    if (!saved) return;
    toast(editingId ? 'Custom node updated' : 'Custom node saved', 'success');
    resetForm();
  }

  async function handleDelete(id: string) {
    if (removingId) return;
    setRemovingId(id);
    const ok = await deleteCustomNode(id);
    setRemovingId(null);
    if (!ok) return;
    if (editingId === id) resetForm();
    setConfirmId(null);
    toast('Custom node removed', 'success');
  }

  return (
    <AppShell active="custom">
      <div className="page ws-page ca-page">
        <header className="page-head ws-head">
          <div className="page-head-copy">
            <p className="eyebrow">
              <Code2 size={14} aria-hidden="true" />
              Custom API nodes
            </p>
            <h1 className="display">
              Any API. <em className="hl">Your own node.</em>
            </h1>
            <p className="page-lede">
              Describe an HTTP request once. Then add it from the node library like any built-in node,
              with fields for the values your workflow fills in.
            </p>
          </div>
          <div className="page-head-actions">
            <button type="button" className="btn btn-outline" onClick={resetForm}>
              <Plus size={16} aria-hidden="true" />
              New custom node
            </button>
          </div>
        </header>

        <div className="ws-callout" role="note">
          <Globe size={17} aria-hidden="true" />
          <p>
            <strong>Definitions stay in your workspace.</strong> The browser edition saves them in this
            browser only. The self-hosted server saves them in its data folder. Each workflow step keeps a
            copy of the definition, so downloaded workflows still import with the node. Keep API keys and
            passwords out of this form: add them in the node settings. The runner strips them from n8n
            exports.
          </p>
        </div>

        <div className="ca-layout">
          <section className="ca-list-col" aria-label="Saved custom nodes">
            <div className="section-row">
              <div className="section-heading">
                <h2 className="section-title">Saved nodes</h2>
                <span className="count-badge">{customNodes.length}</span>
              </div>
            </div>

            {!customNodesLoaded ? (
              <div className="card ws-empty" aria-busy="true">
                <span className="spinner" aria-hidden="true" />
                <p>Loading custom nodes…</p>
              </div>
            ) : sorted.length === 0 ? (
              <div className="card ws-empty">
                <span className="ws-empty-icon" aria-hidden="true">
                  <Code2 size={22} />
                </span>
                <h3>No custom nodes yet</h3>
                <p>
                  Fill in the form to turn an API into a node. It shows up in the builder under{' '}
                  <strong>Actions</strong> as soon as you save it.
                </p>
              </div>
            ) : (
              <div className="ca-list">
                {sorted.map((def) => {
                  const fieldCount = (def.fields ?? []).length;
                  return (
                    <article
                      key={def.id}
                      className={`ca-card ${editingId === def.id ? 'is-editing' : ''}`.trim()}
                    >
                      <div className="ca-card-top">
                        <div className="ca-card-head">
                          <span className={`ca-method ca-method--${def.method.toLowerCase()}`}>{def.method}</span>
                          <h3 className="ca-card-name">{def.name}</h3>
                        </div>
                        <div className="ca-card-actions">
                          <button
                            type="button"
                            className="icon-btn"
                            onClick={() => startEdit(def)}
                            aria-label={`Edit custom node ${def.name}`}
                            title="Edit node"
                          >
                            <Pencil size={15} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="icon-btn ca-delete"
                            onClick={() => setConfirmId(def.id)}
                            aria-label={`Delete custom node ${def.name}`}
                            title="Delete node"
                            disabled={confirmId === def.id}
                          >
                            <Trash2 size={15} aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <code className="ca-url">{def.url}</code>
                      {def.description && <p className="ca-desc">{def.description}</p>}

                      <div className="ca-card-foot">
                        <span>
                          {fieldCount} field{fieldCount === 1 ? '' : 's'}
                        </span>
                        <span className="ca-card-sep" aria-hidden="true" />
                        <span>Type: custom.{def.id}</span>
                        {def.updatedAt && (
                          <>
                            <span className="ca-card-sep" aria-hidden="true" />
                            <span>Updated {formatRelativeTime(def.updatedAt)}</span>
                          </>
                        )}
                      </div>

                      {confirmId === def.id && (
                        <div className="ca-confirm" role="alert">
                          <span>
                            Delete <strong>{def.name}</strong>? Workflow steps that use it keep their saved
                            copy, but the node leaves the palette.
                          </span>
                          <div className="ca-confirm-actions">
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => void handleDelete(def.id)}
                              disabled={removingId === def.id}
                            >
                              {removingId === def.id ? 'Removing…' : 'Delete'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => setConfirmId(null)}
                            >
                              Keep
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <form className="card ca-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
            <p className="eyebrow">
              {isEditing ? <Pencil size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
              {isEditing ? 'Edit custom node' : 'New custom node'}
            </p>
            <h2 className="ws-form-title">{isEditing ? 'Edit the definition' : 'Describe your API call'}</h2>

            <div className="ca-section">
              <h3 className="ca-section-title">Basics</h3>
              <div className="field">
                <label className="label" htmlFor="ca-name">
                  Name
                </label>
                <input
                  id="ca-name"
                  className="input"
                  type="text"
                  value={name}
                  onChange={(event) => handleNameChange(event.target.value)}
                  placeholder="Create CRM contact"
                  maxLength={80}
                  spellCheck={false}
                />
              </div>

              <div className="field">
                <label className="label" htmlFor="ca-id">
                  Node ID
                </label>
                <input
                  id="ca-id"
                  className="input ca-mono"
                  type="text"
                  value={shownId}
                  onChange={(event) => {
                    setIdTouched(true);
                    setNodeId(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'));
                  }}
                  placeholder="create-crm-contact"
                  maxLength={48}
                  disabled={isEditing}
                  spellCheck={false}
                  autoComplete="off"
                />
                <p className="field-help">
                  {isEditing
                    ? `Node ID cannot be changed after saving. Node type: custom.${shownId || '…'}`
                    : `Generated from the name until you edit it. Node type: custom.${shownId || '…'}`}
                </p>
              </div>

              <div className="field">
                <label className="label" htmlFor="ca-description">
                  Description <span className="label-optional">optional</span>
                </label>
                <input
                  id="ca-description"
                  className="input"
                  type="text"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Adds a new person to the CRM"
                  maxLength={400}
                />
              </div>
            </div>

            <div className="ca-section">
              <h3 className="ca-section-title">Request</h3>
              <div className="ca-grid ca-grid--method">
                <div className="field">
                  <label className="label" htmlFor="ca-method">
                    Method
                  </label>
                  <select
                    id="ca-method"
                    className="select"
                    value={method}
                    onChange={(event) => setMethod(event.target.value as CustomNodeMethod)}
                  >
                    {METHODS.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label className="label" htmlFor="ca-content-type">
                    Body type
                  </label>
                  <select
                    id="ca-content-type"
                    className="select"
                    value={contentType}
                    onChange={(event) => setContentType(event.target.value as CustomNodeContentType)}
                  >
                    {CONTENT_TYPES.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field">
                <label className="label" htmlFor="ca-url">
                  API URL
                </label>
                <input
                  id="ca-url"
                  className="input ca-mono"
                  type="text"
                  value={url}
                  onChange={(event) => setUrl(event.target.value)}
                  placeholder="https://api.example.com/v1/items/{itemId}"
                  maxLength={2000}
                  spellCheck={false}
                  autoComplete="off"
                />
                <p className="field-help">
                  Use <code className="ws-inline-code">{'{itemId}'}</code> for a value from the node
                  settings. It is URL-encoded for you.
                </p>
              </div>

              <div className="field">
                <label className="label" htmlFor="ca-result-key">
                  Result key <span className="label-optional">optional</span>
                </label>
                <input
                  id="ca-result-key"
                  className="input ca-mono"
                  type="text"
                  value={resultKey}
                  onChange={(event) => setResultKey(event.target.value)}
                  placeholder="data.items"
                  maxLength={120}
                  spellCheck={false}
                  autoComplete="off"
                />
                <p className="field-help">
                  Dotted path in the JSON response. An array becomes one item per entry for the next node.
                </p>
              </div>
            </div>

            <div className="ca-section">
              <h3 className="ca-section-title">Authentication</h3>
              <div className="field">
                <label className="label" htmlFor="ca-auth">
                  Auth type
                </label>
                <select
                  id="ca-auth"
                  className="select"
                  value={auth}
                  onChange={(event) => setAuth(event.target.value as CustomNodeAuth)}
                >
                  {AUTH_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>

              {auth === 'header' && (
                <div className="field">
                  <label className="label" htmlFor="ca-auth-header">
                    Auth header name
                  </label>
                  <input
                    id="ca-auth-header"
                    className="input ca-mono"
                    type="text"
                    value={authHeader}
                    onChange={(event) => setAuthHeader(event.target.value)}
                    placeholder="X-API-Key"
                    maxLength={80}
                    spellCheck={false}
                    autoComplete="off"
                  />
                  <p className="field-help">Default: X-API-Key. Common values: x-api-key, X-Auth-Token.</p>
                </div>
              )}

              <p className="field-help ca-auth-note">
                {auth === 'none' && 'No token or key is sent with the request.'}
                {auth === 'bearer' && 'Adds an API token field in the node settings. The runner sends Authorization: Bearer <token>.'}
                {auth === 'header' && 'Adds an API token field in the node settings. The runner sends it in the header above.'}
                {auth === 'basic' && 'Adds username and password fields in the node settings. The runner sends a Basic auth header.'}{' '}
                Secrets stay in the node settings. They are stored with the workflow and removed from n8n
                exports.
              </p>
            </div>

            <div className="ca-section">
              <h3 className="ca-section-title">Headers, query, and body</h3>
              <p className="field-help ca-section-intro">
                All three are optional. Headers and query use a JSON object. Templates accept{' '}
                <code className="ws-inline-code">{'{fieldKey}'}</code> placeholders and{' '}
                <code className="ws-inline-code">{'{{ $json.name }}'}</code> expressions.
              </p>

              <div className="ca-grid">
                <div className="field">
                  <label className="label" htmlFor="ca-headers">
                    Headers <span className="label-optional">JSON object</span>
                  </label>
                  <textarea
                    id="ca-headers"
                    className="textarea ca-mono ca-json"
                    rows={3}
                    value={headers}
                    onChange={(event) => setHeaders(event.target.value)}
                    placeholder={'{"Accept":"application/json"}'}
                    maxLength={8000}
                    spellCheck={false}
                  />
                </div>

                <div className="field">
                  <label className="label" htmlFor="ca-query">
                    Query <span className="label-optional">JSON object</span>
                  </label>
                  <textarea
                    id="ca-query"
                    className="textarea ca-mono ca-json"
                    rows={3}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={'{"q":"{searchTerm}","limit":"10"}'}
                    maxLength={8000}
                    spellCheck={false}
                  />
                </div>
              </div>

              <div className="field">
                <label className="label" htmlFor="ca-body">
                  Body <span className="label-optional">JSON template</span>
                </label>
                <textarea
                  id="ca-body"
                  className="textarea ca-mono ca-json"
                  rows={6}
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                  placeholder={'{\n  "title": "{title}",\n  "note": "From {{ $json.name }}"\n}'}
                  maxLength={8000}
                  disabled={contentType === 'none'}
                  spellCheck={false}
                />
                <p className="field-help">
                  {contentType === 'none'
                    ? 'Body is off for this node. Set Body type to JSON or Form to send one.'
                    : 'Quote a placeholder exactly, like "{count}", to keep numbers and true/false as typed values.'}
                </p>
              </div>
            </div>

            <div className="ca-section">
              <div className="ca-section-head">
                <h3 className="ca-section-title">Node fields</h3>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={addField}
                  disabled={fields.length >= MAX_FIELDS}
                >
                  <Plus size={14} aria-hidden="true" />
                  Add field
                </button>
              </div>
              <p className="field-help ca-section-intro">
                Fields show up in the node settings in the builder. Use them in templates as{' '}
                <code className="ws-inline-code">{'{key}'}</code>. Keys cannot be token, username, or
                password, because auth adds those for you.
              </p>

              {fields.length === 0 ? (
                <p className="ca-empty-fields">No extra fields yet. Add one for each value people should fill in.</p>
              ) : (
                <div className="ca-fields">
                  {fields.map((row, index) => (
                    <div className="ca-field-row" key={index}>
                      <div className="ca-field-grid">
                        <div className="field">
                          <label className="label" htmlFor={`ca-field-key-${index}`}>
                            Key
                          </label>
                          <input
                            id={`ca-field-key-${index}`}
                            className="input ca-mono"
                            type="text"
                            value={row.key}
                            onChange={(event) => updateField(index, { key: event.target.value })}
                            placeholder="itemId"
                            spellCheck={false}
                            autoComplete="off"
                          />
                        </div>
                        <div className="field">
                          <label className="label" htmlFor={`ca-field-label-${index}`}>
                            Label
                          </label>
                          <input
                            id={`ca-field-label-${index}`}
                            className="input"
                            type="text"
                            value={row.label}
                            onChange={(event) => updateField(index, { label: event.target.value })}
                            placeholder="Item ID"
                            maxLength={80}
                          />
                        </div>
                        <div className="field">
                          <label className="label" htmlFor={`ca-field-type-${index}`}>
                            Type
                          </label>
                          <select
                            id={`ca-field-type-${index}`}
                            className="select"
                            value={row.type}
                            onChange={(event) =>
                              changeFieldType(index, event.target.value as CustomNodeFieldType)
                            }
                          >
                            {FIELD_TYPES.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="field">
                          <label className="label" htmlFor={`ca-field-default-${index}`}>
                            Default
                          </label>
                          {row.type === 'boolean' ? (
                            <select
                              id={`ca-field-default-${index}`}
                              className="select"
                              value={row.defaultValue === 'true' ? 'true' : 'false'}
                              onChange={(event) => updateField(index, { defaultValue: event.target.value })}
                            >
                              <option value="false">false</option>
                              <option value="true">true</option>
                            </select>
                          ) : row.type === 'select' ? (
                            <input
                              id={`ca-field-default-${index}`}
                              className="input"
                              type="text"
                              value={row.defaultValue}
                              onChange={(event) => updateField(index, { defaultValue: event.target.value })}
                              placeholder={row.options.split(',').map((o) => o.trim()).filter(Boolean)[0] ?? 'First option'}
                              spellCheck={false}
                            />
                          ) : (
                            <input
                              id={`ca-field-default-${index}`}
                              className="input"
                              type="text"
                              value={row.defaultValue}
                              onChange={(event) => updateField(index, { defaultValue: event.target.value })}
                              placeholder={row.type === 'number' ? '0' : ''}
                              spellCheck={false}
                            />
                          )}
                        </div>
                      </div>

                      <div className="ca-field-grid ca-field-grid--extra">
                        <div className="field">
                          <label className="label" htmlFor={`ca-field-placeholder-${index}`}>
                            Placeholder <span className="label-optional">optional</span>
                          </label>
                          <input
                            id={`ca-field-placeholder-${index}`}
                            className="input"
                            type="text"
                            value={row.placeholder}
                            onChange={(event) => updateField(index, { placeholder: event.target.value })}
                            placeholder="Shown when the field is empty"
                            maxLength={120}
                          />
                        </div>
                        {row.type === 'select' && (
                          <div className="field">
                            <label className="label" htmlFor={`ca-field-options-${index}`}>
                              Options <span className="label-optional">comma separated</span>
                            </label>
                            <input
                              id={`ca-field-options-${index}`}
                              className="input"
                              type="text"
                              value={row.options}
                              onChange={(event) => updateField(index, { options: event.target.value })}
                              placeholder="low, normal, high"
                            />
                          </div>
                        )}
                        <div className="field ca-field-check">
                          <label className="ca-check-label" htmlFor={`ca-field-required-${index}`}>
                            <input
                              id={`ca-field-required-${index}`}
                              type="checkbox"
                              checked={row.required}
                              onChange={(event) => updateField(index, { required: event.target.checked })}
                            />
                            <span>Required field</span>
                          </label>
                        </div>
                        <div className="ca-field-remove">
                          <button
                            type="button"
                            className="icon-btn ca-delete"
                            onClick={() => removeField(index)}
                            aria-label={`Remove field ${index + 1}`}
                            title="Remove field"
                          >
                            <X size={15} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="ca-help">
              <span className="ca-help-icon" aria-hidden="true">
                <CheckCircle2 size={17} />
              </span>
              <div>
                <h3>How values work</h3>
                <ul>
                  <li>
                    <code className="ws-inline-code">{'{fieldKey}'}</code> in the URL, headers, query, or
                    body inserts a value from the node settings. URL values are encoded. In JSON, a string
                    that is exactly <code className="ws-inline-code">{'"{fieldKey}"'}</code> keeps numbers
                    and true/false as typed values.
                  </li>
                  <li>
                    <code className="ws-inline-code">{'{{ $json.name }}'}</code> reads data from earlier
                    nodes, the same way built-in nodes do.
                  </li>
                  <li>
                    Placeholder names you have not defined are left as written, so plain JSON braces stay
                    safe.
                  </li>
                  <li>
                    Test custom nodes with the builder&apos;s test button or a full run. Error messages
                    include the HTTP status and a short reply from the API.
                  </li>
                </ul>
              </div>
            </div>

            {formError && (
              <div className="form-error" role="alert">
                <AlertCircle size={16} aria-hidden="true" />
                <span>{formError}</span>
              </div>
            )}

            <div className="ca-form-actions">
              {isEditing && (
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
                    {isEditing ? <Save size={15} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
                    {isEditing ? 'Update custom node' : 'Save custom node'}
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </AppShell>
  );
}
