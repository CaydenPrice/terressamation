import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { AlertCircle, ArrowUpRight, Check, Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import { ExpressionField } from './ExpressionField';
import {
  AI_PROVIDER_OPTIONS,
  CONDITION_OPERATORS,
} from '../../../shared/catalog';
import type {
  Assignment,
  Condition,
  ConditionOperator,
  CredentialMeta,
  FieldDef,
  WorkflowNode,
} from '../../../shared/types';

const UNARY_OPERATORS: ConditionOperator[] = ['exists', 'notExists', 'isEmpty', 'isNotEmpty'];

function toAssignments(value: unknown): Assignment[] {
  if (!Array.isArray(value)) return [];
  return value.map((row) => {
    if (row && typeof row === 'object') {
      const record = row as Record<string, unknown>;
      return { name: String(record.name ?? ''), value: String(record.value ?? '') };
    }
    return { name: '', value: String(row ?? '') };
  });
}

function toConditions(value: unknown): Condition[] {
  if (!Array.isArray(value)) return [];
  return value.map((row) => {
    if (row && typeof row === 'object') {
      const record = row as Record<string, unknown>;
      const op = CONDITION_OPERATORS.some((o) => o.value === record.operator)
        ? (record.operator as ConditionOperator)
        : 'equals';
      return {
        left: String(record.left ?? ''),
        operator: op,
        right: record.right === undefined || record.right === null ? '' : String(record.right),
      };
    }
    return { left: '', operator: 'equals', right: '' };
  });
}

function HelpText({ id, children }: { id?: string; children?: ReactNode }) {
  if (!children) return null;
  return (
    <p id={id} className="insp-help">
      {children}
    </p>
  );
}

function FieldLabel({
  htmlFor,
  required,
  children,
  id,
}: {
  htmlFor?: string;
  required?: boolean;
  children: ReactNode;
  id?: string;
}) {
  const inner = (
    <>
      {children}
      {required && (
        <span className="insp-req" aria-hidden="true">
          *
        </span>
      )}
    </>
  );
  if (htmlFor) {
    return (
      <label className="insp-label" htmlFor={htmlFor}>
        {inner}
      </label>
    );
  }
  return (
    <span id={id} className="insp-label">
      {inner}
    </span>
  );
}

/* ------------------------------ JSON field ------------------------------ */

function JsonConfigField({
  field,
  node,
  value,
  onChange,
}: {
  field: FieldDef;
  node: WorkflowNode;
  value: unknown;
  onChange: (key: string, value: unknown) => void;
}) {
  const id = useId();
  const inputId = `${id}-${field.key}`;
  const helpId = field.help ? `${inputId}-help` : undefined;
  const raw =
    typeof value === 'string' ? value : JSON.stringify(value ?? {}, null, 2);

  const check = useMemo(() => {
    if (!raw.trim()) return { valid: true, message: 'Empty' };
    try {
      JSON.parse(raw);
      return { valid: true, message: 'Valid JSON' };
    } catch (error) {
      return {
        valid: false,
        message: error instanceof Error ? error.message : 'Invalid JSON',
      };
    }
  }, [raw]);

  function format() {
    if (!check.valid) return;
    try {
      const parsed = JSON.parse(raw);
      onChange(field.key, JSON.stringify(parsed, null, 2));
    } catch {
      // The validity state already tells the user what is wrong.
    }
  }

  return (
    <div className="insp-field">
      <FieldLabel htmlFor={inputId} required={field.required}>
        {field.label}
      </FieldLabel>
      <textarea
        id={inputId}
        className="insp-textarea insp-mono insp-json-input"
        rows={field.rows ?? 6}
        value={raw}
        placeholder={field.placeholder}
        onChange={(event) => onChange(field.key, event.target.value)}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        aria-invalid={!check.valid}
        aria-describedby={helpId}
      />
      <div className="insp-json-foot">
        <span
          className={`insp-json-status ${check.valid ? 'is-valid' : 'is-invalid'}`}
          aria-live="polite"
        >
          {check.valid ? (
            <Check size={12} aria-hidden="true" />
          ) : (
            <AlertCircle size={12} aria-hidden="true" />
          )}
          <span>{check.valid ? check.message : `Invalid JSON · ${check.message}`}</span>
        </span>
        <button
          type="button"
          className="insp-format-btn"
          onClick={format}
          disabled={!check.valid || !raw.trim()}
        >
          Format
        </button>
      </div>
      <HelpText id={helpId}>{field.help}</HelpText>
    </div>
  );
}

/* ------------------------------ Code field ------------------------------ */

function CodeConfigField({
  field,
  value,
  onChange,
}: {
  field: FieldDef;
  value: unknown;
  onChange: (key: string, value: unknown) => void;
}) {
  const id = useId();
  const inputId = `${id}-${field.key}`;
  const helpId = field.help ? `${inputId}-help` : undefined;
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const code = String(value ?? '');
  const lineCount = code.split('\n').length;

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Tab') return;
    event.preventDefault();
    const area = event.currentTarget;
    const start = area.selectionStart ?? 0;
    const end = area.selectionEnd ?? 0;
    const next = `${code.slice(0, start)}  ${code.slice(end)}`;
    onChange(field.key, next);
    window.requestAnimationFrame(() => {
      const node = areaRef.current;
      if (node) {
        node.selectionStart = start + 2;
        node.selectionEnd = start + 2;
      }
    });
  }

  return (
    <div className="insp-field">
      <div className="insp-code-head">
        <FieldLabel htmlFor={inputId} required={field.required}>
          {field.label}
        </FieldLabel>
        <span className="insp-code-meta">
          <span className="insp-lang-dot" aria-hidden="true" />
          JavaScript · {lineCount} {lineCount === 1 ? 'line' : 'lines'}
        </span>
      </div>
      <div className="insp-code-wrap">
        <textarea
          id={inputId}
          ref={areaRef}
          className="insp-code"
          value={code}
          rows={field.rows ?? 12}
          onChange={(event) => onChange(field.key, event.target.value)}
          onKeyDown={handleKeyDown}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          wrap="off"
          aria-describedby={helpId}
        />
      </div>
      <HelpText id={helpId}>{field.help}</HelpText>
    </div>
  );
}

