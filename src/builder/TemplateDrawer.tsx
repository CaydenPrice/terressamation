import { useEffect, useMemo, useRef, useState } from 'react';
import { LayoutTemplate, Plus, Search, Workflow, X } from 'lucide-react';
import type { WorkflowTemplate } from '../../shared/types';
import { TEMPLATES } from '../../shared/templates';
import { templateSummary } from './templateInsert';

export interface TemplateDrawerProps {
  open: boolean;
  onClose: () => void;
  onInsert: (template: WorkflowTemplate) => void;
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Side drawer (bottom sheet on phones) for adding a workflow template's steps
 * to the current workflow. Inserts are undoable and never replace existing steps.
 */
export function TemplateDrawer({ open, onClose, onInsert }: TemplateDrawerProps) {
  const [query, setQuery] = useState('');
  const drawerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const trimmedQuery = query.trim().toLowerCase();
  const templates = useMemo(() => {
    if (!trimmedQuery) return TEMPLATES;
    return TEMPLATES.filter((template) => {
      const summary = templateSummary(template);
      const haystack = [
        template.name,
        template.description,
        template.category,
        ...(template.prompts ?? []),
        ...summary.steps,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(trimmedQuery);
    });
  }, [trimmedQuery]);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setQuery('');
    const focusTimer = window.setTimeout(() => searchRef.current?.focus(), 30);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const drawer = drawerRef.current;
      if (!drawer) return;
      const focusable = Array.from(drawer.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown, true);
      const previous = previousFocusRef.current;
      if (previous && document.contains(previous)) previous.focus();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="tpl-layer">
      <div className="tpl-backdrop" aria-hidden="true" onClick={onClose} />
      <div
        ref={drawerRef}
        className="tpl-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tpl-drawer-title"
        aria-describedby="tpl-drawer-desc"
      >
        <header className="tpl-head">
          <div className="tpl-head-copy">
            <p className="tpl-eyebrow">
              <LayoutTemplate size={14} aria-hidden="true" />
              Start faster
            </p>
            <h2 id="tpl-drawer-title" className="tpl-title">
              Workflow templates
            </h2>
            <p id="tpl-drawer-desc" className="tpl-lede">
              Add a template&apos;s steps to this workflow. Nothing is replaced, and you can undo with one
              step.
            </p>
          </div>
          <button
            type="button"
            className="tpl-close"
            onClick={onClose}
            aria-label="Close templates"
            title="Close templates (Esc)"
          >
            <X size={17} aria-hidden="true" />
          </button>
        </header>

        <div className="tpl-search">
          <Search size={15} aria-hidden="true" />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search templates, steps, or categories"
            aria-label="Search templates"
            autoComplete="off"
            spellCheck={false}
          />
          {query && (
            <button
              type="button"
              className="tpl-search-clear"
              onClick={() => {
                setQuery('');
                searchRef.current?.focus();
              }}
              aria-label="Clear template search"
            >
              <X size={13} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="tpl-list" aria-label="Template list">
          {templates.length === 0 ? (
            <div className="tpl-empty">
              <span className="tpl-empty-icon" aria-hidden="true">
                <Search size={18} />
              </span>
              <p>No templates match “{query.trim()}”.</p>
              <button type="button" className="tpl-empty-btn" onClick={() => setQuery('')}>
                Clear search
              </button>
            </div>
          ) : (
            templates.map((template) => {
              const summary = templateSummary(template);
              const previewSteps = summary.steps.slice(0, 4);
              const moreSteps = summary.steps.length - previewSteps.length;
              return (
                <article className={`tpl-item accent-${template.accent}`} key={template.id}>
                  <div className="tpl-item-top">
                    <h3 className="tpl-item-name">{template.name}</h3>
                    <span className="tpl-cat">{template.category}</span>
                  </div>
                  <p className="tpl-item-desc">{template.description}</p>
                  <div className="tpl-steps" aria-label="Steps in this template">
                    {previewSteps.map((step) => (
                      <span className="tpl-step" key={step}>
                        {step}
                      </span>
                    ))}
                    {moreSteps > 0 && <span className="tpl-step tpl-step--more">+{moreSteps} more</span>}
                  </div>
                  <div className="tpl-item-foot">
                    <span className="tpl-meta">
                      <Workflow size={12} aria-hidden="true" />
                      {summary.nodeCount} step{summary.nodeCount === 1 ? '' : 's'}
                      {summary.noteCount > 0
                        ? ` · ${summary.noteCount} note${summary.noteCount === 1 ? '' : 's'}`
                        : ''}
                      {summary.edgeCount > 0 ? ` · ${summary.edgeCount} link${summary.edgeCount === 1 ? '' : 's'}` : ''}
                    </span>
                    <button
                      type="button"
                      className="tpl-insert-btn"
                      onClick={() => onInsert(template)}
                      aria-label={`Insert template ${template.name}`}
                    >
                      <Plus size={14} aria-hidden="true" />
                      Insert template
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </div>

        <footer className="tpl-foot">
          <span>
            {trimmedQuery
              ? `${templates.length} of ${TEMPLATES.length} templates`
              : `${TEMPLATES.length} templates ready to use`}
          </span>
          <span className="tpl-foot-dot" aria-hidden="true" />
          <span>Inserted steps open in the inspector</span>
        </footer>
      </div>
    </div>
  );
}
