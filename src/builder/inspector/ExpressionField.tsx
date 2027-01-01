import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent, type KeyboardEvent } from 'react';
import type { FieldDef, Variable, WorkflowNode } from '../../../shared/types';
import { api } from '../../lib/api';
import { useAppStore } from '../../store/appStore';
import {
  applyExpressionSuggestion,
  expressionTokens,
  getExpressionSuggestions,
  insertExpressionAt,
  isDroppedExpressionToken,
  previewExpression,
  type ExpressionSuggestion,
  type ExpressionSuggestionResult,
} from './expressionAssist';
import '../../styles/expression-ux.css';

export interface ExpressionFieldProps {
  field: FieldDef;
  node: WorkflowNode;
  value: unknown;
  inputId: string;
  helpId?: string;
  onChange: (key: string, value: unknown) => void;
  multiline?: boolean;
  mono?: boolean;
  rows?: number;
}

let cachedVariables: Variable[] | null = null;
let variablesPromise: Promise<Variable[]> | null = null;

function loadVariableCache(): Promise<Variable[]> {
  if (cachedVariables) return Promise.resolve(cachedVariables);
  if (!variablesPromise) {
    variablesPromise = api
      .listVariables()
      .then((list) => {
        cachedVariables = Array.isArray(list) ? list : [];
        return cachedVariables;
      })
      .catch(() => {
        variablesPromise = null;
        return [];
      });
  }
  return variablesPromise;
}