/* --------------------------- Key-value editor --------------------------- */

function KeyValueEditor({
  field,
  value,
  onChange,
}: {
  field: FieldDef;
  value: unknown;
  onChange: (key: string, value: unknown) => void;
}) {
  const rows = toAssignments(value);
  const isFields = field.key === 'fields';
  const namePlaceholder = isFields ? 'Field name' : field.key === 'headers' ? 'Header' : field.key === 'query' ? 'Parameter' : 'Name';
  const valuePlaceholder = field.placeholder ?? 'Value';
  const addLabel = isFields ? 'field' : field.key === 'headers' ? 'header' : field.key === 'query' ? 'parameter' : 'row';
  const emptyLabel = isFields ? 'fields' : field.key === 'headers' ? 'headers' : field.key === 'query' ? 'parameters' : 'rows';

  function update(next: Assignment[]) {
    onChange(field.key, next);
  }

  return (
    <div className="kv-editor">
      {rows.length === 0 && <p className="kv-empty">No {emptyLabel} yet. Add one to get started.</p>}
      {rows.map((row, index) => (
        <div className="kv-row" key={index}>
          <input
            className="insp-input kv-name"
            aria-label={`${field.label} name ${index + 1}`}
            placeholder={namePlaceholder}
            value={row.name}
            onChange={(event) =>
              update(rows.map((item, i) => (i === index ? { ...item, name: event.target.value } : item)))
            }
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
          />
          <input
            className="insp-input kv-value"
            aria-label={`${field.label} value ${index + 1}`}
            placeholder={valuePlaceholder}
            value={row.value}
            onChange={(event) =>
              update(rows.map((item, i) => (i === index ? { ...item, value: event.target.value } : item)))
            }
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
          />
          <button
            type="button"
            className="kv-remove"
            aria-label={`Remove ${row.name || `row ${index + 1}`}`}
            title="Remove"
            onClick={() => update(rows.filter((_, i) => i !== index))}
          >
            <Trash2 size={14} aria-hidden="true" />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="insp-add-btn"
        onClick={() => update([...rows, { name: '', value: '' }])}
      >
        <Plus size={14} aria-hidden="true" />
        Add {addLabel}
      </button>
    </div>
  );
}

/* ---------------------------- Conditions editor -------------------------- */

function ConditionsEditor({
  field,
  value,
  onChange,
}: {
  field: FieldDef;
  value: unknown;
  onChange: (key: string, value: unknown) => void;
}) {
  const conditions = toConditions(value);

  function update(next: Condition[]) {
    onChange(field.key, next);
  }

  return (
    <div className="cond-editor">
      {conditions.length === 0 && (
        <p className="kv-empty">
          No conditions yet. Add one to choose which items match. An empty list matches everything.
        </p>
      )}
      {conditions.map((condition, index) => {
        const unary = UNARY_OPERATORS.includes(condition.operator);
        return (
          <div className="cond-card" key={index}>
            <div className="cond-card-head">
              <span className="cond-index">Condition {index + 1}</span>
              <button
                type="button"
                className="kv-remove"
                aria-label={`Remove condition ${index + 1}`}
                title="Remove condition"
                onClick={() => update(conditions.filter((_, i) => i !== index))}
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </div>
            <label className="cond-caption" htmlFor={`cond-left-${field.key}-${index}`}>
              Check this field or value
            </label>
            <input
              id={`cond-left-${field.key}-${index}`}
              className="insp-input insp-mono"
              aria-label={`Condition ${index + 1} field or value`}
              placeholder="{{ $json.email }}"
              value={condition.left}
              onChange={(event) =>
                update(
                  conditions.map((item, i) =>
                    i === index ? { ...item, left: event.target.value } : item,
                  ),
                )
              }
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
            />
            <label className="cond-caption" htmlFor={`cond-op-${field.key}-${index}`}>
              Should be
            </label>
            <div className="cond-op-row">
              <select
                id={`cond-op-${field.key}-${index}`}
                className="insp-select cond-op"
                aria-label={`Condition ${index + 1} operator`}
                value={condition.operator}
                onChange={(event) =>
                  update(
                    conditions.map((item, i) =>
                      i === index
                        ? { ...item, operator: event.target.value as ConditionOperator }
                        : item,
                    ),
                  )
                }
              >
                {CONDITION_OPERATORS.map((operator) => (
                  <option key={operator.value} value={operator.value}>
                    {operator.label}
                  </option>
                ))}
              </select>
              {!unary && (
                <input
                  className="insp-input insp-mono cond-right"
                  aria-label={`Condition ${index + 1} compare with`}
                  placeholder="Value, like active"
                  value={condition.right ?? ''}
                  onChange={(event) =>
                    update(
                      conditions.map((item, i) =>
                        i === index ? { ...item, right: event.target.value } : item,
                      ),
                    )
                  }
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                />
              )}
            </div>
          </div>
        );
      })}
      <p className="cond-howto">
        Example: Check this <code>{'{{ $json.status }}'}</code> · Should be · equals ·{' '}
        <code>active</code>. Plain words and numbers work too.
      </p>
      <button
        type="button"
        className="insp-add-btn"
        onClick={() => update([...conditions, { left: '', operator: 'equals', right: '' }])}
      >
        <Plus size={14} aria-hidden="true" />
        Add condition
      </button>
    </div>
  );
}

/* --------------------------- Credential picker -------------------------- */

function CredentialField({
  field,
  node,
  value,
  credentials,
  onChange,
  onOpenConnections,
}: {
  field: FieldDef;
  node: WorkflowNode;
  value: unknown;
  credentials: CredentialMeta[];
  onChange: (key: string, value: unknown) => void;
  onOpenConnections: () => void;
}) {
  const id = useId();
  const inputId = `${id}-${field.key}`;
  const helpId = field.help ? `${inputId}-help` : undefined;
  const provider = String(node.config.provider ?? 'demo');
  const isHttp = field.credentialKind === 'http';

  const options = credentials.filter((credential) => {
    if (isHttp) return credential.type === 'http';
    if (provider === 'ollama') return credential.type === 'ai-ollama';
    if (provider === 'openai') return credential.type === 'ai-openai';
    return false;
  });

  const current = String(value ?? '');
  const currentMissing = current !== '' && !options.some((credential) => credential.id === current);
  const noneLabel = isHttp
    ? 'None · send without saved headers'
    : provider === 'ollama'
      ? 'None · use Ollama at localhost:11434'
      : 'None · use environment key';
  const kindLabel = isHttp
    ? 'Header auth'
    : provider === 'ollama'
      ? 'Ollama'
      : 'OpenAI-compatible';

  return (
    <div className="insp-field">
      <FieldLabel htmlFor={inputId}>{field.label}</FieldLabel>
      <select
        id={inputId}
        className="insp-select"
        value={current}
        onChange={(event) => onChange(field.key, event.target.value)}
        aria-describedby={helpId}
      >
        <option value="">{noneLabel}</option>
        {currentMissing && <option value={current}>Missing connection ({current})</option>}
        {options.map((credential) => (
          <option key={credential.id} value={credential.id}>
            {credential.name} · {credential.hint}
          </option>
        ))}
      </select>
      <div className="insp-cred-foot">
        <span>
          {options.length === 0
            ? `No ${kindLabel} connection saved yet.`
            : `${options.length} ${kindLabel} connection${options.length === 1 ? '' : 's'} available.`}
        </span>
        <button type="button" className="insp-link-btn" onClick={onOpenConnections}>
          Connections
          <ArrowUpRight size={13} aria-hidden="true" />
        </button>
      </div>
      <HelpText id={helpId}>{field.help}</HelpText>
    </div>
  );
}

/* ----------------------------- Secret field ------------------------------ */

function SecretConfigField({
  field,
  value,
  inputId,
  helpId,
  onChange,
}: {
  field: FieldDef;
  value: unknown;
  inputId: string;
  helpId?: string;
  onChange: (key: string, value: unknown) => void;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className="insp-field">
      <FieldLabel htmlFor={inputId} required={field.required}>
        {field.label}
      </FieldLabel>
      <div className="insp-secret-field">
        <input
          id={inputId}
          className="insp-input insp-secret-input"
          type={shown ? 'text' : 'password'}
          value={String(value ?? '')}
          placeholder={field.placeholder}
          onChange={(event) => onChange(field.key, event.target.value)}
          autoComplete="new-password"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby={helpId}
        />
        <button
          type="button"
          className="insp-secret-toggle"
          onClick={() => setShown((current) => !current)}
          aria-label={shown ? `Hide ${field.label}` : `Show ${field.label}`}
          title={shown ? 'Hide value' : 'Show value'}
          aria-pressed={shown}
        >
          {shown ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
        </button>
      </div>
      <HelpText id={helpId}>{field.help}</HelpText>
    </div>
  );
}

/* ------------------------------ Main control ----------------------------- */

export interface FieldControlProps {
  field: FieldDef;
  node: WorkflowNode;
  value: unknown;
  credentials: CredentialMeta[];
  onChange: (key: string, value: unknown) => void;
  onOpenConnections: () => void;
}

export function FieldControl({
  field,
  node,
  value,
  credentials,
  onChange,
  onOpenConnections,
}: FieldControlProps) {
  const id = useId();
  const inputId = `${id}-${field.key}`;
  const helpId = field.help ? `${inputId}-help` : undefined;

  if (field.type === 'boolean') {
    const checked = Boolean(value);
    return (
      <div className="insp-toggle">
        <div className="insp-toggle-copy">
          <span className="insp-label" id={`${inputId}-label`}>
            {field.label}
          </span>
          <HelpText id={helpId}>{field.help}</HelpText>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          aria-labelledby={`${inputId}-label`}
          aria-describedby={helpId}
          className={`insp-switch${checked ? ' is-on' : ''}`}
          onClick={() => onChange(field.key, !checked)}
        >
          <span className="insp-switch-thumb" aria-hidden="true" />
        </button>
      </div>
    );
  }

  if (field.type === 'json') {
    return <JsonConfigField field={field} node={node} value={value} onChange={onChange} />;
  }

  if (field.type === 'code') {
    return <CodeConfigField field={field} value={value} onChange={onChange} />;
  }

  if (field.secret) {
    return (
      <SecretConfigField
        field={field}
        value={value}
        inputId={inputId}
        helpId={helpId}
        onChange={onChange}
      />
    );
  }

  if (field.type === 'keyvalue') {
    return (
      <div className="insp-field" role="group" aria-labelledby={`${inputId}-label`}>
        <FieldLabel id={`${inputId}-label`} required={field.required}>
          {field.label}
        </FieldLabel>
        <KeyValueEditor field={field} value={value} onChange={onChange} />
        <HelpText id={helpId}>{field.help}</HelpText>
      </div>
    );
  }

  if (field.type === 'conditions') {
    return (
      <div className="insp-field" role="group" aria-labelledby={`${inputId}-label`}>
        <FieldLabel id={`${inputId}-label`} required={field.required}>
          {field.label}
        </FieldLabel>
        <ConditionsEditor field={field} value={value} onChange={onChange} />
        <HelpText id={helpId}>{field.help}</HelpText>
      </div>
    );
  }

  if (field.type === 'credential') {
    return (
      <CredentialField
        field={field}
        node={node}
        value={value}
        credentials={credentials}
        onChange={onChange}
        onOpenConnections={onOpenConnections}
      />
    );
  }

  if (field.type === 'select') {
    return (
      <div className="insp-field">
        <FieldLabel htmlFor={inputId} required={field.required}>
          {field.label}
        </FieldLabel>
        <select
          id={inputId}
          className="insp-select"
          value={String(value ?? '')}
          onChange={(event) => onChange(field.key, event.target.value)}
          aria-describedby={helpId}
        >
          {(field.options ?? AI_PROVIDER_OPTIONS.map((o) => ({ label: o.label, value: o.value }))).map(
            (option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ),
          )}
        </select>
        <HelpText id={helpId}>{field.help}</HelpText>
      </div>
    );
  }

  if (field.type === 'number') {
    return (
      <div className="insp-field">
        <FieldLabel htmlFor={inputId} required={field.required}>
          {field.label}
        </FieldLabel>
        <input
          id={inputId}
          className="insp-input"
          type="number"
          step="any"
          value={value === undefined || value === null || value === '' ? '' : String(value)}
          placeholder={field.placeholder}
          onChange={(event) => {
            const next = event.target.valueAsNumber;
            onChange(field.key, Number.isNaN(next) ? '' : next);
          }}
          aria-describedby={helpId}
        />
        <HelpText id={helpId}>{field.help}</HelpText>
      </div>
    );
  }

  if (field.type === 'textarea') {
    const mono =
      field.key === 'body' || field.key === 'value' || field.key === 'payload' || field.key === 'samplePayload';
    return (
      <div className="insp-field">
        <FieldLabel htmlFor={inputId} required={field.required}>
          {field.label}
        </FieldLabel>
        <ExpressionField
          field={field}
          node={node}
          value={value}
          inputId={inputId}
          helpId={helpId}
          onChange={onChange}
          multiline
          mono={mono}
          rows={field.rows ?? 4}
        />
        <HelpText id={helpId}>{field.help}</HelpText>
      </div>
    );
  }

  return (
    <div className="insp-field">
      <FieldLabel htmlFor={inputId} required={field.required}>
        {field.label}
      </FieldLabel>
      <ExpressionField
        field={field}
        node={node}
        value={value}
        inputId={inputId}
        helpId={helpId}
        onChange={onChange}
      />
      <HelpText id={helpId}>{field.help}</HelpText>
    </div>
  );
}