function clipPreview(text: string, max = 240): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function ExpressionField({
  field,
  node,
  value,
  inputId,
  helpId,
  onChange,
  multiline = false,
  mono = false,
  rows = 4,
}: ExpressionFieldProps) {
  const text = String(value ?? '');
  const workflows = useAppStore((state) => state.workflows);
  const [variables, setVariables] = useState<Variable[]>(() => cachedVariables ?? []);
  const [suggestions, setSuggestions] = useState<ExpressionSuggestionResult | null>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [dragOver, setDragOver] = useState(false);
  const controlRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const selectionRef = useRef<{ start: number; end: number } | null>(null);

  useEffect(() => {
    if (cachedVariables) return;
    let active = true;
    void loadVariableCache().then((list) => {
      if (active && list.length > 0) setVariables(list);
    });
    return () => {
      active = false;
    };
  }, []);

  const currentWorkflow = useMemo(
    () => workflows.find((workflow) => workflow.nodes.some((candidate) => candidate.id === node.id)),
    [workflows, node.id],
  );
  const otherNodeNames = useMemo(() => {
    if (!currentWorkflow) return [];
    const names: string[] = [];
    const seen = new Set<string>();
    for (const candidate of currentWorkflow.nodes) {
      if (candidate.id === node.id) continue;
      const name = (candidate.name ?? '').trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      names.push(name);
    }
    return names;
  }, [currentWorkflow, node.id]);
  const variableNames = useMemo(() => variables.map((variable) => variable.name), [variables]);
  const variableValues = useMemo(
    () => Object.fromEntries(variables.map((variable) => [variable.name, variable.value])),
    [variables],
  );
  const context = useMemo(
    () => ({ variableNames, nodeNames: otherNodeNames }),
    [variableNames, otherNodeNames],
  );

  const preview = useMemo(
    () => previewExpression(text, { variables: variableValues, nodeNames: otherNodeNames }),
    [text, variableValues, otherNodeNames],
  );

  const pills = useMemo(
    () => expressionTokens({ variableNames, nodeNames: otherNodeNames }),
    [variableNames, otherNodeNames],
  );
  const hiddenPillCount = pills.hiddenVariables + pills.hiddenNodes;

  const listId = `${inputId}-expr-list`;
  const previewId = `${inputId}-expr-preview`;
  const optionId = (index: number) => `${inputId}-expr-option-${index}`;
  const popupOpen = open && Boolean(suggestions && suggestions.items.length > 0);
  const activeItem = popupOpen && suggestions ? suggestions.items[Math.min(activeIndex, suggestions.items.length - 1)] : null;

  function closeSuggestions() {
    setOpen(false);
    setSuggestions(null);
  }

  function rememberSelection() {
    const control = controlRef.current;
    if (
      control &&
      typeof document !== 'undefined' &&
      document.activeElement === control &&
      control.selectionStart !== null &&
      control.selectionStart !== undefined
    ) {
      selectionRef.current = {
        start: control.selectionStart,
        end: control.selectionEnd ?? control.selectionStart,
      };
    }
  }

  function insertPill(expression: string) {
    const insert = expression.trim();
    if (!insert) return;
    const control = controlRef.current;
    const focused =
      Boolean(control) && typeof document !== 'undefined' && document.activeElement === control;
    const controlStart = control?.selectionStart;
    const controlEnd = control?.selectionEnd;
    const start =
      focused && controlStart !== null && controlStart !== undefined
        ? controlStart
        : selectionRef.current?.start ?? text.length;
    const end =
      focused && controlEnd !== null && controlEnd !== undefined
        ? controlEnd
        : selectionRef.current?.end ?? start;
    const applied = insertExpressionAt(text, start, end, insert);
    onChange(field.key, applied.text);
    closeSuggestions();
    selectionRef.current = { start: applied.caret, end: applied.caret };
    window.requestAnimationFrame(() => {
      const nextControl = control ?? controlRef.current;
      if (!nextControl) return;
      nextControl.focus();
      try {
        nextControl.setSelectionRange(applied.caret, applied.caret);
      } catch {
        // Some input types do not support selection ranges; focus still works.
      }
    });
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    const types = event.dataTransfer?.types;
    if (types && !Array.from(types).includes('text/plain')) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    setDragOver(true);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    const nextTarget = event.relatedTarget as Node | null;
    if (nextTarget && event.currentTarget.contains(nextTarget)) return;
    setDragOver(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    const raw = event.dataTransfer?.getData('text/plain') ?? '';
    setDragOver(false);
    if (!isDroppedExpressionToken(raw)) return;
    event.preventDefault();
    insertPill(raw);
  }

  function computeSuggestions(nextText: string, caret: number, allowOutside: boolean): ExpressionSuggestionResult {
    return getExpressionSuggestions(nextText, caret, context, { allowOutside });
  }

  function syncFor(nextText: string, caret: number) {
    const result = computeSuggestions(nextText, caret, false);
    if (result.inExpression && result.items.length > 0) {
      setSuggestions(result);
      setOpen(true);
      setActiveIndex(0);
    } else {
      setOpen(false);
      setSuggestions(null);
    }
  }

  function handleChange(event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) {
    const next = event.target.value;
    const caret = event.target.selectionStart ?? next.length;
    selectionRef.current = { start: caret, end: event.target.selectionEnd ?? caret };
    onChange(field.key, next);
    syncFor(next, caret);
  }

  function handleSelect() {
    rememberSelection();
    if (!popupOpen) return;
    const control = controlRef.current;
    if (!control) return;
    const caret = control.selectionStart ?? text.length;
    const allowOutside = suggestions ? !suggestions.inExpression : false;
    const next = computeSuggestions(text, caret, allowOutside);
    if (next.items.length === 0 || (!allowOutside && !next.inExpression)) {
      closeSuggestions();
      return;
    }
    setSuggestions(next);
    setActiveIndex(0);
  }

  function openSuggestionsManually() {
    const control = controlRef.current;
    const caret = control?.selectionStart ?? control?.selectionEnd ?? text.length;
    const result = computeSuggestions(text, caret, true);
    if (result.items.length === 0) return;
    setSuggestions(result);
    setOpen(true);
    setActiveIndex(0);
  }

  function accept(item: ExpressionSuggestion) {
    if (!suggestions) return;
    const control = controlRef.current;
    const applied = applyExpressionSuggestion(text, item, suggestions);
    onChange(field.key, applied.text);
    closeSuggestions();
    window.requestAnimationFrame(() => {
      const nextControl = control ?? controlRef.current;
      if (!nextControl) return;
      nextControl.focus();
      try {
        nextControl.setSelectionRange(applied.caret, applied.caret);
      } catch {
        // Some input types do not support selection ranges; focus still works.
      }
    });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key === ' ') {
      event.preventDefault();
      openSuggestionsManually();
      return;
    }
    if (!popupOpen || !suggestions || suggestions.items.length === 0) return;
    const count = suggestions.items.length;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % count);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + count) % count);
      return;
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();
      const item = suggestions.items[Math.min(activeIndex, count - 1)];
      if (item) accept(item);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeSuggestions();
    }
  }

  function handleBlur() {
    closeSuggestions();
  }

  const describedBy = [helpId, preview ? previewId : undefined].filter(Boolean).join(' ') || undefined;
  const controlProps = {
    id: inputId,
    value: text,
    placeholder: field.placeholder,
    onChange: handleChange,
    onKeyDown: handleKeyDown,
    onSelect: handleSelect,
    onFocus: rememberSelection,
    onBlur: handleBlur,
    spellCheck: false,
    autoCapitalize: 'off' as const,
    autoCorrect: 'off' as const,
    'aria-describedby': describedBy,
    'aria-autocomplete': 'list' as const,
    'aria-expanded': popupOpen,
    'aria-controls': popupOpen ? listId : undefined,
    'aria-activedescendant': popupOpen && activeItem ? optionId(Math.min(activeIndex, suggestions ? suggestions.items.length - 1 : 0)) : undefined,
  };

  return (
    <>
      <div className="expr-pills" role="group" aria-label="Insert data">
        <span className="expr-pills-label" aria-hidden="true">
          Insert
        </span>
        <div className="expr-pills-scroll">
          {pills.tokens.map((token) => (
            <button
              key={token.id}
              type="button"
              draggable
              className={`expr-pill expr-pill--${token.kind}`}
              title={token.title}
              aria-label={`Insert ${token.label}`}
              onMouseDown={rememberSelection}
              onDragStart={(event) => {
                event.dataTransfer?.setData('text/plain', token.expression);
                if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy';
                rememberSelection();
                closeSuggestions();
              }}
              onDragEnd={() => setDragOver(false)}
              onClick={() => insertPill(token.expression)}
            >
              <span className="expr-pill-label">{token.label}</span>
            </button>
          ))}
          {hiddenPillCount > 0 && (
            <span
              className="expr-pill-more"
              title="More variables and steps are available in the suggestion list (Ctrl+Space)."
            >
              +{hiddenPillCount} more
            </span>
          )}
        </div>
      </div>
      <div
        className={`expr-wrap${dragOver ? ' is-drop-target' : ''}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {multiline ? (
          <textarea
            {...controlProps}
            ref={(element) => {
              controlRef.current = element;
            }}
            className={`insp-textarea${mono ? ' insp-mono' : ''}`}
            rows={rows}
          />
        ) : (
          <input
            {...controlProps}
            ref={(element) => {
              controlRef.current = element;
            }}
            className="insp-input"
            type="text"
          />
        )}
        {popupOpen && suggestions && (
          <ul id={listId} role="listbox" className="expr-menu" aria-label="Expression suggestions">
            {suggestions.items.map((item, index) => (
              <li
                key={`${item.kind}-${item.label}`}
                id={optionId(index)}
                role="option"
                aria-selected={index === Math.min(activeIndex, suggestions.items.length - 1)}
                className={`expr-option${index === Math.min(activeIndex, suggestions.items.length - 1) ? ' is-active' : ''}`}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => accept(item)}
              >
                <span className="expr-option-top">
                  <code className="expr-option-label">{item.label}</code>
                  <span className="expr-option-kind">{item.kind}</span>
                </span>
                <span className="expr-option-detail">{item.detail}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {preview && (
        <div
          id={previewId}
          className={`expr-preview${preview.ok ? '' : ' is-error'}`}
          aria-live="polite"
        >
          <span className="expr-preview-head">
            <span className="expr-preview-label">Live preview</span>
            <span className="expr-preview-note">sample data</span>
          </span>
          {preview.ok ? (
            <code className="expr-preview-value" title={preview.display}>
              {clipPreview(preview.display)}
            </code>
          ) : (
            <span className="expr-preview-error" role="status">
              {clipPreview(preview.error ?? 'Invalid expression.')}
            </span>
          )}
        </div>
      )}
    </>
  );
}
